import json

from urllib.request import Request, urlopen


BASE_URL = "http://127.0.0.1:8000"


def call_api(endpoint, method="GET", body=None):

    request = Request(
        BASE_URL + endpoint,

        data=(
            json.dumps(body).encode()
            if body is not None
            else None
        ),

        headers={
            "Content-Type": "application/json"
        },

        method=method
    )

    with urlopen(request, timeout=30) as response:

        return json.loads(response.read())


def step():

    return call_api(
        "/api/step", "POST"
    )


# Test 1: Backend health

health = call_api("/api/health")

assert health["status"] == "ONLINE"

assert health["modalities"] == 5

assert health["reconstruction_routes"] == 75

print("Health check passed")


# Test 2: Normal monitoring

call_api("/api/reset", "POST", {})

for _ in range(15):

    result = step()

assert result["summary"]["observed"] == 5

print("Normal streaming passed")


# Test 3: Pressure communication failure

call_api(
    "/api/network/configure",
    "POST",
    {
        "sensor": "pressure",
        "drop_rate": 1.0
    }
)

result = step()

pressure = next(
    d for d in result["decisions"]
    if d["sensor"] == "pressure"
)

assert pressure["status"] == "INFERRED"

assert result["measurements"]["pressure"] is None

assert result["network_metrics"]["pressure"][
    "current_packet_status"
] == "DEADLINE_MISSED"

print("Network reconstruction passed")

print(json.dumps(pressure, indent=2))


# Test 4: Alert escalation

for _ in range(2):
    result = step()

assert any(
    a["sensor"] == "pressure"
    and a["code"] == "communication"
    and a["severity"] == "CRITICAL"

    for a in result["active_alerts"]
)

print("Communication alert escalation passed")


# Test 5: Network restoration

call_api(
    "/api/network/restore",
    "POST",
    {"sensor": "pressure"}
)

for _ in range(8):

    result = step()

    pressure = next(
        d for d in result["decisions"]
        if d["sensor"] == "pressure"
    )

    if pressure["status"] == "OBSERVED":
        break

assert pressure["status"] == "OBSERVED"

print("Network recovery passed")


# Test 6: Physical measurement failure

call_api(
    "/api/fault",
    "POST",
    {
        "sensor": "motor_power",
        "fault": "missing"
    }
)

result = step()

assert result["network_metrics"]["motor_power"][
    "current_packet_status"
] == "ON_TIME"

assert result["measurements"]["motor_power"] is None

assert any(
    a["sensor"] == "motor_power"
    and a["code"] == "measurement"

    for a in result["active_alerts"]
)

print("Sensor-level failure detection passed")

call_api("/api/restore-all", "POST")


# Test 7: Complete gateway failure

call_api(
    "/api/network/disconnect-gateway",
    "POST"
)

result = step()

assert result["summary"]["unavailable"] == 5

assert all(
    d["value"] is None
    for d in result["decisions"]
)

assert any(
    a["code"] == "all_streams_missing"
    and a["severity"] == "CRITICAL"

    for a in result["active_alerts"]
)

assert not result["calibration_events"]

print("Complete gateway outage passed")


# Test 8: Gateway recovery

call_api(
    "/api/network/restore-all",
    "POST"
)

for _ in range(8):

    result = step()

    if result["summary"]["observed"] == 5:
        break

assert result["summary"]["observed"] == 5

print("Gateway recovery passed")


# Test 9: Ground truth and operator information

assert "evaluation" in result
assert "network_metrics" in result
assert "calibration_events" in result
assert "recovery_events" in result
assert "active_alerts" in result
assert "recent_network" in result

print("Complete response validation passed")


# Reset for frontend development

call_api("/api/reset", "POST", {})

status = call_api("/api/status")

assert status["position"] == 0

print("Simulation reset passed")

print("\nALL API TESTS PASSED")