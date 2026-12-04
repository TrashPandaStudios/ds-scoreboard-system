import { TeamPlayer } from '../../types/scoreboard';

interface Props {
  players: TeamPlayer[];
  selectedIds: string[];
  emptyMessage: string;
  onChange: (ids: string[]) => void;
}

export function PlayerCheckList({ players, selectedIds, emptyMessage, onChange }: Props) {
  if (players.length === 0) {
    return <p className="mt-2 text-sm text-[var(--court-muted)]">{emptyMessage}</p>;
  }
  const selected = new Set(selectedIds);

  return (
    <ul className="mt-3 max-h-72 divide-y divide-[var(--court-line-soft)] overflow-y-auto rounded-lg border border-[var(--court-line)]">
      {players.map((player) => (
        <li key={player.id}>
          <label className="flex min-h-11 items-center gap-3 px-3 py-2 text-sm hover:bg-[var(--court-control-hover)]">
            <input type="checkbox" checked={selected.has(player.id)} className="h-5 w-5 shrink-0 accent-[var(--drone-blue-solid)]"
              onChange={(event) => onChange(event.target.checked
                ? [...selectedIds, player.id] : selectedIds.filter((id) => id !== player.id))} />
            <span className="min-w-0 break-words">{player.name}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
