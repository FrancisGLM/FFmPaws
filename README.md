<div align="center">

<img src="https://i.imgur.com/NzKffAi.png" alt="FFmPaws Logo" width="180">

# FFmPaws

**🐾 Compress videos locally in your browser with FFmpeg WebAssembly.**

No uploads • No servers • No tracking • Just your browser.
<div align="center">
  I HATE UPLOAD THINGS TO A RANDOM SERVER + MY WIFI SPEED SUCKS -ManuZa
<div align="center">
  
<p>
  <a href="https://ffmpaws.vercel.app">
    <img src="https://img.shields.io/badge/Try%20Online-8A2BE2?style=for-the-badge&logo=vercel&logoColor=white" alt="Try Online">
  </a>

  <a href="https://github.com/MManuZa/FFmPaws">
    <img src="https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white" alt="GitHub">
  </a>
</p>

<p>
  <a href="https://ffmpaws.vercel.app"><strong>🌐 Open FFmPaws</strong></a>
</p>

</div>

---

## Features

- ⚡ Powered by **FFmpeg WebAssembly**
- 🔒 Everything runs **100% locally**
- 📁 Your videos are **never uploaded**
- 🎥 High-quality compression
- 🌎 Works on Windows, macOS, Linux, Android and iOS
- 💻 No installation required

---

## try it here

👉 **https://ffmpaws.vercel.app**

---

## Rendimiento

FFmPaws usa dos motores y elige solo el mejor disponible:

| Motor | Cuándo se usa | Velocidad |
|-------|---------------|-----------|
| **Rápido (WebCodecs)** | Navegadores con `VideoEncoder` (Chrome, Edge, Safari 16.4+) y un códec de entrada que el navegador pueda decodificar | Aceleración nativa/GPU del navegador |
| **Respaldo (FFmpeg WASM)** | Si el rápido no puede con el archivo | x264 por software; multihilo si la página está *cross-origin isolated* |

Si el motor rápido falla por cualquier motivo, la app cae sola al de respaldo.

> **Deploy:** para el modo multihilo hacen falta las cabeceras `Cross-Origin-Opener-Policy: same-origin` y
> `Cross-Origin-Embedder-Policy: require-corp` (ya incluidas en `vercel.json` y `vite.config.js`).

## Desarrollo

```bash
npm install     # copia los núcleos de ffmpeg a public/ffmpeg (postinstall)
npm run dev
npm run build
```

---

## Privacy

FFmPaws processes your videos entirely inside your browser.

- ✅ No cloud processing
- ✅ No uploads
- ✅ No accounts
- ✅ No tracking

Your files never leave your device.

---

<div align="center">

Made with ❤️ and 🐾 by <a href="https://manuza.carrd.co">ManuZa</a>

</div>
