import { useCallback, useEffect, useRef, useState } from 'react';
import { staffRequest } from '../api/staffRequest';
import { useArenaStore } from '../store/arenaStore';
import { ArenaCheckInMatch, ArenaCheckInView, TeamPlayer, TeamSide } from '../types/scoreboard';

export function useArenaCheckIn(arenaId: number, includeRosters: boolean) {
  const [view, setView] = useState<ArenaCheckInView | null>(null);
  const [loadError, setLoadError] = useState('');
  const readSequence = useRef(0);
  const url = `/api/arenas/${arenaId}/check-in`;

  const refresh = useCallback(async () => {
    const sequence = ++readSequence.current;
    try {
      const response = await staffRequest(`${url}?includeRosters=${includeRosters}`);
      const data: ArenaCheckInView = await response.json();
      if (sequence !== readSequence.current) return;
      setView(data);
      setLoadError('');
    } catch {
      if (sequence === readSequence.current) setLoadError('Could not load arena check-in. Check the connection and retry.');
    }
  }, [url, includeRosters]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 6000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      readSequence.current++;
    };
  }, [refresh]);

  const save = async (match: ArenaCheckInMatch, side: TeamSide, strikerId: string | null, playerIds?: string[]) => {
    const teamUrl = `${url}/${side.toUpperCase()}`;
    let updated: ArenaCheckInMatch;
    try {
      const response = await staffRequest(playerIds === undefined ? `${teamUrl}/striker` : teamUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          matchToken: match.matchToken,
          lineupVersion: match[side].lineup?.version ?? null,
          strikerId,
          playerIds,
        }),
      });
      updated = await response.json();
    } catch (error) {
      void refresh();
      throw error;
    }
    if (updated.arenaState) useArenaStore.getState().setArenaState(arenaId, updated.arenaState);
    readSequence.current++;
    setView((current) => {
      if (current?.match.matchToken !== updated.matchToken
        || current.match[side].lineup?.version !== match[side].lineup?.version) return current;
      return { ...current, match: { ...current.match, [side]: updated[side] } };
    });
    void refresh();
  };

  const addPlayer = async (match: ArenaCheckInMatch, side: TeamSide, name: string) => {
    try {
      const response = await staffRequest(`${url}/${side.toUpperCase()}/players`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchToken: match.matchToken, name }),
      });
      const player: TeamPlayer = await response.json();
      const rosterKey = side === 'red' ? 'redRoster' : 'blueRoster';
      readSequence.current++;
      setView((current) => {
        if (current?.match.matchToken !== match.matchToken || !current?.match.canCheckIn) return current;
        const roster = current[rosterKey].filter(({ id }) => id !== player.id);
        return { ...current, [rosterKey]: [...roster, player].sort((a, b) => a.name.localeCompare(b.name)) };
      });
      return player;
    } finally {
      void refresh();
    }
  };

  const assignMatchTeams = async (redTeamId: number, blueTeamId: number, matchNumber?: string) => {
    let updated: ArenaCheckInView;
    try {
      const response = await staffRequest(`${url}/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          redTeamId,
          blueTeamId,
          matchNumber: matchNumber?.trim() || null,
        }),
      });
      updated = await response.json();
    } catch (error) {
      void refresh();
      throw error;
    }
    if (updated.match.arenaState) {
      useArenaStore.getState().setArenaState(arenaId, updated.match.arenaState);
    }
    readSequence.current++;
    setView(updated);
    setLoadError('');
    return updated;
  };

  return { view, loadError, refresh, save, addPlayer, assignMatchTeams };
}
