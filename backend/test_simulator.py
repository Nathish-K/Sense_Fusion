import time

from backend.simulator import SensorSimulator


simulator = SensorSimulator()

for i in range(60):

    if i == 15:

        simulator.set_fault(
            "pressure", "missing"
        )

        print("\nPRESSURE SENSOR DISCONNECTED\n")

    if i == 25:

        simulator.set_fault(
            "motor_power", "bias"
        )

        print("\nMOTOR POWER SENSOR CORRUPTED\n")

    if i == 40:

        simulator.restore_all()

        print("\nALL SENSORS RESTORED\n")

    result = simulator.step()

    if result["finished"]:
        break

    print(
        f"\nTime: {result['timestamp']}s"
        f" | Latency: {result['latency_ms']} ms"
    )

    for decision in result["decisions"]:

        value = decision["value"]

        formatted = (
            f"{value:.4f}"
            if value is not None
            else "N/A"
        )

        print(
            f"{decision['sensor']:15}"
            f"{decision['status']:15}"
            f"{formatted}"
        )

    # Simulate approximately one-second streaming
    time.sleep(
        max(0, 1 - result["latency_ms"] / 1000)
    )