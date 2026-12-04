package com.dronesoccer.scoreboard.controller;

import com.dronesoccer.scoreboard.service.TournamentAttendanceService;
import com.dronesoccer.scoreboard.service.TournamentAttendanceService.CheckIn;
import com.dronesoccer.scoreboard.service.TournamentAttendanceService.Event;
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

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/tournament/check-in/events")
@RequiredArgsConstructor
public class TournamentAttendanceRestController {
    private final TournamentAttendanceService attendance;

    @GetMapping
    public ResponseEntity<List<Event>> getEvents() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(attendance.getEvents());
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Event startEvent(@Valid @RequestBody EventName request) {
        return attendance.startEvent(request.name());
    }

    @GetMapping("/{eventId}/teams")
    public ResponseEntity<List<CheckIn>> getAttendance(@PathVariable long eventId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(attendance.getAttendance(eventId));
    }

    @PutMapping("/{eventId}/teams/{teamId}")
    public CheckIn checkIn(@PathVariable long eventId, @PathVariable long teamId, @Valid @RequestBody CheckInRequest request) {
        return attendance.checkIn(eventId, teamId, request.revision(), request.playerIds());
    }

    @DeleteMapping("/{eventId}/teams/{teamId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void undo(@PathVariable long eventId, @PathVariable long teamId, @RequestParam UUID revision) {
        attendance.undo(eventId, teamId, revision);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> handleAttendanceError(ResponseStatusException error) {
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("error", error.getReason()));
    }

    public record EventName(@NotBlank @Size(max = 120) String name) {}
    public record CheckInRequest(UUID revision, @NotNull List<UUID> playerIds) {}
}
