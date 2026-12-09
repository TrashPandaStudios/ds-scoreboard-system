package com.dronesoccer.scoreboard.service;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Lightweight LAN UDP discovery beacon for wireless Pico W scorekeeper clickers.
 *
 * - Periodically broadcasts a small JSON beacon on UDP port 45678 so clickers on the
 *   same subnet auto-discover the scoreboard server IP & HTTP port without manual config.
 * - Also listens for direct "DS-DISCOVER" UDP probes and replies immediately with the
 *   same beacon payload.
 */
@Slf4j
@Service
public class ScoreboardDiscoveryBeaconService {

    public static final String DISCOVER_PROBE = "DS-DISCOVER";

    private final boolean enabled;
    private final int udpPort;
    private final int advertisePort;
    private final String advertiseHost;
    private final long intervalMs;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private DatagramSocket socket;
    private Thread listenerThread;
    private ScheduledExecutorService broadcastScheduler;

    public ScoreboardDiscoveryBeaconService(
            @Value("${scoreboard.discovery.enabled:true}") boolean enabled,
            @Value("${scoreboard.discovery.udp-port:45678}") int udpPort,
            @Value("${scoreboard.discovery.advertise-port:${server.port:8080}}") int advertisePort,
            @Value("${scoreboard.discovery.advertise-host:}") String advertiseHost,
            @Value("${scoreboard.discovery.interval-ms:2000}") long intervalMs
    ) {
        this.enabled = enabled;
        this.udpPort = udpPort;
        this.advertisePort = advertisePort;
        this.advertiseHost = advertiseHost != null ? advertiseHost.trim() : "";
        this.intervalMs = Math.max(500L, intervalMs);
    }

    @PostConstruct
    public void start() {
        if (!enabled) {
            log.info("Scorekeeper UDP discovery beacon is disabled.");
            return;
        }
        try {
            socket = new DatagramSocket(udpPort);
            socket.setBroadcast(true);
            socket.setSoTimeout(1000);
        } catch (SocketException ex) {
            log.warn("Could not bind scorekeeper UDP discovery port {}: {} (auto-discovery disabled).",
                    udpPort, ex.getMessage());
            return;
        }

        running.set(true);

        listenerThread = new Thread(this::listenLoop, "DS-DiscoveryListener");
        listenerThread.setDaemon(true);
        listenerThread.start();

        broadcastScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "DS-DiscoveryBeacon");
            t.setDaemon(true);
            return t;
        });
        broadcastScheduler.scheduleAtFixedRate(this::sendBroadcastBeacon, 500, intervalMs, TimeUnit.MILLISECONDS);

        log.info("Scorekeeper UDP discovery beacon listening on UDP {} (advertising HTTP port {}).",
                socket.getLocalPort(), advertisePort);
    }

    public int getBoundUdpPort() {
        return socket != null ? socket.getLocalPort() : -1;
    }

    public String buildBeaconJson() {
        if (!advertiseHost.isEmpty()) {
            return String.format("{\"service\":\"ds-scoreboard\",\"host\":\"%s\",\"port\":%d}",
                    escapeJson(advertiseHost), advertisePort);
        }
        return String.format("{\"service\":\"ds-scoreboard\",\"port\":%d}", advertisePort);
    }

    private void listenLoop() {
        byte[] buf = new byte[256];
        while (running.get() && socket != null && !socket.isClosed()) {
            try {
                DatagramPacket packet = new DatagramPacket(buf, buf.length);
                socket.receive(packet);
                String msg = new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8).trim();
                if (DISCOVER_PROBE.equalsIgnoreCase(msg)) {
                    byte[] reply = buildBeaconJson().getBytes(StandardCharsets.UTF_8);
                    DatagramPacket response = new DatagramPacket(reply, reply.length, packet.getAddress(), packet.getPort());
                    socket.send(response);
                }
            } catch (SocketTimeoutException ignored) {
                // Normal loop timeout to check running flag
            } catch (Exception ex) {
                if (running.get()) {
                    log.debug("Discovery listener error: {}", ex.getMessage());
                }
            }
        }
    }

    private void sendBroadcastBeacon() {
        if (!running.get() || socket == null || socket.isClosed()) {
            return;
        }
        try {
            byte[] payload = buildBeaconJson().getBytes(StandardCharsets.UTF_8);
            InetAddress broadcastAddr = InetAddress.getByName("255.255.255.255");
            DatagramPacket packet = new DatagramPacket(payload, payload.length, broadcastAddr, udpPort > 0 ? udpPort : socket.getLocalPort());
            socket.send(packet);
        } catch (Exception ex) {
            log.debug("Discovery broadcast skipped: {}", ex.getMessage());
        }
    }

    private static String escapeJson(String input) {
        return input.replace("\\", "\\\\").replace("\"", "\\\"");
    }

    @PreDestroy
    public void stop() {
        running.set(false);
        if (broadcastScheduler != null) {
            broadcastScheduler.shutdownNow();
        }
        if (socket != null && !socket.isClosed()) {
            socket.close();
        }
        if (listenerThread != null) {
            listenerThread.interrupt();
        }
    }
}
