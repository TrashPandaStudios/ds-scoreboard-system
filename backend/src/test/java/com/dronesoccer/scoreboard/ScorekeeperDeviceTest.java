package com.dronesoccer.scoreboard;

import com.dronesoccer.scoreboard.config.PublicPortalProperties;
import com.dronesoccer.scoreboard.config.PublicPortalSecurity;
import com.dronesoccer.scoreboard.controller.ScorekeeperDeviceRestController;
import com.dronesoccer.scoreboard.engine.ArenaManagerService;
import com.dronesoccer.scoreboard.engine.ArenaMatchEngine;
import com.dronesoccer.scoreboard.model.dto.*;
import com.dronesoccer.scoreboard.model.entity.ScorekeeperDevice;
import com.dronesoccer.scoreboard.repository.ScorekeeperDeviceRepository;
import com.dronesoccer.scoreboard.service.ScorekeeperDeviceService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class ScorekeeperDeviceTest {

    private ScorekeeperDeviceRepository repository;
    private ArenaManagerService arenaManagerService;
    private ScorekeeperDeviceService service;
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        repository = mock(ScorekeeperDeviceRepository.class);
        arenaManagerService = mock(ArenaManagerService.class);
        when(repository.findAll()).thenReturn(List.of());
        when(repository.findById(any())).thenReturn(Optional.empty());
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        service = new ScorekeeperDeviceService(repository, arenaManagerService);
        ScorekeeperDeviceRestController controller = new ScorekeeperDeviceRestController(service);
        mockMvc = MockMvcBuilders.standaloneSetup(controller).build();
    }

    @Test
    void syncAutoRegistersUnassignedDeviceAndIgnoresCommandsUntilAssigned() throws Exception {
        mockMvc.perform(post("/api/devices/a1b2c3/sync")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rssi\":-58,\"firmwareVersion\":\"1.1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.deviceId").value("A1B2C3"))
                .andExpect(jsonPath("$.label").value("Clicker B2C3"))
                .andExpect(jsonPath("$.assigned").value(false))
                .andExpect(jsonPath("$.phase").value("UNASSIGNED"))
                .andExpect(jsonPath("$.identify").value(false));

        // Unassigned device command must not dispatch to any arena
        mockMvc.perform(post("/api/devices/a1b2c3/command")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"SCORE_PLUS\",\"commandId\":\"cmd-1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assigned").value(false));

        verify(arenaManagerService, never()).processCommand(any(), any());
    }

    @Test
    void assignedDeviceDispatchesMappedCommandAndReturnsLiveTeamCounts() throws Exception {
        ArenaMatchEngine engine = mock(ArenaMatchEngine.class);
        when(engine.getArenaName()).thenReturn("Arena 2");
        when(engine.toDTO()).thenReturn(ArenaStateDTO.builder()
                .arenaId(2L)
                .arenaName("Arena 2")
                .redScore(3)
                .redPenalties(1)
                .blueScore(5)
                .bluePenalties(2)
                .phase(MatchPhase.NORMAL_PHASE)
                .build());
        when(arenaManagerService.findArena(2L)).thenReturn(engine);

        service.syncDevice("4f2a1c", DeviceSyncRequest.builder()
                .rssi(-62)
                .batteryPercent(84)
                .batteryVoltage(3.984)
                .build(), "192.168.1.50");

        mockMvc.perform(put("/api/devices/4F2A1C")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"label\":\"Clicker #04\",\"arenaId\":2,\"teamSide\":\"BLUE\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.label").value("Clicker #04"))
                .andExpect(jsonPath("$.arenaId").value(2))
                .andExpect(jsonPath("$.teamSide").value("BLUE"))
                .andExpect(jsonPath("$.online").value(true))
                .andExpect(jsonPath("$.batteryPercent").value(84))
                .andExpect(jsonPath("$.batteryVoltage").value(3.98));

        mockMvc.perform(post("/api/devices/4F2A1C/command")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"SCORE_PLUS\",\"commandId\":\"picow-4F2A1C-9\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assigned").value(true))
                .andExpect(jsonPath("$.arenaId").value(2))
                .andExpect(jsonPath("$.side").value("BLUE"))
                .andExpect(jsonPath("$.score").value(5))
                .andExpect(jsonPath("$.penalties").value(2))
                .andExpect(jsonPath("$.phase").value("NORMAL_PHASE"));

        ArgumentCaptor<MatchControlCommand> captor = ArgumentCaptor.forClass(MatchControlCommand.class);
        verify(arenaManagerService).processCommand(eq(2L), captor.capture());
        assertEquals(MatchControlCommand.CommandType.ADD_BLUE_SCORE, captor.getValue().getType());
        assertEquals("picow-4F2A1C-9", captor.getValue().getCommandId());
    }

    @Test
    void identifyFlagIsActiveUntilDurationExpires() throws Exception {
        service.syncDevice("BEEF01", DeviceSyncRequest.builder().rssi(-55).build(), "192.168.1.51");

        mockMvc.perform(post("/api/devices/BEEF01/identify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"durationMs\":5000}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.identifying").value(true));

        mockMvc.perform(post("/api/devices/BEEF01/sync")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rssi\":-55}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.identify").value(true));
    }

    @Test
    void unassignAllClearsEveryRegisteredDevice() throws Exception {
        service.syncDevice("DEV001", null, "10.0.0.2");
        service.updateDevice("DEV001", DeviceUpdateRequest.builder().arenaId(1L).teamSide("RED").build());

        mockMvc.perform(post("/api/devices/unassign-all"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].arenaId").doesNotExist())
                .andExpect(jsonPath("$[0].teamSide").doesNotExist());
    }

    @Test
    void deviceEndpointsAreBlockedOnPublicPortal() {
        PublicPortalSecurity security = new PublicPortalSecurity(new PublicPortalProperties());
        assertFalse(security.isAllowedPublicApiPath("/api/devices"));
        assertFalse(security.isAllowedPublicApiPath("/api/devices/4F2A1C/sync"));
        assertFalse(security.isAllowedPublicApiPath("/api/devices/4F2A1C/command"));
    }
}
