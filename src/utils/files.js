const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|mpg|mpeg|3gp|3g2|ts|mts|m2ts|ogv|hevc)$/i;

/**
 * Algunos navegadores (sobre todo en Windows) dejan `file.type` vacío para
 * .mkv, .avi, .mov, etc. Validar solo por MIME descartaba esos videos en silencio.
 */
export const isVideoFile = (f) =>
  !!f && (f.type?.startsWith('video/') || VIDEO_EXT.test(f.name || ''));

export const getExt = (name = '', fallback = '.mp4') => {
  const m = name.match(/\.[a-zA-Z0-9]{1,5}$/);
  return m ? m[0].toLowerCase() : fallback;
};

export const stripExt = (name = '') => name.replace(/\.[a-zA-Z0-9]+$/, '');

export const formatBytes = (bytes) => {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + ' GB';
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return Math.round(bytes) + ' B';
};

export const formatDuration = (sec) => {
  if (!isFinite(sec) || sec < 0) return '--:--';
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m % 60)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
};

/** Lee duración y dimensiones con un <video> oculto (rápido, no decodifica todo). */
export function probeVideo(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    let settled = false;
    let timer = null;

    const done = (info) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.onloadedmetadata = null;
      v.onerror = null;
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
      v.load();
      resolve(info);
    };

    v.onloadedmetadata = () =>
      done({
        duration: Number.isFinite(v.duration) ? v.duration : 0,
        width: v.videoWidth || 0,
        height: v.videoHeight || 0,
      });
    v.onerror = () => done({ duration: 0, width: 0, height: 0 });
    timer = setTimeout(() => done({ duration: 0, width: 0, height: 0 }), 8000);
    v.src = url;
  });
}

export class CancelError extends Error {
  constructor() {
    super('Compresión cancelada');
    this.name = 'CancelError';
  }
}
