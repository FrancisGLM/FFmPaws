# Diseño: Mejoras del Núcleo de Compresión, Revisión y Marca de Agua de Texto (Opción A)

**Fecha:** 2026-12-18
**Estado:** Pendiente de aprobación
**Proyecto:** FFmPaws (fork `FrancisGLM/FFmPaws`, basado en `MManuZa/FFmPaws` + fixes en `main`/`dev`)

---

## 1. Intención y Por Qué

FFmPaws ya cuenta con un motor dual sólido (WebCodecs/`mediabunny` + respaldo FFmpeg WASM mono/multihilo) y 5 herramientas funcionales (`Comprimir`, `Recortar`, `Reencuadrar`, `Marca de Agua`, `Bulk`). Sin embargo, en el uso real diario faltan cinco capacidades de alto impacto que los usuarios esperan de un compresor local:

1. Comprimir apuntando a un **peso límite concreto en MB** (Discord 10 MB, WhatsApp 16 MB, Email 25 MB, etc.) sin adivinar CRF.
2. Ver la **metadata del video cargado** (resolución y duración) antes de comprimir.
3. Poder **elegir el motor** (Auto / WebCodecs / FFmpeg x264) desde Ajustes Avanzados — capacidad ya presente en `compressor.js` pero oculta en la UI.
4. Inspeccionar cualquier instante del resultado en el **comparador de video** (barra de tiempo compartida, re-sincronización de desfase, captura de frame PNG y atajo de teclado).
5. Agregar una **marca de agua de texto** directamente sin tener que crear un PNG externo.

---

## 2. Objetivos, No-Objetivos y Anti-Objetivos

### Objetivos
- Entregar las 5 mejoras manteniendo **exactamente la estructura visual actual** (Hero → Sidebar de 5 herramientas → Panel de herramienta → Resultados).
- Mantener **cero dependencias npm nuevas**.
- Garantizar **compatibilidad al 100% con ambos motores** (WebCodecs y FFmpeg WASM): ninguna función debe forzar degradación al motor lento cuando WebCodecs está disponible.
- Mantener limpieza estricta de memoria (`ObjectURL`, timers, listeners) y soporte táctil/móvil consistente con los fixes recientes.
- Cubrir toda lógica pura nueva (cálculo de bitrate por tamaño objetivo y `buildArgs` en modo ABR) con pruebas unitarias en `tests/unit.test.js`.

### No-Objetivos
- No agregar nuevas pestañas al Sidebar.
- No introducir dependencias externas (ej. librerías ZIP o fuentes WASM).
- No implementar encoding 2-pass en FFmpeg WASM (duplicaría el tiempo de compresión en el navegador).
- No agregar exportación a formatos no-MP4 (GIF/WebM/MP3 quedan para futuras iteraciones).

### Anti-Objetivos (qué haría fallar este diseño aunque funcione técnicamente)
- Romper la grilla de 3 columnas de presets en desktop o sobrecargar visualmente `QualityPresets`.
- Que `VideoCompareViewer` desincronice o salte erráticamente cuando el video comprimido fue recortado (`TrimTool`) y tiene distinta duración que el original.
- Fugas de memoria por regenerar `ObjectURL` de texto en cada tecla en `WatermarkTool`.
- Regresiones en el modo CRF clásico o en la compresión por lotes (`BulkQueue`).

---

## 3. Restricciones Arquitectónicas

- **100% local / client-side:** sin backend, manteniendo cabeceras COOP/COEP (`vite.config.js`, `vercel.json`).
- **Dual engine:**
  - `src/services/fastEncoder.js` (`mediabunny` + WebCodecs) codifica H.264 por bitrate (`videoBitrate`).
  - `src/services/ffmpegService.js` (`@ffmpeg/ffmpeg` 0.12.10) codifica `libx264` por `-crf` o `-b:v`.
  - `src/services/compressor.js` ya recibe `engine = 'auto' | 'fast' | 'wasm'`.
- **Gestión de ObjectURL:** `App.jsx` centraliza la revocación de `compressedUrlRef` y `watermarkUrlRef` (`updateWatermark`).
- **Tests:** Node 22 nativo (`node --test`), ESM puro sin bundler para módulos de `src/utils/` y `src/services/`.

