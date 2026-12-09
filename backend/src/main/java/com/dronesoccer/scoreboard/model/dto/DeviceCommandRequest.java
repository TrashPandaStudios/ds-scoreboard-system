package com.dronesoccer.scoreboard.model.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class DeviceCommandRequest {
    private String action;    // SCORE_PLUS, SCORE_MINUS, PEN_PLUS, PEN_MINUS
    private String commandId;
}
