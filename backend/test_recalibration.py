import numpy as np
import pandas as pd

from backend.simulator import SensorSimulator
from src.fusion_engine import sensors


simulators = {
    "Disabled": SensorSimulator(
        split="validation",
        enable_recalibration=False
    ),

    "Enabled": SensorSimulator(
        split="validation",
        enable_recalibration=True
    )
}

cycles = simulators["Enabled"].cycles

selected_cycles = np.array(cycles)[
    np.linspace(
        0, len(cycles) - 1, 20, dtype=int
    )
]

fault_types = [
    "missing", "noise", "frozen", "bias"
]

records = []
calibration_audit = []

for i, cycle_id in enumerate(selected_cycles):

    target = sensors[i % len(sensors)]

    secondary = sensors[
        (i + 1) % len(sensors)
    ]

    fault = fault_types[i // len(sensors)]

    for mode, simulator in simulators.items():

        simulator.reset(int(cycle_id))
        fault_history = {}

        # Identical noise in both experiments
        simulator.rng = np.random.default_rng(
            42 + i
        )

        for t in range(60):

            if t == 15:
                simulator.set_fault(
                    target, "missing"
                )

            if t == 25:
                simulator.set_fault(
                    secondary, fault
                )

            if t == 40:
                simulator.restore_all()

            result = simulator.step()

            if result["finished"]:
                break
            fault_history[result["timestamp"]] = (
                result["injected_faults"].copy()
            )

            for entry in result["evaluation"]:

                sensor = entry["sensor"]

                injected = (
                    result["injected_faults"][sensor]
                    != "normal"
                )

                records.append({
                    "Cycle": int(cycle_id),
                    "Timestamp": result["timestamp"],
                    "Mode": mode,
                    "Fault Injected": injected,
                    **entry
                })

            # Audit potential learning contamination
            for event in result["calibration_events"]:

                involved = [
                    event["sensor"],
                    *event["supporting_sensors"]
                ]

                original_faults = fault_history[
                    event["timestamp"]
                ]

                contaminated = any(
                    original_faults[s] != "normal"
                    for s in involved
                )

                calibration_audit.append({
                    "Cycle": int(cycle_id),
                    "Sensor": event["sensor"],
                    "Contaminated": contaminated
                })

    print(f"Cycle {i + 1}/20 completed")


df = pd.DataFrame(records)

# Evaluate inferred readings during actual injected faults
inferred = df[
    (df["status"] == "INFERRED") &
    df["Fault Injected"]
].copy()

inferred["interval_covered"] = (
    inferred["interval_covered"].astype(float)
)

summary = inferred.groupby(
    ["sensor", "Mode"]
).agg(
    MAE=("absolute_error", "mean"),

    Coverage=("interval_covered", "mean"),

    Samples=("absolute_error", "count")
)

summary["Coverage"] *= 100

print("\nRECALIBRATION COMPARISON")
print(summary.round(4))


comparison = summary["MAE"].unstack("Mode")

comparison["Improvement (%)"] = (
    (comparison["Disabled"] -
     comparison["Enabled"])
    / comparison["Disabled"].replace(0, np.nan)
    * 100
)

print("\nMAE IMPROVEMENT")
print(comparison.round(4))


audit = pd.DataFrame(calibration_audit)

print("\nCALIBRATION AUDIT")

print("Total updates:", len(audit))

if not audit.empty:

    print(
        "Contaminated updates:",
        audit["Contaminated"].sum()
    )

    print(
        "Contamination rate:",
        audit["Contaminated"].mean() * 100
    )


summary.to_csv(
    "reports/live_recalibration_comparison.csv"
)