---

## 4. Enfoques Evaluados y Elección

| Opción | Alcance | Trade-offs |
|--------|---------|------------|
| **Opción A (Elegida)** | Target MB + Metadata previa + Selector de motor + Comparador mejorado + Marca de agua de texto | Máximo beneficio diario, 0 dependencias nuevas, 0 cambios en el sidebar, 100% compatible con ambos motores. Toca ~9 archivos de forma acotada. |
| **Opción B** | Solo Target MB + Metadata + Selector de motor + Comparador | Diff más chico para PR rápido, pero deja sin mejoras las herramientas de edición. |
| **Opción C** | Opción A + Rotar/Voltear + Bulk ZIP + `localStorage` | Cubre más casos pero requiere dependencia nueva (`fflate`), gestión de RAM para Blobs en Bulk y mayor superficie de cambios. |

El usuario seleccionó la **Opción A**.

---

## 5. Diseño Detallado por Componente

### 5.1. Metadata previa del video cargado (`src/App.jsx`, `src/components/HeroDropzone.jsx`, `src/services/compressor.js`)

- **Estado en `App.jsx`:**
  - Agregar `const [videoInfo, setVideoInfo] = useState(null)` (`{ duration, width, height } | null`) y `const [videoInfoLoaded, setVideoInfoLoaded] = useState(false)`.
  - En un `useEffect([currentFile])` con flag `cancelled`:
    - Si `!currentFile`, limpiar `setVideoInfo(null)` y `setVideoInfoLoaded(false)`.
    - Si existe `currentFile`, ejecutar `probeVideo(currentFile)`. Al resolver (si `!cancelled`), guardar `setVideoInfo(info)`, `setVideoInfoLoaded(true)` y, si `info.duration > 0`, actualizar `setVideoDuration((prev) => prev || info.duration)` para que la duración esté disponible incluso antes de abrir `TrimTool`.
  - Pasar `videoInfo` a `HeroDropzone` y pasar `effectiveDuration`, `originalSize`, `videoInfoLoaded` y el estado controlado de configuración de compresión a `QualityPresets`.
  - En `App.jsx`, calcular la duración efectiva para Target MB:
    - Si `isTrimmed` y `trimEnd > trimStart`: `effectiveDuration = trimEnd - trimStart`.
    - Si no: `effectiveDuration = videoDuration || videoInfo?.duration || 0`.
- **Persistencia de configuración entre pestañas del Sidebar *(decisión de diseño)*:**
  - El estado de configuración de compresión (`compressionConfig`: `activePreset`, `targetSizeMB`, `customCrf`, `customWidth`, `widthIsExplicit`, `presetSpeed`, `targetFps`, `audioBitrate`, `muteAudio`, `engine`) vive en `App.jsx` (con un estado separado para modo individual y otro para `Bulk`), de modo que si el usuario elige `Discord 10 MB`, ve el aviso de duración, pasa a `Recortar` y vuelve con `← Ir a Comprimir con estos ajustes`, **no pierde sus ajustes ni el motor elegido**.
  - Al cambiar de archivo (`handleFilesSelect` con archivo nuevo, `handleChangeFile`, `handleUseCompressed`), se resetea `targetSizeMB` a `null` para no aplicar accidentalmente un límite chico de un clip anterior a un video nuevo, manteniendo el resto de preferencias de sesión (`engine`, preset).
- **Visualización en `HeroDropzone.jsx`:**
  - En `.file-meta`, mostrar: `formatBytes(currentFile.size)` seguido de `· ${videoInfo.width}×${videoInfo.height}` (si ambos > 0) y `· ${formatDuration(videoInfo.duration)}` (si > 0).
- **Resolución de duración y evitar doble probe en `compressor.js` *(decisión de diseño)*:**
  - `compressVideo` acepta un parámetro opcional `probe` (si ya viene con `duration > 0`, lo reutiliza; si no, ejecuta `probeVideo(file)`). En modo Bulk no se pasa `probe` para que cada archivo sea inspeccionado individualmente.
  - Si `probe.duration === 0` (típico en contenedores `.mkv` o códecs HEVC que `<video>` no decodifica) y se solicitó `targetSizeMB > 0`, `compressor.js` intenta un fallback liviano de demux con `mediabunny` (`Input.computeDuration()`) antes de llamar a `ffmpegCompress` para obtener la duración real del contenedor. Si aun así la duración es `0` (ej. `.avi` legado), `ffmpegCompress` registra un aviso claro en `onLog` y cae de forma segura a CRF (usando `settings.crf || 24`).

