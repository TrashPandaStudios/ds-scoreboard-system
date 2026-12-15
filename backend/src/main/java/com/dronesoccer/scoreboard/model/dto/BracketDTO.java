package com.dronesoccer.scoreboard.model.dto;

import com.dronesoccer.scoreboard.model.entity.TournamentBracket.Format;

import java.time.LocalDateTime;
import java.util.List;

public record BracketDTO(Long id, long version, String name, Format format, int poolCount, int advancePerPool,
                         boolean published, List<String> teams, List<Round> rounds, List<Standing> standings,
                         List<Pool> pools, Integer champion) {
    public record Settings(Long version, String name, Format format, int poolCount, int advancePerPool,
                           boolean published, List<String> teams) {}
    public record Schedule(long version, long arenaId, LocalDateTime scheduledTime) {}
    public record Load(long version, long arenaId, String matchSessionId) {}
    public record Score(long version, Integer redSets, Integer blueSets) {}

    public record Round(String section, String label, List<Match> matches) {}
    public enum Status { WAITING, BYE, READY, QUEUED, COMPLETE, TIED }
    public record Side(Integer seed, String source) {}
    public record Match(String key, Side red, Side blue, Status status, Integer redSets, Integer blueSets,
                        Integer winner, Long arenaId, LocalDateTime scheduledTime, boolean manual) {}
    public record Standing(int seed, Integer place, String stage, int wins, int losses, int draws,
                           int setsWon, int setsLost) {}
    public record Pool(String name, List<Standing> standings) {}
}
