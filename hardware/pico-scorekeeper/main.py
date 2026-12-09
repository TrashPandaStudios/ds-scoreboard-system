"""Drone Soccer Handheld Scorekeeper - Raspberry Pi Pico W (MicroPython, USB Serial).

Wiring (Pico W seated in breadboard Rows 1-20, USB port at top):
  OLED 1.3" SH1106 I2C:
    VCC -> 3V3(OUT) (Pin 36 / Row 5 Right)
    GND -> GND      (Pin 38 / Row 3 Right)
    SDA -> GP4      (Pin 6  / Row 6 Left)
    SCL -> GP5      (Pin 7  / Row 7 Left)

  Buttons (wired between GPIO and GND; uses internal PULL_UP):
    +1 SCORE   -> GP10 (Pin 14 / Row 14 Left)
    -1 SCORE   -> GP11 (Pin 15 / Row 15 Left)
    +1 PENALTY -> GP12 (Pin 16 / Row 16 Left)
    -1 PENALTY -> GP13 (Pin 17 / Row 17 Left)
    CONFIG     -> GP14 (Pin 19 / Row 19 Left, optional)

Behavior:
  - Boots in standalone TEST mode so you can immediately verify the OLED and all
    4 buttons in Thonny without connecting to the scoreboard server.
  - Every button press prints a JSON command line over USB Serial.
  - As soon as a host bridge sends a JSON state line over USB Serial, the OLED
    switches to SYNC mode and displays the authoritative Score & Penalties from
    ds-scoreboard-flash.
"""

from machine import I2C, Pin
import json
import select
import sys
import time
from sh1106 import SH1106_I2C

# --- Default Station Config (change per unit, or use optional CONFIG button) ---
ARENA_ID = 1
TEAM_SIDE = "RED"          # "RED" or "BLUE"
ROTATE_OLED_180 = False    # Set True if you mounted the OLED upside down
DEBOUNCE_MS = 180
SYNC_TIMEOUT_MS = 4000

# --- Hardware Setup ---
try:
    status_led = Pin("LED", Pin.OUT)
except Exception:
    status_led = Pin(25, Pin.OUT)

i2c = I2C(0, scl=Pin(5), sda=Pin(4), freq=400_000)

oled = None
found_addrs = i2c.scan()
print("INFO: I2C scan found:", [hex(a) for a in found_addrs])
for candidate in (0x3C, 0x3D):
    if candidate in found_addrs:
        oled = SH1106_I2C(128, 64, i2c, addr=candidate, col_offset=2, rotate180=ROTATE_OLED_180)
        print("INFO: SH1106 OLED initialized at", hex(candidate))
        break

if oled is None:
    print("WARN: No OLED detected on GP4(SDA)/GP5(SCL). Check VCC/GND/SDA/SCL wiring.")

BUTTONS = {
    "SCORE_PLUS": Pin(10, Pin.IN, Pin.PULL_UP),
    "SCORE_MINUS": Pin(11, Pin.IN, Pin.PULL_UP),
    "PEN_PLUS": Pin(12, Pin.IN, Pin.PULL_UP),
    "PEN_MINUS": Pin(13, Pin.IN, Pin.PULL_UP),
    "CONFIG": Pin(14, Pin.IN, Pin.PULL_UP),
}

# --- Runtime State ---
arena_id = ARENA_ID
team_side = TEAM_SIDE.upper()
score = 0
penalties = 0
phase = "TEST"
synced = False
last_sync_ms = 0
cmd_seq = 0
led_off_at_ms = 0

last_btn_state = {name: 1 for name in BUTTONS}
last_btn_ms = {name: 0 for name in BUTTONS}

serial_poll = select.poll()
serial_poll.register(sys.stdin, select.POLLIN)
rx_buf = ""


def flash_led(duration_ms=90):
    global led_off_at_ms
    status_led.value(1)
    led_off_at_ms = time.ticks_add(time.ticks_ms(), duration_ms)


def emit_command(cmd_type):
    global cmd_seq
    cmd_seq += 1
    payload = {
        "cmd": cmd_type,
        "arena": arena_id,
        "side": team_side,
        "seq": cmd_seq,
    }
    print(json.dumps(payload))


