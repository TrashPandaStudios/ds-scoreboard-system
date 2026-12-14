package com.dronesoccer.scoreboard.model.dto;

import com.dronesoccer.scoreboard.model.dto.ArenaCheckInDTO.Side;

import java.util.List;
import java.util.UUID;

/** Persisted goal changes. Corrections carry negative credits for the original strikers. */
public record ScoreAudit(int setNumber, Side side, String team, int previousScore, int score,
                         List<StrikerCredit> strikerCredits) {
    public record StrikerCredit(UUID playerId, String playerName, int goals) {}
}
