package com.dronesoccer.scoreboard.model.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "tournament_check_in_events")
@Getter
@NoArgsConstructor
public class TournamentCheckInEvent {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String name;

    public TournamentCheckInEvent(String name) {
        this.name = name;
    }
}
