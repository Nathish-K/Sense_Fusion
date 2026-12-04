
import numpy as np
import pandas as pd
import joblib
import json

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

DATA_PATH = ROOT / "dataset" / "processed"
MODEL_PATH = ROOT / "models"

with open(DATA_PATH / "feature_groups.json") as f:
    feature_groups = json.load(f)

sensors = list(feature_groups.keys())

routes = joblib.load(
    MODEL_PATH / "fusion_routes.joblib"
)

config = joblib.load(
    MODEL_PATH / "detector_config.joblib"
)

phase_limits = config["phase_limits"]
global_limits = config["global_limits"]
frozen_probability = config["frozen_probability"]

dedicated_models = {}
adaptive_models = {}

for sensor in sensors:

    dedicated_models[sensor] = joblib.load(
        MODEL_PATH / f"{sensor}_model.joblib"
    )

    adaptive_models[sensor] = joblib.load(
        MODEL_PATH / f"{sensor}_adaptive.joblib"
    )

raw_groups = {}

for sensor in sensors:

    raw_groups[sensor] = [sensor]

    if sensor in ["pressure", "flow", "motor_power"]:

        raw_groups[sensor].extend([
            f"{sensor}_std",
            f"{sensor}_min",
            f"{sensor}_max"
        ])

raw_columns = ["cycle_id", "timestamp"]

for columns in raw_groups.values():
    raw_columns.extend(columns)


def calculate_reliability(data, sensor):

    data = data.sort_values("timestamp")

    values = pd.Series(
        data[sensor].to_numpy()
    )

    values = values.replace(
        [np.inf, -np.inf], np.nan
    )

    limits = phase_limits[sensor].reindex(
        data["timestamp"].to_numpy()
    )

    # 1. Missing detection
    missing = values.isna()

    # 2. Unexpected measurement range
    out_of_range = (
        (values < limits["lower"].to_numpy()) |
        (values > limits["upper"].to_numpy())
    )

    # 3. Unexpected change
    delta = values.diff()

    jump = (
        (
            delta -
            limits["delta_center"].to_numpy()
        ).abs()
        > limits["delta_limit"].to_numpy()
    )

    # 4. Repeated abnormal fluctuations
    noisy = (
        jump.rolling(
            window=4,
            min_periods=1
        ).sum() >= 2
    )

    # 5. Frozen sensor detection
    same = (
        values.eq(values.shift()) &
        values.notna()
    )

    frozen = (
        same.rolling(
            window=3,
            min_periods=3
        ).sum() == 3
    )

    # Reliability calculation
    reliability = (
        100
        - 35 * out_of_range.astype(int)
        - 35 * jump.astype(int)
        - 45 * noisy.astype(int)
        - 70 * frozen.astype(int)
    ).clip(0, 100)

    reliability[missing] = 0

    return pd.DataFrame({
        "timestamp": data["timestamp"].to_numpy(),
        "value": values,
        "missing": missing,
        "out_of_range": out_of_range,
        "jump": jump,
        "noisy": noisy,
        "frozen": frozen,
        "reliability": reliability
    })


calculate_reliability_v1 = calculate_reliability

def calculate_reliability_v2(data, sensor):

    data = data.sort_values(
        "timestamp"
    ).reset_index(drop=True)

    health = calculate_reliability_v1(
        data, sensor
    ).reset_index(drop=True)

    values = health["value"]

    limits = phase_limits[sensor].reindex(
        data["timestamp"].to_numpy()
    ).reset_index(drop=True)

    # 1. Missing measurements
    missing = health["missing"]

    # 2. Suspicious observations
    suspicious = (
        health["out_of_range"] |
        health["jump"] |
        health["frozen"]
    )

    # 3. Strong repeated fluctuations
    delta_error = (
        values.diff() - limits["delta_center"]
    ).abs()

    strong_jump = (
        delta_error >
        1.5 * limits["delta_limit"]
    )

    noisy = (
        strong_jump.rolling(
            4, min_periods=1
        ).sum() >= 2
    )

    # 4. Abnormal frozen behaviour
    expected_frozen = data["timestamp"].map(
        frozen_probability[sensor]
    )

    abnormal_frozen = (
        health["frozen"] &
        (expected_frozen < 0.05)
    )

    # 5. Persistent extreme deviation
    bounds = global_limits[sensor]

    extreme = (
        (values < bounds["lower"]) |
        (values > bounds["upper"])
    )

    persistent_extreme = (
        extreme.rolling(
            2, min_periods=1
        ).sum() >= 2
    )

    # 6. Reliability calculation
    reliability = np.full(len(data), 100)

    reliability[suspicious | extreme] = 85

    reliability[noisy] = 35

    reliability[abnormal_frozen] = 20

    reliability[persistent_extreme] = 20

    reliability[missing] = 0

    health["reliability"] = reliability

    health["noisy"] = noisy

    health["abnormal_frozen"] = abnormal_frozen

    health["persistent_extreme"] = persistent_extreme

    return health


