# SenseFusion Control Center — v1.1

Updated React + Vite frontend. No backend changes or additional packages are required.

## Run locally

1. Back up your existing frontend, then copy these files into `frontend/` (do not nest the folder).
2. Keep FastAPI running from the project root: `python -m uvicorn backend.main:app --reload`.
3. In a separate terminal, `cd frontend`, then `npm install` (if needed) and `npm run dev`.
4. Open http://127.0.0.1:5173. The API URL defaults to http://127.0.0.1:8000.

## Interactive onboarding

- On the first visit to each page, a spotlight tour automatically covers only that page’s controls and views.
- **Learn the Concepts** explains the main ideas in beginner-friendly language and can be opened, skipped or restarted independently.
- **Take Product Tour** starts the complete seven-page walkthrough on demand. Page tours and the full tour can be skipped independently.
- The spotlight and tooltip move smoothly between real features and keep the tooltip within the viewport. Tours never start or step replay, reset a cycle, inject a fault, or change network settings.

## Incident Replay & Analysis

- Successful simulation step responses are recorded locally in the browser. The recorder keeps a short pre-incident window, groups persistent abnormal conditions, and tracks reported recovery; it does not create mock samples or call the API again.
- Open **Incident Replay & Analysis** to filter stored records, play snapshots independently of live replay, inspect sensor and network evidence, review recorded alerts, calculate incident-level metrics, and export JSON/CSV or a printable report.
- Historical replay is read-only and does not pause or change the shared live simulation. The persistent global controls continue to operate live replay.
- Records use browser IndexedDB, are not synchronized across devices, and are retained for up to 90 days and 100 incidents (active incidents are preserved). Browser storage limits or failures are reported in the interface.
- Historical values and reports describe recorded dataset replay and simulated conditions; they do not prove a real-world failure. Recommendations remain troubleshooting suggestions, not confirmed diagnoses.

## Guided demo

Click **Run guided demo**. It resets the selected recording cycle, enables ground-truth evaluation and replays the actual API. Use Pause/Start replay to inspect the current state, or Step +1 while paused. Reset cycle ends the guided mode and restores manual controls.

| Sample time | Action |
|---|---|
| 0s | Normal measurements |
| 10s | Pressure link drops every packet |
| 20s | Motor power bias introduced |
| 32s | Restore measurements and links |
| 43s | Complete gateway outage |
| 48s | Restore links and verify recovery |

The sequence is driven by recording sample index rather than wall-clock time. The engine decides actual statuses, support sensors, intervals and alerts; the demo never fabricates outputs. Do not use other API clients or run backend tests simultaneously because the backend has a single shared session. If a request fails, reset the cycle before restarting the demo.

## Overview and Presentation Mode

- System Overview presents overall health, all five sensor decisions, observed/inferred/unavailable counts, availability, Python processing latency, critical alerts, the live information-flow diagram, a compact sensor graph and page shortcuts.
- The flow diagram distinguishes reported measurement status from simulated network delivery. Highlighted support sensors come from the selected output's API-reported reconstruction inputs. The short system explanation is deterministic and uses current API decisions, alerts and recovery events.
- **Presentation Mode** is available from the global navigation on every page. It uses the same shared live replay, alerts, measurements, historical recorder and selected cycle. Entering or leaving the layout does not reset, step, pause or otherwise change the simulation.
- The presentation view includes the current replay/demo stage, accessible replay controls, five sensor cards, reconstruction graph, raw-versus-fused comparison, live fusion evidence, operator alerts and optional technical details. **Run guided demo** and **Reset cycle** perform their existing state-changing actions only after the presenter selects them.
- **Enter Fullscreen** requests the browser Fullscreen API. If it is unsupported or denied, the presentation remains usable in the current window. Escape exits an active tour, learning dialog or presentation/fullscreen mode.
- State-change highlights are limited to actual sensor status, recovery and supporting-input changes; reduced-motion preferences disable animations.

## New features

- Live fusion map highlights only supports reported by the engine for the selected sensor.
- Raw-only baseline vs SenseFusion output compares received numerical values and usable monitoring outputs; raw availability does not imply trustworthy measurements, and inferred availability does not imply verified accuracy.
- Offline benchmark panel records previously reported validation metrics, including the shared-network degradation limitation. These metrics are not live results or universal guarantees.
- Section navigation, compact panels and grouped gateway alerts. Reduced-motion preferences are respected.

All original manual controls, empirical intervals, ground-truth evaluation, network telemetry and event history remain available. Recorded hydraulic data and virtual network timing are simulated replay, not live industrial hardware. Recommendations are troubleshooting guidance, not safety authorization.

## Quick smoke test

Run the guided demo on the first validation cycle. Inspect pressure at 10s, motor power at 20s, restoration at 32s, all sensors unavailable at 43s, and recovery after 48s. Confirm the graph, raw comparison, fusion paths and operator alerts reflect the actual API responses. Reset and confirm manual controls work again. Other cycles may have different detector responses and recovery timing.

The supplied source was checked for JSX syntax; browser integration must be verified on the local running backend.
