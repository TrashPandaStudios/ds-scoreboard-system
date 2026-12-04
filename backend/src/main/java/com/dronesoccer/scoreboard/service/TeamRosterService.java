package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.model.dto.TeamPlayerDTO;
import com.dronesoccer.scoreboard.model.entity.Team;
import com.dronesoccer.scoreboard.model.entity.TeamPlayer;
import com.dronesoccer.scoreboard.repository.TeamPlayerRepository;
import com.dronesoccer.scoreboard.repository.TeamRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class TeamRosterService {

    public static final int MAX_TEAM_NAME_LENGTH = 255;
    public static final int MAX_PLAYER_NAME_LENGTH = 120;

    private final TeamPlayerRepository players;
    private final TeamRepository teams;
    private final TeamService teamService;

    public record RosterTeamInput(String teamName, List<String> players) {}

    public record TeamImportSummary(
            Long teamId,
            String teamName,
            boolean created,
            int addedCount,
            int skippedCount,
            int removedCount,
            int totalPlayers
    ) {}

    public record RosterImportResult(
            int teamsProcessed,
            int teamsCreated,
            int playersAdded,
            int playersSkipped,
            int playersRemoved,
            List<TeamImportSummary> teams
    ) {}

    public record SingleTeamBulkResult(
            Long teamId,
            String teamName,
            int addedCount,
            int skippedCount,
            int removedCount,
            List<TeamPlayerDTO> players
    ) {}

    @Transactional(readOnly = true)
    public List<TeamPlayerDTO> getPlayers(Long teamId) {
        requireTeam(teamId);
        return players.findByTeamIdOrderByNameAscIdAsc(teamId).stream().map(this::toDTO).toList();
    }

    @Transactional(readOnly = true)
    public Map<Long, Long> getPlayerCountsByTeam() {
        Map<Long, Long> counts = new HashMap<>();
        for (Object[] row : players.countPlayersGroupedByTeam()) {
            counts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
        }
        return counts;
    }

    public List<TeamPlayerDTO> getPlayersForTeam(String teamName) {
        return players.findByTeamNameIgnoreCaseOrderByNameAscIdAsc(teamName.trim()).stream().map(this::toDTO).toList();
    }

    @Transactional
    public TeamPlayerDTO addPlayer(Long teamId, String name) {
        return addPlayer(requireTeam(teamId), name);
    }

    @Transactional
    public TeamPlayerDTO addPlayerForTeam(String teamName, String name) {
        return addPlayer(teamService.autoProvisionTeam(teamName), name);
    }

    private TeamPlayerDTO addPlayer(Team team, String name) {
        return toDTO(players.save(new TeamPlayer(team, name.strip())));
    }

    @Transactional
    public SingleTeamBulkResult bulkUpdatePlayers(Long teamId, List<String> rawNames, boolean replaceExisting) {
        Team team = requireTeam(teamId);
        CleanedNames cleaned = cleanPlayerNames(rawNames, team.getName());
        if (cleaned.names().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide at least one player name.");
        }

        RosterMutation mutation = applyRosterToTeam(team, cleaned, replaceExisting);
        players.flush();
        List<TeamPlayerDTO> updatedPlayers = players.findByTeamIdOrderByNameAscIdAsc(teamId).stream()
                .map(this::toDTO)
                .toList();

        return new SingleTeamBulkResult(
                team.getId(),
                team.getName(),
                mutation.addedCount(),
                mutation.skippedCount(),
                mutation.removedCount(),
                updatedPlayers
        );
    }

    @Transactional
    public RosterImportResult importRosters(List<RosterTeamInput> entries, boolean replaceExisting) {
        if (entries == null || entries.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide at least one team to import.");
        }

        Map<String, ConsolidatedTeam> consolidated = new LinkedHashMap<>();
        for (RosterTeamInput entry : entries) {
            if (entry == null || entry.teamName() == null || entry.teamName().isBlank()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Every imported row must include a team name.");
            }
            String teamName = entry.teamName().strip();
            if (teamName.length() > MAX_TEAM_NAME_LENGTH) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Team name exceeds " + MAX_TEAM_NAME_LENGTH + " characters: " + teamName.substring(0, 40) + "..."
                );
            }
            String key = normalize(teamName);
            ConsolidatedTeam bucket = consolidated.computeIfAbsent(key, ignored -> new ConsolidatedTeam(teamName));
            if (entry.players() != null) {
                bucket.rawPlayers().addAll(entry.players());
            }
        }

        List<TeamImportSummary> summaries = new ArrayList<>();
        int teamsCreated = 0;
        int totalAdded = 0;
        int totalSkipped = 0;
        int totalRemoved = 0;

        for (ConsolidatedTeam bucket : consolidated.values()) {
            CleanedNames cleaned = cleanPlayerNames(bucket.rawPlayers(), bucket.teamName());
            if (cleaned.names().isEmpty()) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Team \"" + bucket.teamName() + "\" has no player names to import."
                );
            }

            Optional<Team> existingTeam = teams.findByNameIgnoreCase(bucket.teamName());
            boolean created = existingTeam.isEmpty();
            Team team = existingTeam.orElseGet(() -> teamService.autoProvisionTeam(bucket.teamName()));
            if (created) {
                teamsCreated++;
            }

            RosterMutation mutation = applyRosterToTeam(team, cleaned, replaceExisting);
            totalAdded += mutation.addedCount();
            totalSkipped += mutation.skippedCount();
            totalRemoved += mutation.removedCount();

            summaries.add(new TeamImportSummary(
                    team.getId(),
                    team.getName(),
                    created,
                    mutation.addedCount(),
                    mutation.skippedCount(),
                    mutation.removedCount(),
                    mutation.totalPlayers()
            ));
        }

        players.flush();
        return new RosterImportResult(
                summaries.size(),
                teamsCreated,
                totalAdded,
                totalSkipped,
                totalRemoved,
                summaries
        );
    }

    @Transactional
    public TeamPlayerDTO renamePlayer(Long teamId, UUID playerId, String name) {
        TeamPlayer player = requirePlayer(teamId, playerId);
        player.setName(name.strip());
        return toDTO(player);
    }

    @Transactional
    public void removePlayer(Long teamId, UUID playerId) {
        players.delete(requirePlayer(teamId, playerId));
    }

    private RosterMutation applyRosterToTeam(Team team, CleanedNames cleaned, boolean replaceExisting) {
        List<TeamPlayer> existing = players.findByTeamIdOrderByNameAscIdAsc(team.getId());
        Map<String, Deque<TeamPlayer>> existingByName = new HashMap<>();
        for (TeamPlayer player : existing) {
            existingByName.computeIfAbsent(normalize(player.getName()), ignored -> new ArrayDeque<>()).add(player);
        }

        int addedCount = 0;
        int skippedCount = cleaned.duplicateInputs();
        int removedCount = 0;
        List<TeamPlayer> toSave = new ArrayList<>();

        if (!replaceExisting) {
            for (String incomingName : cleaned.names()) {
                String key = normalize(incomingName);
                if (existingByName.containsKey(key)) {
                    skippedCount++;
                } else {
                    TeamPlayer created = new TeamPlayer(team, incomingName);
                    toSave.add(created);
                    existingByName.computeIfAbsent(key, ignored -> new ArrayDeque<>()).add(created);
                    addedCount++;
                }
            }
            if (!toSave.isEmpty()) {
                players.saveAll(toSave);
            }
            return new RosterMutation(addedCount, skippedCount, 0, existing.size() + addedCount);
        }

        List<TeamPlayer> kept = new ArrayList<>();
        for (String incomingName : cleaned.names()) {
            String key = normalize(incomingName);
            Deque<TeamPlayer> matches = existingByName.get(key);
            if (matches != null && !matches.isEmpty()) {
                TeamPlayer retained = matches.pollFirst();
                if (!retained.getName().equals(incomingName)) {
                    retained.setName(incomingName);
                    toSave.add(retained);
                }
                kept.add(retained);
                skippedCount++;
            } else {
                TeamPlayer created = new TeamPlayer(team, incomingName);
                toSave.add(created);
                kept.add(created);
                addedCount++;
            }
        }

        List<TeamPlayer> toRemove = new ArrayList<>();
        for (Deque<TeamPlayer> remaining : existingByName.values()) {
            toRemove.addAll(remaining);
        }
        if (!toRemove.isEmpty()) {
            players.deleteAll(toRemove);
            removedCount = toRemove.size();
        }
        if (!toSave.isEmpty()) {
            players.saveAll(toSave);
        }

        return new RosterMutation(addedCount, skippedCount, removedCount, kept.size());
    }

    private CleanedNames cleanPlayerNames(List<String> rawNames, String teamName) {
        if (rawNames == null) {
            return new CleanedNames(List.of(), 0);
        }
        Map<String, String> unique = new LinkedHashMap<>();
        int duplicateInputs = 0;
        for (String raw : rawNames) {
            if (raw == null) {
                continue;
            }
            String stripped = raw.strip();
            if (stripped.isEmpty()) {
                continue;
            }
            if (stripped.length() > MAX_PLAYER_NAME_LENGTH) {
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST,
                        "Player name for \"" + teamName + "\" exceeds " + MAX_PLAYER_NAME_LENGTH + " characters."
                );
            }
            String key = normalize(stripped);
            if (unique.containsKey(key)) {
                duplicateInputs++;
            } else {
                unique.put(key, stripped);
            }
        }
        return new CleanedNames(new ArrayList<>(unique.values()), duplicateInputs);
    }

    private String normalize(String value) {
        return value.strip().toLowerCase(Locale.ROOT);
    }

    private Team requireTeam(Long teamId) {
        return teams.findById(teamId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Team not found."));
    }

    private TeamPlayer requirePlayer(Long teamId, UUID playerId) {
        return players.findByIdAndTeamId(playerId, teamId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Player not found on this team."));
    }

    private TeamPlayerDTO toDTO(TeamPlayer player) {
        return new TeamPlayerDTO(player.getId(), player.getName());
    }

    private record CleanedNames(List<String> names, int duplicateInputs) {}
    private record RosterMutation(int addedCount, int skippedCount, int removedCount, int totalPlayers) {}
    private record ConsolidatedTeam(String teamName, List<String> rawPlayers) {
        ConsolidatedTeam(String teamName) {
            this(teamName, new ArrayList<>());
        }
    }
}
