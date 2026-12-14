package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.model.dto.BracketDTO;
import com.dronesoccer.scoreboard.model.dto.BracketDTO.*;
import com.dronesoccer.scoreboard.model.entity.ScheduledMatch;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket.Format;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket.Result;

import java.util.*;

import static com.dronesoccer.scoreboard.model.dto.BracketDTO.Status.*;

/** Rebuild the draw from its original seeds and scored matches. Never store derived winners or ranks. */
final class BracketDraw {
    // A free pass is distinct from an unresolved feeder, even when neither has a seed yet.
    private static final Side BYE_SIDE = new Side(null, "Bye");
    private final TournamentBracket bracket;
    private final Map<String, ScheduledMatch> queue;
    private final Map<Integer, TeamStats> stats = new LinkedHashMap<>();
    private final List<Round> rounds = new ArrayList<>();
    private final List<Pool> pools = new ArrayList<>();
    private final Set<String> used = new HashSet<>();
    private int remaining;
    private boolean earlierEliminationsComplete = true;

    BracketDraw(TournamentBracket bracket, Map<String, ScheduledMatch> queue) {
        this.bracket = bracket;
        this.queue = queue;
        remaining = bracket.getTeams().size();
        for (int i = 1; i <= remaining; i++) stats.put(i, new TeamStats(i));
    }

    BracketDTO build() {
        List<Side> entrants = bracket.getFormat() == Format.ROUND_ROBIN
                ? poolStage() : stats.keySet().stream().map(seed -> new Side(seed, null)).toList();
        Side champion = knockout(entrants, bracket.getFormat() == Format.DOUBLE);
        bracket.getResults().keySet().forEach(this::checkUsed);
        queue.keySet().forEach(this::checkUsed);
        if (champion.seed() != null) {
            TeamStats winner = stats.get(champion.seed());
            winner.place = 1;
            winner.stage = "Champion";
        }
        List<Standing> standings = stats.values().stream()
                .sorted(Comparator.comparingInt((TeamStats s) -> s.place == null ? 0 : s.place)
                        .thenComparing(TeamStats.RANKING))
                .map(TeamStats::snapshot).toList();
        return new BracketDTO(bracket.getId(), bracket.getVersion(), bracket.getName(), bracket.getFormat(),
                bracket.getPoolCount(), bracket.getAdvancePerPool(), bracket.isPublished(),
                List.copyOf(bracket.getTeams()), rounds, standings, pools, champion.seed());
    }

    private void checkUsed(String key) {
        if (!used.contains(key)) throw dependentMatch(key);
    }

    private IllegalArgumentException dependentMatch(String key) {
        return new IllegalArgumentException("This would change the teams in " + key
                + ". Clear that match first, starting with the latest affected round.");
    }

    private static final class TeamStats {
        static final Comparator<TeamStats> RANKING = Comparator
                .comparingInt((TeamStats s) -> -s.wins)
                .thenComparingInt(s -> s.setsLost - s.setsWon)
                .thenComparingInt(s -> -s.setsWon)
                .thenComparingInt(s -> s.seed);

        final int seed;
        int wins, losses, draws, setsWon, setsLost;
        String stage;
        Integer place;

        TeamStats(int seed) { this.seed = seed; }

        void score(int won, int lost) {
            setsWon += won;
            setsLost += lost;
            if (won > lost) wins++;
            else if (won < lost) losses++;
            else draws++;
        }

        Standing snapshot() {
            return new Standing(seed, place, stage, wins, losses, draws, setsWon, setsLost);
        }
    }

