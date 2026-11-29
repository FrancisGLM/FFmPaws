import React, { useEffect, useRef } from 'react';
import { Activity, XCircle } from 'lucide-react';
import { formatDuration } from '../utils/files';

export default function LedgerProgress({
  statusText, progressPct, etaSec, speed, logLines, isProcessing, onCancel,
}) {
  const logContainerRef = useRef(null);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logLines]);

  const meta = [];
  if (isProcessing && speed > 0) meta.push(`${speed.toFixed(speed >= 10 ? 0 : 1)}x velocidad`);
  if (isProcessing && etaSec != null && isFinite(etaSec)) meta.push(`quedan ~${formatDuration(etaSec)}`);

  return (
    <div className="ledger">
      <div className="ledger-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Activity className={`w-4 h-4 text-violet-400 ${isProcessing ? 'animate-pulse' : ''}`} />
          <span>{statusText || 'Procesando...'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {meta.length > 0 && (
            <span style={{ color: 'var(--ink-muted)', fontSize: '0.85em' }}>{meta.join(' · ')}</span>
          )}
          <span>{progressPct}%</span>
          {isProcessing && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              title="Cancelar"
              style={{
                display: 'flex', alignItems: 'center', gap: '4px', background: 'transparent',
                border: '1px solid rgba(248,113,113,.5)', color: '#f87171', borderRadius: '8px',
                padding: '2px 8px', cursor: 'pointer', fontSize: '0.8em',
              }}
            >
              <XCircle className="w-3.5 h-3.5" /> Cancelar
            </button>
          )}
        </div>
      </div>

      <div className="vu-bar">
        <div className="vu-fill" style={{ width: `${progressPct}%` }} />
      </div>

      <div className="ledger-log" ref={logContainerRef}>
        {logLines && logLines.length > 0 ? (
          logLines.map((line, idx) => <div key={idx}>{line}</div>)
        ) : (
          <div style={{ color: 'var(--ink-muted)' }}>Esperando salida del motor...</div>
        )}
      </div>
    </div>
  );
}
