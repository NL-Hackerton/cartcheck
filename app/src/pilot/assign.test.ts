import { describe, expect, it } from 'vitest';
import { assignArms, cartsPerArm, diffInDiff, normInv } from './assign';

const carts = Array.from({ length: 30 }, (_, i) => ({ cartId: `C${i + 1}`, route: i < 15 ? 'R1' : 'R2' }));

describe('assignArms', () => {
  it('is reproducible from the seed and changes with it', () => {
    expect(assignArms(carts, 7)).toEqual(assignArms(carts, 7));
    expect(assignArms(carts, 7)).not.toEqual(assignArms(carts, 8));
  });

  it('balances arms within every route', () => {
    for (const route of ['R1', 'R2']) {
      const counts = { control: 0, educational: 0, community: 0 };
      for (const a of assignArms(carts, 3).filter((a) => a.route === route)) counts[a.arm]++;
      expect(Object.values(counts)).toEqual([5, 5, 5]);
    }
  });

  it('does not depend on input order', () => {
    const shuffled = [...carts].reverse();
    const key = (xs: { cartId: string; arm: string }[]) => xs.map((x) => `${x.cartId}:${x.arm}`).sort();
    expect(key(assignArms(shuffled, 11))).toEqual(key(assignArms(carts, 11)));
  });
});

describe('power calculation', () => {
  it('matches the textbook normal quantiles', () => {
    expect(normInv(0.975)).toBeCloseTo(1.959964, 5);
    expect(normInv(0.8)).toBeCloseTo(0.841621, 5);
  });

  it('matches a standard two-proportion sample size (0.30 vs 0.20 -> 294 per arm)', () => {
    expect(cartsPerArm(0.3, 0.2)).toBe(294);
  });

  it('needs more carts for smaller effects', () => {
    expect(cartsPerArm(0.3, 0.24)).toBeGreaterThan(cartsPerArm(0.3, 0.2));
  });
});

describe('diffInDiff', () => {
  it('subtracts the control trend', () => {
    const d = diffInDiff([
      { arm: 'control', before: 0.3, after: 0.28, nBefore: 100, nAfter: 100 },
      { arm: 'educational', before: 0.3, after: 0.22, nBefore: 100, nAfter: 100 },
    ]);
    expect(d.educational).toBeCloseTo(-0.06);
  });
});
