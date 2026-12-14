import { useEffect, useState } from 'react';
import { ChevronDown, RefreshCw, Search } from 'lucide-react';
import { staffRequest } from '../../api/staffRequest';
import { TopScorer, TopScorersReport } from '../../types/scoreboard';
import { TeamBadge } from '../common/TeamBadge';

const teamColumns = 'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]';
const playerColumns = 'grid grid-cols-[minmax(0,1fr)_auto_auto] md:grid-cols-[minmax(0,1fr)_5rem_8rem] items-center gap-3';
const matchCount = (count: number) => `${count} ${count === 1 ? 'match' : 'matches'}`;
const goalCount = (count: number) => `${count} ${count === 1 ? 'goal' : 'goals'}`;
const matchDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function PlayerMatches({ player, tied }: { player: TopScorer; tied: boolean }) {
  return (
    <details className="group">
      <summary
        className={`${playerColumns} cursor-pointer list-none px-4 py-3 hover:bg-[var(--court-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--drone-blue)] [&::-webkit-details-marker]:hidden`}
      >
        <span className="text-sm font-semibold [overflow-wrap:anywhere]">
          <span>{player.playerName}</span>
          {tied && <span className="text-xs font-medium text-[var(--signal-amber-text)]"> (tied)</span>}
        </span>
        <span className="text-right">
          <span className="spectator-numeral text-2xl font-extrabold">{player.goals}</span>
          <span className="text-xs md:sr-only"> {player.goals === 1 ? 'goal' : 'goals'}</span>
        </span>
        <span className="flex items-center justify-end gap-1.5 text-xs font-semibold text-[var(--court-accent-link)]">
          <span className="sr-only">Scored in </span>
          {matchCount(player.matches.length)}
          <ChevronDown aria-hidden="true" className="h-4 w-4 group-open:rotate-180" />
        </span>
      </summary>
      <ul aria-label={`Scoring matches for ${player.playerName}`}
        className="divide-y divide-[var(--court-line)] bg-[var(--court-subtle)] px-4 text-xs">
        {player.matches.map((match) => (
          <li key={match.matchId} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="font-semibold">
                {match.matchNumber && match.matchNumber !== 'TBD' ? match.matchNumber : `Match #${match.matchId}`}
                <span className="font-normal text-[var(--court-muted)]"> vs </span>
                {match.opponent}
              </p>
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[var(--court-muted)]">
                <span>{match.tournamentName || 'No tournament'}</span>
                {match.arenaId != null && <span>Cage {match.arenaId}</span>}
                {match.playedAt && <time dateTime={match.playedAt}>{matchDate.format(new Date(match.playedAt))}</time>}
              </div>
            </div>
            <span className="shrink-0 font-bold tabular-nums">{goalCount(match.goals)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function TopScorersPanel({ latestMatchId }: { latestMatchId?: number }) {
  const [tournaments, setTournaments] = useState<string[]>([]);
  const [teams, setTeams] = useState<TopScorersReport['teams'] | null>(null);
  const [tournamentQuery, setTournamentQuery] = useState('');
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    staffRequest(`/api/matches/top-scorers${tournamentQuery}`)
      .then((response) => response.json())
      .then((report: TopScorersReport) => {
        if (!active) return;
        setTournaments(report.tournaments);
        setTeams(report.teams);
      })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tournamentQuery, latestMatchId, reload]);

  const query = search.trim().toLowerCase();
  const visibleTeams = teams?.filter((team) =>
    team.name.toLowerCase().includes(query) ||
    team.leaders.some((leader) => leader.playerName.toLowerCase().includes(query))
  );

  return (
    <section aria-label="Top scorers" className="overflow-hidden rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--court-line-soft)] px-4 py-4">
        <div>
          <h2 className="text-base font-bold">Top scorers by team</h2>
          <p className="mt-1 text-xs text-[var(--court-muted)]">Only goals credited to players in completed matches count.</p>
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 text-xs sm:w-auto">
          <div className="relative w-full sm:w-52">
            <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--court-muted)]" />
            <input type="search" aria-label="Search teams or top scorers" placeholder="Search team or scorer"
              value={search} onChange={(event) => setSearch(event.target.value)}
              className="w-full rounded-lg border border-[var(--court-line)] bg-[var(--court-surface)] py-2 pl-9 pr-3 placeholder:text-[var(--court-muted)]" />
          </div>
          <select aria-label="Tournament" value={tournamentQuery}
            onChange={(event) => {
              setTournamentQuery(event.target.value);
              setTeams(null);
            }}
            className="min-w-0 flex-1 rounded-lg border border-[var(--court-line)] bg-[var(--court-surface)] px-3 py-2 sm:max-w-60">
            <option value="">All tournaments</option>
            {tournaments.map((name) => (
              <option key={name} value={`?tournament=${encodeURIComponent(name)}`}>{name || 'No tournament'}</option>
            ))}
          </select>
          <button type="button" disabled={loading} onClick={() => setReload((value) => value + 1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-3 py-2 font-semibold hover:bg-[var(--court-control-hover)] disabled:opacity-50">
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="p-8 text-center text-sm text-[var(--drone-red-text)]">
          Could not load top scorers. Check the connection and select Refresh.
        </p>
      ) : !visibleTeams ? (
        <p role="status" className="p-8 text-center text-sm text-[var(--court-muted)]">Loading top scorers…</p>
      ) : visibleTeams.length === 0 ? (
        <p role="status" className="p-8 text-center text-sm text-[var(--court-muted)]">
          {query ? 'No teams or top scorers match your search.'
            : tournamentQuery ? 'No completed matches in this tournament.'
            : 'Register a team or complete a match to see teams here.'}
        </p>
      ) : (
        <>
          <div aria-hidden="true" className={`${teamColumns} hidden bg-[var(--court-subtle)] py-2.5 text-xs font-semibold text-[var(--court-muted)]`}>
            <span className="px-4">Team</span>
            <div className={`${playerColumns} px-4`}>
              <span>Top scorer</span>
              <span className="text-right">Goals</span>
              <span className="text-right">Scored in</span>
            </div>
          </div>
          {visibleTeams.map((team) => (
            <article key={team.name} className={`${teamColumns} border-t border-[var(--court-line-soft)]`}>
              <div className="flex items-center gap-3 self-start bg-[var(--court-subtle)] px-4 py-3 md:bg-transparent">
                <TeamBadge teamName={team.name} logoUrl={team.logoUrl} />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold [overflow-wrap:anywhere]">{team.name}</h3>
                  {team.matchesPlayed > 0 && (
                    <p className="mt-0.5 text-xs tabular-nums text-[var(--court-muted)]">
                      {matchCount(team.matchesPlayed)} played
                      {team.creditedGoals > 0 && `, ${goalCount(team.creditedGoals)} credited`}
                    </p>
                  )}
                </div>
              </div>
              <div className="divide-y divide-[var(--court-line-soft)] self-center">
                {team.leaders.length ? team.leaders.map((player) => (
                  <PlayerMatches key={player.playerId} player={player} tied={team.leaders.length > 1} />
                )) : (
                  <p className="px-4 py-3 text-xs text-[var(--court-muted)]">
                    {team.matchesPlayed === 0 ? 'No completed matches' : 'No goals credited to players'}
                  </p>
                )}
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