    private Match play(String key, Side red, Side blue, String stage, boolean pool) {
        used.add(key);
        Result score = bracket.getResults().get(key);
        ScheduledMatch scheduled = queue.get(key);
        boolean ready = red.seed() != null && blue.seed() != null;
        if (score != null && (!ready || score.getRedSeed() != red.seed() || score.getBlueSeed() != blue.seed()))
            throw dependentMatch(key);
        if (scheduled != null && (!ready || !scheduled.getTeamRed().equals(team(red))
                || !scheduled.getTeamBlue().equals(team(blue)))) throw dependentMatch(key);

        TeamStats a = stats.get(red.seed()), b = stats.get(blue.seed());
        if (a != null) a.stage = stage;
        if (b != null) b.stage = stage;
        Status status = ready ? READY : WAITING;
        Integer winner = null;
        if (red == BYE_SIDE || blue == BYE_SIDE) {
            status = BYE;
            winner = red == BYE_SIDE ? blue.seed() : red.seed();
        } else if (score != null) {
            int r = score.getRedSets(), s = score.getBlueSets();
            status = r == s && !pool ? TIED : COMPLETE;
            if (status == COMPLETE) {
                a.score(r, s);
                b.score(s, r);
                if (r != s) winner = r > s ? red.seed() : blue.seed();
            }
        } else if (scheduled != null) {
            status = QUEUED;
        }
        return new Match(key, red, blue, status, score == null ? null : score.getRedSets(),
                score == null ? null : score.getBlueSets(), winner,
                scheduled != null ? scheduled.getArenaId() : score == null ? null : score.getArenaId(),
                scheduled == null ? null : scheduled.getScheduledTime(), score != null && score.isManual());
    }

    private String team(Side side) {
        return bracket.getTeams().get(side.seed() - 1);
    }

    private List<Side> poolStage() {
        int count = bracket.getPoolCount(), advance = bracket.getAdvancePerPool();
        List<List<TeamStats>> groups = new ArrayList<>();
        for (int i = 0; i < count; i++) groups.add(new ArrayList<>());
        for (TeamStats team : stats.values()) {
            int row = (team.seed - 1) / count, column = (team.seed - 1) % count;
            groups.get(row % 2 == 0 ? column : count - column - 1).add(team);
        }
        boolean finished = true;
        for (int i = 0; i < count; i++) {
            String name = "Pool " + (i + 1);
            List<TeamStats> group = groups.get(i);
            List<Side> ring = new ArrayList<>();
            for (TeamStats team : group) ring.add(new Side(team.seed, null));
            if (ring.size() % 2 != 0) ring.add(BYE_SIDE);
            // Circle method. Keep one team fixed and rotate the others after each round.
            for (int r = 1; r < ring.size(); r++) {
                List<Match> matches = new ArrayList<>();
                for (int j = 0; j < ring.size() / 2; j++) {
                    Side a = ring.get(j), b = ring.get(ring.size() - j - 1);
                    if (a == BYE_SIDE || b == BYE_SIDE) continue;
                    boolean swap = (r + j) % 2 == 0;
                    Match m = play("P" + (i + 1) + "-" + r + "-" + (matches.size() + 1),
                            swap ? b : a, swap ? a : b, name, true);
                    matches.add(m);
                    if (m.status() != COMPLETE) finished = false;
                }
                rounds.add(new Round(name, "Round " + r, matches));
                Collections.rotate(ring.subList(1, ring.size()), 1);
            }
            group.sort(TeamStats.RANKING);
            pools.add(new Pool(name, group.stream().map(TeamStats::snapshot).toList()));
        }
        List<Side> qualifiers = new ArrayList<>();
        for (int rank = 0; rank < advance; rank++) {
            for (int i = 0; i < count; i++) {
                qualifiers.add(new Side(finished ? groups.get(i).get(rank).seed : null,
                        "Pool " + (i + 1) + " #" + (rank + 1)));
            }
        }
        if (finished) {
            remaining = qualifiers.size();
            for (List<TeamStats> group : groups) {
                for (int rank = advance; rank < group.size(); rank++) {
                    TeamStats team = group.get(rank);
                    team.place = rank * count + 1;
                    team.stage += " · Out";
                }
            }
        }
        return qualifiers;
    }

