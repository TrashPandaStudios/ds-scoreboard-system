import React, { useEffect, useMemo, useState } from 'react';
import { useArenaStore } from '../../store/arenaStore';
import {
  OUTBOX_INDICATOR_DELAY_MS,
  useDelayedOutboxIndicator,
} from '../../hooks/useDelayedOutboxIndicator';
import { Wifi, WifiOff, Loader2, RefreshCw } from 'lucide-react';

export const ConnectionBadge: React.FC = () => {
  const { isConnected, isConnecting, connectionError, transportMode, pendingCommands, commandOutbox } =
    useArenaStore();

  const allQueuedCommands = useMemo(
    () => Object.values(commandOutbox).flat(),
    [commandOutbox]
  );
  const totalQueued = allQueuedCommands.length;
  const totalInFlight = pendingCommands + totalQueued;

  const hasPendingCommands = pendingCommands > 0;
  const showDelayedOutbox = useDelayedOutboxIndicator(allQueuedCommands, transportMode);
  const [showDelayedPending, setShowDelayedPending] = useState(false);

  useEffect(() => {
    if (!hasPendingCommands) {
      setShowDelayedPending(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowDelayedPending(true);
    }, OUTBOX_INDICATOR_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [hasPendingCommands]);

  const showInFlight = totalInFlight > 0 && (showDelayedOutbox || showDelayedPending);

  if (transportMode === 'WS' && isConnected) {
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap"
        style={{
          backgroundColor: 'var(--signal-live-tint)',
          borderColor: 'var(--signal-live-border)',
          color: 'var(--signal-live-text)',
        }}
        title="Connected via native WebSocket with instant updates"
      >
        <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: 'var(--signal-live)' }} />
        <Wifi className="w-3.5 h-3.5" />
        <span>{showInFlight ? `Syncing (${totalInFlight})` : 'Live sync'}</span>
      </div>
    );
  }

  if (transportMode === 'HTTP_FALLBACK') {
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap"
        style={{
          backgroundColor: 'var(--signal-amber-tint)',
          borderColor: 'var(--signal-amber-border)',
          color: 'var(--signal-amber-text)',
        }}
        title="WebSocket interrupted by RF congestion — automatic HTTP fallback is active"
      >
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        <span>{showInFlight ? `HTTP sync (${totalInFlight})` : 'Auto-updating'}</span>
      </div>
    );
  }

  if (isConnecting) {
    return (
      <div
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold"
        style={{
          backgroundColor: 'var(--signal-amber-tint)',
          borderColor: 'var(--signal-amber-border)',
          color: 'var(--signal-amber-text)',
        }}
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>{totalQueued > 0 ? `Queued (${totalQueued})` : 'Reconnecting'}</span>
      </div>
    );
  }

  return (
    <div
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold"
      style={{
        backgroundColor: 'var(--drone-red-tint)',
        borderColor: 'var(--drone-red-border)',
        color: 'var(--drone-red-text)',
      }}
      title={connectionError || 'Disconnected — retrying automatically'}
    >
      <WifiOff className="w-3.5 h-3.5" />
      <span>{totalQueued > 0 ? `Offline (${totalQueued} queued)` : 'Offline'}</span>
    </div>
  );
};
