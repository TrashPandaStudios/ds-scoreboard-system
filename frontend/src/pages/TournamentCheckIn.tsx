import { FormEvent, useEffect, useId, useState } from 'react';
import { Check, ClipboardCheck, FileSpreadsheet, Plus, Search } from 'lucide-react';
import { staffRequest } from '../api/staffRequest';
import { TeamAttendance, TeamAttendancePanel } from '../components/checkin/TeamAttendancePanel';
import { HeaderNav } from '../components/common/HeaderNav';
import { TeamBadge } from '../components/common/TeamBadge';
import { ImportRostersModal } from '../components/dashboard/ImportRostersModal';
import { RosterImportResult, Team } from '../types/scoreboard';

const eventsUrl = '/api/tournament/check-in/events';
const surface = 'rounded-2xl border border-[var(--court-line)] bg-[var(--court-surface)]';
const action = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-3 py-2 text-sm font-semibold hover:bg-[var(--court-control-hover)]';
const primaryAction = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--court-active-pill-bg)] px-4 py-2 text-sm font-semibold text-[var(--court-active-pill-fg)] hover:opacity-90 disabled:opacity-50';
const field = 'min-h-11 rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] px-3 py-2 text-sm';
const normalize = (name: string) => name.trim().toLowerCase();

interface TournamentEvent {
  id: number;
  name: string;
}

