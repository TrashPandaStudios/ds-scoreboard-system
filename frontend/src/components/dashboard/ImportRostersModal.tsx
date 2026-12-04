import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  UploadCloud,
  Users,
  X,
} from 'lucide-react';
import { staffRequest } from '../../api/staffRequest';
import { RosterImportResult, Team } from '../../types/scoreboard';
import {
  LONG_FORMAT_SAMPLE,
  WIDE_FORMAT_SAMPLE,
  parseTeamRosterImport,
} from '../../utils/rosterParser';

interface ImportRostersModalProps {
  existingTeams: Team[];
  onClose: () => void;
  onImported: (result: RosterImportResult) => void;
}

const normalize = (name: string) => name.trim().toLowerCase();

export const ImportRostersModal: React.FC<ImportRostersModalProps> = ({
  existingTeams,
  onClose,
  onImported,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const textareaId = useId();

  const [rawText, setRawText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<RosterImportResult | null>(null);

  useEffect(() => {
    const element = dialogRef.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const existingTeamMap = useMemo(() => {
    const map = new Map<string, Team>();
    for (const team of existingTeams) {
      map.set(normalize(team.name), team);
    }
    return map;
  }, [existingTeams]);

  const parsed = useMemo(() => parseTeamRosterImport(rawText), [rawText]);

  const newTeamsCount = useMemo(
    () => parsed.teams.filter((t) => !existingTeamMap.has(normalize(t.teamName))).length,
    [parsed.teams, existingTeamMap]
  );

  const loadFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = typeof event.target?.result === 'string' ? event.target.result : '';
      setRawText(text);
      setFileName(file.name);
      setSubmitError(null);
    };
    reader.readAsText(file);
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      loadFile(file);
    }
    event.target.value = '';
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      loadFile(file);
    }
  };

  const handleDownloadTemplate = (format: 'long' | 'wide') => {
    const content = format === 'long' ? LONG_FORMAT_SAMPLE : WIDE_FORMAT_SAMPLE;
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = format === 'long' ? 'team_players_long_template.csv' : 'team_players_wide_template.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const canImport = !submitting && parsed.teams.length > 0 && parsed.errors.length === 0;

  const handleImport = async () => {
    if (!canImport) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await staffRequest('/api/teams/rosters/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          teams: parsed.teams.map((entry) => ({
            teamName: entry.teamName,
            players: entry.players,
          })),
          replaceExisting,
        }),
      });
      const data: RosterImportResult = await response.json();
      setResult(data);
      onImported(data);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Failed to import player rosters.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={(event) => {
        if (submitting) {
          event.preventDefault();
          return;
        }
        onClose();
      }}
      className="w-[calc(100%-2rem)] max-w-4xl max-h-[calc(100%-2rem)] rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)] p-0 text-[var(--court-ink)] shadow-2xl backdrop:bg-black/70 overflow-hidden"
    >
      <div className="flex max-h-[90vh] flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--court-line-soft)] bg-[var(--court-subtle)] px-6 py-4 shrink-0">
          <div>
            <h2 id={headingId} className="text-lg font-bold text-[var(--court-ink)] flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-[var(--court-accent-link)]" aria-hidden="true" />
              <span>Import team players</span>
            </h2>
            <p className="mt-0.5 text-xs text-[var(--court-muted)]">
              Upload a CSV/TSV file or paste rows from a spreadsheet to load player names across teams before check-in.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close import dialog"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--court-muted)] hover:bg-[var(--court-control-bg)] hover:text-[var(--court-ink)] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-5">
          {result ? (
            <div className="flex flex-col items-center gap-5 py-4 text-center">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl border"
                style={{
                  backgroundColor: 'var(--signal-live-tint)',
                  borderColor: 'var(--signal-live-border)',
                  color: 'var(--signal-live-text)',
                }}
              >
                <CheckCircle2 className="h-8 w-8" />
              </div>

              <div className="max-w-xl">
                <h3 className="text-xl font-bold text-[var(--court-ink)]">Player rosters imported</h3>
                <p className="mt-1 text-sm text-[var(--court-muted)]">
                  Updated <strong className="text-[var(--court-ink)]">{result.teamsProcessed}</strong>{' '}
                  {result.teamsProcessed === 1 ? 'team' : 'teams'}
                  {result.teamsCreated > 0 && ` (${result.teamsCreated} newly registered)`}: added{' '}
                  <strong className="text-[var(--court-ink)]">{result.playersAdded}</strong>{' '}
                  {result.playersAdded === 1 ? 'player' : 'players'}
                  {result.playersSkipped > 0 && `, kept/skipped ${result.playersSkipped}`}
                  {result.playersRemoved > 0 && `, removed ${result.playersRemoved}`}.
                </p>
              </div>

              <div className="w-full max-w-2xl rounded-xl border border-[var(--court-line-soft)] bg-[var(--court-subtle)] overflow-hidden text-left">
                <table className="w-full text-xs">
                  <thead className="border-b border-[var(--court-line-soft)] bg-[var(--court-surface)] text-[var(--court-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Team</th>
                      <th className="px-3 py-2 font-semibold text-right">Added</th>
                      <th className="px-3 py-2 font-semibold text-right">Kept / Skipped</th>
                      {result.playersRemoved > 0 && (
                        <th className="px-3 py-2 font-semibold text-right">Removed</th>
                      )}
                      <th className="px-3 py-2 font-semibold text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--court-line-soft)]">
                    {result.teams.map((entry) => (
                      <tr key={entry.teamId}>
                        <td className="px-3 py-2 font-semibold text-[var(--court-ink)]">
                          <span>{entry.teamName}</span>
                          {entry.created && (
                            <span
                              className="ml-2 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                              style={{
                                backgroundColor: 'var(--signal-live-tint)',
                                borderColor: 'var(--signal-live-border)',
                                color: 'var(--signal-live-text)',
                              }}
                            >
                              New team
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-[var(--signal-live-text)] font-semibold">
                          +{entry.addedCount}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-[var(--court-muted)]">
                          {entry.skippedCount}
                        </td>
                        {result.playersRemoved > 0 && (
                          <td className="px-3 py-2 text-right tabular-nums text-[var(--drone-red-text)]">
                            {entry.removedCount > 0 ? `-${entry.removedCount}` : '0'}
                          </td>
                        )}
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-[var(--court-ink)]">
                          {entry.totalPlayers}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="rounded-lg px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
                style={{ backgroundColor: 'var(--drone-blue-solid)' }}
              >
                Done
              </button>
            </div>
          ) : (
            <>
              {submitError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border p-3 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--drone-red-tint)',
                    borderColor: 'var(--drone-red-border)',
                    color: 'var(--drone-red-text)',
                  }}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* Upload & Template Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.tsv,.txt"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--court-ink)] hover:bg-[var(--court-control-hover)]"
                  >
                    <UploadCloud className="h-3.5 w-3.5 text-[var(--court-accent-link)]" />
                    <span>{fileName ? `Loaded: ${fileName}` : 'Upload CSV / TSV'}</span>
                  </button>
                  {rawText && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText('');
                        setFileName(null);
                        setSubmitError(null);
                      }}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--court-muted)] hover:text-[var(--court-ink)]"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--court-muted)] mr-1">Try sample:</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRawText(LONG_FORMAT_SAMPLE);
                      setFileName(null);
                      setSubmitError(null);
                    }}
                    className="rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--court-ink-secondary)] hover:bg-[var(--court-control-hover)]"
                  >
                    Team, Player
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRawText(WIDE_FORMAT_SAMPLE);
                      setFileName(null);
                      setSubmitError(null);
                    }}
                    className="rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--court-ink-secondary)] hover:bg-[var(--court-control-hover)]"
                  >
                    Team, Player 1..5
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTemplate('long')}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--court-accent-link)] hover:bg-[var(--court-control-hover)]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Template CSV</span>
                  </button>
                </div>
              </div>

              {/* Paste / Drop Textarea */}
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className="flex flex-col gap-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--court-muted)]">
                  <label htmlFor={textareaId} className="font-semibold text-[var(--court-ink-secondary)]">
                    Paste spreadsheet cells or CSV rows (or drop a file here)
                  </label>
                  <span>Supports &ldquo;Team, Player&rdquo; or &ldquo;Team, Player 1, Player 2, ...&rdquo;</span>
                </div>
                <textarea
                  id={textareaId}
                  rows={7}
                  value={rawText}
                  onChange={(event) => {
                    setRawText(event.target.value);
                    setSubmitError(null);
                  }}
                  placeholder={`Team,Player\nRed Phoenix,Alex Rivera\nRed Phoenix,Maya Lin\n\n— or —\n\nTeam,Player 1,Player 2,Player 3\nRed Phoenix,Alex Rivera,Maya Lin,Jordan Cruz`}
                  className="w-full rounded-xl border bg-[var(--court-subtle)] px-3.5 py-3 font-mono text-xs leading-relaxed text-[var(--court-ink)] placeholder:text-[var(--court-muted)]/70 transition-colors"
                  style={{
                    borderColor: isDragging ? 'var(--court-accent-link)' : 'var(--court-line)',
                  }}
                />
              </div>

              {/* Replace Existing Option */}
              <div className="rounded-xl border border-[var(--court-line-soft)] bg-[var(--court-subtle)] p-3.5">
                <label className="flex items-start gap-2.5 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    onChange={(event) => setReplaceExisting(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded"
                  />
                  <div>
                    <span className="font-semibold text-[var(--court-ink)]">
                      Replace existing rosters for imported teams
                    </span>
                    <p className="mt-0.5 text-[var(--court-muted)]">
                      {replaceExisting
                        ? 'Existing players on imported teams who are not listed below will be removed. Teams not included in this import stay untouched.'
                        : 'Default: adds new players, skips duplicates already on a team, and automatically registers any new teams.'}
                    </p>
                  </div>
                </label>
              </div>

              {/* Validation Errors & Warnings */}
              {parsed.errors.length > 0 && (
                <div
                  role="alert"
                  className="flex flex-col gap-1 rounded-xl border p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--drone-red-tint)',
                    borderColor: 'var(--drone-red-border)',
                    color: 'var(--drone-red-text)',
                  }}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Fix these issues before importing:</span>
                  </div>
                  <ul className="list-disc pl-6 space-y-0.5">
                    {parsed.errors.slice(0, 5).map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                    {parsed.errors.length > 5 && <li>And {parsed.errors.length - 5} more error(s).</li>}
                  </ul>
                </div>
              )}

              {parsed.warnings.length > 0 && (
                <div
                  className="flex items-start gap-2 rounded-xl border p-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--signal-amber-tint)',
                    borderColor: 'var(--signal-amber-border)',
                    color: 'var(--signal-amber-text)',
                  }}
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    <span>{parsed.warnings[0]}</span>
                    {parsed.warnings.length > 1 && (
                      <span className="ml-1 opacity-85">(+{parsed.warnings.length - 1} more)</span>
                    )}
                  </div>
                </div>
              )}

              {/* Preview Table */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[var(--court-ink)]">Roster preview</span>
                    {parsed.detectedFormat && (
                      <span className="rounded-md bg-[var(--court-control-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--court-muted)]">
                        {parsed.detectedFormat === 'wide' ? 'Wide layout' : 'Long layout'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[var(--court-muted)] tabular-nums">
                    <span>
                      Teams: <strong className="text-[var(--court-ink)]">{parsed.teams.length}</strong>
                      {newTeamsCount > 0 && ` (${newTeamsCount} new)`}
                    </span>
                    <span>
                      Players: <strong className="text-[var(--court-ink)]">{parsed.totalPlayers}</strong>
                    </span>
                    {parsed.totalDuplicates > 0 && (
                      <span>{parsed.totalDuplicates} duplicate(s) collapsed</span>
                    )}
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--court-line-soft)] bg-[var(--court-subtle)]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-[var(--court-line-soft)] bg-[var(--court-surface)] text-[var(--court-muted)]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Team</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold">Players</th>
                        <th className="px-3 py-2 font-semibold text-right">Count</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--court-line-soft)]">
                      {parsed.teams.map((entry) => {
                        const existing = existingTeamMap.get(normalize(entry.teamName));
                        return (
                          <tr key={normalize(entry.teamName)}>
                            <td className="px-3 py-2 font-semibold text-[var(--court-ink)] align-top whitespace-nowrap">
                              {existing ? existing.name : entry.teamName}
                            </td>
                            <td className="px-3 py-2 align-top whitespace-nowrap">
                              {existing ? (
                                <span className="rounded-full border border-[var(--court-line-soft)] bg-[var(--court-control-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--court-muted)]">
                                  Existing
                                </span>
                              ) : (
                                <span
                                  className="rounded-full border px-2 py-0.5 text-[11px] font-semibold"
                                  style={{
                                    backgroundColor: 'var(--signal-live-tint)',
                                    borderColor: 'var(--signal-live-border)',
                                    color: 'var(--signal-live-text)',
                                  }}
                                >
                                  New team
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-[var(--court-ink-secondary)]">
                              <div className="flex flex-wrap gap-1">
                                {entry.players.map((player) => (
                                  <span
                                    key={player}
                                    className="rounded-md border border-[var(--court-line-soft)] bg-[var(--court-surface)] px-1.5 py-0.5 text-[11px]"
                                  >
                                    {player}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums text-[var(--court-ink)] align-top">
                              {entry.players.length}
                            </td>
                          </tr>
                        );
                      })}
                      {parsed.teams.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-[var(--court-muted)]">
                            <Users className="mx-auto mb-1.5 h-6 w-6 opacity-50" />
                            Paste or upload player rows above to preview teams and players.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        {!result && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--court-line-soft)] bg-[var(--court-subtle)] px-6 py-4 shrink-0">
            <span className="text-xs text-[var(--court-muted)]">
              {parsed.teams.length > 0
                ? replaceExisting
                  ? `Will replace rosters for ${parsed.teams.length} team(s).`
                  : `Will merge ${parsed.totalPlayers} player(s) into ${parsed.teams.length} team(s).`
                : 'Ready for CSV, TSV, or spreadsheet paste.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg bg-[var(--court-control-bg)] px-4 py-2 text-xs font-semibold text-[var(--court-ink-secondary)] hover:bg-[var(--court-control-hover)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canImport}
                onClick={() => void handleImport()}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--drone-blue-solid)' }}
              >
                <UploadCloud className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'Importing…'
                    : replaceExisting
                      ? `Replace ${parsed.teams.length || ''} roster${parsed.teams.length === 1 ? '' : 's'}`
                      : `Import ${parsed.totalPlayers || ''} player${parsed.totalPlayers === 1 ? '' : 's'}`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};
