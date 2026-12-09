# Pico W Handheld Scorekeeper Prototype (MicroPython + USB Serial)

Starter firmware and USB Serial bridge for testing a Raspberry Pi Pico W + **1.3" SH1106 I2C OLED (128×64)** + **4 score/penalty buttons** with `ds-scoreboard-flash`.

## 1. Flash MicroPython on the Pico W (One-Time)
1. Hold the **BOOTSEL** button on the Pico W while plugging it into your PC via Micro-USB, then release. It appears as a `RPI-RP2` drive.
2. Open **Thonny** → bottom-right interpreter menu → **Configure interpreter…** → select **MicroPython (Raspberry Pi Pico)** → click **Install or update MicroPython** → pick **Raspberry Pi Pico W** and install.

## 2. Upload Firmware to the Pico W
Copy these two files onto the **Raspberry Pi Pico** in Thonny (**File → Save as… → Raspberry Pi Pico**):
- `sh1106.py`
- `main.py`

*(For your second Pico W, edit `TEAM_SIDE = "BLUE"` near the top of `main.py` before saving, or tap the optional `CONFIG` button on `GP14`.)*

## 3. Standalone Breadboard Test (No Server Required)
Press the **Stop/Restart** button (or green Run button) in Thonny:
- The 1.3" OLED should light up with **`A1 RED`**, **`TEST`**, **`SCORE 0`**, and **`PEN 0`**.
- Pressing each of the 4 buttons should blink the Pico W's onboard green LED, update the big numbers on the OLED, and print a JSON line in Thonny's Shell such as:
  ```json
  {"cmd": "ADD_RED_SCORE", "arena": 1, "side": "RED", "seq": 1}
  ```

## 4. Connect Live to `ds-scoreboard-flash` Over USB
Close Thonny (so the COM port is free), start your scoreboard server, and run:

```powershell
pip install pyserial
python bridge.py --port COM4 --server http://localhost:8080 --arena 1
```
*(Use `--server http://localhost:8089` if running via Docker Compose, and replace `COM4` with your Pico W's port from Device Manager.)*

The OLED header will switch from `TEST` to `OK`, button presses will update the live arena scoreboard immediately, and any edits made in `/arena/1/admin` will sync right back to the Pico W's screen.

## 5. Wireless Wi-Fi Fleet Mode (Pico W — Zero-Config & Managed from `/master`)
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

### Assigning Arena & Team in `/master`
Open **`/master` → Clickers** in your browser:
- Create your arenas first (**`+ Add arena`** in the top bar) if none are active yet.
- Click **Identify** to flash a clicker's OLED (`IDENTIFY!`) and LED for 6 seconds so you know which physical unit is which.
- Rename it (e.g., `Clicker #01`) and pick its **Arena** and **RED / BLUE** side—within ~400 ms, the handheld switches from `UNASSIGNED` to **`A1 BLUE  OK`** with live **SCORE** and **PEN** numbers.
- If the OLED shows **`NO SRV`**, verify Windows Firewall allows inbound TCP on port `8089` (and UDP `45678` if using auto-discovery) on your Private network.

