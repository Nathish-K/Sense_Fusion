import numpy as np
import pandas as pd

from pathlib import Path
from backend.simulator import SensorSimulator
from src.fusion_engine import sensors


simulator = SensorSimulator(
    split="validation",
    enable_recalibration=True
)

scenarios = [
    ("Healthy", ["pressure"], 0.0),
    ("Pressure 10%", ["pressure"], 0.10),
    ("Pressure 30%", ["pressure"], 0.30),
    ("Pressure 50%", ["pressure"], 0.50),
    ("Pressure 100%", ["pressure"], 1.0),
    ("Shared 30%", sensors, 0.30)
]

cycles = np.array(simulator.cycles)

selected_cycles = cycles[
    np.linspace(
        0, len(cycles) - 1,
        5, dtype=int
    )
]

records = []

for name, affected, drop_rate in scenarios:

    for i, cycle_id in enumerate(selected_cycles):

        simulator.reset(int(cycle_id))

        simulator.network.rng.seed(42 + i)

        for t in range(60):

            # Introduce network degradation
            if t == 15:

                for sensor in affected:

                    simulator.set_network_fault(
                        sensor,
                        drop_rate=drop_rate
                    )

            # Restore communication
            if t == 40:

                simulator.restore_all_network()

            result = simulator.step()

            if result["finished"]:
                break

            for entry in result["evaluation"]:

                sensor = entry["sensor"]

                network = result["network_metrics"][
                    sensor
                ]

                records.append({
                    "scenario": name,
                    "cycle_id": int(cycle_id),
                    "timestamp": t,

                    "configured_loss":
                        drop_rate * 100,

                    "affected":
                        sensor in affected,

                    "fault_window":
                        15 <= t < 40,

                    "packet_missing":
                        network["current_packet_status"]
                        == "DEADLINE_MISSED",

                    "latency_ms":
                        result["latency_ms"],

                    **entry
                })

        print(
            f"{name} | Cycle {i + 1}/5 completed"
        )


df = pd.DataFrame(records)

summary = []

for name, _, drop_rate in scenarios:

    scenario = df[
        df["scenario"] == name
    ]

    window = scenario[
        scenario["fault_window"]
    ]

    affected = window[
        window["affected"]
    ]

    missing = window[
        window["packet_missing"]
    ]

    reconstructed = missing[
        missing["status"] == "INFERRED"
    ]

    unavailable = missing[
        missing["status"] == "UNAVAILABLE"
    ]

    # Missing packets must never become observations
    assert not missing["status"].eq(
        "OBSERVED"
    ).any()

    summary.append({
        "Scenario": name,

        "Configured Loss (%)":
            drop_rate * 100,

        "Actual Loss (%)":
            affected["packet_missing"].mean() * 100,

        "Missing Packets":
            len(missing),

        "Reconstructed":
            len(reconstructed),

        "Unavailable":
            len(unavailable),

        "Reconstruction Rate (%)":
            len(reconstructed) / len(missing) * 100
            if len(missing) else np.nan,

        "Monitoring Availability (%)":
            window["status"].isin(
                ["OBSERVED", "INFERRED"]
            ).mean() * 100,

        "Interval Coverage (%)":
            reconstructed["interval_covered"]
            .dropna().astype(float).mean() * 100,

        "Average Latency (ms)":
            scenario["latency_ms"].mean(),

        "Maximum Latency (ms)":
            scenario["latency_ms"].max()
    })


summary_df = pd.DataFrame(summary)

print("\nNETWORK RESILIENCE BENCHMARK")

print(
    summary_df.round(2).to_string(
        index=False
    )
)


# Sensor-specific reconstruction errors
inferred = df[
    df["fault_window"] &
    df["packet_missing"] &
    df["status"].eq("INFERRED")
]

mae = inferred.groupby(
    ["scenario", "sensor"]
)["absolute_error"].mean()

print("\nRECONSTRUCTION MAE")

print(mae.round(4))


Path("reports").mkdir(exist_ok=True)

df.to_csv(
    "reports/network_benchmark_raw.csv",
    index=False
)

summary_df.to_csv(
    "reports/network_benchmark_summary.csv",
    index=False
)

mae.to_csv(
    "reports/network_benchmark_mae.csv"
)

print("\nNETWORK BENCHMARK COMPLETED")