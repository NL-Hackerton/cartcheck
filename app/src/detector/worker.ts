/// <reference lib="webworker" />
import {
  AutoProcessor,
  env,
  pipeline,
  RawImage,
  SiglipVisionModel,
  type Processor,
  type ZeroShotObjectDetectionPipeline,
} from '@huggingface/transformers';
import type { Box } from '../rules/types';
import type { RawDetection } from './postprocess';
import { MODEL_ID, VERIFIER_ID, type Backend, type LoadOptions, type WorkerRequest, type WorkerResponse } from './protocol';

declare const self: DedicatedWorkerGlobalScope;

env.useBrowserCache = true;

let detector: ZeroShotObjectDetectionPipeline | null = null;
let verifier: SiglipVisionModel | null = null;
let verifierProcessor: Processor | null = null;
let backend: Backend = 'wasm';
let loading: Promise<void> | null = null;

const post = (msg: WorkerResponse) => self.postMessage(msg);

interface GpuAdapterLike {
  features: { has(name: string): boolean };
}

/** WebGPU is used only when an adapter exists and supports fp16 shaders (needed by the 4-bit models). */
async function hasWebGPU(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } }).gpu;
  if (!gpu) return false;
  try {
    const adapter = await gpu.requestAdapter();
    return adapter !== null && adapter.features.has('shader-f16');
  } catch {
    return false;
  }
}

const progress = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
  if (p.status === 'progress' && p.file) post({ type: 'progress', file: p.file, loaded: p.loaded ?? 0, total: p.total ?? 0 });
};

async function createModels(device: Backend, dtype: string, verifierDtype: string | null): Promise<void> {
  const [det, ver, proc] = await Promise.all([
    pipeline('zero-shot-object-detection', MODEL_ID, { device, dtype: dtype as 'q8', progress_callback: progress }),
    SiglipVisionModel.from_pretrained(VERIFIER_ID, { device, dtype: (verifierDtype ?? 'q4') as 'q4', progress_callback: progress }),
    AutoProcessor.from_pretrained(VERIFIER_ID),
  ]);
  detector = det as ZeroShotObjectDetectionPipeline;
  verifier = ver as SiglipVisionModel;
  verifierProcessor = proc;
}

/**
 * Default weights: 4-bit with fp16 activations on WebGPU (detector 128 MB + verifier 55 MB)
 * and 8-bit/4-bit on WASM (163 MB + 63 MB). If the WebGPU sessions cannot be created, fall
 * back to WASM once instead of leaving the user stuck.
 */
async function load(options: LoadOptions): Promise<void> {
  const started = performance.now();
  // Self-hosted mirror: same layout as the Hub repos, served as plain static files.
  env.allowLocalModels = false;
  if (options.modelBase) {
    env.remoteHost = options.modelBase;
    env.remotePathTemplate = '{model}/';
  }
  backend = options.device ?? ((await hasWebGPU()) ? 'webgpu' : 'wasm');
  let dtype = options.dtype ?? (backend === 'webgpu' ? 'q4f16' : 'q8');
  try {
    await createModels(backend, dtype, options.verifierDtype);
  } catch (err) {
    if (backend !== 'webgpu' || options.device) throw err;
    backend = 'wasm';
    dtype = options.dtype ?? 'q8';
    await createModels(backend, dtype, options.verifierDtype);
  }
  post({ type: 'ready', backend, dtype, loadMs: performance.now() - started });
}

function canvasOf(bitmap: ImageBitmap, side?: number): OffscreenCanvasRenderingContext2D {
  const canvas = new OffscreenCanvas(side ?? bitmap.width, side ?? bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable in worker');
  return ctx;
}

/**
 * OWLv2 pads inputs to a square before resizing. Padding here (bottom/right)
 * keeps the returned pixel boxes aligned with the original image.
 */
function toSquareImage(bitmap: ImageBitmap): RawImage {
  const side = Math.max(bitmap.width, bitmap.height);
  const ctx = canvasOf(bitmap, side);
  ctx.fillStyle = 'rgb(128,128,128)';
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, side, side);
  return new RawImage(data, side, side, 4).rgb();
}

/** Square crop around a box with padding, clipped to the photo (same as eval/verify_crops.py). */
function cropImages(bitmap: ImageBitmap, boxes: Box[], padding: number): RawImage[] {
  const ctx = canvasOf(bitmap);
  ctx.drawImage(bitmap, 0, 0);
  return boxes.map((b) => {
    const side = Math.max(b.xmax - b.xmin, b.ymax - b.ymin) * (1 + 2 * padding);
    const cx = (b.xmin + b.xmax) / 2;
    const cy = (b.ymin + b.ymax) / 2;
    const left = Math.max(0, Math.floor(cx - side / 2));
    const top = Math.max(0, Math.floor(cy - side / 2));
    const right = Math.min(bitmap.width, Math.floor(cx + side / 2));
    const bottom = Math.min(bitmap.height, Math.floor(cy + side / 2));
    const { data } = ctx.getImageData(left, top, Math.max(1, right - left), Math.max(1, bottom - top));
    return new RawImage(data, Math.max(1, right - left), Math.max(1, bottom - top), 4).rgb();
  });
}

async function embed(bitmap: ImageBitmap, boxes: Box[], padding: number): Promise<number[][]> {
  if (!verifier || !verifierProcessor || boxes.length === 0) return [];
  const crops = cropImages(bitmap, boxes, padding);
  const inputs = await verifierProcessor(crops);
  const { pooler_output } = await verifier(inputs);
  const [n, dim] = pooler_output.dims as [number, number];
  const data = pooler_output.data as Float32Array;
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const v = data.subarray(i * dim, (i + 1) * dim);
    let norm = 0;
    for (const x of v) norm += x * x;
    norm = Math.sqrt(norm) || 1;
    out.push(Array.from(v, (x) => x / norm));
  }
  return out;
}

const DEFAULTS: LoadOptions = { modelBase: null, dtype: null, verifierDtype: null, device: null };

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    loading ??= load(msg.type === 'load' ? msg.options : DEFAULTS);
    await loading;
  } catch (err) {
    loading = null;
    const message = err instanceof Error ? err.message : String(err);
    post({ type: 'error', message });
    if (msg.type !== 'load') post({ type: 'error', requestId: msg.requestId, message });
    return;
  }
  if (msg.type === 'load') return;
  try {
    if (msg.type === 'embed') {
      const started = performance.now();
      try {
        const embeddings = await embed(msg.image, msg.boxes, msg.padding);
        post({ type: 'embeddings', requestId: msg.requestId, embeddings, inferenceMs: performance.now() - started });
      } finally {
        msg.image.close();
      }
      return;
    }
    if (!detector) throw new Error('detector failed to load');
    const { width, height } = msg.image;
    let image: RawImage;
    try {
      image = toSquareImage(msg.image);
    } finally {
      msg.image.close();
    }
    const started = performance.now();
    const output = (await detector(image, msg.queries, { threshold: msg.floor })) as unknown as RawDetection[];
    const inferenceMs = performance.now() - started;
    const detections = output.map((d) => ({
      label: d.label,
      score: d.score,
      box: {
        xmin: Math.max(0, d.box.xmin),
        ymin: Math.max(0, d.box.ymin),
        xmax: Math.min(width, d.box.xmax),
        ymax: Math.min(height, d.box.ymax),
      },
    }));
    post({ type: 'result', requestId: msg.requestId, detections, inferenceMs, backend });
  } catch (err) {
    post({ type: 'error', requestId: msg.requestId, message: err instanceof Error ? err.message : String(err) });
  }
};
