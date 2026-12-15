# Drone Soccer Multi-Arena Scoreboard and Tournament Management System

A production-grade, authoritative real-time scoreboard, referee console, broadcast overlay engine, and tournament management platform for **FIDA / FAI Drone Soccer**.

Built with **Java 17 / Spring Boot 3**, **Spring WebSocket (STOMP)**, embedded **SQLite JPA**, native **jSerialComm Hardware Buzzer** driver, and a modern **React 18+ / TypeScript / Tailwind CSS** Single Page Application.

---

## ⚡ Key Architecture & Features

### 1. Server-Authoritative 10Hz Clock & Interpolation
- High-precision **`ScheduledExecutorService`** and **`System.nanoTime()`** timing loop executing at 10 Hz (100ms sync ticks).
- Real-time broadcast over STOMP topic `/topic/arena/{arenaId}/state`.
- Frontend clients execute continuous smooth 60fps/120fps local interpolation via **`requestAnimationFrame`** without clock drift.

### 2. Native Serial Hardware Buzzer
- Uses **`jSerialComm`** to pulse `0x01` over serial ports (e.g. `/dev/ttyUSB0` or `COM3`) on match timer `00:00` or manual trigger.
- Non-blocking asynchronous thread dispatch with configurable pulse width (`scoreboard.serial.pulse-ms=800`).
- Graceful simulation fallback with diagnostic logging if hardware is not plugged in.
- Web Audio API dual-harmonic stadium horn synthesizer synced on clients.

### 3. Crowd-Facing Stadium Display (`/arena/:id/display`)
- High-visibility scoreboard designed for stadium LED walls and arena monitors.
- Dynamic side-swap support (Red on Left/Right).
- Dynamic penalty counter with glowing numeric badges supporting arbitrary penalty counts.
- Animated hazard stripe banner during `PENALTY_PHASE`.
- Synchronized high-contrast border flash on `00:00`.
- Automated sponsor takeover carousel with upcoming match schedule during `IDLE` or `INTERMISSION`.

### 4. Referee Admin Console (`/arena/:id/admin`)
- Large touch-optimized buttons for tablet referees.
- **Safety-Guarded Hotkeys** (automatically disabled when typing in modal inputs):
  | Key | Action |
  | --- | --- |
  | `Space` | Start / Pause match timer |
  | `W` / `S` | Blue Score (+1 / -1) |
  | `↑` / `↓` | Red Score (+1 / -1) |
  | `E` / `D` | Blue Penalties (+1 / -1) |
  | `Shift + ↑` / `Shift + ↓` | Red Penalties (+1 / -1) |
  | `B` | Trigger Physical / Audio Buzzer |
- Inline click-to-edit overrides for Team Names, Scores, Penalties, and Clock (+10s, -10s, Reset 03:00, custom time).
- Set awarding (Red, Blue, Tie), side-swap toggle, and match persistence.
- Use **Load from bracket** to select a ready pairing or one already queued for this arena, then confirm the match number and arena. Staff can use draft and published brackets. Loading leaves the clock stopped and links the saved result to the bracket. Finish or reset a match in progress before loading another.
- Open **Match check-in** from the referee console to add missing team members, select one to five flying players, and choose one of them as striker for the loaded match.
- Referees can start any match without a saved flying lineup. Once play starts, the flying lineup is fixed. Use **Change striker** on the referee console to select another player from that lineup during the match.

### 5. Transparent OBS Broadcast Overlays (`/arena/:id/overlay/*`)
- Dedicated zero-background (`background: transparent !important;`) endpoints:
  - `/arena/:id/overlay/lower-third` — 1920x1080 bottom esports HUD.
  - `/arena/:id/overlay/top-bar` — 1920x1080 top esports HUD (mirrors lower-third layout at top of stream).
  - `/arena/:id/overlay/penalty-alert` — dynamic pop-up hazard banner during penalty shootouts.

