import { ClipboardEvent, FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ListPlus, UserPlus, X } from 'lucide-react';
import { staffRequest } from '../../api/staffRequest';
import { SingleTeamBulkResult, Team, TeamPlayer } from '../../types/scoreboard';
import { parseSingleTeamPlayerList } from '../../utils/rosterParser';

interface Props {
  team: Team;
  onClose: () => void;
  onRosterChange?: (playerCount: number) => void;
}

const normalize = (value: string) => value.trim().toLowerCase();

export function TeamRosterDialog({ team, onClose, onRosterChange }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const bulkInput = useRef<HTMLTextAreaElement>(null);
  const headingId = useId();
  const inputId = useId();
  const bulkInputId = useId();

  const [players, setPlayers] = useState<TeamPlayer[] | null>(null);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [editing, setEditing] = useState<TeamPlayer | null>(null);
  const [name, setName] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const url = `/api/teams/${team.id}/players`;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let active = true;
    staffRequest(url)
      .then((response) => response.json())
      .then((roster: TeamPlayer[]) => {
        if (active) {
          setPlayers(roster);
          onRosterChange?.(roster.length);
        }
      })
      .catch(() => { if (active) setError('Could not load players. Reopen the roster to retry.'); });
    return () => { active = false; };
  }, [url]);

  const parsedBulk = useMemo(() => parseSingleTeamPlayerList(bulkText), [bulkText]);

  const bulkDiff = useMemo(() => {
    const existingKeys = new Set((players ?? []).map((p) => normalize(p.name)));
    const incomingKeys = new Set(parsedBulk.players.map((p) => normalize(p)));
    const newCount = parsedBulk.players.filter((p) => !existingKeys.has(normalize(p))).length;
    const alreadyPresent = parsedBulk.players.length - newCount;
    const willRemove = replaceExisting
      ? (players ?? []).filter((p) => !incomingKeys.has(normalize(p.name))).length
      : 0;
    return { newCount, alreadyPresent, willRemove };
  }, [players, parsedBulk.players, replaceExisting]);

  const cancelEdit = () => {
    setEditing(null);
    setName('');
  };

  const handleSinglePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    if (editing) return;
    const pasted = event.clipboardData.getData('text');
    if (pasted.includes('\n') || pasted.includes('\t')) {
      event.preventDefault();
      setMode('bulk');
      setBulkText(pasted);
      setError('');
      setNotice('');
      requestAnimationFrame(() => bulkInput.current?.focus());
    }
  };

  const savePlayer = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await staffRequest(editing ? `${url}/${editing.id}` : url, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmedName }),
      });
      const saved: TeamPlayer = await response.json();
      setPlayers((current) => {
        if (!current) return current;
        const next = editing
          ? current.map((player) => (player.id === saved.id ? saved : player))
          : [...current, saved];
        const sorted = [...next].sort((a, b) => a.name.localeCompare(b.name));
        onRosterChange?.(sorted.length);
        return sorted;
      });
      cancelEdit();
    } catch {
      setError('Could not save the player. Check the connection and try again.');
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };

  const saveBulkPlayers = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || parsedBulk.players.length === 0 || parsedBulk.errors.length > 0) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await staffRequest(`${url}/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          names: parsedBulk.players,
          replaceExisting,
        }),
      });
      const saved: SingleTeamBulkResult = await response.json();
      setPlayers(saved.players);
      onRosterChange?.(saved.players.length);
      setBulkText('');
      setReplaceExisting(false);
      const parts: string[] = [];
      parts.push(`Added ${saved.addedCount} ${saved.addedCount === 1 ? 'player' : 'players'}`);
      if (saved.skippedCount > 0) {
        parts.push(`kept/skipped ${saved.skippedCount}`);
      }
      if (saved.removedCount > 0) {
        parts.push(`removed ${saved.removedCount}`);
      }
      setNotice(`${parts.join(', ')}.`);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Could not save the player list. Check the connection and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const removePlayer = async (player: TeamPlayer) => {
    if (!window.confirm(`Remove "${player.name}" from ${team.name}?`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await staffRequest(`${url}/${player.id}`, { method: 'DELETE' });
      setPlayers((current) => {
        const next = current?.filter(({ id }) => id !== player.id) ?? null;
        if (next) onRosterChange?.(next.length);
        return next;
      });
      if (editing?.id === player.id) cancelEdit();
    } catch {
      setError('Could not remove the player. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby={headingId}
      onCancel={onClose}
      className="w-[calc(100%-2rem)] max-w-xl max-h-[calc(100%-2rem)] rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)] p-5 text-[var(--court-ink)] shadow-2xl backdrop:bg-black/70 sm:p-6 overflow-y-auto"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id={headingId} className="text-xl font-bold break-words">{team.name} players</h2>
          {players && (
            <p className="mt-0.5 text-xs text-[var(--court-muted)]">
              {players.length} {players.length === 1 ? 'player' : 'players'} registered
            </p>
          )}
        </div>
        <button type="button" aria-label="Close roster" onClick={onClose} className="p-2 -m-2 rounded-lg hover:bg-[var(--court-control-bg)]">
          <X className="w-5 h-5" />
        </button>
      </div>

      {error && <p role="alert" className="mt-4 text-sm text-[var(--drone-red-text)]">{error}</p>}
      {notice && <p role="status" className="mt-4 text-sm text-[var(--signal-live-text)]">{notice}</p>}
      {!players && !error && <p role="status" className="mt-4 text-sm text-[var(--court-muted)]">Loading players…</p>}

      {players && (
        <>
          <div className="mt-4 inline-flex rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('single');
                setError('');
              }}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
              style={
                mode === 'single'
                  ? { backgroundColor: 'var(--court-active-pill-bg)', color: 'var(--court-active-pill-fg)' }
                  : { color: 'var(--court-muted)' }
              }
            >
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add one</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('bulk');
                cancelEdit();
                setError('');
                requestAnimationFrame(() => bulkInput.current?.focus());
              }}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors"
              style={
                mode === 'bulk'
                  ? { backgroundColor: 'var(--court-active-pill-bg)', color: 'var(--court-active-pill-fg)' }
                  : { color: 'var(--court-muted)' }
              }
            >
              <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Paste list</span>
            </button>
          </div>

          {mode === 'single' ? (
            <form onSubmit={savePlayer} className="mt-4">
              <label htmlFor={inputId} className="block mb-2 text-sm font-semibold">
                {editing ? `Edit ${editing.name}` : 'Player name'}
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={input}
                  id={inputId}
                  required
                  maxLength={120}
                  placeholder={editing ? undefined : 'Type a name or paste a multi-line list'}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  onPaste={handleSinglePaste}
                  className="min-w-36 flex-1 px-3 py-2 text-sm rounded-lg bg-[var(--court-subtle)] border border-[var(--court-line)]"
                />
                <button
                  disabled={busy || !name.trim()}
                  className="px-3 py-2 text-sm font-semibold rounded-lg bg-[var(--court-active-pill-bg)] text-[var(--court-active-pill-fg)] disabled:opacity-50"
                >
                  {editing ? 'Save name' : 'Add player'}
                </button>
                {editing && <button type="button" onClick={cancelEdit} disabled={busy} className="px-2 text-sm">Cancel</button>}
              </div>
            </form>
          ) : (
            <form onSubmit={saveBulkPlayers} className="mt-4 flex flex-col gap-3">
              <div>
                <label htmlFor={bulkInputId} className="block mb-1 text-sm font-semibold">
                  Paste player names
                </label>
                <p className="mb-2 text-xs text-[var(--court-muted)]">
                  One player per line (or paste directly from a spreadsheet column or row). Duplicates are skipped automatically.
                </p>
                <textarea
                  ref={bulkInput}
                  id={bulkInputId}
                  rows={5}
                  value={bulkText}
                  disabled={busy}
                  onChange={(event) => setBulkText(event.target.value)}
                  placeholder={`Alex Rivera\nMaya Lin\nJordan Cruz\nSamir Patel`}
                  className="w-full rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] px-3 py-2 text-sm leading-relaxed"
                />
              </div>

              {parsedBulk.errors.length > 0 && (
                <p role="alert" className="text-xs text-[var(--drone-red-text)]">
                  {parsedBulk.errors[0]}
                </p>
              )}

              {players.length > 0 && (
                <label className="flex items-center gap-2 text-xs text-[var(--court-ink-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceExisting}
                    disabled={busy}
                    onChange={(event) => setReplaceExisting(event.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <span>Replace existing roster ({players.length} current)</span>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[var(--court-muted)]">
                  {parsedBulk.players.length === 0
                    ? 'Enter at least one player name.'
                    : replaceExisting
                      ? `${bulkDiff.newCount} new, ${bulkDiff.alreadyPresent} kept, ${bulkDiff.willRemove} removed`
                      : `${bulkDiff.newCount} new${bulkDiff.alreadyPresent > 0 ? `, ${bulkDiff.alreadyPresent} already on roster` : ''}`}
                </span>
                <button
                  type="submit"
                  disabled={busy || parsedBulk.players.length === 0 || parsedBulk.errors.length > 0}
                  className="px-3.5 py-2 text-sm font-semibold rounded-lg bg-[var(--court-active-pill-bg)] text-[var(--court-active-pill-fg)] disabled:opacity-50"
                >
                  {busy
                    ? 'Saving…'
                    : replaceExisting
                      ? `Replace with ${parsedBulk.players.length} ${parsedBulk.players.length === 1 ? 'player' : 'players'}`
                      : `Add ${parsedBulk.players.length || ''} ${parsedBulk.players.length === 1 ? 'player' : 'players'}`}
                </button>
              </div>
            </form>
          )}

          {players.length === 0 ? (
            <p className="mt-5 text-sm text-[var(--court-muted)]">No players registered.</p>
          ) : (
            <ul className="mt-5 divide-y divide-[var(--court-line)] border-y border-[var(--court-line)]">
              {players.map((player) => (
                <li key={player.id} className="flex flex-wrap items-center justify-between gap-1 py-2 text-sm">
                  <span className="min-w-0 break-words">{player.name}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Edit ${player.name}`}
                      disabled={busy}
                      onClick={() => {
                        setMode('single');
                        setEditing(player);
                        setName(player.name);
                        setError('');
                        setNotice('');
                        requestAnimationFrame(() => input.current?.focus());
                      }}
                      className="px-2 py-1 text-[var(--court-accent-link)] hover:underline disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${player.name}`}
                      disabled={busy}
                      onClick={() => void removePlayer(player)}
                      className="px-2 py-1 text-[var(--drone-red-text)] hover:underline disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </dialog>
  );
}
