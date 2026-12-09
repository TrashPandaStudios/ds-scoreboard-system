"""USB Batch-Provisioning Tool for Raspberry Pi Pico W Scorekeeper Clickers.

Updates `config.json` (and optionally uploads all firmware files) across a fleet of
16+ Pico W handhelds over USB in ~2 seconds per device—no Thonny or mpremote needed.

Requirements:
    pip install pyserial

Examples:
    # Batch-update Wi-Fi on all clickers (plug one in, wait for OK, swap to next):
    python provision.py --ssid "DS-SCORE-LAN" --password "secret" --host auto --port 8089

    # Also flash full firmware (sh1106.py + setup_portal.py + main.py) onto brand-new Pico Ws:
    python provision.py --ssid "DS-SCORE-LAN" --password "secret" --host auto --port 8089 --upload-firmware

    # Provision a single specific COM port once and exit:
    python provision.py --com COM4 --ssid "DS-SCORE-LAN" --password "secret" --host 192.168.50.10 --port 8089
"""

import argparse
import base64
import json
from pathlib import Path
import sys
import time

import serial
from serial.tools import list_ports

PICO_USB_VID = 0x2E8A
SCRIPT_DIR = Path(__file__).resolve().parent


def read_until_marker(ser, marker, timeout_s=5.0):
    buf = bytearray()
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        chunk = ser.read(ser.in_waiting or 1)
        if chunk:
            buf.extend(chunk)
            if marker in buf:
                return bytes(buf)
    raise TimeoutError(f"Timed out waiting for {marker!r} (got {bytes(buf[-120:])!r})")


def enter_raw_repl(ser):
    for _ in range(3):
        ser.write(b"\r\x03\x03")
        time.sleep(0.15)
        ser.reset_input_buffer()
        ser.write(b"\x01")
        try:
            read_until_marker(ser, b"raw REPL; CTRL-B to exit\r\n>", timeout_s=2.0)
            return
        except TimeoutError:
            pass
    raise RuntimeError("Could not enter MicroPython Raw REPL. Is MicroPython installed on this Pico W?")


def exec_raw(ser, code, timeout_s=8.0):
    ser.write(code.encode("utf-8"))
    ser.write(b"\x04")
    resp = read_until_marker(ser, b"\x04>", timeout_s=timeout_s)
    if not resp.startswith(b"OK"):
        raise RuntimeError(f"Unexpected Raw REPL response: {resp[:80]!r}")
    payload = resp[2:]
    parts = payload.split(b"\x04")
    stdout = parts[0].decode("utf-8", errors="ignore")
    stderr = parts[1].decode("utf-8", errors="ignore") if len(parts) > 1 else ""
    if stderr.strip():
        raise RuntimeError(f"Pico W error: {stderr.strip()}")
    return stdout.strip()


def upload_bytes(ser, remote_name, content_bytes):
    lines = [
        "import ubinascii",
        f"_f = open({remote_name!r}, 'wb')",
    ]
    for offset in range(0, len(content_bytes), 384):
        b64 = base64.b64encode(content_bytes[offset : offset + 384]).decode("ascii")
        lines.append(f"_f.write(ubinascii.a2b_base64({b64!r}))")
    lines.append("_f.close()")
    exec_raw(ser, "\n".join(lines) + "\n", timeout_s=15.0)


def read_device_id(ser):
    code = (
        "import network, ubinascii\n"
        "_w = network.WLAN(network.STA_IF)\n"
        "_w.active(True)\n"
        "print(ubinascii.hexlify(_w.config('mac')).decode().upper()[-6:])\n"
    )
    try:
        return exec_raw(ser, code, timeout_s=4.0) or "UNKNOWN"
    except Exception:
        return "UNKNOWN"


def provision_port(com_port, config_bytes, upload_firmware):
    with serial.Serial(com_port, 115200, timeout=0.1) as ser:
        enter_raw_repl(ser)
        device_id = read_device_id(ser)

        if upload_firmware:
            firmware_files = [
                ("sh1106.py", SCRIPT_DIR / "sh1106.py"),
                ("setup_portal.py", SCRIPT_DIR / "setup_portal.py"),
                ("main.py", SCRIPT_DIR / "main_wifi.py"),
            ]
            for remote_name, local_path in firmware_files:
                upload_bytes(ser, remote_name, local_path.read_bytes())

        upload_bytes(ser, "config.json", config_bytes)

        # Exit Raw REPL and trigger soft reboot so the clicker connects immediately
        ser.write(b"\x02")
        time.sleep(0.05)
        ser.write(b"\x04")
        return device_id


def find_pico_ports():
    return {
        p.device
        for p in list_ports.comports()
        if p.vid == PICO_USB_VID
    }


def main():
    parser = argparse.ArgumentParser(description="Batch-provision Pico W scorekeeper clickers over USB.")
    parser.add_argument("--ssid", required=True, help="2.4 GHz Wi-Fi SSID")
    parser.add_argument("--password", default="", help="Wi-Fi password (omit for open network)")
    parser.add_argument("--host", default="auto", help="Scoreboard server IP or 'auto' for UDP discovery")
    parser.add_argument("--port", type=int, default=8089, help="Scoreboard HTTP port (default: 8089)")
    parser.add_argument("--rotate-180", action="store_true", help="Flip OLED 180 degrees")
    parser.add_argument("--upload-firmware", action="store_true", help="Also upload sh1106.py, setup_portal.py, and main.py")
    parser.add_argument("--com", help="Provision a single COM port (e.g. COM4) and exit instead of watching")
    args = parser.parse_args()

    cfg = {
        "wifi_ssid": args.ssid,
        "wifi_password": args.password,
        "server_host": args.host,
        "server_port": args.port,
        "rotate_180": bool(args.rotate_180),
    }
    config_bytes = (json.dumps(cfg, indent=2) + "\n").encode("utf-8")

    mode_desc = "firmware + config.json" if args.upload_firmware else "config.json"
    print(f"Target Wi-Fi: {args.ssid!r} | Server: {args.host}:{args.port} | Writing: {mode_desc}")

    if args.com:
        device_id = provision_port(args.com, config_bytes, args.upload_firmware)
        print(f"[OK] {args.com} -> Clicker ID {device_id} provisioned & rebooting!")
        return

    print("Batch mode ready! Plug in a Pico W (or unplug & replug any connected one). Press Ctrl+C to finish.")
    provisioned_ports = set()
    total_done = 0

    try:
        while True:
            current_ports = find_pico_ports()
            # Clear ports that were unplugged so the next clicker on the same COM port triggers again
            provisioned_ports &= current_ports

            for port in sorted(current_ports - provisioned_ports):
                print(f"\nDetected Pico W on {port}... provisioning...")
                time.sleep(0.5)  # Brief settle delay after USB enumeration
                try:
                    device_id = provision_port(port, config_bytes, args.upload_firmware)
                    total_done += 1
                    provisioned_ports.add(port)
                    print(f"[OK #{total_done}] {port} -> Clicker ID {device_id} ready! Unplug and plug in the next clicker.\a")
                except Exception as exc:
                    print(f"[ERR] {port} failed: {exc}")
                    provisioned_ports.add(port)
                    print("      Unplug and replug this board to retry.")

            time.sleep(0.4)
    except KeyboardInterrupt:
        print(f"\nDone! Provisioned {total_done} clicker(s).")


if __name__ == "__main__":
    main()