### 6. Event Staff Master Dashboard (`/master`)
- Multi-cage telemetry grid (Arena 1, 2, 3...) with active scores, running clocks, and emergency pause buttons.
- OBS Discovery Hub with copyable URLs, resolution badges, and live previews.
- Match History & Auditing table with granular set-by-set breakdown and CSV export.
- Expand a saved match to view its audit log. Goal entries credit the striker assigned when the referee recorded the goal. Score corrections that remove a credited goal also record whose credit was removed.
- Open **Top scorers** (`/master?tab=top-scorers`) for each team's leading players across completed matches. Select a tournament to recalculate the leaders for that event. Expand any leader, including tied players, to see their goals by match and opponent. Totals include score corrections and exclude goals without a recorded player.
- Tournament Match Queuing & Arena assignment.
- Use **Teams → Import players** (or **Tournament check-in → Import players**) to bulk-load player names across teams before check-in from a CSV/TSV file or pasted spreadsheet (`Team, Player` or `Team, Player 1, Player 2, ...`), with automatic team registration, duplicate skipping, and an optional replace-roster toggle.
- Use **Teams → Manage players** to add players one by one, paste a multi-line player list, or rename and remove players for manually registered and schedule-imported teams.
- Use **Tournament check-in** at `/tournament/check-in` to register teams in the shared Team Registry, bulk-import player rosters, check in each team when it arrives, and mark the players who are present. Staff can add missing players during check-in. Use **New tournament** to start a separate attendance list.
- Sponsor partner banner manager.

#### Optional tournament brackets

Open **Brackets** from the home page or master dashboard (`/tournament/brackets`). The scoreboard, arena controls, match queue, and history work independently when you skip this step.

1. Name a bracket, choose a format, and add 2–128 teams from the registry or paste names in seed order. Use the arrows to adjust seeds. **Create draft** saves the draw in SQLite.
2. Review the draw and select **Publish bracket**. Spectators can open **Brackets** on `/live` or follow the **Public view** link (`/live?bracket=<id>`). The tab appears when a bracket is published. **Unpublish** hides the draw while retaining its results. Matches you queue still appear on the regular public schedule.
3. Select a ready pairing, choose an arena and optional time, then **Add to match queue**. Load that entry from the referee console or the dashboard queue. Saving the arena result updates the standings and fills the next pairing. Staff choose when and where to queue each newly available match. A separately loaded match with the same teams or number has no effect.
4. Select a match to enter or correct sets won. This changes the bracket only and preserves arena history. To reverse a winner when a later pairing would change, clear the affected results or queue entries from the latest round back. Team seeds and format are editable before play or after clearing all results and queued matches.

**Single elimination** gives the highest seeds any byes. **Double elimination** drops first-time losers into the lower bracket. If its winner beats the undefeated finalist, a reset final decides the tournament. Tied elimination results wait for a staff decision.

**Round robin + playoffs** supports one or more pools. Seeds are distributed across pools in alternating directions. Each pair in a pool plays once. Pool rankings use match wins, set differential, sets won, then original seed. Draws give neither team a win. After all pool matches finish, the chosen number from each pool advance to single elimination.

The spectator view refreshes every eight seconds and shows rounds, placements, match wins and losses, draws where applicable, and sets won and lost. Byes add no wins. Pool tables retain their own results during playoffs.

