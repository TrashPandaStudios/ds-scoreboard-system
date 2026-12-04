package com.dronesoccer.scoreboard.repository;

import com.dronesoccer.scoreboard.model.entity.TournamentAttendance;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface TournamentAttendanceRepository extends JpaRepository<TournamentAttendance, String> {
    List<TournamentAttendance> findByEventId(long eventId);

    @Modifying
    @Query(value = """
            insert into tournament_attendance (check_in_key, event_id, team_id, revision, player_ids)
            values (:key, :event, :team, :revision, :ids) on conflict (check_in_key) do nothing
            """, nativeQuery = true)
    int insert(@Param("key") String key, @Param("event") long event, @Param("team") long team,
               @Param("revision") String revision, @Param("ids") String ids);

    @Modifying
    @Query(value = """
            update tournament_attendance set revision = :revision, player_ids = :ids
            where check_in_key = :key and revision = :expected
            """, nativeQuery = true)
    int update(@Param("key") String key, @Param("expected") String expected,
               @Param("revision") String revision, @Param("ids") String ids);

    @Modifying
    @Query("delete from TournamentAttendance entry where entry.checkInKey = :key and entry.revision = :revision")
    int remove(@Param("key") String key, @Param("revision") String revision);
}
