package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.model.dto.TeamPlayerDTO;
import com.dronesoccer.scoreboard.model.entity.TournamentAttendance;
import com.dronesoccer.scoreboard.model.entity.TournamentCheckInEvent;
import com.dronesoccer.scoreboard.repository.TournamentAttendanceRepository;
import com.dronesoccer.scoreboard.repository.TournamentCheckInEventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class TournamentAttendanceService {
    private static final long DEFAULT_EVENT_ID = 0;

    private final TournamentCheckInEventRepository events;
    private final TournamentAttendanceRepository attendance;
    private final TeamRosterService rosters;

    public record Event(long id, String name) {}
    public record CheckIn(long teamId, UUID revision, List<UUID> playerIds) {}

    public List<Event> getEvents() {
        List<Event> result = new ArrayList<>();
        for (TournamentCheckInEvent event : events.findAllByOrderByIdDesc()) {
            result.add(new Event(event.getId(), event.getName()));
        }
        result.add(new Event(DEFAULT_EVENT_ID, "Current tournament"));
        return result;
    }

    public Event startEvent(String name) {
        TournamentCheckInEvent event = events.save(new TournamentCheckInEvent(name.strip()));
        return new Event(event.getId(), event.getName());
    }

    public List<CheckIn> getAttendance(long eventId) {
        requireEvent(eventId);
        return attendance.findByEventId(eventId).stream().map(this::toCheckIn).toList();
    }

    @Transactional
    public CheckIn checkIn(long eventId, long teamId, UUID revision, List<UUID> playerIds) {
        requireEvent(eventId);
        Set<UUID> requested = new HashSet<>(playerIds);
        List<UUID> valid = rosters.getPlayers(teamId).stream().map(TeamPlayerDTO::id).filter(requested::contains).toList();
        if (valid.size() != playerIds.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose players registered to this team.");
        }
        UUID nextRevision = UUID.randomUUID();
        String key = checkInKey(eventId, teamId);
        String encodedIds = valid.stream().map(UUID::toString).collect(Collectors.joining(","));
        int changed = revision == null ? attendance.insert(key, eventId, teamId, nextRevision.toString(), encodedIds)
                : attendance.update(key, revision.toString(), nextRevision.toString(), encodedIds);
        requireUpdated(changed);
        return new CheckIn(teamId, nextRevision, valid);
    }

    @Transactional
    public void undo(long eventId, long teamId, UUID revision) {
        requireEvent(eventId);
        requireUpdated(attendance.remove(checkInKey(eventId, teamId), revision.toString()));
    }

    private void requireEvent(long eventId) {
        if (eventId != DEFAULT_EVENT_ID && !events.existsById(eventId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Tournament check-in event not found.");
        }
    }

    private void requireUpdated(int changed) {
        if (changed == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This team's check-in changed. Reload and review attendance.");
        }
    }

    private String checkInKey(long eventId, long teamId) {
        return eventId + "/" + teamId;
    }

    private CheckIn toCheckIn(TournamentAttendance row) {
        List<UUID> ids = row.getPlayerIds().isEmpty() ? List.of()
                : Arrays.stream(row.getPlayerIds().split(",")).map(UUID::fromString).toList();
        return new CheckIn(row.getTeamId(), UUID.fromString(row.getRevision()), ids);
    }
}
