"""Optional Host-Side LAN UDP Discovery Beacon (for Windows/macOS Docker Desktop).

Docker Desktop on Windows/macOS runs containers behind a virtual NAT bridge that
typically blocks outbound LAN UDP broadcasts from inside the container. Run this
lightweight zero-dependency script on your Windows/macOS host so all Pico W clickers
with `"server_host": "auto"` automatically discover your scoreboard's LAN IP & port.

(Not needed on native Linux `java -jar` or Docker Linux `network_mode: host`, where
the Spring Boot backend's built-in ScoreboardDiscoveryBeaconService broadcasts directly.)

Usage:
    python beacon.py --port 8089
"""

import argparse
import json
import socket
import time


def detect_lan_ip():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("10.255.255.255", 1))
        return sock.getsockname()[0]
    except OSError:
        return ""
    finally:
        sock.close()


def main():
    parser = argparse.ArgumentParser(description="Host LAN UDP discovery beacon for Pico W scorekeepers")
    parser.add_argument("--port", type=int, default=8089, help="Scoreboard HTTP port to advertise (default: 8089)")
    parser.add_argument("--udp-port", type=int, default=45678, help="UDP discovery port (default: 45678)")
    parser.add_argument("--host", default="", help="Optional explicit LAN IP override (auto-detected if omitted)")
    parser.add_argument("--interval", type=float, default=2.0, help="Broadcast interval in seconds")
    args = parser.parse_args()

    advertised_host = args.host.strip() or detect_lan_ip()
    payload = {"service": "ds-scoreboard", "port": args.port}
    if advertised_host:
        payload["host"] = advertised_host
    beacon_bytes = json.dumps(payload).encode("utf-8")

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    sock.bind(("0.0.0.0", args.udp_port))
    sock.settimeout(0.25)

    print(f"Broadcasting ds-scoreboard discovery on UDP :{args.udp_port} -> {payload}")
    print("Press Ctrl+C to stop.")

    last_send = 0.0
    try:
        while True:
            now = time.monotonic()
            if now - last_send >= args.interval:
                last_send = now
                try:
                    sock.sendto(beacon_bytes, ("255.255.255.255", args.udp_port))
                except OSError as exc:
                    print(f"[WARN] Broadcast failed: {exc}")

            try:
                data, addr = sock.recvfrom(256)
                if data.decode("utf-8", errors="ignore").strip().upper() == "DS-DISCOVER":
                    sock.sendto(beacon_bytes, addr)
                    print(f"[PROBE] Replied to {addr[0]}:{addr[1]} with {payload}")
            except socket.timeout:
                pass
    except KeyboardInterrupt:
        print("\nStopped beacon.")
    finally:
        sock.close()


if __name__ == "__main__":
    main()