### 5.2. Compresión por tamaño objetivo — Target MB (`src/utils/files.js`, `src/components/QualityPresets.jsx`, `src/services/fastEncoder.js`, `src/services/ffmpegService.js`)

#### A. Función pura `calculateTargetBitrate` en `src/utils/files.js`
Firma:
```js
export function calculateTargetBitrate({
  targetSizeMB,
  durationSec,
  audioBitrate = '128k',
  muteAudio = false,
  sourceFileSizeBytes = 0,
  sourceDurationSec = 0,
})
```
Reglas:
1. Si `!targetSizeMB || targetSizeMB <= 0 || !durationSec || durationSec <= 0`, retornar `null`.
2. Reservar **6% de margen** para overhead de contenedor MP4 (`moov`, headers y ligera variación de rate control):
   `usableBits = targetSizeMB * 1024 * 1024 * 0.94 * 8`
   `totalBps = usableBits / durationSec`
3. Audio:
   - Si `muteAudio`: `audioBps = 0`, `effectiveAudioBitrate = null`.
   - Si no: parsear `audioBitrate` (ej. `'128k'` → `128_000`). Si `audioBps > totalBps * 0.35`, reducir automáticamente a un escalón AAC válido (`160k`, `128k`, `96k`, `64k`, `48k`) que no supere `totalBps * 0.25` (mínimo `48k`), para no dejar al video sin bitrate.
4. Video + tope por bitrate original compartido entre ambos motores *(decisión de diseño)*:
   - `rawVideoBps = Math.round(totalBps - audioBps)`
   - Si `sourceFileSizeBytes > 0` y `(sourceDurationSec || durationSec) > 0`: estimar `srcTotalBps = (sourceFileSizeBytes * 8) / (sourceDurationSec || durationSec)` y `srcVideoCap = Math.max(MIN_VIDEO_BPS, Math.round((srcTotalBps - audioBps) * 0.95))`. Si `rawVideoBps > srcVideoCap`, limitar `videoBps = srcVideoCap` (`cappedBySource = true`) para garantizar paridad entre WebCodecs y FFmpeg WASM y evitar inflar videos que ya pesan menos que el límite (clave en modo Bulk con videos mixtos).
   - Piso mínimo viable: `MIN_VIDEO_BPS = 100_000` (100 kbps).
   - `tooSmall = rawVideoBps < MIN_VIDEO_BPS`
   - `videoBps = Math.max(MIN_VIDEO_BPS, cappedVideoBps)`
5. Resolución máxima sugerida (`suggestedWidth`, solo aplicada cuando el usuario no fijó resolución explícita en Avanzados):
   - `videoBps < 450_000` → `640`
   - `videoBps < 900_000` → `854`
   - `videoBps < 2_000_000` → `1280`
   - Si `>= 2_000_000` → `0` (mantener resolución original)
6. Retorno:
   `{ videoBps, audioBps, effectiveAudioBitrate, suggestedWidth, tooSmall, cappedBySource }`.

#### B. UI y modelo de estado unificado en `QualityPresets.jsx` *(decisión de diseño)*
- **Modelo de estado unificado:** `showAdvanced` pasa a ser **solo un acordeón visual** (colapsarlo ya no descarta silenciosamente `engine`, `muteAudio`, `fps`, `presetSpeed` ni una resolución elegida explícitamente).
- Al hacer clic en uno de los 3 presets CRF (`Alta Calidad`, `Equilibrado`, `Archivo Chico`):
  - Se limpia `targetSizeMB` (`null`), se actualizan `customCrf`, `customWidth` (del preset) y `audioBitrate`, y se marca `widthIsExplicit = false`.
