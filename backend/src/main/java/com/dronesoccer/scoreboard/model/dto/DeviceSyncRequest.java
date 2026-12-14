package com.dronesoccer.scoreboard.model.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceSyncRequest {
    private Integer rssi;
    private String ipAddress;
    private String firmwareVersion;
    private Integer batteryPercent;
    private Double batteryVoltage;
    private Long requestedArenaId;
    private String requestedSide;
}
