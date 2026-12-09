package com.dronesoccer.scoreboard;

import com.dronesoccer.scoreboard.service.ScoreboardDiscoveryBeaconService;
import org.junit.jupiter.api.Test;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.*;

class ScoreboardDiscoveryBeaconTest {

    @Test
    void respondsToUdpDiscoverProbeWithAdvertisedPort() throws Exception {
        ScoreboardDiscoveryBeaconService beacon = new ScoreboardDiscoveryBeaconService(
                true, 0, 8089, "", 5000L
        );
        beacon.start();
        try {
            int boundPort = beacon.getBoundUdpPort();
            assertTrue(boundPort > 0, "Beacon should bind to an ephemeral UDP port");

            try (DatagramSocket client = new DatagramSocket()) {
                client.setSoTimeout(2000);
                byte[] probe = ScoreboardDiscoveryBeaconService.DISCOVER_PROBE.getBytes(StandardCharsets.UTF_8);
                DatagramPacket sendPacket = new DatagramPacket(
                        probe, probe.length, InetAddress.getLoopbackAddress(), boundPort
                );
                client.send(sendPacket);

                byte[] buf = new byte[256];
                DatagramPacket replyPacket = new DatagramPacket(buf, buf.length);
                client.receive(replyPacket);
                String reply = new String(replyPacket.getData(), 0, replyPacket.getLength(), StandardCharsets.UTF_8);

                assertEquals("{\"service\":\"ds-scoreboard\",\"port\":8089}", reply);
            }
        } finally {
            beacon.stop();
        }
    }

    @Test
    void includesExplicitHostWhenConfigured() {
        ScoreboardDiscoveryBeaconService beacon = new ScoreboardDiscoveryBeaconService(
                false, 45678, 8089, "192.168.50.10", 2000L
        );
        assertEquals("{\"service\":\"ds-scoreboard\",\"host\":\"192.168.50.10\",\"port\":8089}", beacon.buildBeaconJson());
    }
}