- Al seleccionar una resolución manualmente en el `<select>` de Ajustes Avanzados:
  - Se guarda `customWidth` y se marca `widthIsExplicit = customWidth > 0`.
- Al activar un **Tamaño Objetivo (Target MB)**:
  - Si `!widthIsExplicit`, la resolución efectiva parte de `0` (para permitir que `suggestedWidth` escale automáticamente según bitrate); si el usuario eligió una resolución explícita en Avanzados (`widthIsExplicit === true`), se respeta esa resolución.
  - Los 3 presets CRF pierden `.active` y el slider de CRF en Avanzados se deshabilita con nota breve (*"Desactivado mientras hay un tamaño objetivo activo"*).
- Mantener la grilla `.quality-grid` intacta (3 columnas en desktop, 1 en móvil).
- Agregar debajo de `.quality-grid` (y antes del toggle de Ajustes Avanzados) un bloque compacto `.target-size-bar`:
  - Etiqueta: `Tamaño objetivo (opcional):`
  - Botones pill rápidos: `Discord 10 MB`, `WhatsApp 16 MB`, `Email 25 MB` + campo numérico compacto `MB` (min `1`, max `4000`, step `1`) + botón sutil `Quitar` cuando hay un objetivo activo.
  - Feedback inmediato (sin comprimir todavía):
    - En modo individual (cuando `effectiveDuration > 0`): mostrar un texto breve con el bitrate resultante (ej. `≈ 1.15 Mbps video · escala auto máx. 1280px`).
    - Si `videoInfoLoaded && effectiveDuration === 0`: mostrar nota informativa (*"Duración no legible previamente; se calculará al iniciar o usará CRF si el contenedor no la reporta"*).
    - Si `tooSmall`: mostrar aviso ámbar inline indicando que el objetivo es muy ajustado para la duración actual.
    - Si `originalSize > 0` y `targetSizeMB * 1024 * 1024 >= originalSize`: mostrar nota informativa de que el original ya pesa menos que el límite elegido.
    - En modo Bulk (`isBulk`): mostrar nota breve *"Se calculará el bitrate de cada video según su duración"*.
- El objeto `settings` enviado a `onStartCompress` incluye:
  - `crf`, `width` (si hay `targetSizeMB` y `!widthIsExplicit`, se envía `0`), `presetSpeed`, `fps`, `audioBitrate`, `muteAudio`, `targetSizeMB` (`number | null`), `engine` (`'auto' | 'fast' | 'wasm'`).

#### C. Motores (`fastEncoder.js` y `ffmpegService.js`)
- **`fastEncoder.js`:**
  - Si `settings.targetSizeMB > 0` y `outDuration > 0`:
    - Llamar `calculateTargetBitrate({ targetSizeMB: settings.targetSizeMB, durationSec: outDuration, audioBitrate: settings.audioBitrate, muteAudio: settings.muteAudio, sourceFileSizeBytes: file.size, sourceDurationSec: totalDuration })`.
    - Aplicar `effectiveWidth = settings.width > 0 ? settings.width : target.suggestedWidth` antes del cálculo de `outW`/`outH`.
    - Usar `target.audioBps` como `audioBps` y `target.videoBps` como `videoBitrate` (respetando además el cap por `srcVideoBitrate * 0.95` si `computePacketStats` dio un bitrate más preciso).
    - Loguear en `onLog` que se está usando objetivo de `targetSizeMB` MB.
- **`ffmpegService.js`:**
  - `buildArgs` agrega parámetro opcional `targetVideoBps` (número en bps).
  - Si `targetVideoBps > 0`:
    - Reemplazar `-crf <N>` por control de tasa VBV 1-pass:
      `-b:v ${Math.round(targetVideoBps / 1000)}k`, `-maxrate ${Math.round((targetVideoBps * 1.15) / 1000)}k`, `-bufsize ${Math.round((targetVideoBps * 2) / 1000)}k`.
  - Si no hay `targetVideoBps`, mantener exactamente `-crf String(settings.crf)`.
  - En `ffmpegCompress`: si `settings.targetSizeMB > 0`:
    - Si `expected > 0`: calcular `target = calculateTargetBitrate({ targetSizeMB: settings.targetSizeMB, durationSec: expected, audioBitrate: settings.audioBitrate, muteAudio: settings.muteAudio, sourceFileSizeBytes: file.size, sourceDurationSec: probe?.duration || expected })`, derivar `effectiveSettings` (con `width = settings.width > 0 ? settings.width : target.suggestedWidth` y `audioBitrate = target.effectiveAudioBitrate || settings.audioBitrate`) y pasar `targetVideoBps: target.videoBps` a `buildArgs`.
    - Si `expected === 0`: registrar en `onLog` que no se pudo determinar la duración y usar modo CRF de respaldo (`settings.crf || 24`).

