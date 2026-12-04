import json
import time
import numpy as np
import pandas as pd
from src.fusion_engine import LiveFusionSession
from backend.network_simulator import NetworkSimulator
from backend.packet_receiver import PacketReceiver
from src.alert_engine import AlertEngine

from src.fusion_engine import (
    DATA_PATH,
    sensors,
    raw_groups,
    raw_columns,
    run_fusion_engine
)


class SensorSimulator:

    VALID_FAULTS = {
        "normal",
        "missing",
        "noise",
        "frozen",
        "bias"
    }

    def set_network_fault(self, sensor, **kwargs):

        self.network.configure(
            sensor,
            **kwargs
        )


    def restore_network(self, sensor):

        self.network.restore(sensor)


    def restore_all_network(self):

        self.network.restore_all()


    def disconnect_gateway(self):

        for sensor in sensors:

            self.network.configure(
                sensor,
                drop_rate=1.0
            )


    def get_network_metrics(self):

        return self.receiver.get_metrics()

    def __init__(self,split="validation",enable_recalibration=True):

        if split not in ["validation", "test"]:
            raise ValueError("Invalid dataset split")

        self.dataset = pd.read_csv(
            DATA_PATH / f"{split}.csv"
        )

        self.enable_recalibration = enable_recalibration

        train = pd.read_csv(
            DATA_PATH / "train.csv"
        )

        self.scales = {
            sensor: train[sensor].std()
            for sensor in sensors
        }

        self.cycles = sorted(
            self.dataset["cycle_id"].unique()
        )

        self.rng = np.random.default_rng(42)

        self.reset()


    def reset(self, cycle_id=None):

        if cycle_id is None:
            cycle_id = self.cycles[0]

        if cycle_id not in self.cycles:
            raise ValueError("Invalid cycle ID")

        self.cycle_id = int(cycle_id)

        self.cycle = self.dataset[
            self.dataset["cycle_id"] == cycle_id
        ][raw_columns].sort_values(
            "timestamp"
        ).reset_index(drop=True)

        self.position = 0

        self.history = []

        self.faults = {
            sensor: "normal"
            for sensor in sensors
        }

        self.frozen_values = {}

        self.last_received = {}

        self.fusion_session = LiveFusionSession(
            enable_recalibration=self.enable_recalibration
        )

        self.network = NetworkSimulator(
            sensors=sensors,
            seed=42
        )

        self.receiver = PacketReceiver(
            raw_groups=raw_groups,
            deadline_ms=250
        )
        self.alert_engine = AlertEngine(
            sensors=sensors,
            window_size=10
)

    def set_fault(self, sensor, fault):

        if sensor not in sensors:
            raise ValueError("Invalid sensor")

        if fault not in self.VALID_FAULTS:
            raise ValueError("Invalid fault type")

        if fault == "frozen":

            self.frozen_values[sensor] = (
                self.last_received.get(sensor, {}).copy()
            )

        else:

            self.frozen_values.pop(sensor, None)

        self.faults[sensor] = fault


    def restore_sensor(self, sensor):

        self.set_fault(sensor, "normal")


    def restore_all(self):

        for sensor in sensors:
            self.restore_sensor(sensor)


    def apply_fault(self, row, sensor):

        fault = self.faults[sensor]

        columns = raw_groups[sensor]

        scale = self.scales[sensor]

        if fault == "missing":

            for column in columns:
                row[column] = np.nan

        elif fault == "noise":

            offset = self.rng.normal(
                0, scale * 0.5
            )

            for column in columns:

                if not column.endswith("_std"):
                    row[column] += offset

        elif fault == "frozen":

            frozen = self.frozen_values.get(
                sensor, {}
            )

            for column in columns:

                row[column] = frozen.get(
                    column, np.nan
                )

        elif fault == "bias":

            offset = scale * 5

            for column in columns:

                if not column.endswith("_std"):
                    row[column] += offset

        return row


    def step(self):

        if self.position >= len(self.cycle):

            return {
                "finished": True,
                "cycle_id": self.cycle_id
            }

        start_time = time.perf_counter()

        # 1. Preserve ground truth for evaluation
        ground_truth = self.cycle.iloc[
            self.position
        ].to_dict()

        source_row = ground_truth.copy()

        timestamp = int(
            source_row["timestamp"]
        )

        # 2. Apply sensor-level faults
        for sensor in sensors:

            source_row = self.apply_fault(
                source_row,
                sensor
            )

            self.last_received[sensor] = {
                column: source_row[column]
                for column in raw_groups[sensor]
            }

        # 3. Convert readings into network packets
        for sensor in sensors:

            payload = {
                column: float(source_row[column])
                for column in raw_groups[sensor]
            }

            self.network.transmit(
                sensor,
                timestamp,
                payload
            )

        # 4. Apply the packet arrival deadline
        deadline = (
            timestamp * 1000
            + self.receiver.deadline_ms
        )

        deliveries = self.network.deliver_until(
            deadline
        )

        # 5. Receive only fresh packets
        received, network_metrics, network_events = (
            self.receiver.receive(
                timestamp,
                deliveries
            )
        )

        row = {
            "cycle_id": self.cycle_id,
            "timestamp": timestamp,
            **received
        }

        # 6. Build the received sensor history
        stream = pd.DataFrame(
            self.history + [row.copy()],
            columns=raw_columns
        )

        # 7. Run the existing ML engine
        output, calibration_events, recovery_events = (
            self.fusion_session.process(stream)
        )

        self.history.append(row.copy())

        decisions = json.loads(
            output.to_json(
                orient="records"
            )
        )

        # 8. Independent evaluation
        evaluation = []

        for decision in decisions:

            sensor = decision["sensor"]

            actual = float(
                ground_truth[sensor]
            )

            predicted = decision["value"]

            error = (
                abs(actual - predicted)
                if predicted is not None
                else None
            )

            lower = decision.get("lower_bound")
            upper = decision.get("upper_bound")

            covered = (
                lower <= actual <= upper
                if lower is not None
                and upper is not None
                else None
            )

            evaluation.append({
                "sensor": sensor,
                "actual": actual,
                "output": predicted,
                "absolute_error": error,
                "interval_covered": covered,
                "status": decision["status"]
            })

        # 9. Actual measurements received by server
        measurements = {
            sensor: (
                float(row[sensor])
                if np.isfinite(row[sensor])
                else None
            )
            for sensor in sensors
        }
        alert_output = self.alert_engine.process(
    timestamp=timestamp,
    decisions=decisions,
    network_metrics=network_metrics,
    measurements=measurements,
    recovery_events=recovery_events
)

        self.position += 1

        latency = (
            time.perf_counter() - start_time
        ) * 1000

        # 10. Return complete monitoring information
        return {
            "finished": False,
            "cycle_id": self.cycle_id,
            "timestamp": timestamp,

            "measurements": measurements,
            "decisions": decisions,

            "network_metrics": network_metrics,
            "network_events": network_events,

            "evaluation": evaluation,
            "calibration_events": calibration_events,
            "recovery_events": recovery_events,

            "injected_faults": self.faults.copy(),

            "latency_ms": round(latency, 2),
            "active_alerts":
    alert_output["active_alerts"],

"alert_events":
    alert_output["alert_events"],

"recent_network":
    alert_output["recent_network"]
        }