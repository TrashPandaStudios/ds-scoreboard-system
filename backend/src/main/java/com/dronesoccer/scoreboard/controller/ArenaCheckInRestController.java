package com.dronesoccer.scoreboard.controller;

import com.dronesoccer.scoreboard.engine.ArenaManagerService;
import com.dronesoccer.scoreboard.engine.ArenaMatchEngine;
import com.dronesoccer.scoreboard.model.dto.ArenaCheckInDTO;
import com.dronesoccer.scoreboard.model.dto.ArenaCheckInDTO.Side;
import com.dronesoccer.scoreboard.model.dto.TeamDTO;
import com.dronesoccer.scoreboard.model.dto.TeamPlayerDTO;
import com.dronesoccer.scoreboard.service.TeamRosterService;
import com.dronesoccer.scoreboard.service.TeamService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

@RestController
@RequestMapping("/api/arenas/{arenaId}/check-in")
@RequiredArgsConstructor
public class ArenaCheckInRestController {

    private static final int MAX_LINEUP_SIZE = 5;

    private final ArenaManagerService arenas;
    private final TeamRosterService rosters;
    private final TeamService teams;

    @GetMapping
    public ResponseEntity<CheckInView> getCheckIn(@PathVariable Long arenaId,
            @RequestParam(defaultValue = "true") boolean includeRosters) {
        if (arenaId == null || arenaId <= 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Arena not found.");
        }
        ArenaMatchEngine arena = arenas.findArena(arenaId);
        ArenaCheckInDTO match = arena != null ? arena.getCheckIn() : unloadedCheckIn(arenaId);
        boolean showRosters = includeRosters && match.canCheckIn();
        List<RosterTeamOption> availableTeams = includeRosters && match.matchToken() == null
                ? getAvailableRosterTeams()
                : List.of();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new CheckInView(
                match,
                showRosters ? rosters.getPlayersForTeam(match.red().name()) : List.of(),
                showRosters ? rosters.getPlayersForTeam(match.blue().name()) : List.of(),
                availableTeams));
    }

    @PostMapping("/match")
    public ResponseEntity<CheckInView> assignMatchTeams(@PathVariable Long arenaId,
                                                        @Valid @RequestBody MatchTeamsRequest request) {
        if (arenaId == null || arenaId <= 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Arena not found.");
        }
        if (request.redTeamId().equals(request.blueTeamId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Choose two different teams for Red and Blue.");
        }
        TeamDTO redTeam = teams.getTeamById(request.redTeamId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Selected Red team was not found in the roster."));
        TeamDTO blueTeam = teams.getTeamById(request.blueTeamId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Selected Blue team was not found in the roster."));

        ArenaCheckInDTO match = arenas.assignCheckInTeams(
                arenaId,
                redTeam.getName(),
                blueTeam.getName(),
                request.matchNumber());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new CheckInView(
                match,
                rosters.getPlayersForTeam(match.red().name()),
                rosters.getPlayersForTeam(match.blue().name()),
                List.of()));
    }

    @PostMapping("/{side}/players")
    @ResponseStatus(HttpStatus.CREATED)
    public TeamPlayerDTO addPlayer(@PathVariable Long arenaId, @PathVariable Side side,
                                   @Valid @RequestBody PlayerRequest request) {
        ArenaCheckInDTO match = requireCurrentMatch(requireArena(arenaId), request.matchToken());
        if (!match.canCheckIn()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Match check-in closes when the match starts.");
        }
        return rosters.addPlayerForTeam(match.team(side).name(), request.name());
    }

    @PutMapping("/{side}")
    public ArenaCheckInDTO checkInTeam(@PathVariable Long arenaId, @PathVariable Side side,
                                      @RequestBody CheckInRequest request) {
        ArenaMatchEngine arena = requireArena(arenaId);
        ArenaCheckInDTO match = requireCurrentMatch(arena, request.matchToken());
        List<UUID> requestedIds = request.playerIds();
        if (requestedIds == null || requestedIds.size() > MAX_LINEUP_SIZE) {
            throw invalidLineup();
        }
        List<TeamPlayerDTO> roster = rosters.getPlayersForTeam(match.team(side).name());
        if (requestedIds.isEmpty()) {
            if (request.strikerId() != null) {
                throw invalidLineup();
            }
            if (!roster.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT,
                        "This team has registered players. Select at least one flying player and a striker.");
            }
            return arena.checkInTeam(request.matchToken(), side, request.lineupVersion(), List.of(), null);
        }
        Set<UUID> playerIds = new HashSet<>(requestedIds);
        List<TeamPlayerDTO> players = roster.stream()
                .filter(player -> playerIds.contains(player.id()))
                .toList();
        if (players.size() != requestedIds.size()) {
            throw invalidLineup();
        }
        return arena.checkInTeam(request.matchToken(), side, request.lineupVersion(), players, request.strikerId());
    }

    @PutMapping("/{side}/striker")
    public ArenaCheckInDTO changeStriker(@PathVariable Long arenaId, @PathVariable Side side,
                                        @RequestBody StrikerRequest request) {
        return requireArena(arenaId).changeStriker(request.matchToken(), side, request.lineupVersion(),
                request.strikerId());
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> handleCheckInError(ResponseStatusException error) {
        String reason = error.getReason() != null ? error.getReason() : "Check-in request could not be completed.";
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("error", reason));
    }

    private ArenaMatchEngine requireArena(Long arenaId) {
        ArenaMatchEngine arena = arenas.findArena(arenaId);
        if (arena == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Arena not found.");
        }
        return arena;
    }

    private ArenaCheckInDTO unloadedCheckIn(Long arenaId) {
        return new ArenaCheckInDTO(
                "Arena " + arenaId,
                "TBD",
                null,
                false,
                false,
                new ArenaCheckInDTO.Team("TBD", null, null),
                new ArenaCheckInDTO.Team("TBD", null, null),
                null);
    }

    private List<RosterTeamOption> getAvailableRosterTeams() {
        Map<Long, Long> counts = rosters.getPlayerCountsByTeam();
        return teams.getAllTeams().stream()
                .filter(team -> team.getName() != null
                        && !team.getName().isBlank()
                        && !"TBD".equalsIgnoreCase(team.getName().strip()))
                .map(team -> new RosterTeamOption(
                        team.getId(),
                        team.getName(),
                        team.getLogoUrl(),
                        counts.getOrDefault(team.getId(), 0L)))
                .toList();
    }

    private ResponseStatusException invalidLineup() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose one to five different registered players from this team.");
    }

    private ArenaCheckInDTO requireCurrentMatch(ArenaMatchEngine arena, UUID token) {
        ArenaCheckInDTO match = arena.getCheckIn();
        if (match.matchToken() == null || !match.matchToken().equals(token)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The match or its teams changed. Review the current match.");
        }
        return match;
    }

    public record RosterTeamOption(Long id, String name, String logoUrl, long playerCount) {
    }

    public record CheckInView(ArenaCheckInDTO match, List<TeamPlayerDTO> redRoster, List<TeamPlayerDTO> blueRoster,
                              List<RosterTeamOption> availableTeams) {
    }

    public record MatchTeamsRequest(@NotNull Long redTeamId, @NotNull Long blueTeamId,
                                    @Size(max = 64) String matchNumber) {
    }

    public record CheckInRequest(UUID matchToken, UUID lineupVersion, List<UUID> playerIds, UUID strikerId) {
    }

    public record PlayerRequest(@NotNull UUID matchToken, @NotBlank @Size(max = 120) String name) {
    }

    public record StrikerRequest(UUID matchToken, UUID lineupVersion, UUID strikerId) {
    }
}
