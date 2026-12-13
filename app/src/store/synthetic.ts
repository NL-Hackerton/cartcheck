import { assignArms, type Arm } from '../pilot/assign';
import { getPack } from '../rules/engine';
import type { AuditRecord, PilotCart } from './db';

/**
 * Deterministic SIMULATED audit history used only to demonstrate the dashboard and
 * the pilot analysis. Every record is flagged `synthetic: true` and the UI labels it.
 * Assumptions (not measurements): 30% of carts contaminated at baseline; after the
 * first two weeks the two tag arms fall by 20% relative and control by 3%. Each arm's
 * weekly share of contaminated carts is set to the assumed rate exactly (which carts
 * are contaminated is random), so the demo shows the assumption without sampling noise.
 */
export const SYNTHETIC_ASSUMPTIONS = {
  routes: ['R1', 'R2', 'R3'],
  cartsPerRoute: 60,
  weeks: 6,
  baseline: 0.3,
  interventionWeek: 2,
  relativeDrop: { control: 0.03, educational: 0.2, community: 0.2 } as Record<Arm, number>,
};

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CONTAMINANTS = ['plastic_bag', 'plastic_bag', 'plastic_film', 'food_waste', 'foam', 'tangler', 'textile'];
const ACCEPTED = ['plastic_bottle', 'metal_can', 'cardboard', 'paper', 'glass_bottle', 'plastic_container'];

export function syntheticAudits(now = Date.now(), seed = 2026): { audits: AuditRecord[]; pilot: PilotCart[] } {
  const A = SYNTHETIC_ASSUMPTIONS;
  const rand = rng(seed);
  const carts = A.routes.flatMap((route) =>
    Array.from({ length: A.cartsPerRoute }, (_, i) => ({ cartId: `SYN-${route}-${String(i + 1).padStart(3, '0')}`, route })),
  );
  const pilot = assignArms(carts, seed);
  const pack = getPack('nyc');
  const week = 7 * 24 * 3600 * 1000;
  const audits: AuditRecord[] = [];
  for (let w = 0; w < A.weeks; w++) {
    const t = now - (A.weeks - w) * week;
    // Pick exactly round(p * n) contaminated carts per arm this week.
    const contaminated = new Set<string>();
    for (const arm of ['control', 'educational', 'community'] as Arm[]) {
      const ids = pilot.filter((c) => c.arm === arm).map((c) => c.cartId);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      const p = w < A.interventionWeek ? A.baseline : A.baseline * (1 - A.relativeDrop[arm]);
      ids.slice(0, Math.round(p * ids.length)).forEach((id) => contaminated.add(id));
    }
    for (const c of pilot) {
      const bad = contaminated.has(c.cartId) ? 1 + Math.floor(rand() * 2) : 0;
      const items = [
        ...Array.from({ length: bad }, () => CONTAMINANTS[Math.floor(rand() * CONTAMINANTS.length)]),
        ...Array.from({ length: 3 + Math.floor(rand() * 4) }, () => ACCEPTED[Math.floor(rand() * ACCEPTED.length)]),
      ].map((itemId) => ({ itemId, verdict: pack.rules[itemId].verdict, manual: false }));
      const contaminants = items.filter((i) => i.verdict === 'reject').length;
      audits.push({
        createdAt: t + Math.floor(rand() * 8 * 3600 * 1000),
        city: 'nyc',
        route: c.route,
        cartId: c.cartId,
        arm: c.arm,
        status: contaminants === 0 ? 'ok' : contaminants >= 3 ? 'reject' : 'tag',
        contaminants,
        accepted: items.length - contaminants,
        itemShare: contaminants / items.length,
        areaShare: contaminants / items.length,
        items,
        synthetic: true,
      });
    }
  }
  return { audits, pilot: pilot.map((c) => ({ ...c, synthetic: true })) };
}