function EventAttendance({ eventId, teams, teamId, selectTeam, rosterVersion }: {
  eventId: number;
  teams: Team[];
  teamId: number | null;
  selectTeam: (id: number) => void;
  rosterVersion: number;
}) {
  const [attendance, setAttendance] = useState<Map<number, TeamAttendance> | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const url = `${eventsUrl}/${eventId}/teams`;

  useEffect(() => {
    let active = true;
    staffRequest(url)
      .then((response) => response.json())
      .then((data: TeamAttendance[]) => { if (active) setAttendance(new Map(data.map((entry) => [entry.teamId, entry]))); })
      .catch((failure: Error) => { if (active) setError(failure.message); });
    return () => { active = false; };
  }, [attempt, url]);

  const reload = () => {
    setAttendance(null);
    setError('');
    setAttempt((value) => value + 1);
  };

  const team = teams.find(({ id }) => id === teamId);
  const shownTeams = teams.filter(({ name }) => normalize(name).includes(normalize(query)));
  const checkedInCount = teams.filter(({ id }) => attendance?.has(id)).length;

  return (
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(15rem,20rem)_minmax(0,1fr)]">
      <section className={surface} aria-labelledby="registered-teams">
        <div className="border-b border-[var(--court-line-soft)] p-4">
          <h2 id="registered-teams" className="text-lg font-bold">Registered teams</h2>
          {attendance && <p className="mt-1 text-sm text-[var(--court-muted)]">{checkedInCount} of {teams.length} checked in</p>}
          <div className="relative mt-3">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-[var(--court-muted)]" />
            <input aria-label="Search teams" type="search" placeholder="Search teams" value={query}
              onChange={(event) => setQuery(event.target.value)} className={`${field} w-full pl-9`} />
          </div>
        </div>
        {shownTeams.length > 0 ? (
          <ul className="max-h-64 overflow-y-auto p-2 lg:max-h-[32rem]">
            {shownTeams.map((entry) => (
              <li key={entry.id}>
                <button type="button" aria-pressed={teamId === entry.id} onClick={() => selectTeam(entry.id)}
                  className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-1 text-left text-sm font-semibold hover:bg-[var(--court-control-hover)] aria-pressed:bg-[var(--court-control-bg)]">
                  <TeamBadge teamName={entry.name} logoUrl={entry.logoUrl} size="sm" />
                  <span className="min-w-0">
                    <span className="block break-words">{entry.name}</span>
                    {attendance?.has(entry.id) && (
                      <span className="flex items-center gap-1 text-xs text-[var(--signal-live-text)]">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" /> Checked in
                      </span>
                    )}
                    {attendance && !attendance.has(entry.id) && <span className="text-xs text-[var(--court-muted)]">Awaiting check-in</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-4 text-sm text-[var(--court-muted)]">{teams.length === 0 ? 'No teams registered.' : 'No teams match your search.'}</p>
        )}
      </section>

      <section className={`${surface} p-4 sm:p-5`} aria-labelledby="team-check-in">
        <h2 id="team-check-in" className="mb-4 flex min-w-0 items-center gap-2 text-lg font-bold">
          <ClipboardCheck className="h-5 w-5 shrink-0 text-[var(--court-accent-link)]" aria-hidden="true" />
          <span className="min-w-0 break-words">{team?.name ?? 'Team check-in'}</span>
        </h2>
        {error && (
          <p role="alert" className="text-sm text-[var(--drone-red-text)]">
            {error} <button type="button" onClick={reload} className="underline">Retry</button>
          </p>
        )}
        {!attendance && !error && <p role="status" className="text-sm text-[var(--court-muted)]">Loading attendance…</p>}
        {attendance && !team && <p className="text-sm text-[var(--court-muted)]">Select a team to record who has arrived.</p>}
        {attendance && team && (
          <TeamAttendancePanel key={`${team.id}-${rosterVersion}`} team={team} attendance={attendance.get(team.id)} attendanceUrl={`${url}/${team.id}`}
            reload={reload} onChange={(entry) => setAttendance((current) => {
              const next = new Map(current);
              if (entry) next.set(team.id, entry);
              else next.delete(team.id);
              return next;
            })} />
        )}
      </section>
    </div>
  );
}

export function TournamentCheckIn() {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [events, setEvents] = useState<TournamentEvent[]>([]);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [eventId, setEventId] = useState<number | null>(null);
  const [teamId, setTeamId] = useState<number | null>(null);
  const [editor, setEditor] = useState<'team' | 'event' | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState('');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [rosterVersion, setRosterVersion] = useState(0);
  const nameId = useId();
  const eventFieldId = useId();

  useEffect(() => {
    let active = true;
    document.title = 'Tournament check-in | Drone Soccer';
    Promise.all([staffRequest('/api/teams'), staffRequest(eventsUrl)])
      .then(([teamResponse, eventResponse]) => Promise.all([teamResponse.json(), eventResponse.json()]))
      .then(([registeredTeams, checkInEvents]: [Team[], TournamentEvent[]]) => {
        if (!active) return;
        setTeams(registeredTeams);
        setEvents(checkInEvents);
        setLoadError('');
      })
      .catch((error: Error) => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [attempt]);

  const activeEvent = events.find(({ id }) => id === eventId) ?? events[0];

  const openEditor = (next: typeof editor) => {
    setEditor(next);
    setName('');
    setSaveError('');
    setNotice('');
  };

  const handleRostersImported = (result: RosterImportResult) => {
    setAttempt((value) => value + 1);
    setRosterVersion((value) => value + 1);
    const details = [
      `Loaded ${result.playersAdded} ${result.playersAdded === 1 ? 'player' : 'players'} across ${result.teamsProcessed} ${result.teamsProcessed === 1 ? 'team' : 'teams'}`,
    ];
    if (result.teamsCreated > 0) {
      details.push(`${result.teamsCreated} new ${result.teamsCreated === 1 ? 'team' : 'teams'} registered`);
    }
    if (result.playersRemoved > 0) {
      details.push(`${result.playersRemoved} removed`);
    }
    setNotice(`${details.join(' · ')}.`);
  };

  const saveName = async (submit: FormEvent) => {
    submit.preventDefault();
    if (!editor || !name.trim() || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const request = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim() }) };
      if (editor === 'team') {
        const existing = teams?.find((entry) => normalize(entry.name) === normalize(name));
        const team: Team = existing ?? await staffRequest('/api/teams', request).then((response) => response.json());
        setTeams((current) => [...(current ?? []).filter(({ id }) => id !== team.id), team].sort((a, b) => a.name.localeCompare(b.name)));
        setTeamId(team.id);
        setNotice(existing ? `${team.name} is already registered.` : `${team.name} is registered.`);
      } else {
        const started: TournamentEvent = await staffRequest(eventsUrl, request).then((response) => response.json());
        setEvents((current) => [started, ...current]);
        setEventId(started.id);
        setTeamId(null);
        setNotice(`Check-in is open for ${started.name}.`);
      }
      setEditor(null);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="app-shell min-h-screen">
      <HeaderNav variant="minimal" />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-8 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--court-line)] pb-5">
          <div>
            <h1 className="spectator-numeral text-4xl font-extrabold sm:text-5xl">Tournament check-in</h1>
            <p className="mt-1 text-sm text-[var(--court-muted)]">Check in teams and mark the players who have arrived.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={action} disabled={saving || !teams}
              onClick={() => {
                openEditor(null);
                setIsImportOpen(true);
              }}>
              <FileSpreadsheet className="h-4 w-4 text-[var(--court-accent-link)]" aria-hidden="true" /> Import players
            </button>
            <button type="button" className={action} disabled={saving || !activeEvent} aria-expanded={editor === 'event'}
              onClick={() => openEditor(editor === 'event' ? null : 'event')}>New tournament</button>
            <button type="button" className={primaryAction} disabled={saving || !teams} aria-expanded={editor === 'team'}
              onClick={() => openEditor(editor === 'team' ? null : 'team')}>
              <Plus className="h-4 w-4" aria-hidden="true" /> Register team
            </button>
          </div>
        </div>

        {editor && (
          <form onSubmit={saveName} className={`${surface} mt-5 p-4 sm:p-5`}>
            <label htmlFor={nameId} className="mb-2 block text-sm font-semibold">{editor === 'team' ? 'Team name' : 'Tournament name'}</label>
            <div className="flex flex-wrap items-center gap-2">
              <input key={editor} id={nameId} autoFocus required maxLength={editor === 'team' ? 255 : 120} value={name}
                disabled={saving} onChange={(event) => setName(event.target.value)} className={`${field} w-full sm:max-w-md`} />
              <button type="submit" className={primaryAction} disabled={saving || !name.trim()}>
                {saving ? 'Saving…' : editor === 'team' ? 'Save team' : 'Start check-in'}
              </button>
              <button type="button" className={action} disabled={saving} onClick={() => openEditor(null)}>Cancel</button>
            </div>
            {saveError && <p role="alert" className="mt-3 text-sm text-[var(--drone-red-text)]">{saveError}</p>}
          </form>
        )}

        {notice && <p role="status" className="mt-4 text-sm text-[var(--signal-live-text)]">{notice}</p>}
        {loadError && (
          <p role="alert" className="mt-5 text-sm text-[var(--drone-red-text)]">
            {loadError} <button type="button" onClick={() => setAttempt((value) => value + 1)} className="underline">Retry</button>
          </p>
        )}
        {!teams && !loadError && <p role="status" className="mt-5 text-sm text-[var(--court-muted)]">Loading tournament check-in…</p>}
        {activeEvent && events.length > 1 && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <label htmlFor={eventFieldId} className="text-sm font-semibold">Tournament</label>
            <select id={eventFieldId} value={activeEvent.id} className={`${field} min-w-0 max-w-full`} onChange={(event) => {
              setEventId(Number(event.target.value));
              setNotice('');
            }}>
              {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
            </select>
          </div>
        )}
        {teams && activeEvent && (
          <EventAttendance key={activeEvent.id} eventId={activeEvent.id} teams={teams} teamId={teamId} selectTeam={setTeamId} rosterVersion={rosterVersion} />
        )}
        {isImportOpen && teams && (
          <ImportRostersModal
            existingTeams={teams}
            onClose={() => setIsImportOpen(false)}
            onImported={handleRostersImported}
          />
        )}
      </main>
    </div>
  );
}

