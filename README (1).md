# SenseFusion

**Adaptive missing-sensor intelligence for resilient industrial monitoring**

[![SenseFusion CI](https://github.com/Nathish-K/Sense_Fusion/actions/workflows/ci.yml/badge.svg)](https://github.com/Nathish-K/Sense_Fusion/actions/workflows/ci.yml) [![Release](https://img.shields.io/badge/release-v1.0.0--rc.1-blue)](https://github.com/Nathish-K/Sense_Fusion/releases/tag/v1.0.0-rc.1)

**Challenge:** SNH-AI-04 — Missing-Sensor Intelligence | **Status:** Tested research prototype | **Deployment:** Local Docker Compose

> A missing sensor should not automatically mean a blind monitoring system. SenseFusion reconstructs missing or unreliable measurements from trustworthy complementary signals, exposes the evidence and uncertainty behind each estimate, and abstains when evidence is insufficient.

[Quick start](#quick-start) · [Live demonstration](#live-demonstration) · [Architecture](#system-architecture) · [Results](#experimental-evaluation) · [Industry applications](#industry-applications) · [Roadmap](#future-roadmap-and-scope-decisions)

## 1. Problem statement

Industrial monitoring depends on timely, trustworthy measurements. Sensors can disconnect, freeze, drift or become noisy; communication links can drop or delay packets. A monitoring system that assumes every signal is present may produce gaps, misleading readings or poorly informed decisions when inputs degrade.

A physical sensor may fail even when its machine is healthy. Conversely, an abnormal measurement may reflect a genuine process change rather than a faulty sensor. These cases must not be confused.

SenseFusion addresses **continuity of monitoring under missing or degraded sensor information**, not physical repair, automated machine control or guaranteed fault diagnosis.

## 2. Our solution

SenseFusion combines five physical sensing modalities from recorded hydraulic-system experiments: pressure, flow, motor power, temperature and vibration. It checks measurement and communication health, selects an appropriate reconstruction route using currently eligible support signals, and reports the result with explicit provenance.

| Output state | Meaning | Operator response |
|---|---|---|
| `OBSERVED` | A received measurement accepted by the engine's trust rules | Monitor the reading normally; it is not an independent guarantee of physical correctness. |
| `INFERRED` | A model estimate derived from eligible supporting measurements | Inspect the supporting signals and uncertainty; investigate the missing or degraded input. |
| `UNAVAILABLE` | No sufficiently trustworthy evidence for a supported estimate | Escalate the loss of visibility; rely on independent instrumentation and established procedures. |

Unlike a fixed all-input imputation model, the system adapts its route to the support signals available at that moment. Inferred readings are never recycled as trusted observations for other reconstructions. Recovery and bounded bias recalibration use accepted returning observations rather than invented ground truth.

### Challenge alignment

| Required capability | SenseFusion implementation |
|---|---|
| At least three sensing modalities | Five complementary numerical sensor streams |
| Intentional missing/degraded inputs | Missing, noise, frozen and biased measurements; simulated communication faults |
| Reliability estimation | Rule-based health scores, stricter support eligibility and recovery confirmation |
| Adaptive reconstruction | Dedicated and mask-aware regression models with availability-specific routing |
| Quantified uncertainty | Empirical error-based prediction intervals and coverage measurements |
| Separate inference from observation | Explicit output states, supporting-sensor lists and quality flags |
| Continue operation when possible | Monitoring continues when supported; abstention and alerts otherwise |
| Recalibration on recovery | Delayed, guarded route-specific bias updates |

The five modalities are different physical measurements, all represented numerically as time series. The current implementation does not include camera, audio or text modalities.

## Quick start

### Prerequisites

- Git and a running Docker Desktop installation with Docker Compose v2 or compatible Compose CLI.
- Internet access for the initial repository, artifact and image downloads.
- A compatible Linux/amd64 container environment; the documented local setup was tested on Windows using Docker Desktop.
- Available disk space for the repository, Docker images, build cache and extracted artifacts. The runtime ZIP alone is approximately 60.79 MiB.

### Windows — recommended for evaluators

Open PowerShell and run:

```powershell
git clone https://github.com/Nathish-K/Sense_Fusion.git
cd Sense_Fusion
powershell -ExecutionPolicy Bypass -File setup.ps1
docker compose up -d --build
```

Open **<http://localhost:8080>** in a browser.

The [setup script](setup.ps1) downloads the versioned runtime ZIP, verifies its pinned SHA-256 checksum and extracts the trained models and processed datasets. It intentionally refuses to overwrite an existing `models/` or `dataset/processed/` directory. Run the script only in a fresh clone; on subsequent launches with artifacts already present, use `docker compose up -d` directly.

Python, Node.js and model training are not required on the host for this Docker workflow. `-ExecutionPolicy Bypass` applies to the launched PowerShell process; review the script before executing it.

### Linux — manual artifact setup

The following procedure uses the same download and checksum mechanism as the Linux CI workflow. It assumes a fresh clone and installed Git, Docker Compose, curl, unzip and sha256sum.

```bash
git clone https://github.com/Nathish-K/Sense_Fusion.git
cd Sense_Fusion
mkdir -p artifacts
curl -fL --retry 3 \
  https://github.com/Nathish-K/Sense_Fusion/releases/download/v1.0.0-rc.1/sensefusion-runtime-v1.0.zip \
  -o artifacts/sensefusion-runtime-v1.0.zip
printf '%s  %s\n' \
  '1ebc6d6a0a29451a65340be80862a762e433f0bdee773449e976dd08701a5693' \
  'artifacts/sensefusion-runtime-v1.0.zip' | sha256sum -c - && \
  unzip -q -n artifacts/sensefusion-runtime-v1.0.zip
# Proceed only if verification and extraction succeeded.
docker compose up -d --build
```

Use only the trusted project release assets: Joblib model files are executable deserialization formats and must never be loaded from an untrusted source. A checksum verifies the expected bytes, not the safety of arbitrary files.

### Verify and manage the deployment

| Command / link | Purpose |
|---|---|
| `docker compose ps` | Confirm backend is healthy and frontend is running |
| [API health](http://localhost:8080/api/health) | Check engine status and reconstruction-route count |
| `docker compose logs --tail=100` | Inspect startup errors |
| `docker compose exec -T backend python -m backend.test_api` | Run API integration checks; pause replay first, as tests mutate simulation state |
| `docker compose down` | Stop and remove containers/network without deleting mounted artifacts |
| `docker compose up -d --build` | Rebuild and launch after code changes |

If startup fails, check Docker Desktop, the extracted artifact directories, available port 8080 and container logs. If the setup script failed midway, use a new clone instead of overwriting existing artifact directories.

**Access model:** The application is deliberately bound to the local host. It is not publicly hosted. Every evaluator can run a separate local instance without depending on the developer's laptop.

## Live demonstration

1. Open the dashboard and confirm **API ONLINE**. Start a clean replay in System Overview.
2. In Sensor Intelligence or Network Health, introduce a pressure measurement outage or 100% pressure packet loss. Observe the transition to `INFERRED`, the support signals and the uncertainty interval.
3. Degrade an additional sensor and inspect the change in eligible support signals and reconstruction route.
4. Restore the affected sensors. Observe the recovery confirmation and the return to observed readings; inspect any recalibration events reported by the API.
5. Simulate a complete gateway outage. Verify that the engine reports `UNAVAILABLE` rather than fabricating a fully observed stream. Restore communication and inspect recovery.
6. Open Incident Replay & Analysis to inspect recorded evidence without advancing the live simulation. Use Performance Analytics to distinguish offline benchmarks from the current replay.

The Demo Center provides an automated failure-and-recovery scenario, and Presentation Mode exposes the same live state in a presentation-friendly layout. The guided learning mode and product tour explain the controls and terminology.

## System architecture

```mermaid
flowchart TD
    D[Recorded hydraulic sensor streams] --> F[Measurement fault injection]
    F --> N[Simulated packet network]
    N --> P[Receiver: deadline and sequence checks]
    P --> H[Measurement health and support eligibility]
    H --> Q{Accepted measurement?}
    Q -->|Yes| O[OBSERVED]
    Q -->|No| S{Eligible supporting signals?}
    S -->|Yes| R[Availability-specific model route]
    R --> U[Estimate and empirical interval]
    U --> I[INFERRED]
    S -->|No| X[UNAVAILABLE]
    O --> C[Guarded recovery and bias recalibration]
    C -. Route correction .-> R
    O --> A[FastAPI response and alert engine]
    I --> A
    X --> A
    A --> UI[React control center and incident recorder]
    D -. Evaluation only .-> E[Recorded truth comparison]
    A --> E
    E --> UI
```

### Data and feature pipeline

The source is UCI's [Condition Monitoring of Hydraulic Systems](https://doi.org/10.24432/C5CW21), an experimental hydraulic test rig with repeatable 60-second operating cycles. SenseFusion uses five selected physical signals, aligns their different sampling rates to one-second records and creates temporal features such as lags, rolling means and changes within each cycle.

| Dataset stage | Size |
|---|---:|
| Original selected cycles | 2,205 |
| Synchronized records | 132,300 |
| Feature-engineered table | 132,300 × 36 |
| Training records | 92,580 |
| Validation records | 19,860 |
| Test records | 19,860 |

Splitting by complete cycles rather than individual randomly shuffled rows reduces leakage across adjacent time points. Runtime features use current and historical received measurements; missing-target values and their derived features are not used to reconstruct that target. Recorded truth is retained separately for evaluation, not inference.

| Modality | Original channel | Physical quantity |
|---|---|---|
| Pressure | PS1 | bar |
| Flow | FS1 | L/min |
| Motor power | EPS1 | W |
| Temperature | TS1 | °C |
| Vibration | VS1 | mm/s |

### Adaptive model routing

For each of the five possible missing targets, the other four signals form 15 non-empty support combinations: `2^4 - 1 = 15`. This gives **75 target/support routes**, not 75 separate trained model files.

During development, linear regression, random forest and histogram gradient boosting models were evaluated against a phase-based baseline. The runtime loads dedicated and mask-aware adaptive models and a validation-derived route table. Each route carries reconstruction evidence and an empirical error estimate. The engine also exposes whether a route improved on its baseline or has limited evidence.

Measurement reliability is a heuristic score, not a calibrated probability. Supporting inputs must meet the stricter eligibility rule (score 100 in the current live configuration) and history requirements. Accepted observed outputs and eligible reconstruction inputs are distinct concepts.

### Uncertainty, recovery and explainability

- Prediction intervals are estimated from historical reconstruction errors and adjusted for applied bias correction. They are empirical ranges, not guaranteed confidence bounds.
- Recovery requires consecutive acceptable readings before trust is restored. Delayed, bounded bias updates reduce the risk of learning from transient corruption; they do not eliminate it.
- Explanations expose output status, support signals, model type, reliability, quality flags, uncertainty and alert history. These are evidence/provenance explanations, not causal diagnosis or proof of feature contribution.
- The network model simulates packet loss, latency, jitter, duplication and gateway outages. Packet processing distinguishes delivery failures from measurement anomalies where the simulated evidence permits; it does not establish a physical root cause.

### Application and deployment architecture

```mermaid
flowchart LR
    B[Browser localhost:8080] <--> N[Nginx + React container]
    N <-->|/api via internal Docker network| F[FastAPI + ML container]
    M[(Trained models)] -->|Read-only mount| F
    D[(Processed datasets)] -->|Read-only mount| F
    B --- I[(Browser-local incident storage)]
```

The backend runs a single Uvicorn worker with one shared in-memory replay session. Docker Compose starts the frontend after the backend health check succeeds. The frontend uses same-origin API requests in production. Incident history is stored locally in the browser, not in a central historian.

**Stack:** Python 3.14.3, scikit-learn 1.9.1, NumPy, Pandas, Joblib, FastAPI, React, Vite, Nginx, Docker Compose and GitHub Actions.

## Experimental evaluation

### 1. Network resilience benchmark

The [benchmark implementation](backend/test_network_benchmark.py) replays five selected validation cycles per scenario, with a 25-second network degradation window and fixed random seeds. The six scenarios cover 30 replay runs. Results below are from the [saved benchmark summary](reports/network_benchmark_summary.csv) and [sensor MAE report](reports/network_benchmark_mae.csv).

| Scenario | Actual loss* | Reconstructed / missing | Monitoring availability** | Interval coverage*** | Mean processing latency |
|---|---:|---:|---:|---:|---:|
| Healthy | 0% | — | 100% | — | 138.25 ms |
| Pressure 10% loss | 8.80% | 11 / 11 | 100% | 100% | 172.36 ms |
| Pressure 30% loss | 33.60% | 42 / 42 | 100% | 90.48% | 146.18 ms |
| Pressure 50% loss | 55.20% | 69 / 69 | 100% | 95.65% | 142.53 ms |
| Pressure 100% loss | 100% | 125 / 125 | 100% | 96% | 133.05 ms |
| All sensors, 30% loss each | 29.44% | 86 / 184 | 64.96% | 93.02% | 125.60 ms |

\* Packet loss among affected signals in the degradation window.  
\** Fraction of all sensor decisions in the window with an observed or inferred output. Availability is not accuracy.  
\*** Fraction of reconstructed missing readings whose recorded truth lies within the reported interval. Processing latency is backend computation, not physical network round-trip time.

Under the tested 100% pressure packet-loss scenario, all 125 missing pressure readings were reconstructed, with **0.4667 bar mean absolute error (MAE)** and 96% interval coverage. The other signals remained available. This is not a guarantee for arbitrary equipment or outages.

The all-sensor degradation scenario exposes an important boundary: only **46.74% of missing packets** were reconstructed and overall monitoring availability fell to 64.96%. Strict recovery rules can also make some received readings temporarily unavailable. The simulated per-sensor random losses are not a field measurement of a correlated network outage. During a complete gateway outage, the integration test verifies abstention and subsequent recovery.

### 2. Reconstruction error by sensor

The [recorded single- and multiple-fault experiment](reports/final_sensor_metrics.csv) reports the following MAE values for reconstructed samples. This is a separate experiment from the network benchmark above.

| Sensor | Single fault MAE | Multiple faults MAE |
|---|---:|---:|
| Flow (L/min) | 0.1362 | 0.1746 |
| Motor power (W) | 11.0639 | 16.3618 |
| Pressure (bar) | 0.5674 | 0.9177 |
| Temperature (°C) | 2.5907 | 2.9577 |
| Vibration (mm/s) | 0.0234 | 0.0589 |

MAE describes the average absolute difference from recorded truth, in the original sensor unit. Errors in different units must not be directly averaged or presented as a single accuracy percentage.

### 3. Recalibration trade-offs

The [saved recalibration comparison](reports/live_recalibration_comparison.csv) shows that enabling guarded adaptation does not improve every signal equally:

| Sensor | MAE without adaptation | MAE with adaptation | Interpretation |
|---|---:|---:|---|
| Temperature | 2.6935 | 1.8349 | 31.9% lower error in this experiment |
| Flow | 0.1732 | 0.1723 | Small improvement |
| Motor power | 24.0681 | 24.0681 | No change |
| Pressure | 0.5307 | 0.5428 | Slight degradation |
| Vibration | 0.0510 | 0.0510 | No change |

The temperature result supports continued research into online adaptation. The pressure result motivates sensor-specific calibration gates and further evaluation instead of claiming universal improvement.

### 4. Deployment and engineering verification

| Evidence | Result |
|---|---|
| Docker API integration checks | 10/10 passed in original and fresh-clone deployments |
| GitHub Actions CI | First Linux workflow completed successfully (61 seconds, as reported in the run screenshot) |
| Frontend regression | Completed, according to developer testing |
| Docker image sizes (reported by Compose) | Backend 154 MB; frontend 28.7 MB |
| Container memory snapshot | Approximately 425 MiB combined |
| Runtime artifact ZIP | 60.79 MiB; SHA-256 verified |

The resource readings are single-machine snapshots, not peak resource limits or production load tests. The [CI workflow](.github/workflows/ci.yml) downloads the release assets, verifies their checksum, builds both images, checks API health, runs integration tests and cleans up. It does not deploy to a public server or run browser tests.

**Evaluation boundary:** These are controlled recorded-data experiments with injected faults. Validation cycles were used during iterative development, and previously examined test results should not be treated as a new independent final holdout. No physical industrial deployment, cost-saving study, safety certification or generalized cross-machine performance has been demonstrated. See [reports/](reports/) for experiment-level evidence.

## Industry applications

SenseFusion is a proposed resilience layer for monitoring systems, not a substitute for physical sensors or safety interlocks. Hydraulic monitoring is the directly evaluated domain; the other industries are plausible extensions that require their own data and validation.

| Industry / asset | Operational problem | How a SenseFusion-style system could help | Evidence and deployment boundary |
|---|---|---|---|
| Manufacturing — hydraulic presses, injection molding and hydraulic power units | A pressure transducer or its link stops reporting, reducing visibility into machine cycles. | Estimate pressure from eligible flow, motor power, temperature and vibration; show uncertainty and flag the failed channel for inspection. | Closest match to the evaluated hydraulic test rig. Not validated on a production press. |
| Water and wastewater — pump stations | A flow meter disconnects, leaving gaps in process monitoring. | Learn relationships among flow, pressure, motor power and pump state; temporarily reconstruct flow and alert the operator. | Requires station-specific operating regimes and measurements; not tested. |
| Energy and utilities — turbines, pumps and auxiliary equipment | A temperature or vibration signal is interrupted, limiting visibility into equipment condition. | Use available correlated measurements to provide a provisional trend and communicate confidence loss. | Requires asset-specific models and conservative thresholds; not tested. |
| HVAC and large buildings — chillers and circulation pumps | A temperature probe or water-flow sensor fails, making performance monitoring incomplete. | Reconstruct an estimate using complementary temperatures, flow, electrical load and equipment operating state. | Requires HVAC-specific training and validation; not tested. |
| Process industries — chemical and food-processing plants | Network disruptions create gaps in process trends and incident records. | Track communication health, retain qualified estimates where supported and expose missing evidence where it is not. | Read-only monitoring only; no replacement for certified process-control or safety instrumentation. |

### Example: hydraulic production line

Suppose a hydraulic press loses its pressure sensor connection while flow, motor power, temperature and vibration remain trustworthy. A conventional monitoring display without a fallback may show no pressure information. SenseFusion would detect the missing reading, choose the appropriate support route, show an estimated pressure and its interval, and alert the operator to investigate the pressure channel. If complementary evidence also disappears, the display switches to `UNAVAILABLE` instead of silently inventing a reading.

The controlled pressure-loss benchmark provides evidence that this pattern works on the recorded hydraulic data. In a real facility the estimated value would be advisory only, independently validated against a reference instrument, and never used to bypass a shutdown or interlock.

### Potential operational value and how to measure it

- Reduce blind monitoring periods: compare observed-only coverage with observed-plus-qualified-inferred coverage.
- Improve troubleshooting: measure alert-to-investigation time, false alarms and recovery confirmation time.
- Reduce unnecessary maintenance effort: compare maintenance decisions and repeat visits during a supervised pilot.
- Quantify economic impact: measure avoided monitoring interruptions and labor costs against deployment, validation and maintenance costs.

These are hypotheses for a future pilot, not demonstrated financial savings. The prototype does not prove that a machine can safely continue production during sensor failure.

## Future roadmap and scope decisions

The initial release intentionally focuses on demonstrating the complete missing-sensor lifecycle with reproducible experiments and local deployment. The following extensions are **proposed, not implemented or validated**. Their deferral reflects the prototype scope and the evidence needed for responsible deployment.

| Version / extension | What it adds | Why not in the current version? | Success criterion |
|---|---|---|---|
| v1.1 — Physical sensor and industrial protocol integration | Read-only acquisition through an appropriate MQTT, OPC UA or Modbus gateway; timestamps, quality tags and asset metadata. | Requires real hardware, protocol configuration, plant access and synchronized reference measurements. Recorded replay makes the initial experiment repeatable. | Match replay and live ingestion semantics; verify packet timing and error against reference sensors in a lab. |
| v1.2 — Cross-machine and operating-regime adaptation | Per-asset model registry, regime detection and transfer learning for different equipment and loads. | Current models learn a specific hydraulic rig and cycle structure. Transfer without new data could be misleading. | Evaluate on unseen assets and load regimes with separate holdouts and pre-agreed error tolerances. |
| v1.3 — Stronger uncertainty and drift monitoring | Regime-aware interval calibration, out-of-distribution detection, selective adaptation and rollback. | Current residual-based intervals and guarded updates are transparent baselines; more complex methods need sufficient independent calibration data. | Demonstrate interval coverage and width across fault scenarios, with improved abstention and no material degradation on clean data. |
| v1.4 — Scalable modality fusion | Investigate masked sequence models or probabilistic fusion, and optional camera/acoustic streams where useful. | Enumerated support patterns grow exponentially; deep models and new modalities add data, compute and validation requirements. Five numerical streams suffice for the current prototype. | Beat the present baseline in accuracy, calibration and resource use under unseen missingness patterns. |
| v1.5 — Enterprise monitoring integration | Persistent incident database, authentication, per-asset and per-user sessions, auditable exports, device identity and secure deployment. | Current single-session backend and browser-local storage are adequate for a controlled local demo, not multi-user production. | Verify session isolation, access control, retention, recovery and concurrency under load. |
| v2.0 — Maintenance decision support and supervised pilot | Integrate with maintenance workflows, historian/SCADA data and engineer-reviewed recommendations; quantify business value. | No plant pilot or validated causal diagnosis yet. Production changes would require independent safety and cybersecurity assessment. | Run a read-only shadow-mode pilot with documented operational and economic outcomes. |

**Priority:** Start with real sensor ingestion and independent validation, not a larger neural network. The main barrier to industrial deployment is trustworthy evidence on real equipment. Any future closed-loop control proposal would require a separate engineering and safety validation process; it is outside this roadmap's monitoring scope.

### Current limitations

- Recorded-data replay rather than live plant acquisition; simulated communication faults rather than measured industrial network conditions.
- One hydraulic dataset and a known cycle phase; no evidence of generalization to arbitrary operating regimes.
- Reliability heuristics and prediction intervals can be wrong; common-mode failures may leave insufficient evidence.
- Recalibration benefits vary by sensor, and accepted observations can still contain undetected corruption.
- One shared simulation per backend, in-memory calibration state and browser-local incident persistence; no enterprise authentication or high-availability deployment.
- No demonstrated causal root-cause analysis, physical repair, safe control, or guaranteed cost savings.

## Repository organization

```text
Sense_Fusion/
├── backend/                 FastAPI, simulator, packet receiver and integration tests
├── frontend/                React control center, incident replay and Nginx configuration
├── src/                     Fusion and alert engines
├── notebooks/               Data investigation, training and experiments
├── reports/                 Saved evaluation CSV files
├── models/                  Downloaded model artifacts (ignored by Git)
├── dataset/processed/       Downloaded processed data (ignored by Git)
├── .github/workflows/ci.yml Automated Linux Docker integration checks
├── setup.ps1                Windows artifact download and verification
├── docker-compose.yml       Two-service deployment
├── requirements.runtime.txt Container Python dependencies
├── requirements.txt        Development environment dependencies
└── DATASET_ATTRIBUTION.md   Dataset attribution
```

The [release assets](https://github.com/Nathish-K/Sense_Fusion/releases/tag/v1.0.0-rc.1) contain the runtime data and trained models. Raw training files are not required to evaluate the deployed prototype; the repository contains selected raw files, and the complete source dataset can be obtained from UCI for research reproduction. Re-running the entire training pipeline from scratch is distinct from the verified runtime setup.

## Dataset attribution

Helwig, N., Pignanelli, E., & Schütze, A. (2018). *Condition Monitoring of Hydraulic Systems* [Dataset]. UCI Machine Learning Repository. <https://doi.org/10.24432/C5CW21>. Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

SenseFusion selects and synchronizes five channels, engineers time-series features, splits cycles, trains reconstruction models and injects simulated faults for evaluation. See [DATASET_ATTRIBUTION.md](DATASET_ATTRIBUTION.md). The dataset license does not automatically establish a license for all project source code.

---

**SenseFusion — Preserve monitoring visibility when possible. Make uncertainty visible always. Abstain when evidence is insufficient.**
