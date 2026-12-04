import { FormEvent, useEffect, useId, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { staffRequest } from '../../api/staffRequest';
import { Team, TeamPlayer } from '../../types/scoreboard';
import { PlayerCheckList } from './PlayerCheckList';

export interface TeamAttendance {
  teamId: number;
  revision: string;
  playerIds: string[];
}

interface Props {
  team: Team;
  attendance: TeamAttendance | undefined;
  attendanceUrl: string;
  onChange: (attendance: TeamAttendance | null) => void;
  reload: () => void;
}

const json = { 'Content-Type': 'application/json' };

export function TeamAttendancePanel({ team, attendance, attendanceUrl, onChange, reload }: Props) {
  const playerInputId = useId();
  const [players, setPlayers] = useState<TeamPlayer[] | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'add' | 'save' | 'undo' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const rosterUrl = `/api/teams/${team.id}/players`;

  useEffect(() => {
    let active = true;
    staffRequest(rosterUrl)
      .then((response) => response.json())
      .then((roster: TeamPlayer[]) => { if (active) setPlayers(roster); })
      .catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [rosterUrl]);

  const savedIds = attendance?.playerIds ?? [];
  const checkedIds = new Set(draft ?? savedIds);
  const selectedIds = (players ?? []).filter(({ id }) => checkedIds.has(id)).map(({ id }) => id);

  const run = async (action: NonNullable<typeof busy>, operation: () => Promise<void>) => {
    if (busy) return;
    setBusy(action);
    setError('');
    setNotice('');
    try {
      await operation();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update check-in.');
    } finally {
      setBusy(null);
    }
  };

  const addPlayer = (event: FormEvent) => {
    event.preventDefault();
    if (!players || !name.trim()) return;
    void run('add', async () => {
      const response = await staffRequest(rosterUrl, {
        method: 'POST', headers: json, body: JSON.stringify({ name: name.trim() }),
      });
      const player: TeamPlayer = await response.json();
      setPlayers([...players, player].sort((a, b) => a.name.localeCompare(b.name)));
      setDraft([...selectedIds, player.id]);
      setName('');
      setNotice(`${player.name} was added and marked present. Save check-in to confirm.`);
    });
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run('save', async () => {
      const response = await staffRequest(attendanceUrl, {
        method: 'PUT', headers: json,
        body: JSON.stringify({ revision: attendance?.revision ?? null, playerIds: selectedIds }),
      });
      onChange(await response.json());
      setDraft(null);
      setNotice(attendance ? 'Attendance saved.' : `${team.name} is checked in.`);
    });
  };

  const undo = () => {
    if (!attendance || !window.confirm(`Undo tournament check-in for ${team.name}?`)) return;
    void run('undo', async () => {
      await staffRequest(`${attendanceUrl}?revision=${attendance.revision}`, { method: 'DELETE' });
      onChange(null);
      setDraft(null);
      setNotice(`Check-in undone for ${team.name}.`);
    });
  };

  const changed = draft !== null && (selectedIds.length !== savedIds.length
    || selectedIds.some((id) => !savedIds.includes(id)));

  return (
    <>
      {!players && !error && <p role="status" className="text-sm text-[var(--court-muted)]">Loading players…</p>}
      {players && (
        <>
          <form onSubmit={save}>
            <fieldset disabled={busy !== null}>
              <legend className="font-bold">Players present</legend>
              <PlayerCheckList players={players} selectedIds={selectedIds} emptyMessage="No players registered." onChange={setDraft} />
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm font-semibold text-[var(--court-ink-secondary)]">{selectedIds.length} present</span>
                <div className="flex flex-wrap items-center gap-3">
                  {selectedIds.length < players.length && (
                    <button type="button" className="min-h-11 text-sm font-semibold text-[var(--court-accent-link)] hover:underline"
                      onClick={() => setDraft(players.map(({ id }) => id))}>Mark all present</button>
                  )}
                  <button disabled={Boolean(attendance) && !changed}
                    className="min-h-11 rounded-lg bg-[var(--court-active-pill-bg)] px-4 py-2 text-sm font-semibold text-[var(--court-active-pill-fg)] hover:opacity-90 disabled:opacity-50">
                    {busy === 'save' ? 'Saving…' : attendance ? 'Save attendance' : 'Check in team'}
                  </button>
                </div>
              </div>
            </fieldset>
          </form>

          <form onSubmit={addPlayer} className="mt-4 border-t border-[var(--court-line-soft)] pt-4">
            <label htmlFor={playerInputId} className="mb-2 block text-sm font-semibold">New player name</label>
            <div className="flex flex-wrap gap-2">
              <input id={playerInputId} value={name} onChange={(event) => setName(event.target.value)} disabled={busy !== null}
                required maxLength={120} className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] px-3 py-2 text-sm" />
              <button type="submit" disabled={busy !== null || !name.trim()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-3 text-sm font-semibold hover:bg-[var(--court-control-hover)] disabled:opacity-50">
                <UserPlus className="h-4 w-4" aria-hidden="true" /> {busy === 'add' ? 'Adding…' : 'Add player'}
              </button>
            </div>
          </form>
          {attendance && (
            <button type="button" onClick={undo} disabled={busy !== null}
              className="mt-3 min-h-11 text-sm font-semibold text-[var(--court-muted)] hover:text-[var(--court-ink)] hover:underline">
              {busy === 'undo' ? 'Undoing…' : 'Undo check-in'}
            </button>
          )}
        </>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-[var(--signal-live-text)]">{notice}</p>}
      {error && (
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          <p role="alert" className="text-[var(--drone-red-text)]">{error}</p>
          <button type="button" onClick={reload} className="font-semibold underline underline-offset-2">Reload check-in</button>
        </div>
      )}
    </>
  );
}
