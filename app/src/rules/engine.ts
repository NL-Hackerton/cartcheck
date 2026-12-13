import itemsJson from './items.json';
import nyc from './packs/nyc.json';
import sf from './packs/sf.json';
import seattle from './packs/seattle.json';
import type { Detection, ItemDef, ItemVerdict, RulePack, Vocabulary } from './types';

export const vocabulary = itemsJson as Vocabulary;
export const packs: RulePack[] = [nyc, sf, seattle] as RulePack[];

const itemById = new Map<string, ItemDef>(vocabulary.items.map((i) => [i.id, i]));

export function getItem(id: string): ItemDef {
  const item = itemById.get(id);
  if (!item) throw new Error(`unknown item id: ${id}`);
  return item;
}

export function getPack(id: string): RulePack {
  const pack = packs.find((p) => p.id === id);
  if (!pack) throw new Error(`unknown rule pack: ${id}`);
  return pack;
}

const VERDICT_ORDER = { reject: 0, check: 1, accept: 2 } as const;

/**
 * A possible contaminant counts without confirmation only from this verifier probability;
 * below it the auditor must confirm, so a resident is never tagged on a guess.
 */
const AUTO = vocabulary.verification.autoProbability;

/**
 * Verdicts for every detection, ordered for display: contaminants first, then
 * "check locally", then accepted items; higher confidence first within a group.
 * Box numbers on the photo follow this order.
 */
export function judge(detections: Detection[], pack: RulePack): ItemVerdict[] {
  return detections
    .map((detection) => {
      const item = getItem(detection.itemId);
      const rule = pack.rules[item.id];
      if (!rule) throw new Error(`pack ${pack.id} has no rule for ${item.id}`);
      const source = pack.sources[rule.source];
      if (!source) throw new Error(`pack ${pack.id} rule ${item.id} cites missing source ${rule.source}`);
      const needsReview = !detection.manual && rule.verdict === 'reject' && detection.score < AUTO;
      return { detection, item, rule, source, needsReview };
    })
    .sort(
      (a, b) =>
        VERDICT_ORDER[a.rule.verdict] - VERDICT_ORDER[b.rule.verdict] ||
        Number(a.needsReview) - Number(b.needsReview) ||
        (b.detection.manual ? 1 : b.detection.score) - (a.detection.manual ? 1 : a.detection.score),
    );
}
