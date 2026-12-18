# Core Compression, Review & Text Watermark Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the 5 Option A upgrades in FFmPaws—Target MB compression, pre-compression video metadata, engine selector in Advanced settings, enhanced video compare viewer (seek bar, drift sync, PNG frame capture, `Space` shortcut), and text watermark mode—without altering the 5-tool sidebar layout or adding npm dependencies.

**Architecture:** All bitrate budgeting lives in a pure, unit-tested helper (`calculateTargetBitrate` in `src/utils/files.js`) shared by both `fastEncoder.js` (WebCodecs/`mediabunny`) and `ffmpegService.js` (FFmpeg WASM 1-pass constrained VBV). Compression settings and probed video metadata are lifted into `App.jsx` so switching sidebar tools preserves settings and feeds trimmed duration into Target MB. Text watermarks render to PNG `File` objects via Canvas in `src/utils/textWatermark.js`, reusing the existing image watermark pipeline across both engines unchanged.

**Tech Stack:** React 18, Vite 6, `mediabunny` (WebCodecs), `@ffmpeg/ffmpeg` 0.12.10 (`core` / `core-mt`), `lucide-react`, Node 22 built-in `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-18-core-compression-review-improvements-design.md`

## Global Constraints

- Zero new npm dependencies (`package.json` dependencies/devDependencies unchanged).
- Keep the existing 5-tool sidebar (`Comprimir`, `Recortar`, `Reencuadrar`, `Marca de Agua`, `Bulk`) and 3-column desktop `.quality-grid` intact.
- 100% compatibility across both WebCodecs (`fastEncoder.js`) and FFmpeg WASM (`ffmpegService.js`); no feature may force fallback to WASM when WebCodecs works.
- Strict `ObjectURL`, timer, and event-listener cleanup across all components (`App.jsx` owns `compressedUrlRef` and `watermarkUrlRef` via `updateWatermark`).
- Keep relative imports in `src/utils/` and `src/services/` using explicit `.js` extensions where imported by `tests/unit.test.js` so `node --test` runs directly in Node 22 ESM.
- UI copy stays in consistent Rioplatense Spanish matching existing components.

## Review Focus

- **Target MB larger than source file (or mixed sizes in Bulk):** `calculateTargetBitrate` must cap `videoBps` at `<= 95%` of source video bitrate when `sourceFileSizeBytes` and duration are provided, preventing both WebCodecs and FFmpeg WASM from inflating a 4 MB file toward 10 MB (tested in Task 1).
- **Tiny Target MB vs long duration (audio starvation):** When requested audio bitrate exceeds `35%` of total bit budget, `calculateTargetBitrate` must step down audio through valid AAC tiers (`160k -> 128k -> 96k -> 64k -> 48k`, floor `48k`) and clamp video at `100_000` bps with `tooSmall: true` (tested in Task 1).
- **Unreadable container duration (`probe.duration === 0`, e.g. `.mkv` / HEVC / `.avi`):** `compressor.js` attempts lightweight `mediabunny` `Input.computeDuration()` before FFmpeg; if duration is still `0`, `ffmpegCompress` logs an explicit notice and falls back safely to CRF `settings.crf || 24` instead of passing invalid `-b:v` (verified in Task 2).
- **Trimmed video comparison in `VideoCompareViewer`:** Drift re-sync (`> 0.15s`) must only run when `Math.abs(vBefore.duration - vAfter.duration) <= 0.5`; otherwise trimmed outputs with shorter durations would jump erratically on every `timeupdate` (implemented in Task 4).
- **Rapid typing or blank input in `WatermarkTool` text mode:** Typing must debounce PNG regeneration (`150ms`) while preserving `x`/`y`/`scale`/`opacity`, and clearing text to whitespace-only must call `onWatermarkChange(null)` instead of generating an empty canvas file (tested & implemented in Task 5).

---

### Task 1: Pure Target MB Bitrate Calculator

**Files:**
- Modify: `src/utils/files.js`
- Test: `tests/unit.test.js`

