import { useEffect, useMemo, useRef, useState } from 'react';
import { drawAnnotated } from '../audit/annotate';
import { normalizePhoto } from '../audit/photo';
import { scoreCart, type CartScore } from '../audit/score';
import { getDetector, useModel, type ModelState } from '../detector/useDetector';
import { buildTag } from '../notice/tag';
import type { Arm } from '../pilot/assign';
import { getPack, judge, packs, vocabulary } from '../rules/engine';
import type { Detection, ItemVerdict } from '../rules/types';
import { db } from '../store/db';
import { STATUS_STYLE, verdictColor } from './colors';
import { useLocalState } from './useLocalState';

interface Sample {
  file: string;
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  source: string;
}

const MB = 1024 * 1024;

function ModelBanner({ state, onLoad }: { state: ModelState; onLoad: () => void }) {
  if (state.phase === 'ready') {
    return (
      <div className="text-xs text-slate-500">
        Model ready on <b>{state.info.backend.toUpperCase()}</b> ({state.info.dtype}) · loaded in {(state.info.loadMs / 1000).toFixed(1)} s · runs
        on this device, photos never leave it.
        {state.info.backend === 'wasm' && (
          <p className="mt-1 rounded border border-amber-300 bg-amber-50 p-1.5 text-amber-900">
            This browser has no WebGPU, so detection runs on the CPU and can take a minute per photo. A browser with WebGPU (recent Chrome, Edge or
            Safari) needs about one second.
          </p>
        )}
      </div>
    );
  }
  if (state.phase === 'loading') {
    const { loaded, total } = state.progress;
    const pct = total ? Math.round((loaded / total) * 100) : 0;
    return (
      <div className="text-xs text-slate-600" role="status" aria-live="polite">
        Downloading detection model (one time, cached for offline use): {(loaded / MB).toFixed(0)} / {total ? (total / MB).toFixed(0) : '…'} MB
        <div className="mt-1 h-1.5 w-full rounded bg-slate-200">
          <div className="h-1.5 rounded bg-blue-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  if (state.phase === 'error') {
    return (
      <p className="text-xs text-red-700" role="alert">
        Model failed to load: {state.message}.{' '}
        <button className="underline" onClick={onLoad}>
          Retry
        </button>{' '}
        — you can still add items by hand.
      </p>
    );
  }
  return (
    <button className="text-xs text-blue-700 underline" onClick={onLoad}>
      Download the detection models now (about 185 MB with WebGPU, 225 MB without; cached for offline use)
    </button>
  );
}

function PhotoCanvas({
  bitmap,
  verdicts,
  highlight,
  addMode,
  onTap,
}: {
  bitmap: ImageBitmap;
  verdicts: ItemVerdict[];
  highlight: string | null;
  addMode: boolean;
  onTap: (x: number, y: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (ctx) drawAnnotated(ctx, bitmap, verdicts, 1, highlight);
  }, [bitmap, verdicts, highlight]);
  return (
    <canvas
      ref={ref}
      className={`h-auto w-full rounded-lg border border-slate-200 bg-white ${addMode ? 'cursor-crosshair ring-2 ring-blue-500' : ''}`}
      aria-label="Cart photo with detected items"
      onClick={(e) => {
        if (!addMode) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onTap(((e.clientX - rect.left) / rect.width) * bitmap.width, ((e.clientY - rect.top) / rect.height) * bitmap.height);
      }}
    />
  );
}

function ScorePanel({ score }: { score: CartScore }) {
  const s = STATUS_STYLE[score.status];
  return (
    <div className={`rounded-lg border p-3 ${s.bg}`}>
      <div className="text-lg font-semibold">{s.label}</div>
      <div className="mt-1 grid grid-cols-3 gap-2 text-sm">
        <div>
          <div className="text-2xl font-bold tabular-nums">{score.contaminants}</div>
          <div className="text-xs">contaminants</div>
        </div>
        <div>
          <div className="text-2xl font-bold tabular-nums">{score.accepted}</div>
          <div className="text-xs">accepted items</div>
        </div>
        <div>
          <div className="text-2xl font-bold tabular-nums">{Math.round(score.areaShare * 100)}%</div>
          <div className="text-xs">contaminated area*</div>
        </div>
      </div>
      {score.reasons.length > 0 && <ul className="mt-2 list-disc pl-5 text-xs">{score.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {score.pendingReview > 0 && (
        <p className="mt-2 text-xs font-medium text-violet-800">
          {score.pendingReview} possible contaminant(s) are dashed and not counted until you confirm or remove them below.
        </p>
      )}
      <p className="mt-2 text-[11px] opacity-75">*Share of detected material area, a photo proxy — not weight.</p>
    </div>
  );
}

function VerdictRow({
  v,
  index,
  onConfirm,
  onRelabel,
  onRemove,
  onHover,
}: {
  v: ItemVerdict;
  index: number;
  onConfirm: () => void;
  onRelabel: (itemId: string) => void;
  onRemove: () => void;
  onHover: (on: boolean) => void;
}) {
  const badge =
    v.rule.verdict === 'reject'
      ? 'bg-red-100 text-red-800'
      : v.rule.verdict === 'check'
        ? 'bg-yellow-100 text-yellow-800'
        : 'bg-green-100 text-green-800';
  const word = v.rule.verdict === 'reject' ? 'Not accepted' : v.rule.verdict === 'check' ? 'Check locally' : 'Accepted';
  return (
    <li
      className="rounded-lg border border-slate-200 bg-white p-2.5"
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded text-xs font-bold text-white" style={{ background: verdictColor(v) }}>
          {index + 1}
        </span>
        <select
          className="rounded border border-slate-300 bg-white px-1 py-0.5 text-sm font-medium"
          value={v.item.id}
          aria-label={`Item ${index + 1} type`}
          onChange={(e) => onRelabel(e.target.value)}
        >
          {vocabulary.items.map((it) => (
            <option key={it.id} value={it.id}>
              {it.label}
            </option>
          ))}
        </select>
        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${badge}`}>{word}</span>
        <span className="text-xs text-slate-500">
          {v.detection.manual ? 'added by auditor' : `${Math.round(v.detection.score * 100)}% sure`}
        </span>
        <span className="ml-auto flex gap-1">
          {v.needsReview && (
            <button className="rounded bg-violet-600 px-2 py-0.5 text-xs font-semibold text-white" onClick={onConfirm}>
              Confirm
            </button>
          )}
          <button className="rounded border border-slate-300 px-2 py-0.5 text-xs" onClick={onRemove} aria-label={`Remove item ${index + 1}`}>
            Remove
          </button>
        </span>
      </div>
      <p className="mt-1 text-xs text-slate-700">
        <b>Goes to:</b> {v.rule.where}
      </p>
      <p className="mt-0.5 text-xs italic text-slate-500">
        “{v.rule.quote}” —{' '}
        <a className="underline" href={v.source.url} target="_blank" rel="noreferrer">
          {v.source.title}
        </a>
      </p>
    </li>
  );
}

export function AuditPage() {
  const [city, setCity] = useLocalState('cartcheck.city', 'nyc');
  const [route, setRoute] = useLocalState('cartcheck.route', 'R1');
  const [cartId, setCartId] = useState('');
  const [samples, setSamples] = useState<Sample[]>([]);
  const [photo, setPhoto] = useState<{ blob: Blob; bitmap: ImageBitmap; sample: Sample | null } | null>(null);
  const [detections, setDetections] = useState<Detection[]>([]);
  const [busy, setBusy] = useState(false);
  const [timing, setTiming] = useState<{ ms: number; backend: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [addItem, setAddItem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const requestRef = useRef(0);
  const { state: model, load } = useModel(false);

  useEffect(() => {
    fetch('./samples/samples.json')
      .then((r) => r.json())
      .then(setSamples)
      .catch(() => setSamples([]));
  }, []);

  const pack = getPack(city);
  const verdicts = useMemo(() => judge(detections, pack), [detections, pack]);
  const score = useMemo(() => scoreCart(verdicts), [verdicts]);

  async function analyse(blob: Blob, sample: Sample | null) {
    const request = ++requestRef.current;
    setError(null);
    setSaved(null);
    setSavedId(null);
    setDetections([]);
    setTiming(null);
    setBusy(true);
    try {
      const normalized = await normalizePhoto(blob);
      const bitmap = await createImageBitmap(normalized);
      setPhoto((old) => {
        old?.bitmap.close();
        return { blob: normalized, bitmap, sample };
      });
      load();
      const res = await getDetector().detect(normalized);
      // A newer photo may have been chosen while this one was running.
      if (request !== requestRef.current) return;
      setDetections(res.detections);
      setTiming({ ms: res.inferenceMs, backend: res.backend });
    } catch (e) {
      if (request === requestRef.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }

  async function useSample(s: Sample) {
    try {
      const blob = await (await fetch(`./samples/${s.file}`)).blob();
      await analyse(blob, s);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function update(id: string, patch: Partial<Detection> | null) {
    setSavedId(null);
    setSaved(null);
    setDetections((ds) => (patch === null ? ds.filter((d) => d.id !== id) : ds.map((d) => (d.id === id ? { ...d, ...patch } : d))));
  }

  function addAt(x: number, y: number) {
    if (!photo || !addItem) return;
    const half = Math.max(photo.bitmap.width, photo.bitmap.height) * 0.06;
    const box = { xmin: Math.max(0, x - half), ymin: Math.max(0, y - half), xmax: Math.min(photo.bitmap.width, x + half), ymax: Math.min(photo.bitmap.height, y + half) };
    setDetections((ds) => [...ds, { id: `m${Date.now()}`, itemId: addItem, score: 1, box, manual: true }]);
    setSavedId(null);
    setSaved(null);
    setAddItem(null);
  }

  async function pilotArm(): Promise<Arm | null> {
    if (!cartId) return null;
    return (await db.pilot.get(cartId))?.arm ?? null;
  }

  async function routeCleanShare(): Promise<number | null> {
    let total = 0;
    let clean = 0;
    await db.audits
      .where('route')
      .equals(route)
      .each((a) => {
        if (a.synthetic) return;
        total++;
        if (a.status === 'ok') clean++;
      });
    return total < 5 ? null : clean / total;
  }

  async function save() {
    if (!photo) return;
    try {
      const arm = await pilotArm();
      const record = {
        createdAt: Date.now(),
        city,
        route,
        cartId,
        arm,
        status: score.status,
        contaminants: score.contaminants,
        accepted: score.accepted,
        itemShare: score.itemShare,
        areaShare: score.areaShare,
        items: verdicts.filter((v) => !v.needsReview).map((v) => ({ itemId: v.item.id, verdict: v.rule.verdict, manual: !!v.detection.manual })),
        photo: photo.blob,
        synthetic: false,
      };
      // Saving again after an edit updates the same audit instead of adding a duplicate.
      if (savedId === null) {
        setSavedId((await db.audits.add(record)) ?? null);
      } else {
        await db.audits.put({ ...record, id: savedId });
      }
      setSaved(`Saved audit for cart ${cartId || '(no ID)'} on route ${route}${arm ? ` · pilot arm: ${arm}` : ''}.`);
    } catch (e) {
      setError(`Could not save: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function printTag() {
    if (!photo) return;
    try {
      const doc = buildTag({
        pack,
        verdicts,
        score,
        photo: photo.bitmap,
        route,
        cartId,
        arm: await pilotArm(),
        routeCleanShare: await routeCleanShare(),
        date: new Date(),
      });
      doc.save(`cart-tag-${route}-${cartId || 'cart'}.pdf`);
    } catch (e) {
      setError(`Could not create the tag: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Save/print need a real decision: detection ran or the auditor entered items, and no
  // low-confidence contaminant is waiting for confirmation.
  const pendingContaminant = verdicts.some((v) => v.needsReview && v.rule.verdict === 'reject');
  const canAct = (timing !== null || detections.length > 0) && !pendingContaminant;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="space-y-3">
        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-3">
          <label className="text-xs font-medium text-slate-600">
            Rules for
            <select className="mt-0.5 block rounded border border-slate-300 px-2 py-1 text-sm" value={city} onChange={(e) => setCity(e.target.value)}>
              {packs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.agency})
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-600">
            Route
            <input className="mt-0.5 block w-20 rounded border border-slate-300 px-2 py-1 text-sm" value={route} onChange={(e) => setRoute(e.target.value)} />
          </label>
          <label className="text-xs font-medium text-slate-600">
            Cart ID
            <input
              className="mt-0.5 block w-28 rounded border border-slate-300 px-2 py-1 text-sm"
              value={cartId}
              placeholder="e.g. R1-014"
              onChange={(e) => setCartId(e.target.value)}
            />
          </label>
          <label
            className={`ml-auto rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white ${busy ? 'cursor-wait opacity-60' : 'cursor-pointer hover:bg-blue-800'}`}
          >
            Take / upload cart photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void analyse(f, null);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <ModelBanner state={model} onLoad={load} />

        {photo ? (
          <div className="relative">
            <PhotoCanvas bitmap={photo.bitmap} verdicts={verdicts} highlight={highlight} addMode={!!addItem} onTap={addAt} />
            {busy && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-white/70 text-sm font-medium" role="status">
                Looking for {vocabulary.items.length} item types…
              </div>
            )}
            {photo.sample && (
              <p className="mt-1 text-[11px] text-slate-500">
                Photo: “{photo.sample.title}” by {photo.sample.creator},{' '}
                <a className="underline" href={photo.sample.licenseUrl} target="_blank" rel="noreferrer">
                  {photo.sample.license}
                </a>
                , via{' '}
                <a className="underline" href={photo.sample.source} target="_blank" rel="noreferrer">
                  Flickr
                </a>
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600">
            Stand over an open recycling cart and take one photo. CartCheck finds items that do not belong, cites the {pack.name} rule for each,
            and drafts a feedback tag.
          </div>
        )}

        <div>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Try a real cart photo</h3>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {samples.map((s) => (
              <button
                key={s.file}
                className="overflow-hidden rounded border border-slate-200 hover:ring-2 hover:ring-blue-500 disabled:opacity-50"
                disabled={busy}
                onClick={() => useSample(s)}
                title={`${s.title} — ${s.creator} (${s.license})`}
              >
                <img src={`./samples/${s.file}`} alt={s.title} className="aspect-square w-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        {error && (
          <p className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800" role="alert">
            Detection did not run: {error}. Add the items you see with “+ Add missed item” to finish this audit by hand.
          </p>
        )}
        {photo && !busy && (
          <>
            {timing || detections.length > 0 ? (
              <ScorePanel score={score} />
            ) : (
              <p className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-600">No cart decision yet: nothing has been detected or added.</p>
            )}
            {timing && (
              <p className="text-xs text-slate-500">
                {detections.length} items found in {(timing.ms / 1000).toFixed(1)} s on {timing.backend.toUpperCase()} · {pack.name} rules checked{' '}
                {pack.checked}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
                onClick={printTag}
                disabled={!canAct}
              >
                Print feedback tag (PDF)
              </button>
              <button
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold disabled:opacity-40"
                onClick={save}
                disabled={!canAct}
              >
                {savedId === null ? 'Save audit' : 'Update saved audit'}
              </button>
              <select
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                value={addItem ?? ''}
                onChange={(e) => setAddItem(e.target.value || null)}
                aria-label="Add a missed item"
              >
                <option value="">+ Add missed item…</option>
                {vocabulary.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.label}
                  </option>
                ))}
              </select>
            </div>
            {pendingContaminant && (
              <p className="text-xs font-medium text-violet-800">Confirm or remove the dashed contaminant(s) before printing or saving.</p>
            )}
            {addItem && <p className="text-xs text-blue-700">Tap the photo where the {getItemLabel(addItem)} is.</p>}
            {saved && <p className="text-xs text-green-700">{saved}</p>}
            <ol className="space-y-2">
              {verdicts.map((v, i) => (
                <VerdictRow
                  key={v.detection.id}
                  v={v}
                  index={i}
                  onConfirm={() => update(v.detection.id, { manual: true })}
                  onRelabel={(itemId) => update(v.detection.id, { itemId, manual: true })}
                  onRemove={() => update(v.detection.id, null)}
                  onHover={(on) => setHighlight(on ? v.detection.id : null)}
                />
              ))}
            </ol>
            {verdicts.length === 0 && <p className="text-sm text-slate-600">No items detected. Check the photo and add anything that was missed.</p>}
          </>
        )}
      </section>
    </div>
  );
}

function getItemLabel(id: string) {
  return vocabulary.items.find((i) => i.id === id)?.label.toLowerCase() ?? id;
}
