import type { Box, Detection, ItemDef } from '../rules/types';

/** Raw detector output: one box per (query, region) above the global floor. */
export interface RawDetection {
  label: string;
  score: number;
  box: Box;
}

export function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a.xmax, b.xmax) - Math.max(a.xmin, b.xmin));
  const iy = Math.max(0, Math.min(a.ymax, b.ymax) - Math.max(a.ymin, b.ymin));
  const inter = ix * iy;
  const areaA = (a.xmax - a.xmin) * (a.ymax - a.ymin);
  const areaB = (b.xmax - b.xmin) * (b.ymax - b.ymin);
  const union = areaA + areaB - inter;
  return union <= 0 ? 0 : inter / union;
}

/** Every query string sent to the detector, in vocabulary order. */
export function allQueries(items: ItemDef[]): string[] {
  return items.flatMap((i) => i.queries);
}

/**
 * Map query labels back to item ids, drop detections under each item's
 * threshold, then suppress overlapping boxes across items so one physical
 * object yields one item (highest score wins).
 */
export function toDetections(raw: RawDetection[], items: ItemDef[], nmsIou = 0.5): Detection[] {
  const queryToItem = new Map<string, ItemDef>();
  for (const item of items) for (const q of item.queries) queryToItem.set(q, item);

  const candidates = raw
    .map((r) => ({ r, item: queryToItem.get(r.label) }))
    .filter((c): c is { r: RawDetection; item: ItemDef } => !!c.item && c.r.score >= c.item.threshold)
    .sort((a, b) => b.r.score - a.r.score);

  const kept: Detection[] = [];
  for (const { r, item } of candidates) {
    if (kept.some((k) => iou(k.box, r.box) >= nmsIou)) continue;
    kept.push({ id: `d${kept.length + 1}`, itemId: item.id, score: r.score, box: r.box });
  }
  return kept;
}
