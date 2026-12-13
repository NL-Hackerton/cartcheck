import { describe, expect, it } from 'vitest';
import type { ItemDef } from '../rules/types';
import { toDetections } from './postprocess';

const items: ItemDef[] = [
  { id: 'plastic_bag', label: 'Plastic bag', queries: ['a plastic bag', 'a trash bag'], threshold: 0.2 },
  { id: 'cardboard', label: 'Cardboard', queries: ['a cardboard box'], threshold: 0.3 },
];
const b = (x: number) => ({ xmin: x, ymin: 0, xmax: x + 10, ymax: 10 });

describe('toDetections', () => {
  it('maps queries to items and applies per-item thresholds', () => {
    const out = toDetections(
      [
        { label: 'a trash bag', score: 0.25, box: b(0) },
        { label: 'a cardboard box', score: 0.25, box: b(50) },
        { label: 'unknown query', score: 0.9, box: b(100) },
      ],
      items,
    );
    expect(out.map((d) => d.itemId)).toEqual(['plastic_bag']);
  });

  it('keeps one item per physical object across overlapping queries', () => {
    const out = toDetections(
      [
        { label: 'a plastic bag', score: 0.4, box: b(0) },
        { label: 'a cardboard box', score: 0.6, box: b(1) },
        { label: 'a trash bag', score: 0.35, box: b(40) },
      ],
      items,
    );
    expect(out.map((d) => [d.itemId, d.score])).toEqual([
      ['cardboard', 0.6],
      ['plastic_bag', 0.35],
    ]);
  });
});