### 5.3. Selector de motor en Ajustes Avanzados (`src/components/QualityPresets.jsx`, `src/App.jsx`)

- En `QualityPresets.jsx` dentro de `.advanced-panel`:
  - Agregar una fila `.adv-row`:
    - Label: `Motor de Compresión:`
    - `<select value={engine} onChange={...}>`:
      - `auto`: `Automático (WebCodecs + respaldo FFmpeg)`
      - `fast`: `Rápido — WebCodecs (GPU)` *(deshabilitado con texto "(no disponible)" si `!webCodecsAvailable()`)*
      - `wasm`: `Compatible — FFmpeg x264`
  - Nota de UX: el selector de "Velocidad de Encoder (solo motor de respaldo FFmpeg)" sigue visible para `auto` y `wasm`, y se deshabilita si `engine === 'fast'`.
- En `App.jsx`:
  - Pasar `engine: settings.engine || 'auto'` a `compressVideo(...)` tanto en `handleStartCompress` como en `handleBulkStart`.
  - Si el usuario eligió explícitamente `engine: 'wasm'`, no se intenta WebCodecs; si eligió `'fast'` y falla, se muestra el error claro del catch existente.

### 5.4. Comparador de video mejorado (`src/components/VideoCompareViewer.jsx`, `src/index.css`)

- **Barra de tiempo compartida (scrubbing):**
  - Estados nuevos: `duration` (número en segundos, inicial `0`) y `currentTime` (número en segundos, inicial `0`).
  - Al dispararse `onLoadedMetadata` en `vidAfterRef`: actualizar `duration` si `Number.isFinite(v.duration) && v.duration > 0`.
  - Renderizar debajo de `.compare-slider-input` una barra compacta `.compare-timeline`:
    - Tiempo actual (`formatDuration(currentTime)`), `<input type="range" min="0" max={duration || 0} step="0.05" value={Math.min(currentTime, duration || 0)} />`, duración total (`formatDuration(duration)`).
  - Al cambiar el rango (scrubbing): asignar `targetTime` a `vidAfterRef.current.currentTime` y, para `vidBeforeRef.current`, asignar `Math.min(targetTime, vBefore.duration || targetTime)` para no salir de rango.
- **Re-sincronización fina:**
  - En `onTimeUpdate` de `vidAfterRef`: actualizar `currentTime`.
  - Solo si `isPlaying` y ambos videos tienen `readyState >= 2` y sus duraciones son comparables (`Math.abs(vBefore.duration - vAfter.duration) <= 0.5`): si `Math.abs(vBefore.currentTime - vAfter.currentTime) > 0.15`, sincronizar `vBefore.currentTime = vAfter.currentTime`.
  - Cuando las duraciones difieren (> 0.5s, p. ej. por `TrimTool`), NO forzar snap durante reproducción continua para evitar saltos; solo sincronizar al reiniciar o al hacer scrub manual.
- **Captura de fotograma (PNG):**
  - Agregar botón `.icon-btn` ("Capturar frame") junto a Play/Pause y Reiniciar en `.compare-controls`.
  - Al hacer clic: leer `v = vidAfterRef.current`. Si `v && v.videoWidth > 0 && v.videoHeight > 0`, crear un `<canvas>` de `v.videoWidth × v.videoHeight`, ejecutar `ctx.drawImage(v, 0, 0)`, generar Blob PNG vía `canvas.toBlob` y disparar descarga (`frame-${formatDuration(v.currentTime).replace(/:/g, '-')}.png`), revocando el ObjectURL tras 5 segundos.
