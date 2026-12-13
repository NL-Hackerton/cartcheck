export type Verdict = 'accept' | 'reject' | 'check';

export interface ItemDef {
  id: string;
  label: string;
  queries: string[];
  threshold: number;
}

export interface VerificationConfig {
  /** Candidates (highest stage-1 score first) sent to the verifier. */
  maxCandidates: number;
  /** Extra margin around each box when cropping, as a fraction of its longer side. */
  cropPadding: number;
  /** A verified item is shown only from this probability. */
  minProbability: number;
  /** A possible contaminant counts without the auditor's confirmation from this probability. */
  autoProbability: number;
}

export interface Vocabulary {
  version: number;
  verification: VerificationConfig;
  items: ItemDef[];
}

export interface RuleSource {
  title: string;
  url: string;
}

export interface ItemRule {
  verdict: Verdict;
  where: string;
  source: string;
  quote: string;
}

export interface RulePack {
  id: string;
  name: string;
  agency: string;
  /** Key in `sources` of the page printed as the full sorting guide on the tag. */
  guide: string;
  checked: string;
  cartNote: string;
  sources: Record<string, RuleSource>;
  rules: Record<string, ItemRule>;
}

/** Box in original image pixel coordinates. */
export interface Box {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

/** One item found in the photo. */
export interface Detection {
  id: string;
  itemId: string;
  /** Verifier probability for `itemId` (0..1); 1 for items added by the auditor. */
  score: number;
  box: Box;
  /** Set when the auditor added or relabelled this item by hand. */
  manual?: boolean;
}

export interface ItemVerdict {
  detection: Detection;
  item: ItemDef;
  rule: ItemRule;
  source: RuleSource;
  /** Possible contaminants below the auto-count probability wait for the auditor's confirmation. */
  needsReview: boolean;
}