    private Side knockout(List<Side> teams, boolean twoLosses) {
        // Fold the seed list at each power of two so the highest seeds get the byes.
        List<Integer> order = List.of(1, 2);
        while (order.size() < teams.size()) {
            List<Integer> next = new ArrayList<>();
            for (int seed : order) {
                next.add(seed);
                next.add(2 * order.size() + 1 - seed);
            }
            order = next;
        }
        List<Side> upper = order.stream().map(i -> i <= teams.size() ? teams.get(i - 1) : BYE_SIDE).toList();
        List<Side> lower = List.of();
        int lowerRound = 0;
        for (int r = 1; upper.size() > 1; r++) {
            String label = switch (upper.size()) {
                case 2 -> "Final";
                case 4 -> "Semifinals";
                case 8 -> "Quarterfinals";
                default -> "Round of " + upper.size();
            };
            List<Match> matches = round(twoLosses ? "Winners" : "Playoffs", label, "W" + r, upper, !twoLosses);
            upper = matches.stream().map(this::winner).toList();
            if (!twoLosses) continue;
            List<Side> drops = matches.stream().map(this::loser).toList();
            if (r == 1) {
                lower = drops;
            } else {
                // Cross over the new losers to avoid immediate first-round rematches.
                List<Side> mixed = new ArrayList<>();
                for (int i = 0; i < lower.size(); i++) {
                    mixed.add(lower.get(i));
                    mixed.add(drops.get(drops.size() - i - 1));
                }
                lower = lowerRound(++lowerRound, mixed, upper.size() == 1);
            }
            if (lower.size() > 1) lower = lowerRound(++lowerRound, lower, false);
        }
        if (!twoLosses) return upper.get(0);

        Match grand = play("GF", upper.get(0), lower.get(0), "Grand final", false);
        rounds.add(new Round("Finals", "Grand final", List.of(grand)));
        if (grand.winner() == null) return winner(grand);
        if (grand.winner().equals(grand.blue().seed())) {
            grand = play("Reset", grand.red(), grand.blue(), "Reset final", false);
            rounds.add(new Round("Finals", "Reset final", List.of(grand)));
        }
        eliminate(List.of(grand));
        return winner(grand);
    }

    private List<Side> lowerRound(int number, List<Side> sides, boolean last) {
        return round("Losers", last ? "Final" : "Round " + number, "L" + number, sides, true)
                .stream().map(this::winner).toList();
    }

    private List<Match> round(String section, String label, String prefix, List<Side> sides, boolean elimination) {
        String stage = section.equals("Playoffs") ? label : section + " · " + label;
        List<Match> matches = new ArrayList<>();
        for (int i = 0; i < sides.size(); i += 2) {
            matches.add(play(prefix + "-" + (i / 2 + 1), sides.get(i), sides.get(i + 1), stage, false));
        }
        rounds.add(new Round(section, label, matches));
        if (elimination) eliminate(matches);
        return matches;
    }

    private void eliminate(List<Match> matches) {
        earlierEliminationsComplete &= matches.stream().allMatch(m -> m.status() == COMPLETE || m.status() == BYE);
        remaining -= (int) matches.stream().filter(m -> m.status() == COMPLETE).count();
        for (Match match : matches) {
            if (match.status() != COMPLETE) continue;
            TeamStats out = stats.get(loser(match).seed());
            out.stage += " · Out";
            if (earlierEliminationsComplete) out.place = remaining + 1;
        }
    }

    private Side winner(Match match) {
        if (match.status() == BYE) return match.red() == BYE_SIDE ? match.blue() : match.red();
        return new Side(match.winner(), "Winner " + match.key());
    }

    private Side loser(Match match) {
        if (match.status() == BYE) return BYE_SIDE;
        Integer seed = match.winner() == null ? null :
                match.winner().equals(match.red().seed()) ? match.blue().seed() : match.red().seed();
        return new Side(seed, "Loser " + match.key());
    }
}
