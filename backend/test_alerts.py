from backend.simulator import SensorSimulator


simulator = SensorSimulator()

seen = set()

for t in range(60):

    if t == 10:

        simulator.set_network_fault(
            "pressure",
            drop_rate=1.0
        )

        print("\nPRESSURE COMMUNICATION FAILURE")

    if t == 20:

        simulator.restore_network("pressure")

        print("\nPRESSURE COMMUNICATION RESTORED")

    if t == 30:

        simulator.set_fault(
            "motor_power", "missing"
        )

        print("\nMOTOR POWER MEASUREMENT FAILURE")

    if t == 38:

        simulator.restore_all()

    if t == 45:

        simulator.disconnect_gateway()

        print("\nCOMPLETE NETWORK FAILURE")

    if t == 50:

        simulator.restore_all_network()

        print("\nNETWORK RESTORED")

    result = simulator.step()

    if result["finished"]:
        break

    for event in result["alert_events"]:

        print(
            f"\n[{t}s]"
            f" [{event['severity']}]"
            f" [{event['event']}]"
        )

        print("Sensor:", event["sensor"])
        print("Message:", event["message"])

        print(
            "Recommendation:",
            event["recommendation"]
        )

        seen.add((
            event["sensor"],
            event["code"],
            event["event"]
        ))

    # Validate communication failure
    if 10 <= t < 20:

        assert any(
            a["sensor"] == "pressure"
            and a["code"] == "communication"
            for a in result["active_alerts"]
        )

    # Validate measurement failure
    if 30 <= t < 38:

        assert any(
            a["sensor"] == "motor_power"
            and a["code"] == "measurement"
            for a in result["active_alerts"]
        )

    # Validate system-wide failure
    if 45 <= t < 50:

        assert any(
            a["code"] == "all_streams_missing"
            and a["severity"] == "CRITICAL"
            for a in result["active_alerts"]
        )

        assert all(
            d["status"] == "UNAVAILABLE"
            for d in result["decisions"]
        )


assert (
    "pressure",
    "communication",
    "RAISED"
) in seen

assert (
    "pressure",
    "communication",
    "RESOLVED"
) in seen

assert (
    "system",
    "all_streams_missing",
    "RESOLVED"
) in seen

print("\nALL OPERATOR ALERT TESTS PASSED")