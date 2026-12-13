import { useEffect, useState } from 'react';
import { DetectorClient, type LoadProgress, type ReadyInfo } from './client';

let client: DetectorClient | null = null;

/** One shared worker for the whole app; created lazily on first use. */
export function getDetector(): DetectorClient {
  client ??= new DetectorClient();
  return client;
}

export type ModelState =
  | { phase: 'idle' }
  | { phase: 'loading'; progress: LoadProgress }
  | { phase: 'ready'; info: ReadyInfo }
  | { phase: 'error'; message: string };

export function useModel(autoLoad: boolean) {
  const [state, setState] = useState<ModelState>({ phase: 'idle' });

  const load = () => {
    const det = getDetector();
    det.onProgress = (progress) => setState({ phase: 'loading', progress });
    setState((s) => (s.phase === 'ready' ? s : { phase: 'loading', progress: { loaded: 0, total: 0 } }));
    det.load().then(
      (info) => setState({ phase: 'ready', info }),
      (err: Error) => setState({ phase: 'error', message: err.message }),
    );
  };

  useEffect(() => {
    if (autoLoad) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoLoad]);

  return { state, load };
}