**Interfaces:**
- Consumes: none (standalone pure helper in `src/utils/files.js`)
- Produces: `calculateTargetBitrate({ targetSizeMB, durationSec, audioBitrate = '128k', muteAudio = false, sourceFileSizeBytes = 0, sourceDurationSec = 0 }) -> { videoBps: number, audioBps: number, effectiveAudioBitrate: string | null, suggestedWidth: number, tooSmall: boolean, cappedBySource: boolean } | null`

- [ ] **Step 1: Write failing unit tests for `calculateTargetBitrate` in `tests/unit.test.js`**

Import `calculateTargetBitrate` from `../src/utils/files.js` and add tests covering:
```js
test('calculateTargetBitrate returns null on invalid target or duration', () => {
  assert.equal(calculateTargetBitrate({ targetSizeMB: 0, durationSec: 60 }), null);
  assert.equal(calculateTargetBitrate({ targetSizeMB: 10, durationSec: 0 }), null);
  assert.equal(calculateTargetBitrate({ targetSizeMB: -5, durationSec: 30 }), null);
  assert.equal(calculateTargetBitrate({ targetSizeMB: NaN, durationSec: 30 }), null);
});

test('calculateTargetBitrate computes 6% overhead margin, audio budget, and suggestedWidth', () => {
  // 10 MB for 60s -> usableBits = 10 * 1024 * 1024 * 0.94 * 8 = 78_852_915.2 -> totalBps ~= 1_314_215
  // audio 128k <= 35% of 1_314_215 -> videoBps ~= 1_186_215 -> suggestedWidth = 1280
  const res = calculateTargetBitrate({ targetSizeMB: 10, durationSec: 60, audioBitrate: '128k', muteAudio: false });
  assert.ok(res);
  assert.equal(res.audioBps, 128_000);
  assert.equal(res.effectiveAudioBitrate, '128k');
  assert.equal(res.suggestedWidth, 1280);
  assert.equal(res.tooSmall, false);
  assert.equal(res.cappedBySource, false);
  assert.ok(res.videoBps > 1_180_000 && res.videoBps < 1_195_000);
});

test('calculateTargetBitrate zeroes audio when muteAudio is true and preserves high-bitrate width', () => {
  const res = calculateTargetBitrate({ targetSizeMB: 25, durationSec: 30, audioBitrate: '160k', muteAudio: true });
  assert.equal(res.audioBps, 0);
  assert.equal(res.effectiveAudioBitrate, null);
  assert.equal(res.suggestedWidth, 0);
  assert.equal(res.tooSmall, false);
});

test('calculateTargetBitrate steps down audio and flags tooSmall on extreme targets', () => {
  // 1 MB for 120s -> totalBps ~= 65_710 -> audio steps down to 48k, rawVideoBps < 100k -> clamped to 100k, tooSmall=true, suggestedWidth=640
  const res = calculateTargetBitrate({ targetSizeMB: 1, durationSec: 120, audioBitrate: '160k', muteAudio: false });
  assert.equal(res.effectiveAudioBitrate, '48k');
  assert.equal(res.audioBps, 48_000);
  assert.equal(res.videoBps, 100_000);
  assert.equal(res.tooSmall, true);
  assert.equal(res.suggestedWidth, 640);
});

test('calculateTargetBitrate caps videoBps at 95% of source video bitrate when target exceeds original size', () => {
  // Original is 4 MB for 60s (~559_240 total bps), target is 10 MB -> must cap near (559_240 - 128_000) * 0.95 ~= 409_678
  const res = calculateTargetBitrate({
    targetSizeMB: 10,
    durationSec: 60,
    audioBitrate: '128k',
    muteAudio: false,
    sourceFileSizeBytes: 4 * 1024 * 1024,
    sourceDurationSec: 60,
  });
  assert.equal(res.cappedBySource, true);
  assert.ok(res.videoBps <= 420_000 && res.videoBps >= 390_000);
  assert.equal(res.suggestedWidth, 640);
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test`
Expected: FAIL because `calculateTargetBitrate` is not exported from `src/utils/files.js`.

