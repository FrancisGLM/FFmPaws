/**
 * Orquestador: elige el motor más rápido disponible y cae al de respaldo si falla.
 *   1) WebCodecs (fastEncoder)  -> muy rápido
 *   2) ffmpeg.wasm (ffmpegService) -> compatible con casi todo, más lento
 */
import { fastCompress, FastUnsupportedError, webCodecsAvailable } from './fastEncoder';
import { ffmpegCompress } from './ffmpegService';
import { CancelError, probeVideo } from '../utils/files';

export { webCodecsAvailable };

export async function compressVideo({
  file, settings, extras, engine = 'auto', onStatus, onProgress, onLog, onEngine, signal,
}) {
  if (signal?.aborted) throw new CancelError();
  const probe = await probeVideo(file);

  const common = { file, settings, extras, probe, onStatus, onProgress, onLog, signal };

  if (engine !== 'wasm' && webCodecsAvailable()) {
    try {
      const blob = await fastCompress(common);
      return { blob, engine: 'fast' };
    } catch (err) {
      if (err instanceof CancelError || err?.name === 'CancelError') throw err;
      const reason = err instanceof FastUnsupportedError ? err.message : (err?.message || String(err));
      console.warn('Motor rápido falló, usando ffmpeg.wasm:', err);
      onLog?.(`[rápido] no disponible para este archivo (${reason}). Usando motor compatible (más lento).`);
      onProgress?.({ pct: 0, etaSec: null, speed: 0 });
      if (engine === 'fast') throw err;
    }
  }

  const blob = await ffmpegCompress({ ...common, onEngine });
  return { blob, engine: 'wasm' };
}
