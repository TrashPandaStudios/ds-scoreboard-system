package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.model.dto.BracketDTO;
import com.dronesoccer.scoreboard.model.dto.BracketDTO.*;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket.*;
import org.junit.jupiter.api.Test;

import java.util.*;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.*;

class BracketDrawTest {
    private TournamentBracket bracket(int size, Format format) {
        var b = new TournamentBracket();
        b.setFormat(format);
        b.setTeams(IntStream.rangeClosed(1, size).mapToObj(i -> "Team " + i).toList());
        return b;
    }

    private BracketDTO draw(TournamentBracket b) {
        return new BracketDraw(b, Map.of()).build();
    }

    private List<Match> ready(BracketDTO d) {
        return d.rounds().stream().flatMap(r -> r.matches().stream()).filter(m -> m.status() == Status.READY).toList();
    }

    private void score(TournamentBracket b, Match m, int red, int blue) {
        assertNotEquals(m.red().seed(), m.blue().seed());
        b.getResults().put(m.key(), new Result(m.red().seed(), m.blue().seed(), red, blue, null, true));
    }

    @Test
    void byesAdvanceTopSeedsWithoutInventingWins() {
        var b = bracket(5, Format.SINGLE);
        var d = draw(b);
        assertEquals(2, ready(d).size()); // Seeds 2 and 3 can already play their semifinal.
        Match opening = ready(d).get(0);
        assertEquals(4, opening.red().seed());
        assertEquals(5, opening.blue().seed());
        assertEquals(0, d.standings().stream().mapToInt(Standing::wins).sum());
        score(b, opening, 1, 2);
        assertEquals(5, draw(b).rounds().get(1).matches().get(0).blue().seed());
    }

    @Test
    void eachEliminatedTeamHasExactlyTheRequiredLossesIncludingResetAndUnevenFields() {
        for (Format format : List.of(Format.SINGLE, Format.DOUBLE)) {
            for (int n = 2; n <= 33; n++) {
                for (boolean reset : List.of(true, false)) {
                    var b = bracket(n, format);
                    BracketDTO d = draw(b);
                    while (d.champion() == null) {
                        List<Match> available = ready(d);
                        assertFalse(available.isEmpty());
                        Set<Integer> playing = new HashSet<>();
                        for (Match m : available) {
                            assertTrue(playing.add(m.red().seed()));
                            assertTrue(playing.add(m.blue().seed()));
                            boolean redWins = m.key().equals("GF") ? !reset : m.key().hashCode() % 3 == 0;
                            score(b, m, redWins ? 2 : 1, redWins ? 0 : 2);
                        }
                        d = draw(b);
                    }
                    assertEquals(format == Format.SINGLE ? n - 1 : 2 * n - (reset ? 1 : 2), b.getResults().size());
                    assertEquals(format == Format.DOUBLE && reset, b.getResults().containsKey("Reset"));
                    assertEquals(d.champion(), d.standings().get(0).seed());
                    assertEquals(1, d.standings().get(0).place());
                    for (Standing team : d.standings().subList(1, n)) {
                        assertNotNull(team.place());
                        assertEquals(format == Format.SINGLE ? 1 : 2, team.losses());
                    }
                }
            }
        }
    }

    @Test
    void unevenPoolsPlayEachPairOnceThenSeedPlayoffsAndKeepPoolStandings() {
        var b = bracket(9, Format.ROUND_ROBIN);
        b.setPoolCount(2);
        b.setAdvancePerPool(2);
        Set<Set<Integer>> pairs = new HashSet<>();
        for (Match m : ready(draw(b))) {
            assertTrue(pairs.add(Set.of(m.red().seed(), m.blue().seed())));
            score(b, m, 1, 1);
        }
        assertEquals(16, pairs.size());
        BracketDTO d = draw(b);
        assertEquals(2, ready(d).size());
        assertEquals(1, ready(d).get(0).red().seed());
        assertEquals(3, ready(d).get(0).blue().seed());
        score(b, ready(d).get(0), 0, 2);
        assertEquals(d.pools(), draw(b).pools());
    }

    @Test
    void roundRobinUsesWinsThenSetDifference() {
        var b = bracket(4, Format.ROUND_ROBIN);
        b.setPoolCount(1);
        b.setAdvancePerPool(2);
        for (Match m : ready(draw(b))) {
            int a = m.red().seed(), other = m.blue().seed();
            int lo = Math.min(a, other), hi = Math.max(a, other);
            // 1 beats 2 by 2, 2 beats 3 by 1, 3 beats 1 by 1. All beat 4.
            int winner = lo == 1 && hi == 3 ? 3 : lo;
            int margin = lo == 1 && hi == 2 ? 2 : 1;
            score(b, m, a == winner ? 2 : 2 - margin, other == winner ? 2 : 2 - margin);
        }
        assertEquals(List.of(1, 3, 2, 4), draw(b).pools().get(0).standings().stream().map(Standing::seed).toList());
        assertEquals(1, ready(draw(b)).get(0).red().seed());
        assertEquals(3, ready(draw(b)).get(0).blue().seed());
    }

    @Test
    void tiedPoolRecordsUseSetsWonThenOriginalSeed() {
        var b = bracket(3, Format.ROUND_ROBIN);
        b.setPoolCount(1);
        b.setAdvancePerPool(2);
        for (Match m : ready(draw(b))) {
            int red = m.red().seed(), blue = m.blue().seed();
            // 1 beats 2 by 1–0, 2 beats 3 by 2–1, and 3 beats 1 by 1–0.
            boolean redWins = red % 3 + 1 == blue;
            int base = red + blue == 5 ? 1 : 0;
            score(b, m, base + (redWins ? 1 : 0), base + (redWins ? 0 : 1));
        }
        assertEquals(List.of(2, 3, 1), draw(b).pools().get(0).standings().stream().map(Standing::seed).toList());
    }
}
