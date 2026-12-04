from collections import deque
from statistics import mean


class AlertEngine:

    def __init__(self, sensors, window_size=10):

        self.sensors = sensors

        self.history = {
            sensor: deque(maxlen=window_size)
            for sensor in sensors
        }

        self.active_alerts = {}


    def process(
        self,
        timestamp,
        decisions,
        network_metrics,
        measurements,
        recovery_events
    ):

        current_alerts = {}
        recent_network = {}
        events = []

        def add_alert(
            code,
            sensor,
            severity,
            message,
            recommendation
        ):

            alert_id = f"{sensor}:{code}"

            current_alerts[alert_id] = {
                "id": alert_id,
                "sensor": sensor,
                "severity": severity,
                "code": code,
                "message": message,
                "recommendation": recommendation,
                "timestamp": timestamp
            }

        # Calculate rolling network statistics
        for sensor in self.sensors:

            network = network_metrics[sensor]

            missing = (
                network["current_packet_status"]
                == "DEADLINE_MISSED"
            )

            self.history[sensor].append({
                "missing": missing,
                "latency": network.get(
                    "current_latency_ms"
                )
            })

            history = self.history[sensor]

            loss_rate = (
                sum(x["missing"] for x in history)
                / len(history) * 100
            )

            latencies = [
                x["latency"]
                for x in history
                if x["latency"] is not None
            ]

            recent_network[sensor] = {
                "samples": len(history),

                "recent_loss_rate":
                    round(loss_rate, 2),

                "recent_network_reliability":
                    round(100 - loss_rate, 2),

                "recent_latency_ms":
                    round(mean(latencies), 2)
                    if latencies else None
            }

        # Analyze sensor and communication conditions
        for decision in decisions:

            sensor = decision["sensor"]
            status = decision["status"]
            reliability = decision["reliability"]

            network = network_metrics[sensor]
            recent = recent_network[sensor]

            packet_missing = (
                network["current_packet_status"]
                == "DEADLINE_MISSED"
            )

            consecutive = network[
                "consecutive_missing"
            ]

            loss = recent["recent_loss_rate"]

            # Communication failure
            if consecutive >= 3:

                add_alert(
                    "communication",
                    sensor,
                    "CRITICAL",
                    f"{consecutive} consecutive "
                    "packet deadlines missed.",
                    "Inspect connectivity, sensor power "
                    "and gateway availability."
                )

            elif packet_missing or (
                recent["samples"] >= 5
                and loss >= 20
            ):

                add_alert(
                    "communication",
                    sensor,
                    "WARNING",
                    f"Recent deadline miss rate: {loss}%.",
                    "Inspect communication stability "
                    "and network logs."
                )

            # High network latency
            delay = recent["recent_latency_ms"]

            if delay is not None and delay >= 200:

                add_alert(
                    "latency",
                    sensor,
                    "WARNING",
                    f"Recent network latency: {delay} ms.",
                    "Investigate network congestion "
                    "and gateway processing."
                )

            # Measurement quality problem
            # Only diagnose received measurements
            if not packet_missing:

                if (
                    measurements[sensor] is None
                    or reliability < 80
                ):

                    add_alert(
                        "measurement",
                        sensor,
                        "WARNING",
                        "Packet received but measurement "
                        "is missing or unreliable.",
                        "Inspect sensor hardware, wiring "
                        "and calibration."
                    )

                elif decision.get(
                    "measurement_warning", False
                ):

                    add_alert(
                        "measurement",
                        sensor,
                        "WARNING",
                        "Suspicious measurement detected.",
                        "Verify the reading independently. "
                        "Do not rely on it for reconstruction."
                    )

            # Reconstruction quality
            if status == "INFERRED":

                supports = decision.get(
                    "supporting_sensors", []
                ) or []

                if (
                    len(supports) <= 1
                    or decision.get("quality_flag")
                    == "LOW_EVIDENCE"
                ):

                    add_alert(
                        "limited_evidence",
                        sensor,
                        "WARNING",
                        "Reconstruction has limited "
                        "supporting evidence.",
                        "Review the prediction interval "
                        "and verify the estimate independently."
                    )

            # Unsupported prediction
            if status == "UNAVAILABLE":

                add_alert(
                    "unavailable",
                    sensor,
                    "CRITICAL",
                    "Insufficient reliable information "
                    "for reconstruction.",
                    "Restore reliable measurements "
                    "and follow established safety procedures."
                )

            # Recovery still under verification
            if (
                not packet_missing
                and reliability >= 80
                and status != "OBSERVED"
            ):

                add_alert(
                    "recovery_pending",
                    sensor,
                    "INFO",
                    "Measurement received but recovery "
                    "is not yet confirmed.",
                    "Allow the engine to verify "
                    "measurement stability."
                )

        # System-wide communication failure
        all_missing = all(
            network_metrics[s][
                "current_packet_status"
            ] == "DEADLINE_MISSED"
            for s in self.sensors
        )

        if all_missing:

            add_alert(
                "all_streams_missing",
                "system",
                "CRITICAL",
                "All sensor streams missed their deadlines.",
                "Investigate shared gateway, power supply "
                "and network infrastructure. Escalate "
                "according to plant safety procedures."
            )

        # Track alert lifecycle
        for alert_id, alert in current_alerts.items():

            previous = self.active_alerts.get(alert_id)

            if previous is None:

                events.append({
                    **alert,
                    "event": "RAISED"
                })

            elif previous["severity"] != alert["severity"]:

                events.append({
                    **alert,
                    "event": "SEVERITY_CHANGED"
                })

        # Resolve alerts when conditions clear
        for alert_id, alert in self.active_alerts.items():

            if alert_id not in current_alerts:

                events.append({
                    **alert,
                    "timestamp": timestamp,
                    "event": "RESOLVED"
                })

        # Confirm sensor recovery
        for recovery in recovery_events:

            events.append({
                "sensor": recovery["sensor"],
                "timestamp": timestamp,
                "severity": "INFO",
                "code": "recovery_confirmed",
                "event": "RECOVERY_CONFIRMED",
                "message": "Observed measurement restored.",
                "recommendation":
                    "Continue monitoring sensor stability."
            })

        self.active_alerts = current_alerts

        return {
            "active_alerts": list(
                current_alerts.values()
            ),
            "alert_events": events,
            "recent_network": recent_network
        }