def draw_centered_big(text, area_x, area_w, y):
    scale = 3 if len(text) <= 2 else 2
    text_w = len(text) * 8 * scale
    x = area_x + max(0, (area_w - text_w) // 2)
    oled.text_scaled(text, x, y, scale=scale, color=1)


def render_oled():
    if oled is None:
        return
    oled.fill(0)

    # Top header bar (inverted white bar with black text)
    oled.fill_rect(0, 0, 128, 12, 1)
    left_label = "A{} {}".format(arena_id, team_side)
    right_label = "OK" if synced else "TEST"
    oled.text(left_label, 3, 2, 0)
    oled.text(right_label, 125 - len(right_label) * 8, 2, 0)

    # Vertical split between Score (left) and Penalties (right)
    oled.vline(64, 13, 51, 1)

    # Column headings
    oled.text("SCORE", 12, 16, 1)
    oled.text("PEN", 84, 16, 1)

    # Large glanceable numbers
    draw_centered_big(str(score), 0, 63, 30)
    draw_centered_big(str(penalties), 65, 63, 30)

    oled.show()


def handle_button(name):
    global score, penalties, arena_id, team_side

    if name == "CONFIG":
        # Toggle RED <-> BLUE; if wrapping back to RED, advance Arena 1..4
        if team_side == "RED":
            team_side = "BLUE"
        else:
            team_side = "RED"
            arena_id = (arena_id % 4) + 1
        print("INFO: Switched to Arena", arena_id, team_side)
        flash_led(150)
        render_oled()
        return

    cmd_map = {
        "SCORE_PLUS": "ADD_{}_SCORE".format(team_side),
        "SCORE_MINUS": "SUB_{}_SCORE".format(team_side),
        "PEN_PLUS": "ADD_{}_PENALTY".format(team_side),
        "PEN_MINUS": "SUB_{}_PENALTY".format(team_side),
    }
    emit_command(cmd_map[name])
    flash_led(90)

    # Update local counters immediately for standalone hardware testing & snappy feel
    if name == "SCORE_PLUS":
        score += 1
    elif name == "SCORE_MINUS":
        score = max(0, score - 1)
    elif name == "PEN_PLUS":
        penalties += 1
    elif name == "PEN_MINUS":
        penalties = max(0, penalties - 1)

    render_oled()


def process_serial_line(line):
    global score, penalties, phase, synced, last_sync_ms
    line = line.strip()
    if not line or not line.startswith("{"):
        return
    try:
        data = json.loads(line)
    except ValueError:
        return

    if team_side == "RED":
        new_score = data.get("r", data.get("redScore", score))
        new_pen = data.get("rp", data.get("redPenalties", penalties))
    else:
        new_score = data.get("b", data.get("blueScore", score))
        new_pen = data.get("bp", data.get("bluePenalties", penalties))

    new_phase = data.get("p", data.get("phase", phase))
    changed = (not synced) or (new_score != score) or (new_pen != penalties) or (new_phase != phase)

    score = int(new_score)
    penalties = int(new_pen)
    phase = str(new_phase)
    synced = True
    last_sync_ms = time.ticks_ms()

    if changed:
        render_oled()


def poll_usb_serial():
    global rx_buf
    while serial_poll.poll(0):
        ch = sys.stdin.read(1)
        if not ch:
            break
        if ch == "\n":
            process_serial_line(rx_buf)
            rx_buf = ""
        elif ch != "\r":
            if len(rx_buf) < 256:
                rx_buf += ch


# --- Boot Screen & Main Loop ---
flash_led(200)
render_oled()
print("READY: Arena {} {} scorekeeper online. Press buttons to test.".format(arena_id, team_side))

while True:
    now = time.ticks_ms()

    # Turn off status LED after blink window
    if led_off_at_ms and time.ticks_diff(now, led_off_at_ms) >= 0:
        status_led.value(0)
        led_off_at_ms = 0

    # Check button edges (active-low: 1 -> 0)
    for name, pin in BUTTONS.items():
        val = pin.value()
        if last_btn_state[name] == 1 and val == 0:
            if time.ticks_diff(now, last_btn_ms[name]) >= DEBOUNCE_MS:
                last_btn_ms[name] = now
                handle_button(name)
        last_btn_state[name] = val

    # Receive live state updates over USB Serial if bridge is running
    poll_usb_serial()

    # Drop back to TEST indicator if host bridge disconnects
    if synced and time.ticks_diff(now, last_sync_ms) > SYNC_TIMEOUT_MS:
        synced = False
        render_oled()

    time.sleep_ms(10)
