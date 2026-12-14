import React, { useEffect, useState } from 'react';
import { ArenaSummary, ScorekeeperDevice } from '../../types/scoreboard';
import { staffRequest } from '../../api/staffRequest';
import {
  Wifi,
  WifiOff,
  Usb,
  Radio,
  Sparkles,
  Trash2,
  RefreshCw,
  Check,
  Pencil,
  X,
  Unlink,
  AlertCircle,
  Plus,
  BatteryFull,
  BatteryMedium,
  BatteryLow,
  BatteryWarning,
} from 'lucide-react';

interface ClickersManagementPanelProps {
  arenas: ArenaSummary[];
  devices: ScorekeeperDevice[];
  onRefresh: () => void;
  onAddArena?: () => void;
}

function getSignalInfo(rssi: number | null, online: boolean): { label: string; color: string } {
  if (!online) {
    return { label: 'Offline', color: 'var(--court-muted)' };
  }
  if (rssi == null) {
    return { label: 'Online', color: 'var(--signal-live)' };
  }
  if (rssi >= -62) {
    return { label: `${rssi} dBm`, color: 'var(--signal-live)' };
  }
  if (rssi >= -74) {
    return { label: `${rssi} dBm`, color: 'var(--signal-amber)' };
  }
  return { label: `${rssi} dBm`, color: 'var(--drone-red-solid)' };
}

function getBatteryInfo(percent: number | null, voltage: number | null): {
  label: string;
  color: string;
  title: string;
  level: 'full' | 'medium' | 'low' | 'critical';
} | null {
  if (percent == null) return null;
  const voltSuffix = voltage != null ? ` (${voltage.toFixed(2)} V)` : '';
  if (percent >= 60) {
    return { label: `${percent}%`, color: 'var(--signal-live)', title: `Battery ${percent}%${voltSuffix}`, level: 'full' };
  }
  if (percent >= 25) {
    return { label: `${percent}%`, color: 'var(--signal-amber)', title: `Battery ${percent}%${voltSuffix}`, level: 'medium' };
  }
  if (percent >= 15) {
    return { label: `${percent}%`, color: 'var(--drone-red-solid)', title: `Low battery: ${percent}%${voltSuffix}`, level: 'low' };
  }
  return { label: `${percent}%`, color: 'var(--drone-red-solid)', title: `Critical battery: ${percent}%${voltSuffix}`, level: 'critical' };
}