calculate_reliability = calculate_reliability_v2

def confirm_health(scores, recovery_steps=3):

    trusted = []

    recovering = False
    healthy_count = 0

    for score in scores:

        if score < 80:

            recovering = True
            healthy_count = 0
            trusted.append(False)

        elif recovering:

            healthy_count += 1

            if healthy_count >= recovery_steps:

                recovering = False
                trusted.append(True)

            else:

                trusted.append(False)

        else:

            trusted.append(True)

    return np.array(trusted)


def create_masked_input(data, target, available):

    X = pd.DataFrame({
        "timestamp": data["timestamp"]
    }, index=data.index)

    for sensor in sensors:

        if sensor == target:
            continue

        for feature in feature_groups[sensor]:

            X[feature] = (
                data[feature]
                if sensor in available
                else np.nan
            )

        X[f"{sensor}_available"] = int(
            sensor in available
        )

    return X


def predict_with_model(
    data,
    target,
    available,
    model_type
):

    if model_type == "dedicated":

        info = dedicated_models[target]

        X = data[info["features"]]

    else:

        info = adaptive_models[target]

        X = create_masked_input(
            data, target, available
        )

        X = X[info["features"]]

    return info["model"].predict(X)


def build_runtime_features(
        stream,
        support_threshold=80
        ):

    stream = stream.sort_values(
        "timestamp"
    ).reset_index(drop=True)

    features = stream.copy()

    health = {}
    trusted = {}
    ready = {}

    for sensor in sensors:

        health[sensor] = calculate_reliability(
            stream, sensor
        )

        scores = health[sensor]["reliability"]

        valid = pd.Series(
            np.isfinite(
                stream[raw_groups[sensor]].to_numpy()
            ).all(axis=1)
        )

        scores = scores.where(valid, 0)

        health[sensor]["reliability"] = scores

        trusted[sensor] = confirm_health(scores)

        clean = (
            (scores >= support_threshold) & valid
        )

        values = stream[sensor].where(clean)

        lag1 = values.shift(1)
        lag2 = values.shift(2)

        lag1.iloc[:1] = values.iloc[:1]
        lag2.iloc[:2] = values.iloc[:2]

        features[sensor] = values

        features[f"{sensor}_lag1"] = lag1
        features[f"{sensor}_lag2"] = lag2

        features[f"{sensor}_rolling_mean"] = (
            values.rolling(
                5, min_periods=1
            ).mean()
        )

        features[f"{sensor}_change"] = (
            values - lag1
        )

        for column in raw_groups[sensor]:

            features[column] = (
                stream[column].where(clean)
            )

        required = np.minimum(
            np.arange(len(stream)) + 1, 5
        )

        history_ready = (
            clean.rolling(5, min_periods=1).sum()
            == required
        )

        ready[sensor] = (
            trusted[sensor] & history_ready.to_numpy()
        )

    return features, health, trusted, ready



