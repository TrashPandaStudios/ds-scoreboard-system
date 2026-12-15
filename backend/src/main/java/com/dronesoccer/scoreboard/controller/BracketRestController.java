package com.dronesoccer.scoreboard.controller;

import com.dronesoccer.scoreboard.engine.ArenaManagerService;
import com.dronesoccer.scoreboard.model.dto.ArenaStateDTO;
import com.dronesoccer.scoreboard.model.dto.BracketDTO;
import com.dronesoccer.scoreboard.model.dto.BracketDTO.*;
import com.dronesoccer.scoreboard.repository.TournamentBracketRepository.Summary;
import com.dronesoccer.scoreboard.service.BracketService;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;

@RestController
@RequiredArgsConstructor
public class BracketRestController {
    private final BracketService service;
    private final ArenaManagerService arenas;

    @GetMapping("/api/public/brackets")
    public List<Summary> published() { return service.list(true); }

    @GetMapping("/api/public/brackets/{id}")
    public BracketDTO publicDraw(@PathVariable long id) { return service.get(id, true); }

    @GetMapping("/api/brackets")
    public List<Summary> all() { return service.list(false); }

    @GetMapping("/api/brackets/{id}")
    public BracketDTO draw(@PathVariable long id) { return service.get(id, false); }

    @PostMapping("/api/brackets")
    public BracketDTO create(@RequestBody Settings input) { return service.save(null, input); }

    @PutMapping("/api/brackets/{id}")
    public BracketDTO update(@PathVariable long id, @RequestBody Settings input) { return service.save(id, input); }

    @PostMapping("/api/brackets/{id}/matches/{key}/queue")
    public BracketDTO queue(@PathVariable long id, @PathVariable String key, @RequestBody Schedule input) {
        return service.schedule(id, key, input);
    }

    @PostMapping("/api/brackets/{id}/matches/{key}/load")
    public ArenaStateDTO load(@PathVariable long id, @PathVariable String key, @RequestBody Load input) {
        return arenas.loadBracketMatch(input.arenaId(), input.matchSessionId(),
                previousToken -> service.prepareLoad(id, key, input, previousToken));
    }

    @PutMapping("/api/brackets/{id}/matches/{key}")
    public BracketDTO score(@PathVariable long id, @PathVariable String key, @RequestBody Score input) {
        return service.record(id, key, input);
    }

    @DeleteMapping("/api/brackets/{id}/matches/{key}")
    public BracketDTO clear(@PathVariable long id, @PathVariable String key, @RequestParam long version) {
        return service.clear(id, key, version);
    }

    @ExceptionHandler(NoSuchElementException.class)
    @ResponseStatus(HttpStatus.NOT_FOUND)
    Map<String, String> missing() { return Map.of("error", "This bracket or match is unavailable."); }

    @ExceptionHandler(IllegalArgumentException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    Map<String, String> invalid(IllegalArgumentException ex) { return Map.of("error", ex.getMessage()); }

    @ExceptionHandler({IllegalStateException.class, OptimisticLockingFailureException.class})
    @ResponseStatus(HttpStatus.CONFLICT)
    Map<String, String> conflict() { return Map.of("error", "The bracket changed. Refresh it before saving."); }
}
