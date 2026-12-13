import { describe, expect, it } from 'vitest';
import type { ItemDef } from '../rules/types';
import { classProbabilities } from './verify';

const items: ItemDef[] = [
  { id: 'plastic_bag', label: 'Plastic bag', queries: ['a plastic bag', 'a trash bag'], threshold: 0.1 },
  { id: 'plastic_bottle', label: 'Plastic bottle', queries: ['a plastic bottle'], threshold: 0.1 },
];
const owners = ['plastic_bag', 'plastic_bag', 'plastic_bottle', 'background'];

describe('classProbabilities', () => {
  it('scores each item by its best prompt and normalises across items and background', () => {
    const p = classProbabilities([-5, 2, 0, -1], owners, items);
    expect(p.get('plastic_bag')).toBeGreaterThan(p.get('plastic_bottle')!);
    const total = [...p.values()].reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 6);
  });

  it('gives a proposed item a low probability when the crop looks like background', () => {
    const p = classProbabilities([-3, -3, -2, 5], owners, items);
    expect(p.get('plastic_bag')!).toBeLessThan(0.01);
    expect(p.get('background')!).toBeGreaterThan(0.9);
  });
});
