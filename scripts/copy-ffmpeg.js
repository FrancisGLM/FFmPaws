// Copia los núcleos de ffmpeg.wasm desde node_modules a public/ffmpeg/{st,mt}.
// Se ejecuta en postinstall (y antes de dev/build), así no hay que versionar ~64 MB de binarios.
import fs from 'fs';
import path from 'path';

const targets = [
  { pkg: '@ffmpeg/core', dest: 'st', files: ['ffmpeg-core.js', 'ffmpeg-core.wasm'] },
  { pkg: '@ffmpeg/core-mt', dest: 'mt', files: ['ffmpeg-core.js', 'ffmpeg-core.wasm', 'ffmpeg-core.worker.js'] },
];

for (const { pkg, dest, files } of targets) {
  const src = path.resolve('node_modules', pkg, 'dist', 'esm');
  const out = path.resolve('public', 'ffmpeg', dest);
  fs.mkdirSync(out, { recursive: true });
  for (const f of files) {
    const from = path.join(src, f);
    const to = path.join(out, f);
    if (!fs.existsSync(from)) {
      console.error(`Falta ${from}. Ejecutá "npm install" primero.`);
      process.exit(1);
    }
    if (!fs.existsSync(to) || fs.statSync(to).size !== fs.statSync(from).size) {
      fs.copyFileSync(from, to);
      console.log(`ffmpeg: ${pkg}/${f} -> public/ffmpeg/${dest}/`);
    }
  }
}
