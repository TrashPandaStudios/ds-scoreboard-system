"""USB serial bridge from one wired Pico to the scoreboard Clickers API.

    python -m pip install pyserial
    python bridge.py --port COM4
"""

import argparse
import http.client
import json
import re
import time
import urllib.request

import serial


ACTIONS = ("SCORE_PLUS", "SCORE_MINUS", "PEN_PLUS", "PEN_MINUS")
POLL = b'{"poll":1}\n'


def http_json(method, url, payload=None, timeout=1.5):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def relay(base, msg):
    """Forward a Pico sync or button press and return one device state."""
    device_id = msg.get("deviceId")
    if not isinstance(device_id, str) or not re.fullmatch(r"USB-[0-9A-F]{6}", device_id):
        return None

    if "action" in msg:
        if msg["action"] not in ACTIONS or not msg.get("commandId"):
            return None
        endpoint = "command"
        payload = {"action": msg["action"], "commandId": msg["commandId"]}
        attempts = 2
    elif msg.get("firmwareVersion"):
        endpoint = "sync"
        payload = {"firmwareVersion": msg["firmwareVersion"]}
        if "requestedArenaId" in msg and msg.get("requestedSide") in ("RED", "BLUE"):
            payload["requestedArenaId"] = msg["requestedArenaId"]
            payload["requestedSide"] = msg["requestedSide"]
        attempts = 1
    else:
        return None

    url = f"{base}/api/devices/{device_id}/{endpoint}"
    # A lost response may follow a successful change. Reuse the commandId.
    for attempt in range(attempts):
        try:
            state = http_json("POST", url, payload)
            if not isinstance(state, dict) or state.get("deviceId") != device_id:
                raise ValueError("Invalid device response")
            # Keep the serial frame small and compatible with the OLED's 8x8 font.
            label = str(state.get("label") or "")[:16]
            state["label"] = label.encode("ascii", "replace").decode("ascii")
            if endpoint == "command" or "requestedArenaId" in payload:
                state["ack"] = True
            return state
        except (OSError, http.client.HTTPException, ValueError) as exc:
            if attempt + 1 == attempts:
                print(f"[WARN] {device_id} {endpoint} failed: {exc}")
                return {"deviceId": device_id, "error": "NO SRV"}


def run_bridge(ser, base, poll_interval):
    next_poll = 0.0
    last_assignment = None
    pending = b""
    while True:
        now = time.monotonic()
        if now >= next_poll:
            # The board may have booted before the serial port opened. Require a
            # fresh reply for each sync so a stopped Pico can't stay online.
            ser.write(POLL)
            next_poll = now + poll_interval

        chunk = ser.readline()
        if not chunk:
            continue
        pending += chunk
        if not pending.endswith(b"\n"):
            if len(pending) > 1024:
                pending = b""
            continue
        line = pending.decode("utf-8", errors="replace").strip()
        pending = b""
        if not line.startswith("{"):
            if line:
                print(f"[PICO] {line}")
            if ">>>" in line or "Traceback" in line:
                print("[HINT] Check that main.py is running on the Pico, then reconnect.")
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            continue
        if not isinstance(msg, dict):
            continue
        if "cmd" in msg:
            print("[WARN] Old USB firmware. Upload the current main.py and sh1106.py.")
            continue
        if "action" in msg:
            # A press can wait in the serial buffer while HTTP is in flight.
            # Drop it if that request failed or returned a different assignment.
            displayed = (msg.get("deviceId"), msg.get("arenaId"), msg.get("side"))
            if not displayed[1] or displayed != last_assignment:
                print("[WARN] Ignored press without a matching live assignment.")
                continue

        state = relay(base, msg)
        if state is None:
            continue
        ser.write((json.dumps(state, separators=(",", ":")) + "\n").encode("ascii"))
        if "error" in state:
            last_assignment = None
            continue
        active = state.get("assigned") and state.get("phase") != "NO_ARENA"
        assignment = (state["deviceId"], state.get("arenaId") if active else None, state.get("side"))
        if assignment != last_assignment or "action" in msg:
            location = f"A{assignment[1]} {assignment[2]}" if active else state.get("phase")
            print(f"[{assignment[0]}] {location} {msg.get('action', 'sync')} "
                  f"score={state.get('score')} pen={state.get('penalties')}")
            last_assignment = assignment


def main():
    parser = argparse.ArgumentParser(description="Pico USB serial bridge for ds-scoreboard-flash")
    parser.add_argument("--port", required=True, help="Serial port (e.g. COM4 or /dev/ttyACM0)")
    parser.add_argument("--server", default="http://127.0.0.1:8089", help="Scoreboard base URL (default %(default)s)")
    parser.add_argument("--poll-ms", type=int, default=400, help="State sync interval in ms (default 400)")
    parser.add_argument("--arena", type=int, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.arena is not None:
        print("[WARN] --arena is ignored. Assign the device in /master -> Clickers.")
    if not 0 < args.poll_ms < 4000:
        parser.error("--poll-ms must be positive and below the 4 second Pico timeout")

    base = args.server.rstrip("/")
    print(f"Opening {args.port} -> {base}. Press Ctrl+C to stop.")
    try:
        with serial.Serial(args.port, 115200, timeout=0.05, write_timeout=1) as ser:
            ser.reset_input_buffer()
            run_bridge(ser, base, args.poll_ms / 1000)
    except KeyboardInterrupt:
        pass
    except serial.SerialException as exc:
        parser.exit(1, f"USB connection failed: {exc}\n")


if __name__ == "__main__":
    main()
