import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, Pencil, Plus } from 'lucide-react';
import { staffRequest } from '../api/staffRequest';
import { HeaderNav } from '../components/common/HeaderNav';
import { BracketEditor } from '../components/brackets/BracketEditor';
import { BracketMatchDialog } from '../components/brackets/BracketMatchDialog';
import { BracketView } from '../components/brackets/BracketView';
import { Bracket, BracketMatch, BracketSummary, Settings, action, field, primary, useBracketResource } from '../components/brackets/bracket';

const url = '/api/brackets';

export function TournamentBrackets() {
  const [search, setSearch] = useSearchParams();
  const [refresh, setRefresh] = useState(0);
  const [saved, setSaved] = useState<Bracket>();
  const [editing, setEditing] = useState<{ bracket?: Bracket }>();
  const [dialog, setDialog] = useState<{ bracket: Bracket; match: BracketMatch }>();
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const index = useBracketResource<BracketSummary[]>(url, refresh);
  const id = Number(search.get('id')) || index.data?.[0]?.id;
  const current = useBracketResource<Bracket>(id ? `${url}/${id}` : null, refresh);
  const bracket = saved && saved.id === id && (!current.data || saved.version > current.data.version) ? saved : current.data;
  const empty = index.data?.length === 0 && !id;
  const loadingError = index.error || current.error;

  // Keep this draw selected if another director creates a newer bracket.
  useEffect(() => {
    if (id && !search.has('id')) setSearch({ id: String(id) }, { replace: true });
  }, [id, search, setSearch]);

  function reset() {
    setFailure('');
    setEditing(undefined);
    setDialog(undefined);
  }

  async function save(path: string, method: string, body?: object) {
    setBusy(true);
    setFailure('');
    try {
      const response = await staffRequest(path, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const updated: Bracket = await response.json();
      setSaved(updated);
      setSearch({ id: String(updated.id) }, { replace: true });
      setRefresh(n => n + 1);
      reset();
    } catch (err) {
      setFailure((err as Error).message);
      setRefresh(n => n + 1);
    } finally {
      setBusy(false);
    }
  }

  function saveSettings(input: Settings) {
    const existing = editing?.bracket;
    save(existing ? `${url}/${existing.id}` : url, existing ? 'PUT' : 'POST', input);
  }

  return (
    <div className="app-shell min-h-screen">
      <HeaderNav variant="minimal" />
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="spectator-numeral text-3xl font-extrabold">Tournament brackets</h1>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link className={action} to="/master?tab=queue">Match queue</Link>
            {!editing && !empty && <button type="button" disabled={busy} className={primary}
              onClick={() => { reset(); setEditing({}); }}><Plus size={16} />New bracket</button>}
          </div>
        </header>
        {loadingError && <p role="alert" className="text-sm text-[var(--signal-amber-text)]">{loadingError}
          <button type="button" className="ml-2 underline" onClick={() => setRefresh(n => n + 1)}>Retry</button></p>}
        {failure && !dialog && <p role="alert" className="text-sm text-[var(--drone-red-text)]">{failure}</p>}
        {editing || empty ? (
          <BracketEditor bracket={editing?.bracket} busy={busy} save={saveSettings} cancel={empty ? undefined : reset} />
        ) : <>
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--court-line)] pb-5">
            <select aria-label="Choose a bracket" className={`${field} mr-auto`} value={id ?? ''} disabled={busy}
              onChange={e => { reset(); setSearch({ id: e.target.value }); }}>
              {!index.data?.some(b => b.id === id) && <option value={id ?? ''}>{bracket?.name ?? 'Choose a bracket'}</option>}
              {index.data?.map(b => <option key={b.id} value={b.id}>{b.name}{b.published ? '' : ' (draft)'}</option>)}
            </select>
            {bracket && <>
              {bracket.published && <Link className={action} to={`/live?bracket=${bracket.id}`} target="_blank" rel="noopener">
                Public view <ExternalLink size={14} /></Link>}
              <button type="button" className={action} disabled={busy}
                onClick={() => { reset(); setEditing({ bracket }); }}><Pencil size={14} />Edit bracket</button>
              <button type="button" className={bracket.published ? action : primary} disabled={busy}
                onClick={() => {
                  const { name, teams, format, poolCount, advancePerPool, version, published } = bracket;
                  save(`${url}/${id}`, 'PUT', { name, teams, format, poolCount, advancePerPool, version, published: !published });
                }}>{bracket.published ? 'Unpublish' : 'Publish bracket'}</button>
            </>}
          </div>
          {bracket ? <>
            <p className="text-sm leading-6 text-[var(--court-muted)]">
              {bracket.published ? 'Published on the live portal.' : 'Draft hidden from the public bracket view.'}
              {' '}Select a match to queue it, enter a result or correct the sets. Saved arena results advance teams automatically.
            </p>
            <BracketView key={bracket.id} bracket={bracket} edit={match => {
              if (!busy) { setFailure(''); setDialog({ bracket, match }); }
            }} />
          </> : !loadingError && <p role="status">Loading bracket…</p>}
        </>}
        {dialog && <BracketMatchDialog {...dialog} error={failure} busy={busy} save={save} close={reset} />}
      </main>
    </div>
  );
}