- **Atajo de teclado (`Espacio`):**
  - `useEffect` en `window` escuchando `keydown`: si `e.code === 'Space'` y el foco NO está en un elemento interactivo editable (`INPUT`, `TEXTAREA`, `SELECT`, `BUTTON`, `A`, `isContentEditable`), hacer `e.preventDefault()` y alternar play/pause.

### 5.5. Marca de agua de texto (`src/components/WatermarkTool.jsx`, `src/index.css`)

- **Selector de modo dentro de `WatermarkTool.jsx`:**
  - Agregar un selector de 2 pestañas `.wm-mode-tabs` (`Imagen` | `Texto`) debajo del título de sección.
  - Modo `Imagen`: conserva el flujo actual intacto.
  - Modo `Texto`:
    - Input de texto (placeholder `Ej: @miusuario`, máx. 60 caracteres).
    - Selector de color: 4 swatches rápidos (`#ffffff`, `#000000`, `#c4b5fd`, `#facc15`) + `<input type="color">` personalizado.
    - Checkbox `Sombra para legibilidad` (activado por defecto).
    - Reutiliza los mismos sliders de **Opacidad** y **Tamaño** y el mismo contenedor arrastrable `.wm-draggable` sobre la vista previa del video.
- **Renderizado a PNG Blob (`renderTextWatermarkFile`):**
  - Helper en `WatermarkTool.jsx` (o módulo auxiliar `src/utils/textWatermark.js` si se desea probar/aislar):
    - Crea `<canvas>` temporal, mide texto con `font: 700 96px "Plus Jakarta Sans", Inter, system-ui, sans-serif`.
    - Agrega padding de `24px` (para alojar sombra sin recortar).
    - Dibuja sombra suave (`shadowColor: 'rgba(0,0,0,0.75)', shadowBlur: 14, shadowOffsetY: 4`) si `shadow === true`, y texto con `fillStyle = color`.
    - Convierte a `Blob` (`image/png`) → `new File([blob], 'marca-de-agua-texto.png', { type: 'image/png' })` + `URL.createObjectURL(blob)`.
  - **Debounce de 150ms** al editar texto/color/sombra para evitar recrear blobs y ObjectURLs en cada pulsación, preservando la posición (`x`, `y`), `scale` y `opacity` actuales del `watermark`.
  - Si el texto queda vacío (solo espacios), llama `onWatermarkChange(null)` para limpiar la marca de agua sin dejar un PNG vacío.
  - Al cambiar de pestaña `Texto` → `Imagen` (o viceversa), no borra una marca de agua ya cargada hasta que el usuario suba una nueva o haga clic en quitar (o muestra el estado correspondiente con botón `Quitar`).
  - La forma de `watermark` enviada a `App.jsx` sigue siendo `{ file, previewUrl, x, y, scale, opacity, mode, textConfig }`, por lo que `App.jsx` (`updateWatermark`), `fastEncoder.js` y `ffmpegService.js` funcionan sin ningún cambio adicional.

---

## 6. Decisiones Dejadas al Implementador

- Detalles finos de CSS (espaciados, colores exactos dentro de las variables CSS existentes `--violet-primary`, `--emerald`, `--panel-deep`, `--border-soft`, y adaptación responsive `< 768px`).
- Ubicación exacta del helper `renderTextWatermarkFile` (inline en `WatermarkTool.jsx` o extraído a `src/utils/textWatermark.js`).
- Redacción exacta de tooltips y mensajes breves en español rioplatense consistente con el resto de la app.

---

## 7. Plan de Verificación

- Pruebas unitarias (`npm test` con `node --test`) cubriendo:
  - `calculateTargetBitrate`: casos normales, `muteAudio`, reducción automática de audio para targets muy chicos, `tooSmall` con piso 100 kbps, `suggestedWidth` por rangos, y entradas inválidas.
  - `buildArgs`: modo `targetVideoBps` (emite `-b:v`, `-maxrate`, `-bufsize` y omite `-crf`) vs. modo CRF clásico intacto.
- Compilación de producción (`npm run build`) sin errores ni warnings nuevos.
- Verificación de que el working tree solo modifica los archivos planeados y que todas las funciones se comiten de forma atómica en `dev` antes de mergear a `main`.
