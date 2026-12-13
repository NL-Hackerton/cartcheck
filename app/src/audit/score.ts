import type { Box, ItemVerdict } from '../rules/types';

export type CartStatus = 'ok' | 'tag' | 'reject';

export interface CartScore {
  status: CartStatus;
  /** Contaminant items counted (confirmed or high confidence). */
  contaminants: number;
  /** Accepted recyclables counted. */
  accepted: number;
  /** Items whose rule says "check locally". */
  unclear: number;
  /** Detections waiting for auditor confirmation. */
  pendingReview: number;
  /** Contaminant share of counted items, 0..1 (item-count proxy, not weight). */
  itemShare: number;
  /** Contaminant share of the union of counted box areas, 0..1 (area proxy, not weight). */
  areaShare: number;
  /** Items that trigger "do not collect" regardless of share (fire or hazard risk). */
  hazards: string[];
  reasons: string[];
}

/**
 * Policy used to turn counts into a cart decision. Values are assumptions
 * modelled on cart-tagging programs (tag for any contamination, refuse for
 * hazards or heavy contamination) and are configurable per program.
 */
export interface ScorePolicy {
  hazardItems: string[];
  rejectItemCount: number;
  rejectAreaShare: number;
}

export const DEFAULT_POLICY: ScorePolicy = {
  hazardItems: ['battery', 'electronics'],
  rejectItemCount: 3,
  rejectAreaShare: 0.25,
};

function area(b: Box): number {
  return Math.max(0, b.xmax - b.xmin) * Math.max(0, b.ymax - b.ymin);
}

/** Area of the union of boxes on a coarse grid; avoids double counting overlaps. */
export function unionArea(boxes: Box[], cell = 4): number {
  if (boxes.length === 0) return 0;
  if (boxes.length === 1) return area(boxes[0]);
  const xmin = Math.min(...boxes.map((b) => b.xmin));
  const ymin = Math.min(...boxes.map((b) => b.ymin));
  const xmax = Math.max(...boxes.map((b) => b.xmax));
  const ymax = Math.max(...boxes.map((b) => b.ymax));
  const cols = Math.max(1, Math.ceil((xmax - xmin) / cell));
  const rows = Math.max(1, Math.ceil((ymax - ymin) / cell));
  const grid = new Uint8Array(cols * rows);
  for (const b of boxes) {
    const c0 = Math.floor((b.xmin - xmin) / cell);
    const c1 = Math.ceil((b.xmax - xmin) / cell);
    const r0 = Math.floor((b.ymin - ymin) / cell);
    const r1 = Math.ceil((b.ymax - ymin) / cell);
    for (let r = r0; r < r1 && r < rows; r++) grid.fill(1, r * cols + c0, r * cols + Math.min(c1, cols));
  }
  let filled = 0;
  for (const v of grid) filled += v;
  return filled * cell * cell;
}

export function scoreCart(verdicts: ItemVerdict[], policy: ScorePolicy = DEFAULT_POLICY): CartScore {
  const counted = verdicts.filter((v) => !v.needsReview);
  const pendingReview = verdicts.length - counted.length;
  const bad = counted.filter((v) => v.rule.verdict === 'reject');
  const good = counted.filter((v) => v.rule.verdict === 'accept');
  const unclear = counted.filter((v) => v.rule.verdict === 'check').length;

  const decided = bad.length + good.length;
  const itemShare = decided === 0 ? 0 : bad.length / decided;
  const allArea = unionArea([...bad, ...good].map((v) => v.detection.box));
  const badArea = unionArea(bad.map((v) => v.detection.box));
  const areaShare = allArea === 0 ? 0 : Math.min(1, badArea / allArea);

  const hazards = [...new Set(bad.filter((v) => policy.hazardItems.includes(v.item.id)).map((v) => v.item.label))];
  const reasons: string[] = [];
  let status: CartStatus = 'ok';
  if (bad.length > 0) {
    status = 'tag';
    reasons.push(`${bad.length} item(s) not accepted in this cart`);
  }
  if (hazards.length > 0) {
    status = 'reject';
    reasons.push(`hazard: ${hazards.join(', ')}`);
  }
  if (bad.length >= policy.rejectItemCount) {
    status = 'reject';
    reasons.push(`${bad.length} contaminants (do not collect at ${policy.rejectItemCount} or more)`);
  }
  if (bad.length > 0 && areaShare >= policy.rejectAreaShare) {
    status = 'reject';
    reasons.push(`contaminants cover ${Math.round(areaShare * 100)}% of detected material`);
  }
  return {
    status,
    contaminants: bad.length,
    accepted: good.length,
    unclear,
    pendingReview,
    itemShare,
    areaShare,
    hazards,
    reasons,
  };
}
