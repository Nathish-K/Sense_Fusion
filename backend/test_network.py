import math
import json

from backend.network_simulator import NetworkSimulator
from backend.packet_receiver import PacketReceiver


raw_groups = {
    "pressure": [
        "pressure",
        "pressure_std",
        "pressure_min",
        "pressure_max"
    ]
}

network = NetworkSimulator(
    sensors=["pressure"],
    seed=42
)

receiver = PacketReceiver(
    raw_groups=raw_groups,
    deadline_ms=250
)


for t in range(5):

    # Normal transmission
    network.configure(
        "pressure",
        drop_rate=0,
        latency_ms=50,
        jitter_ms=0,
        duplicate_rate=0
    )

    # Drop packet at second 1
    if t == 1:

        network.configure(
            "pressure",
            drop_rate=1.0
        )

    # Delay packet at second 2
    if t == 2:

        network.configure(
            "pressure",
            latency_ms=1300
        )

    # Duplicate packet at second 3
    if t == 3:

        network.configure(
            "pressure",
            duplicate_rate=1.0
        )

    payload = {
        "pressure": 150.0 + t,
        "pressure_std": 0.5,
        "pressure_min": 149.0 + t,
        "pressure_max": 151.0 + t
    }

    network.transmit(
        "pressure",
        t,
        payload
    )

    deliveries = network.deliver_until(
        t * 1000 + 250
    )

    row, metrics, events = receiver.receive(
        t,
        deliveries
    )

    print(f"\nTime: {t}s")

    print("Received:", row)

    print("Events:", events)

    if t in [1, 2]:

        assert all(
            math.isnan(value)
            for value in row.values()
        )

    else:

        assert row["pressure"] == 150.0 + t


final = metrics["pressure"]

print("\nFINAL NETWORK METRICS")

print(json.dumps(final, indent=2))


assert final["expected_packets"] == 5

assert final["on_time_packets"] == 3

assert final["deadline_misses"] == 2

assert final["late_packets"] == 1

assert final["duplicate_packets"] == 1

assert final["out_of_order_packets"] == 1

assert final["unresolved_packets"] == 1

assert final["network_reliability"] == 60.0


print("\nALL NETWORK TESTS PASSED")