package com.dronesoccer.scoreboard.service;

import com.dronesoccer.scoreboard.engine.ArenaManagerService;
import com.dronesoccer.scoreboard.model.dto.BracketDTO;
import com.dronesoccer.scoreboard.model.dto.BracketDTO.*;
import com.dronesoccer.scoreboard.model.dto.MatchControlCommand;
import com.dronesoccer.scoreboard.model.dto.MatchScheduleRequest;
import com.dronesoccer.scoreboard.model.entity.MatchRecord.BracketScore;
import com.dronesoccer.scoreboard.model.entity.ScheduledMatch;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket;
import com.dronesoccer.scoreboard.model.entity.TournamentBracket.*;
import com.dronesoccer.scoreboard.repository.ScheduledMatchRepository;
import com.dronesoccer.scoreboard.repository.TournamentBracketRepository;
import com.dronesoccer.scoreboard.repository.TournamentBracketRepository.Summary;
import lombok.RequiredArgsConstructor;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Transactional
public class BracketService {
    private final TournamentBracketRepository brackets;
    private final ScheduledMatchRepository scheduled;
    private final TournamentQueueService queue;
    private final ArenaManagerService arenas;

    @Transactional(readOnly = true)
    public List<Summary> list(boolean publicOnly) {
        return publicOnly ? brackets.findByPublishedTrueOrderByIdDesc() : brackets.findAllByOrderByIdDesc();
    }

    @Transactional(readOnly = true)
    public BracketDTO get(long id, boolean publicOnly) {
        TournamentBracket bracket = brackets.findById(id)
                .filter(b -> !publicOnly || b.isPublished()).orElseThrow();
        return draw(bracket, pending(bracket));
    }

    public BracketDTO save(Long id, Settings request) {
        TournamentBracket b = id == null ? new TournamentBracket() : current(id, request.version());
        String name = request.name() == null ? "" : request.name().strip();
        if (name.isEmpty() || name.length() > 120) throw new IllegalArgumentException("Enter a bracket name of up to 120 characters.");
        if (request.format() == null) throw new IllegalArgumentException("Choose a format.");
        if (request.teams() == null || request.teams().size() < 2 || request.teams().size() > 128)
            throw new IllegalArgumentException("Choose 2 to 128 teams.");
        List<String> teams = request.teams().stream().map(t -> t == null ? "" : t.strip()).toList();
        Set<String> names = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        for (String team : teams) {
            if (team.isEmpty() || team.equalsIgnoreCase("TBD") || team.length() > 120 || !names.add(team))
                throw new IllegalArgumentException("Use distinct team names of up to 120 characters. TBD is reserved.");
        }
        boolean pools = request.format() == Format.ROUND_ROBIN;
        int count = pools ? request.poolCount() : 0, advance = pools ? request.advancePerPool() : 0;
        if (pools && (count < 1 || count > teams.size() / 2 || advance < 1
                || advance > teams.size() / count || count * advance < 2))
            throw new IllegalArgumentException("Each pool needs at least two teams. Choose at least two qualifiers overall, with the same number from each pool.");

        Map<String, ScheduledMatch> pending = pending(b);
        boolean changesDraw = b.getFormat() != request.format() || count != b.getPoolCount()
                || advance != b.getAdvancePerPool() || !teams.equals(b.getTeams());
        if (changesDraw && (!b.getResults().isEmpty() || !pending.isEmpty()))
            throw new IllegalArgumentException("Clear queued matches and results before changing the draw, or create a new bracket.");
        if (!name.equals(b.getName())) {
            pending.values().forEach(row -> row.setTournamentName(name));
            b.setName(name);
        }
        b.setPublished(request.published());
        if (changesDraw) {
            b.setFormat(request.format());
            b.setPoolCount(count);
            b.setAdvancePerPool(advance);
            b.getTeams().clear();
            b.getTeams().addAll(teams);
        }
        return persist(b, pending);
    }

    public BracketDTO schedule(long id, String key, Schedule input) {
        TournamentBracket b = current(id, input.version());
        Map<String, ScheduledMatch> pending = pending(b);
        Match m = find(draw(b, pending), key);
        if (m.status() != Status.READY) throw new IllegalArgumentException("Only ready matches can be queued.");
        if (input.arenaId() < 1 || arenas.findArena(input.arenaId()) == null)
            throw new IllegalArgumentException("Choose an active arena.");
        pending.put(key, enqueue(b, m, input.arenaId(), input.scheduledTime()));
        return persist(b, pending);
    }

    private ScheduledMatch enqueue(TournamentBracket b, Match m, long arenaId, LocalDateTime time) {
        MatchScheduleRequest request = MatchScheduleRequest.builder()
                .arenaId(arenaId).scheduledTime(time)
                .matchNumber("B" + b.getId() + "-" + m.key()).tournamentName(b.getName())
                .teamRed(b.getTeams().get(m.red().seed() - 1)).teamBlue(b.getTeams().get(m.blue().seed() - 1))
                .build();
        return queue.createScheduledMatch(request, b.getId(), m.key());
    }

