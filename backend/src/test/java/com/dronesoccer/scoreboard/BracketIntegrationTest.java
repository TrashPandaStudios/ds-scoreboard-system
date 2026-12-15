package com.dronesoccer.scoreboard;

import com.dronesoccer.scoreboard.controller.BracketRestController;
import com.dronesoccer.scoreboard.engine.ArenaManagerService;
import com.dronesoccer.scoreboard.model.dto.BracketDTO;
import com.dronesoccer.scoreboard.model.dto.BracketDTO.*;
import com.dronesoccer.scoreboard.model.dto.MatchControlCommand;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket.Format;
import com.dronesoccer.scoreboard.repository.MatchRecordRepository;
import com.dronesoccer.scoreboard.repository.ScheduledMatchRepository;
import com.dronesoccer.scoreboard.service.BracketService;
import com.dronesoccer.scoreboard.service.TournamentQueueService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.util.List;
import java.util.NoSuchElementException;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:sqlite::memory:", "spring.datasource.hikari.maximum-pool-size=1",
        "scoreboard.discovery.enabled=false", "scoreboard.serial.enabled=false", "scoreboard.public-portal.enabled=false",
        "scoreboard.storage.logos-path=target/bracket-test-logos"
})
class BracketIntegrationTest {
    @Autowired BracketService brackets;
    @Autowired BracketRestController controller;
    @Autowired ArenaManagerService arenas;
    @Autowired TournamentQueueService queue;
    @Autowired ScheduledMatchRepository scheduled;
    @Autowired MatchRecordRepository matches;

    private BracketDTO create() {
        return brackets.save(null, new Settings(null, "Cup", Format.SINGLE, 0, 0, false,
                List.of("North", "East", "South", "West")));
    }

    @Test
    void refereeLoadsReadyMatchAndSavedResultAdvancesWinner() {
        var arena = arenas.registerArena(20L, "Referee arena");
        var b = create();
        Load request = new Load(b.version(), 20, arena.toDTO().getMatchSessionId());
        assertThrows(IllegalArgumentException.class, () -> controller.load(b.id(), "W2-1", request));
        var loaded = controller.load(b.id(), "W1-1", request);
        assertEquals("North", loaded.getTeamRed());
        assertEquals("West", loaded.getTeamBlue());
        assertEquals("Cup", loaded.getTournamentName());
        assertEquals("B" + b.id() + "-W1-1", loaded.getMatchNumber());
        assertNotEquals(request.matchSessionId(), loaded.getMatchSessionId());
        assertFalse(loaded.isTimerRunning());
        assertThrows(IllegalArgumentException.class, () -> controller.load(b.id(), "W1-2", request));
        var rows = scheduled.findByBracketIdAndStatusIn(b.id(), List.of("IN_PROGRESS", "SCHEDULED"));
        assertEquals(1, rows.size());
        assertEquals("IN_PROGRESS", rows.get(0).getStatus());
        arena.awardSet("BLUE");
        arena.advanceToNextSet();
        arena.awardSet("BLUE");
        var next = brackets.get(b.id(), false);
        assertEquals(4, next.rounds().get(1).matches().get(0).red().seed());
        var afterEnd = new Load(next.version(), 20, loaded.getMatchSessionId());
        assertThrows(IllegalArgumentException.class, () -> controller.load(b.id(), "W1-1", afterEnd));
        assertEquals("East", controller.load(b.id(), "W1-2", afterEnd).getTeamRed());
    }

    @Test
    void refereeReusesTheAssignedQueueEntryAndCannotTakeAnotherArenasMatch() {
        var arena = arenas.registerArena(21L, "Assigned");
        var other = arenas.registerArena(22L, "Other");
        var b = create();
        var queued = brackets.schedule(b.id(), "W1-1", new Schedule(b.version(), 21, null));
        var row = scheduled.findByBracketIdAndStatusIn(b.id(), List.of("SCHEDULED")).get(0);
        assertThrows(IllegalArgumentException.class, () -> controller.load(b.id(), "W1-1",
                new Load(queued.version(), 22, other.toDTO().getMatchSessionId())));
        assertThrows(IllegalStateException.class, () -> controller.load(b.id(), "W1-1",
                new Load(b.version(), 21, arena.toDTO().getMatchSessionId())));
        var loaded = controller.load(b.id(), "W1-1", new Load(queued.version(), 21, arena.toDTO().getMatchSessionId()));
        assertEquals(row.getBracketToken(), scheduled.findByBracketIdAndStatusIn(b.id(), List.of("IN_PROGRESS"))
                .get(0).getBracketToken());
        var again = controller.load(b.id(), "W1-1", new Load(brackets.get(b.id(), false).version(), 21, loaded.getMatchSessionId()));
        assertEquals(loaded.getMatchSessionId(), again.getMatchSessionId());
        controller.load(b.id(), "W1-2", new Load(brackets.get(b.id(), false).version(), 21, loaded.getMatchSessionId()));
        assertEquals("SCHEDULED", scheduled.findById(row.getId()).orElseThrow().getStatus());
        assertEquals(2, scheduled.findByBracketIdAndStatusIn(b.id(), List.of("IN_PROGRESS", "SCHEDULED")).size());
    }

    @Test
    void refereeCannotOverwritePlayOrCreateAnAssignmentOnFailure() {
        var arena = arenas.registerArena(23L, "Live");
        var b = create();
        arena.loadMatchDirect("Red", "Blue", "M-9", "Exhibition");
        Load request = new Load(b.version(), 23, arena.toDTO().getMatchSessionId());
        arena.startTimer();
        assertThrows(IllegalArgumentException.class, () -> controller.load(b.id(), "W1-1", request));
        arena.pauseTimer();
        assertThrows(IllegalArgumentException.class, () -> controller.load(b.id(), "W1-1", request));
        assertEquals("M-9", arena.toDTO().getMatchNumber());
        assertEquals(Status.READY, brackets.get(b.id(), false).rounds().get(0).matches().get(0).status());
    }

