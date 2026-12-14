package com.dronesoccer.scoreboard.repository;

import com.dronesoccer.scoreboard.model.entity.TournamentBracket;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TournamentBracketRepository extends JpaRepository<TournamentBracket, Long> {
    record Summary(Long id, String name, boolean published) {}
    List<Summary> findAllByOrderByIdDesc();
    List<Summary> findByPublishedTrueOrderByIdDesc();
}
