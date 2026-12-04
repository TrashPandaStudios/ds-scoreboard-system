package com.dronesoccer.scoreboard.model.entity;

import jakarta.persistence.*;
import lombok.Getter;

@Entity
@Table(name = "tournament_attendance", indexes = @Index(columnList = "event_id"))
@Getter
public class TournamentAttendance {
    @Id
    @Column(name = "check_in_key")
    private String checkInKey;

    @Column(name = "event_id", nullable = false)
    private long eventId;

    @Column(name = "team_id", nullable = false)
    private long teamId;

    @Column(nullable = false)
    private String revision;

    @Column(name = "player_ids", nullable = false, columnDefinition = "TEXT")
    private String playerIds;
}
