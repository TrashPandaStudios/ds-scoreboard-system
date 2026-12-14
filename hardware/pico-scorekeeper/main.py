"""Drone Soccer Handheld Scorekeeper - Pico or Pico W (MicroPython, USB serial).

Wiring (Pico seated in breadboard Rows 1-20, USB port at top):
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

Upload this file and sh1106.py. TEST is local until bridge.py first polls the
board. After that /master -> Clickers owns the assignment and all counts.
"""

from machine import I2C, Pin, unique_id
import json
import os
import select
import sys
import time
import ubinascii
from sh1106 import SH1106_I2C

FIRMWARE_VERSION = "usb-1.0"
DEVICE_ID = "USB-" + ubinascii.hexlify(unique_id()).decode().upper()[-6:]
# The arena deduplicates commands even across a quick reboot of the Pico.
BOOT_ID = ubinascii.hexlify(os.urandom(8)).decode()
DEBOUNCE_MS = 180
SYNC_TIMEOUT_MS = 4000

try:
    with open("config.json") as config_file:
        ROTATE_OLED_180 = bool(json.load(config_file).get("rotate_180", False))
except (OSError, ValueError, AttributeError):
    ROTATE_OLED_180 = False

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
arena_id = 1
team_side = "RED"
device_label = "Clicker " + DEVICE_ID[-4:]
score = 0
penalties = 0
status = "TEST"
last_response_ms = None
identify = False
inverted = False
last_blink_ms = 0
cmd_seq = 0
led_off_at_ms = None

last_btn_state = {name: pin.value() for name, pin in BUTTONS.items()}
last_btn_ms = {name: None for name in BUTTONS}

serial_poll = select.poll()
serial_poll.register(sys.stdin, select.POLLIN)
rx_buf = ""


def flash_led(duration_ms=90):
    global led_off_at_ms
    status_led.value(1)
    led_off_at_ms = time.ticks_add(time.ticks_ms(), duration_ms)


def send_sync(requested_arena=None, requested_side=None):
    payload = {"deviceId": DEVICE_ID, "firmwareVersion": FIRMWARE_VERSION}
    if requested_arena is not None:
        payload["requestedArenaId"] = requested_arena
        payload["requestedSide"] = requested_side
    print(json.dumps(payload))


