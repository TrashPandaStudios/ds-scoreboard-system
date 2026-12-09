"""Lightweight Captive-Portal Wi-Fi Setup Mode for Raspberry Pi Pico W (MicroPython).

When triggered (unconfigured Wi-Fi, failed boot Wi-Fi, or holding CONFIG / +1&-1 on boot):
  1. Scans nearby 2.4 GHz Wi-Fi networks for quick selection.
  2. Starts an open Wi-Fi hotspot named `DS-Clicker-<ID>` at 192.168.4.1.
  3. Runs a minimal DNS hijack server (UDP 53) + HTTP config form (TCP 80).
  4. Saves the submitted settings to `config.json` and reboots cleanly.
"""

import gc
import json
import machine
import network
import socket
import time

AP_IP = "192.168.4.1"
AP_IP_BYTES = bytes((192, 168, 4, 1))


def html_escape(value):
    s = str(value or "")
    return (
        s.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def url_decode(raw):
    raw = raw.replace("+", " ")
    out = bytearray()
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        if ch == "%" and i + 2 < n:
            try:
                out.append(int(raw[i + 1 : i + 3], 16))
                i += 3
                continue
            except ValueError:
                pass
        out.extend(ch.encode("utf-8"))
        i += 1
    return out.decode("utf-8", "ignore")


def parse_form(body):
    params = {}
    for pair in body.split("&"):
        if "=" in pair:
            k, v = pair.split("=", 1)
            params[url_decode(k)] = url_decode(v)
    return params


def scan_24ghz_networks():
    """Scan nearby 2.4 GHz SSIDs before tearing down STA_IF."""
    ssids = []
    try:
        sta = network.WLAN(network.STA_IF)
        sta.active(True)
        seen = set()
        results = sta.scan()
        # Sort strongest RSSI first (tuple index 3 is RSSI)
        results.sort(key=lambda r: r[3], reverse=True)
        for item in results:
            name = item[0].decode("utf-8", "ignore").strip()
            if name and name not in seen:
                seen.add(name)
                ssids.append((name, item[3]))
                if len(ssids) >= 10:
                    break
    except Exception as exc:
        print("WARN: Wi-Fi scan failed:", exc)
    return ssids


def build_dns_reply(req):
    if len(req) < 12:
        return None
    # Locate end of QNAME in Question section so we copy only the Question cleanly
    idx = 12
    n = len(req)
    while idx < n and req[idx] != 0:
        idx += req[idx] + 1
    q_end = idx + 5  # null terminator + QTYPE(2) + QCLASS(2)
    if q_end > n:
        q_end = n
    header = req[:2] + b"\x81\x80\x00\x01\x00\x01\x00\x00\x00\x00"
    question = req[12:q_end]
    answer = b"\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04" + AP_IP_BYTES
    return header + question + answer


def build_setup_page(device_id, current_cfg, nearby_ssids):
    ssid_val = html_escape(current_cfg.get("wifi_ssid", ""))
    if ssid_val == "YOUR_2.4GHZ_WIFI_NAME":
        ssid_val = ""
    host_val = html_escape(current_cfg.get("server_host", "auto"))
    port_val = html_escape(current_cfg.get("server_port", 8089))
    rot_checked = "checked" if current_cfg.get("rotate_180") else ""

    chips = []
    for name, rssi in nearby_ssids:
        esc = html_escape(name)
        chips.append(
            '<button type="button" class="chip" onclick="pick(this.dataset.s)" data-s="{}">{} ({} dBm)</button>'.format(
                esc, esc, rssi
            )
        )
    chips_html = (
        '<div class="chips">' + "".join(chips) + "</div>"
        if chips
        else '<p class="hint">No 2.4 GHz networks found during scan — type SSID manually.</p>'
    )

    return (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<title>Clicker Setup</title><style>"
        "body{font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;margin:0;padding:18px}"
        ".card{max-width:420px;margin:0 auto;background:#1e293b;border:1px solid #334155;border-radius:14px;padding:18px}"
        "h1{font-size:19px;margin:0 0 4px} .sub{color:#94a3b8;font-size:12px;margin:0 0 14px}"
        "label{display:block;font-size:12px;font-weight:700;margin:12px 0 4px;color:#cbd5e1}"
        "input[type=text],input[type=password],input[type=number]{width:100%;box-sizing:border-box;padding:10px;"
        "border-radius:8px;border:1px solid #475569;background:#0f172a;color:#fff;font-size:15px}"
        ".row{display:flex;gap:10px} .row>div{flex:1}"
        ".chk{display:flex;align-items:center;gap:8px;margin-top:12px;font-size:13px}"
        ".chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}"
        ".chip{background:#334155;color:#f8fafc;border:0;border-radius:999px;padding:6px 10px;font-size:12px;cursor:pointer}"
        ".btn{width:100%;margin-top:16px;padding:12px;border:0;border-radius:10px;background:#2563eb;color:#fff;"
        "font-size:15px;font-weight:700;cursor:pointer}"
        ".hint{font-size:11px;color:#94a3b8;margin:4px 0 0}"
        "</style></head><body><div class='card'>"
        "<h1>Drone Soccer Clicker Setup</h1>"
        "<p class='sub'>Device ID: <b>" + html_escape(device_id) + "</b> &middot; Assign Arena &amp; Team in /master</p>"
        "<form method='POST' action='/save'>"
        "<label>2.4 GHz Wi-Fi Network (SSID)</label>"
        "<input id='ssid' name='wifi_ssid' type='text' required value='" + ssid_val + "' placeholder='Event 2.4GHz Wi-Fi'>"
        + chips_html
        + "<label>Wi-Fi Password</label>"
        "<input name='wifi_password' type='password' placeholder='Leave blank for open Wi-Fi'>"
        "<div class='row'><div><label>Scoreboard Server IP</label>"
        "<input name='server_host' type='text' value='" + host_val + "' placeholder='auto'></div>"
        "<div style='max-width:110px'><label>Port</label>"
        "<input name='server_port' type='number' value='" + port_val + "'></div></div>"
        "<p class='hint'>Use <b>auto</b> for LAN UDP auto-discovery, or enter a fixed IP like 192.168.50.10.</p>"
        "<label class='chk'><input name='rotate_180' type='checkbox' value='1' " + rot_checked + "> Flip OLED 180&deg;</label>"
        "<button class='btn' type='submit'>Save &amp; Reboot</button>"
        "</form></div>"
        "<script>function pick(s){document.getElementById('ssid').value=s;}</script>"
        "</body></html>"
    )


def build_saved_page(ssid, host, port):
    return (
        "<!doctype html><html><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<title>Saved</title><style>"
        "body{font-family:system-ui,sans-serif;background:#0f172a;color:#f8fafc;padding:24px;text-align:center}"
        ".card{max-width:380px;margin:20px auto;background:#1e293b;border-radius:14px;padding:22px;border:1px solid #22c55e}"
        "</style></head><body><div class='card'>"
        "<h2>Saved! Rebooting...</h2>"
        "<p>Connecting to <b>" + html_escape(ssid) + "</b></p>"
        "<p>Server: <b>" + html_escape(host) + ":" + html_escape(port) + "</b></p>"
        "<p style='color:#94a3b8;font-size:13px'>You can now assign this clicker from /master &rarr; Clickers.</p>"
        "</div></body></html>"
    )


def read_http_request(conn):
    conn.settimeout(2.0)
    data = b""
    while b"\r\n\r\n" not in data and len(data) < 4096:
        chunk = conn.recv(512)
        if not chunk:
            break
        data += chunk

    if not data:
        return "", "", ""

    sep = data.find(b"\r\n\r\n")
    if sep == -1:
        return "", "", ""

    head = data[:sep].decode("utf-8", "ignore")
    body_bytes = data[sep + 4 :]

    first_line = head.split("\r\n", 1)[0]
    parts = first_line.split(" ")
    method = parts[0] if len(parts) > 0 else "GET"
    path = parts[1] if len(parts) > 1 else "/"

    content_len = 0
    for line in head.split("\r\n")[1:]:
        if line.lower().startswith("content-length:"):
            try:
                content_len = int(line.split(":", 1)[1].strip())
            except ValueError:
                content_len = 0

    while len(body_bytes) < content_len and len(body_bytes) < 2048:
        chunk = conn.recv(512)
        if not chunk:
            break
        body_bytes += chunk

    return method, path, body_bytes.decode("utf-8", "ignore")


def send_http_html(conn, html, status="200 OK"):
    body = html.encode("utf-8")
    header = (
        "HTTP/1.1 {}\r\n"
        "Content-Type: text/html; charset=utf-8\r\n"
        "Content-Length: {}\r\n"
        "Cache-Control: no-store\r\n"
        "Connection: close\r\n\r\n"
    ).format(status, len(body)).encode("utf-8")
    conn.sendall(header)
    # Send in small chunks so Pico W TCP buffer never overflows
    for i in range(0, len(body), 512):
        conn.sendall(body[i : i + 512])


def run_setup_portal(device_id, current_cfg, config_file, oled, status_led, timeout_s=0):
    """Run AP + DNS hijack + HTTP config portal until saved (or optional timeout_s expires)."""
    nearby_ssids = scan_24ghz_networks()

    # Tear down STA cleanly before enabling AP_IF
    sta = network.WLAN(network.STA_IF)
    try:
        sta.disconnect()
    except Exception:
        pass
    sta.active(False)
    time.sleep_ms(200)

    ap_ssid = "DS-Clicker-" + device_id[-4:]
    ap = network.WLAN(network.AP_IF)
    try:
        ap.config(essid=ap_ssid, security=0)
    except Exception:
        ap.config(essid=ap_ssid)
    ap.active(True)
    for _ in range(25):
        if ap.active():
            break
        time.sleep_ms(100)

    print("SETUP PORTAL ACTIVE:", ap_ssid, "at http://" + AP_IP)

    if oled is not None:
        oled.invert(False)
        oled.fill(0)
        oled.fill_rect(0, 0, 128, 12, 1)
        oled.text("SETUP WIFI", 24, 2, 0)
        oled.text(ap_ssid[:16], 0, 18, 1)
        oled.text("http://" + AP_IP, 0, 32, 1)
        oled.text("ID: " + device_id, 0, 48, 1)
        oled.show()

    dns_sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    dns_sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    dns_sock.bind(("0.0.0.0", 53))
    dns_sock.settimeout(0.02)

    http_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    http_sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    http_sock.bind(("0.0.0.0", 80))
    http_sock.listen(3)
    http_sock.settimeout(0.05)

    start_ms = time.ticks_ms()
    last_blink_ms = start_ms

    try:
        while True:
            now = time.ticks_ms()
            if time.ticks_diff(now, last_blink_ms) >= 400:
                last_blink_ms = now
                status_led.toggle()

            if timeout_s > 0 and time.ticks_diff(now, start_ms) >= timeout_s * 1000:
                print("SETUP PORTAL: Timeout reached, rebooting to retry saved Wi-Fi...")
                machine.reset()

            # 1. Handle DNS captive-portal probe
            try:
                req, addr = dns_sock.recvfrom(512)
                reply = build_dns_reply(req)
                if reply:
                    dns_sock.sendto(reply, addr)
            except OSError:
                pass

            # 2. Handle HTTP request
            conn = None
            try:
                conn, client_addr = http_sock.accept()
                method, path, body = read_http_request(conn)
                if method == "POST" and path.startswith("/save"):
                    form = parse_form(body)
                    new_ssid = form.get("wifi_ssid", "").strip()
                    new_pw = form.get("wifi_password", "")
                    new_host = form.get("server_host", "").strip() or "auto"
                    try:
                        new_port = int(form.get("server_port", "8089").strip())
                    except ValueError:
                        new_port = 8089
                    new_rot = form.get("rotate_180") == "1"

                    # Preserve existing password if user kept the password field empty on the same SSID
                    if not new_pw and new_ssid == current_cfg.get("wifi_ssid", ""):
                        new_pw = current_cfg.get("wifi_password", "")

                    updated = {
                        "wifi_ssid": new_ssid,
                        "wifi_password": new_pw,
                        "server_host": new_host,
                        "server_port": new_port,
                        "rotate_180": new_rot,
                    }
                    with open(config_file, "w") as f:
                        json.dump(updated, f)

                    send_http_html(conn, build_saved_page(new_ssid, new_host, new_port))
                    conn.close()
                    conn = None

                    if oled is not None:
                        oled.fill(0)
                        oled.fill_rect(0, 0, 128, 12, 1)
                        oled.text("SAVED!", 40, 2, 0)
                        oled.text(new_ssid[:16], 0, 24, 1)
                        oled.text("Rebooting...", 0, 42, 1)
                        oled.show()
                    print("SETUP PORTAL: Saved config.json -> rebooting...")
                    time.sleep_ms(1200)
                    machine.reset()
                else:
                    gc.collect()
                    page = build_setup_page(device_id, current_cfg, nearby_ssids)
                    send_http_html(conn, page)
            except OSError:
                pass
            except Exception as exc:
                print("SETUP PORTAL HTTP error:", exc)
            finally:
                if conn is not None:
                    try:
                        conn.close()
                    except Exception:
                        pass
    finally:
        for s in (dns_sock, http_sock):
            try:
                s.close()
            except Exception:
                pass
        ap.active(False)
