"""Drone Soccer Handheld Scorekeeper - Raspberry Pi Pico W (MicroPython, Zero-Config Fleet Wi-Fi).

Upload `sh1106.py`, `setup_portal.py`, and this file (renamed to `main.py`) onto every Pico W.
Optional: also upload `config.json` (or push it across 16 clickers with `provision.py`).

Zero-Config Features:
  - Captive-Portal Wi-Fi Setup: If no Wi-Fi is configured, if initial Wi-Fi fails on boot,
    or if you hold CONFIG (GP14) or BOTH +1/-1 SCORE (GP10 + GP11) while powering on, the
    Pico W creates a hotspot `DS-Clicker-<ID>` at 192.168.4.1 so you can configure Wi-Fi
    from any phone.
  - UDP Auto-Discovery: Set `server_host` to `"auto"` (or leave blank) and the Pico W
    automatically discovers the scoreboard server IP & port over LAN UDP port 45678.
    If a fixed server IP stops responding, it also re-probes UDP discovery automatically.
  - Fleet Management: Arena and RED/BLUE side are assigned centrally in `/master` -> Clickers.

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
"""

from machine import ADC, I2C, Pin
import json
import network
import socket
import time
import ubinascii
from sh1106 import SH1106_I2C

DEFAULT_CONFIG = {
    "wifi_ssid": "",
    "wifi_password": "",
    "server_host": "auto",
    "server_port": 8089,
    "rotate_180": False,
    "battery_divider_ratio": 2.0,
}

FIRMWARE_VERSION = "1.3"
CONFIG_FILE = "config.json"
DISCOVERY_UDP_PORT = 45678
DEBOUNCE_MS = 180
POLL_INTERVAL_MS = 400
BATTERY_SAMPLE_MS = 2000
HTTP_TIMEOUT_S = 1.5
REDISCOVER_AFTER_FAILS = 6

# 18650 Li-ion discharge curve: (voltage, percent)
BATTERY_CURVE = (
    (4.20, 100),
    (4.06, 90),
    (3.96, 80),
    (3.86, 70),
    (3.78, 60),
    (3.72, 50),
    (3.67, 40),
    (3.62, 30),
    (3.55, 20),
    (3.45, 10),
    (3.32, 5),
    (3.20, 0),
)


def load_config():
    cfg = dict(DEFAULT_CONFIG)
    try:
        with open(CONFIG_FILE, "r") as f:
            loaded = json.load(f)
            if isinstance(loaded, dict):
                cfg.update(loaded)
        print("INFO: Loaded", CONFIG_FILE)
    except OSError:
        print("INFO: No config.json found; will enter Setup Portal if Wi-Fi is unset.")
    except ValueError as exc:
        print("WARN: Invalid config.json ({}); using defaults.".format(exc))
    return cfg


cfg = load_config()
WIFI_SSID = str(cfg.get("wifi_ssid", "")).strip()
WIFI_PASSWORD = str(cfg.get("wifi_password", ""))
CONFIGURED_HOST = str(cfg.get("server_host", "auto")).strip()
SERVER_HOST = "" if CONFIGURED_HOST.lower() in ("", "auto") else CONFIGURED_HOST
SERVER_PORT = int(cfg.get("server_port", 8089))
ROTATE_OLED_180 = bool(cfg.get("rotate_180", False))
BATTERY_DIVIDER_RATIO = float(cfg.get("battery_divider_ratio", 2.0))

# --- Hardware Setup ---
status_led = Pin("LED", Pin.OUT)
battery_adc = ADC(Pin(26))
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
    print("WARN: No OLED detected on GP4(SDA)/GP5(SCL). Check wiring.")

BUTTONS = {
    "SCORE_PLUS": Pin(10, Pin.IN, Pin.PULL_UP),
    "SCORE_MINUS": Pin(11, Pin.IN, Pin.PULL_UP),
    "PEN_PLUS": Pin(12, Pin.IN, Pin.PULL_UP),
    "PEN_MINUS": Pin(13, Pin.IN, Pin.PULL_UP),
    "CONFIG": Pin(14, Pin.IN, Pin.PULL_UP),
}

# --- Network & Device Identity ---
wlan = network.WLAN(network.STA_IF)
wlan.active(True)
device_id = ubinascii.hexlify(wlan.config("mac")).decode().upper()[-6:]

# --- Runtime State ---
device_label = "Clicker " + device_id[-4:]
arena_id = None
team_side = None
assigned = False
score = 0
penalties = 0
phase = "UNASSIGNED"
identify_active = False
identify_invert_state = False
last_identify_blink_ms = 0
status_tag = "WIFI"
cmd_seq = 0
led_off_at_ms = 0
last_poll_ms = 0
last_battery_ms = -BATTERY_SAMPLE_MS
consecutive_sync_fails = 0
battery_voltage = None
battery_percent = None

