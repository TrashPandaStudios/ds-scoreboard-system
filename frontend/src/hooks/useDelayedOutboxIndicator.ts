import { useEffect, useState } from 'react';
import { TransportMode } from '../store/arenaStore';
import { QueuedCommand } from '../types/scoreboard';

export const OUTBOX_INDICATOR_DELAY_MS = 600;

/**
 * Delays showing queued/syncing UI while the transport is online (WS or HTTP_FALLBACK)
 * so normal sub-100ms command round-trips do not flicker banners, badges, or layout.
 * Shows immediately when OFFLINE or once the oldest queued command has waited >= delayMs.
 */
export function useDelayedOutboxIndicator(
  queuedCommands: QueuedCommand[],
  transportMode: TransportMode,
  delayMs: number = OUTBOX_INDICATOR_DELAY_MS
): boolean {
  const oldestEnqueuedAt =
    queuedCommands.length > 0
      ? queuedCommands.reduce(
          (min, item) => (item.enqueuedAt < min ? item.enqueuedAt : min),
          queuedCommands[0].enqueuedAt
        )
      : null;

  const [delayedForTimestamp, setDelayedForTimestamp] = useState<number | null>(null);

  useEffect(() => {
    if (oldestEnqueuedAt === null || transportMode === 'OFFLINE') {
      setDelayedForTimestamp(null);
      return;
    }

    const elapsed = Date.now() - oldestEnqueuedAt;
    if (elapsed >= delayMs) {
      setDelayedForTimestamp(oldestEnqueuedAt);
      return;
    }

    const timer = window.setTimeout(() => {
      setDelayedForTimestamp(oldestEnqueuedAt);
    }, delayMs - elapsed);

    return () => {
      window.clearTimeout(timer);
    };
  }, [oldestEnqueuedAt, transportMode, delayMs]);

  if (oldestEnqueuedAt === null) return false;
  if (transportMode === 'OFFLINE') return true;
  return delayedForTimestamp === oldestEnqueuedAt || Date.now() - oldestEnqueuedAt >= delayMs;
}
