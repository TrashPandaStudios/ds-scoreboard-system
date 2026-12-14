# Pico handheld scorekeepers

Both versions use the **1.3" SH1106 I2C OLED (128×64)** on GP4/GP5. Connect score +/− to GP10/GP11 and penalty +/− to GP12/GP13. Each button connects its GPIO to GND when pressed. Assign every live unit in **`/master` → Clickers**.

| Connection | Board | Files on the board | Host |
| --- | --- | --- | --- |
| USB | Pico or Pico W | `main.py`, `sh1106.py` | One `bridge.py` process per serial port |
| Wi-Fi | Pico W | `main_wifi.py` saved as `main.py`, `sh1106.py`, `setup_portal.py` | Scoreboard server |

For a new board, hold **BOOTSEL** while plugging it into USB. In Thonny, select **MicroPython (Raspberry Pi Pico)** and install the firmware matching your board, **Pico** or **Pico W**.

## Wired USB setup

1. In Thonny, save [`sh1106.py`](sh1106.py) and [`main.py`](main.py) on the Pico. To flip the OLED, optionally save `{"rotate_180": true}` as `config.json`. When upgrading, use the new `main.py` and [`bridge.py`](bridge.py) together.
2. Close Thonny and reconnect the Pico with a USB data cable. In **TEST** mode the four buttons update local counters and blink the LED. Those presses never affect a match.
3. Start the scoreboard. On the computer connected to the Pico, run the following from `hardware/pico-scorekeeper`. Replace `COM4` with the port shown for your board.

   ```powershell
   python -m pip install pyserial
   python -m serial.tools.list_ports -v
   python bridge.py --port COM4
   ```

   The default is `http://127.0.0.1:8089` for Docker Compose. For a native backend, add `--server http://127.0.0.1:8080`. If the server runs on another computer, use its staff URL. Keep the bridge running.

4. Open [Master → Clickers](http://localhost:8089/master?tab=clickers). Create an arena if needed. Find the board by its `USB-XXXXXX` ID, click **Identify** to verify it, and select the arena and **RED** or **BLUE**. The ID follows the board across COM ports. The old `--arena` argument is ignored.
5. Check that the OLED shows the correct arena, color and **OK**. In a practice arena, press each button once and verify that only the assigned team changes. Edit the score from the referee console and confirm the OLED follows.

Live counts come from the server. The bridge polls every 400 ms and retries a failed button request once using the same command ID. The LED flashes on acknowledgement. The optional **CONFIG** button on GP14 requests the next assignment, cycling RED then BLUE through arenas 1–4. USB power needs no battery divider. Wired units omit battery and Wi-Fi signal readings.

| OLED | Meaning |
| --- | --- |
| `TEST` | Local button check after boot. Confirm the bridge has the correct COM port. |
| `UNASSIGNED` | Scoring is locked. Assign the board in Clickers. |
| `NO ARENA` | The saved arena is missing. Create it or reassign the board. |
| `NO SRV` | The bridge could not reach the scoreboard. Check the staff URL and server. |
| `NO USB` | No response for four seconds. Check the cable and restart the bridge if it exited. |

After a live connection drops, the board keeps its last confirmed counts and ignores scoring presses until the next successful sync. Reboot without a bridge to return to **TEST**.

## Wireless setup (Pico W)
All Pico W handhelds run identical firmware (`sh1106.py`, `setup_portal.py`, and `main_wifi.py` saved as `main.py`) and register themselves automatically with `ds-scoreboard-flash`.

### Option A: Batch-Provision 16+ Clickers Over USB in ~1 Minute (Fastest!)
Close Thonny, then run [`provision.py`](provision.py) once and plug each Pico W into your laptop for ~2 seconds:
```powershell
pip install pyserial
python provision.py --ssid "YOUR_2.4GHZ_WIFI" --password "YOUR_PASSWORD" --host auto --port 8089 --upload-firmware
```
- Omit `--upload-firmware` if the firmware is already flashed and you only want to change the event Wi-Fi credentials.
- It prints each clicker's 6-character **ID** as it finishes so you can label units while provisioning.

### Option B: Phone Captive-Portal Setup (No Laptop Needed On Site)
1. Upload `sh1106.py`, `setup_portal.py`, and `main_wifi.py` (saved as `main.py`) once.
2. To configure or change Wi-Fi on site, **hold `CONFIG` (`GP14`) OR hold BOTH `+1 SCORE` + `-1 SCORE` (`GP10` + `GP11`) while plugging in power** *(also triggers automatically if no Wi-Fi is saved yet or initial boot Wi-Fi fails)*.
3. The OLED displays **`SETUP WIFI`**, hotspot **`DS-Clicker-XXXX`**, and **`http://192.168.4.1`**.
4. Join `DS-Clicker-XXXX` on your phone—a setup page pops up (or browse to `http://192.168.4.1`) with nearby 2.4 GHz networks clickable. Enter credentials, leave Server IP as **`auto`** (or enter a static IP), and tap **Save & Reboot**.

### Auto-Discovering the Scoreboard Server (`"server_host": "auto"`)
- The Spring Boot backend broadcasts a UDP discovery beacon on port `45678` (`ScoreboardDiscoveryBeaconService`), so clickers find your scoreboard automatically when running natively or on Linux host networking.
- **Windows / macOS Docker Desktop note:** Docker Desktop's virtual NAT bridge blocks outbound container UDP broadcasts from reaching your physical Wi-Fi LAN. Either set a fixed server IP (e.g., `--host 192.168.50.10` with a tournament router DHCP reservation) **or** run the tiny host helper on your Windows/macOS laptop:
  ```powershell
  python beacon.py --port 8089
  ```

## Assigning Arena & Team in `/master`
Open **`/master` → Clickers** in your browser:
- Create your arenas first (**`+ Add arena`** in the top bar) if none are active yet.
- Click **Identify** to flash a clicker's OLED (`IDENTIFY!`) and LED for 6 seconds so you know which physical unit is which.
- Rename it (e.g., `Clicker #01`) and pick its **Arena** and **RED / BLUE** side—within ~400 ms, the handheld switches from `UNASSIGNED` to **`A1 BLUE  OK`** with live **SCORE** and **PEN** numbers.
- If the OLED shows **`NO SRV`**, verify Windows Firewall allows inbound TCP on port `8089` (and UDP `45678` if using auto-discovery) on your Private network.

