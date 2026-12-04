from statistics import mean


class PacketReceiver:

    def __init__(
        self,
        raw_groups,
        deadline_ms=250
    ):

        self.raw_groups = raw_groups

        self.sensors = list(raw_groups)

        self.deadline_ms = deadline_ms

        self.seen_packets = set()

        self.last_timestamp = -1

        self.stats = {
            sensor: {
                "expected": 0,
                "on_time": 0,
                "deadline_misses": 0,
                "late": 0,
                "duplicates": 0,
                "out_of_order": 0,
                "consecutive_missing": 0,
                "last_on_time_sequence": None,
                "highest_sequence": -1,
                "latencies": []
            }
            for sensor in self.sensors
        }


    def receive(self, timestamp, deliveries):

        if timestamp != self.last_timestamp + 1:
            raise ValueError(
                "Invalid receiver timestamp"
            )

        # Initially assume no measurements arrived
        row = {
            column: float("nan")
            for sensor in self.sensors
            for column in self.raw_groups[sensor]
        }

        received_sensors = set()

        events = []

        # One packet expected per sensor per second
        for sensor in self.sensors:

            self.stats[sensor]["expected"] += 1

        for arrival, packet in deliveries:

            sensor = packet.sensor_id

            sequence = packet.sequence_id

            stats = self.stats[sensor]

            key = (sensor, sequence)

            latency = (
                arrival - packet.sent_at_ms
            )

            # Detect duplicate packet
            if key in self.seen_packets:

                stats["duplicates"] += 1

                events.append({
                    "sensor": sensor,
                    "sequence": sequence,
                    "type": "DUPLICATE"
                })

                continue

            self.seen_packets.add(key)

            # Detect out-of-order delivery
            if sequence < stats["highest_sequence"]:

                stats["out_of_order"] += 1

                events.append({
                    "sensor": sensor,
                    "sequence": sequence,
                    "type": "OUT_OF_ORDER"
                })

            stats["highest_sequence"] = max(
                sequence,
                stats["highest_sequence"]
            )

            # Reject stale or late packets
            if (
                sequence != timestamp
                or latency > self.deadline_ms
            ):

                stats["late"] += 1

                events.append({
                    "sensor": sensor,
                    "sequence": sequence,
                    "type": "LATE_PACKET",
                    "latency_ms": latency
                })

                continue

            # Accept current on-time measurement
            for column in self.raw_groups[sensor]:

                row[column] = packet.payload.get(
                    column,
                    float("nan")
                )

            received_sensors.add(sensor)

            stats["on_time"] += 1

            stats["latencies"].append(latency)

            stats["last_on_time_sequence"] = (
                sequence
            )

        # Detect missing packets at the deadline
        for sensor in self.sensors:

            stats = self.stats[sensor]

            if sensor not in received_sensors:

                stats["deadline_misses"] += 1

                stats["consecutive_missing"] += 1

                events.append({
                    "sensor": sensor,
                    "sequence": timestamp,
                    "type": "DEADLINE_MISSED"
                })

            else:

                stats["consecutive_missing"] = 0

        self.last_timestamp = timestamp

        return (
            row,
            self.get_metrics(),
            events
        )


    def get_metrics(self):

        metrics = {}

        for sensor, stats in self.stats.items():

            expected = stats["expected"]

            on_time = stats["on_time"]

            latencies = stats["latencies"]

            differences = [
                abs(latencies[i] - latencies[i - 1])
                for i in range(1, len(latencies))
            ]

            last_sequence = stats[
                "last_on_time_sequence"
            ]

            metrics[sensor] = {
                "current_latency_ms": (
    round(latencies[-1], 2)
    if latencies
    and last_sequence == self.last_timestamp
    else None
),

                "expected_packets": expected,

                "on_time_packets": on_time,

                "deadline_misses":
                    stats["deadline_misses"],

                "late_packets": stats["late"],

                "duplicate_packets":
                    stats["duplicates"],

                "out_of_order_packets":
                    stats["out_of_order"],

                "unresolved_packets": max(
                    0,
                    stats["deadline_misses"]
                    - stats["late"]
                ),

                "network_reliability": round(
                    on_time / expected * 100,
                    2
                ) if expected else None,

                "deadline_miss_rate": round(
                    stats["deadline_misses"]
                    / expected * 100,
                    2
                ) if expected else None,

                "average_latency_ms": round(
                    mean(latencies), 2
                ) if latencies else None,

                "jitter_ms": round(
                    mean(differences), 2
                ) if differences else None,

                "consecutive_missing":
                    stats["consecutive_missing"],

                "staleness_seconds": (
                    self.last_timestamp
                    - last_sequence
                ) if last_sequence is not None
                  else None,

                "current_packet_status": (
                    "ON_TIME"
                    if last_sequence == self.last_timestamp
                    and last_sequence is not None
                    else "DEADLINE_MISSED"
                )
            }

        return metrics