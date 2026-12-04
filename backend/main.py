from threading import Lock
from typing import Literal
from dataclasses import asdict

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from backend.simulator import SensorSimulator
from src.fusion_engine import sensors, routes


app = FastAPI(
    title="SenseFusion API",
    description="Adaptive Missing-Sensor Intelligence",
    version="1.0.0"
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_methods=["*"],
    allow_headers=["*"]
)


simulator = SensorSimulator(
    split="validation",
    enable_recalibration=True
)

lock = Lock()


SENSOR_INFO = {
    "temperature": {
        "label": "Temperature",
        "unit": "°C"
    },
    "vibration": {
        "label": "Vibration",
        "unit": "mm/s"
    },
    "pressure": {
        "label": "Pressure",
        "unit": "bar"
    },
    "flow": {
        "label": "Flow",
        "unit": "L/min"
    },
    "motor_power": {
        "label": "Motor Power",
        "unit": "W"
    }
}


# Request schemas

class SensorRequest(BaseModel):

    sensor: str


class FaultRequest(SensorRequest):

    fault: Literal[
        "normal",
        "missing",
        "noise",
        "frozen",
        "bias"
    ]


class NetworkRequest(SensorRequest):

    drop_rate: float | None = Field(
        default=None, ge=0, le=1
    )

    latency_ms: float | None = Field(
        default=None, ge=0, le=10000
    )

    jitter_ms: float | None = Field(
        default=None, ge=0, le=5000
    )

    duplicate_rate: float | None = Field(
        default=None, ge=0, le=1
    )


class ResetRequest(BaseModel):

    cycle_id: int | None = None


def validate_sensor(sensor):

    if sensor not in sensors:

        raise HTTPException(
            status_code=400,
            detail="Invalid sensor ID"
        )


# System information

@app.get("/api/health")
def health():

    return {
        "status": "ONLINE",
        "engine": "READY",
        "mode": "Industrial Data Replay",
        "modalities": len(sensors),
        "reconstruction_routes": len(routes),
        "network_simulation": True,
        "operator_intelligence": True,
        "support_threshold": 100,
        "calibration_delay": 2
    }


@app.get("/api/sensors")
def get_sensors():

    return [
        {
            "id": sensor,
            **SENSOR_INFO[sensor]
        }
        for sensor in sensors
    ]


@app.get("/api/cycles")
def get_cycles():

    return {
        "cycles": [
            int(cycle)
            for cycle in simulator.cycles
        ]
    }


@app.get("/api/status")
def get_status():

    with lock:

        return {
            "cycle_id": simulator.cycle_id,
            "position": simulator.position,
            "total_steps": len(simulator.cycle),

            "finished": (
                simulator.position
                >= len(simulator.cycle)
            ),

            "sensor_faults":
                simulator.faults.copy(),

            "network_configs": {
                sensor: asdict(config)
                for sensor, config
                in simulator.network.configs.items()
            }
        }


# Live monitoring

@app.post("/api/step")
def next_step():

    with lock:

        result = simulator.step()

        if result["finished"]:
            return result

        decisions = result["decisions"]

        result["summary"] = {
            "observed": sum(
                d["status"] == "OBSERVED"
                for d in decisions
            ),

            "inferred": sum(
                d["status"] == "INFERRED"
                for d in decisions
            ),

            "unavailable": sum(
                d["status"] == "UNAVAILABLE"
                for d in decisions
            ),

            "warnings": sum(
                bool(d.get(
                    "measurement_warning", False
                ))
                for d in decisions
            ),

            "eligible_supports": sum(
                bool(d.get(
                    "support_eligible", False
                ))
                for d in decisions
            ),

            "active_alerts":
                len(result["active_alerts"]),

            "critical_alerts": sum(
                a["severity"] == "CRITICAL"
                for a in result["active_alerts"]
            )
        }

        return result


# Physical sensor controls

@app.post("/api/fault")
def inject_fault(request: FaultRequest):

    validate_sensor(request.sensor)

    with lock:

        simulator.set_fault(
            request.sensor,
            request.fault
        )

        return {
            "success": True,
            "sensor": request.sensor,
            "fault": request.fault
        }


@app.post("/api/restore")
def restore_sensor(request: SensorRequest):

    validate_sensor(request.sensor)

    with lock:

        simulator.restore_sensor(
            request.sensor
        )

        return {
            "success": True,
            "sensor": request.sensor
        }


@app.post("/api/restore-all")
def restore_all_sensors():

    with lock:

        simulator.restore_all()

        return {
            "success": True,
            "message": "Sensor measurements restored"
        }


# Network monitoring

@app.get("/api/network")
def get_network():

    with lock:

        return simulator.get_network_metrics()


# Network controls

@app.post("/api/network/configure")
def configure_network(request: NetworkRequest):

    validate_sensor(request.sensor)

    config = request.model_dump(
        exclude={"sensor"},
        exclude_none=True
    )

    if not config:

        raise HTTPException(
            status_code=400,
            detail="No network configuration supplied"
        )

    with lock:

        try:

            simulator.set_network_fault(
                request.sensor,
                **config
            )

        except ValueError as error:

            raise HTTPException(
                status_code=400,
                detail=str(error)
            )

        return {
            "success": True,
            "sensor": request.sensor,
            "configuration": asdict(
                simulator.network.configs[
                    request.sensor
                ]
            )
        }


@app.post("/api/network/restore")
def restore_network(request: SensorRequest):

    validate_sensor(request.sensor)

    with lock:

        simulator.restore_network(
            request.sensor
        )

        return {
            "success": True,
            "sensor": request.sensor
        }


@app.post("/api/network/restore-all")
def restore_all_network():

    with lock:

        simulator.restore_all_network()

        return {
            "success": True,
            "message": "Network configuration restored"
        }


@app.post("/api/network/disconnect-gateway")
def disconnect_gateway():

    with lock:

        simulator.disconnect_gateway()

        return {
            "success": True,
            "message": "Gateway outage simulated"
        }


# Operator intelligence

@app.get("/api/alerts")
def get_alerts():

    with lock:

        return {
            "active_alerts": list(
                simulator.alert_engine
                .active_alerts.values()
            )
        }


# Reset simulation

@app.post("/api/reset")
def reset(request: ResetRequest):

    with lock:

        try:

            simulator.reset(
                request.cycle_id
            )

        except ValueError as error:

            raise HTTPException(
                status_code=400,
                detail=str(error)
            )

        return {
            "success": True,
            "cycle_id": simulator.cycle_id,
            "position": simulator.position
        }