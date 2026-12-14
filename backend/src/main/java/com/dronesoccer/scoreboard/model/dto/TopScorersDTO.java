package com.dronesoccer.scoreboard.model.dto;

import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

public record TopScorersDTO(List<String> tournaments, List<Team> teams) {
    public record Team(String name, String logoUrl, int matchesPlayed, int creditedGoals, List<Scorer> leaders) {}

    public record Scorer(UUID playerId, String playerName, int goals, List<Match> matches) {}

    public record Match(Long matchId, String matchNumber, Long arenaId, String tournamentName,
                        LocalDateTime playedAt, String opponent, int goals) {}
}
