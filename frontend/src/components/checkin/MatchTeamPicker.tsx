import { FormEvent, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeftRight, Search, Users } from 'lucide-react';
import { TeamBadge } from '../common/TeamBadge';
import { RosterTeamOption } from '../../types/scoreboard';

const secondaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-4 py-2 text-sm font-semibold text-[var(--court-ink)] hover:bg-[var(--court-control-hover)] disabled:opacity-45';
const primaryButton =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--court-active-pill-bg)] px-4 py-2 text-sm font-bold text-[var(--court-active-pill-fg)] hover:opacity-90 disabled:opacity-45';
const fieldClass =
  'min-h-11 w-full max-w-full rounded-lg border border-[var(--court-line)] bg-[var(--court-surface)] px-3 py-2 text-sm text-[var(--court-ink)]';

interface MatchTeamPickerProps {
  arenaName: string;
  currentRedName: string;
  currentBlueName: string;
  currentMatchNumber: string;
  teams: RosterTeamOption[];
  busy: boolean;
  onLoadMatch: (redTeamId: number, blueTeamId: number, matchNumber: string) => Promise<void>;
}

function findMatchingTeamId(teams: RosterTeamOption[], name: string): number | null {
  const normalized = name.trim().toLowerCase();
  if (!normalized || normalized === 'tbd') return null;
  return teams.find((team) => team.name.trim().toLowerCase() === normalized)?.id ?? null;
}

function formatPlayerCount(count: number): string {
  return count === 1 ? '1 player' : `${count} players`;
}

