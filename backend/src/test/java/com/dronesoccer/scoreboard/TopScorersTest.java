package com.dronesoccer.scoreboard;

import com.dronesoccer.scoreboard.model.dto.ArenaCheckInDTO.Side;
import com.dronesoccer.scoreboard.model.dto.ScoreAudit;
import com.dronesoccer.scoreboard.model.dto.ScoreAudit.StrikerCredit;
import com.dronesoccer.scoreboard.model.dto.TeamDTO;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO.Match;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO.Scorer;
import com.dronesoccer.scoreboard.model.dto.TopScorersDTO.Team;
import com.dronesoccer.scoreboard.model.entity.AuditLogEntry;
import com.dronesoccer.scoreboard.model.entity.MatchRecord;
import com.dronesoccer.scoreboard.repository.AuditLogEntryRepository;
import com.dronesoccer.scoreboard.repository.MatchRecordRepository;
import com.dronesoccer.scoreboard.service.TeamService;
import com.dronesoccer.scoreboard.service.TopScorersService;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@DataJpaTest(showSql = false, properties = {
        "spring.datasource.url=jdbc:sqlite::memory:",
        "spring.datasource.hikari.maximum-pool-size=1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
class TopScorersTest {
    @Autowired MatchRecordRepository matches;
    @Autowired AuditLogEntryRepository audit;
    private final ObjectMapper mapper = new ObjectMapper();
    private final UUID alex = UUID.randomUUID();
    private final UUID sam = UUID.randomUUID();
    private TopScorersService service;

    @BeforeEach
    void setUp() {
        var registry = mock(TeamService.class);
        when(registry.getAllTeams()).thenReturn(List.of(
                TeamDTO.builder().name("Comets").logoUrl("/comets.png").build(),
                TeamDTO.builder().name("Rockets").build(),
                TeamDTO.builder().name("TBD").build()));
        service = new TopScorersService(matches, audit, registry, mapper);
    }

    @Test
    void ranksAcrossSidesAndRecomputesTiedLeadersWithinATournament() throws Exception {
        var first = match("Cup", " comets ", "Stars", "COMPLETED");
        var second = match("Cup", "Falcons", "Comets", "COMPLETED");
        var third = match("Open", "Comets", "Stars", "COMPLETED");
        score(first, Side.RED, "PLUS", new StrikerCredit(alex, "Alex", 2));
        score(first, Side.RED, "PLUS", new StrikerCredit(sam, "Sam", 1));
        score(first, Side.BLUE, "PLUS", new StrikerCredit(UUID.randomUUID(), "Alex", 4));
        score(second, Side.BLUE, "PLUS", new StrikerCredit(sam, "Sam", 2));
        score(second, Side.BLUE, "MINUS", new StrikerCredit(sam, "Sam", -1));
        score(third, Side.RED, "PLUS", new StrikerCredit(sam, "Sam", 1));

        var all = service.getReport(null);
        assertThat(all.tournaments()).containsExactly("Cup", "Open");
        assertThat(all.teams()).extracting(Team::name).containsExactly("Comets", "Falcons", "Rockets", "Stars");
        var comets = all.teams().get(0);
        assertThat(comets.logoUrl()).isEqualTo("/comets.png");
        assertThat(comets.matchesPlayed()).isEqualTo(3);
        assertThat(comets.creditedGoals()).isEqualTo(5);
        assertThat(comets.leaders()).extracting(Scorer::playerId).containsExactly(sam);
        assertThat(comets.leaders().get(0).goals()).isEqualTo(3);
        assertThat(comets.leaders().get(0).matches()).extracting(Match::matchId)
                .containsExactly(third.getId(), second.getId(), first.getId());
        assertThat(all.teams().get(3).leaders().get(0).goals()).isEqualTo(4);

        var cup = service.getReport("Cup");
        assertThat(cup.teams()).extracting(Team::name).containsExactly("Comets", "Falcons", "Stars");
        var leaders = cup.teams().get(0).leaders();
        assertThat(leaders).extracting(Scorer::playerId).containsExactly(alex, sam);
        assertThat(leaders).extracting(Scorer::goals).containsExactly(2, 2);
        assertThat(leaders.get(0).matches()).extracting(Match::goals).containsExactly(2);
        assertThat(leaders.get(1).matches()).extracting(Match::opponent).containsExactly("Falcons", "Stars");
        assertThat(leaders.get(1).matches()).extracting(Match::goals).containsExactly(1, 1);
    }

    @Test
    void excludesRemovedAndUnassignedGoalsAndIncompleteMatches() throws Exception {
        var saved = match(null, "Comets", "Stars", "COMPLETED");
        score(saved, Side.RED, "PLUS", new StrikerCredit(alex, "Alex", 1));
        score(saved, Side.RED, "PLUS", new StrikerCredit(sam, "Sam", 1));
        score(saved, Side.RED, "SET", new StrikerCredit(alex, "Alex", -1), new StrikerCredit(sam, "Sam", -1));
        score(saved, Side.BLUE, "PLUS");
        audit.save(AuditLogEntry.builder().matchId(saved.getId()).eventType("SCORE_RED_PLUS")
                .payloadJson("unreadable").build());
        var live = match("Open", "Comets", "Rockets", "IN_PROGRESS");
        score(live, Side.RED, "PLUS", new StrikerCredit(alex, "Alex", 5));
        var cancelled = match("Cup", "Stars", "Rockets", "CANCELLED");
        score(cancelled, Side.BLUE, "PLUS", new StrikerCredit(sam, "Sam", 3));

        var all = service.getReport(null);
        assertThat(all.tournaments()).containsExactly("");
        assertThat(all.teams()).extracting(Team::matchesPlayed).containsExactly(1, 0, 1);
        assertThat(all.teams()).allSatisfy(team -> {
            assertThat(team.leaders()).isEmpty();
            assertThat(team.creditedGoals()).isZero();
        });
        assertThat(service.getReport("").teams()).extracting(Team::name).containsExactly("Comets", "Stars");
    }

    @Test
    void resolvesIdOnlyEventsAndKeepsPlayersWithTheSameNameSeparate() throws Exception {
        var saved = match("Cup", "Comets", "Stars", "COMPLETED");
        saved.setMatchAuditKey(null);
        score(saved, Side.RED, "PLUS", new StrikerCredit(alex, "Alex", 2));
        score(saved, Side.RED, "PLUS", new StrikerCredit(sam, "Alex", 1));
        var leaders = service.getReport(null).teams().get(0).leaders();
        assertThat(leaders).extracting(Scorer::playerId).containsExactly(alex);
        assertThat(leaders.get(0).goals()).isEqualTo(2);
    }

    private MatchRecord match(String tournament, String red, String blue, String status) {
        return matches.save(MatchRecord.builder().matchNumber("M-1").arenaId(2L).tournamentName(tournament)
                .teamRed(red).teamBlue(blue).status(status).matchAuditKey(UUID.randomUUID().toString()).build());
    }

    private void score(MatchRecord match, Side side, String action, StrikerCredit... credits) throws JsonProcessingException {
        var score = new ScoreAudit(1, side, side == Side.RED ? match.getTeamRed() : match.getTeamBlue(),
                0, 1, List.of(credits));
        audit.save(AuditLogEntry.builder().matchAuditKey(match.getMatchAuditKey())
                .matchId(match.getMatchAuditKey() == null || !action.equals("PLUS") ? match.getId() : null)
                .eventType("SCORE_" + side + "_" + action).payloadJson(mapper.writeValueAsString(score)).build());
    }
}
