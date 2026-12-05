# SenseFusion — Experimental Evaluation Report

**Release candidate:** v1.0 | **Evaluation scope:** recorded hydraulic-system replay, simulated sensor faults and virtual network disturbances | **Evidence:** uploaded experiment CSVs, project architecture documentation and recorded deployment test outputs.

[Project README](../README.md) · [Technical architecture](ARCHITECTURE.md) · [Original CSV reports](../reports/) · [Runtime release](https://github.com/Nathish-K/Sense_Fusion/releases/tag/v1.0.0-rc.1)

## 1. Executive summary

SenseFusion evaluates whether complementary physical measurements can preserve qualified monitoring estimates when a sensor becomes unavailable or unreliable. It distinguishes received observations from inferred estimates and abstains when qualified support is insufficient. The system does not repair sensors, control machinery or guarantee uninterrupted industrial operation.

| Key result | Evidence and scope |
|---|---|
| 125/125 missing pressure packets reconstructed | Five selected validation cycles, 25-second pressure-only complete-loss window; MAE 0.46675 bar; 120/125 intervals covered the reference |
| 70/75 routes outperform their baseline | Recorded offline route evaluation; five exceptions are flow routes |
| 89.52% detector macro F1 | V2 development experiment across 20 sensor–fault combinations; not a final live-engine score |
| 64.96% monitoring availability under shared 30% loss | 406/625 affected-window sensor decisions were available; 86/184 missing packets reconstructed |
| 31.88% lower temperature MAE | Historical recalibration comparison, 155 reconstructed temperature samples; selective application motivated by mixed effects |
| 10/10 API integration checks passed | Reported local and fresh-clone Docker tests; successful CI run on independent runner |

The strongest evidence supports pressure reconstruction when the other channels remain available. The weakest case is simultaneous loss of qualified evidence. The latter is an expected boundary of missing-sensor reconstruction, not a reason to fabricate measurements.

## 2. Dataset and experimental design

The project uses the UCI **Condition Monitoring of Hydraulic Systems** dataset. Five distinct physical measurements are represented as numerical time series (not image/audio/text modalities). See [dataset attribution](../DATASET_ATTRIBUTION.md).

| Measurement | Channel | Original sampling rate | Unit |
|---|---|---:|---|
| Temperature | TS1 | 1 Hz | °C |
| Vibration | VS1 | 1 Hz | mm/s |
| Pressure | PS1 | 100 Hz | bar |
| Flow | FS1 | 10 Hz | L/min |
| Motor power | EPS1 | 100 Hz | W |

According to the documented pipeline, 2,205 cycles of 60 seconds were synchronized into 132,300 one-second rows. The synchronized 16-column dataset was expanded to 36 columns using within-cycle lag-1, lag-2, trailing mean and change features. Higher-rate measurements retain summary statistics. The cycle-wise ordered split is:

| Partition | Cycles | Rows |
|---|---:|---:|
| Training | 1,543 | 92,580 |
| Validation | 331 | 19,860 |
| Test | 331 | 19,860 |
| Total | 2,205 | 132,300 |

Model predictors exclude the cycle identifier; elapsed time within the cycle is available. This can exploit repeatable cycle structure, so transfer to other machines or irregular operating conditions is not established. Runtime features are built from received history rather than clean future values. Ground truth is used for evaluation, not as an input when the target is missing.

### Evidence boundaries

The archive contains 15 CSV files from several development stages, not a single version-tagged benchmark run. The offline route and earlier system results are documented as held-out evaluations in project history; later network and recalibration experiments use selected validation cycles. The CSVs alone do not establish the full split provenance, random seeds, commit IDs or exact hardware for every experiment. The network raw file does establish five repeated cycle IDs (1543, 1625, 1708, 1790, 1873) and six scenarios. No fresh model training or new inference experiment was run for this report. Previously inspected test data should not be treated as a new untouched final holdout.

## 3. Metrics and interpretation

| Metric | Definition / denominator |
|---|---|
| MAE | Mean of absolute differences between estimated and recorded reference values; reported in each target's own unit |
| RMSE | Square root of mean squared errors; emphasizes large deviations |
| R² | 1 minus residual squared error divided by total squared deviation from the target mean, under the conventional definition; negative values signal poor performance against that reference |
| Baseline improvement | 100 × (baseline MAE − model MAE) / baseline MAE; negative means worse than the recorded baseline |
| Precision | TP / (TP + FP) |
| Recall | TP / (TP + FN) |
| F1 | Harmonic mean of precision and recall; detector results below average the individual sensor–fault F1 values |
| Interval coverage | Fraction of evaluated inferred readings whose interval contains the recorded reference |
| Missing-packet reconstruction rate | Inferred missing packets / affected missing packets in the fault window |
| Monitoring availability | (OBSERVED + INFERRED) / affected sensor decisions during the fault window |
| Processing latency | Measured replay processing time per step, distinct from simulated packet travel time |

A narrow interval is not necessarily trustworthy, and high availability is not equivalent to high accuracy. Metrics must be interpreted jointly. MAE across sensors with different physical units is not averaged into a single accuracy score.

## 4. Model selection and adaptive routing

### 4.1 Dedicated model development

The development comparison considered a phase-based reference baseline, linear regression, random forest and gradient boosting. The recorded selected models were:

| Target | Selected model | Baseline MAE | Model MAE | Improvement |
|---|---|---:|---:|---:|
| Temperature | Gradient Boosting | 11.2839 | 1.7244 | 84.72% |
| Vibration | Random Forest | 0.07258 | 0.01966 | 72.92% |
| Pressure | Linear Regression | 2.6613 | 1.2197 | 54.17% |
| Flow | Random Forest | 0.14427 | 0.11920 | 17.38% |
| Motor power | Random Forest | 99.7648 | 13.7246 | 86.24% |

Source: `best_models.csv`, `model_comparison.csv`. These are development-stage model comparisons, not performance under arbitrary sensor outages.

### 4.2 Adaptive route evaluation

For each target there are four other potential supporting channels and 15 nonempty subsets. Five targets yield 75 routes, not 75 independently trained models. The saved final route table uses 71 adaptive and four dedicated model selections.

| Target | 1 support | 2 supports | 3 supports | 4 supports |
|---|---:|---:|---:|---:|
| Temperature (°C) | 4.4661 | 2.3894 | 1.9711 | 2.1529 |
| Vibration (mm/s) | 0.05150 | 0.03766 | 0.03206 | 0.02541 |
| Pressure (bar) | 1.05735 | 0.59173 | 0.44753 | 0.43204 |
| Flow (L/min) | 0.14702 | 0.14479 | 0.14889 | 0.13978 |
| Motor power (W) | 38.6039 | 20.6101 | 16.0320 | 12.3022 |

Values are unweighted averages of per-route MAEs within each target/support-count group. There are 4, 6, 4 and 1 support subsets respectively. Different route groups contain different sensor combinations, so this is a descriptive comparison, not a controlled causal estimate of adding a sensor.

![Route-count sensitivity](figures/route_support_sensitivity.png)

In `adaptive_fusion_results.csv`, 67/75 early routes outperform their reference baseline. In `final_reconstruction_results.csv`, 70/75 (93.33%) outperform their reported baseline. The separate calibration table flags 74/75 as beating the baseline on calibration evidence; this does not guarantee a gain on later evaluation data. All five final-evaluation exceptions are flow routes:

| Supporting measurements | MAE (L/min) | Baseline MAE | Improvement |
|---|---:|---:|---:|
| Temperature | 0.16609 | 0.14724 | −12.81% |
| Vibration | 0.15685 | 0.14724 | −6.53% |
| Temperature, vibration | 0.17518 | 0.14724 | −18.98% |
| Pressure, temperature, vibration | 0.16086 | 0.14724 | −9.25% |
| Motor power, temperature, vibration | 0.15190 | 0.14724 | −3.17% |

More support generally improves pressure, motor power and vibration reconstruction in these records, but does not guarantee monotonic gains. The recorded R² values are negative on all 15 temperature and all 15 vibration routes (30/75 overall); MAE improvements against the phase-based baseline do not establish explained variance or accurate tracking of small fluctuations. The underlying variance and R² aggregation should be audited before stronger claims. No claim of universal reconstruction accuracy is made.

## 5. Fault detection evaluation

The archive records V1 and V2 detection scores for five sensors × four fault labels (`missing`, `noise`, `frozen`, `spike`): 20 rows per version. The macro averages are:

| Detector | Precision | Recall | F1 | Mean clean false rejection |
|---|---:|---:|---:|---:|
| V1 | 73.80% | 96.79% | 82.78% | 23.35% |
| V2 | 92.18% | 87.35% | 89.52% | 0.1833% |

![Detector comparison](figures/detector_comparison.png)

V2 improves macro F1 by 6.73 percentage points and substantially reduces clean rejection, but recall falls by 9.44 percentage points. The reduction in false rejection is measured in the separate clean-detector comparison, not the fault-run denominator.

| Fault type | V1 F1 | V2 F1 | V2 recall |
|---|---:|---:|---:|
| Missing | 86.57% | 99.98% | 100.00% |
| Noise | 80.36% | 85.55% | 83.30% |
| Frozen | 79.54% | 94.69% | 90.10% |
| Spike | 84.67% | 77.85% | 76.00% |

The main trade-off is lower sensitivity to spikes. These experiments do not separately establish performance for every later simulator fault type, such as persistent bias. Per-sensor V2 clean false rejection is 0.9167% for temperature and 0% for the other four channels in the recorded clean comparison. This is not a guarantee of zero false rejections in operation.

Sources: `fault_detection_results.csv`, `detector_comparison.csv`.

## 6. Earlier integrated sensor-fault experiment

The saved integrated-system summary records 6,000 decisions per scenario (18,000 total). With five channels and 60 steps per cycle this corresponds to 20 complete cycle replays per scenario if every cycle was fully evaluated, as described in project history. This is an earlier integrated-engine experiment, before all later network and live-calibration refinements.

| Scenario | Decisions | False rejection | Fault recall | Fault reconstruction rate | Unavailable | Interval coverage |
|---|---:|---:|---:|---:|---:|---:|
| Clean | 6,000 | 0.35% | N/A | N/A | 0% | N/A |
| Single fault | 6,000 | 1.23% | 88.75% | 88.75% | 0% | 94.08% |
| Multiple faults | 6,000 | 2.10% | 95.13% | 95.13% | 0% | 87.12% |

The reported fault recall and reconstruction rates are equal in these scenarios; they are not equivalent in general. Zero unavailable decisions does not mean all corrupted measurements were identified. Higher multiple-fault recall cannot establish that multiple faults are easier; scenario compositions differ.

| Target | Single-fault MAE | Single n | Multiple-fault MAE | Multiple n | Multiple max error |
|---|---:|---:|---:|---:|---:|
| Temperature | 2.59065 | 78 | 2.95767 | 158 | 8.77230 |
| Vibration | 0.02344 | 49 | 0.05894 | 136 | 0.18614 |
| Pressure | 0.56740 | 76 | 0.91772 | 156 | 4.51852 |
| Flow | 0.13621 | 76 | 0.17457 | 155 | 1.29681 |
| Motor power | 11.06389 | 76 | 16.36181 | 156 | 94.35544 |

MAE and maximum errors use the original target units; n is reconstructed samples in the sensor metrics table. Multiple-fault MAE is worse for every target, even though fault recall improves. Sources: `final_system_results.csv`, `final_sensor_metrics.csv`.

## 7. Uncertainty evaluation

The saved uncertainty radius is based on empirical absolute residuals, with a nominal 90th-percentile calibration target. It is not a formal probability guarantee. The recorded offline mean coverage by sensor and support count is:

| Target | 1 support | 2 supports | 3 supports | 4 supports |
|---|---:|---:|---:|---:|
| Temperature | 91.60% | 92.05% | 91.65% | 91.00% |
| Vibration | 89.25% | 91.50% | 92.61% | 87.97% |
| Pressure | 91.62% | 92.57% | 92.67% | 92.33% |
| Flow | 91.00% | 91.03% | 90.44% | 90.01% |
| Motor power | 93.26% | 94.16% | 94.42% | 91.58% |

The unweighted mean across the 75 final routes is 91.93%; this is not a pooled sample-level coverage estimate. Individual route coverage spans 85.98–95.56%. In the earlier integrated multiple-fault experiment coverage drops to 87.12%; the recalibration comparison below also exposes vibration undercoverage (76.56%). These results motivate regime-aware calibration, evaluation of interval width and explicit uncertainty warnings. Sources: `uncertainty_results.csv`, `uncertainty_coverage.csv`, `final_reconstruction_results.csv`.

## 8. Recalibration after sensor recovery

The saved live recalibration comparison evaluates enabled versus disabled correction on matched sensor sample counts. Positive reduction means lower MAE with recalibration.

| Target | Disabled MAE | Enabled MAE | MAE reduction | Coverage disabled → enabled | n per mode |
|---|---:|---:|---:|---|---:|
| Temperature | 2.69352 | 1.83492 | 31.88% | 94.19% → 96.13% | 155 |
| Vibration | 0.05100 | 0.05100 | 0.00% | 76.56% → 76.56% | 128 |
| Pressure | 0.53066 | 0.54278 | −2.28% | 92.95% → 92.95% | 156 |
| Flow | 0.17324 | 0.17234 | 0.52% | 88.46% → 88.46% | 156 |
| Motor power | 24.06814 | 24.06814 | 0.00% | 87.18% → 87.18% | 156 |

![Recalibration comparison](figures/recalibration_comparison.png)

Temperature benefits strongly, whereas pressure worsens and other targets gain little or nothing. This supports the documented current design: collect guarded route-specific calibration evidence across qualified channels, but apply the learned correction only for temperature in live inference. The historical comparison is not a rerun of that selective final implementation. Updates are not full model retraining and calibration state is session-local. Source: `live_recalibration_comparison.csv`.

## 9. Network resilience: integrated replay benchmark

### 9.1 Method

The raw benchmark contains 9,000 sensor-decision records: six scenarios × five cycles × 60 steps × five sensors. The same selected validation cycles are used across scenarios (30 runs total). The affected window is timestamps 15–39 inclusive. Pressure-only scenarios have 125 affected opportunities per scenario (5 × 25); shared loss affects all five channels, yielding 625 opportunities. Shared 30% represents independently simulated loss across channels, not a measured real network or a guaranteed correlated gateway fault.

### 9.2 Results

| Scenario | Actual loss | Missing | Reconstructed | Missing-packet reconstruction | Monitoring availability | Interval coverage |
|---|---:|---:|---:|---:|---:|---:|
| Healthy | 0% | 0 | 0 | N/A | 100% | N/A |
| Pressure 10% | 8.80% | 11 | 11 | 100% | 100% | 100% |
| Pressure 30% | 33.60% | 42 | 42 | 100% | 100% | 90.48% |
| Pressure 50% | 55.20% | 69 | 69 | 100% | 100% | 95.65% |
| Pressure 100% | 100% | 125 | 125 | 100% | 100% | 96.00% |
| Shared 30% | 29.44% | 184 | 86 | 46.74% | 64.96% | 93.02% |

![Network resilience](figures/network_resilience.png)

Coverage here is among reconstructed missing packets; for example, complete pressure loss covers 120/125 and shared loss covers 80/86. Healthy coverage is undefined, not zero. The 100% result at low loss is based on only 11 missing packets.

| Pressure-only loss setting | Pressure MAE among reconstructed missing packets |
|---|---:|
| 10% | 0.66683 bar |
| 30% | 0.66762 bar |
| 50% | 0.47632 bar |
| 100% | 0.46675 bar |

These nonmonotonic MAEs reflect differing missing samples and reconstruction conditions. They do not prove that increased loss improves accuracy.

For the shared-loss scenario, the recorded MAEs among reconstructed missing packets are 0.16760 L/min (flow), 33.86553 W (motor power), 1.08875 bar (pressure), 5.08933 °C (temperature), and 0.04349 mm/s (vibration).

### 9.3 Why availability falls under shared loss

A re-aggregation of `network_benchmark_raw.csv` gives the exact affected-window counts:

| Packet state | OBSERVED | INFERRED | UNAVAILABLE | Total |
|---|---:|---:|---:|---:|
| Received | 232 | 88 | 121 | 441 |
| Missing | 0 | 86 | 98 | 184 |
| Total | 232 | 174 | 219 | 625 |

Raw packet reception is 441/625 = 70.56%; qualified monitoring availability is (232 + 174)/625 = 64.96%. The 121 received-but-unavailable decisions reflect conservative qualification/recovery behavior; the raw CSV does not separately identify the reason for each one. Availability can be lower than raw packet reception because the system prioritizes qualified evidence over presenting unreliable readings as observations. A future improvement should reduce unnecessary abstention without allowing contaminated support into inference.

### 9.4 Separate mixed-outage integration trace

`network_integration_results.csv` contains 300 decisions (one 60-step five-sensor trace): 224 OBSERVED, 41 INFERRED and 35 UNAVAILABLE. Of 55 deadline-missed decisions, 30 are inferred and 25 unavailable; the remaining 11 inferences and 10 unavailable decisions occur on on-time packets. This is a separate scenario that includes a gateway-outage period, not part of the 9,000-decision comparison. The API integration test also reports passing complete gateway outage and recovery. The appropriate behavior during absence of qualified support is abstention, not confident reconstruction.

Sources: `network_benchmark_raw.csv`, `network_benchmark_summary.csv`, `network_benchmark_mae.csv`, `network_integration_results.csv`.

## 10. Computational performance and deployment

### 10.1 Integrated benchmark latency

| Scenario | Mean processing time (ms) | Maximum observed (ms) |
|---|---:|---:|
| Healthy | 138.25 | 393.00 |
| Pressure 10% | 172.36 | 726.50 |
| Pressure 30% | 146.18 | 405.93 |
| Pressure 50% | 142.53 | 308.92 |
| Pressure 100% | 133.05 | 261.77 |
| Shared 30% | 125.60 | 248.86 |

The raw latency values reproduce these summary means and maxima. Each step's processing latency is repeated on its five sensor rows, so these are not 9,000 independent timing measurements. The measured maxima are below one second in this benchmark, but do not establish a hard real-time deadline or end-to-end network/browser latency. The virtual packet receiver deadline and compute latency are distinct.

An earlier reported optimization compared full-history prediction (592.69 ms average) with latest-only prediction (70.55 ms average), about 8.4× faster in that experiment. This timing comparison was provided in project history, not the uploaded CSV archive; it is supplemental development evidence, not the final runtime benchmark. No peak load or multi-user throughput test was provided.

### 10.2 Docker verification

The following measurements come from the user's recorded Docker commands, not the uploaded experiment CSVs:

| Resource | Backend | Frontend |
|---|---:|---:|
| Image size reported by Compose | 154 MB | 28.7 MB |
| Memory snapshot | 417.1 MiB | 7.965 MiB |
| CPU snapshot | 0.31% | 0.00% |

Combined reported image size is 182.7 MB (excluding mounted artifacts); combined container memory snapshot is 425.065 MiB. Runtime models and processed data total about 218.44 MiB uncompressed; the release archive is 60.79 MiB. These are point-in-time resource observations, not peak-load requirements. Docker desktop and host overhead are excluded.

The local and fresh-clone runs reported `ALL API TESTS PASSED`: health, normal streaming, network reconstruction, communication alert escalation, network recovery, sensor fault detection, complete gateway outage, gateway recovery, response validation and reset. The first GitHub Actions CI run was reported green (1m 1s). The user also confirmed frontend regression completion; a detailed frontend regression log was not supplied for this report. CI validates deployment and API integration, not all quantitative ML metrics or UI behaviors. The official deployment is local Docker Compose, without public hosting.

## 11. Threats to validity and next experiments

| Limitation | Consequence | Proposed next validation |
|---|---|---|
| One recorded hydraulic dataset | Cross-machine generalization is unproven | Independent assets, chronological held-out evaluation, no tuning on final holdout |
| Simulated failures and virtual packet transport | Real hardware failure behavior may differ | Instrumented hardware replay and read-only industrial shadow pilot |
| Selected validation cycles reused across scenarios | Limited independent evidence; observations within a cycle are correlated | Larger cycle-level resampling, separate untouched test set, confidence intervals grouped by cycle |
| Phase-aware predictors | Dependence on repeatable operating schedule | Test irregular cycles and ablate time-within-cycle predictor |
| Negative R² and five underperforming flow routes | MAE gains do not ensure tracking quality for every route | Audit variance/metric computation, compare route-specific baselines and improve fallback policies |
| Undercoverage in some scenarios | Nominal intervals may be overconfident | Report interval width and coverage by route, regime, failure duration and risk; independent calibration |
| Shared loss and conservative recovery | Qualified support can disappear even when some packets arrive | Test correlated and burst loss; tune recovery gates on independent data |
| Session-local selective recalibration | Adaptation is limited and can degrade some channels | Independent paired comparisons, drift detection, rollback and persistent state design |
| Limited latency and memory evidence | No guarantee under sustained load or parallel users | Measure p50/p95/p99, peak RSS, long-run replay and concurrent sessions |

There are no measured economic savings, plant uptime improvements or safety outcomes in this evidence. Industry extensions require domain-specific data, operational thresholds and separate validation. SenseFusion is an advisory monitoring prototype and must not replace an independent safety interlock or physical instrument.

## 12. Conclusion

The experimental evidence demonstrates a working missing-sensor monitoring prototype on recorded hydraulic data. The most compelling scenario is isolated complete pressure packet loss: 125/125 missing readings reconstructed with 0.46675 bar MAE and 96% empirical interval coverage. The shared-loss benchmark demonstrates the counterpoint: only 46.74% of missing packets are reconstructed and overall affected-window availability is 64.96%. These results show why adaptive routing, evidence qualification, explicit provenance and abstention are all necessary.

The next milestone is independent validation and industrial sensor integration, not an unsupported claim of production readiness. The current release provides a reproducible foundation with trained artifacts, Docker deployment and passing API integration tests.

## Appendix — Evidence inventory

| CSV file | Rows | Purpose |
|---|---:|---|
| `adaptive_fusion_results.csv` | 75 | Early adaptive route comparison |
| `best_models.csv` | 5 | Selected dedicated models |
| `detector_comparison.csv` | 5 | Clean false rejection by sensor |
| `fault_detection_results.csv` | 40 | V1/V2 fault scores |
| `final_reconstruction_results.csv` | 75 | Offline route MAE, RMSE, R² and intervals |
| `final_sensor_metrics.csv` | 10 | Earlier integrated per-target errors |
| `final_system_results.csv` | 3 | Earlier clean/single/multiple fault summary |
| `live_recalibration_comparison.csv` | 10 | Enabled versus disabled calibration |
| `model_comparison.csv` | 20 | Model-development comparisons |
| `network_benchmark_mae.csv` | 9 | Missing-packet reconstruction error |
| `network_benchmark_raw.csv` | 9,000 | Individual sensor decisions |
| `network_benchmark_summary.csv` | 6 | Scenario-level network results |
| `network_integration_results.csv` | 300 | Mixed-outage integration trace |
| `uncertainty_coverage.csv` | 5 | Mean coverage by support count |
| `uncertainty_results.csv` | 75 | Calibration residual radii and route flags |

All 15 CSV files are retained in the existing `reports/` directory; this document derives tables and figures from the uploaded archive. Supplemental deployment and methodology facts are taken from the project documentation and user-reported terminal output. This report does not replace those primary records.
