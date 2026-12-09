package com.dronesoccer.scoreboard.model.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Entity
@Table(name = "scorekeeper_devices")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ScorekeeperDevice {

    @Id
    @Column(length = 64, nullable = false)
    private String deviceId;

    @Column(length = 80, nullable = false)
    private String label;

    private Long arenaId;

    @Column(length = 16)
    private String teamSide; // "RED", "BLUE", or null when unassigned

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();

    @Builder.Default
    private LocalDateTime updatedAt = LocalDateTime.now();
}
