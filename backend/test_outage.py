from backend.simulator import SensorSimulator
from src.fusion_engine import sensors

simulator = SensorSimulator()

for _ in range(10):
    simulator.step()

for sensor in sensors:
    simulator.set_fault(sensor, "missing")

for _ in range(5):

    result = simulator.step()

    assert all(
        d["status"] == "UNAVAILABLE"
        and d["value"] is None
        for d in result["decisions"]
    )

    assert not result["calibration_events"]

print("Complete outage test passed")
print("No unsupported predictions")
print("No learning from unavailable measurements")