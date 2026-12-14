import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { ArenaSummary } from '../../types/scoreboard';
import { Bracket, BracketMatch, action, field, primary, useBracketResource } from './bracket';

export function BracketMatchDialog({ bracket: b, match: m, save, close, error, busy }: {
  bracket: Bracket; match: BracketMatch; save: (url: string, method: string, body?: object) => void;
  close: () => void; error: string; busy: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [arena, setArena] = useState('');
  const [time, setTime] = useState('');
  const [red, setRed] = useState(m.redSets?.toString() ?? '');
  const [blue, setBlue] = useState(m.blueSets?.toString() ?? '');
  const [confirmClear, setConfirmClear] = useState(false);
  const [manual, setManual] = useState(m.redSets !== null);
  const arenas = useBracketResource<ArenaSummary[]>(m.status === 'READY' ? '/api/arenas' : null);
  const arenaId = arena || arenas.data?.[0]?.arenaId;
  const url = `/api/brackets/${b.id}/matches/${m.key}`;
  const version = b.version;
  const queued = m.status === 'QUEUED';
  const tied = !m.key.startsWith('P') && red !== '' && blue !== '' && Number(red) === Number(blue);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} onCancel={e => { e.preventDefault(); if (!busy) close(); }}
      className="m-auto w-[min(28rem,94vw)] rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)] p-5 text-[var(--court-ink)] backdrop:bg-black/70"
      aria-labelledby="bracket-match-title">
      <div className="mb-5 flex items-center justify-between">
        <h2 id="bracket-match-title" className="spectator-numeral text-2xl font-bold">Match {m.key}</h2>
        <button aria-label="Close" className="draw-step" disabled={busy} onClick={close}><X size={18} /></button>
      </div>
      <form className="space-y-4 text-sm" onSubmit={e => {
        e.preventDefault();
        if (manual) save(url, 'PUT', { version, redSets: Number(red), blueSets: Number(blue) });
        else if (!queued && arenaId) save(url + '/queue', 'POST', { version, arenaId: Number(arenaId), scheduledTime: time || null });
      }}>
        <div className="space-y-2">
          {(['red', 'blue'] as const).map(side => (
            <label key={side} className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-[var(--court-subtle)] px-3 py-2 font-bold">
              <span className="min-w-0 break-words">
                <span className={`block text-xs font-medium ${side === 'red' ? 'text-[var(--drone-red-text)]' : 'text-[var(--drone-blue-text)]'}`}>
                  {side === 'red' ? 'Red' : 'Blue'}{manual ? ' sets won' : ''}
                </span>
                {b.teams[m[side].seed! - 1]}
              </span>
              {manual && <input type="number" min="0" max="99" required className={`${field} w-20 text-center`}
                value={side === 'red' ? red : blue} onChange={e => (side === 'red' ? setRed : setBlue)(e.target.value)} />}
            </label>
          ))}
        </div>
        {manual ? <>
          <p className="leading-5 text-[var(--court-muted)]">
            {m.manual ? 'Manual result. ' : m.redSets !== null ? `Saved by Arena ${m.arenaId}. ` : ''}
            This updates the bracket and standings only. Match history stays unchanged.
          </p>
          {tied && <p role="alert" className="text-[var(--signal-amber-text)]">An elimination match needs a winner.</p>}
          <button type="submit" disabled={busy || tied || red === '' || blue === ''} className={`${primary} w-full`}>Save result</button>
          {m.redSets === null && <button type="button" className={`${action} w-full`} onClick={() => setManual(false)}>Cancel manual entry</button>}
        </> : <>
          {queued ? <p className="text-[var(--court-ink-secondary)]">Queued for Arena {m.arenaId}. Load it from the <Link to="/master?tab=queue" className="underline">match queue</Link> or referee console. The saved result will update this bracket.</p> : <>
            {arenas.data?.length ? <>
              <label className="block font-semibold">Arena
                <select className={`${field} mt-1 w-full`} value={arenaId} onChange={e => setArena(e.target.value)}>
                  {arenas.data.map(a => <option key={a.arenaId} value={a.arenaId}>{a.arenaName}</option>)}
                </select>
              </label>
              <label className="block font-semibold">Scheduled time (optional)
                <input type="datetime-local" className={`${field} mt-1 w-full`} value={time} onChange={e => setTime(e.target.value)} />
              </label>
              <p className="text-xs leading-5 text-[var(--court-muted)]">Leave blank for 15 minutes from now. Queued matches appear on the public schedule, even for a draft.</p>
              <button type="submit" className={`${primary} w-full`} disabled={busy}>Add to match queue</button>
            </> : <p>{arenas.error || (arenas.data ? <Link className="underline" to="/master">Add an arena to queue matches</Link> : 'Loading arenas…')}</p>}
          </>}
          <button type="button" className={`${action} w-full`} onClick={() => setManual(true)}>Enter result manually</button>
        </>}
      </form>
      {m.status !== 'READY' && (
        <div className="mt-4 border-t border-[var(--court-line)] pt-4 text-center text-sm">
          {confirmClear ? <>
            <p className="mb-3">{queued ? 'Remove from the queue? A loaded arena will keep running without updating this bracket.' : 'Clear this result and reopen the match?'}</p>
            <button className={action} disabled={busy} onClick={() => setConfirmClear(false)}>Cancel</button>
            <button className={`${action} ml-2 text-[var(--drone-red-text)]`} disabled={busy} onClick={() => save(url + '?version=' + version, 'DELETE')}>Confirm</button>
          </> : <button className="font-semibold text-[var(--drone-red-text)]" disabled={busy} onClick={() => setConfirmClear(true)}>
            {queued ? 'Remove from queue' : 'Clear result'}
          </button>}
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-[var(--drone-red-text)]">{error}</p>}
    </dialog>
  );
}
