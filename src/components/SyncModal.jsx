import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
  Upload,
  X,
} from 'lucide-react';
import BrandMark from './BrandMark.jsx';

const SPORTS_LIST = [
  { key: 'football', label: 'Football', league: 'MVFC · DakotaDome' },
  { key: 'mbb', label: "Men's Basketball", league: 'Summit League · SCSC' },
  { key: 'wbb', label: "Women's Basketball", league: 'Summit League · SCSC' },
  { key: 'wvb', label: "Women's Volleyball", league: 'Summit League · SCSC' },
  { key: 'wsoc', label: "Women's Soccer", league: 'Summit League · First Bank & Trust' },
];

function formatStamp(iso) {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Live Data Sync Manager modal.
 * Integrates with /api/status, /api/sync, /api/import (pipeline/server.py)
 * AND provides an immediate in-browser JSON/CSV fallback when offline.
 */
export default function SyncModal({
  isOpen,
  onClose,
  meta,
  selectedSeasons,
  serverStatus,
  syncState,
  onCheckStatus,
  onTriggerSync,
  onImportData,
}) {
  const [importSport, setImportSport] = useState('football');
  const [importSeason, setImportSeason] = useState('');
  const [importFeedback, setImportFeedback] = useState(null);
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    if (onCheckStatus) onCheckStatus();
    const onKey = (e) => {
      if (e.key === 'Escape') onClose && onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onCheckStatus, onClose]);

  useEffect(() => {
    const defaultS =
      selectedSeasons?.[importSport] || meta?.sports?.[importSport]?.defaultSeason || '';
    setImportSeason(defaultS);
  }, [importSport, selectedSeasons, meta]);

  if (!isOpen) return null;

  const isServerOnline = Boolean(serverStatus?.online);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsImporting(true);
    setImportFeedback(null);
    try {
      const content = await file.text();
      const format = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
      const result = await onImportData({
        sport: importSport,
        season: importSeason,
        format,
        content,
        fileName: file.name,
      });
      setImportFeedback({
        ok: true,
        text:
          result?.message ||
          `Imported ${result?.importedCount ?? 'new'} game(s) into ${importSport.toUpperCase()} (${
            result?.mode === 'server' ? 'persisted via sync server' : 'loaded in browser session'
          }).`,
      });
    } catch (err) {
      setImportFeedback({
        ok: false,
        text: err?.message || 'Could not parse uploaded file. Check JSON or CSV formatting.',
      });
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  return (
    <div
      className="overlay-backdrop overlay-backdrop--center"
      role="dialog"
      aria-modal="true"
      aria-label="Live Data Sync Manager"
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
    >
      <div className="modal">
        <div className="modal__header">
          <div className="modal__header-brand">
            <BrandMark variant="paw" height={32} decorative />
            <div>
              <div
                className="kicker"
                style={{ color: 'rgba(255,255,255,0.58)', fontSize: '0.64rem' }}
              >
                USD Coyotes Stats Pipeline
              </div>
              <h2 className="modal__title">Live Stats Sync &amp; Import Manager</h2>
            </div>
          </div>
          <button
            type="button"
            className="btn btn--inverse btn--sm"
            onClick={onClose}
            aria-label="Close sync modal"
          >
            <X size={16} />
          </button>
        </div>

        <div className="modal__body">
          {/* Server Connectivity Banner */}
          <div
            className="panel panel--recessed"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: '12px',
              padding: '13px 16px',
            }}
          >
            <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
              <Server
                size={17}
                style={{
                  marginTop: '2px',
                  color: isServerOnline ? 'var(--tone-positive)' : 'var(--pewter-dark)',
                  flexShrink: 0,
                }}
              />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.85rem', color: 'var(--ink-primary)' }}>
                  {isServerOnline
                    ? 'Local Sync Server Connected (127.0.0.1:8787)'
                    : 'Static Snapshot Mode — Local Sync Server Offline'}
                </div>
                <p className="text-muted" style={{ fontSize: '0.77rem', marginTop: '3px' }}>
                  {isServerOnline
                    ? 'Ready to fetch fresh box scores & player stats from ESPN and GoYotes Sidearm.'
                    : 'Run `python3 pipeline/server.py` for one-click live syncing, or upload JSON/CSV below to update in-browser immediately.'}
                </p>
              </div>
            </div>
            <span className={`tag ${isServerOnline ? 'tag--positive' : 'tag--steel'}`}>
              {isServerOnline ? 'Connected' : 'Snapshot'}
            </span>
          </div>

          {/* Feedback Banner */}
          {syncState?.message && (
            <div
              className="panel"
              style={{
                padding: '10px 14px',
                borderLeft: `3px solid ${
                  syncState.error ? 'var(--coyote-red)' : 'var(--tone-positive)'
                }`,
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontSize: '0.82rem',
              }}
            >
              {syncState.error ? (
                <AlertCircle size={16} color="var(--coyote-red)" />
              ) : (
                <CheckCircle2 size={16} color="var(--tone-positive)" />
              )}
              <span>{syncState.message}</span>
            </div>
          )}

          {/* Per-Sport Sync Status & Triggers */}
          <div>
            <div className="row-between" style={{ marginBottom: '10px' }}>
              <span className="kicker">Program Datasets</span>
              <button
                type="button"
                id="sync-all-sports-btn"
                className="btn btn--primary btn--sm"
                disabled={syncState?.loading}
                onClick={() => onTriggerSync && onTriggerSync('all')}
              >
                <RefreshCw size={13} className={syncState?.loading ? 'is-spinning' : ''} />
                <span>{syncState?.loading ? 'Syncing…' : 'Sync All 5 Programs'}</span>
              </button>
            </div>

            <div className="stack-sm">
              {SPORTS_LIST.map((sp) => {
                const info = meta?.sports?.[sp.key];
                const isThisSyncing =
                  syncState?.loading && (syncState.sport === sp.key || syncState.sport === 'all');
                return (
                  <div className="sync-sport-row" key={sp.key}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {sp.label}{' '}
                        <span className="kicker" style={{ marginLeft: '6px' }}>
                          {info?.record || sp.league}
                        </span>
                      </div>
                      <div
                        className="font-mono"
                        style={{ fontSize: '0.69rem', color: 'var(--ink-muted)', marginTop: '2px' }}
                      >
                        {info
                          ? `${info.completedGamesCount ?? info.gamesCount ?? 0} games · ${
                              info.playersCount ?? 0
                            } athletes · Updated ${formatStamp(info.lastUpdated)}`
                          : 'Waiting for dataset metadata'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn--sm"
                      disabled={syncState?.loading}
                      onClick={() => onTriggerSync && onTriggerSync(sp.key)}
                    >
                      <RefreshCw size={12} className={isThisSyncing ? 'is-spinning' : ''} />
                      <span>Refresh</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Direct JSON / CSV Upload (Server + Client-Side Fallback) */}
          <div>
            <div className="kicker" style={{ marginBottom: '8px' }}>
              Manual Box-Score Import (JSON / CSV)
            </div>
            <div className="dropzone">
              <div className="row-wrap" style={{ justifyContent: 'center', marginBottom: '6px' }}>
                <select
                  aria-label="Target sport for import"
                  className="select-control select-control--mono"
                  value={importSport}
                  onChange={(e) => setImportSport(e.target.value)}
                >
                  {SPORTS_LIST.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  aria-label="Season key"
                  className="input-control font-mono"
                  style={{ width: '110px', fontSize: '0.78rem' }}
                  value={importSeason}
                  onChange={(e) => setImportSeason(e.target.value)}
                  placeholder="Season"
                />
                <label className="btn btn--ink btn--sm" style={{ cursor: 'pointer' }}>
                  <Upload size={13} />
                  <span>{isImporting ? 'Importing…' : 'Choose JSON / CSV'}</span>
                  <input
                    type="file"
                    accept=".json,.csv,application/json,text/csv"
                    style={{ display: 'none' }}
                    onChange={handleFileUpload}
                    disabled={isImporting}
                  />
                </label>
              </div>
              <p className="text-muted" style={{ fontSize: '0.75rem', maxWidth: '50ch' }}>
                Uploads merge into the selected sport &amp; season via <code>POST /api/import</code>{' '}
                when the sync server is active, or update in-browser state immediately when offline.
              </p>
              {importFeedback && (
                <div
                  className={`tag ${importFeedback.ok ? 'tag--positive' : 'tag--negative'}`}
                  style={{ marginTop: '4px', textTransform: 'none' }}
                >
                  {importFeedback.text}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal__footer">
          <span className="font-mono" style={{ fontSize: '0.71rem', color: 'var(--ink-muted)' }}>
            <Database size={12} style={{ verticalAlign: '-2px', marginRight: '5px' }} />
            Snapshot generated: {formatStamp(meta?.generatedAt)}
          </span>
          <button type="button" className="btn btn--sm" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
