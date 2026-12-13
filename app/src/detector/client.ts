import { vocabulary } from '../rules/engine';
import verifierText from '../rules/siglip-text.json';
import type { Box, Detection } from '../rules/types';
import { allQueries, toDetections, type RawDetection } from './postprocess';
import { loadOptionsFromUrl, type Backend, type WorkerRequest, type WorkerResponse } from './protocol';
import { classProbabilities, promptLogits, type VerifierText } from './verify';

const TEXT = verifierText as VerifierText;
const V = vocabulary.verification;

export interface LoadProgress {
  loaded: number;
  total: number;
}

export interface ReadyInfo {
  backend: Backend;
  dtype: string;
  loadMs: number;
}

export interface RawResult {
  detections: RawDetection[];
  inferenceMs: number;
  backend: Backend;
}

/** A stage-1 candidate with the verifier's prompt logits (the evidence behind each decision). */
export interface Candidate {
  proposedItem: string;
  proposedScore: number;
  box: Box;
  logits: number[];
}

export interface Analysis {
  candidates: Candidate[];
  detectMs: number;
  verifyMs: number;
  backend: Backend;
}

export interface DetectResult {
  detections: Detection[];
  inferenceMs: number;
  backend: Backend;
}

type Pending =
  | { kind: 'detect'; resolve: (r: RawResult) => void; reject: (e: Error) => void }
  | { kind: 'embed'; resolve: (r: { embeddings: number[][]; inferenceMs: number }) => void; reject: (e: Error) => void };

/** Owns the inference worker; one instance per page. */
export class DetectorClient {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private files = new Map<string, LoadProgress>();
  private ready = Promise.withResolvers<ReadyInfo>();
  private loadRequested = false;
  onProgress: (p: LoadProgress) => void = () => {};

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => this.handle(e.data);
    // A crashed worker (script load failure, out of memory) must not leave callers waiting forever.
    this.worker.onerror = (e: ErrorEvent) => {
      e.preventDefault();
      const err = new Error(`Detector worker failed: ${e.message || 'unknown error'}`);
      this.ready.reject(err);
      this.ready = Promise.withResolvers<ReadyInfo>();
      this.loadRequested = false;
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
  }

  private take(requestId: number): Pending | undefined {
    const p = this.pending.get(requestId);
    this.pending.delete(requestId);
    return p;
  }

  private handle(msg: WorkerResponse) {
    switch (msg.type) {
      case 'progress': {
        this.files.set(msg.file, { loaded: msg.loaded, total: msg.total });
        let loaded = 0;
        let total = 0;
        for (const f of this.files.values()) {
          loaded += f.loaded;
          total += f.total;
        }
        this.onProgress({ loaded, total });
        break;
      }
      case 'ready':
        this.ready.resolve(msg);
        break;
      case 'result': {
        const p = this.take(msg.requestId);
        if (p?.kind === 'detect') p.resolve({ detections: msg.detections, inferenceMs: msg.inferenceMs, backend: msg.backend });
        break;
      }
      case 'embeddings': {
        const p = this.take(msg.requestId);
        if (p?.kind === 'embed') p.resolve({ embeddings: msg.embeddings, inferenceMs: msg.inferenceMs });
        break;
      }
      case 'error': {
        const err = new Error(msg.message);
        if (msg.requestId === undefined) {
          this.ready.reject(err);
          // Allow a retry after a failed load.
          this.ready = Promise.withResolvers<ReadyInfo>();
          this.loadRequested = false;
          return;
        }
        this.take(msg.requestId)?.reject(err);
        break;
      }
    }
  }

  load(): Promise<ReadyInfo> {
    const ready = this.ready.promise;
    if (!this.loadRequested) {
      this.loadRequested = true;
      this.worker.postMessage({ type: 'load', options: loadOptionsFromUrl(location.href) } satisfies WorkerRequest);
    }
    return ready;
  }

  /** Stage 1 only: every box above `floor` with its query label. */
  async detectRaw(image: Blob, floor: number): Promise<RawResult> {
    const bitmap = await createImageBitmap(image);
    const requestId = this.nextId++;
    const { promise, resolve, reject } = Promise.withResolvers<RawResult>();
    this.pending.set(requestId, { kind: 'detect', resolve, reject });
    this.worker.postMessage(
      { type: 'detect', requestId, image: bitmap, queries: allQueries(vocabulary.items), floor } satisfies WorkerRequest,
      [bitmap],
    );
    return promise;
  }

  private async embed(image: Blob, boxes: Box[]): Promise<{ embeddings: number[][]; inferenceMs: number }> {
    if (boxes.length === 0) return { embeddings: [], inferenceMs: 0 };
    const bitmap = await createImageBitmap(image);
    const requestId = this.nextId++;
    const { promise, resolve, reject } = Promise.withResolvers<{ embeddings: number[][]; inferenceMs: number }>();
    this.pending.set(requestId, { kind: 'embed', resolve, reject });
    this.worker.postMessage({ type: 'embed', requestId, image: bitmap, boxes, padding: V.cropPadding } satisfies WorkerRequest, [bitmap]);
    return promise;
  }

  /** Both stages: candidates from the detector, each with the verifier's prompt logits. */
  async analyze(image: Blob): Promise<Analysis> {
    const floor = Math.min(...vocabulary.items.map((i) => i.threshold));
    const raw = await this.detectRaw(image, floor);
    const proposals = toDetections(raw.detections, vocabulary.items).slice(0, V.maxCandidates);
    const { embeddings, inferenceMs } = await this.embed(
      image,
      proposals.map((p) => p.box),
    );
    return {
      candidates: proposals.map((p, i) => ({
        proposedItem: p.itemId,
        proposedScore: p.score,
        box: p.box,
        logits: promptLogits(embeddings[i], TEXT),
      })),
      detectMs: raw.inferenceMs,
      verifyMs: inferenceMs,
      backend: raw.backend,
    };
  }

  /** Items found in the photo: candidates the verifier confirms at or above the display probability. */
  async detect(image: Blob): Promise<DetectResult> {
    const a = await this.analyze(image);
    return { detections: decide(a.candidates), inferenceMs: a.detectMs + a.verifyMs, backend: a.backend };
  }
}

/**
 * Keep a candidate when the verifier gives its proposed item at least the display
 * probability; that probability becomes the item's score (mirrors eval/cart_eval.py).
 */
export function decide(candidates: Candidate[]): Detection[] {
  const out: Detection[] = [];
  for (const c of candidates) {
    const p = classProbabilities(c.logits, TEXT.owners, vocabulary.items).get(c.proposedItem) ?? 0;
    if (p >= V.minProbability) out.push({ id: `d${out.length + 1}`, itemId: c.proposedItem, score: p, box: c.box });
  }
  return out;
}
