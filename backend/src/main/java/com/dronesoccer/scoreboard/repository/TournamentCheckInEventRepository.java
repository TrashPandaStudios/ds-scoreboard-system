package com.dronesoccer.scoreboard.repository;

import com.dronesoccer.scoreboard.model.entity.TournamentCheckInEvent;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TournamentCheckInEventRepository extends JpaRepository<TournamentCheckInEvent, Long> {
    List<TournamentCheckInEvent> findAllByOrderByIdDesc();
}
