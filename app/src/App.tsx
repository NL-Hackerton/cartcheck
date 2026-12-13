import { useState } from 'react';
import { AboutPage } from './ui/AboutPage';
import { AuditPage } from './ui/AuditPage';
import { ImpactPage } from './ui/ImpactPage';
import { PilotPage } from './ui/PilotPage';
import { RoutesPage } from './ui/RoutesPage';

const TABS = [
  { id: 'audit', label: 'Audit a cart' },
  { id: 'routes', label: 'Routes' },
  { id: 'pilot', label: 'Pilot' },
  { id: 'impact', label: 'Impact' },
  { id: 'about', label: 'How it works' },
] as const;

type Tab = (typeof TABS)[number]['id'];

export default function App() {
  const [tab, setTab] = useState<Tab>(() => {
    const hash = location.hash.slice(1);
    return (TABS.find((t) => t.id === hash)?.id ?? 'audit') as Tab;
  });
  const go = (t: Tab) => {
    setTab(t);
    history.replaceState(null, '', `#${t}`);
  };
  return (
    <div className="min-h-full">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <img src="./favicon.svg" alt="" className="h-7 w-7" />
            <div>
              <h1 className="text-base font-bold leading-tight">CartCheck</h1>
              <p className="text-xs leading-tight text-slate-500">One photo → contaminants, the local rule, and a feedback tag</p>
            </div>
          </div>
          <nav className="flex flex-wrap gap-1" aria-label="Sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.id ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => go(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-4">
        {tab === 'audit' && <AuditPage />}
        {tab === 'routes' && <RoutesPage />}
        {tab === 'pilot' && <PilotPage />}
        {tab === 'impact' && <ImpactPage />}
        {tab === 'about' && <AboutPage />}
      </main>
      <footer className="mx-auto max-w-6xl px-4 pb-6 text-xs text-slate-500">
        Runs entirely in your browser. Photos and audits stay on this device. Open source (MIT).
      </footer>
    </div>
  );
}
