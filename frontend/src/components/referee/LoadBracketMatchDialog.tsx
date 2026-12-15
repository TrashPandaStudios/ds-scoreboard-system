import { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { staffRequest } from '../../api/staffRequest';
import { ArenaState } from '../../types/scoreboard';
import { Bracket, BracketSummary, field, primary, useBracketResource } from '../brackets/bracket';

export function LoadBracketMatchDialog({ arena, onLoad, onClose }: {
  arena: ArenaState;
  onLoad: (state: ArenaState) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [session] = useState(arena.matchSessionId);
  const [id, setId] = useState<number>();
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<{ key: string; version: number }>();
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const index = useBracketResource<BracketSummary[]>('/api/brackets', refresh);
  const draw = useBracketResource<Bracket>(id ? `/api/brackets/${id}` : null, refresh);
  const bracket = draw.data;

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (!id && index.data?.length) {
      setId((index.data.find(b => b.published) ?? index.data[0]).id);
    }
  }, [index.data, id]);

  const matches = bracket?.rounds.flatMap(round => round.matches
    .filter(m => m.status === 'READY' || (m.status === 'QUEUED' && m.arenaId === arena.arenaId))
    .map(m => ({
      key: m.key,
      stage: `${round.section} · ${round.label}`,
      red: bracket.teams[m.red.seed! - 1],
      blue: bracket.teams[m.blue.seed! - 1],
      queued: m.status === 'QUEUED',
    }))).sort((a, b) => Number(b.queued) - Number(a.queued)) ?? [];
  const search = query.trim().toLowerCase();
  const visible = matches.filter(m => [m.key, m.stage, m.red, m.blue].some(s => s.toLowerCase().includes(search)));
  const selected = selection && selection.version === bracket?.version && visible.find(m => m.key === selection.key);
  const changed = session !== arena.matchSessionId;
  const playing = arena.timerRunning || (arena.phase !== 'MATCH_ENDED' && (arena.phase !== 'IDLE' ||
    arena.completedSets.length > 0 || arena.redScore || arena.blueScore || arena.redPenalties || arena.bluePenalties));
  const loadError = index.error || draw.error;

  async function load() {
    if (!bracket || !selected || saving || changed || playing) return;
    setSaving(true);
    setError('');
    try {
      const response = await staffRequest(`/api/brackets/${bracket.id}/matches/${selected.key}/load`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: bracket.version, arenaId: arena.arenaId, matchSessionId: session }),
      });
      onLoad(await response.json());
    } catch (failure) {
      setError((failure as Error).message);
      setSelection(undefined);
      setRefresh(n => n + 1);
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="load-bracket-title" data-referee-hotkeys="off"
      onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
      className="m-auto w-[min(34rem,94vw)] rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)] text-sm text-[var(--court-ink)] backdrop:bg-black/70">
      <div className="flex max-h-[88dvh] flex-col">
        <header className="space-y-3 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 id="load-bracket-title" className="spectator-numeral text-2xl font-bold">Load from bracket</h2>
              <p className="text-[var(--court-muted)]">{arena.arenaName}</p>
            </div>
            <button type="button" className="rounded-lg p-2 hover:bg-[var(--court-control-hover)]" aria-label="Close" disabled={saving} onClick={onClose}><X size={20} /></button>
          </div>
          {index.data?.length ? (
            <select className={`${field} w-full`} aria-label="Choose a bracket" value={id ?? ''} disabled={saving}
              onChange={e => { setId(Number(e.target.value)); setQuery(''); setSelection(undefined); setError(''); }}>
              {index.data.map(b => <option key={b.id} value={b.id}>{b.name}{b.published ? '' : ' (draft)'}</option>)}
            </select>
          ) : null}
          {(matches.length > 5 || query) && <input type="search" aria-label="Search matches" placeholder="Find a team, round or match"
            className={`${field} w-full`} value={query} onChange={e => { setQuery(e.target.value); setSelection(undefined); }} />}
        </header>
        <div className="min-h-0 space-y-2 overflow-y-auto px-4 pb-4 sm:px-5">
          {loadError ? <p role="alert">{loadError} <button type="button" className="underline" onClick={() => setRefresh(n => n + 1)}>Retry</button></p>
            : index.data?.length === 0 ? <p>No brackets yet. You can still run a regular match.</p>
            : !bracket ? <p role="status">Loading matches…</p>
            : !matches.length ? <p>No ready matches or matches queued for this arena in this bracket.</p>
            : !visible.length ? <p>No matches found. Try another team or round.</p> : null}
          {visible.map(m => (
            <button key={m.key} type="button" disabled={saving} aria-pressed={!!selected && selected.key === m.key}
              onClick={() => { setSelection({ key: m.key, version: bracket!.version }); setError(''); }}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--court-line)] bg-[var(--court-subtle)] p-3 text-left hover:bg-[var(--court-hover)] aria-pressed:border-[var(--court-accent-link)] aria-pressed:bg-[var(--drone-blue-tint)]">
              <span className="min-w-0 break-words">
                <span className="mb-1 block text-xs text-[var(--court-ink-secondary)]">{m.key} · {m.stage}{m.queued && ' · Queued here'}</span>
                <strong className="text-[var(--drone-red-text)]">{m.red}</strong>
                <span className="mx-2 text-xs text-[var(--court-muted)]">vs</span>
                <strong className="text-[var(--drone-blue-text)]">{m.blue}</strong>
              </span>
              {selected && selected.key === m.key && <Check className="shrink-0 text-[var(--court-accent-link)]" size={20} />}
            </button>
          ))}
        </div>
        <footer className="space-y-3 border-t border-[var(--court-line)] p-4">
          {error && <p role="alert" className="text-[var(--drone-red-text)]">{error}</p>}
          {changed ? <p role="alert">The arena match changed. Close this window and review the console.</p>
            : playing ? <p role="status">Finish or reset the current match before loading another.</p>
            : selection && !selected ? <p role="status">The bracket changed. Select the match again.</p>
            : selected && <p className="text-[var(--court-ink-secondary)]">
              {arena.phase === 'IDLE' && arena.teamRed !== 'TBD' && 'Loading a different match replaces the current lineup. '}
              The clock stays stopped. Saved results update this bracket.
            </p>}
          <button type="button" onClick={load} disabled={!selected || !!playing || changed || saving || !!loadError} className={`${primary} w-full`}>
            {saving ? 'Loading…' : selected ? `Load ${selected.key} on Arena ${arena.arenaId}` : 'Load match'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
