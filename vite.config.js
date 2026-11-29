import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// COOP/COEP habilitan SharedArrayBuffer -> núcleo multihilo de ffmpeg.wasm.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, open: true, headers: isolation },
  preview: { headers: isolation },
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  build: {
    chunkSizeWarningLimit: 900,
  },
});
