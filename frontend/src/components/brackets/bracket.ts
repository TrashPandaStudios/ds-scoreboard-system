import { useEffect, useState } from 'react';
import { staffRequest } from '../../api/staffRequest';

export const formats = {
  SINGLE: 'Single elimination',
  DOUBLE: 'Double elimination',
  ROUND_ROBIN: 'Round robin + playoffs',
};

export interface BracketSummary {
  id: number;
  name: string;
  published: boolean;
}

export interface Settings {
  version?: number;
  name: string;
  published: boolean;
  format: keyof typeof formats;
  poolCount: number;
  advancePerPool: number;
  teams: string[];
}

export interface MatchSide {
  seed: number | null;
  source: string | null;
}

export interface BracketMatch {
  key: string;
  red: MatchSide;
  blue: MatchSide;
  status: 'WAITING' | 'BYE' | 'READY' | 'QUEUED' | 'COMPLETE' | 'TIED';
  redSets: number | null;
  blueSets: number | null;
  winner: number | null;
  arenaId: number | null;
  scheduledTime: string | null;
  manual: boolean;
}

export interface Standing {
  seed: number;
  place: number | null;
  stage: string;
  wins: number;
  losses: number;
  draws: number;
  setsWon: number;
  setsLost: number;
}

export interface Bracket extends Settings {
  id: number;
  version: number;
  rounds: { section: string; label: string; matches: BracketMatch[] }[];
  pools: { name: string; standings: Standing[] }[];
  standings: Standing[];
  champion: number | null;
}

export function useBracketResource<T>(url: string | null, refresh = 0) {
  const [last, setLast] = useState<{ url: string; data: T }>();
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    if (!url) return;
    let active = true;
    const load = async () => {
      try {
        const response = await staffRequest(url);
        const data = await response.json() as T;
        if (active) {
          setLast({ url, data });
          setError('');
        }
      } catch (failure) {
        if (active) setError((failure as Error).message);
      }
    };
    load();
    const timer = window.setInterval(load, 8000);
    return () => { active = false; window.clearInterval(timer); };
  }, [url, refresh]);

  return { data: last?.url === url ? last.data : undefined, error };
}

export const action = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] px-3 py-2 text-sm font-semibold hover:bg-[var(--court-control-hover)] disabled:opacity-50';
export const primary = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[var(--court-active-pill-bg)] px-4 py-2 text-sm font-bold text-[var(--court-active-pill-fg)] hover:opacity-90 disabled:opacity-50';
export const field = 'min-w-0 max-w-full min-h-10 rounded-lg border border-[var(--court-line)] bg-[var(--court-subtle)] px-3 py-2 text-sm font-medium text-[var(--court-ink)]';
