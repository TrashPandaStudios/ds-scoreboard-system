package com.dronesoccer.scoreboard.controller;

import com.dronesoccer.scoreboard.model.dto.*;
import com.dronesoccer.scoreboard.service.ScorekeeperDeviceService;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/devices")
@RequiredArgsConstructor
public class ScorekeeperDeviceRestController {

    private final ScorekeeperDeviceService deviceService;

    @GetMapping
    public ResponseEntity<List<ScorekeeperDeviceDTO>> listDevices() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(deviceService.listDevices());
    }

    @PostMapping("/{deviceId}/sync")
    public ResponseEntity<DeviceSyncResponse> syncDevice(
            @PathVariable String deviceId,
            @RequestBody(required = false) DeviceSyncRequest request,
            HttpServletRequest httpRequest
    ) {
        String remoteIp = httpRequest != null ? httpRequest.getRemoteAddr() : null;
        DeviceSyncResponse response = deviceService.syncDevice(deviceId, request, remoteIp);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(response);
    }

    @PostMapping("/{deviceId}/command")
    public ResponseEntity<DeviceSyncResponse> executeCommand(
            @PathVariable String deviceId,
            @RequestBody DeviceCommandRequest request,
            HttpServletRequest httpRequest
    ) {
        String remoteIp = httpRequest != null ? httpRequest.getRemoteAddr() : null;
        DeviceSyncResponse response = deviceService.executeCommand(deviceId, request, remoteIp);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(response);
    }

    @PutMapping("/{deviceId}")
    public ResponseEntity<ScorekeeperDeviceDTO> updateDevice(
            @PathVariable String deviceId,
            @RequestBody DeviceUpdateRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(deviceService.updateDevice(deviceId, request));
    }

    @PostMapping("/{deviceId}/identify")
    public ResponseEntity<ScorekeeperDeviceDTO> identifyDevice(
            @PathVariable String deviceId,
            @RequestBody(required = false) Map<String, Object> body
    ) {
        Long durationMs = null;
        if (body != null && body.get("durationMs") instanceof Number num) {
            durationMs = num.longValue();
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(deviceService.triggerIdentify(deviceId, durationMs));
    }

    @DeleteMapping("/{deviceId}")
    public ResponseEntity<Map<String, Object>> deleteDevice(@PathVariable String deviceId) {
        boolean deleted = deviceService.deleteDevice(deviceId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(Map.of("deleted", deleted, "deviceId", deviceId));
    }

    @PostMapping("/unassign-all")
    public ResponseEntity<List<ScorekeeperDeviceDTO>> unassignAll() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(deviceService.unassignAll());
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleBadRequest(IllegalArgumentException ex) {
        return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
    }
}
