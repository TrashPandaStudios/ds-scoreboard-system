import { useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Pencil, Trophy } from 'lucide-react';
import { Bracket, BracketMatch, MatchSide, Standing, field, formats } from './bracket';
import './bracket.css';

type Edit = (match: BracketMatch) => void;

function TeamLine({ teams, side, score, winner, red }: {
  teams: string[]; side: MatchSide; score: number | null; winner: number | null; red: boolean;
}) {
  const won = side.seed !== null && side.seed === winner;
  const label = side.seed ? teams[side.seed - 1] : side.source;
  return (
    <span className={`draw-side ${red ? 'draw-red' : 'draw-blue'} ${won ? 'draw-winner' : ''}`}>
      <span className="sr-only">{red ? 'Red' : 'Blue'}</span>
      <span className="w-5 shrink-0 text-center text-xs font-medium text-[var(--court-muted)]">{side.seed}</span>
      <span className={`flex-1 truncate ${side.seed ? '' : 'font-normal text-[var(--court-muted)]'}`} title={label ?? undefined}>{label}</span>
      {won && <><Check className="h-4 w-4 shrink-0 text-[var(--signal-live-text)]" /><span className="sr-only">Winner</span></>}
      <span className="spectator-numeral w-6 text-right text-lg font-bold">{score ?? ''}</span>
    </span>
  );
}

