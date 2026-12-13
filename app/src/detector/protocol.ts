import type { Box } from '../rules/types';
import type { RawDetection } from './postprocess';

/** Stage 1: open-vocabulary box proposals. */
export const MODEL_ID = 'onnx-community/owlv2-base-patch16-ensemble-ONNX';
/** Stage 2: crop verification (image tower only; text embeddings ship with the app). */
export const VERIFIER_ID = 'onnx-community/siglip2-base-patch16-224-ONNX';

export type Backend = 'webgpu' | 'wasm';

export interface LoadOptions {
  /** Absolute URL of a self-hosted model mirror (same layout as the Hub repos); null = Hugging Face Hub. */
  modelBase: string | null;
  /** Force the detector weight variant (e.g. "q8", "q4f16"); null = per-backend default. */
  dtype: string | null;
  /** Force the verifier weight variant (e.g. "q4", "q4f16", "fp16"); null = default. */
  verifierDtype: string | null;
  /** Force a backend; null = WebGPU when available, else WASM. */
  device: Backend | null;
}

export type WorkerRequest =
  | { type: 'load'; options: LoadOptions }
  | { type: 'detect'; requestId: number; image: ImageBitmap; queries: string[]; floor: number }
  | { type: 'embed'; requestId: number; image: ImageBitmap; boxes: Box[]; padding: number };

export type WorkerResponse =
  | { type: 'progress'; file: string; loaded: number; total: number }
  | { type: 'ready'; backend: Backend; dtype: string; loadMs: number }
  | { type: 'result'; requestId: number; detections: RawDetection[]; inferenceMs: number; backend: Backend }
  | { type: 'embeddings'; requestId: number; embeddings: number[][]; inferenceMs: number }
  | { type: 'error'; requestId?: number; message: string };

/** Read model overrides from the page URL: ?model=local&dtype=q8&device=wasm */
export function loadOptionsFromUrl(href: string): LoadOptions {
  const url = new URL(href);
  const p = url.searchParams;
  const device = p.get('device');
  return {
    modelBase: p.get('model') === 'local' ? new URL('./models/', url).href : null,
    dtype: p.get('dtype'),
    verifierDtype: p.get('vdtype'),
    device: device === 'webgpu' || device === 'wasm' ? device : null,
  };
}
