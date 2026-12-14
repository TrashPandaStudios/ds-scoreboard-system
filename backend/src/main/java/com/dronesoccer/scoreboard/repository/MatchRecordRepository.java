package com.dronesoccer.scoreboard.repository;

import com.dronesoccer.scoreboard.model.entity.MatchRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface MatchRecordRepository extends JpaRepository<MatchRecord, Long> {
    List<MatchRecord> findByOrderByCreatedAtDesc();
    List<MatchRecord> findByArenaIdOrderByCreatedAtDesc(Long arenaId);
    List<MatchRecord> findByStatusOrderByCreatedAtDesc(String status);

    // Only match metadata is needed for scoring, without loading every set record.
    record ScoringMatch(Long id, String matchAuditKey, String matchNumber, Long arenaId,
                        String tournamentName, String teamRed, String teamBlue, LocalDateTime createdAt) {}

    List<ScoringMatch> findScoringMatchesByStatusOrderByCreatedAtDescIdDesc(String status);
}