def run_fusion_engine(
    stream,
    support_threshold=80,
    latest_only=False
):

    stream = stream.sort_values(
        "timestamp"
    ).reset_index(drop=True)

    features, health, trusted, ready = (
        build_runtime_features(stream, support_threshold=support_threshold)
    )

    outputs = []
    start_index = (
    max(0, len(stream) - 1)
    if latest_only
    else 0
)

    for i in range(start_index, len(stream)):

        row = features.iloc[[i]]

        for sensor in sensors:

            score = int(
                health[sensor]["reliability"].iloc[i]
            )

            result = {
                "timestamp": int(row["timestamp"].iloc[0]),
                "sensor": sensor,
                "reliability": score,
                "lower_bound": None,
                "upper_bound": None,
                "supporting_sensors": [],
                "support_eligible": bool(ready[sensor][i]),
                "measurement_warning": bool(trusted[sensor][i] and score < 100),
                "model_type": None
            }

            # Trust healthy observations
            if trusted[sensor][i]:

                result.update({
                    "status": "OBSERVED",
                    "value": float(stream[sensor].iloc[i])
                })

            else:

                available = sorted([
                    s for s in sensors
                    if s != sensor and ready[s][i]
                ])

                if not available:

                    result.update({
                        "status": "UNAVAILABLE",
                        "value": None
                    })

                else:

                    key = (sensor, tuple(available))

                    route = routes[key]

                    prediction = float(
                        predict_with_model(
                            row,
                            sensor,
                            available,
                            route["model_type"]
                        )[0]
                    )

                    uncertainty = route["uncertainty"]

                    result.update({
                        "status": "INFERRED",
                        "value": prediction,
                        "lower_bound": prediction - uncertainty,
                        "upper_bound": prediction + uncertainty,
                        "supporting_sensors": available,
                        "model_type": route["model_type"],
                        "quality_flag": (
                            "BASELINE_IMPROVEMENT"
                            if route["beats_baseline"]
                            else "LOW_EVIDENCE"
                        )
                    })

            outputs.append(result)

    return pd.DataFrame(outputs)



class RecalibrationManager:

    def __init__(self, alpha=0.2, min_updates=3):

        self.alpha = alpha
        self.min_updates = min_updates
        self.state = {}

    def update(self, key, actual, predicted, uncertainty):

        error = actual - predicted

        if abs(error) > 3 * max(uncertainty, 1e-8):
            return False

        entry = self.state.setdefault(
            key,
            {"bias": 0.0, "count": 0}
        )

        bias = (
            (1 - self.alpha) * entry["bias"]
            + self.alpha * error
        )

        entry["bias"] = float(np.clip(
            bias,
            -uncertainty,
            uncertainty
        ))

        entry["count"] += 1

        return True

    def get_bias(self, key):

        entry = self.state.get(key)

        if entry is None:
            return 0.0

        if entry["count"] < self.min_updates:
            return 0.0

        return entry["bias"]


def run_recalibrated_engine(stream, manager=None, latest_only=False):

    if manager is None:
        manager = RecalibrationManager()

    stream = stream.sort_values(
        "timestamp"
    ).reset_index(drop=True)

    features, health, trusted, ready = (
        build_runtime_features(stream)
    )

    output = run_fusion_engine(stream).copy()

    output["original_prediction"] = output["value"]
    output["bias_correction"] = 0.0

    audit_log = []

    start_index = max(0, len(stream) - 1) if latest_only else 0

    for i in range(start_index, len(stream)):

        row = features.iloc[[i]]

        for j, sensor in enumerate(sensors):

            idx = i * len(sensors) + j

            status = output.loc[idx, "status"]

            available = sorted([
                s for s in sensors
                if s != sensor and ready[s][i]
            ])

            if not available:
                continue

            key = (sensor, tuple(available))

            route = routes[key]

            uncertainty = route["uncertainty"]

            # Apply existing correction to inferred values
            if status == "INFERRED":

                bias = manager.get_bias(key)

                prediction = (
                    output.loc[idx, "value"] + bias
                )

                # Conservatively widen the interval
                radius = uncertainty + abs(bias)

                output.loc[idx, "value"] = prediction

                output.loc[idx, "bias_correction"] = bias

                output.loc[idx, "lower_bound"] = (
                    prediction - radius
                )

                output.loc[idx, "upper_bound"] = (
                    prediction + radius
                )

            # Learn only from trusted observations
            elif status == "OBSERVED" and ready[sensor][i]:

                shadow_prediction = float(
                    predict_with_model(
                        row,
                        sensor,
                        available,
                        route["model_type"]
                    )[0]
                )

                actual = float(
                    stream[sensor].iloc[i]
                )

                updated = manager.update(
                    key,
                    actual,
                    shadow_prediction,
                    uncertainty
                )

                if updated:

                    audit_log.append({
                        "timestamp": int(
                            stream["timestamp"].iloc[i]
                        ),
                        "sensor": sensor,
                        "actual": actual,
                        "shadow_prediction": shadow_prediction,
                        "error": actual - shadow_prediction,
                        "bias": manager.state[key]["bias"],
                        "updates": manager.state[key]["count"],
                        "supporting_sensors": available
                    })

    return output, pd.DataFrame(audit_log), manager
