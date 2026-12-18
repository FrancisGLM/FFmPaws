import React, { useState } from 'react';
import { Sliders, Zap, Play, Target, X } from 'lucide-react';
import { calculateTargetBitrate } from '../utils/files';
import { webCodecsAvailable } from '../services/compressor';

const PRESETS = [
  {
    id: 'high',
    name: 'Alta Calidad',
    desc: 'Mínima pérdida visual. Excelente para videos importantes.',
    crf: 19,
    width: 0,
    audioBitrate: '160k',
    badge: 'Recomendado',
  },
  {
    id: 'balanced',
    name: 'Equilibrado',
    desc: 'Gran reducción de tamaño conservando buena nitidez.',
    crf: 24,
    width: 1920,
    audioBitrate: '128k',
  },
  {
    id: 'small',
    name: 'Archivo Chico',
    desc: 'Máxima compresión ideal para enviar por chat o email.',
    crf: 30,
    width: 1280,
    audioBitrate: '96k',
  },
];

const TARGET_PRESETS = [
  { label: 'Discord 10 MB', mb: 10 },
  { label: 'WhatsApp 16 MB', mb: 16 },
  { label: 'Email 25 MB', mb: 25 },
];

export const DEFAULT_COMPRESSION_CONFIG = {
  activePreset: 'high',
  targetSizeMB: null,
  customCrf: 19,
  customWidth: 0,
  widthIsExplicit: false,
  presetSpeed: 'superfast',
  targetFps: 0,
  audioBitrate: '160k',
  muteAudio: false,
  engine: 'auto',
};