export const ClickersManagementPanel: React.FC<ClickersManagementPanelProps> = ({
  arenas,
  devices,
  onRefresh,
  onAddArena,
}) => {
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmUnassignAll, setConfirmUnassignAll] = useState(false);

  // Fast 2.5s refresh while viewing the Clickers tab so newly powered-on units & identify states feel instant
  useEffect(() => {
    onRefresh();
    const timer = window.setInterval(onRefresh, 2500);
    return () => window.clearInterval(timer);
  }, []);

  const onlineCount = devices.filter((d) => d.online).length;
  const lowBatteryDevices = devices.filter(
    (d) => d.online && d.batteryPercent != null && d.batteryPercent <= 20
  );

  const pickSuggestedSide = (arenaId: number, currentDeviceId: string): 'RED' | 'BLUE' => {
    const others = devices.filter((d) => d.deviceId !== currentDeviceId && d.arenaId === arenaId);
    const hasRed = others.some((d) => d.teamSide === 'RED');
    const hasBlue = others.some((d) => d.teamSide === 'BLUE');
    if (hasRed && !hasBlue) return 'BLUE';
    return 'RED';
  };

  const handleAssignArena = async (device: ScorekeeperDevice, rawValue: string) => {
    setBusyDeviceId(device.deviceId);
    setErrorMessage(null);
    try {
      if (!rawValue) {
        await staffRequest(`/api/devices/${encodeURIComponent(device.deviceId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clearAssignment: true }),
        });
      } else {
        const arenaId = Number(rawValue);
        const teamSide = device.teamSide || pickSuggestedSide(arenaId, device.deviceId);
        await staffRequest(`/api/devices/${encodeURIComponent(device.deviceId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ arenaId, teamSide }),
        });
      }
      onRefresh();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Failed to update assignment.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleAssignSide = async (device: ScorekeeperDevice, side: 'RED' | 'BLUE') => {
    if (!device.arenaId) return;
    setBusyDeviceId(device.deviceId);
    setErrorMessage(null);
    try {
      await staffRequest(`/api/devices/${encodeURIComponent(device.deviceId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arenaId: device.arenaId, teamSide: side }),
      });
      onRefresh();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Failed to update side.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleSaveLabel = async (deviceId: string) => {
    const trimmed = editingLabel.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setBusyDeviceId(deviceId);
    setErrorMessage(null);
    try {
      await staffRequest(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: trimmed }),
      });
      setEditingId(null);
      onRefresh();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Failed to rename clicker.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleIdentify = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    setErrorMessage(null);
    try {
      await staffRequest(`/api/devices/${encodeURIComponent(deviceId)}/identify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ durationMs: 6000 }),
      });
      onRefresh();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Failed to send identify signal.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleDelete = async (deviceId: string) => {
    setBusyDeviceId(deviceId);
    setErrorMessage(null);
    try {
      await staffRequest(`/api/devices/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
      });
      onRefresh();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Failed to remove clicker.');
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleUnassignAll = async () => {
    setErrorMessage(null);
    try {
      await staffRequest('/api/devices/unassign-all', { method: 'POST' });
      setConfirmUnassignAll(false);
      onRefresh();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Failed to unassign devices.');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Actions */}
      <section className="p-5 rounded-2xl bg-[var(--court-surface)] border border-[var(--court-line)] flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[var(--court-ink)] flex items-center gap-2">
              <Radio className="w-5 h-5 text-[var(--court-accent-link)]" />
              <span>Scorekeeper Clickers</span>
            </h2>
            <p className="text-xs text-[var(--court-muted)] mt-0.5">
              {onlineCount} online · {devices.length} registered — assign each handheld to an arena and team side, or click Identify to flash its OLED.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="px-3 py-1.5 rounded-lg bg-[var(--court-control-bg)] hover:bg-[var(--court-control-hover)] border border-[var(--court-line)] text-xs font-semibold text-[var(--court-ink)] inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>

            {devices.some((d) => d.arenaId !== null) && !confirmUnassignAll && (
              <button
                type="button"
                onClick={() => setConfirmUnassignAll(true)}
                className="px-3 py-1.5 rounded-lg bg-[var(--court-control-bg)] hover:bg-[var(--court-control-hover)] border border-[var(--court-line)] text-xs font-semibold text-[var(--court-ink-secondary)] inline-flex items-center gap-1.5 transition-colors"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>Unassign all</span>
              </button>
            )}

            {confirmUnassignAll && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--court-line)] bg-[var(--court-control-bg)] text-xs">
                <span className="text-[var(--court-ink)] font-semibold">Clear all assignments?</span>
                <button
                  type="button"
                  onClick={handleUnassignAll}
                  className="px-2 py-0.5 rounded font-bold text-white"
                  style={{ backgroundColor: 'var(--drone-red-solid)' }}
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmUnassignAll(false)}
                  className="px-2 py-0.5 rounded font-semibold text-[var(--court-muted)] hover:text-[var(--court-ink)]"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Per-Arena Coverage Strip */}
        {arenas.length > 0 ? (
          <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--court-line-soft)]">
            {arenas.map((arena) => {
              const redOnline = devices.some(
                (d) => d.arenaId === arena.arenaId && d.teamSide === 'RED' && d.online
              );
              const redAssigned = devices.some(
                (d) => d.arenaId === arena.arenaId && d.teamSide === 'RED'
              );
              const blueOnline = devices.some(
                (d) => d.arenaId === arena.arenaId && d.teamSide === 'BLUE' && d.online
              );
              const blueAssigned = devices.some(
                (d) => d.arenaId === arena.arenaId && d.teamSide === 'BLUE'
              );

              return (
                <div
                  key={arena.arenaId}
                  className="px-3 py-1.5 rounded-xl border border-[var(--court-line)] bg-[var(--court-control-bg)] flex items-center gap-2.5 text-xs"
                >
                  <span className="font-bold text-[var(--court-ink)]">Arena {arena.arenaId}</span>
                  <span
                    className="px-1.5 py-0.5 rounded font-bold text-[10px] tracking-wide"
                    style={
                      redOnline
                        ? { backgroundColor: 'var(--drone-red-solid)', color: '#FFFFFF' }
                        : redAssigned
                        ? { backgroundColor: 'var(--court-surface)', color: 'var(--drone-red-solid)', border: '1px solid var(--drone-red-solid)' }
                        : { backgroundColor: 'var(--court-surface)', color: 'var(--court-muted)' }
                    }
                    title={redOnline ? 'Red clicker online' : redAssigned ? 'Red clicker assigned (offline)' : 'No Red clicker assigned'}
                  >
                    RED {redOnline ? '✓' : redAssigned ? '!' : '—'}
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded font-bold text-[10px] tracking-wide"
                    style={
                      blueOnline
                        ? { backgroundColor: 'var(--drone-blue-solid)', color: '#FFFFFF' }
                        : blueAssigned
                        ? { backgroundColor: 'var(--court-surface)', color: 'var(--drone-blue-solid)', border: '1px solid var(--drone-blue-solid)' }
                        : { backgroundColor: 'var(--court-surface)', color: 'var(--court-muted)' }
                    }
                    title={blueOnline ? 'Blue clicker online' : blueAssigned ? 'Blue clicker assigned (offline)' : 'No Blue clicker assigned'}
                  >
                    BLUE {blueOnline ? '✓' : blueAssigned ? '!' : '—'}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="pt-3 border-t border-[var(--court-line-soft)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--court-muted)]">
            <span>No active arenas yet. Create at least one arena before assigning clickers.</span>
            {onAddArena && (
              <button
                type="button"
                onClick={onAddArena}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--drone-blue-solid)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add arena</span>
              </button>
            )}
          </div>
        )}

        {lowBatteryDevices.length > 0 && (
          <div className="px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 border border-[var(--signal-amber)] bg-[var(--court-control-bg)] text-[var(--court-ink)]">
            <BatteryWarning className="w-4 h-4 shrink-0" style={{ color: 'var(--drone-red-solid)' }} />
            <span>
              Low battery on {lowBatteryDevices.map((d) => `${d.label} (${d.batteryPercent}%)`).join(', ')}.
            </span>
          </div>
        )}

        {errorMessage && (
          <div className="px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 border border-[var(--drone-red-solid)] text-[var(--drone-red-solid)] bg-[var(--court-control-bg)]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </section>

      {/* Device List */}
      {devices.length === 0 ? (
        <div className="p-10 rounded-2xl bg-[var(--court-surface)] border border-[var(--court-line)] text-center flex flex-col items-center gap-2">
          <Radio className="w-8 h-8 text-[var(--court-muted)] opacity-60" />
          <p className="text-sm font-bold text-[var(--court-ink)]">No scorekeeper clickers connected yet</p>
          <p className="text-xs text-[var(--court-muted)] max-w-md">
            Power on a Wi-Fi clicker or run <code className="font-mono">bridge.py</code> for a USB Pico.
            New clickers appear here as Unassigned. Choose an arena and team to enable scoring.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {devices.map((device) => {
            const isUsb = device.deviceId.startsWith('USB-');
            const ConnectionIcon = isUsb ? Usb : device.online ? Wifi : WifiOff;
            const signal = getSignalInfo(device.rssi, device.online);
            const battery = getBatteryInfo(device.batteryPercent, device.batteryVoltage);
            const isBusy = busyDeviceId === device.deviceId;
            const isEditing = editingId === device.deviceId;

            return (
              <div
                key={device.deviceId}
                className="p-4 rounded-2xl bg-[var(--court-surface)] border border-[var(--court-line)] flex flex-wrap items-center justify-between gap-4 transition-opacity"
                style={{ opacity: device.online ? 1 : 0.72 }}
              >
                {/* Left: Status, Label, ID & Telemetry */}
                <div className="flex items-center gap-3 min-w-[230px]">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: device.online ? 'var(--signal-live)' : 'var(--court-muted)',
                    }}
                    title={device.online ? 'Online' : 'Offline'}
                  />

                  <div className="flex flex-col">
                    {isEditing ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingLabel}
                          onChange={(e) => setEditingLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveLabel(device.deviceId);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          maxLength={40}
                          className="px-2 py-0.5 text-sm font-bold rounded border border-[var(--court-line)] bg-[var(--court-control-bg)] text-[var(--court-ink)] w-40 select-text"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveLabel(device.deviceId)}
                          className="p-1 rounded bg-[var(--court-control-bg)] hover:bg-[var(--court-control-hover)] text-[var(--signal-live)]"
                          title="Save label"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="p-1 rounded bg-[var(--court-control-bg)] hover:bg-[var(--court-control-hover)] text-[var(--court-muted)]"
                          title="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-extrabold text-[var(--court-ink)]">
                          {device.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(device.deviceId);
                            setEditingLabel(device.label);
                          }}
                          className="p-1 rounded text-[var(--court-muted)] hover:text-[var(--court-ink)] transition-colors"
                          title="Rename clicker"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--court-muted)] mt-0.5">
                      <span className="font-mono font-semibold">ID {device.deviceId}</span>
                      {!isUsb && device.ipAddress && <span>· {device.ipAddress}</span>}
                      <span className="inline-flex items-center gap-1 font-semibold" style={{ color: signal.color }}>
                        <ConnectionIcon className="w-3 h-3" />
                        {isUsb ? `USB · ${signal.label}` : signal.label}
                      </span>
                      {battery && (
                        <span
                          className="inline-flex items-center gap-1 font-semibold"
                          style={{ color: battery.color }}
                          title={battery.title}
                        >
                          {battery.level === 'full' ? (
                            <BatteryFull className="w-3.5 h-3.5" />
                          ) : battery.level === 'medium' ? (
                            <BatteryMedium className="w-3.5 h-3.5" />
                          ) : battery.level === 'low' ? (
                            <BatteryLow className="w-3.5 h-3.5" />
                          ) : (
                            <BatteryWarning className="w-3.5 h-3.5" />
                          )}
                          {battery.label}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Arena Assignment, Side Toggle, Identify & Delete */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label={`Arena for ${device.label}`}
                    value={device.arenaId ?? ''}
                    disabled={isBusy}
                    onChange={(e) => handleAssignArena(device, e.target.value)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--court-control-bg)] border border-[var(--court-line)] text-xs font-semibold text-[var(--court-ink)]"
                  >
                    <option value="">Unassigned (Locked)</option>
                    {arenas.map((arena) => (
                      <option key={arena.arenaId} value={arena.arenaId}>
                        Arena {arena.arenaId} — {arena.arenaName}
                      </option>
                    ))}
                    {device.arenaId !== null && !arenas.some((a) => a.arenaId === device.arenaId) && (
                      <option value={device.arenaId}>Arena {device.arenaId}</option>
                    )}
                  </select>

                  <div className="inline-flex rounded-lg border border-[var(--court-line)] overflow-hidden">
                    <button
                      type="button"
                      disabled={isBusy || device.arenaId === null}
                      onClick={() => handleAssignSide(device, 'RED')}
                      className="px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-40"
                      style={
                        device.teamSide === 'RED'
                          ? { backgroundColor: 'var(--drone-red-solid)', color: '#FFFFFF' }
                          : { backgroundColor: 'var(--court-control-bg)', color: 'var(--court-muted)' }
                      }
                    >
                      RED
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || device.arenaId === null}
                      onClick={() => handleAssignSide(device, 'BLUE')}
                      className="px-3 py-1.5 text-xs font-bold border-l border-[var(--court-line)] transition-colors disabled:opacity-40"
                      style={
                        device.teamSide === 'BLUE'
                          ? { backgroundColor: 'var(--drone-blue-solid)', color: '#FFFFFF' }
                          : { backgroundColor: 'var(--court-control-bg)', color: 'var(--court-muted)' }
                      }
                    >
                      BLUE
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy || !device.online}
                    onClick={() => handleIdentify(device.deviceId)}
                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-40"
                    style={
                      device.identifying
                        ? {
                            backgroundColor: 'var(--signal-amber)',
                            borderColor: 'var(--signal-amber)',
                            color: '#111827',
                          }
                        : {
                            backgroundColor: 'var(--court-control-bg)',
                            borderColor: 'var(--court-line)',
                            color: 'var(--court-ink)',
                          }
                    }
                    title="Flash OLED and blink LED on this physical clicker for 6 seconds"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{device.identifying ? 'Blinking...' : 'Identify'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDelete(device.deviceId)}
                    className="p-1.5 rounded-lg bg-[var(--court-control-bg)] hover:bg-[var(--court-control-hover)] border border-[var(--court-line)] text-[var(--court-muted)] hover:text-[var(--drone-red-solid)] transition-colors"
                    title="Remove clicker from registry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