### 7. Public Live Spectator Portal & Arena Info Displays (`/live`, `/live/arena/:id/display` & Dedicated Port `8081` + Optional Cloudflare Tunnel)
- Mobile-first, read-only public interface for spectators to browse all active flight cages, click into any match for a live scoreboard & set-by-set breakdown, view completed results, and check the upcoming schedule.
- **Public Arena Information Displays (`/live/arena/:id/display`, aliased at `/live/arena/:id/info` & `/live/arena/:id/board`)**:
  - Designed for tournament TVs, staging monitors, pit displays, and spectators via the Cloudflare-tunneled public portal.
  - Displays **Current Match Running**, **Next Match (On Deck)**, and **Upcoming Matches Queue** (plus optional Set Breakdown, Recent Results, and Sponsors) with live WebSocket sync.
  - **Configurable Visibility (Interactive Drawer & URL Query Parameters)**:
    - Hide any elements via `?hide=current,clock,scores,next,upcoming,header,controls` (or `?current=0`, `?next=0`, `?upcoming=0`).
    - Show extra sections via `?show=sets,recent,sponsors`, or restrict strictly with `?only=next,upcoming`.
    - Clean kiosk mode with `?kiosk=1` (hides toolbar controls; press `C` to reopen Customize drawer, `F` for fullscreen), queue limit `?limit=5`, and theme lock `?theme=dark|light`.
    - Built-in presets (`?preset=full|staging|current-next|scoreboard`), e.g. `/live/arena/1/display?hide=current&kiosk=1` for pit/staging queues.
- Served automatically on a dedicated read-only HTTP port (`PUBLIC_PORT=8081`, mapped to `8090` in Docker Compose) and also previewable on LAN at `/live`.
- **Optional Cloudflare Tunnel**: Pass `CLOUDFLARE_TUNNEL_TOKEN` (via `.env` or environment variable) and `cloudflared` automatically starts inside the container — no extra container or open firewall ports required.
- **Read-Only Security Lockdown**: All requests arriving on `PUBLIC_PORT` (`8081`) or via Cloudflare Tunnel headers (`CF-Ray` / `CF-Connecting-IP`) are strictly restricted at both the HTTP and WebSocket STOMP layers:
  - Only `GET` / `HEAD` / `OPTIONS` to public spectator endpoints (`/api/public/**`, `/api/arenas`, `/api/matches`, `/api/queue`, `/api/sponsors`, `/api/teams/logos/**`) are permitted.
  - All mutations (`POST`/`PUT`/`DELETE`/`PATCH`), internal audit/config APIs, and STOMP `SEND` commands (`/app/**`) are rejected (`403` / `MessageDeliveryException`).
  - Admin and Referee routes (`/master`, `/admin`, `/referee`, `/arena/*/referee`) redirect cleanly to the public live home (`/`).

---

## 🚀 Quick Start & Deployment

### Option A: Docker Compose (Recommended)

```bash
# Clone the repository
git clone https://github.com/your-org/ds-scoreboard-flash.git
cd ds-scoreboard-flash

# Build and run the unified container
docker-compose up -d --build
```

Access the staff/referee interface at **`http://localhost:8089`** and the read-only public spectator portal locally at **`http://localhost:8090`** (or `/live`).

#### Publishing Live Results Publicly with Cloudflare Tunnel (Optional):
1. Copy `.env.example` to `.env` and set your tunnel token (and optional public URL):
   ```env
   CLOUDFLARE_TUNNEL_TOKEN=eyJhIjoi...
   PUBLIC_SITE_URL=https://live.yourtournament.com
   ```
2. In the **Cloudflare Zero Trust Dashboard** → **Networks** → **Tunnels** → your tunnel → **Public Hostname**, configure:
   - **Service Type:** `HTTP`
   - **URL:** `localhost:8081`
3. Start or restart the container:
   ```bash
   docker-compose up -d --build
   ```
   When `CLOUDFLARE_TUNNEL_TOKEN` is blank or omitted, the container runs normally without starting `cloudflared`.

#### Hardware Buzzer Passthrough in Docker:
To connect a physical USB relay or Arduino buzzer to the container on Linux:
Uncomment the `devices:` section in `docker-compose.yml`:
```yaml
devices:
  - /dev/ttyUSB0:/dev/ttyUSB0
privileged: true
```

---

### Option B: Local Development

#### 1. Backend (Java 17+ & Maven)
```bash
cd backend
mvn clean package -DskipTests
java -jar target/scoreboard-engine-1.0.0.jar
```
Backend runs on `http://localhost:8080`.

