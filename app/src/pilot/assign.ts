export type Arm = 'control' | 'educational' | 'community';

export const ARMS: Arm[] = ['control', 'educational', 'community'];

/** Mulberry32: small deterministic PRNG so an assignment can be reproduced from its seed. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stratified random assignment: within each route, carts are shuffled and dealt
 * round-robin into the three arms, so every route has balanced arms.
 */
export function assignArms(carts: { cartId: string; route: string }[], seed: number): { cartId: string; route: string; arm: Arm }[] {
  const rand = mulberry32(seed);
  const byRoute = new Map<string, { cartId: string; route: string }[]>();
  for (const c of carts) {
    const list = byRoute.get(c.route) ?? [];
    list.push(c);
    byRoute.set(c.route, list);
  }
  const out: { cartId: string; route: string; arm: Arm }[] = [];
  for (const route of [...byRoute.keys()].sort()) {
    const list = [...byRoute.get(route)!].sort((a, b) => a.cartId.localeCompare(b.cartId));
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const offset = Math.floor(rand() * ARMS.length);
    list.forEach((c, i) => out.push({ ...c, arm: ARMS[(i + offset) % ARMS.length] }));
  }
  return out;
}

/** Inverse standard normal CDF (Acklam's rational approximation, |error| < 1.2e-9). */
export function normInv(p: number): number {
  if (p <= 0 || p >= 1) throw new Error('p must be in (0, 1)');
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -normInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/**
 * Carts needed per arm to detect a drop in the share of contaminated carts from
 * p1 to p2 with a two-sided two-proportion z-test.
 */
export function cartsPerArm(p1: number, p2: number, alpha = 0.05, power = 0.8): number {
  const za = normInv(1 - alpha / 2);
  const zb = normInv(power);
  const pbar = (p1 + p2) / 2;
  const num = za * Math.sqrt(2 * pbar * (1 - pbar)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil((num * num) / ((p1 - p2) * (p1 - p2)));
}

export interface ArmSummary {
  arm: Arm;
  before: number;
  after: number;
  nBefore: number;
  nAfter: number;
}

/**
 * Difference-in-differences of the contaminated-cart share for each treatment arm
 * against control: (after - before)_arm - (after - before)_control. Negative = fewer
 * contaminated carts than control's trend.
 */
export function diffInDiff(rows: ArmSummary[]): Partial<Record<Arm, number>> {
  const control = rows.find((r) => r.arm === 'control');
  if (!control) return {};
  const base = control.after - control.before;
  const out: Partial<Record<Arm, number>> = {};
  for (const r of rows) if (r.arm !== 'control') out[r.arm] = r.after - r.before - base;
  return out;
}