function MatchCard({ teams, match: m, edit }: { teams: string[]; match: BracketMatch; edit?: Edit }) {
  const enabled = edit && m.status !== 'WAITING' && m.status !== 'BYE';
  const time = m.scheduledTime && new Date(m.scheduledTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const status = {
    BYE: 'Bye', READY: 'Ready', WAITING: 'Pending', TIED: 'Decision needed',
    COMPLETE: m.winner ? 'Final' : 'Draw', QUEUED: `Arena ${m.arenaId}${time ? ' · ' + time : ''}`,
  }[m.status];
  const content = (
    <>
      <span className="flex h-7 items-center gap-2 px-3 text-xs font-medium text-[var(--court-muted)]">
        <span className="mr-auto font-semibold">{m.key}</span>
        <span className={m.status === 'TIED' ? 'text-[var(--signal-amber-text)]' : m.status === 'QUEUED' || (enabled && m.status === 'READY') ? 'text-[var(--court-accent-link)]' : ''}>{status}</span>
        {enabled && <Pencil className="h-3 w-3" />}
      </span>
      <TeamLine teams={teams} side={m.red} score={m.redSets} winner={m.winner} red />
      <TeamLine teams={teams} side={m.blue} score={m.blueSets} winner={m.winner} red={false} />
    </>
  );
  return enabled ? <button className="draw-match" type="button" onClick={() => edit(m)}>{content}</button>
    : <div className="draw-match">{content}</div>;
}

function Standings({ teams, rows, poolCut, draws }: {
  teams: string[]; rows: Standing[]; poolCut?: number; draws: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--court-line)] bg-[var(--court-surface)]">
      <table className="draw-standings w-full text-right text-sm tabular-nums">
        <thead>
          <tr>
            <th scope="col">{poolCut ? 'Rank' : 'Place'}</th>
            <th className="w-full text-left" scope="col">Team</th>
            {!poolCut && <th className="hidden text-left sm:table-cell" scope="col">Stage</th>}
            <th scope="col" title="Matches won">W</th>
            <th scope="col" title="Matches lost">L</th>
            {draws && <th scope="col" title="Matches drawn">D</th>}
            <th scope="col" title="Sets won and lost">Sets W–L</th>
            {poolCut && <th scope="col" title="Set differential">Diff</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((team, i) => (
            <tr key={team.seed} className={(poolCut && i < poolCut) || team.place === 1 ? 'draw-top' : ''}>
              <td>{poolCut ? i + 1 : team.place ?? '–'}</td>
              <th className="text-left" scope="row">
                {teams[team.seed - 1]}
                {!poolCut && <span className="mt-0.5 block text-xs font-normal text-[var(--court-ink-secondary)] sm:hidden">{team.stage}</span>}
              </th>
              {!poolCut && <td className="hidden text-left text-[var(--court-ink-secondary)] sm:table-cell">{team.stage}</td>}
              <td>{team.wins}</td>
              <td>{team.losses}</td>
              {draws && <td>{team.draws}</td>}
              <td>{team.setsWon}–{team.setsLost}</td>
              {poolCut && <td>{team.setsWon > team.setsLost ? '+' : ''}{team.setsWon - team.setsLost}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RoundGrid({ rounds, teams, edit, pool }: {
  rounds: Bracket['rounds']; teams: string[]; edit?: Edit; pool: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const step = (dir: number) => {
    const grid = viewport.current;
    if (grid) grid.scrollBy({ left: dir * (grid.firstElementChild?.clientWidth ?? 300) });
  };
  const [focus, setFocus] = useState('');
  const focused = rounds.find(round => round.label === focus);
  const visible = focused ? [focused] : rounds;
  const wide = rounds.length > 3;
  return (
    <div>
      {rounds.length > 1 && (
        <div className={`mb-2 flex flex-wrap items-center justify-end gap-1 text-xs text-[var(--court-muted)] ${wide ? '' : 'lg:hidden'}`}>
          {wide && <select className={`${field} mr-auto`} aria-label="Focus on a round" value={focus}
            onChange={e => setFocus(e.target.value)}>
            <option value="">All rounds</option>
            {rounds.map(r => <option key={r.label} value={r.label}>{r.label}</option>)}
          </select>}
          {!focused && <>
            {!wide && <span className="mr-1">Browse rounds</span>}
            <button type="button" aria-label="Previous round" className="draw-step" onClick={() => step(-1)}><ChevronLeft size={17} /></button>
            <button type="button" aria-label="Next round" className="draw-step" onClick={() => step(1)}><ChevronRight size={17} /></button>
          </>}
        </div>
      )}
      <div className="draw-grid" tabIndex={0} role="region" aria-label="Match rounds" ref={viewport}>
        {visible.map((round, index) => {
          const prev = visible[index - 1], next = visible[index + 1];
          const fork = next && next.matches.length * 2 === round.matches.length;
          const straight = !pool && next && next.matches.length === round.matches.length;
          return (
            <section key={round.label} className="draw-round">
              <h3 className="draw-round-heading">{round.label}</h3>
              {round.matches.map(m => (
                <div key={m.key} className={`draw-slot ${fork ? 'draw-fork' : straight ? 'draw-straight' : ''} ${prev && !pool ? 'draw-in' : ''}`}>
                  <MatchCard match={m} teams={teams} edit={edit} />
                </div>
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function BracketView({ bracket: b, edit }: { bracket: Bracket; edit?: Edit }) {
  const sections = [...new Set(b.rounds.map(r => r.section))];
  const [selection, setSelection] = useState('');
  const section = sections.includes(selection) ? selection : sections[0];
  const rounds = b.rounds.filter(r => r.section === section);
  const pool = b.pools.find(p => p.name === section);
  const isRobin = b.format === 'ROUND_ROBIN';
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="spectator-numeral break-words text-3xl font-bold">{b.name}</h2>
          <p className="mt-1 text-sm text-[var(--court-muted)]">{formats[b.format]} · {b.teams.length} teams</p>
        </div>
        {b.champion && (
          <div className="flex min-w-0 items-center gap-3 text-[var(--signal-amber-text)]">
            <Trophy className="h-7 w-7 shrink-0" />
            <div className="min-w-0"><div className="text-xs font-medium">Champion</div>
              <strong className="break-words text-xl">{b.teams[b.champion - 1]}</strong></div>
          </div>
        )}
        <a className="text-sm font-semibold text-[var(--court-accent-link)] hover:underline" href="#standings">Team standings ↓</a>
      </div>
      {sections.length > 1 && (
        <nav className="flex flex-wrap gap-2" aria-label="Bracket stages">
          {sections.map(s => (
            <button key={s} type="button" aria-pressed={section === s}
              className="rounded-lg bg-[var(--court-control-bg)] px-4 py-2 text-sm font-semibold hover:bg-[var(--court-control-hover)] aria-pressed:bg-[var(--court-active-pill-bg)] aria-pressed:text-[var(--court-active-pill-fg)]"
              onClick={() => setSelection(s)}>{s}</button>
          ))}
        </nav>
      )}
      {pool && (
        <div className="space-y-2">
          <Standings teams={b.teams} rows={pool.standings} poolCut={b.advancePerPool} draws />
          <p className="text-xs leading-5 text-[var(--court-muted)]">Top {b.advancePerPool} from each pool advance after all pools finish. Ranked by wins, set differential, sets won, then seed.</p>
        </div>
      )}
      {b.format === 'DOUBLE' && section === 'Finals' && (
        <p className="text-sm text-[var(--court-muted)]">If the team from the losers bracket wins the grand final, a reset final decides the title.</p>
      )}
      <RoundGrid key={section} rounds={rounds} teams={b.teams} edit={edit} pool={!!pool} />
      <section id="standings" className="scroll-mt-40 space-y-3 pt-2">
        <h3 className="spectator-numeral text-2xl font-bold">Team standings</h3>
        <Standings teams={b.teams} rows={b.standings} draws={isRobin} />
        <p className="text-xs text-[var(--court-muted)]">W and L count match wins and losses.{isRobin && ' D counts draws. Totals include pool and playoff matches.'} Byes don’t count as wins.</p>
      </section>
    </div>
  );
}
