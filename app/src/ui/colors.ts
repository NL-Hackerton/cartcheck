import type { CartStatus } from '../audit/score';
import type { ItemVerdict } from '../rules/types';

export const STATUS_STYLE: Record<CartStatus, { label: string; color: string; bg: string }> = {
  ok: { label: 'OK to collect', color: '#15803d', bg: 'bg-green-50 border-green-300 text-green-900' },
  tag: { label: 'Collect + leave feedback tag', color: '#b45309', bg: 'bg-amber-50 border-amber-300 text-amber-900' },
  reject: { label: 'Do not collect — tag the cart', color: '#b91c1c', bg: 'bg-red-50 border-red-300 text-red-900' },
};

/** Box colour for one verdict on the annotated photo and the tag. */
export function verdictColor(v: ItemVerdict): string {
  if (v.needsReview) return '#7c3aed';
  if (v.rule.verdict === 'reject') return '#dc2626';
  if (v.rule.verdict === 'check') return '#ca8a04';
  return '#16a34a';
}