last_btn_state = {name: 1 for name in BUTTONS}
last_btn_ms = {name: 0 for name in BUTTONS}


def flash_led(duration_ms=90):
    global led_off_at_ms
    status_led.value(1)
    led_off_at_ms = time.ticks_add(time.ticks_ms(), duration_ms)


def error_blink(count=3):
    for _ in range(count):
        status_led.value(1)
        time.sleep_ms(45)
        status_led.value(0)
        time.sleep_ms(45)


def get_rssi():
    try:
        return int(wlan.status("rssi"))
    except Exception:
        return None


def get_ip():
    try:
        return wlan.ifconfig()[0]
    except Exception:
        return ""


def voltage_to_percent(volts):
    if volts >= BATTERY_CURVE[0][0]:
        return 100
    if volts <= BATTERY_CURVE[-1][0]:
        return 0
    for idx in range(len(BATTERY_CURVE) - 1):
        v_hi, p_hi = BATTERY_CURVE[idx]
        v_lo, p_lo = BATTERY_CURVE[idx + 1]
        if v_lo <= volts <= v_hi:
            frac = (volts - v_lo) / (v_hi - v_lo)
            return int(round(p_lo + frac * (p_hi - p_lo)))
    return 0


def sample_battery():
    """Read 18650 voltage on GP26 through the 100k/100k divider (8-sample average)."""
    global battery_voltage, battery_percent
    total = 0
    for _ in range(8):
        total += battery_adc.read_u16()
    raw_v = (total / 8.0) * (3.3 / 65535.0) * BATTERY_DIVIDER_RATIO

    # Ignore open/unwired divider (< 1.0 V) so USB-only units don't show a false 0%
    if raw_v < 1.0:
        changed = battery_percent is not None
        battery_voltage = None
        battery_percent = None
        return changed

    if battery_voltage is None:
        smoothed = raw_v
    else:
        smoothed = battery_voltage * 0.7 + raw_v * 0.3

    new_v = round(smoothed, 2)
    new_pct = voltage_to_percent(smoothed)
    changed = (new_pct != battery_percent) or (battery_voltage is None) or (abs(new_v - battery_voltage) >= 0.03)
    battery_voltage = new_v
    battery_percent = new_pct
    return changed


