# SenseFusion — Technical Architecture

**Adaptive missing-sensor intelligence for resilient industrial monitoring**  
**Version:** v1.0 release candidate | **Deployment:** local Docker Compose | **Scope:** recorded hydraulic-system data replay and simulated failures

[Project repository](https://github.com/Nathish-K/Sense_Fusion) · [Runtime release](https://github.com/Nathish-K/Sense_Fusion/releases/tag/v1.0.0-rc.1)

## 1. Engineering objective and scope

Industrial monitoring systems lose visibility when instruments fail, deliver corrupted measurements or suffer communication disruptions. SenseFusion reconstructs a missing or untrusted measurement using the remaining qualified sensors, reports the estimate with uncertainty and provenance, and returns to real measurements after recovery. Where evidence is insufficient, it abstains instead of inventing a value.

The current implementation is a monitoring research prototype, not a physical control system. The five modalities are distinct physical quantities represented as numerical time series; the prototype does not fuse images, audio or text. Recorded measurements come from the UCI Condition Monitoring of Hydraulic Systems dataset. Faults and packet disturbances are injected in software. No physical machine, live network or safety-certified controller is connected.

### Core design requirements

| Requirement | Design response |
|---|---|
| Detect degraded inputs | Phase-aware reliability scoring, missing and abnormal-value checks |
| Distinguish communication and measurement problems | Packet-level diagnostics separate from measurement-level assessment |
| Adapt to changing evidence | Select a reconstruction route for the available sensor subset |
| Quantify uncertainty | Route-specific empirical residual intervals |
| Preserve data provenance | OBSERVED, INFERRED and UNAVAILABLE states |
| Avoid cascading estimation errors | Only qualified received measurements become model inputs |
| Handle recovery | Consecutive healthy samples, shadow predictions and guarded calibration |
| Deploy reproducibly | Versioned artifacts, checksum verification, Docker and CI |

## 2. End-to-end architecture

```mermaid
flowchart TD
    A[Recorded hydraulic data] --> B[Offline synchronization and temporal features]
    B --> C[Cycle-wise train / validation / test split]
    C --> D[Train models and evaluate routes]
    D --> E[(Versioned runtime artifacts)]
    C --> F[Sensor replay]
    F --> G[Sensor fault injection]
    G --> H[Virtual network simulator]
    H --> I[Deadline-aware packet receiver]
    I --> J[Received measurement history]
    J --> K[Health scoring and support qualification]
    E --> K
    E --> L[Adaptive route selection and prediction]
    K --> L
    L --> M[Provenance and uncertainty]
    M --> N[Recovery and guarded recalibration]
    N --> O[Alert engine and response assembly]
    I --> O
    F -. Recorded reference values for evaluation only .-> P[Independent error calculation]
    N --> P
    P --> O
    O --> Q[FastAPI]
    Q <--> R[React operator dashboard]
    R --> S[(Browser-local incident records)]
```

Offline training is separated from online inference. The runtime loads trained artifacts rather than retraining at startup. The simulator retains the recorded reference value for evaluation, but passes only the received stream into the fusion session. That reference is not available as an inference input. In a real deployment the missing sensor's true value would generally be unknown until verified independently.

## 3. Dataset and feature pipeline

| Physical quantity | Source channel | Original sample rate | Dashboard unit |
|---|---|---:|---|
| Temperature | TS1 | 1 Hz | °C |
| Vibration | VS1 | 1 Hz | mm/s |
| Pressure | PS1 | 100 Hz | bar |
| Volume flow | FS1 | 10 Hz | L/min |
| Motor power | EPS1 | 100 Hz | W |

The selected dataset channels contain 2,205 recorded cycles of 60 seconds. The offline pipeline aligns channels into one-second rows. Higher-frequency channels retain summary statistics (mean, standard deviation, minimum and maximum). Each modality contributes lag-1, lag-2, trailing five-sample mean and first difference features. Features are computed within a cycle rather than across cycle boundaries.

| Stage | Rows | Columns / description |
|---|---:|---|
| Synchronized dataset | 132,300 | 16 including identifiers |
| Engineered dataset | 132,300 | 36 including identifiers |
| Train | 92,580 | 1,543 cycles |
| Validation | 19,860 | 331 cycles |
| Test | 19,860 | 331 cycles |

The split is ordered by cycle, so rows from one cycle are not randomly distributed across train and evaluation sets. Cycle identifier is used for grouping and replay, not as a predictor. The elapsed time within the cycle is a model feature; this exploits a repeatable operating pattern and is a limitation when transferring to machines without comparable cycle timing.

Runtime features are reconstructed from the received history, not from the precomputed clean features in the replay file. Non-finite or insufficiently reliable support values are masked. Initial lags use available early-cycle values; support qualification at startup uses the number of samples available so far.

## 4. Virtual sensor and network layers

### 4.1 Sensor faults

`backend/simulator.py` supports normal operation, missing readings, noisy readings, frozen readings and biased readings. The simulated source measurement is altered before transmission. Noise and bias magnitudes are based on training-set variation. A sensor with a missing payload can still produce an on-time network packet, allowing communication health and measurement health to be distinguished.

### 4.2 Network disruptions

`backend/network_simulator.py` generates packets carrying a sensor identifier, sequence number, simulated send time and payload. Configurable disturbances include loss, latency, jitter and duplicate delivery. A simulated gateway disconnection sets all sensor drop rates to 100%.

`backend/packet_receiver.py` expects one packet from each sensor per simulated second. It accepts current-sequence packets that arrive within the **250 ms virtual deadline**, rejects stale or duplicate packets, and marks absent measurements as missing. Late data does not retroactively overwrite previously processed timestamps. Packet diagnostics include delivery ratio, deadline misses, duplicate counts, late counts, out-of-order counts, latency and staleness.

The network clock is simulated. A 250 ms virtual deadline is not a measured physical-network latency or a hard real-time guarantee.

## 5. Reliability and evidence qualification

The runtime detector compares readings with phase-conditioned ranges and expected changes, and checks repeated jumps, unusual frozen behavior, persistent extreme values and missing measurements.

| Reliability score | Interpretation |
|---:|---|
| 100 | No detector warning |
| 85 | Suspicious observation or isolated extreme deviation |
| 35 | Repeated strong fluctuations |
| 20 | Abnormal freezing or persistent extreme deviation |
| 0 | Missing or invalid measurement |

These are rule-based scores, not calibrated probabilities of sensor correctness.

SenseFusion separates **display trust** from **reconstruction eligibility**. A trusted observation may still have a warning. A score below 80 makes the channel untrusted; after a failure, three consecutive readings scoring at least 80 are required to restore observation trust. The live engine imposes a stricter support threshold of 100 and requires a clean trailing history of up to five samples. All required raw fields must be finite.

This separation prevents a suspicious but displayable measurement from immediately becoming a source of error for other sensors. It also means the fusion system can temporarily abstain even when packets are arriving.

## 6. Adaptive reconstruction engine

### 6.1 Model bank and route inventory

For each of five target channels, the other four channels can form 15 nonempty support combinations. The configured route count is therefore:

`5 × (2^4 − 1) = 75`.

A route is a target channel plus an ordered, canonical support subset. It is not necessarily a separately trained model. The artifacts contain a dedicated model and a mask-aware adaptive model for each target, and a route lookup that selects the model type and records its validation evidence and uncertainty. The adaptive model family uses histogram gradient boosting; dedicated models were selected through offline experiments involving candidate regressors and a phase-median reference baseline.

Adaptive input construction excludes the target's measurements and derived features. Features of unavailable supporting channels are represented as missing, and availability indicators identify which sensors are present. The full-support dedicated route uses its saved feature list. The route key is determined by runtime evidence, not by the injected-fault label.

### 6.2 Decision flow

```mermaid
flowchart TD
    A[Latest received sample and history] --> B{Target observation trusted?}
    B -- Yes --> C[OBSERVED: retain actual received value]
    C --> D[Attach warning if applicable]
    B -- No --> E{Qualified support sensors exist?}
    E -- No --> F[UNAVAILABLE: null output]
    E -- Yes --> G[Lookup target and support subset]
    G --> H[Dedicated or adaptive prediction]
    H --> I[Attach route interval and evidence flag]
    I --> J[INFERRED: estimated value]
    D --> K[Operator response]
    F --> K
    J --> K
```

| Output | Interpretation |
|---|---|
| OBSERVED | Actual received value accepted by the health gate; may carry a warning |
| INFERRED | Model estimate, not a sensor measurement; includes supporting channels and interval |
| UNAVAILABLE | Insufficient qualified evidence; no numerical output |

A route that outperformed the reference baseline is flagged `BASELINE_IMPROVEMENT`; a route without that evidence is flagged `LOW_EVIDENCE`. The latter can still produce an explicitly qualified inference in the current implementation. These flags summarize offline route evidence; neither guarantees the accuracy of an individual prediction.

The live session evaluates only the latest decision row while rebuilding temporal features from the received history. This reduces repeated model predictions, but it is not a constant-memory streaming implementation for arbitrarily long histories.

## 7. Uncertainty and recovery

### 7.1 Empirical uncertainty

For a route with base estimate `p` and saved empirical error radius `q`, its initial interval is `[p − q, p + q]`. Offline calibration uses a high quantile of absolute reconstruction residuals (nominal 90th percentile). Actual coverage must be assessed on separate data. The intervals are not guaranteed 90% confidence intervals and can under-cover during unusual faults or distribution shift.

### 7.2 Guarded online recalibration

```mermaid
flowchart TD
    A[Qualified observed target and supports] --> B[Shadow prediction without target inputs]
    B --> C[Queue actual minus predicted residual]
    C --> D{All involved channels remain qualified?}
    D -- No --> E[Discard pending update]
    D -- Yes --> F{Two simulated steps elapsed?}
    F -- No --> C
    F -- Yes --> G{Residual within acceptance bound?}
    G -- No --> E
    G -- Yes --> H[Update route-specific bounded EWMA bias]
    H --> I{At least three accepted updates?}
    I -- No --> J[No correction yet]
    I -- Yes --> K[Correction eligible for temperature inference]
```

The live session compares a shadow prediction against an observed target, with target and supports qualified. A pending event is held for two subsequent simulation steps and discarded if any involved channel is no longer qualified. Residuals larger than three times the uncertainty radius (with a small numerical floor) are rejected. The bias estimate uses an exponentially weighted moving average with alpha 0.2, bounded by the route uncertainty. At least three accepted updates are necessary before a nonzero correction is returned.

**Implementation detail:** the current live path collects calibration evidence for qualified routes across all sensors, but applies the learned bias only to temperature inferences. This is a deliberate conservative refinement because other sensors did not consistently benefit from correction in prior comparisons. It is not full online retraining. The older batch helper in the source is not the live API execution path.

For corrected temperature estimates, `p_corrected = p + bias`; the interval radius is widened to `q + |bias|`. Recovery events are emitted when a channel transitions back from inferred/unavailable to observed. Calibration state is in-memory and resets with the simulator session. Inferred values are not used as ground truth for updates.

## 8. Operator intelligence and API

The alert engine tracks recent network behavior, measurement health, reconstruction evidence and recovery. It reports active conditions and alert lifecycle events, including warnings, critical conditions, resolution and confirmed recovery. Communication and measurement alerts describe observed symptoms; they do not prove a physical root cause.

The backend exposes a REST API using FastAPI and Pydantic. A single simulator instance serves the local application. A lock serializes stateful operations; it does not isolate users or create independent sessions.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | Engine readiness and configuration summary |
| GET | `/api/sensors`, `/api/cycles` | Sensor metadata and replay choices |
| GET | `/api/status`, `/api/network`, `/api/alerts` | Current simulator, communication and alert state |
| POST | `/api/step` | Advance one replay timestamp |
| POST | `/api/fault` | Inject a sensor fault |
| POST | `/api/restore`, `/api/restore-all` | Restore measurement sources |
| POST | `/api/network/configure` | Adjust packet disturbances |
| POST | `/api/network/restore`, `/api/network/restore-all` | Restore communication |
| POST | `/api/network/disconnect-gateway` | Simulate complete network outage |
| POST | `/api/reset` | Start a replay cycle with fresh session state |

A step response includes received measurements, per-sensor decisions and their evidence, evaluation values, calibration and recovery events, latency, network metrics, alerts and aggregate counts. The recorded reference measurements in evaluation fields are available because this is an offline-data replay environment.

### Frontend

The React/Vite dashboard separates overview, sensing intelligence, network health, operator intelligence, performance analytics, demo and incident analysis views. It supports guided demonstrations and explanatory views. Incident recording and historical replay are designed around received API responses and browser-local storage; they are not a centralized audit database. Separate browser origins or devices do not share local incident records. Frontend regression completion is reported by the project developer.

## 9. Deployment architecture

```mermaid
flowchart LR
    B[Judge browser localhost:8080] --> N[Nginx frontend container]
    N -- Static dashboard --> B
    N -- /api requests --> A[FastAPI backend container port 8000]
    A --> F[ML engine and replay session]
    M[(Models read-only)] --> F
    D[(Processed dataset read-only)] --> F
    G[GitHub runtime ZIP] --> S[Setup script and checksum]
    S --> M
    S --> D
```

The local Docker setup uses two Linux containers on an internal Compose network. The published endpoint binds to loopback (`127.0.0.1:8080`); the backend is not independently published. Nginx serves compiled React assets and proxies API requests. One Uvicorn worker preserves the single in-memory session. The 13 model/configuration artifacts and five processed-data files are distributed in a versioned runtime ZIP rather than committed as generated source assets. Mounts are read-only.

### Reproduction on Windows

Prerequisites: Git, Docker Desktop running in Linux-container mode, internet access for the initial setup, and PowerShell. Review the setup script before running it. Execute in a new directory:

```powershell
git clone https://github.com/Nathish-K/Sense_Fusion.git
cd Sense_Fusion
powershell -ExecutionPolicy Bypass -File setup.ps1
docker compose up -d --build
```

Open http://localhost:8080. Verify `/api/health`, then run the integration test with replay paused:

```powershell
docker compose exec backend python -m backend.test_api
```

Stop the deployment with `docker compose down`. The developer's laptop does not need to be running for another machine to deploy the repository. The project is not publicly hosted; each evaluator needs a compatible Docker environment. The checked-in automated setup script is Windows-specific. Linux CI downloads and extracts the same versioned artifacts independently.

### Continuous integration

The GitHub Actions workflow checks out the code, downloads the release ZIP, verifies its pinned SHA-256, extracts artifacts, validates Compose, builds images, starts services, checks health and runs backend integration tests. It collects logs and stops containers even after errors. CI is automated validation, not cloud deployment.

## 10. Verification evidence and performance boundaries

| Evidence | Result reported during project development | Interpretation |
|---|---|---|
| Local Docker API suite | All 10 checks passed | Backend functions in Linux containers |
| Separate fresh clone | Health and API suite passed | Reproduction on the developer's machine |
| First GitHub Actions run | Passed in 1 minute 1 second | Independent Linux CI evidence |
| Engine health | Five modalities; 75 routes | Configuration inventory, not 75 separate model tests |
| Example pressure reconstruction | 146.5253 bar; interval 145.1047–147.9459 bar | Demonstrates output provenance and bounds; not an accuracy claim without a reference |
| Container resource snapshot | Backend 417.1 MiB, frontend 7.965 MiB | Point-in-time observation, not peak memory |
| Reported image sizes | Backend 154 MB, frontend 28.7 MB | Excludes bind-mounted data and models |
| Runtime ZIP | 60.79 MiB | Compressed artifact download |

The detailed experimental evaluation should report split, scenario, denominator, unit, version and limitations for each result. Historical experiments on earlier engine configurations must not be presented as final-version benchmark results without rerunning or identifying the version. A fresh clone and a successful CI run do not by themselves establish production reliability or full browser automation coverage.

## 11. Industry fit and architectural evolution

Hydraulic monitoring is the directly evaluated application domain. For a hydraulic station, complementary pressure, flow, motor-power, temperature and vibration signals can preserve a qualified estimate of a missing instrument while the operator investigates the outage. This maintains monitoring visibility; it does not repair the instrument, guarantee uninterrupted production, or replace independent protective systems.

| Potential extension | Problem addressed | Why deferred / validation required |
|---|---|---|
| MQTT, OPC UA or Modbus adapters | Connect physical instruments and industrial gateways | Requires hardware, protocol mapping, time synchronization and controlled test access |
| Asset-specific and cross-machine adaptation | Machines differ in operating cycles and sensor relationships | Requires independent machine data and transfer evaluation; current models depend on the hydraulic dataset |
| Drift monitoring and improved interval calibration | Unseen operating regimes can invalidate uncertainty estimates | Requires long-horizon data, independent calibration and drift experiments |
| Incremental bounded-history features | Long-duration operation and latency predictability | Current replay is short-cycle; optimize and benchmark before claiming sustained real-time operation |
| Independent sessions, authentication and persistent storage | Multiple operators and durable audit records | Current state is deliberately local and single-session; requires security, concurrency and storage design |
| Additional acoustic/visual modalities | Different evidence may help during correlated outages | Requires synchronized modality datasets and comparative experiments, not just a larger model |
| CMMS/SCADA read-only integration and shadow pilot | Bring qualified estimates into maintenance workflows | Requires industrial partner, operator review and independent safety validation |

Water treatment, HVAC and rotating equipment monitoring are plausible transfer applications because they use correlated physical measurements, but no deployment or performance claim is made for those sectors. Any future industrial trial should begin in read-only shadow mode, compare estimates against verified instruments, and establish conservative abstention and rollback rules. Safety and control decisions must remain independent of the prototype.

## 12. Source map and implementation traceability

| Responsibility | Repository location |
|---|---|
| Dataset investigation, synchronization and training | `notebooks/01_data_investigation.ipynb` through `09_engine_refinement.ipynb` |
| Health gate, routing, prediction and live calibration | [`src/fusion_engine.py`](https://github.com/Nathish-K/Sense_Fusion/blob/main/src/fusion_engine.py) |
| Alert lifecycle | [`src/alert_engine.py`](https://github.com/Nathish-K/Sense_Fusion/blob/main/src/alert_engine.py) |
| Replay and fault injection | [`backend/simulator.py`](https://github.com/Nathish-K/Sense_Fusion/blob/main/backend/simulator.py) |
| Virtual network and receiver | `backend/network_simulator.py`, [`backend/packet_receiver.py`](https://github.com/Nathish-K/Sense_Fusion/blob/main/backend/packet_receiver.py) |
| API and integration tests | [`backend/main.py`](https://github.com/Nathish-K/Sense_Fusion/blob/main/backend/main.py), `backend/test_api.py` and other `backend/test_*.py` files |
| Dashboard and browser incident services | `frontend/src/` |
| Experimental results | `reports/*.csv` |
| Container builds and proxy | `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.yml` |
| Artifact bootstrap and CI | `setup.ps1`, `.github/workflows/ci.yml` |

### Dataset attribution

Helwig, N., Pignanelli, E. and Schütze, A. (2018). *Condition Monitoring of Hydraulic Systems*. UCI Machine Learning Repository. https://doi.org/10.24432/C5CW21. CC BY 4.0. See `DATASET_ATTRIBUTION.md` for project modifications and attribution.

### Documentation status

This architecture describes the release-candidate implementation using available public source code and project-reported test evidence. The latest published README could not be independently retrieved at the time of preparation. No new experiments or deployment changes were performed to create this document. Mermaid diagrams describe logical flows; they are not runtime traces. The experimental evaluation report is a separate deliverable.
