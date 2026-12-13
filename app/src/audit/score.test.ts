import { describe, expect, it } from 'vitest';
import { getPack, judge, packs, vocabulary } from '../rules/engine';
import type { Detection } from '../rules/types';
import { scoreCart, unionArea } from './score';

const box = (x: number, y: number, w: number, h: number) => ({ xmin: x, ymin: y, xmax: x + w, ymax: y + h });
const det = (itemId: string, score: number, b = box(0, 0, 10, 10), manual = false): Detection => ({
  id: `${itemId}-${score}`,
  itemId,
  score,
  box: b,
  manual,
});

describe('rule packs', () => {
  it('cover every vocabulary item and cite an existing source', () => {
    for (const pack of packs) {
      for (const item of vocabulary.items) {
        const rule = pack.rules[item.id];
        expect(rule, `${pack.id}/${item.id}`).toBeDefined();
        expect(pack.sources[rule.source], `${pack.id}/${item.id} source`).toBeDefined();
        expect(pack.sources[rule.source], `${pack.id}/${item.id} source`).toBeDefined();
        expect(pack.sources[pack.guide], `${pack.id} guide`).toBeDefined();
      }
    }
  });

  it('give different verdicts for the same detection in different cities', () => {
    const pizza = [det('pizza_box', 0.9)];
    expect(judge(pizza, getPack('nyc'))[0].rule.verdict).toBe('accept');
    expect(judge(pizza, getPack('sf'))[0].rule.verdict).toBe('reject');
    expect(judge(pizza, getPack('seattle'))[0].rule.verdict).toBe('reject');
  });
});

describe('scoreCart', () => {
  const nyc = getPack('nyc');

  it('is ok when only accepted items are present', () => {
    const s = scoreCart(judge([det('plastic_bottle', 0.9), det('metal_can', 0.9, box(20, 0, 10, 10))], nyc));
    expect(s.status).toBe('ok');
    expect(s.contaminants).toBe(0);
    expect(s.itemShare).toBe(0);
  });

  it('tags a cart with a single non-hazard contaminant', () => {
    const s = scoreCart(
      judge([det('plastic_bag', 0.9, box(0, 0, 10, 10)), det('cardboard', 0.9, box(20, 0, 40, 40))], nyc),
    );
    expect(s.status).toBe('tag');
    expect(s.contaminants).toBe(1);
    expect(s.itemShare).toBeCloseTo(0.5);
  });

  it('refuses collection for hazards even when they are a small share', () => {
    const s = scoreCart(judge([det('battery', 0.9, box(0, 0, 2, 2)), det('cardboard', 0.9, box(10, 10, 80, 80))], nyc));
    expect(s.status).toBe('reject');
    expect(s.hazards).toEqual(['Battery']);
  });

  it('refuses collection when contaminants dominate the visible area', () => {
    const s = scoreCart(judge([det('plastic_bag', 0.9, box(0, 0, 60, 60)), det('metal_can', 0.9, box(70, 0, 10, 10))], nyc));
    expect(s.areaShare).toBeGreaterThan(0.25);
    expect(s.status).toBe('reject');
  });

  it('does not count low-confidence contaminants until confirmed', () => {
    const weakScore = vocabulary.verification.autoProbability - 0.1;
    const weak = judge([det('plastic_bag', weakScore)], nyc);
    expect(weak[0].needsReview).toBe(true);
    expect(scoreCart(weak).status).toBe('ok');
    expect(scoreCart(weak).pendingReview).toBe(1);
    const confirmed = judge(
      [det('plastic_bag', weakScore, box(0, 0, 10, 10), true), det('cardboard', 0.9, box(20, 0, 40, 40))],
      nyc,
    );
    expect(scoreCart(confirmed).status).toBe('tag');
  });

  it('never holds accepted items for review', () => {
    expect(judge([det('cardboard', 0.51)], nyc)[0].needsReview).toBe(false);
  });

  it('treats "check locally" rules as neither accepted nor contaminant', () => {
    const s = scoreCart(judge([det('carton', 0.9)], getPack('seattle')));
    expect(s.unclear).toBe(1);
    expect(s.status).toBe('ok');
  });
});

describe('unionArea', () => {
  it('does not double count overlapping boxes', () => {
    expect(unionArea([box(0, 0, 40, 40), box(0, 0, 40, 40)], 1)).toBe(1600);
    expect(unionArea([box(0, 0, 40, 40), box(20, 0, 40, 40)], 1)).toBe(2400);
  });
});
