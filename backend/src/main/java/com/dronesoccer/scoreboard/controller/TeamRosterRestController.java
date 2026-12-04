package com.dronesoccer.scoreboard.controller;

import com.dronesoccer.scoreboard.model.dto.TeamPlayerDTO;
import com.dronesoccer.scoreboard.service.TeamRosterService;
import com.dronesoccer.scoreboard.service.TeamRosterService.RosterImportResult;
import com.dronesoccer.scoreboard.service.TeamRosterService.RosterTeamInput;
import com.dronesoccer.scoreboard.service.TeamRosterService.SingleTeamBulkResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/teams")
@RequiredArgsConstructor
public class TeamRosterRestController {

    private final TeamRosterService rosterService;

    @GetMapping("/{teamId}/players")
    public ResponseEntity<List<TeamPlayerDTO>> getPlayers(@PathVariable Long teamId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rosterService.getPlayers(teamId));
    }

    @PostMapping("/{teamId}/players")
    public TeamPlayerDTO addPlayer(@PathVariable Long teamId, @Valid @RequestBody PlayerName request) {
        return rosterService.addPlayer(teamId, request.name());
    }

    @PostMapping("/{teamId}/players/bulk")
    public SingleTeamBulkResult bulkUpdatePlayers(@PathVariable Long teamId,
                                                  @Valid @RequestBody BulkPlayersRequest request) {
        return rosterService.bulkUpdatePlayers(teamId, request.names(), request.replaceExisting());
    }

    @PutMapping("/{teamId}/players/{playerId}")
    public TeamPlayerDTO renamePlayer(@PathVariable Long teamId, @PathVariable UUID playerId,
                                     @Valid @RequestBody PlayerName request) {
        return rosterService.renamePlayer(teamId, playerId, request.name());
    }

    @DeleteMapping("/{teamId}/players/{playerId}")
    public ResponseEntity<Void> removePlayer(@PathVariable Long teamId, @PathVariable UUID playerId) {
        rosterService.removePlayer(teamId, playerId);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/rosters/counts")
    public ResponseEntity<Map<Long, Long>> getPlayerCounts() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rosterService.getPlayerCountsByTeam());
    }

    @PostMapping("/rosters/import")
    public RosterImportResult importRosters(@Valid @RequestBody RosterImportRequest request) {
        List<RosterTeamInput> entries = request.teams().stream()
                .map(entry -> new RosterTeamInput(entry.teamName(), entry.players()))
                .toList();
        return rosterService.importRosters(entries, request.replaceExisting());
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> handleRosterError(ResponseStatusException error) {
        String reason = error.getReason() != null ? error.getReason() : "Roster request could not be completed.";
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("error", reason));
    }

    public record PlayerName(@NotBlank @Size(max = 120) String name) {
    }

    public record BulkPlayersRequest(
            @NotEmpty List<String> names,
            boolean replaceExisting
    ) {
    }

    public record RosterImportEntry(
            @NotBlank @Size(max = 255) String teamName,
            @NotNull List<String> players
    ) {
    }

    public record RosterImportRequest(
            @NotEmpty List<@Valid RosterImportEntry> teams,
            boolean replaceExisting
    ) {
    }
}
