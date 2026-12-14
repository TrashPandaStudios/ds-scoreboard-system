package com.dronesoccer.scoreboard.model.entity;

import jakarta.persistence.*;
import lombok.*;

import java.util.*;
import java.time.Instant;

@Entity
@Table(name = "tournament_brackets")
@Getter
@Setter
public class TournamentBracket {
    public enum Format { SINGLE, DOUBLE, ROUND_ROBIN }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Version
    private long version;
    private Instant updatedAt;
    private String name;
    @Enumerated(EnumType.STRING)
    private Format format;
    private int poolCount;
    private int advancePerPool;
    private boolean published;

    // Team names are snapshots, just like the queue and match history.
    @ElementCollection
    @CollectionTable(name = "bracket_seeds")
    @OrderColumn(name = "seed_index")
    @Column(name = "team_name")
    private List<String> teams = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "bracket_results")
    @MapKeyColumn(name = "match_key")
    private Map<String, Result> results = new HashMap<>();

    @Embeddable
    @Data @NoArgsConstructor @AllArgsConstructor
    public static class Result {
        private int redSeed;
        private int blueSeed;
        private int redSets;
        private int blueSets;
        private Long arenaId;
        private boolean manual;
    }
}