#### 2. Frontend (Node.js 18+ & Vite)
```bash
cd frontend
npm install
npm run dev
```
Vite dev server runs on `http://localhost:3000` and automatically proxies `/api` and `/ws-scoreboard` to `http://localhost:8080`.

---

## 📡 API & WebSocket Reference

### WebSocket / STOMP Broker (`/ws-scoreboard`)
- **Subscribe:**
  - `/topic/arena/{arenaId}/state` — 10Hz authoritative state payload.
  - `/topic/arena/{arenaId}/buzzer` — Instant buzzer event triggers.
  - `/topic/arenas/summary` — Aggregate multi-arena telemetry.
- **Publish Commands:**
  - Destination: `/app/arena/{arenaId}/command`
  - Payload:
    ```json
    {
      "type": "START_TIMER",
      "arenaId": 1
    }
    ```

### REST Endpoints
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/public/context` | Public/staff portal mode detection |
| `GET` | `/api/public/overview` | All arenas, recent results, schedule, and sponsors for public hub |
| `GET` | `/api/public/brackets`, `/api/public/brackets/{id}` | Published bracket list and read-only draw with standings |
| `GET` / `POST` | `/api/brackets` | Staff bracket list including drafts, or create a bracket |
| `GET` / `PUT` | `/api/brackets/{id}` | Staff draw and settings, including publication |
| `POST` | `/api/brackets/{id}/matches/{key}/queue` | Queue a ready pairing in an arena |
| `POST` | `/api/brackets/{id}/matches/{key}/load` | Load a bracket pairing directly into the referee’s arena using the bracket version, arena ID and current match session ID |
| `PUT` / `DELETE` | `/api/brackets/{id}/matches/{key}` | Record sets won, or clear a bracket result or queue entry |
| `GET` | `/api/public/arenas` | Public list of active arenas with live summary, next match, and upcoming count |
| `GET` | `/api/public/arenas/{id}` | Full public arena details (`currentMatch`, `nextMatch`, `upcomingMatches`, `recentMatches`, `sponsors`) |
| `GET` | `/api/public/arenas/{id}/current` | Currently running match state for a specific arena |
| `GET` | `/api/public/arenas/{id}/next` | Next scheduled match on deck for a specific arena |
| `GET` | `/api/public/arenas/{id}/upcoming` | Upcoming scheduled queue for a specific arena (`?limit=N&includeNext=true\|false`) |
| `GET` | `/api/arenas` | Get all active arena telemetry summaries |
| `GET` | `/api/arenas/{id}` | Get full arena state snapshot |
| `POST` | `/api/arenas/{id}/command` | Dispatch control command |
| `POST` | `/api/arenas/{id}/override-score` | Manual score/penalty/team override |
| `POST` | `/api/arenas/{id}/timer` | Custom timer adjustment |
| `POST` | `/api/arenas/{id}/buzzer` | Trigger buzzer |
| `POST` | `/api/arenas/emergency-pause` | Emergency pause all cages |
| `POST` | `/api/arenas/emergency-resume` | Resume all cages |
| `GET` | `/api/matches` | Get historical match records |
| `GET` | `/api/matches/top-scorers` | Staff only. Get each team's leading scorers and their scoring matches. Use `?tournament=Name` for one tournament or `?tournament=` for matches without a tournament. |
| `GET` | `/api/matches/audit-logs` | Get event audit log |
| `GET` | `/api/matches/{id}/audit-logs` | Get the audit log for a saved match |
| `GET` / `POST` | `/api/queue` | Manage scheduled match queue |
| `GET` / `POST` | `/api/sponsors` | Manage partner sponsor carousel |

---

## 🗄️ Database & Persistence
- **Storage:** Embedded SQLite at `/data/scoreboard.db` (or `./data/scoreboard.db`).
- Automatic schema creation via Spring Data JPA and Hibernate Community SQLite Dialect.
- Automatically seeds default sponsors, sample matches, and arena telemetry on initial startup.

---

## 📄 License
MIT License. Built for the Drone Soccer community.
