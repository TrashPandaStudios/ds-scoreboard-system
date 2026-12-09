package com.dronesoccer.scoreboard.model.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceSyncResponse {
    private String deviceId;
    private String label;
    private Long arenaId;
    private String side;
    private boolean assigned;
    private int score;
    private int penalties;
    private String phase;
    private boolean identify;
}
