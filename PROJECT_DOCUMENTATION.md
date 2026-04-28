# 🛡️ AI-Powered Exam Monitoring System — Full Project Documentation

> **Version:** 1.0.0 | **Stack:** React + Vite + Node.js + Socket.IO + WebRTC  
> **Last Updated:** 2026-04-27

---

## 📋 Table of Contents

1. [Project Overview](#1-project-overview)
2. [Architecture](#2-architecture)
3. [Technology Stack](#3-technology-stack)
4. [Project Structure](#4-project-structure)
5. [Backend — server.js](#5-backend--serverjs)
6. [Frontend — App.jsx](#6-frontend--appjsx)
7. [Frontend — StudentPortal.jsx](#7-frontend--studentportaljsx)
8. [Frontend — HostDashboard.jsx](#8-frontend--hostdashboardjsx)
9. [WebSocket Event Reference](#9-websocket-event-reference)
10. [Security & Proctoring Features](#10-security--proctoring-features)
11. [All Tasks Completed](#11-all-tasks-completed)
12. [How to Run](#12-how-to-run)

---

## 1. Project Overview

**AI-Powered Exam Monitor** is a real-time, browser-based online proctoring platform built for secure online assessments. It enforces exam integrity through:

- Mandatory full-screen mode
- Live screen sharing (WebRTC)
- Continuous behavioral monitoring (tab switching, window blur, Escape key, fullscreen exit)
- AI-assisted malpractice analysis (Google Gemini API)
- Visual frame comparison for on-screen overlay detection
- A real-time invigilator dashboard with manual override controls

The system is split into two roles:
- **Invigilator (Host):** Creates a session, monitors all students via live screen feeds, receives real-time alerts, and can lock/submit any student's exam.
- **Student:** Joins a session using a 6-digit code, shares their screen, enters full-screen mode, and answers MCQ questions.

---

## 2. Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        BROWSER (STUDENT)                        │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  StudentPortal.jsx                                       │   │
│  │  • Login → Warning → Exam flow                          │   │
│  │  • Screen capture via getDisplayMedia()                  │   │
│  │  • WebRTC peer (initiator) → sends stream to host       │   │
│  │  • Behavioral monitoring (Escape, blur, visibility,     │   │
│  │    fullscreen, inactivity, DOM heuristics, frame diff)  │   │
│  │  • Emits: join-session, anomaly-detected, exam_violation│   │
│  └──────────────────────┬──────────────────────────────────┘   │
│                         │ Socket.IO + WebRTC                    │
└─────────────────────────│───────────────────────────────────────┘
                          │
┌─────────────────────────▼───────────────────────────────────────┐
│                     BACKEND (Node.js)                           │
│  server.js                                                      │
│  • Express HTTP server                                          │
│  • Socket.IO for real-time events                               │
│  • In-memory session store: sessions{}                          │
│  • Relays: WebRTC signals, alerts, enforce-action               │
│  • Manages: create-session, join-session, disconnect cleanup    │
└─────────────────────────┬───────────────────────────────────────┘
                          │ Socket.IO + WebRTC
┌─────────────────────────▼───────────────────────────────────────┐
│                     BROWSER (HOST)                              │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │  HostDashboard.jsx                                       │   │
│  │  • Creates session, shares 6-digit code                 │   │
│  │  • WebRTC peer (receiver) → renders student streams     │   │
│  │  • Smart Focus: auto-highlights flagged students        │   │
│  │  • Real-time activity log with screenshot evidence      │   │
│  │  • AI Behavioral Summary via Gemini API                 │   │
│  │  • Manual overrides: Allow, Malpractice, Lock Screen    │   │
│  │  • Strict Mode: auto-enforce on violation limit         │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. Technology Stack

### Backend
| Package | Version | Purpose |
|---|---|---|
| `express` | ^4.19.2 | HTTP server |
| `socket.io` | ^4.7.5 | Real-time bidirectional events |
| `cors` | ^2.8.5 | Cross-origin request handling |
| `uuid` | ^9.0.1 | Unique ID generation (available, used via Math.random for session IDs) |
| Node.js | `--watch` flag | Auto-restart on file change (dev) |

### Frontend
| Package | Version | Purpose |
|---|---|---|
| `react` | ^18.2.0 | UI framework |
| `react-dom` | ^18.2.0 | DOM rendering |
| `react-router-dom` | ^6.22.3 | Client-side routing (Home / Host / Student) |
| `socket.io-client` | ^4.7.5 | WebSocket connection to backend |
| `simple-peer` | ^9.11.1 | WebRTC abstraction for P2P streaming |
| `lucide-react` | ^0.368.0 | Icon library |
| `vite` | ^5.2.0 | Fast dev server & bundler |
| `tailwindcss` | ^3.4.3 | Utility CSS framework |

---

## 4. Project Structure

```
Adv_Exam/
├── backend/
│   ├── server.js          ← Express + Socket.IO server (all WS logic)
│   └── package.json       ← Backend dependencies
│
├── frontend/
│   ├── src/
│   │   ├── main.jsx       ← React entry point
│   │   ├── App.jsx        ← Router + Home screen
│   │   ├── index.css      ← Global styles + design tokens
│   │   └── components/
│   │       ├── HostDashboard.jsx   ← Invigilator view
│   │       └── StudentPortal.jsx   ← Student exam view
│   ├── vite.config.js
│   └── package.json       ← Frontend dependencies
│
└── PROJECT_DOCUMENTATION.md  ← This file
```

---

## 5. Backend — `server.js`

### Responsibilities
- Creates and manages exam **sessions** in memory (`sessions{}` object)
- Acts as a **WebRTC signaling relay** between student and host peers
- Forwards **anomaly alerts** and **exam_violation** events to the host
- Handles **student reconnection** (rejoin by roll number)
- Cleans up on disconnect

### Session Data Model
```js
sessions[sessionId] = {
  hostId: socket.id,          // Host's socket ID
  students: [
    {
      socketId: socket.id,
      name: "John Doe",
      rollNumber: "PC-47",
      flagged: false
    }
  ]
}
```

### Socket.IO Event Handlers (Server-side)

| Event (Received) | From | Description |
|---|---|---|
| `create-session` | Host | Generates a 6-digit session code, stores in `sessions{}` |
| `join-session` | Student | Adds student to session; handles rejoin by roll number |
| `signal` | Both | Relays WebRTC ICE/SDP signal to target socket |
| `anomaly-detected` | Student | Flags student, forwards alert + screenshot to host |
| `exam_violation` | Student | Dedicated violation event (see Section 9) |
| `enforce-action` | Host | Sends Lock Screen or Auto-Submit to a specific student |
| `network-status` | Student | Notifies host of student going online/offline |
| `disconnect` | Both | Cleans up session; notifies host if student left; ends session if host left |

---

## 6. Frontend — `App.jsx`

### Routes
| Path | Component | Description |
|---|---|---|
| `/` | `Home` | Landing page with role selection |
| `/host` | `HostDashboard` | Invigilator view |
| `/student` | `StudentPortal` | Student exam view |

### Home Screen
- Displays two large cards: **Host Dashboard** and **Student Portal**
- Animated background glows (primary blue + danger red)
- Uses `react-router-dom` `useNavigate` for routing
- Glassmorphism design with hover scale animations

---

## 7. Frontend — `StudentPortal.jsx`

### State Variables

| State | Type | Purpose |
|---|---|---|
| `socket` | Socket | Socket.IO connection instance |
| `sessionId` | string | 6-digit code entered by student |
| `studentName` | string | Student's full name |
| `rollNumber` | string | Student's roll number |
| `joined` | boolean | Whether student has joined the session |
| `screenShared` | boolean | Whether getDisplayMedia is active |
| `step` | string | `'login'` → `'warning'` → `'exam'` |
| `acceptedTerms` | boolean | Warning screen checkbox |
| `streamReady` | boolean | Screen share stream acquired |
| `error` | string | Error message for UI |
| `currentQuestionIndex` | number | Active MCQ index |
| `answers` | object | `{ questionId: selectedOption }` |
| `isSubmitted` | boolean | Whether exam is submitted |
| `warningMessage` | string | Popup warning text (auto-clears after 5s) |
| `isLocked` | boolean | Whether host locked this student's screen |
| `isOffline` | boolean | Network connectivity status |
| `showPresenceCheck` | boolean | Random presence modal trigger |
| `isFullscreenExited` | boolean | Blocking overlay trigger |
| `fullscreenExitCount` | number | Total fullscreen exits (escalates at 3) |

### Refs

| Ref | Purpose |
|---|---|
| `streamRef` | Holds the active `MediaStream` from screen share |
| `peerRef` | Holds the `simple-peer` WebRTC instance |
| `mediaRecorderRef` | Holds the `MediaRecorder` for local recording |
| `recordedChunksRef` | Accumulates recorded video blobs |

### Exam Flow (Step-by-step)

```
[Login Screen]
  ↓ Student fills: Name, Roll Number, Session Code
  ↓ clicks "Continue"

[Warning Screen]  ← step = 'warning'
  ↓ Displays proctoring rules
  ↓ Requires checkbox acceptance
  ↓ Click "1. Share Screen" → getDisplayMedia() → screen stream acquired
  ↓ Background MediaRecorder starts (5s chunks)
  ↓ Click "2. Enter Full-Screen & Start"
      → requestFullscreen()
      → socket.emit('join-session')
      → WebRTC peer created (initiator: true, stream attached)
      → setupMonitoring() called

[Exam Screen]  ← step = 'exam', joined = true, screenShared = true
  ↓ MCQ questions rendered
  ↓ Continuous proctoring active
  ↓ Can be Submitted, Locked (by host), or Auto-Submitted
```

### `setupMonitoring(sessionId)` — Proctoring Engine

The core proctoring logic, called once after the exam starts.

#### `emitViolation(type, reason)` — NEW dedicated event
```js
socket.emit('exam_violation', {
  sessionId,
  studentName,
  type,       // 'ESCAPE_KEY' | 'FULLSCREEN_EXIT' | 'TAB_SWITCH' | 'WINDOW_BLUR'
  reason,     // human-readable string
  timestamp   // ISO 8601 UTC
});
```

#### `triggerAnomaly(type, message, popupMsg)` — rich alert with screenshot
```js
socket.emit('anomaly-detected', { sessionId, type, message, screenshot });
// Also sets warningMessage popup on student UI (auto-clears in 5s)
```

#### Detection Mechanisms

| # | Mechanism | API Used | Events Emitted |
|---|---|---|---|
| 1 | Tab switch / minimize | `document.visibilitychange` | `exam_violation` (TAB_SWITCH) + `anomaly-detected` (TAB_HIDDEN) |
| 2 | Window blur / Alt+Tab | `window.blur` | `exam_violation` (WINDOW_BLUR) + `anomaly-detected` (WINDOW_BLUR) |
| 3 | Window focus return | `window.focus` | Clears warning message |
| 4 | Fullscreen exit | `document.fullscreenchange` (+ webkit/moz/MS variants) | `exam_violation` (FULLSCREEN_EXIT) + `anomaly-detected` (Exited Fullscreen) |
| 5 | **Escape key press** | `window.keydown`, `e.key === 'Escape'` | `exam_violation` (ESCAPE_KEY) + `anomaly-detected` (ESCAPE_KEY) |
| 6 | Inactivity (30s) | `mousemove`, `keydown`, `scroll` + `setTimeout` | `anomaly-detected` (Inactivity Detected) |
| 7 | DOM overlay detection | `MutationObserver` on `document.body` | `anomaly-detected` (Overlay Detected) |
| 8 | Visual frame comparison | Canvas pixel diff on screen stream (every 1.5s) | `anomaly-detected` (Overlay Detected) if >20% pixels change |
| 9 | Random presence check | `setInterval` every 3 minutes | Renders modal; if ignored for 15s → `anomaly-detected` (Inactivity) |
| 10 | Screen share stopped | `videoTrack.onended` | `anomaly-detected` (Stream Stopped) |
| 11 | Network offline | `window.offline` event | Sets `isOffline` → shows offline overlay |

#### Focus Alert Debounce
`blur` + `visibilitychange` can fire simultaneously (e.g. Alt+Tab). A 2-second debounce (`canFireFocusAlert()`) prevents duplicate alerts.

### `captureScreenshot()` — Evidence Collection
Draws the current screen share frame to a hidden `<canvas>`, exports as JPEG (50% quality) data URL. Attached to every `anomaly-detected` event for evidence in the host dashboard.

### Local Persistence
- `localStorage['studentSession']` — persists Name/RollNumber/SessionId across refreshes
- `localStorage['exam_answers']` — persists MCQ answers in case of page reload

### Fullscreen Exit Blocking Overlay
When `isFullscreenExited === true`, a full-viewport `z-[100]` overlay renders on top of the exam, blocking all interaction until the student clicks **"🔒 Re-enter Exam Mode"** (which calls `requestFullscreen()` again). At 3+ exits, a `[HIGH-RISK MALPRACTICE]` banner appears.

### Host-Enforced Actions (received from server)
```js
socket.on('enforce-action', ({ action }) => {
  if (action === 'Auto-Submit')   → setIsSubmitted(true)
  if (action === 'Lock Screen')   → setIsLocked(true)
  if (action === 'Unlock Screen') → setIsLocked(false)
})
```

---

## 8. Frontend — `HostDashboard.jsx`

### State Variables

| State | Type | Purpose |
|---|---|---|
| `socket` | Socket | Socket.IO connection |
| `sessionId` | string | Active session code |
| `students` | array | All connected students (with stream, alerts, flags) |
| `alertsLog` | array | Global activity log (all students) |
| `strictMaxViolations` | number | Threshold for auto-enforce (default: 3) |
| `strictAction` | string | `'Lock Screen'` or `'Auto-Submit'` |
| `showSettings` | boolean | Strict Mode config modal visibility |
| `selectedStudentId` | string | Student whose timeline/AI modal is open |
| `aiSummary` | string | Gemini API response text |
| `isAnalyzing` | boolean | Loading state for AI analysis |

### Student Object Model
```js
{
  socketId: string,
  name: string,
  rollNumber: string,
  stream: MediaStream | null,   // WebRTC stream from student
  flagged: boolean,             // Has unresolved alert
  malpractice: boolean,         // Invigilator confirmed malpractice
  alerts: AlertData[],          // Full alert history for this student
  violationsCount: number,      // Auto-increment for strict mode
  lastAlertType: string,        // Most recent alert type
  focusLost: boolean,           // True if WINDOW_BLUR or TAB_HIDDEN ever triggered
}
```

### Socket.IO Event Handlers (Host-side)

| Event (Received) | Description |
|---|---|
| `student-joined` | Adds new student tile to grid |
| `student-rejoined` | Updates socketId + clears stale stream for reconnecting student |
| `student-left` | Removes student from grid, destroys WebRTC peer |
| `signal` | WebRTC signaling — creates receiver peer if needed, assigns stream |
| `alert` | Appends to alertsLog, updates student flags, auto-enforces if violation limit hit |

### Smart Focus Area
Flagged students (`flagged: true`) appear in a separate **"Smart Focus"** section at the top, above the normal grid. The dashboard **auto-focuses** (opens the student) on `Overlay Detected`, `WINDOW_BLUR`, `TAB_HIDDEN`, and `Exited Fullscreen` events.

### Manual Override Actions
| Button | Action | Effect |
|---|---|---|
| **Allow / Resume** | `'resume'` | `flagged = false`, `malpractice = false`; emits `enforce-action: Unlock Screen` |
| **Analyze** (AI) | Opens analysis modal | Sends alert log to Gemini API for behavioral summary |
| **Confirm Malpractice** | `'malpractice'` | `malpractice = true`; emits `enforce-action: Lock Screen` |
| **Undo / Resume** | `'resume'` (from malpractice) | Reverts malpractice flag; emits `enforce-action: Unlock Screen` |

### Strict Mode (Auto-Enforcement)
Configured via Settings modal. Uses a `strictConfigRef` (ref, not state) to avoid stale closure issues inside the `alert` handler:
```js
strictConfigRef.current = { max: strictMaxViolations, action: strictAction, sessionId }
```
When `violationsCount` reaches `max`, the server is immediately told to enforce the selected action on that student.

### AI Behavioral Analysis (Gemini API)
```
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent
Prompt: "Analyze the following activity log for student {name}... Are they likely cheating?"
Input: Formatted alert log with timestamps
Output: Displayed in the "AI Behavioral Summary" panel
```

### VideoStream Component
A dedicated sub-component that uses a `useRef` + `useEffect` to safely assign `srcObject` to the `<video>` element (required because React's JSX cannot set `srcObject` directly). Displays a red glowing border when the student is flagged.

---

## 9. WebSocket Event Reference

### Complete Event Map

```
CLIENT (Student) ──────────────────────────────→ SERVER → CLIENT (Host)
─────────────────────────────────────────────────────────────────────────
join-session     → validates, stores, notifies  → student-joined / student-rejoined
signal           → relays to targetId           → signal (for WebRTC handshake)
anomaly-detected → flags student, forwards      → alert (with screenshot)
exam_violation   → (logged/forwarded)           → exam_violation (dedicated event)
enforce-action   → (host only) relays           → enforce-action (to student)
network-status   → relays to host               → alert (Network Event type)

SERVER ─────────────────────────────────────────→ CLIENTS
─────────────────────────────────────────────────────────────────────────
session-ended    → host disconnected            → All students in session
student-left     → student disconnected         → Host only
```

### `exam_violation` Event Payload
```js
{
  sessionId:   string,    // e.g. "482910"
  studentName: string,    // e.g. "John Doe"
  type:        string,    // 'ESCAPE_KEY' | 'FULLSCREEN_EXIT' | 'TAB_SWITCH' | 'WINDOW_BLUR'
  reason:      string,    // Human-readable description
  timestamp:   string,    // ISO 8601, e.g. "2026-04-27T15:30:00.000Z"
}
```

### `anomaly-detected` Event Payload
```js
{
  sessionId:  string,
  type:       string,       // 'TAB_HIDDEN' | 'WINDOW_BLUR' | 'Exited Fullscreen' |
                            // 'ESCAPE_KEY' | 'Inactivity Detected' | 'Stream Stopped' |
                            // 'Overlay Detected'
  message:    string,
  screenshot: string | null // JPEG data URL (base64)
}
```

### `alert` Event Payload (forwarded to host)
```js
{
  studentId:   string,
  studentName: string,
  rollNumber:  string,
  type:        string,
  message:     string,
  screenshot:  string | null,
  timestamp:   string
}
```

---

## 10. Security & Proctoring Features

### Browser-Level Restrictions
| Feature | Implementation |
|---|---|
| Right-click disabled | `onContextMenu={(e) => e.preventDefault()}` |
| Copy/Paste/Cut disabled | `onCopy`, `onPaste`, `onCut` event prevention |
| Text selection blocked | `select-none` CSS class on exam container |
| Fullscreen enforced | `document.documentElement.requestFullscreen()` |
| Fullscreen exit blocked | Opaque overlay with re-enter button |
| Screen share required | `getDisplayMedia()` with `displaySurface: 'monitor'` |
| Background recording | `MediaRecorder` on screen stream, 5s chunks |
| AI tool hint | `document.title = "Exam Session Active - Proctoring Enabled"` |
| Global flag | `window.isProctoredExam = true` for extension detection |

### Detection Hierarchy
```
Tier 1 (Immediate): Escape key, Tab switch, Window blur
Tier 2 (Structural): Fullscreen exit (blocks exam access)
Tier 3 (Behavioral): Inactivity (30s), Presence check (3 min)
Tier 4 (Visual): DOM overlay heuristics, Frame pixel comparison (1.5s)
```

### Escalation System
- Each real violation increments `violationsCount` per student
- At 3 fullscreen exits: `[HIGH-RISK MALPRACTICE]` flag added to alert
- At Strict Mode limit: Auto-enforce `Lock Screen` or `Auto-Submit`
- Invigilator can manually override at any time

---

## 11. All Tasks Completed

### ✅ Phase 1 — Core Architecture
- [x] Project scaffolded with Vite + React frontend
- [x] Node.js + Express + Socket.IO backend
- [x] Two-role routing: `/host` and `/student`
- [x] In-memory session store with 6-digit session codes
- [x] WebRTC peer-to-peer screen streaming (student → host) via `simple-peer`
- [x] WebRTC signaling relay through the Socket.IO server

### ✅ Phase 2 — Student Portal
- [x] Login form: Name, Roll Number, Session Code
- [x] 3-step flow: Login → Warning → Exam
- [x] Pre-exam deterrence warning screen with checkbox acceptance
- [x] Mandatory screen share via `getDisplayMedia({ displaySurface: 'monitor' })`
- [x] Background screen recording via `MediaRecorder` (5s chunks, local)
- [x] Forced fullscreen via `requestFullscreen()` on exam start
- [x] MCQ exam UI with Previous/Next navigation and Submit
- [x] Answer persistence via `localStorage`
- [x] Session persistence (rejoin after refresh) via `localStorage`
- [x] Submitted state → success screen
- [x] Host-locked state → lock screen with message
- [x] Network offline detection → offline overlay

### ✅ Phase 3 — Behavioral Monitoring
- [x] **Tab switch detection** via `document.visibilitychange`
- [x] **Window blur / Alt+Tab detection** via `window.blur`
- [x] **Focus debounce** (2s) to prevent double-firing of blur + visibilitychange
- [x] **Fullscreen exit detection** via `fullscreenchange` (+ webkit/moz/MS)
- [x] **Fullscreen blocking overlay** — renders above exam, forces re-entry
- [x] **Escape key detection** via `window.keydown` (`e.key === 'Escape'`)
- [x] **Inactivity detection** (30s timer, reset on mousemove/keydown/scroll)
- [x] **Random presence check** modal (every 3 minutes, 15s to respond)
- [x] **DOM overlay heuristics** via `MutationObserver` (fixed/absolute + high z-index)
- [x] **Visual frame comparison** (Canvas pixel diff at 100px width, every 1.5s, >20% threshold)
- [x] **Behavioral burst correlation** — repeated rapid screen changes flagged as "repeated pop-ups"
- [x] **Screenshot capture** on every anomaly (JPEG, 50% quality, from screen stream)
- [x] **Auto-escalation** for 3+ fullscreen exits → `[HIGH-RISK MALPRACTICE]`
- [x] Student-side warning popup with 5s auto-dismiss

### ✅ Phase 4 — `exam_violation` WebSocket Event
- [x] Dedicated `emitViolation(type, reason)` helper inside `setupMonitoring`
- [x] Emits `exam_violation` event with: `sessionId`, `studentName`, `type`, `reason`, `timestamp`
- [x] Wired to **Escape key** press (`ESCAPE_KEY`)
- [x] Wired to **fullscreen exit** (`FULLSCREEN_EXIT`) with count and HIGH-RISK flag
- [x] Wired to **tab switch** / visibility hidden (`TAB_SWITCH`)
- [x] Wired to **window blur** / Alt+Tab (`WINDOW_BLUR`)
- [x] Runs **in parallel** with existing `anomaly-detected` — no regressions

### ✅ Phase 5 — Host Dashboard
- [x] Session creation → 6-digit code display
- [x] Student grid: 2-col (flagged) + 3-col (normal) layout
- [x] Live video stream tiles for each student (WebRTC receiver)
- [x] `VideoStream` component with safe `srcObject` assignment via ref
- [x] **Smart Focus Area** — flagged students auto-elevated to top section
- [x] **Auto-focus** on overlay/focus-loss events (dashboard snaps to suspect student)
- [x] Real-time activity log sidebar with color-coded alert types
- [x] Screenshot evidence displayed inline in the activity log
- [x] **FOCUS LOST badge** on student tiles for blur/tab events
- [x] Manual override buttons: **Allow/Resume**, **Confirm Malpractice**, **Undo**
- [x] Host-to-student actions via Socket.IO: `Lock Screen`, `Unlock Screen`, `Auto-Submit`
- [x] **Strict Mode config modal** — set violation threshold (1–10) and auto-action
- [x] Auto-enforcement when violation count reaches threshold
- [x] **AI Behavioral Summary modal** — sends alert log to Gemini API, displays analysis
- [x] Student **timeline view** — chronological alert history per student
- [x] Student reconnect handling (`student-rejoined`) — updates socketId, resets stream

### ✅ Phase 6 — Server (Backend)
- [x] Express HTTP server on port 5000
- [x] CORS wildcard for local development
- [x] Socket.IO server with all required event handlers
- [x] Session creation with random 6-digit code
- [x] Student join with duplicate-by-roll-number check (rejoin path)
- [x] WebRTC signal relay (bidirectional)
- [x] Anomaly alert forwarding with student flagging
- [x] Host enforce-action relay with host identity check
- [x] Network status event handling
- [x] Disconnect cleanup: ends session on host disconnect, removes student + notifies host

---

## 12. How to Run

### Prerequisites
- Node.js >= 18
- npm >= 9

### Backend
```bash
cd d:\Project\Adv_Exam\backend
npm install
npm start
# Server runs on http://localhost:5000
```

### Frontend
```bash
cd d:\Project\Adv_Exam\frontend
npm install
npm run dev
# Dev server runs on http://localhost:5173
```

### Usage
1. Open browser → go to `http://localhost:5173`
2. Click **Host Dashboard** → click **Start New Session** → note the 6-digit code
3. Open a second tab/window → go to `http://localhost:5173/student`
4. Enter the session code, name, roll number → Continue
5. Accept terms → **Share Screen** (select "Entire Screen") → **Enter Full-Screen & Start**
6. The host dashboard will show the student's live screen feed
7. Any violations are immediately shown in the host's activity log with evidence

### Adding `exam_violation` Server Listener (if needed)
```js
// In server.js — add this to the io.on('connection') block:
socket.on('exam_violation', ({ sessionId, studentName, type, reason, timestamp }) => {
  const session = sessions[sessionId];
  if (session) {
    console.log(`[VIOLATION] ${studentName} | ${type} | ${reason} | ${timestamp}`);
    // Optionally relay to host:
    io.to(session.hostId).emit('exam_violation', { studentName, type, reason, timestamp });
  }
});
```

---

*Documentation generated 2026-04-27. Maintained alongside the codebase in `d:\Project\Adv_Exam\PROJECT_DOCUMENTATION.md`*
