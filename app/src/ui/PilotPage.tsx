import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { ARMS, assignArms, cartsPerArm } from '../pilot/assign';
import { download, pilotSummary } from '../store/analysis';
import { db } from '../store/db';
import { SYNTHETIC_ASSUMPTIONS } from '../store/synthetic';
import summary from '../data/eval-summary.json';

/** Sensitivity and specificity of the automatic flags on the held-out cart photos (NYC rules). */
const heldOutNyc = summary.cart?.heldOut?.cities.find((c) => c.city === 'New York City') ?? null;
const autoSe = heldOutNyc ? heldOutNyc.autoFlagRecall : null;
const autoSp = heldOutNyc ? heldOutNyc.cleanPassed / heldOutNyc.cleanTotal : null;

const ARM_LABEL = { control: 'Control (no tag)', educational: 'Educational tag', community: 'Community-norm tag' } as const;

function pct(v: number) {
  return Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : '—';
}

export function PilotPage() {
  const pilot = useLiveQuery(() => db.pilot.toArray(), []) ?? [];
  const audits = useLiveQuery(() => db.audits.toArray(), []) ?? [];
  const [text, setText] = useState('');
  const [seed, setSeed] = useState(2026);
  const [p1, setP1] = useState(30);
  const [drop, setDrop] = useState(20);
  const firstAudit = audits.length ? Math.min(...audits.map((a) => a.createdAt)) : Date.now();
  const defaultStart = new Date(firstAudit + SYNTHETIC_ASSUMPTIONS.interventionWeek * 7 * 86400000).toISOString().slice(0, 10);
  const [start, setStart] = useState('');
  const startAt = new Date(start || defaultStart).getTime();
  const n = useMemo(() => {
    const target = (p1 / 100) * (1 - drop / 100);
    return p1 > 0 && p1 < 100 && drop > 0 && drop < 100 ? cartsPerArm(p1 / 100, target) : null;
  }, [p1, drop]);
  // Arms come from the pilot table (so audits saved before assignment still count). Real
  // pilot audits are used when there are any; otherwise the synthetic demo records.
  const pilotAudits = useMemo(() => {
    const armOf = new Map(pilot.map((c) => [c.cartId, c.arm]));
    const withArm = audits.map((a) => ({ ...a, arm: armOf.get(a.cartId) ?? a.arm })).filter((a) => a.arm);
    const real = withArm.filter((a) => !a.synthetic);
    return real.length > 0 ? real : withArm;
  }, [audits, pilot]);
  const summary = useMemo(() => pilotSummary(pilotAudits, startAt), [pilotAudits, startAt]);
  const synthetic = pilotAudits.some((a) => a.synthetic);

  async function assign() {
    const seen = new Set<string>();
    const carts = text
      .split('\n')
      .map((l) => l.split(',').map((s) => s.trim()))
      .filter((p) => p[0] && p[0].toLowerCase() !== 'cart_id')
      .map(([cartId, route]) => ({ cartId, route: route || 'R1' }))
      .filter((c) => !seen.has(c.cartId) && seen.add(c.cartId));
    if (carts.length === 0) return;
    await db.pilot.bulkPut(assignArms(carts, seed));
  }

  const counts = ARMS.map((arm) => pilot.filter((c) => c.arm === arm).length);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold">1 · Randomize carts into arms</h2>
        <p className="text-sm text-slate-600">
          Same design as the Recycling Partnership / East Lansing cart-tagging study: control carts get no tag, the others get an educational or a
          community-norm tag. Assignment is stratified by route and reproducible from the seed.
        </p>
        <textarea
          className="h-32 w-full rounded border border-slate-300 p-2 font-mono text-xs"
          placeholder={'cart_id,route\nR1-001,R1\nR1-002,R1'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Cart list, one cart_id,route per line"
        />
        <div className="flex items-center gap-2">
          <label className="text-sm">
            Seed <input type="number" className="w-24 rounded border border-slate-300 px-2 py-1" value={seed} onChange={(e) => setSeed(Number(e.target.value))} />
          </label>
          <button className="rounded bg-blue-700 px-3 py-1.5 text-sm font-semibold text-white" onClick={assign}>
            Assign arms
          </button>
          <button
            className="rounded border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-40"
            disabled={pilot.length === 0}
            onClick={() => download('cartcheck-pilot-arms.csv', ['cart_id,route,arm', ...pilot.map((c) => `${c.cartId},${c.route},${c.arm}`)].join('\n'))}
          >
            Export
          </button>
        </div>
        <p className="text-sm">
          {pilot.length} carts assigned:{' '}
          {ARMS.map((arm, i) => (
            <span key={arm} className="mr-2">
              {ARM_LABEL[arm]} <b>{counts[i]}</b>
            </span>
          ))}
        </p>
        <p className="text-xs text-slate-500">When an auditor saves a cart that is in the pilot, its arm is stored with the audit and its tag uses that arm's message.</p>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold">2 · How many carts do you need?</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          <label>
            Carts contaminated at baseline (%)
            <input type="number" className="mt-0.5 block w-24 rounded border border-slate-300 px-2 py-1" value={p1} onChange={(e) => setP1(Number(e.target.value))} />
          </label>
          <label>
            Relative reduction to detect (%)
            <input type="number" className="mt-0.5 block w-24 rounded border border-slate-300 px-2 py-1" value={drop} onChange={(e) => setDrop(Number(e.target.value))} />
          </label>
        </div>
        <p className="text-sm">
          {n === null ? (
            'Enter percentages between 0 and 100.'
          ) : (
            <>
              <b className="text-2xl tabular-nums">{n}</b> carts per arm ({n * 3} total) to detect a drop from {p1}% to {(p1 * (1 - drop / 100)).toFixed(1)}% in one tag arm
              versus control (two-sided two-proportion test, α = 0.05, power = 0.8). Treat it as a lower bound: comparing two tag arms and audits
              clustered by route need more carts.
            </>
          )}
        </p>
        <p className="text-xs text-slate-500">
          Defaults are assumptions: 30% of carts contaminated at baseline; 20% relative reduction as the success bar (East Lansing reported 22.5%).
        </p>
        {autoSe !== null && autoSp !== null && (
          <p className="text-xs text-slate-500">
            Measure the pilot with reviewed audits: the auditor checks every flagged item and adds missed ones before saving. On our held-out photos
            the model's automatic flags alone had sensitivity {autoSe.toFixed(2)} and specificity {autoSp.toFixed(2)}; errors like these shrink a
            true difference between arms to about {(autoSe + autoSp - 1).toFixed(2)} of its size, which would need about{' '}
            {Math.round(1 / (autoSe + autoSp - 1) ** 2)} times as many carts.
          </p>
        )}
      </section>

      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
        <h2 className="text-lg font-semibold">3 · Read the result: difference-in-differences</h2>
        {synthetic && (
          <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
            Computed on <b>synthetic demo data</b> generated with an assumed effect. Real numbers come from your own audits.
          </p>
        )}
        <label className="text-sm">
          Tags started on <input type="date" className="rounded border border-slate-300 px-2 py-1" value={start || defaultStart} onChange={(e) => setStart(e.target.value)} />
        </label>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="py-1">Arm</th>
              <th>Carts with contaminants — before</th>
              <th>after</th>
              <th>change</th>
              <th>vs control (DiD)</th>
            </tr>
          </thead>
          <tbody>
            {summary.rows.map((r) => (
              <tr key={r.arm} className="border-t border-slate-100">
                <td className="py-1.5 font-medium">{ARM_LABEL[r.arm]}</td>
                <td className="tabular-nums">
                  {pct(r.before)} <span className="text-xs text-slate-400">n={r.nBefore}</span>
                </td>
                <td className="tabular-nums">
                  {pct(r.after)} <span className="text-xs text-slate-400">n={r.nAfter}</span>
                </td>
                <td className="tabular-nums">{Number.isFinite(r.after - r.before) ? `${((r.after - r.before) * 100).toFixed(1)} pts` : '—'}</td>
                <td className="tabular-nums font-semibold">
                  {r.arm === 'control' ? 'baseline' : summary.did[r.arm] !== undefined && Number.isFinite(summary.did[r.arm]!) ? `${(summary.did[r.arm]! * 100).toFixed(1)} pts` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-500">
          DiD = (after − before) in the tag arm minus (after − before) in control. It removes route-wide trends (season, holidays) that affect all carts.
        </p>
      </section>
    </div>
  );
}