    @Test
    void draftIsPrivateAndStaleEditsAreRejected() {
        var draft = create();
        assertThrows(NoSuchElementException.class, () -> brackets.get(draft.id(), true));
        assertTrue(brackets.list(true).stream().noneMatch(b -> b.id().equals(draft.id())));
        var update = new Settings(draft.version(), "Finals", Format.DOUBLE, 0, 0, true, List.of("East", "West"));
        brackets.save(draft.id(), update);
        assertEquals("Finals", brackets.get(draft.id(), true).name());
        assertTrue(brackets.list(true).stream().anyMatch(b -> b.id().equals(draft.id())));
        assertThrows(IllegalStateException.class, () -> brackets.save(draft.id(), update));
        assertThrows(IllegalArgumentException.class, () -> brackets.save(null,
                new Settings(null, "Bad", Format.SINGLE, 0, 0, false, List.of("East", " east "))));
    }

    @Test
    void onlyLinkedResultsAdvanceAndCorrectionsPreserveHistory() {
        var arena = arenas.registerArena(12L, "Test arena");
        var b = create();
        long id = b.id();
        String key = "W1-1";
        long history = matches.count();
        var queued = brackets.schedule(id, key, new Schedule(b.version(), 12, null));
        assertThrows(IllegalArgumentException.class, () -> brackets.schedule(id, key, new Schedule(queued.version(), 12, null)));
        var row = scheduled.findByBracketIdAndStatusIn(id, List.of("SCHEDULED")).get(0);
        arena.loadMatchDirect(row.getTeamRed(), row.getTeamBlue(), row.getMatchNumber(), row.getTournamentName());
        arena.awardSet("RED");
        arena.confirmMatchEnd();
        assertEquals(Status.QUEUED, brackets.get(id, false).rounds().get(0).matches().get(0).status());

        queue.primeAllArenasWithFirstMatches();
        arena.awardSet("RED");
        arena.advanceToNextSet();
        arena.awardSet("RED");
        assertEquals(history + 2, matches.count());
        assertEquals("COMPLETED", scheduled.findById(row.getId()).orElseThrow().getStatus());
        var scored = brackets.get(id, false);
        assertEquals(1, scored.rounds().get(1).matches().get(0).red().seed());
        var corrected = brackets.record(id, key, new Score(scored.version(), 1, 2));
        assertEquals(4, corrected.rounds().get(1).matches().get(0).red().seed());
        assertEquals(2, matches.findByOrderByCreatedAtDesc().get(0).getRedSetScore());
        var second = brackets.record(id, "W1-2", new Score(corrected.version(), 2, 1));
        var finals = brackets.schedule(id, "W2-1", new Schedule(second.version(), 12, null));
        assertThrows(IllegalArgumentException.class, () -> brackets.record(id, key, new Score(finals.version(), 2, 0)));
        var removed = brackets.clear(id, "W2-1", finals.version());
        assertEquals(Status.READY, removed.rounds().get(1).matches().get(0).status());
        assertEquals(4, removed.rounds().get(1).matches().get(0).red().seed());
    }

    @Test
    void aManualDecisionSurvivesALateArenaSave() {
        var arena = arenas.registerArena(17L, "Test arena");
        var b = create();
        var queued = brackets.schedule(b.id(), "W1-1", new Schedule(b.version(), 17, null));
        var row = scheduled.findByBracketIdAndStatusIn(b.id(), List.of("SCHEDULED")).get(0);
        arena.loadMatch(MatchControlCommand.builder().teamRed(row.getTeamRed()).teamBlue(row.getTeamBlue())
                .matchNumber(row.getMatchNumber()).bracketToken(row.getBracketToken()).build());
        brackets.record(b.id(), "W1-1", new Score(queued.version(), 0, 2));
        arena.awardSet("RED");
        arena.confirmMatchEnd();
        Match match = brackets.get(b.id(), false).rounds().get(0).matches().get(0);
        assertTrue(match.manual());
        assertEquals(4, match.winner());
    }

    @Test
    void removingAQueueEntryReleasesThePairingAndTiedKnockoutsNeedADecision() {
        var arena = arenas.registerArena(14L, "Test arena");
        var b = create();
        long id = b.id();
        var queued = brackets.schedule(id, "W1-1", new Schedule(b.version(), 14, null));
        var row = scheduled.findByBracketIdAndStatusIn(id, List.of("SCHEDULED")).get(0);
        queue.deleteScheduledMatch(row.getId());
        assertEquals(Status.READY, brackets.get(id, false).rounds().get(0).matches().get(0).status());
        brackets.schedule(id, "W1-1", new Schedule(queued.version(), 14, null));
        var next = scheduled.findByBracketIdAndStatusIn(id, List.of("SCHEDULED")).get(0);
        assertNotEquals(row.getBracketToken(), next.getBracketToken());
        arena.loadMatch(MatchControlCommand.builder().teamRed(next.getTeamRed()).teamBlue(next.getTeamBlue())
                .matchNumber(next.getMatchNumber()).bracketToken(next.getBracketToken()).build());
        arena.confirmMatchEnd();
        var tied = brackets.get(id, false);
        assertEquals(Status.TIED, tied.rounds().get(0).matches().get(0).status());
        assertNull(tied.rounds().get(1).matches().get(0).red().seed());
        assertThrows(IllegalArgumentException.class, () -> brackets.record(id, "W1-1", new Score(tied.version(), 1, 1)));
    }
}