def draw_battery_icon(x, y, pct, fg=0, bg=1):
    """Draw a compact 14x7 battery glyph inside the inverted top status bar."""
    oled.rect(x, y, 12, 7, fg)
    oled.fill_rect(x + 12, y + 2, 2, 3, fg)
    oled.fill_rect(x + 1, y + 1, 10, 5, bg)
    fill_w = max(0, min(8, int((pct * 8 + 50) // 100)))
    if fill_w > 0:
        oled.fill_rect(x + 2, y + 2, fill_w, 3, fg)


def show_boot_message(line1, line2="", line3=""):
    print("STATUS:", line1, line2, line3)
    if oled is None:
        return
    oled.invert(False)
    oled.fill(0)
    oled.fill_rect(0, 0, 128, 12, 1)
    oled.text("ID {}".format(device_id), 3, 2, 0)
    oled.text("WIFI", 93, 2, 0)
    oled.text(line1[:16], 0, 20, 1)
    if line2:
        oled.text(line2[:16], 0, 34, 1)
    if line3:
        oled.text(line3[:16], 0, 48, 1)
    oled.show()


def draw_centered_big(text, area_x, area_w, y, max_scale=3):
    scale = max_scale if len(text) <= 2 else 2
    text_w = len(text) * 8 * scale
    if text_w > area_w:
        scale = 1
        text_w = len(text) * 8
    x = area_x + max(0, (area_w - text_w) // 2)
    oled.text_scaled(text, x, y, scale=scale, color=1)


def render_oled():
    if oled is None:
        return

    if identify_active:
        oled.fill(0)
        oled.fill_rect(0, 0, 128, 14, 1)
        oled.text("IDENTIFY!", 28, 3, 0)
        draw_centered_big(device_id, 0, 128, 22, max_scale=2)
        oled.text(device_label[:16], max(0, (128 - len(device_label[:16]) * 8) // 2), 46, 1)
        oled.invert(identify_invert_state)
        oled.show()
        return

    oled.invert(False)
    oled.fill(0)

    if not assigned or arena_id is None or not team_side:
        oled.fill_rect(0, 0, 128, 12, 1)
        oled.text("UNASSIGNED", 3, 2, 0)
        oled.text(status_tag, 125 - len(status_tag) * 8, 2, 0)
        draw_centered_big(device_id, 0, 128, 18, max_scale=2)
        if battery_percent is not None and battery_voltage is not None:
            bat_line = "BAT {:d}% {:.2f}V".format(battery_percent, battery_voltage)
            oled.text(bat_line[:16], max(0, (128 - len(bat_line[:16]) * 8) // 2), 40, 1)
        else:
            lbl = device_label[:16]
            oled.text(lbl, max(0, (128 - len(lbl) * 8) // 2), 40, 1)
        ip_str = get_ip()[:16]
        oled.text(ip_str, max(0, (128 - len(ip_str) * 8) // 2), 54, 1)
        oled.show()
        return

    oled.fill_rect(0, 0, 128, 12, 1)
    left_label = "A{} {}".format(arena_id, team_side)
    oled.text(left_label, 3, 2, 0)
    if status_tag == "OK" and battery_percent is not None:
        pct_str = "{}%".format(battery_percent)
        pct_x = 126 - len(pct_str) * 8
        draw_battery_icon(pct_x - 16, 2, battery_percent, fg=0, bg=1)
        oled.text(pct_str, pct_x, 2, 0)
    else:
        oled.text(status_tag, 125 - len(status_tag) * 8, 2, 0)

    oled.vline(64, 13, 51, 1)
    oled.text("SCORE", 12, 16, 1)
    oled.text("PEN", 84, 16, 1)

    draw_centered_big(str(score), 0, 63, 30, max_scale=3)
    draw_centered_big(str(penalties), 65, 63, 30, max_scale=3)
    oled.show()


def launch_setup_portal(timeout_s=0):
    try:
        from setup_portal import run_setup_portal
        run_setup_portal(device_id, cfg, CONFIG_FILE, oled, status_led, timeout_s=timeout_s)
    except Exception as exc:
        show_boot_message("Portal error:", str(exc)[:16], "Check files")
        print("ERROR: Could not start setup_portal.py:", exc)
        time.sleep(5)


def setup_button_held_on_boot():
    """Enter Setup Portal if CONFIG (GP14) or BOTH +1/-1 SCORE (GP10 + GP11) are held on power-up."""
    config_held = BUTTONS["CONFIG"].value() == 0
    combo_held = BUTTONS["SCORE_PLUS"].value() == 0 and BUTTONS["SCORE_MINUS"].value() == 0
    return config_held or combo_held


def connect_wifi(max_wait_s=20):
    global status_tag
    if wlan.isconnected():
        return True

    show_boot_message("Connecting WiFi", WIFI_SSID, "2.4 GHz only")
    wlan.connect(WIFI_SSID, WIFI_PASSWORD)

    start = time.ticks_ms()
    dots = 0
    while not wlan.isconnected():
        status = wlan.status()
        if status < 0:
            show_boot_message("WiFi failed", "Code: {}".format(status), "Check config")
            status_tag = "NO NET"
            error_blink()
            return False
        if time.ticks_diff(time.ticks_ms(), start) > max_wait_s * 1000:
            show_boot_message("WiFi timeout", WIFI_SSID, "Retrying...")
            status_tag = "NO NET"
            return False
        status_led.toggle()
        dots = (dots + 1) % 4
        show_boot_message("Connecting WiFi", WIFI_SSID, "." * (dots + 1))
        time.sleep_ms(300)

    try:
        wlan.config(pm=0xA11140)
    except Exception:
        pass

    status_led.value(0)
    show_boot_message("WiFi Connected!", get_ip(), "Finding server")
    time.sleep_ms(400)
    return True


def discover_server(listen_ms=2600, show_ui=True):
    """Send DS-DISCOVER broadcast and listen for a ds-scoreboard UDP beacon."""
    global SERVER_HOST, SERVER_PORT
    if not wlan.isconnected():
        return False

    if show_ui:
        show_boot_message("Finding Server", "UDP :{}".format(DISCOVERY_UDP_PORT), get_ip())

    sock = None
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("0.0.0.0", DISCOVERY_UDP_PORT))
        sock.settimeout(0.35)

        try:
            sock.sendto(b"DS-DISCOVER", ("255.255.255.255", DISCOVERY_UDP_PORT))
        except Exception:
            pass

        deadline = time.ticks_add(time.ticks_ms(), listen_ms)
        while time.ticks_diff(deadline, time.ticks_ms()) > 0:
            try:
                raw, addr = sock.recvfrom(256)
                text = raw.decode("utf-8", "ignore").strip()
                if not text.startswith("{"):
                    continue
                beacon = json.loads(text)
                if beacon.get("service") == "ds-scoreboard":
                    found_host = str(beacon.get("host") or addr[0]).strip()
                    found_port = int(beacon.get("port") or SERVER_PORT)
                    if found_host:
                        SERVER_HOST = found_host
                        SERVER_PORT = found_port
                        print("INFO: Discovered scoreboard at {}:{}".format(SERVER_HOST, SERVER_PORT))
                        if show_ui:
                            show_boot_message("Found Server!", SERVER_HOST, "Port {}".format(SERVER_PORT))
                            time.sleep_ms(500)
                        return True
            except OSError:
                # Re-send one probe halfway through
                try:
                    sock.sendto(b"DS-DISCOVER", ("255.255.255.255", DISCOVERY_UDP_PORT))
                except Exception:
                    pass
            except ValueError:
                pass
    except Exception as exc:
        print("WARN: UDP discovery error:", exc)
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass

    return False


def http_json(method, path, payload=None):
    """Minimal zero-dependency HTTP/1.0 JSON client with strict timeout & socket cleanup."""
    if not SERVER_HOST:
        raise ValueError("Server host not discovered yet")

    body_bytes = json.dumps(payload).encode("utf-8") if payload is not None else b""
    headers = [
        "{} {} HTTP/1.0".format(method, path),
        "Host: {}:{}".format(SERVER_HOST, SERVER_PORT),
        "Connection: close",
    ]
    if payload is not None:
        headers.append("Content-Type: application/json")
        headers.append("Content-Length: {}".format(len(body_bytes)))

    request = ("\r\n".join(headers) + "\r\n\r\n").encode("utf-8") + body_bytes

    sock = None
    try:
        addr = socket.getaddrinfo(SERVER_HOST, SERVER_PORT)[0][-1]
        sock = socket.socket()
        sock.settimeout(HTTP_TIMEOUT_S)
        sock.connect(addr)
        sock.sendall(request)

        chunks = []
        while True:
            chunk = sock.recv(512)
            if not chunk:
                break
            chunks.append(chunk)
        raw = b"".join(chunks)
    finally:
        if sock is not None:
            try:
                sock.close()
            except Exception:
                pass

    sep = raw.find(b"\r\n\r\n")
    if sep == -1:
        raise ValueError("Malformed HTTP response")

    status_line = raw[: raw.find(b"\r\n")].decode("utf-8", "ignore")
    parts = status_line.split(" ")
    if len(parts) < 2 or not parts[1].startswith("2"):
        raise ValueError("HTTP error: " + status_line)

    body = raw[sep + 4 :].decode("utf-8", "ignore")
    start = body.find("{")
    end = body.rfind("}")
    if start == -1 or end == -1:
        raise ValueError("No JSON object in response")
    return json.loads(body[start : end + 1])


def apply_sync_response(data):
    global device_label, arena_id, team_side, assigned, score, penalties, phase
    global identify_active, identify_invert_state, status_tag, consecutive_sync_fails

    consecutive_sync_fails = 0
    new_label = str(data.get("label") or device_label)
    new_arena = data.get("arenaId")
    new_side = data.get("side")
    new_assigned = bool(data.get("assigned", False))
    new_score = int(data.get("score", 0))
    new_pen = int(data.get("penalties", 0))
    new_phase = str(data.get("phase") or "UNASSIGNED")
    new_identify = bool(data.get("identify", False))

    changed = (
        (status_tag != "OK")
        or (new_label != device_label)
        or (new_arena != arena_id)
        or (new_side != team_side)
        or (new_assigned != assigned)
        or (new_score != score)
        or (new_pen != penalties)
        or (new_phase != phase)
        or (new_identify != identify_active)
    )

    device_label = new_label
    arena_id = new_arena
    team_side = new_side
    assigned = new_assigned
    score = new_score
    penalties = new_pen
    phase = new_phase
    identify_active = new_identify
    if not identify_active:
        identify_invert_state = False
    status_tag = "OK"

    if changed:
        render_oled()


def sync_with_server(requested_arena_id=None, requested_side=None):
    global status_tag, consecutive_sync_fails
    if not wlan.isconnected():
        if status_tag != "NO NET":
            status_tag = "NO NET"
            render_oled()
        connect_wifi(max_wait_s=6)
        return False

    if not SERVER_HOST:
        if not discover_server(listen_ms=1500, show_ui=False):
            if status_tag != "NO SRV":
                status_tag = "NO SRV"
                render_oled()
            return False

    payload = {
        "rssi": get_rssi(),
        "ipAddress": get_ip(),
        "firmwareVersion": FIRMWARE_VERSION,
    }
    if battery_percent is not None:
        payload["batteryPercent"] = battery_percent
    if battery_voltage is not None:
        payload["batteryVoltage"] = battery_voltage
    if requested_arena_id is not None:
        payload["requestedArenaId"] = requested_arena_id
    if requested_side is not None:
        payload["requestedSide"] = requested_side

    try:
        data = http_json("POST", "/api/devices/{}/sync".format(device_id), payload)
        apply_sync_response(data)
        return True
    except Exception as exc:
        print("WARN: Sync failed:", exc)
        consecutive_sync_fails += 1
        if status_tag != "NO SRV":
            status_tag = "NO SRV"
            render_oled()
        if consecutive_sync_fails >= REDISCOVER_AFTER_FAILS:
            consecutive_sync_fails = 0
            discover_server(listen_ms=1500, show_ui=False)
        return False


def send_action(action_name):
    global cmd_seq, status_tag, last_poll_ms
    if not assigned:
        print("INFO: Ignored {} (clicker {} is UNASSIGNED).".format(action_name, device_id))
        error_blink(2)
        return False

    cmd_seq += 1
    payload = {
        "action": action_name,
        "commandId": "picow-{}-{}".format(device_id, cmd_seq),
    }
    path = "/api/devices/{}/command".format(device_id)

    for attempt in range(2):
        try:
            data = http_json("POST", path, payload)
            apply_sync_response(data)
            flash_led(100)
            last_poll_ms = time.ticks_ms()
            print("ACK [A{} {}]: {} -> score={} pen={}".format(arena_id, team_side, action_name, score, penalties))
            return True
        except Exception as exc:
            print("WARN: Command attempt {} failed: {}".format(attempt + 1, exc))

    status_tag = "NO SRV" if wlan.isconnected() else "NO NET"
    render_oled()
    error_blink(3)
    return False


def handle_button(name):
    if name == "CONFIG":
        next_arena = arena_id if arena_id is not None else 1
        if not assigned or team_side is None:
            next_arena = 1
            next_side = "RED"
        elif team_side == "RED":
            next_side = "BLUE"
        else:
            next_side = "RED"
            next_arena = (int(next_arena) % 4) + 1
        print("INFO: Requesting local assignment A{} {}".format(next_arena, next_side))
        if sync_with_server(requested_arena_id=next_arena, requested_side=next_side):
            flash_led(150)
        return

    send_action(name)


# --- Boot Sequence ---
print("BOOT: Scorekeeper Clicker ID =", device_id)

if setup_button_held_on_boot():
    print("INFO: Setup button held on boot -> starting Captive Portal.")
    launch_setup_portal(timeout_s=0)
elif not WIFI_SSID or WIFI_SSID == "YOUR_2.4GHZ_WIFI_NAME":
    print("INFO: Wi-Fi not configured -> starting Captive Portal.")
    launch_setup_portal(timeout_s=0)
elif not connect_wifi(max_wait_s=22):
    # Enter setup portal with a 3-minute auto-reboot retry in case the router was just rebooting
    print("INFO: Initial Wi-Fi failed -> starting Captive Portal (auto-retries saved Wi-Fi after 3 min).")
    launch_setup_portal(timeout_s=180)

if not SERVER_HOST:
    discover_server(listen_ms=3000, show_ui=True)

sample_battery()
last_battery_ms = time.ticks_ms()
render_oled()
sync_with_server()

while True:
    now = time.ticks_ms()

    if time.ticks_diff(now, last_battery_ms) >= BATTERY_SAMPLE_MS:
        last_battery_ms = now
        if sample_battery() and not identify_active:
            render_oled()

    if identify_active:
        if time.ticks_diff(now, last_identify_blink_ms) >= 250:
            last_identify_blink_ms = now
            identify_invert_state = not identify_invert_state
            status_led.value(1 if identify_invert_state else 0)
            render_oled()
    elif led_off_at_ms and time.ticks_diff(now, led_off_at_ms) >= 0:
        status_led.value(0)
        led_off_at_ms = 0

    for name, pin in BUTTONS.items():
        val = pin.value()
        if last_btn_state[name] == 1 and val == 0:
            if time.ticks_diff(now, last_btn_ms[name]) >= DEBOUNCE_MS:
                last_btn_ms[name] = now
                handle_button(name)
        last_btn_state[name] = val

    if time.ticks_diff(now, last_poll_ms) >= POLL_INTERVAL_MS:
        last_poll_ms = now
        sync_with_server()

    time.sleep_ms(10)
