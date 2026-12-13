import { BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, LineElement, PointElement, Tooltip } from 'chart.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { getItem } from '../rules/engine';
import { contaminantCounts, download, toCsv, weeklyRouteShare } from '../store/analysis';
import { db, type AuditRecord } from '../store/db';
import { SYNTHETIC_ASSUMPTIONS, syntheticAudits } from '../store/synthetic';
import { STATUS_STYLE } from './colors';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend);

const PALETTE = ['#1d4ed8', '#b45309', '#047857', '#7c3aed', '#be123c', '#0f766e'];

export async function loadSyntheticData() {
  const { audits, pilot } = syntheticAudits();
  await clearSyntheticData();
  await db.transaction('rw', db.audits, db.pilot, async () => {
    await db.audits.bulkAdd(audits);
    await db.pilot.bulkPut(pilot);
  });
}

export async function clearSyntheticData() {
  await db.transaction('rw', db.audits, db.pilot, async () => {
    const synthetic = await db.audits.filter((a) => a.synthetic).primaryKeys();
    await db.audits.bulkDelete(synthetic);
    const syntheticCarts = await db.pilot.filter((c) => c.synthetic === true).primaryKeys();
    await db.pilot.bulkDelete(syntheticCarts);
  });
}

function Thumb({ audit }: { audit: AuditRecord }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!audit.photo) return;
    const u = URL.createObjectURL(audit.photo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [audit.photo]);
  return url ? <img src={url} alt="" className="h-10 w-10 rounded object-cover" /> : <div className="h-10 w-10 rounded bg-slate-200" />;
}

export function RoutesPage() {
  const audits = useLiveQuery(() => db.audits.orderBy('createdAt').toArray(), []) ?? [];
  const [includeSynthetic, setIncludeSynthetic] = useState(true);
  const shown = useMemo(() => audits.filter((a) => includeSynthetic || !a.synthetic), [audits, includeSynthetic]);
  const hasSynthetic = audits.some((a) => a.synthetic);
  const { weeks, series } = useMemo(() => weeklyRouteShare(shown), [shown]);
  const counts = useMemo(() => contaminantCounts(shown).slice(0, 8), [shown]);
  const routes = useMemo(() => {
    const by = new Map<string, AuditRecord[]>();
    for (const a of shown) by.set(a.route, [...(by.get(a.route) ?? []), a]);
    return [...by.entries()].sort();
  }, [shown]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Routes</h2>
        <span className="text-sm text-slate-500">{shown.length} audits</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {hasSynthetic ? (
            <button className="rounded border border-slate-300 bg-white px-3 py-1 text-sm" onClick={clearSyntheticData}>
              Remove synthetic demo data
            </button>
          ) : (
            <button className="rounded border border-slate-300 bg-white px-3 py-1 text-sm" onClick={loadSyntheticData}>
              Load synthetic demo data
            </button>
          )}
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={includeSynthetic} onChange={(e) => setIncludeSynthetic(e.target.checked)} /> include synthetic
          </label>
          <button
            className="rounded bg-slate-900 px-3 py-1 text-sm font-semibold text-white disabled:opacity-40"
            disabled={shown.length === 0}
            onClick={() => download(`cartcheck-audits-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(shown))}
          >
            Export CSV
          </button>
        </div>
      </div>

      {hasSynthetic && includeSynthetic && (
        <p className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
          <b>Synthetic demo data.</b> {SYNTHETIC_ASSUMPTIONS.routes.length} routes × {SYNTHETIC_ASSUMPTIONS.cartsPerRoute} carts ×{' '}
          {SYNTHETIC_ASSUMPTIONS.weeks} weeks, generated from assumptions (30% of carts contaminated at baseline, −20% relative in tagged arms after
          week {SYNTHETIC_ASSUMPTIONS.interventionWeek}). It shows how the dashboard works; it is not a measured result.
        </p>
      )}

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
          No audits yet. Save an audit on the Audit tab, or load the synthetic demo data to see the dashboard.
        </p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <h3 className="text-sm font-semibold">Carts with contaminants, by week</h3>
              <Line
                data={{
                  labels: weeks.map((w) => new Date(w).toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' })),
                  datasets: series.map((s, i) => ({
                    label: s.route,
                    data: s.values.map((v) => (v === null ? null : Math.round(v * 1000) / 10)),
                    borderColor: PALETTE[i % PALETTE.length],
                    backgroundColor: PALETTE[i % PALETTE.length],
                    spanGaps: true,
                  })),
                }}
                options={{ scales: { y: { min: 0, title: { display: true, text: '% of audited carts' } } } }}
              />
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <h3 className="text-sm font-semibold">Most common contaminants</h3>
              <Bar
                data={{
                  labels: counts.map(([id]) => getItem(id).label),
                  datasets: [{ label: 'items found', data: counts.map(([, n]) => n), backgroundColor: '#b91c1c' }],
                }}
                options={{ indexAxis: 'y', plugins: { legend: { display: false } } }}
              />
            </div>
          </div>

          <table className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white text-sm">
            <thead className="bg-slate-100 text-left text-xs uppercase text-slate-600">
              <tr>
                <th className="p-2">Route</th>
                <th className="p-2">Audits</th>
                <th className="p-2">Carts with contaminants</th>
                <th className="p-2">Not collected</th>
                <th className="p-2">Last audit</th>
              </tr>
            </thead>
            <tbody>
              {routes.map(([route, rows]) => (
                <tr key={route} className="border-t border-slate-100">
                  <td className="p-2 font-medium">{route}</td>
                  <td className="p-2 tabular-nums">{rows.length}</td>
                  <td className="p-2 tabular-nums">{Math.round((rows.filter((a) => a.contaminants > 0).length / rows.length) * 100)}%</td>
                  <td className="p-2 tabular-nums">{rows.filter((a) => a.status === 'reject').length}</td>
                  <td className="p-2">{new Date(rows[rows.length - 1].createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div>
            <h3 className="mb-1 text-sm font-semibold">Recent audits</h3>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {[...shown]
                .reverse()
                .slice(0, 12)
                .map((a) => (
                  <li key={a.id} className="flex items-center gap-3 p-2 text-sm">
                    <Thumb audit={a} />
                    <span className="w-28 font-medium">{a.cartId || '(no ID)'}</span>
                    <span className="w-12 text-slate-500">{a.route}</span>
                    <span className={`rounded border px-1.5 py-0.5 text-xs ${STATUS_STYLE[a.status].bg}`}>{STATUS_STYLE[a.status].label}</span>
                    <span className="truncate text-xs text-slate-500">
                      {a.items.filter((i) => i.verdict === 'reject').map((i) => getItem(i.itemId).label).join(', ') || 'clean'}
                    </span>
                    {a.synthetic && <span className="ml-auto text-[10px] uppercase text-amber-700">synthetic</span>}
                  </li>
                ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
