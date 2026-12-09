package com.dronesoccer.scoreboard.repository;

import com.dronesoccer.scoreboard.model.entity.ScorekeeperDevice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ScorekeeperDeviceRepository extends JpaRepository<ScorekeeperDevice, String> {
}
