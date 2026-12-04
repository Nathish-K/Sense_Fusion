import json
import numpy as np
import pandas as pd

from backend.simulator import SensorSimulator


simulator = SensorSimulator(
    split="validation",
    enable_recalibration=True
)

records = []
latencies = []

for t in range(60):

    # Disconnect pressure communication
    if t == 15:

        simulator.set_network_fault(
            "pressure",
            drop_rate=1.0
        )

        print("\nPRESSURE NETWORK DISCONNECTED")

    # Introduce motor power packet loss
    if t == 25:

        simulator.set_network_fault(
            "motor_power",
            drop_rate=0.5
        )

        print("\nMOTOR POWER: 50% PACKET LOSS")

    # Restore all communication
    if t == 40:

        simulator.restore_all_network()

        print("\nNETWORK RESTORED")

    # Simulate gateway failure
    if t == 50:

        simulator.disconnect_gateway()

        print("\nCOMPLETE GATEWAY FAILURE")

    # Restore gateway
    if t == 55:

        simulator.restore_all_network()

        print("\nGATEWAY RESTORED")

    result = simulator.step()

    if result["finished"]:
        break

    latencies.append(
        result["latency_ms"]
    )

    print(
        f"\nTime: {t}s"
        f" | Processing: {result['latency_ms']} ms"
    )

    for decision in result["decisions"]:

        sensor = decision["sensor"]

        network = result["network_metrics"][sensor]

        print(
            f"{sensor:15}"
            f" | {decision['status']:12}"
            f" | Network: "
            f"{network['current_packet_status']:16}"
            f" | Reliability: "
            f"{network['network_reliability']}%"
            f" | Value: {decision['value']}"
        )

        # A missing packet cannot produce an observation
        if (
            network["current_packet_status"]
            == "DEADLINE_MISSED"
        ):

            assert result["measurements"][sensor] is None

            assert decision["status"] in [
                "INFERRED",
                "UNAVAILABLE"
            ]

    # Verify pressure packet loss
    if 15 <= t < 40:

        assert (
            result["measurements"]["pressure"]
            is None
        )

        assert (
            result["network_metrics"]["pressure"]
            ["current_packet_status"]
            == "DEADLINE_MISSED"
        )

    # Verify complete gateway outage
    if 50 <= t < 55:

        assert all(
            d["status"] == "UNAVAILABLE"
            and d["value"] is None
            for d in result["decisions"]
        )

        assert not result["calibration_events"]

    # Save evaluation results
    for entry in result["evaluation"]:

        network = result["network_metrics"][
            entry["sensor"]
        ]

        records.append({

            "timestamp": t,

            **entry,

            "packet_status":
                network["current_packet_status"],

            "network_reliability":
                network["network_reliability"]
        })


print("\nFINAL NETWORK METRICS")

print(json.dumps(
    simulator.get_network_metrics(),
    indent=2
))


df = pd.DataFrame(records)

missing = df[
    df["packet_status"] == "DEADLINE_MISSED"
]

inferred = missing[
    missing["status"] == "INFERRED"
]

print("\nNETWORK RECONSTRUCTION RESULTS")

print("Missing packets:", len(missing))

print("Reconstructed:", len(inferred))

print(
    "Unavailable:",
    missing["status"].eq("UNAVAILABLE").sum()
)

if len(missing):

    print(
        "Reconstruction rate (%):",
        len(inferred) / len(missing) * 100
    )

print("\nMAE DURING PACKET LOSS")

print(
    inferred.groupby("sensor")[
        "absolute_error"
    ].mean()
)

print("\nINTERVAL COVERAGE (%)")

print(
    inferred.groupby("sensor")[
        "interval_covered"
    ].mean() * 100
)

print("\nAverage processing latency:",
      np.mean(latencies))

print("Maximum processing latency:",
      np.max(latencies))

df.to_csv(
    "reports/network_integration_results.csv",
    index=False
)

print("\nALL NETWORK INTEGRATION TESTS PASSED")