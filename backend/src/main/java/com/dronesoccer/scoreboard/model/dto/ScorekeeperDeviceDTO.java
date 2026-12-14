package com.dronesoccer.scoreboard.model.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ScorekeeperDeviceDTO {
    private String deviceId;
    private String label;
    private Long arenaId;
    private String arenaName;
    private String teamSide;
    private boolean online;
    private Integer rssi;
    private Integer batteryPercent;
    private Double batteryVoltage;
    private String ipAddress;
    private String firmwareVersion;
    private Long lastSeenEpochMs;
    private boolean identifying;
}
