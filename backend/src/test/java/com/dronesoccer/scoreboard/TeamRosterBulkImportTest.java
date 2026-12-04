package com.dronesoccer.scoreboard;

import com.dronesoccer.scoreboard.controller.TeamRosterRestController;
import com.dronesoccer.scoreboard.model.entity.Team;
import com.dronesoccer.scoreboard.model.entity.TeamPlayer;
import com.dronesoccer.scoreboard.repository.TeamPlayerRepository;
import com.dronesoccer.scoreboard.repository.TeamRepository;
import com.dronesoccer.scoreboard.service.TeamRosterService;
import com.dronesoccer.scoreboard.service.TeamRosterService.RosterImportResult;
import com.dronesoccer.scoreboard.service.TeamRosterService.RosterTeamInput;
import com.dronesoccer.scoreboard.service.TeamRosterService.SingleTeamBulkResult;
import com.dronesoccer.scoreboard.service.TeamService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyIterable;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class TeamRosterBulkImportTest {

    private TeamPlayerRepository playerRepo;
    private TeamRepository teamRepo;
    private TeamService teamService;
    private TeamRosterService rosterService;
    private MockMvc mockMvc;

    private final Map<Long, Team> storedTeams = new LinkedHashMap<>();
    private final Map<UUID, TeamPlayer> storedPlayers = new LinkedHashMap<>();
    private long nextTeamId = 1L;

    @BeforeEach
    void setUp() {
        playerRepo = mock(TeamPlayerRepository.class);
        teamRepo = mock(TeamRepository.class);
        teamService = mock(TeamService.class);

        when(teamRepo.findById(any())).thenAnswer(inv -> Optional.ofNullable(storedTeams.get(inv.getArgument(0))));
        when(teamRepo.findByNameIgnoreCase(any())).thenAnswer(inv -> {
            String target = inv.getArgument(0);
            return storedTeams.values().stream()
                    .filter(t -> t.getName().equalsIgnoreCase(target))
                    .findFirst();
        });
        when(teamService.autoProvisionTeam(any())).thenAnswer(inv -> {
            String name = ((String) inv.getArgument(0)).trim();
            return storedTeams.values().stream()
                    .filter(t -> t.getName().equalsIgnoreCase(name))
                    .findFirst()
                    .orElseGet(() -> seedTeam(name));
        });

        when(playerRepo.findByTeamIdOrderByNameAscIdAsc(any())).thenAnswer(inv -> {
            Long teamId = inv.getArgument(0);
            return storedPlayers.values().stream()
                    .filter(p -> p.getTeam().getId().equals(teamId))
                    .sorted(Comparator.comparing(TeamPlayer::getName).thenComparing(TeamPlayer::getId))
                    .toList();
        });
        when(playerRepo.save(any(TeamPlayer.class))).thenAnswer(inv -> persistPlayer(inv.getArgument(0)));
        when(playerRepo.saveAll(anyIterable())).thenAnswer(inv -> {
            List<TeamPlayer> saved = new ArrayList<>();
            for (Object item : (Iterable<?>) inv.getArgument(0)) {
                saved.add(persistPlayer((TeamPlayer) item));
            }
            return saved;
        });
        doAnswer(inv -> {
            for (Object item : (Iterable<?>) inv.getArgument(0)) {
                TeamPlayer player = (TeamPlayer) item;
                storedPlayers.remove(player.getId());
            }
            return null;
        }).when(playerRepo).deleteAll(anyIterable());
        when(playerRepo.countPlayersGroupedByTeam()).thenAnswer(inv -> {
            Map<Long, Long> counts = new HashMap<>();
            for (TeamPlayer p : storedPlayers.values()) {
                counts.merge(p.getTeam().getId(), 1L, Long::sum);
            }
            return counts.entrySet().stream()
                    .map(e -> new Object[]{e.getKey(), e.getValue()})
                    .toList();
        });

        rosterService = new TeamRosterService(playerRepo, teamRepo, teamService);
        TeamRosterRestController controller = new TeamRosterRestController(rosterService);
        mockMvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    private Team seedTeam(String name) {
        Team team = Team.builder().id(nextTeamId++).name(name).build();
        storedTeams.put(team.getId(), team);
        return team;
    }

    private TeamPlayer seedPlayer(Team team, String name) {
        return persistPlayer(new TeamPlayer(team, name));
    }

    private TeamPlayer persistPlayer(TeamPlayer player) {
        if (player.getId() == null) {
            ReflectionTestUtils.setField(player, "id", UUID.randomUUID());
        }
        storedPlayers.put(player.getId(), player);
        return player;
    }

    @Test
    void importRostersAutoProvisionsTeamsConsolidatesRowsAndSkipsDuplicates() {
        Team phoenix = seedTeam("Red Phoenix");
        seedPlayer(phoenix, "Alex Rivera");

        RosterImportResult result = rosterService.importRosters(List.of(
                new RosterTeamInput("red phoenix", List.of("alex rivera", "Maya Lin")),
                new RosterTeamInput("Red Phoenix", List.of("Maya Lin", "Jordan Cruz")),
                new RosterTeamInput("Blue Comets", List.of("Devon Brooks", "Taylor Kim"))
        ), false);

        assertEquals(2, result.teamsProcessed());
        assertEquals(1, result.teamsCreated());
        assertEquals(4, result.playersAdded());
        assertEquals(2, result.playersSkipped());
        assertEquals(0, result.playersRemoved());

        assertEquals(List.of("Alex Rivera", "Jordan Cruz", "Maya Lin"),
                rosterService.getPlayers(phoenix.getId()).stream().map(p -> p.name()).toList());

        Team comets = storedTeams.values().stream()
                .filter(t -> t.getName().equals("Blue Comets"))
                .findFirst()
                .orElseThrow();
        assertEquals(List.of("Devon Brooks", "Taylor Kim"),
                rosterService.getPlayers(comets.getId()).stream().map(p -> p.name()).toList());
    }

    @Test
    void importRostersReplaceModePreservesKeptPlayerIdsAndLeavesOtherTeamsUntouched() {
        Team phoenix = seedTeam("Red Phoenix");
        Team comets = seedTeam("Blue Comets");
        TeamPlayer alex = seedPlayer(phoenix, "alex rivera");
        TeamPlayer oldMember = seedPlayer(phoenix, "Old Pilot");
        TeamPlayer cometMember = seedPlayer(comets, "Taylor Kim");

        UUID originalAlexId = alex.getId();

        RosterImportResult result = rosterService.importRosters(List.of(
                new RosterTeamInput("Red Phoenix", List.of("Alex Rivera", "Maya Lin"))
        ), true);

        assertEquals(1, result.teamsProcessed());
        assertEquals(0, result.teamsCreated());
        assertEquals(1, result.playersAdded());
        assertEquals(1, result.playersSkipped());
        assertEquals(1, result.playersRemoved());

        var phoenixPlayers = rosterService.getPlayers(phoenix.getId());
        assertEquals(2, phoenixPlayers.size());
        assertEquals(originalAlexId, phoenixPlayers.get(0).id());
        assertEquals("Alex Rivera", phoenixPlayers.get(0).name());
        assertEquals("Maya Lin", phoenixPlayers.get(1).name());
        assertFalse(storedPlayers.containsKey(oldMember.getId()));

        // Untouched team still has its roster
        var cometPlayers = rosterService.getPlayers(comets.getId());
        assertEquals(1, cometPlayers.size());
        assertEquals(cometMember.getId(), cometPlayers.get(0).id());
    }

    @Test
    void singleTeamBulkUpdateSupportsMergeAndReplace() {
        Team phoenix = seedTeam("Red Phoenix");
        TeamPlayer alex = seedPlayer(phoenix, "Alex Rivera");

        SingleTeamBulkResult merge = rosterService.bulkUpdatePlayers(
                phoenix.getId(),
                List.of("  Alex Rivera ", "Maya Lin", "", "Jordan Cruz", "maya lin"),
                false
        );
        assertEquals(2, merge.addedCount());
        assertEquals(2, merge.skippedCount());
        assertEquals(0, merge.removedCount());
        assertEquals(3, merge.players().size());

        SingleTeamBulkResult replaced = rosterService.bulkUpdatePlayers(
                phoenix.getId(),
                List.of("Alex Rivera", "Casey Wu"),
                true
        );
        assertEquals(1, replaced.addedCount());
        assertEquals(1, replaced.skippedCount());
        assertEquals(2, replaced.removedCount());
        assertEquals(2, replaced.players().size());
        assertTrue(replaced.players().stream().anyMatch(p -> p.id().equals(alex.getId())));
    }

    @Test
    void rejectsEmptyOrOversizedNames() {
        Team phoenix = seedTeam("Red Phoenix");

        assertThrows(ResponseStatusException.class,
                () -> rosterService.bulkUpdatePlayers(phoenix.getId(), List.of("   ", ""), false));

        String tooLong = "A".repeat(121);
        assertThrows(ResponseStatusException.class,
                () -> rosterService.bulkUpdatePlayers(phoenix.getId(), List.of(tooLong), false));

        assertThrows(ResponseStatusException.class,
                () -> rosterService.importRosters(List.of(new RosterTeamInput("Red Phoenix", List.of("  "))), false));
    }

    @Test
    void restControllerHandlesBulkImportCountsAndValidationErrors() throws Exception {
        Team phoenix = seedTeam("Red Phoenix");
        seedPlayer(phoenix, "Alex Rivera");

        mockMvc.perform(post("/api/teams/rosters/import")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "replaceExisting": false,
                                  "teams": [
                                    { "teamName": "Red Phoenix", "players": ["Alex Rivera", "Maya Lin"] },
                                    { "teamName": "Solar Flares", "players": ["Samir Patel"] }
                                  ]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.teamsProcessed").value(2))
                .andExpect(jsonPath("$.teamsCreated").value(1))
                .andExpect(jsonPath("$.playersAdded").value(2))
                .andExpect(jsonPath("$.playersSkipped").value(1));

        mockMvc.perform(get("/api/teams/rosters/counts"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$." + phoenix.getId()).value(2));

        mockMvc.perform(post("/api/teams/" + phoenix.getId() + "/players/bulk")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "names": ["  "],
                                  "replaceExisting": false
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Provide at least one player name."));
    }
}