class LiveFusionSession:
    
    def __init__(self, enable_recalibration=True):
        self.pending_calibrations = []
        self.calibration_delay = 2

        self.manager = RecalibrationManager(
            alpha=0.2,
            min_updates=3
        )

        self.enable_recalibration = enable_recalibration

        self.last_timestamp = -1

        self.previous_status = {}


    def process(self, stream):

        stream = stream.sort_values(
            "timestamp"
        ).reset_index(drop=True)

        if stream.empty:
            raise ValueError("Empty sensor stream")

        timestamp = int(
            stream["timestamp"].iloc[-1]
        )

        if timestamp != self.last_timestamp + 1:
            raise ValueError(
                "Duplicate or out-of-order timestamp"
            )

        output = run_fusion_engine(
            stream,
            support_threshold=100,
            latest_only=True
        ).reset_index(drop=True)

        features, health, trusted, ready = (
            build_runtime_features(
                stream,
                support_threshold=100
            )
        )

        i = len(stream) - 1

        row = features.iloc[[i]]

        output["base_value"] = output["value"]
        output["bias_correction"] = 0.0

        calibration_events = []
        recovery_events = []

        for idx, decision in output.iterrows():

            sensor = decision["sensor"]
            status = decision["status"]

            available = sorted([
                s for s in sensors
                if s != sensor and ready[s][i]
            ])

            previous = self.previous_status.get(sensor)

            # Detect sensor recovery
            if (
                status == "OBSERVED"
                and previous in ["INFERRED", "UNAVAILABLE"]
            ):

                recovery_events.append({
                    "sensor": sensor,
                    "timestamp": timestamp,
                    "restored_value": float(
                        decision["value"]
                    )
                })

            self.previous_status[sensor] = status

            if not available:
                continue

            key = (sensor, tuple(available))

            route = routes[key]

            uncertainty = route["uncertainty"]

            # Apply previously learned correction
            if status == "INFERRED":

                if (
                    self.enable_recalibration
                    and sensor == "temperature"
                ):

                    bias = self.manager.get_bias(key)

                    prediction = (
                        float(decision["value"]) + bias
                    )

                    radius = uncertainty + abs(bias)

                    output.loc[idx, "value"] = prediction

                    output.loc[
                        idx, "bias_correction"
                    ] = bias

                    output.loc[
                        idx, "lower_bound"
                    ] = prediction - radius

                    output.loc[
                        idx, "upper_bound"
                    ] = prediction + radius

            # Learn from trusted healthy observations
            elif (
                status == "OBSERVED"
                and ready[sensor][i]
                and self.enable_recalibration
            ):

                predicted = float(
                    predict_with_model(
                        row,
                        sensor,
                        available,
                        route["model_type"]
                    )[0]
                )

                actual = float(
                    stream[sensor].iloc[i]
                )

                self.pending_calibrations.append({
                    "key": key,
                    "sensor": sensor,
                    "timestamp": timestamp,
                    "actual": actual,
                    "shadow_prediction": predicted,
                    "uncertainty": uncertainty,
                    "supporting_sensors": available.copy()
                })
        remaining = []

        for event in self.pending_calibrations:

            involved = [
                event["sensor"],
                *event["supporting_sensors"]
            ]

            still_healthy = all(
                ready[s][i] and trusted[s][i]
                for s in involved
            )

            # Discard potentially contaminated updates
            if not still_healthy:
                continue

            age = timestamp - event["timestamp"]

            # Wait for additional healthy readings
            if age < self.calibration_delay:
                remaining.append(event)
                continue

            # Apply verified calibration update
            updated = self.manager.update(
                event["key"],
                event["actual"],
                event["shadow_prediction"],
                event["uncertainty"]
            )

            if updated:
                state = self.manager.state[event["key"]]

                calibration_events.append({
                    "sensor": event["sensor"],
                    "timestamp": event["timestamp"],
                    "applied_at": timestamp,
                    "actual": event["actual"],
                    "shadow_prediction": event["shadow_prediction"],
                    "error": (
                        event["actual"]
                        - event["shadow_prediction"]
                    ),
                    "bias": float(state["bias"]),
                    "updates": int(state["count"]),
                    "supporting_sensors": event["supporting_sensors"]
                })

        self.pending_calibrations = remaining
        self.last_timestamp = timestamp

        return (
            output,
            calibration_events,
            recovery_events
        )