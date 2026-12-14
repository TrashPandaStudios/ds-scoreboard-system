package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.model.dto.ArenaCheckInDTO.Side;
import com.dronesoccer.scoreboard.model.dto.ScoreAudit;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO.Match;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO.Scorer;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO.Team;
import com.dronesoccer.scoreboard.repository.AuditLogEntryRepository;
import com.dronesoccer.scoreboard.repository.MatchRecordRepository;
import com.dronesoccer.scoreboard.repository.MatchRecordRepository.ScoringMatch;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class TopScorersService {
    private final MatchRecordRepository matches;
    private final AuditLogEntryRepository audit;
    private final TeamService teamService;
    private final ObjectMapper mapper;

    public TopScorersDTO getReport(String tournament) {
        var tournaments = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        var teams = new TreeMap<String, TeamStats>(String.CASE_INSENSITIVE_ORDER);
        for (var team : teamService.getAllTeams()) {
            if (isTeam(team.getName())) {
                teams.put(team.getName().strip(), new TeamStats(team.getName().strip(), team.getLogoUrl()));
            }
        }

        // Most events precede the database ID assignment at match end. Resolve each
        // event once, even when it has both the session key and the saved match ID.
        Map<String, ScoringMatch> byKey = new HashMap<>();
        Map<Long, ScoringMatch> byId = new HashMap<>();
        for (var match : matches.findScoringMatchesByStatusOrderByCreatedAtDescIdDesc("COMPLETED")) {
            String name = tournamentName(match);
            tournaments.add(name);
            if (tournament != null && !name.equalsIgnoreCase(tournament.strip())) continue;
            byId.put(match.id(), match);
            if (match.matchAuditKey() != null) byKey.put(match.matchAuditKey(), match);
            for (String team : List.of(match.teamRed().strip(), match.teamBlue().strip())) {
                if (isTeam(team)) teams.computeIfAbsent(team, key -> new TeamStats(key, null)).matchesPlayed++;
            }
        }

        if (!byId.isEmpty()) {
            for (var event : audit.findByEventTypeStartingWithAndPayloadJsonIsNotNullOrderByIdAsc("SCORE_")) {
                var match = byKey.getOrDefault(event.matchAuditKey(), byId.get(event.matchId()));
                if (match != null) applyCredits(teams, match, event.payloadJson());
            }
        }
        return new TopScorersDTO(List.copyOf(tournaments), teams.values().stream()
                .filter(team -> tournament == null || team.matchesPlayed > 0)
                .map(TeamStats::summary).toList());
    }

    private void applyCredits(Map<String, TeamStats> teams, ScoringMatch match, String payload) {
        ScoreAudit score;
        try {
            score = mapper.readValue(payload, ScoreAudit.class);
        } catch (JsonProcessingException ignored) {
            // Older or unreadable audit entries cannot establish player credit.
            return;
        }
        if (score == null || score.side() == null || score.strikerCredits() == null) return;
        String name = (score.side() == Side.RED ? match.teamRed() : match.teamBlue()).strip();
        var team = teams.get(name);
        if (team == null || score.team() == null || !name.equalsIgnoreCase(score.team().strip())) return;
        for (var credit : score.strikerCredits()) {
            if (credit == null || credit.playerId() == null || credit.playerName() == null || credit.playerName().isBlank()) continue;
            var player = team.players.computeIfAbsent(credit.playerId(), id -> new PlayerStats());
            player.name = credit.playerName();
            player.goals.merge(match, credit.goals(), Integer::sum);
        }
    }

    private static boolean isTeam(String name) {
        return name != null && !name.isBlank() && !"TBD".equalsIgnoreCase(name.strip());
    }

    private static String tournamentName(ScoringMatch match) {
        return match.tournamentName() == null ? "" : match.tournamentName().strip();
    }

    @RequiredArgsConstructor
    private static class TeamStats {
        final String name;
        final String logoUrl;
        int matchesPlayed;
        final Map<UUID, PlayerStats> players = new HashMap<>();

        Team summary() {
            int credited = 0;
            int highest = 0;
            List<Scorer> leaders = new ArrayList<>();
            for (var entry : players.entrySet()) {
                var player = entry.getValue();
                int total = player.goals.values().stream().filter(g -> g > 0).mapToInt(Integer::intValue).sum();
                credited += total;
                if (total == 0 || total < highest) continue;
                if (total > highest) leaders.clear();
                highest = total;
                leaders.add(new Scorer(entry.getKey(), player.name, total, player.scoringMatches(name)));
            }
            leaders.sort(Comparator.comparing(Scorer::playerName, String.CASE_INSENSITIVE_ORDER)
                    .thenComparing(Scorer::playerId));
            return new Team(name, logoUrl, matchesPlayed, credited, leaders);
        }
    }

    private static class PlayerStats {
        String name;
        final Map<ScoringMatch, Integer> goals = new HashMap<>();

        List<Match> scoringMatches(String team) {
            return goals.entrySet().stream().filter(entry -> entry.getValue() > 0)
                    .map(entry -> {
                        var match = entry.getKey();
                        String opponent = team.equalsIgnoreCase(match.teamRed().strip()) ? match.teamBlue() : match.teamRed();
                        return new Match(match.id(), match.matchNumber(), match.arenaId(), tournamentName(match),
                                match.createdAt(), opponent, entry.getValue());
                    })
                    .sorted(Comparator.comparing(Match::playedAt, Comparator.nullsLast(Comparator.reverseOrder()))
                            .thenComparing(Match::matchId, Comparator.reverseOrder()))
                    .toList();
        }
    }
}
