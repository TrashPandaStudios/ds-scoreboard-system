package com.dronesoccer.scoreboard.controller;

import com.dronesoccer.scoreboard.model.dto.TopScorersDTO;
import com.dronesoccer.scoreboard.model.entity.AuditLogEntry;
import com.dronesoccer.scoreboard.model.entity.MatchRecord;
import com.dronesoccer.scoreboard.repository.AuditLogEntryRepository;
import com.dronesoccer.scoreboard.repository.MatchRecordRepository;
import com.dronesoccer.scoreboard.service.TopScorersService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/matches")
@RequiredArgsConstructor
public class MatchHistoryRestController {

    private final MatchRecordRepository matchRecordRepository;
    private final AuditLogEntryRepository auditLogEntryRepository;
    private final TopScorersService topScorersService;

    @GetMapping
    public ResponseEntity<List<MatchRecord>> getAllMatches() {
        return ResponseEntity.ok(matchRecordRepository.findByOrderByCreatedAtDesc());
    }

    @GetMapping("/top-scorers")
    public ResponseEntity<TopScorersDTO> getTopScorers(@RequestParam(required = false) String tournament) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(topScorersService.getReport(tournament));
    }

    @GetMapping("/{id}")
    public ResponseEntity<MatchRecord> getMatchById(@PathVariable Long id) {
        return matchRecordRepository.findById(id)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/arena/{arenaId}")
    public ResponseEntity<List<MatchRecord>> getMatchesByArena(@PathVariable Long arenaId) {
        return ResponseEntity.ok(matchRecordRepository.findByArenaIdOrderByCreatedAtDesc(arenaId));
    }

    @GetMapping("/{id}/audit-logs")
    public ResponseEntity<List<AuditLogEntry>> getMatchAuditLogs(@PathVariable Long id) {
        return matchRecordRepository.findById(id)
                .map(match -> ResponseEntity.ok().cacheControl(CacheControl.noStore())
                        .body(auditLogEntryRepository.findForMatch(id, match.getMatchAuditKey())))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }

    @GetMapping("/audit-logs")
    public ResponseEntity<List<AuditLogEntry>> getAuditLogs(@RequestParam(required = false) Long arenaId) {
        if (arenaId != null) {
            return ResponseEntity.ok(auditLogEntryRepository.findTop50ByArenaIdOrderByTimestampDesc(arenaId));
        }
        return ResponseEntity.ok(auditLogEntryRepository.findTop50ByOrderByTimestampDesc());
    }
}
