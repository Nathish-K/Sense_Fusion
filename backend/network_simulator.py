import heapq
import random

from dataclasses import dataclass, replace
from itertools import count


@dataclass
class SensorPacket:

    sensor_id: str
    sequence_id: int
    sent_at_ms: float
    payload: dict


@dataclass
class NetworkConfig:

    drop_rate: float = 0.0
    latency_ms: float = 50.0
    jitter_ms: float = 10.0
    duplicate_rate: float = 0.0


class NetworkSimulator:

    def __init__(self, sensors, seed=42):

        self.rng = random.Random(seed)

        self.configs = {
            sensor: NetworkConfig()
            for sensor in sensors
        }

        self.queue = []

        self.counter = count()


    def configure(self, sensor, **kwargs):

        if sensor not in self.configs:
            raise ValueError("Invalid sensor")

        config = replace(
            self.configs[sensor],
            **kwargs
        )

        if not 0 <= config.drop_rate <= 1:
            raise ValueError("Invalid drop rate")

        if not 0 <= config.duplicate_rate <= 1:
            raise ValueError("Invalid duplicate rate")

        if config.latency_ms < 0:
            raise ValueError("Invalid latency")

        if config.jitter_ms < 0:
            raise ValueError("Invalid jitter")

        self.configs[sensor] = config


    def restore(self, sensor):

        self.configs[sensor] = NetworkConfig()


    def restore_all(self):

        for sensor in self.configs:
            self.restore(sensor)


    def transmit(self, sensor, timestamp, payload):

        config = self.configs[sensor]

        packet = SensorPacket(
            sensor_id=sensor,
            sequence_id=timestamp,
            sent_at_ms=timestamp * 1000,
            payload=payload.copy()
        )

        # Random packet loss
        if self.rng.random() < config.drop_rate:
            return

        # Variable network latency
        latency = max(
            0,
            self.rng.gauss(
                config.latency_ms,
                config.jitter_ms
            )
        )

        arrival = packet.sent_at_ms + latency

        heapq.heappush(
            self.queue,
            (
                arrival,
                next(self.counter),
                packet
            )
        )

        # Duplicate packet simulation
        if self.rng.random() < config.duplicate_rate:

            heapq.heappush(
                self.queue,
                (
                    arrival + 1,
                    next(self.counter),
                    packet
                )
            )


    def deliver_until(self, deadline_ms):

        delivered = []

        while (
            self.queue
            and self.queue[0][0] <= deadline_ms
        ):

            arrival, _, packet = heapq.heappop(
                self.queue
            )

            delivered.append(
                (arrival, packet)
            )

        return delivered