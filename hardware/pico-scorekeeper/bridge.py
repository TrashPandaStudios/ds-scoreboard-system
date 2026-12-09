"""Optional PC USB-Serial <-> ds-scoreboard-flash HTTP bridge.

Connects one or more Pico W scorekeeper boards over USB Serial to a running
ds-scoreboard-flash server so button presses update the real scoreboard and
the Pico OLED stays synced with the authoritative match state.

Usage:
    pip install pyserial
    python bridge.py --port COM4 --server http://localhost:8080 --arena 1
"""

import argparse
import json
import time
import urllib.error
import urllib.request

import serial


def http_json(method, url, payload=None, timeout=1.5):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def push_state_to_pico(ser, state):
    compact = {
        "r": state.get("redScore", 0),
        "b": state.get("blueScore", 0),
        "rp": state.get("redPenalties", 0),
        "bp": state.get("bluePenalties", 0),
        "p": state.get("phase", "IDLE"),
    }
    ser.write((json.dumps(compact) + "\n").encode("utf-8"))


def main():
    parser = argparse.ArgumentParser(description="Pico W USB Serial bridge for ds-scoreboard-flash")
    parser.add_argument("--port", required=True, help="Serial port (e.g. COM4 or /dev/ttyACM0)")
    parser.add_argument("--server", default="http://localhost:8080", help="Scoreboard base URL")
    parser.add_argument("--arena", type=int, default=1, help="Default arena ID to sync")
    parser.add_argument("--poll-ms", type=int, default=300, help="State sync poll interval (ms)")
    args = parser.parse_args()

    base = args.server.rstrip("/")
    poll_interval = args.poll_ms / 1000.0
    last_poll = 0.0
    server_ok = None
    repl_warned = False

    print(f"Opening {args.port} -> {base} (Arena {args.arena})...")
    with serial.Serial(args.port, 115200, timeout=0.05) as ser:
        print("Connected! Press Ctrl+C to stop.")
        while True:
            # 1. Read any incoming button command lines from Pico
            raw = ser.readline()
            if raw:
                line = raw.decode("utf-8", errors="ignore").strip()
                if line.startswith("{"):
                    try:
                        msg = json.loads(line)
                    except ValueError:
                        msg = None
                    if msg and "cmd" in msg:
                        arena_id = int(msg.get("arena", args.arena))
                        cmd_payload = {
                            "type": msg["cmd"],
                            "commandId": f"usb-{args.port}-{msg.get('seq', int(time.time() * 1000))}",
                        }
                        try:
                            state = http_json("POST", f"{base}/api/arenas/{arena_id}/command", cmd_payload)
                            push_state_to_pico(ser, state)
                            print(f"[A{arena_id}] {msg['cmd']} -> RED {state.get('redScore')}/{state.get('redPenalties')} | BLUE {state.get('blueScore')}/{state.get('bluePenalties')}")
                        except (urllib.error.URLError, TimeoutError) as exc:
                            print(f"[WARN] Command failed: {exc}")
                elif line:
                    print(f"[PICO] {line}")
                    if not repl_warned and (">>>" in line or "Traceback" in line or "SyntaxError" in line):
                        repl_warned = True
                        print("[HINT] The Pico appears to be at the MicroPython REPL instead of running main.py.")
                        print("       Unplug/replug the Pico USB cable (and confirm main.py is saved on the Pico).")

            # 2. Periodically pull authoritative arena state down to the OLED
            now = time.monotonic()
            if now - last_poll >= poll_interval:
                last_poll = now
                try:
                    state = http_json("GET", f"{base}/api/arenas/{args.arena}")
                    push_state_to_pico(ser, state)
                    if server_ok is not True:
                        server_ok = True
                        print(f"[SYNC] Connected to Arena {args.arena}: RED {state.get('redScore')}/{state.get('redPenalties')} | BLUE {state.get('blueScore')}/{state.get('bluePenalties')}")
                except (urllib.error.URLError, TimeoutError) as exc:
                    if server_ok is not False:
                        server_ok = False
                        print(f"[WARN] Cannot reach {base}/api/arenas/{args.arena}: {exc}")


if __name__ == "__main__":
    main()
