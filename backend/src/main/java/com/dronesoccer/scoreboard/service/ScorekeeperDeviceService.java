package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.engine.ArenaManagerService;
import com.dronesoccer.scoreboard.engine.ArenaMatchEngine;
import com.dronesoccer.scoreboard.model.dto.*;
import com.dronesoccer.scoreboard.model.entity.ScorekeeperDevice;
import com.dronesoccer.scoreboard.repository.ScorekeeperDeviceRepository;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class ScorekeeperDeviceService {

    public static final long ONLINE_THRESHOLD_MS = 5_000L;
    public static final long DEFAULT_IDENTIFY_DURATION_MS = 6_000L;

    private final ScorekeeperDeviceRepository deviceRepository;
    private final ArenaManagerService arenaManagerService;

    private final Map<String, ScorekeeperDevice> deviceCache = new ConcurrentHashMap<>();
    private final Map<String, RuntimeTelemetry> telemetryMap = new ConcurrentHashMap<>();

    private static final class RuntimeTelemetry {
        volatile long lastSeenEpochMs;
        volatile Integer rssi;
        volatile Integer batteryPercent;
        volatile Double batteryVoltage;
        volatile String ipAddress;
        volatile String firmwareVersion;
        volatile long identifyUntilEpochMs;
    }

    @PostConstruct
    public void loadExistingDevices() {
        for (ScorekeeperDevice device : deviceRepository.findAll()) {
            deviceCache.put(device.getDeviceId(), device);
        }
        if (!deviceCache.isEmpty()) {
            log.info("Loaded {} registered scorekeeper device(s) from database.", deviceCache.size());
        }
    }

    public DeviceSyncResponse syncDevice(String rawDeviceId, DeviceSyncRequest request, String remoteIp) {
        String deviceId = normalizeDeviceId(rawDeviceId);
        long now = System.currentTimeMillis();

        ScorekeeperDevice device = getOrRegisterDevice(deviceId);
        updateTelemetry(deviceId, request, remoteIp, now);

        // Optional local CONFIG-button override pushed by the handheld
        if (request != null && (request.getRequestedArenaId() != null || hasText(request.getRequestedSide()))) {
            String normalizedSide = normalizeSide(request.getRequestedSide());
            Long targetArenaId = request.getRequestedArenaId() != null ? request.getRequestedArenaId() : device.getArenaId();
            if (targetArenaId != null && normalizedSide != null) {
                synchronized (this) {
                    device.setArenaId(targetArenaId);
                    device.setTeamSide(normalizedSide);
                    device.setUpdatedAt(LocalDateTime.now());
                    deviceRepository.save(device);
                }
            }
        }

        return buildSyncResponse(device, now);
    }

    public DeviceSyncResponse executeCommand(String rawDeviceId, DeviceCommandRequest request, String remoteIp) {
        String deviceId = normalizeDeviceId(rawDeviceId);
        long now = System.currentTimeMillis();

        ScorekeeperDevice device = getOrRegisterDevice(deviceId);
        updateTelemetry(deviceId, null, remoteIp, now);

        if (request == null || !hasText(request.getAction())) {
            throw new IllegalArgumentException("Device command action is required.");
        }

        Long arenaId = device.getArenaId();
        String side = device.getTeamSide();
        if (arenaId == null || side == null) {
            log.debug("Ignoring command '{}' from unassigned device {}", request.getAction(), deviceId);
            return buildSyncResponse(device, now);
        }

        ArenaMatchEngine engine = arenaManagerService.findArena(arenaId);
        if (engine == null) {
            log.warn("Device {} is assigned to non-existent Arena {}", deviceId, arenaId);
            return buildSyncResponse(device, now);
        }

        MatchControlCommand.CommandType commandType = mapActionToCommand(request.getAction(), side);
        MatchControlCommand cmd = MatchControlCommand.builder()
                .type(commandType)
                .arenaId(arenaId)
                .commandId(hasText(request.getCommandId()) ? request.getCommandId().trim() : null)
                .build();

        arenaManagerService.processCommand(arenaId, cmd);
        return buildSyncResponse(device, now);
    }

    public List<ScorekeeperDeviceDTO> listDevices() {
        long now = System.currentTimeMillis();
        return deviceCache.values().stream()
                .map(device -> toDTO(device, now))
                .sorted(Comparator
                        .comparing((ScorekeeperDeviceDTO d) -> d.getArenaId() == null ? Long.MAX_VALUE : d.getArenaId())
                        .thenComparing(d -> sideSortKey(d.getTeamSide()))
                        .thenComparing(ScorekeeperDeviceDTO::getLabel, String.CASE_INSENSITIVE_ORDER)
                        .thenComparing(ScorekeeperDeviceDTO::getDeviceId))
                .toList();
    }

    public synchronized ScorekeeperDeviceDTO updateDevice(String rawDeviceId, DeviceUpdateRequest request) {
        String deviceId = normalizeDeviceId(rawDeviceId);
        ScorekeeperDevice device = deviceCache.get(deviceId);
        if (device == null) {
            device = deviceRepository.findById(deviceId)
                    .orElseThrow(() -> new IllegalArgumentException("Device not found: " + deviceId));
            deviceCache.put(deviceId, device);
        }

        if (request != null) {
            if (request.getLabel() != null) {
                String trimmed = request.getLabel().trim();
                if (!trimmed.isEmpty()) {
                    device.setLabel(trimmed.length() > 80 ? trimmed.substring(0, 80) : trimmed);
                }
            }

            if (Boolean.TRUE.equals(request.getClearAssignment())) {
                device.setArenaId(null);
                device.setTeamSide(null);
            } else {
                if (request.getArenaId() != null) {
                    if (request.getArenaId() <= 0) {
                        device.setArenaId(null);
                        device.setTeamSide(null);
                    } else {
                        device.setArenaId(request.getArenaId());
                    }
                }
                if (request.getTeamSide() != null) {
                    device.setTeamSide(normalizeSide(request.getTeamSide()));
                }
            }

            device.setUpdatedAt(LocalDateTime.now());
            deviceRepository.save(device);
        }

        return toDTO(device, System.currentTimeMillis());
    }

    public ScorekeeperDeviceDTO triggerIdentify(String rawDeviceId, Long durationMs) {
        String deviceId = normalizeDeviceId(rawDeviceId);
        ScorekeeperDevice device = deviceCache.get(deviceId);
        if (device == null) {
            throw new IllegalArgumentException("Device not found: " + deviceId);
        }
        long dur = (durationMs != null && durationMs > 0)
                ? Math.min(durationMs, 30_000L)
                : DEFAULT_IDENTIFY_DURATION_MS;
        long now = System.currentTimeMillis();
        RuntimeTelemetry rt = telemetryMap.computeIfAbsent(deviceId, k -> new RuntimeTelemetry());
        rt.identifyUntilEpochMs = now + dur;
        return toDTO(device, now);
    }

    public synchronized boolean deleteDevice(String rawDeviceId) {
        String deviceId = normalizeDeviceId(rawDeviceId);
        ScorekeeperDevice removed = deviceCache.remove(deviceId);
        telemetryMap.remove(deviceId);
        if (deviceRepository.existsById(deviceId)) {
            deviceRepository.deleteById(deviceId);
            return true;
        }
        return removed != null;
    }

    public synchronized List<ScorekeeperDeviceDTO> unassignAll() {
        LocalDateTime nowTime = LocalDateTime.now();
        for (ScorekeeperDevice device : deviceCache.values()) {
            if (device.getArenaId() != null || device.getTeamSide() != null) {
                device.setArenaId(null);
                device.setTeamSide(null);
                device.setUpdatedAt(nowTime);
                deviceRepository.save(device);
            }
        }
        return listDevices();
    }

    private ScorekeeperDevice getOrRegisterDevice(String deviceId) {
        ScorekeeperDevice existing = deviceCache.get(deviceId);
        if (existing != null) {
            return existing;
        }
        synchronized (this) {
            existing = deviceCache.get(deviceId);
            if (existing != null) {
                return existing;
            }
            ScorekeeperDevice fromDb = deviceRepository.findById(deviceId).orElse(null);
            if (fromDb != null) {
                deviceCache.put(deviceId, fromDb);
                return fromDb;
            }
            String shortTag = deviceId.length() > 4 ? deviceId.substring(deviceId.length() - 4) : deviceId;
            ScorekeeperDevice created = ScorekeeperDevice.builder()
                    .deviceId(deviceId)
                    .label("Clicker " + shortTag)
                    .arenaId(null)
                    .teamSide(null)
                    .createdAt(LocalDateTime.now())
                    .updatedAt(LocalDateTime.now())
                    .build();
            deviceRepository.save(created);
            deviceCache.put(deviceId, created);
            log.info("Auto-registered new scorekeeper clicker [ID: {}, Label: '{}']", deviceId, created.getLabel());
            return created;
        }
    }

    private void updateTelemetry(String deviceId, DeviceSyncRequest request, String remoteIp, long now) {
        RuntimeTelemetry rt = telemetryMap.computeIfAbsent(deviceId, k -> new RuntimeTelemetry());
        rt.lastSeenEpochMs = now;
        if (request != null) {
            if (request.getRssi() != null) {
                rt.rssi = request.getRssi();
            }
            if (request.getBatteryPercent() != null) {
                rt.batteryPercent = Math.max(0, Math.min(100, request.getBatteryPercent()));
            }
            if (request.getBatteryVoltage() != null && request.getBatteryVoltage() >= 0.0) {
                rt.batteryVoltage = Math.round(request.getBatteryVoltage() * 100.0) / 100.0;
            }
            if (hasText(request.getFirmwareVersion())) {
                rt.firmwareVersion = request.getFirmwareVersion().trim();
            }
            if (hasText(request.getIpAddress())) {
                rt.ipAddress = request.getIpAddress().trim();
            }
        }
        if (hasText(remoteIp) && !hasText(rt.ipAddress)) {
            rt.ipAddress = remoteIp.trim();
        }
    }

    private DeviceSyncResponse buildSyncResponse(ScorekeeperDevice device, long now) {
        RuntimeTelemetry rt = telemetryMap.get(device.getDeviceId());
        boolean identify = rt != null && rt.identifyUntilEpochMs > now;

        Long arenaId = device.getArenaId();
        String side = device.getTeamSide();
        boolean assigned = arenaId != null && side != null;

        int score = 0;
        int penalties = 0;
        String phase = "UNASSIGNED";

        if (assigned) {
            ArenaMatchEngine engine = arenaManagerService.findArena(arenaId);
            if (engine != null) {
                ArenaStateDTO state = engine.toDTO();
                if ("RED".equals(side)) {
                    score = state.getRedScore();
                    penalties = state.getRedPenalties();
                } else {
                    score = state.getBlueScore();
                    penalties = state.getBluePenalties();
                }
                phase = state.getPhase() != null ? state.getPhase().name() : "IDLE";
            } else {
                phase = "NO_ARENA";
            }
        }

        return DeviceSyncResponse.builder()
                .deviceId(device.getDeviceId())
                .label(device.getLabel())
                .arenaId(arenaId)
                .side(side)
                .assigned(assigned)
                .score(score)
                .penalties(penalties)
                .phase(phase)
                .identify(identify)
                .build();
    }

    private ScorekeeperDeviceDTO toDTO(ScorekeeperDevice device, long now) {
        RuntimeTelemetry rt = telemetryMap.get(device.getDeviceId());
        boolean online = rt != null && rt.lastSeenEpochMs > 0 && (now - rt.lastSeenEpochMs) <= ONLINE_THRESHOLD_MS;
        boolean identifying = rt != null && rt.identifyUntilEpochMs > now;

        String arenaName = null;
        if (device.getArenaId() != null) {
            ArenaMatchEngine engine = arenaManagerService.findArena(device.getArenaId());
            arenaName = engine != null ? engine.getArenaName() : ("Arena " + device.getArenaId());
        }

        return ScorekeeperDeviceDTO.builder()
                .deviceId(device.getDeviceId())
                .label(device.getLabel())
                .arenaId(device.getArenaId())
                .arenaName(arenaName)
                .teamSide(device.getTeamSide())
                .online(online)
                .rssi(rt != null ? rt.rssi : null)
                .batteryPercent(rt != null ? rt.batteryPercent : null)
                .batteryVoltage(rt != null ? rt.batteryVoltage : null)
                .ipAddress(rt != null ? rt.ipAddress : null)
                .firmwareVersion(rt != null ? rt.firmwareVersion : null)
                .lastSeenEpochMs(rt != null && rt.lastSeenEpochMs > 0 ? rt.lastSeenEpochMs : null)
                .identifying(identifying)
                .build();
    }

    private static MatchControlCommand.CommandType mapActionToCommand(String rawAction, String side) {
        String action = rawAction.trim().toUpperCase(Locale.ROOT);
        boolean isRed = "RED".equals(side);
        return switch (action) {
            case "SCORE_PLUS" -> isRed ? MatchControlCommand.CommandType.ADD_RED_SCORE : MatchControlCommand.CommandType.ADD_BLUE_SCORE;
            case "SCORE_MINUS" -> isRed ? MatchControlCommand.CommandType.SUB_RED_SCORE : MatchControlCommand.CommandType.SUB_BLUE_SCORE;
            case "PEN_PLUS" -> isRed ? MatchControlCommand.CommandType.ADD_RED_PENALTY : MatchControlCommand.CommandType.ADD_BLUE_PENALTY;
            case "PEN_MINUS" -> isRed ? MatchControlCommand.CommandType.SUB_RED_PENALTY : MatchControlCommand.CommandType.SUB_BLUE_PENALTY;
            default -> throw new IllegalArgumentException("Unsupported device action: " + rawAction);
        };
    }

    private static String normalizeDeviceId(String raw) {
        if (!hasText(raw)) {
            throw new IllegalArgumentException("Device ID is required.");
        }
        String cleaned = raw.trim().toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9_-]", "");
        if (cleaned.isEmpty()) {
            throw new IllegalArgumentException("Device ID contains no valid characters.");
        }
        return cleaned.length() > 64 ? cleaned.substring(0, 64) : cleaned;
    }

    private static String normalizeSide(String raw) {
        if (!hasText(raw)) {
            return null;
        }
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        if ("RED".equals(upper) || "BLUE".equals(upper)) {
            return upper;
        }
        throw new IllegalArgumentException("Team side must be RED or BLUE.");
    }

    private static int sideSortKey(String side) {
        if ("RED".equals(side)) return 0;
        if ("BLUE".equals(side)) return 1;
        return 2;
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }
}