export function MatchTeamPicker({
  arenaName,
  currentRedName,
  currentBlueName,
  currentMatchNumber,
  teams,
  busy,
  onLoadMatch,
}: MatchTeamPickerProps) {
  const redId = useId();
  const blueId = useId();
  const matchNumberId = useId();
  const searchId = useId();

  const [redTeamId, setRedTeamId] = useState<number | null>(() => findMatchingTeamId(teams, currentRedName));
  const [blueTeamId, setBlueTeamId] = useState<number | null>(() => findMatchingTeamId(teams, currentBlueName));
  const [matchNumber, setMatchNumber] = useState(() =>
    currentMatchNumber && currentMatchNumber.trim().toUpperCase() !== 'TBD' ? currentMatchNumber.trim() : ''
  );
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  const effectiveRedId = teams.some((team) => team.id === redTeamId) ? redTeamId : null;
  const effectiveBlueId = teams.some((team) => team.id === blueTeamId) ? blueTeamId : null;
  const selectedRed = teams.find((team) => team.id === effectiveRedId) ?? null;
  const selectedBlue = teams.find((team) => team.id === effectiveBlueId) ?? null;

  const normalizedQuery = query.trim().toLowerCase();
  const redOptions = useMemo(
    () =>
      teams.filter(
        (team) =>
          !normalizedQuery ||
          team.name.toLowerCase().includes(normalizedQuery) ||
          team.id === effectiveRedId
      ),
    [teams, normalizedQuery, effectiveRedId]
  );
  const blueOptions = useMemo(
    () =>
      teams.filter(
        (team) =>
          !normalizedQuery ||
          team.name.toLowerCase().includes(normalizedQuery) ||
          team.id === effectiveBlueId
      ),
    [teams, normalizedQuery, effectiveBlueId]
  );

  const canSubmit =
    !busy && effectiveRedId !== null && effectiveBlueId !== null && effectiveRedId !== effectiveBlueId;

  const handleSwapSides = () => {
    setRedTeamId(effectiveBlueId);
    setBlueTeamId(effectiveRedId);
    setError('');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit || effectiveRedId === null || effectiveBlueId === null) return;
    setError('');
    try {
      await onLoadMatch(effectiveRedId, effectiveBlueId, matchNumber);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load the selected teams.');
    }
  };

  if (teams.length < 2) {
    return (
      <section className="mt-5 rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)] p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <Users className="mt-0.5 h-5 w-5 shrink-0 text-[var(--court-muted)]" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-lg font-bold">No match loaded</h2>
            <p className="mt-1 text-sm text-[var(--court-ink-secondary)]">
              {teams.length === 0
                ? `No teams are in the loaded roster yet. Import or register teams first to pick who is playing on ${arenaName}, or load a scheduled match from the referee console.`
                : `Only ${teams[0].name} is in the loaded roster. Register at least one more team to select both sides for ${arenaName}.`}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/tournament/check-in" className={primaryButton}>
                Tournament check-in
              </Link>
              <Link to="/master" className={secondaryButton}>
                Master dashboard
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="select-match-teams"
      className="mt-5 rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)] p-4 sm:p-6"
    >
      <div className="border-b border-[var(--court-line-soft)] pb-4">
        <h2 id="select-match-teams" className="text-lg font-bold">
          Select teams for this match
        </h2>
        <p className="mt-1 text-sm text-[var(--court-muted)]">
          No match is loaded on {arenaName}. Pick the Red and Blue teams from the loaded roster to start check-in.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-5">
        <fieldset disabled={busy} className="space-y-5">
          {teams.length >= 8 && (
            <div>
              <label htmlFor={searchId} className="mb-1.5 block text-sm font-semibold">
                Filter roster teams
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[var(--court-muted)]"
                />
                <input
                  id={searchId}
                  type="search"
                  placeholder="Search loaded teams"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="min-h-11 w-full rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] pl-9 pr-3 py-2 text-sm text-[var(--court-ink)]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div
              className="flex min-w-0 flex-col gap-3 rounded-xl border p-4"
              style={{
                backgroundColor: 'var(--drone-red-tint)',
                borderColor: 'var(--drone-red-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={redId}
                  className="text-sm font-bold"
                  style={{ color: 'var(--drone-red-text)' }}
                >
                  Red team
                </label>
                {selectedRed && (
                  <TeamBadge
                    teamName={selectedRed.name}
                    logoUrl={selectedRed.logoUrl}
                    side="red"
                    size="sm"
                  />
                )}
              </div>

              <select
                id={redId}
                value={effectiveRedId ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setRedTeamId(value ? Number(value) : null);
                  setError('');
                }}
                className={fieldClass}
                required
              >
                <option value="">Choose Red team…</option>
                {redOptions.map((team) => (
                  <option
                    key={team.id}
                    value={team.id}
                    disabled={team.id === effectiveBlueId}
                  >
                    {team.name} ({formatPlayerCount(team.playerCount)})
                    {team.id === effectiveBlueId ? ' — selected for Blue' : ''}
                  </option>
                ))}
              </select>

              <p className="text-xs text-[var(--court-ink-secondary)]">
                {selectedRed
                  ? selectedRed.playerCount > 0
                    ? `${formatPlayerCount(selectedRed.playerCount)} on roster`
                    : 'No players on roster yet — you can add them in the next step.'
                  : 'Select a team from the loaded roster.'}
              </p>
            </div>

            <div
              className="flex min-w-0 flex-col gap-3 rounded-xl border p-4"
              style={{
                backgroundColor: 'var(--drone-blue-tint)',
                borderColor: 'var(--drone-blue-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={blueId}
                  className="text-sm font-bold"
                  style={{ color: 'var(--drone-blue-text)' }}
                >
                  Blue team
                </label>
                {selectedBlue && (
                  <TeamBadge
                    teamName={selectedBlue.name}
                    logoUrl={selectedBlue.logoUrl}
                    side="blue"
                    size="sm"
                  />
                )}
              </div>

              <select
                id={blueId}
                value={effectiveBlueId ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setBlueTeamId(value ? Number(value) : null);
                  setError('');
                }}
                className={fieldClass}
                required
              >
                <option value="">Choose Blue team…</option>
                {blueOptions.map((team) => (
                  <option
                    key={team.id}
                    value={team.id}
                    disabled={team.id === effectiveRedId}
                  >
                    {team.name} ({formatPlayerCount(team.playerCount)})
                    {team.id === effectiveRedId ? ' — selected for Red' : ''}
                  </option>
                ))}
              </select>

              <p className="text-xs text-[var(--court-ink-secondary)]">
                {selectedBlue
                  ? selectedBlue.playerCount > 0
                    ? `${formatPlayerCount(selectedBlue.playerCount)} on roster`
                    : 'No players on roster yet — you can add them in the next step.'
                  : 'Select a team from the loaded roster.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[var(--court-line-soft)] pt-4">
            <div className="min-w-0 flex-1 sm:max-w-xs">
              <label htmlFor={matchNumberId} className="mb-1.5 block text-xs font-semibold text-[var(--court-muted)]">
                Match number (optional)
              </label>
              <input
                id={matchNumberId}
                type="text"
                maxLength={64}
                placeholder="e.g. M-101"
                value={matchNumber}
                onChange={(event) => setMatchNumber(event.target.value)}
                className="min-h-11 w-full rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] px-3 py-2 text-sm text-[var(--court-ink)]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSwapSides}
                disabled={busy || (effectiveRedId === null && effectiveBlueId === null)}
                className={secondaryButton}
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                Swap sides
              </button>

              <button type="submit" disabled={!canSubmit} className={primaryButton}>
                {busy ? 'Loading match…' : 'Load match & check in'}
              </button>
            </div>
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="text-sm font-semibold text-[var(--drone-red-text)]">
            {error}
          </p>
        )}
      </form>
    </section>
  );
}
