import type { ItemDef } from '../rules/types';

/** Text side of the SigLIP 2 verifier, precomputed by eval/verify_crops.py. */
export interface VerifierText {
  model: string;
  template: string;
  logit_scale: number;
  logit_bias: number;
  prompts: string[];
  /** Item id (or "background") that each prompt belongs to. */
  owners: string[];
  /** L2-normalised text embeddings, one per prompt. */
  embeddings: number[][];
}

export const BACKGROUND = 'background';

/** SigLIP logits of one L2-normalised image embedding against every prompt. */
export function promptLogits(embedding: ArrayLike<number>, text: VerifierText): number[] {
  return text.embeddings.map((t) => {
    let dot = 0;
    for (let i = 0; i < t.length; i++) dot += t[i] * embedding[i];
    return dot * text.logit_scale + text.logit_bias;
  });
}

/**
 * Probability of each class (every item plus "background"): each class takes its best
 * prompt logit, then a softmax across classes. Mirrors item_probs() in eval/verify_eval.py.
 */
export function classProbabilities(logits: number[], owners: string[], items: ItemDef[]): Map<string, number> {
  const best = new Map<string, number>([...items.map((i) => [i.id, -Infinity] as const), [BACKGROUND, -Infinity]]);
  owners.forEach((o, i) => {
    if (logits[i] > (best.get(o) ?? -Infinity)) best.set(o, logits[i]);
  });
  const max = Math.max(...best.values());
  let z = 0;
  const ex = new Map<string, number>();
  for (const [k, v] of best) {
    const e = Math.exp(v - max);
    ex.set(k, e);
    z += e;
  }
  for (const [k, v] of ex) ex.set(k, v / z);
  return ex;
}
