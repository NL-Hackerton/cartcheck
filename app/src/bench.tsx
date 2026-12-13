import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { DetectorClient, type Analysis, type ReadyInfo } from './detector/client';
import { allQueries } from './detector/postprocess';
import { vocabulary } from './rules/engine';
import { download } from './store/analysis';

/**
 * On-device benchmark: runs both stages over the bundled photo sets and reports
 * per-photo latency. The candidates with their verifier logits can be downloaded in
 * the format read by eval/cart_eval.py and eval/verify_eval.py, so the accuracy
 * numbers can be reproduced with the browser models.
 */
interface Row {
  image: string;
  width: number;
  height: number;
  seconds: number;
  detectSeconds: number;
  verifySeconds: number;
  detections: { item: string; score: number; box: number[]; logits: number[] }[];
}

declare global {
  interface Window {
    __bench?: { ready: ReadyInfo | null; rows: Row[]; done: boolean; error: string | null };
  }
}

/** `set` = "samples" | "cartset" | path to any index.json (array of file names next to it). */
async function listImages(set: string): Promise<string[]> {
  if (set === 'samples') return (await (await fetch('./samples/samples.json')).json()).map((s: { file: string }) => `./samples/${s.file}`);
  const index = set === 'cartset' ? './cartset/index.json' : set;
  const dir = index.slice(0, index.lastIndexOf('/') + 1);
  return (await (await fetch(index)).json()).map((f: string) => `${dir}${f}`);
}

function Bench() {
  const [set, setSet] = useState(() => new URL(location.href).searchParams.get('set') ?? 'samples');
  const [ready, setReady] = useState<ReadyInfo | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [count, setCount] = useState(0);
  const [status, setStatus] = useState('idle');
  const [loadPct, setLoadPct] = useState(0);

  async function run() {
    window.__bench = { ready: null, rows: [], done: false, error: null };
    setRows([]);
    try {
      const det = new DetectorClient();
      det.onProgress = (p) => setLoadPct(p.total ? Math.round((p.loaded / p.total) * 100) : 0);
      setStatus('loading models');
      const info = await det.load();
      setReady(info);
      window.__bench.ready = info;
      const images = await listImages(set);
      const out: Row[] = [];
      for (const [i, src] of images.entries()) {
        setStatus(`photo ${i + 1}/${images.length}`);
        // Transient decode/fetch failures happen on long runs; retry before giving up on the run.
        let attempt = 0;
        let width = 0;
        let height = 0;
        let a: Analysis;
        for (;;) {
          try {
            const blob = await (await fetch(src, { cache: 'no-store' })).blob();
            const bmp = await createImageBitmap(blob);
            ({ width, height } = bmp);
            bmp.close();
            a = await det.analyze(blob);
            break;
          } catch (err) {
            if (++attempt >= 3) throw err;
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
        out.push({
          image: src.split('/').pop()!,
          width,
          height,
          seconds: (a.detectMs + a.verifyMs) / 1000,
          detectSeconds: a.detectMs / 1000,
          verifySeconds: a.verifyMs / 1000,
          detections: a.candidates.map((c) => ({
            item: c.proposedItem,
            score: c.proposedScore,
            box: [c.box.xmin, c.box.ymin, c.box.xmax, c.box.ymax],
            logits: c.logits.map((x) => Math.round(x * 1000) / 1000),
          })),
        });
        window.__bench.rows = out;
        setCount(out.length);
        setRows(out.slice(-50));
      }
      setStatus('done');
      window.__bench.done = true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setStatus(`error: ${msg}`);
      window.__bench.error = msg;
    }
  }

  const all = window.__bench?.rows ?? rows;
  const secs = all.map((r) => r.seconds).sort((a, b) => a - b);
  const median = secs.length ? secs[Math.floor(secs.length / 2)] : null;
  const busy = status !== 'idle' && status !== 'done' && !status.startsWith('error');
  return (
    <div className="mx-auto max-w-3xl space-y-3 p-4 text-sm">
      <h1 className="text-xl font-bold">CartCheck on-device benchmark</h1>
      <p className="text-slate-600">
        Runs the same two-stage model as the app ({vocabulary.items.length} items, {allQueries(vocabulary.items).length} detector queries, then crop
        verification) on bundled, openly licensed photos, entirely in this browser.
      </p>
      <div className="flex items-center gap-2">
        <select className="rounded border border-slate-300 px-2 py-1" value={set} onChange={(e) => setSet(e.target.value)}>
          <option value="samples">8 sample photos</option>
          <option value="cartset">41 labelled cart photos</option>
        </select>
        <button className="rounded bg-blue-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50" onClick={run} disabled={busy}>
          Run benchmark
        </button>
        <span className="text-slate-600" role="status">
          {status}
          {status === 'loading models' && ` ${loadPct}%`}
        </span>
      </div>
      {ready && (
        <p>
          Backend <b>{ready.backend.toUpperCase()}</b>, detector weights <b>{ready.dtype}</b>, models loaded in {(ready.loadMs / 1000).toFixed(1)} s
          {median !== null && (
            <>
              {' '}
              · median <b>{median.toFixed(2)} s</b> per photo (both stages) over {count} photos
            </>
          )}
        </p>
      )}
      {rows.length > 0 && (
        <>
          <button
            className="rounded border border-slate-300 px-3 py-1"
            onClick={() => download(`bench-${set}-${ready?.backend}.jsonl`, all.map((r) => JSON.stringify(r)).join('\n'), 'application/x-ndjson')}
          >
            Download candidates and verifier logits (JSONL)
          </button>
          <table className="w-full">
            <tbody>
              {rows.map((r) => (
                <tr key={r.image} className="border-t border-slate-100">
                  <td className="py-0.5">{r.image}</td>
                  <td className="tabular-nums">{r.detectSeconds.toFixed(2)} s detect</td>
                  <td className="tabular-nums">{r.verifySeconds.toFixed(2)} s verify</td>
                  <td className="tabular-nums">{r.detections.length} candidates</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Bench />
  </StrictMode>,
);