- [ ] **Step 3: Implement `calculateTargetBitrate` in `src/utils/files.js`**

Export `calculateTargetBitrate` using the exact spec formulas:
- Valid AAC tiers: `[160, 128, 96, 64, 48]` kbps (`'160k'`, `'128k'`, `'96k'`, `'64k'`, `'48k'`).
- Parse requested `audioBitrate` (default `128`). If `!muteAudio` and `audioBps > totalBps * 0.35`, pick the highest tier `<= totalBps * 0.25` (or `48` kbps minimum).
- Reserve `0.94` usable factor on `targetSizeMB * 1024 * 1024 * 8 / durationSec`.
- `MIN_VIDEO_BPS = 100_000`.
- `rawVideoBps = Math.round(totalBps - audioBps)`, `tooSmall = rawVideoBps < MIN_VIDEO_BPS`.
- Source cap: when `sourceFileSizeBytes > 0` and `(sourceDurationSec || durationSec) > 0`, compute `srcTotalBps = (sourceFileSizeBytes * 8) / (sourceDurationSec || durationSec)` and `srcVideoCap = Math.max(MIN_VIDEO_BPS, Math.round((srcTotalBps - audioBps) * 0.95))`. If `rawVideoBps > srcVideoCap`, set `cappedBySource = true` and cap at `srcVideoCap`.
- `videoBps = Math.max(MIN_VIDEO_BPS, cappedVideoBps)`.
- `suggestedWidth`: `< 450_000 -> 640`, `< 900_000 -> 854`, `< 2_000_000 -> 1280`, else `0`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npm test`
Expected: PASS (12/12 tests passing).

- [ ] **Step 5: Commit**

```bash
git add src/utils/files.js tests/unit.test.js
git commit -m "feat(utils): agregar calculateTargetBitrate con margen MP4 y tope de origen"
```

---

### Task 2: Dual-Engine Target MB & Container Duration Fallback

**Files:**
- Modify: `src/services/ffmpegService.js`
- Modify: `src/services/fastEncoder.js`
- Modify: `src/services/compressor.js`
- Test: `tests/unit.test.js`

**Interfaces:**
- Consumes: `calculateTargetBitrate` from `src/utils/files.js`
- Produces:
  - `buildArgs({ inputPath, outputName, watermarkName, settings, extras, threads, targetVideoBps = 0 }) -> string[]` in `src/services/ffmpegService.js`
  - `compressVideo({ file, settings, extras, engine = 'auto', probe = null, onStatus, onProgress, onLog, onEngine, signal }) -> Promise<{ blob: Blob, engine: 'fast' | 'wasm' }>` in `src/services/compressor.js`

- [ ] **Step 1: Write failing unit tests for `buildArgs` ABR (`targetVideoBps`) mode in `tests/unit.test.js`**

```js
test('buildArgs emits constrained VBV bitrate flags instead of -crf when targetVideoBps is set', () => {
  const args = buildArgs({
    inputPath: '/in/input.mp4',
    outputName: 'out.mp4',
    watermarkName: null,
    settings: { crf: 24, width: 1280, presetSpeed: 'superfast', fps: 0, audioBitrate: '96k', muteAudio: false },
    extras: {},
    threads: 2,
    targetVideoBps: 1_000_000,
  });

  assert.equal(args.includes('-crf'), false);
  assert.equal(args[args.indexOf('-b:v') + 1], '1000k');
  assert.equal(args[args.indexOf('-maxrate') + 1], '1150k');
  assert.equal(args[args.indexOf('-bufsize') + 1], '2000k');
  assert.equal(args[args.indexOf('-b:a') + 1], '96k');
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test`
Expected: FAIL (`-crf` still present, `-b:v` absent).

- [ ] **Step 3: Update `src/services/ffmpegService.js` for `targetVideoBps` and Target MB handling**

- Update `import { CancelError, getExt, calculateTargetBitrate } from '../utils/files.js';`.
- In `buildArgs({ inputPath, outputName, watermarkName, settings, extras, threads, targetVideoBps = 0 })`:
  - If `targetVideoBps > 0`: compute `kbps = Math.max(100, Math.round(targetVideoBps / 1000))`, `maxrateKbps = Math.round(kbps * 1.15)`, `bufsizeKbps = Math.round(kbps * 2)` and push `'-b:v', `${kbps}k`, '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`` instead of `'-crf', String(settings.crf)`.
  - Otherwise keep `'-crf', String(settings.crf)` untouched.
- In `ffmpegCompress`:
  - Before calling `buildArgs`, derive `effectiveSettings = { ...settings }` and `targetVideoBps = 0`.
  - If `settings.targetSizeMB > 0`:
    - If `expected > 0`: call `calculateTargetBitrate({ targetSizeMB: settings.targetSizeMB, durationSec: expected, audioBitrate: settings.audioBitrate, muteAudio: settings.muteAudio, sourceFileSizeBytes: file.size, sourceDurationSec: probe?.duration || expected })`.
    - When `target` is returned: set `targetVideoBps = target.videoBps`, `if (!effectiveSettings.width && target.suggestedWidth) effectiveSettings.width = target.suggestedWidth`, `if (target.effectiveAudioBitrate) effectiveSettings.audioBitrate = target.effectiveAudioBitrate`, and log `[ffmpeg] objetivo ${settings.targetSizeMB} MB -> video ~${(target.videoBps / 1e6).toFixed(2)} Mbps` via `onLog`.
    - Else (`expected === 0`): set `effectiveSettings.crf = settings.crf || 24` and log `[ffmpeg] no se pudo determinar la duración; usando CRF ${effectiveSettings.crf} de respaldo.` via `onLog`.

- [ ] **Step 4: Update `src/services/fastEncoder.js` to support `settings.targetSizeMB`**

- Import `calculateTargetBitrate` from `../utils/files.js`.
- Before computing `outW`/`outH`, check `const target = (settings.targetSizeMB > 0 && outDuration > 0) ? calculateTargetBitrate({ targetSizeMB: settings.targetSizeMB, durationSec: outDuration, audioBitrate: settings.audioBitrate, muteAudio: settings.muteAudio, sourceFileSizeBytes: file.size, sourceDurationSec: totalDuration }) : null;`.
- Compute `const effectiveMaxWidth = settings.width > 0 ? settings.width : (target?.suggestedWidth || 0);` and use `effectiveMaxWidth` for scaling `outW`/`outH`.
- Compute `audioBps = wantAudio ? (target ? target.audioBps : parseKbps(settings.audioBitrate)) : 0`.
- When `target` is non-null: set `videoBitrate = target.videoBps`; if `srcVideoBitrate > 0`, apply `videoBitrate = Math.round(Math.max(100_000, Math.min(videoBitrate, srcVideoBitrate * 0.95)))`; include `(objetivo ${settings.targetSizeMB} MB)` in the `[rápido]` log line.

- [ ] **Step 5: Update `src/services/compressor.js` to reuse optional `probe` and add container duration fallback**

- Accept `probe: initialProbe = null` in `compressVideo`.
- Reuse `initialProbe` if `initialProbe?.duration > 0`; otherwise run `await probeVideo(file)`.
- Before calling `ffmpegCompress`, if `settings?.targetSizeMB > 0 && !(probe?.duration > 0)`: attempt a try/catch lightweight `mediabunny` demux (`new Input({ source: new BlobSource(file), formats: ALL_FORMATS })` -> `computeDuration()`, always calling `input.dispose?.()` in `finally`), updating `probe = { ...probe, duration: d }` when `Number.isFinite(d) && d > 0`.

- [ ] **Step 6: Verify tests and production build**

Run: `npm test; if ($LASTEXITCODE -eq 0) { npm run build }`
Expected: PASS (13/13 tests) and `vite build` exit 0.

- [ ] **Step 7: Commit**

```bash
git add src/services/ffmpegService.js src/services/fastEncoder.js src/services/compressor.js tests/unit.test.js
git commit -m "feat(engines): soportar compresion por tamano objetivo en WebCodecs y FFmpeg"
```

---

### Task 3: Metadata Preview, Unified QualityPresets (Target MB + Engine Selector), and Persistent Config

**Files:**
- Modify: `src/App.jsx`
- Modify: `src/components/HeroDropzone.jsx`
- Modify: `src/components/QualityPresets.jsx`
- Modify: `src/index.css`

**Interfaces:**
- Consumes: `calculateTargetBitrate`, `formatDuration`, `probeVideo` from `src/utils/files.js`; `webCodecsAvailable` from `src/services/compressor.js`; `compressVideo({ ..., engine, probe })` from `src/services/compressor.js`.
- Produces:
  - Controlled `QualityPresets({ config, onConfigChange, onStartCompress, isProcessing, disabledEngine, buttonLabel, effectiveDuration, originalSize, videoInfoLoaded, isBulk })`
  - `HeroDropzone({ currentFile, videoInfo, onFilesSelect, onChangeFile, onError })`

- [ ] **Step 1: Update `src/components/HeroDropzone.jsx` to display probed resolution and duration**

- Import `formatDuration` alongside `formatBytes, isVideoFile` from `../utils/files`.
- Accept `videoInfo` prop.
- In `.file-meta`, display `formatBytes(currentFile.size)`, appending `· ${videoInfo.width}×${videoInfo.height}` when `videoInfo?.width > 0 && videoInfo?.height > 0` and `· ${formatDuration(videoInfo.duration)}` when `videoInfo?.duration > 0`.

- [ ] **Step 2: Refactor `src/components/QualityPresets.jsx` to unified controlled state with Target MB bar and Engine selector**

- Export `DEFAULT_COMPRESSION_CONFIG`:
  `{ activePreset: 'high', targetSizeMB: null, customCrf: 19, customWidth: 0, widthIsExplicit: false, presetSpeed: 'superfast', targetFps: 0, audioBitrate: '160k', muteAudio: false, engine: 'auto' }`
- Keep `showAdvanced` as local pure visual accordion state (collapsing never discards config).
- Keep `.quality-grid` with the 3 presets (`Alta Calidad`, `Equilibrado`, `Archivo Chico`). Active class applies when `config.activePreset === p.id && !config.targetSizeMB`.
- Clicking a preset updates `{ activePreset: p.id, targetSizeMB: null, customCrf: p.crf, customWidth: p.width, widthIsExplicit: false, audioBitrate: p.audioBitrate }` (preserving `engine`, `presetSpeed`, `targetFps`, `muteAudio`).
- Add `.target-size-bar` below `.quality-grid`:
  - Quick pills: `Discord 10 MB` (`10`), `WhatsApp 16 MB` (`16`), `Email 25 MB` (`25`), plus `<input type="number" min="1" max="4000" step="1" placeholder="MB" />` and a `Quitar` button when `config.targetSizeMB > 0`.
  - Live feedback computed via `calculateTargetBitrate` when `!isBulk && config.targetSizeMB > 0`:
    - If `effectiveDuration > 0`: show `≈ ${(est.videoBps / 1e6).toFixed(2)} Mbps video` (+ `· máx. ${est.suggestedWidth}px auto` if `!config.widthIsExplicit && est.suggestedWidth > 0`), plus amber warning if `est.tooSmall`, plus info hint if `originalSize > 0 && config.targetSizeMB * 1024 * 1024 >= originalSize`.
    - Else if `videoInfoLoaded`: show note *"Duración no legible previamente; se calculará al iniciar o usará CRF si el contenedor no la reporta"*.
  - When `isBulk && config.targetSizeMB > 0`: show note *"Se calculará el bitrate de cada video según su duración"*.
- Inside `.advanced-panel`:
  - Disable CRF range slider when `config.targetSizeMB > 0` with helper text `"(desactivado con tamaño objetivo)"`.
  - Width `<select>` updates `{ customWidth: val, widthIsExplicit: val > 0 }`.
  - Add `Motor de Compresión:` `<select>` with options `auto` (`Automático (WebCodecs + respaldo FFmpeg)`), `fast` (`Rápido — WebCodecs (GPU)`, disabled if `!webCodecsOk`), and `wasm` (`Compatible — FFmpeg x264`).
  - Disable `Velocidad de Encoder` `<select>` when `config.engine === 'fast'`.
- `handleRun` emits:
  `{ crf: config.customCrf, width: config.targetSizeMB && !config.widthIsExplicit ? 0 : config.customWidth, presetSpeed: config.presetSpeed, fps: config.targetFps, audioBitrate: config.audioBitrate, muteAudio: config.muteAudio, targetSizeMB: config.targetSizeMB || null, engine: config.engine || 'auto' }`.

- [ ] **Step 3: Update `src/App.jsx` to probe metadata, hold persistent compression configs, and pass `engine` + `probe`**

- Import `probeVideo` from `./utils/files` and `DEFAULT_COMPRESSION_CONFIG` from `./components/QualityPresets`.
- Add states: `videoInfo`, `videoInfoLoaded`, `singleConfig` (initialized from `DEFAULT_COMPRESSION_CONFIG`), `bulkConfig` (initialized from `DEFAULT_COMPRESSION_CONFIG`).
- Add `useEffect([currentFile])` calling `probeVideo(currentFile)` with cancellation flag, setting `videoInfo`, `videoInfoLoaded`, and seeding `videoDuration` if `info.duration > 0`.
- Reset `targetSizeMB: null` on `singleConfig` inside `handleFilesSelect` (single file), `handleChangeFile`, and `handleUseCompressed`.
- Compute `effectiveDuration = (isTrimmed && trimEnd > trimStart) ? (trimEnd - trimStart) : (videoDuration || videoInfo?.duration || 0)`.
- Pass `engine: settings.engine || 'auto'` (and `probe: videoInfo` in single mode) to `compressVideo(...)` in both `handleStartCompress` and `handleBulkStart`.
- Wire new props to `HeroDropzone` and both `QualityPresets` instances (single and bulk).

- [ ] **Step 4: Add Target MB bar styles in `src/index.css`**

Style `.target-size-bar`, `.target-size-pills`, `.target-pill` (with `.active` state), `.target-custom-input`, `.target-clear-btn`, `.target-hint`, `.target-hint.warn`, and mobile responsive wrapping under `@media (max-width: 768px)`.

- [ ] **Step 5: Verify tests and production build**

Run: `npm test; if ($LASTEXITCODE -eq 0) { npm run build }`
Expected: PASS and `vite build` exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/App.jsx src/components/HeroDropzone.jsx src/components/QualityPresets.jsx src/index.css
git commit -m "feat(ui): agregar metadata previa, tamano objetivo (Target MB) y selector de motor"
```

---

### Task 4: Enhanced Video Compare Viewer (Scrubbing, Drift Sync, Frame Capture, Keyboard Shortcut)

**Files:**
- Modify: `src/components/VideoCompareViewer.jsx`
- Modify: `src/index.css`

**Interfaces:**
- Consumes: `formatDuration` from `../utils/files`
- Produces: unchanged prop signature `VideoCompareViewer({ originalUrl, compressedUrl })`

- [ ] **Step 1: Enhance `src/components/VideoCompareViewer.jsx`**

- Import `Camera` from `lucide-react` and `formatDuration` from `../utils/files`.
- Add state: `duration` (`0`) and `currentTime` (`0`). Reset both to `0` when `originalUrl` or `compressedUrl` changes.
- Add `onLoadedMetadata` on `vidAfterRef` to set `duration` when `Number.isFinite(v.duration) && v.duration > 0`.
- Add `onTimeUpdate` on `vidAfterRef`:
  - Update `setCurrentTime(vAfter.currentTime || 0)`.
  - If `isPlaying` and `vBefore && vBefore.readyState >= 2 && Number.isFinite(vBefore.duration) && Number.isFinite(vAfter.duration) && Math.abs(vBefore.duration - vAfter.duration) <= 0.5 && Math.abs(vBefore.currentTime - vAfter.currentTime) > 0.15`, set `vBefore.currentTime = vAfter.currentTime`.
- Add `handleSeek(e)`: parse `target = parseFloat(e.target.value)`; set `vAfter.currentTime = target`, `vBefore.currentTime = Math.min(target, Number.isFinite(vBefore.duration) ? vBefore.duration : target)`, and `setCurrentTime(target)`.
- Add `handleCaptureFrame`: read `v = vidAfterRef.current`; if `v && v.videoWidth > 0 && v.videoHeight > 0`, draw onto a `<canvas>` sized `v.videoWidth × v.videoHeight`, call `canvas.toBlob((blob) => { ... }, 'image/png')` to trigger download `frame-${formatDuration(v.currentTime).replace(/:/g, '-')}.png`, and revoke ObjectURL after `5000ms`.
- Add `Space` keyboard shortcut in `useEffect`: ignore when `e.target` is `INPUT`, `TEXTAREA`, `SELECT`, `BUTTON`, `A`, or `isContentEditable`; otherwise call `e.preventDefault()` and toggle play/pause (using `togglePlay` wrapped in `useCallback`).
- Render `.compare-timeline` (when `duration > 0`) with current time, range slider, and total duration, plus the `Capturar frame` button in `.compare-controls`.

- [ ] **Step 2: Add `.compare-timeline` styles in `src/index.css`**

Style `.compare-timeline` (flex row with mono time labels and full-width range slider) and ensure `.compare-controls` wraps gracefully on mobile (`flex-wrap: wrap`).

- [ ] **Step 3: Verify tests and production build**

Run: `npm test; if ($LASTEXITCODE -eq 0) { npm run build }`
Expected: PASS and `vite build` exit 0.

- [ ] **Step 4: Commit**

```bash
git add src/components/VideoCompareViewer.jsx src/index.css
git commit -m "feat(compare): agregar barra de tiempo, sincronizacion fina, captura PNG y atajo Espacio"
```

---

### Task 5: Text Watermark Mode

**Files:**
- Create: `src/utils/textWatermark.js`
- Modify: `src/components/WatermarkTool.jsx`
- Modify: `src/index.css`
- Test: `tests/unit.test.js`

**Interfaces:**
- Consumes: `onWatermarkChange` from `App.jsx` (existing `{ file, previewUrl, x, y, scale, opacity, mode?, textConfig? }` shape; `App.jsx`'s `updateWatermark` automatically revokes old `previewUrl`).
- Produces:
  - `computeTextWatermarkDimensions(textWidth, fontSize = 96, padding = 24) -> { width: number, height: number }` in `src/utils/textWatermark.js`
  - `renderTextWatermarkFile({ text, color = '#ffffff', shadow = true }) -> Promise<{ file: File, previewUrl: string } | null>` in `src/utils/textWatermark.js`

- [ ] **Step 1: Write failing unit tests for `computeTextWatermarkDimensions` and blank text handling in `tests/unit.test.js`**

```js
test('computeTextWatermarkDimensions ensures positive even dimensions with padding', () => {
  const dims = computeTextWatermarkDimensions(301, 96, 24);
  assert.equal(dims.width % 2, 0);
  assert.equal(dims.height % 2, 0);
  assert.ok(dims.width >= 348);
  assert.ok(dims.height >= 144);
});

test('renderTextWatermarkFile returns null for empty or whitespace-only text', async () => {
  assert.equal(await renderTextWatermarkFile({ text: '   ', color: '#ffffff', shadow: true }), null);
});
```

- [ ] **Step 2: Run tests to verify failure**

Run: `npm test`
Expected: FAIL because `src/utils/textWatermark.js` does not exist.

- [ ] **Step 3: Implement `src/utils/textWatermark.js`**

- `computeTextWatermarkDimensions(textWidth, fontSize = 96, padding = 24)`: compute `width = Math.max(2, Math.ceil((textWidth + padding * 2) / 2) * 2)` and `height = Math.max(2, Math.ceil((fontSize * 1.35 + padding * 2) / 2) * 2)`.
- `renderTextWatermarkFile({ text, color = '#ffffff', shadow = true })`:
  - Trim `text`; if empty, return `null`.
  - Create `<canvas>`, set `font = '700 96px "Plus Jakarta Sans", Inter, system-ui, sans-serif'`, measure `ctx.measureText(trimmed).width`, size canvas via `computeTextWatermarkDimensions`.
  - Re-apply `font`, `textBaseline = 'middle'`, `textAlign = 'center'`, optional drop shadow (`rgba(0,0,0,0.75)`, blur `14`, offsetY `4`), `fillStyle = color`, draw centered.
  - Export via `canvas.toBlob` (`'image/png'`), wrap as `new File([blob], 'marca-de-agua-texto.png', { type: 'image/png' })` and create `previewUrl = URL.createObjectURL(blob)`.

- [ ] **Step 4: Run unit tests to verify pass**

Run: `npm test`
Expected: PASS (15/15 tests passing).

- [ ] **Step 5: Add `Imagen | Texto` mode UI and debounced generation in `src/components/WatermarkTool.jsx` + CSS in `src/index.css`**

- Add `mode` state initialized from `watermark?.mode === 'text' ? 'text' : 'image'`.
- Add `textInput`, `textColor`, `textShadow` states initialized from `watermark?.textConfig` (defaults: `''`, `'#ffffff'`, `true`).
- Add `.wm-mode-tabs` (`Imagen` | `Texto`) below `.section-label`. Switching tabs does not erase an existing watermark until user modifies text or uploads/removes.
- In `Texto` mode:
  - Text input (`maxLength={60}`, placeholder `Ej: @miusuario`)
  - 4 quick color swatches (`#ffffff`, `#000000`, `#c4b5fd`, `#facc15`) + `<input type="color">`
  - Checkbox `Sombra para legibilidad`
  - Debounced (`150ms`) `useEffect` that regenerates PNG via `renderTextWatermarkFile` when in `'text'` mode and text/color/shadow changes (guarded with a `cancelled` flag so stale async `toBlob` calls revoke their own unused `previewUrl` instead of leaking or overwriting newer state!), preserving existing `watermark.x / y / scale / opacity` (or defaults `x: 5, y: 5, scale: 25, opacity: 0.85`). When `textInput.trim() === ''` and current watermark is `mode === 'text'`, calls `onWatermarkChange(null)`.
  - Reuse the existing **Opacidad** and **Tamaño** sliders and `.wm-remove-btn` whenever `watermark` is present.
- Add styles for `.wm-mode-tabs`, `.wm-mode-tab`, `.wm-text-controls`, `.wm-text-input`, `.wm-color-swatches`, `.wm-swatch`, `.wm-shadow-toggle` in `src/index.css` (with responsive layout on `< 768px`).

- [ ] **Step 6: Verify tests and production build**

Run: `npm test; if ($LASTEXITCODE -eq 0) { npm run build }`
Expected: PASS (15/15 tests) and `vite build` exit 0.

- [ ] **Step 7: Commit**

```bash
git add src/utils/textWatermark.js src/components/WatermarkTool.jsx src/index.css tests/unit.test.js
git commit -m "feat(watermark): agregar modo marca de agua de texto renderizada en canvas"
```

---

## Self-Review Notes

- **Spec coverage:** Every requirement in Sections 5.1–5.5 and Section 7 of `docs/superpowers/specs/2026-12-18-core-compression-review-improvements-design.md` maps directly to Tasks 1–5.
- **Type & signature consistency:** `calculateTargetBitrate` signature and return keys match across Tasks 1, 2, and 3; `buildArgs(..., targetVideoBps)` and `compressVideo(..., engine, probe)` match across Tasks 2 and 3; `watermark` object shape matches across `App.jsx` and Task 5.
- **Review Focus coverage:** All 5 failure modes have explicit handling and verification steps in Tasks 1, 2, 4, and 5.
