import { FormEvent, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { Team } from '../../types/scoreboard';
import { Bracket, Settings, action, field, formats, primary, useBracketResource } from './bracket';

export function BracketEditor({ bracket, save, cancel, busy }: {
  bracket?: Bracket; save: (settings: Settings) => void; cancel?: () => void; busy: boolean;
}) {
  const [name, setName] = useState(bracket?.name ?? '');
  const [format, setFormat] = useState<Settings['format']>(bracket?.format ?? 'SINGLE');
  const [poolCount, setPoolCount] = useState(bracket?.poolCount || 1);
  const [advance, setAdvance] = useState(bracket?.advancePerPool || 2);
  const [teams, setTeams] = useState(bracket?.teams ?? []);
  const [input, setInput] = useState('');
  const [warning, setWarning] = useState('');
  const locked = bracket?.rounds.some(r => r.matches.some(m => ['QUEUED', 'COMPLETE', 'TIED'].includes(m.status)));
  const registry = useBracketResource<Team[]>(locked ? null : '/api/teams');
  const existing = new Set(teams.map(t => t.toLowerCase()));
  const available = registry.data?.filter(t => !existing.has(t.name.toLowerCase())) ?? [];
  const poolValid = format !== 'ROUND_ROBIN' || (poolCount >= 1 && poolCount <= teams.length / 2 &&
    advance >= 1 && advance * poolCount >= 2 && advance * poolCount <= teams.length);
  const add = (names: string[]) => {
    const next: string[] = [];
    for (const raw of names) {
      const team = raw.trim();
      if (!team) continue;
      if (existing.has(team.toLowerCase())) continue;
      existing.add(team.toLowerCase());
      next.push(team);
    }
    if (!next.length || next.length + teams.length > 128) {
      setWarning(next.length ? 'Choose up to 128 teams.' : 'Enter a team that isn’t seeded yet.');
      return;
    }
    setTeams([...teams, ...next]);
    setInput('');
    setWarning('');
  };

  function move(i: number, j: number) {
    const next = [...teams];
    [next[i], next[j]] = [next[j], next[i]];
    setTeams(next);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (input.trim()) {
      setWarning('Add the names you entered or clear the team field first.');
      return;
    }
    save({ name, format, teams, poolCount, advancePerPool: advance, version: bracket?.version, published: bracket?.published ?? false });
  }

  return (
    <form onSubmit={submit} className="overflow-hidden rounded-xl border border-[var(--court-line)] bg-[var(--court-surface)]">
      <div className="grid gap-6 p-4 sm:p-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-5">
          <h2 className="spectator-numeral text-2xl font-bold">{bracket ? 'Edit bracket' : 'New bracket'}</h2>
          <label className="block text-sm font-semibold">Bracket name
            <input className={`${field} mt-2 w-full`} value={name} required maxLength={120} placeholder="e.g. Open division"
              onChange={e => setName(e.target.value)} />
          </label>
          <fieldset disabled={locked} className="space-y-4 disabled:opacity-75">
            <legend className="text-sm font-semibold">Format</legend>
            <div className="space-y-3">
              {Object.entries(formats).map(([key, title]) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="format" checked={format === key}
                    onChange={() => setFormat(key as Settings['format'])} />{title}
                </label>
              ))}
            </div>
            {format === 'ROUND_ROBIN' && (
              <div className="grid grid-cols-2 gap-3 text-sm">
                <label>Pools<input type="number" min={1} max={64} required className={`${field} mt-2 w-full`}
                  value={poolCount || ''} onChange={e => setPoolCount(Number(e.target.value))} /></label>
                <label>Advance per pool<input type="number" required min={1} max={128} className={`${field} mt-2 w-full`}
                  value={advance || ''} onChange={e => setAdvance(Number(e.target.value))} /></label>
              </div>
            )}
          </fieldset>
          <p className="text-sm leading-6 text-[var(--court-muted)]">
            {format === 'ROUND_ROBIN'
              ? 'Each team plays every other team in its pool once. With multiple pools, seed order reverses on each pass. Qualifiers enter single elimination.'
              : format === 'DOUBLE' ? 'Two losses eliminate a team. If the undefeated finalist loses the grand final, the teams play a reset final.'
              : 'One loss eliminates a team. Top seeds receive byes when the field is uneven.'}
          </p>
          {locked && <p className="text-sm text-[var(--signal-amber-text)]">To change seeds or format, clear queued matches and results first, or create a new bracket.</p>}
        </div>
        <section className="min-w-0 space-y-3" aria-label="Seeding">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="font-bold">Seeds ({teams.length})</h3>
            {!locked && available.length > 0 && <button type="button" className="text-xs font-semibold text-[var(--court-accent-link)]"
              onClick={() => add(available.map(t => t.name))}>Add all registered teams</button>}
          </div>
          {!locked && <>
            <select aria-label="Add registered team" className={`${field} w-full`} value="" disabled={!available.length}
              onChange={e => add([e.target.value])}>
              <option disabled value="">{available.length ? 'Add a registered team' : 'No more registered teams'}</option>
              {available.map(team => <option key={team.id} value={team.name}>{team.name}</option>)}
            </select>
            {registry.error && <p className="text-xs text-[var(--signal-amber-text)]">Team registry unavailable. You can still enter names below.</p>}
            <div className="flex items-stretch gap-2">
              <textarea rows={2} aria-label="Team names" placeholder="Or paste team names, one per line" value={input}
                onChange={e => setInput(e.target.value)} className={`${field} flex-1`} />
              <button type="button" className={action} disabled={!input.trim()} onClick={() => add(input.split(/\r?\n/))}><Plus size={16} /> Add</button>
            </div>
            {warning && <p role="alert" className="text-sm text-[var(--signal-amber-text)]">{warning}</p>}
          </>}
          {!teams.length && <p className="text-sm text-[var(--court-muted)]">Add at least two teams in seed order, strongest first.</p>}
          <ol className="max-h-96 divide-y divide-[var(--court-line-soft)] overflow-y-auto">
            {teams.map((team, i) => (
              <li key={team} className="flex items-center gap-2 py-1 text-sm">
                <span className="spectator-numeral w-6 shrink-0 text-center text-lg text-[var(--court-muted)]">{i + 1}</span>
                <span className="min-w-0 flex-1 break-words font-semibold">{team}</span>
                {!locked && <div className="flex">
                  <button type="button" className="draw-step disabled:opacity-30" aria-label={`Move ${team} up`}
                    disabled={!i} onClick={() => move(i, i - 1)}><ArrowUp size={15} /></button>
                  <button type="button" className="draw-step ml-1 disabled:opacity-30" aria-label={`Move ${team} down`}
                    disabled={i === teams.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={15} /></button>
                  <button type="button" className="draw-step ml-2" aria-label={`Remove ${team}`}
                    onClick={() => setTeams(teams.filter(t => t !== team))}><X size={15} /></button>
                </div>}
              </li>
            ))}
          </ol>
          {!poolValid && <p className="text-sm text-[var(--signal-amber-text)]">Allow two or more teams per pool, at least two qualifiers overall and enough teams to fill each qualifying spot.</p>}
        </section>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--court-line)] p-4">
        {!bracket && <p className="mr-auto text-sm text-[var(--court-muted)]">Save a draft to review before publishing.</p>}
        {cancel && <button type="button" onClick={cancel} disabled={busy} className={action}>Cancel</button>}
        <button type="submit" className={primary} disabled={busy || !name.trim() || teams.length < 2 || !poolValid}>
          {bracket ? 'Save changes' : 'Create draft'}
        </button>
      </footer>
    </form>
  );
}