    public MatchControlCommand prepareLoad(long id, String key, Load input, String previousToken) {
        TournamentBracket b = current(id, input.version());
        Map<String, ScheduledMatch> pending = pending(b);
        Match m = find(draw(b, pending), key);
        ScheduledMatch row;
        if (m.status() == Status.READY) {
            row = enqueue(b, m, input.arenaId(), LocalDateTime.now());
        } else if (m.status() == Status.QUEUED) {
            row = pending.get(key);
            if (row.getArenaId() != input.arenaId())
                throw new IllegalArgumentException("This match is assigned to Arena " + row.getArenaId() + ".");
        } else {
            throw new IllegalArgumentException("Select a ready match or one queued for this arena.");
        }
        if (previousToken != null && !previousToken.equals(row.getBracketToken())) {
            scheduled.findByBracketToken(previousToken)
                    .filter(old -> old.getArenaId() == input.arenaId() && "IN_PROGRESS".equals(old.getStatus()))
                    .ifPresent(old -> old.setStatus("SCHEDULED"));
        }
        row.setStatus("IN_PROGRESS");
        b.setUpdatedAt(Instant.now());
        return TournamentQueueService.loadCommand(row);
    }

    public BracketDTO record(long id, String key, Score input) {
        TournamentBracket b = current(id, input.version());
        Map<String, ScheduledMatch> pending = pending(b);
        Match m = find(draw(b, pending), key);
        if (m.status() == Status.WAITING || m.status() == Status.BYE)
            throw new IllegalArgumentException("Both teams must be known before recording a result.");
        Integer red = input.redSets(), blue = input.blueSets();
        if (red == null || blue == null || red < 0 || blue < 0 || red > 99 || blue > 99)
            throw new IllegalArgumentException("Enter the sets won by each team, from 0 to 99.");
        if (red.equals(blue) && !key.startsWith("P"))
            throw new IllegalArgumentException("An elimination match needs a winner.");
        ScheduledMatch queued = pending.remove(key);
        if (queued != null) queued.setStatus("COMPLETED");
        b.getResults().put(key, new Result(m.red().seed(), m.blue().seed(), red, blue, m.arenaId(), true));
        return persist(b, pending);
    }

    public BracketDTO clear(long id, String key, long version) {
        TournamentBracket b = current(id, version);
        Map<String, ScheduledMatch> pending = pending(b);
        ScheduledMatch queued = pending.remove(key);
        if (queued != null) scheduled.delete(queued);
        if (b.getResults().remove(key) == null && queued == null)
            throw new IllegalArgumentException("This match has no queue entry or result to clear.");
        return persist(b, pending);
    }

    @EventListener
    public void onMatchSaved(BracketScore score) {
        ScheduledMatch row = scheduled.findByBracketToken(score.token()).orElse(null);
        if (row == null || !List.of("SCHEDULED", "IN_PROGRESS").contains(row.getStatus())
                || !score.arenaId().equals(row.getArenaId()) || !row.getTeamRed().equalsIgnoreCase(score.teamRed())
                || !row.getTeamBlue().equalsIgnoreCase(score.teamBlue())) return;
        TournamentBracket b = brackets.findById(row.getBracketId()).orElse(null);
        if (b == null || b.getResults().containsKey(row.getBracketSlot())) return;
        int red = b.getTeams().indexOf(row.getTeamRed()), blue = b.getTeams().indexOf(row.getTeamBlue());
        if (red < 0 || blue < 0) return;
        b.getResults().put(row.getBracketSlot(), new Result(red + 1, blue + 1,
                score.redSets(), score.blueSets(), row.getArenaId(), false));
        row.setStatus("COMPLETED");
        b.setUpdatedAt(Instant.now());
    }

    private TournamentBracket current(long id, Long version) {
        TournamentBracket b = brackets.findById(id).orElseThrow();
        if (version == null || b.getVersion() != version)
            throw new IllegalStateException("The bracket changed. Refresh it before saving.");
        return b;
    }

    private Map<String, ScheduledMatch> pending(TournamentBracket b) {
        if (b.getId() == null) return new HashMap<>();
        return scheduled.findByBracketIdAndStatusIn(b.getId(), List.of("SCHEDULED", "IN_PROGRESS"))
                .stream().collect(Collectors.toMap(ScheduledMatch::getBracketSlot, Function.identity()));
    }

    private Match find(BracketDTO draw, String key) {
        return draw.rounds().stream().flatMap(round -> round.matches().stream())
                .filter(match -> match.key().equals(key)).findFirst().orElseThrow();
    }

    private BracketDTO persist(TournamentBracket b, Map<String, ScheduledMatch> pending) {
        // Include queue changes in optimistic locking. Rebuilding validates all dependent pairings
        // before commit, so an invalid correction rolls back as a whole.
        b.setUpdatedAt(Instant.now());
        brackets.saveAndFlush(b);
        return draw(b, pending);
    }

    private BracketDTO draw(TournamentBracket b, Map<String, ScheduledMatch> pending) {
        return new BracketDraw(b, pending).build();
    }
}
