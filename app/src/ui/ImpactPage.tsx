import { useState } from 'react';

interface Field {
  key: string;
  label: string;
  unit: string;
  value: number;
  source: string;
  url?: string;
}

const FIELDS: Field[] = [
  { key: 'tons', label: 'Curbside recycling collected per year', unit: 'tons', value: 50000, source: 'Your program (example value)' },
  {
    key: 'contamination',
    label: 'Inbound contamination rate',
    unit: '%',
    value: 16.9,
    source: 'Average MRF inbound contamination, Recycling Partnership (2020), cited in OSTI report 3015366',
    url: 'https://www.osti.gov/servlets/purl/3015366',
  },
  { key: 'coverage', label: 'Share of routes audited with CartCheck', unit: '%', value: 25, source: 'Your rollout plan (example value)' },
  {
    key: 'reduction',
    label: 'Contamination reduction on audited routes',
    unit: '%',
    value: 22.5,
    source: 'East Lansing personalized cart feedback pilot (Recycling Partnership)',
    url: 'https://recyclingpartnership.org/case-study-personalized-recycling-education/',
  },
  {
    key: 'cost',
    label: 'Cost of handling a ton of contamination',
    unit: '$/ton',
    value: 140,
    source: 'Industry blog estimate (secondary source; replace with your MRF contract figure)',
    url: 'https://optimalwasteintelligence.com/posts/single-stream-recycling-contamination',
  },
];

export function ImpactPage() {
  const [v, setV] = useState<Record<string, number>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, f.value])));
  const contaminationTons = v.tons * (v.contamination / 100);
  const avoided = contaminationTons * (v.coverage / 100) * (v.reduction / 100);
  const saved = avoided * v.cost;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-lg font-semibold">Impact calculator</h2>
        <p className="text-sm text-slate-600">Every input is editable. Defaults come from the cited sources or are marked as example values.</p>
        {FIELDS.map((f) => (
          <label key={f.key} className="block text-sm">
            <span className="font-medium">{f.label}</span>
            <span className="ml-2 inline-flex items-center gap-1">
              <input
                type="number"
                step="any"
                className="w-28 rounded border border-slate-300 px-2 py-1 tabular-nums"
                value={v[f.key]}
                onChange={(e) => setV({ ...v, [f.key]: Number(e.target.value) })}
              />
              <span className="text-slate-500">{f.unit}</span>
            </span>
            <span className="block text-xs text-slate-500">
              {f.url ? (
                <a className="underline" href={f.url} target="_blank" rel="noreferrer">
                  {f.source}
                </a>
              ) : (
                f.source
              )}
            </span>
          </label>
        ))}
      </section>
      <section className="space-y-3">
        <div className="rounded-lg border border-green-300 bg-green-50 p-4">
          <div className="text-xs uppercase text-green-800">Contamination kept out of the recycling stream</div>
          <div className="text-4xl font-bold tabular-nums text-green-900">{Math.round(avoided).toLocaleString()} t/yr</div>
          <div className="mt-2 text-xs uppercase text-green-800">Handling cost avoided</div>
          <div className="text-3xl font-bold tabular-nums text-green-900">${Math.round(saved).toLocaleString()}/yr</div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <p className="font-mono text-xs">
            avoided = tons × contamination × coverage × reduction
            <br />= {v.tons.toLocaleString()} × {v.contamination}% × {v.coverage}% × {v.reduction}% = {avoided.toFixed(0)} t
            <br />
            cost = avoided × ${v.cost}/t
          </p>
          <p className="mt-2 text-xs text-slate-500">
            This is a planning estimate, not a measured CartCheck result. The pilot tab shows how to measure the real reduction on your own routes.
            Software cost is $0: the model runs in the auditor's browser and the site is static.
          </p>
        </div>
      </section>
    </div>
  );
}