def draw_centered_big(text, area_x, area_w, y):
    scale = 3 if len(text) <= 2 else 2
    if len(text) * 8 * scale > area_w:
        scale = 1
    text_w = len(text) * 8 * scale
    x = area_x + max(0, (area_w - text_w) // 2)
    oled.text_scaled(text, x, y, scale=scale, color=1)


def render_oled():
    if oled is None:
        return
    oled.invert(inverted)
    oled.fill(0)
    oled.fill_rect(0, 0, 128, 12, 1)

    if identify or arena_id is None:
        title = "IDENTIFY!" if identify else "UNASSIGNED"
        oled.text(title, (128 - len(title) * 8) // 2, 2, 0)
        draw_centered_big(DEVICE_ID[4:], 0, 128, 18)
        label = device_label[:16]
        oled.text(label, (128 - len(label) * 8) // 2, 40, 1)
        line = DEVICE_ID if status == "OK" else status
        oled.text(line, (128 - len(line) * 8) // 2, 54, 1)
        oled.show()
        return

    oled.text("A{} {}".format(arena_id, team_side), 3, 2, 0)
    oled.text(status, 125 - len(status) * 8, 2, 0)
    oled.vline(64, 13, 51, 1)
    oled.text("SCORE", 12, 16, 1)
    oled.text("PEN", 84, 16, 1)
    draw_centered_big(str(score), 0, 63, 30)
    draw_centered_big(str(penalties), 65, 63, 30)
    oled.show()


def handle_button(name):
    global score, penalties, arena_id, team_side, cmd_seq

    if status not in ("TEST", "OK", "NO ARENA"):
        return

    if name == "CONFIG":
        if arena_id is None:
            next_arena, next_side = 1, "RED"
        elif team_side == "RED":
            next_arena, next_side = arena_id, "BLUE"
        else:
            next_arena, next_side = arena_id % 4 + 1, "RED"
        if status == "TEST":
            arena_id, team_side = next_arena, next_side
            flash_led(150)
            render_oled()
        else:
            send_sync(next_arena, next_side)
        return

    if status != "TEST":
        if status == "OK" and arena_id is not None:
            cmd_seq += 1
            print(json.dumps({
                "deviceId": DEVICE_ID,
                "arenaId": arena_id,
                "side": team_side,
                "action": name,
                "commandId": "{}-{}-{}".format(DEVICE_ID, BOOT_ID, cmd_seq),
            }))
        return

    # Standalone presses never go to the server, even if a bridge starts later.
    print("TEST:", name)
    flash_led()
    if name == "SCORE_PLUS":
        score += 1
    elif name == "SCORE_MINUS":
        score = max(0, score - 1)
    elif name == "PEN_PLUS":
        penalties += 1
    elif name == "PEN_MINUS":
        penalties = max(0, penalties - 1)

    render_oled()


def set_offline(reason):
    global status, identify, inverted, led_off_at_ms
    if status != reason:
        status = reason
        identify = inverted = False
        led_off_at_ms = None
        status_led.value(0)
        render_oled()


def process_serial_line(line):
    global arena_id, team_side, device_label, score, penalties, status
    global last_response_ms, identify, inverted

    try:
        data = json.loads(line)
    except ValueError:
        return
    if not isinstance(data, dict):
        return

    # A poll works even if the bridge missed the boot message. Only a server
    # response can unlock the buttons or renew the last confirmed state.
    if data.get("poll"):
        if status == "TEST":
            arena_id = team_side = None
            score = penalties = 0
            last_response_ms = time.ticks_ms()
            set_offline("SYNC")
        send_sync()
        return
    if data.get("deviceId") != DEVICE_ID:
        return
    if data.get("error"):
        last_response_ms = time.ticks_ms()
        set_offline("NO SRV")
        return

    if not isinstance(data.get("assigned"), bool):
        return
    arena, side = None, None
    if data["assigned"]:
        arena, side = data.get("arenaId"), data.get("side")
        if not isinstance(arena, int) or arena <= 0 or side not in ("RED", "BLUE"):
            return
    if not isinstance(data.get("score"), int) or not isinstance(data.get("penalties"), int):
        return
    last_response_ms = time.ticks_ms()
    new_status = "NO ARENA" if data.get("phase") == "NO_ARENA" else "OK"
    state = (arena, side, str(data.get("label") or device_label), data["score"],
             data["penalties"], bool(data.get("identify")), new_status)
    if state != (arena_id, team_side, device_label, score, penalties, identify, status):
        arena_id, team_side, device_label, score, penalties, identify, status = state
        if not identify:
            inverted = False
            status_led.value(0)
        render_oled()
    if data.get("ack") and status == "OK" and arena_id is not None:
        flash_led(100)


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
            if len(rx_buf) < 384:
                rx_buf += ch


def tick():
    global inverted, last_blink_ms, led_off_at_ms
    poll_usb_serial()
    now = time.ticks_ms()

    if last_response_ms is not None and time.ticks_diff(now, last_response_ms) > SYNC_TIMEOUT_MS:
        set_offline("NO USB")

    if identify:
        if time.ticks_diff(now, last_blink_ms) >= 250:
            last_blink_ms = now
            inverted = not inverted
            status_led.value(inverted)
            render_oled()
    elif led_off_at_ms is not None and time.ticks_diff(now, led_off_at_ms) >= 0:
        status_led.value(0)
        led_off_at_ms = None

    # Check button edges (active-low: 1 -> 0)
    for name, pin in BUTTONS.items():
        val = pin.value()
        if last_btn_state[name] == 1 and val == 0:
            if last_btn_ms[name] is None or time.ticks_diff(now, last_btn_ms[name]) >= DEBOUNCE_MS:
                last_btn_ms[name] = now
                handle_button(name)
        last_btn_state[name] = val


if __name__ == "__main__":
    flash_led(200)
    render_oled()
    print("READY:", DEVICE_ID, "TEST mode until bridge.py connects.")
    while True:
        tick()
        time.sleep_ms(10)
