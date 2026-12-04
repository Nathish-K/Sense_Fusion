import numpy as np
import pandas as pd

from backend.simulator import SensorSimulator


simulator = SensorSimulator(
    split="validation",
    enable_recalibration=True
)

latencies = []
all_evaluations = []
all_calibrations = []

for i in range(60):

    if i == 15:

        simulator.set_fault(
            "pressure", "missing"
        )

    if i == 25:

        simulator.set_fault(
            "motor_power", "bias"
        )

    if i == 40:

        simulator.restore_all()

    result = simulator.step()

    if result["finished"]:
        break

    latencies.append(result["latency_ms"])

    all_calibrations.extend(
        result["calibration_events"]
    )

    print(
        f"\nTime: {result['timestamp']}s"
        f" | Latency: {result['latency_ms']} ms"
    )

    for decision in result["decisions"]:

        if decision["status"] == "INFERRED":

            print(
                decision["sensor"],
                "| Prediction:", decision["value"],
                "| Bias:", decision["bias_correction"],
                "| Support:",
                decision["supporting_sensors"]
            )

    for event in result["recovery_events"]:

        print("SENSOR RECOVERED:", event)

    for entry in result["evaluation"]:

        all_evaluations.append({
            "timestamp": result["timestamp"],
            **entry
        })

print("\nFINAL BENCHMARK")

print("Average latency:", np.mean(latencies))
print("Maximum latency:", np.max(latencies))

print(
    "Calibration updates:",
    len(all_calibrations)
)

# Verify no duplicate calibration updates
keys = [
    (e["timestamp"], e["sensor"])
    for e in all_calibrations
]

assert len(keys) == len(set(keys))

print("No duplicate learning detected")

evaluation_df = pd.DataFrame(all_evaluations)

inferred = evaluation_df[
    evaluation_df["status"] == "INFERRED"
]

print("\nReconstruction MAE:")

print(
    inferred.groupby("sensor")[
        "absolute_error"
    ].mean()
)

print("\nPrediction interval coverage:")

print(
    inferred.groupby("sensor")[
        "interval_covered"
    ].mean() * 100
)