export default function QualityPresets({
  config = DEFAULT_COMPRESSION_CONFIG,
  onConfigChange,
  onStartCompress,
  isProcessing,
  disabledEngine,
  buttonLabel,
  effectiveDuration = 0,
  sourceDuration = 0,
  originalSize = 0,
  videoInfoLoaded = false,
  isBulk = false,
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const webCodecsOk = webCodecsAvailable();

  const patch = (updates) => {
    onConfigChange?.({ ...config, ...updates });
  };

  const hasTarget = config.targetSizeMB > 0;
  const isEngineBlocked = disabledEngine && (!webCodecsOk || config.engine === 'wasm');

  const targetEstimate = !isBulk && hasTarget && effectiveDuration > 0
    ? calculateTargetBitrate({
        targetSizeMB: config.targetSizeMB,
        durationSec: effectiveDuration,
        audioBitrate: config.audioBitrate,
        muteAudio: config.muteAudio,
        sourceFileSizeBytes: originalSize,
        sourceDurationSec: sourceDuration || effectiveDuration,
      })
    : null;

  const alreadySmaller = !isBulk && hasTarget && originalSize > 0 && config.targetSizeMB * 1024 * 1024 >= originalSize;

  const handleSelectPreset = (p) => {
    patch({
      activePreset: p.id,
      targetSizeMB: null,
      customCrf: p.crf,
      customWidth: p.width,
      widthIsExplicit: false,
      audioBitrate: p.audioBitrate,
    });
  };

  const handleSelectTargetMB = (mb) => {
    if (config.targetSizeMB === mb) {
      patch({ targetSizeMB: null });
    } else {
      patch({ targetSizeMB: mb });
    }
  };

  const handleCustomTargetChange = (e) => {
    const raw = e.target.value;
    if (raw === '') {
      patch({ targetSizeMB: null });
      return;
    }
    const val = Math.min(4000, Math.max(1, parseFloat(raw)));
    if (Number.isFinite(val)) {
      patch({ targetSizeMB: val });
    }
  };

  const handleRun = () => {
    const settings = {
      crf: config.customCrf,
      width: hasTarget && !config.widthIsExplicit ? 0 : config.customWidth,
      presetSpeed: config.presetSpeed,
      fps: config.targetFps,
      audioBitrate: config.audioBitrate,
      muteAudio: config.muteAudio,
      targetSizeMB: hasTarget ? config.targetSizeMB : null,
      engine: config.engine || 'auto',
    };
    onStartCompress(settings);
  };

  return (
    <section className="panel workflow">
      <div className="section-label">
        <Zap className="w-4 h-4 text-violet-400" />
        Configuración de Compresión
      </div>

      <div className="quality-grid">
        {PRESETS.map((p) => (
          <div
            key={p.id}
            className={`quality-opt ${config.activePreset === p.id && !hasTarget ? 'active' : ''}`}
            onClick={() => handleSelectPreset(p)}
          >
            {p.badge && <span className="badge">{p.badge}</span>}
            <div className="qname">{p.name}</div>
            <div className="qdesc">{p.desc}</div>
          </div>
        ))}
      </div>

      <div className="target-size-bar">
        <div className="target-size-header">
          <Target className="w-3.5 h-3.5" style={{ color: 'var(--emerald)' }} />
          <span>Tamaño objetivo (opcional):</span>
          {hasTarget && (
            <button
              type="button"
              className="target-clear-btn"
              onClick={() => patch({ targetSizeMB: null })}
            >
              <X className="w-3 h-3" />
              Quitar
            </button>
          )}
        </div>

        <div className="target-size-pills">
          {TARGET_PRESETS.map((tp) => (
            <button
              key={tp.mb}
              type="button"
              className={`target-pill ${config.targetSizeMB === tp.mb ? 'active' : ''}`}
              onClick={() => handleSelectTargetMB(tp.mb)}
            >
              {tp.label}
            </button>
          ))}
          <div className="target-custom-wrap">
            <input
              type="number"
              className="target-custom-input"
              min="1"
              max="4000"
              step="1"
              placeholder="Otro"
              aria-label="Tamaño objetivo personalizado en MB"
              value={hasTarget ? config.targetSizeMB : ''}
              onChange={handleCustomTargetChange}
            />
            <span className="target-custom-unit">MB</span>
          </div>
        </div>

        {hasTarget && isBulk && (
          <div className="target-hint">
            Se calculará el bitrate de cada video según su duración.
          </div>
        )}

        {hasTarget && !isBulk && targetEstimate && (
          <div className={`target-hint ${targetEstimate.tooSmall ? 'warn' : ''}`}>
            {targetEstimate.tooSmall
              ? `El límite de ${config.targetSizeMB} MB es muy ajustado para esta duración; la calidad será muy baja o podría superarse levemente.`
              : `≈ ${(targetEstimate.videoBps / 1e6).toFixed(2)} Mbps video` +
                (!config.widthIsExplicit && targetEstimate.suggestedWidth > 0
                  ? ` · escala auto máx. ${targetEstimate.suggestedWidth}px`
                  : '') +
                (targetEstimate.effectiveAudioBitrate && !config.muteAudio
                  ? ` · audio ${targetEstimate.effectiveAudioBitrate}`
                  : '')}
          </div>
        )}

        {alreadySmaller && (
          <div className="target-hint">
            El video original ya pesa menos que {config.targetSizeMB} MB; se aplicará un tope para no inflar el archivo.
          </div>
        )}

        {hasTarget && !isBulk && videoInfoLoaded && effectiveDuration === 0 && (
          <div className="target-hint">
            Duración no legible previamente; se calculará al iniciar o usará CRF si el contenedor no la reporta.
          </div>
        )}
      </div>

      <div
        className="advanced-toggle"
        onClick={() => setShowAdvanced(!showAdvanced)}
      >
        <Sliders className="w-3.5 h-3.5 text-violet-400" />
        {showAdvanced ? '▾ Ocultar ajustes avanzados' : '▸ Controles avanzados (CRF, motor, resolución, audio)'}
      </div>

      {showAdvanced && (
        <div className="advanced-panel">
          <div className="adv-row">
            <label>
              Factor de Calidad (CRF: 18 = Casi sin pérdida, 36 = Muy liviano)
              {hasTarget ? ' · desactivado con tamaño objetivo' : ''}:
            </label>
            <span className="val">{hasTarget ? 'Auto' : config.customCrf}</span>
          </div>
          <input
            type="range"
            min="18"
            max="36"
            disabled={hasTarget}
            value={config.customCrf}
            onChange={(e) => patch({ customCrf: parseInt(e.target.value, 10) })}
          />

          <div className="adv-row" style={{ marginTop: '8px' }}>
            <label>Motor de Compresión:</label>
            <select
              value={config.engine}
              onChange={(e) => patch({ engine: e.target.value })}
            >
              <option value="auto">Automático (WebCodecs + respaldo FFmpeg)</option>
              <option value="fast" disabled={!webCodecsOk}>
                {webCodecsOk ? 'Rápido — WebCodecs (GPU)' : 'Rápido — WebCodecs (no disponible)'}
              </option>
              <option value="wasm">Compatible — FFmpeg x264</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Ancho Máximo (Escala):</label>
            <select
              value={hasTarget && !config.widthIsExplicit ? 0 : config.customWidth}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                patch({ customWidth: val, widthIsExplicit: val > 0 });
              }}
            >
              <option value="0">
                {hasTarget && !config.widthIsExplicit ? 'Automático (según tamaño objetivo)' : 'Original (Sin escalar)'}
              </option>
              <option value="1920">1920px (Full HD)</option>
              <option value="1280">1280px (HD 720p)</option>
              <option value="854">854px (FWVGA 480p)</option>
              <option value="640">640px (SD 360p)</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Velocidad de Encoder (solo motor FFmpeg):</label>
            <select
              disabled={config.engine === 'fast'}
              value={config.presetSpeed}
              onChange={(e) => patch({ presetSpeed: e.target.value })}
            >
              <option value="ultrafast">Ultrafast (Más rápido, archivo más grande)</option>
              <option value="superfast">Superfast (Recomendado)</option>
              <option value="veryfast">Veryfast</option>
              <option value="faster">Faster</option>
              <option value="fast">Fast</option>
              <option value="medium">Medium (Mayor compresión, procesa más lento)</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Cuadros por segundo (FPS):</label>
            <select
              value={config.targetFps}
              onChange={(e) => patch({ targetFps: parseInt(e.target.value, 10) })}
            >
              <option value="0">Conservar FPS original</option>
              <option value="60">60 FPS</option>
              <option value="30">30 FPS</option>
              <option value="24">24 FPS (Cine)</option>
            </select>
          </div>

          <div className="adv-row">
            <label>Calidad de Audio (AAC):</label>
            <select
              disabled={config.muteAudio}
              value={config.audioBitrate}
              onChange={(e) => patch({ audioBitrate: e.target.value })}
            >
              <option value="192k">192 kbps (Estudio)</option>
              <option value="160k">160 kbps (Alta)</option>
              <option value="128k">128 kbps (Estándar)</option>
              <option value="96k">96 kbps (Economía)</option>
            </select>
          </div>

          <div className="adv-row" style={{ justifyContent: 'flex-start', gap: '10px' }}>
            <input
              type="checkbox"
              id="muteAudio"
              checked={config.muteAudio}
              onChange={(e) => patch({ muteAudio: e.target.checked })}
              style={{ width: '16px', height: '16px', accentColor: 'var(--violet-primary)' }}
            />
            <label htmlFor="muteAudio" style={{ cursor: 'pointer' }}>
              Silenciar pista de audio (Eliminar audio para reducir peso extra)
            </label>
          </div>
        </div>
      )}

      <button
        className="run-btn"
        onClick={handleRun}
        disabled={isProcessing || isEngineBlocked}
      >
        <Play className="w-5 h-5 fill-current" />
        {isProcessing ? 'Comprimiendo video...' : (buttonLabel || 'Comprimir Video Ahora')}
      </button>
    </section>
  );
}
