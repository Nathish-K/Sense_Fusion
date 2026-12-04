import {listIncidents, pruneIncidents, saveIncident} from './incidentStorage.js';

export const PRE_INCIDENT_SAMPLES = 5;
export const CONDITION_CONFIRMATION_SAMPLES = 2;

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `sf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createRecordingSessionId() {
  return `session-${makeId()}`;
}

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function alertKey(alert) {
  return `alert:${alert.code || 'unknown'}:${alert.sensor || 'system'}`;
}

function conditionsFor(snapshot) {
  const conditions = {};
  const decisions = Array.isArray(snapshot.decisions) ? snapshot.decisions : [];
  const activeAlerts = Array.isArray(snapshot.active_alerts) ? snapshot.active_alerts : [];

  for (const [sensor, metrics] of Object.entries(snapshot.network_metrics || {})) {
    if (metrics?.current_packet_status === 'DEADLINE_MISSED') {
      conditions[`communication:${sensor}`] = {kind: 'communication', sensor};
    }
  }

  for (const decision of decisions) {
    if (decision.status === 'INFERRED' || decision.status === 'UNAVAILABLE') {
      conditions[`measurement:${decision.sensor}`] = {
        kind: 'measurement',
        sensor: decision.sensor,
        status: decision.status
      };
    }
    if (decision.measurement_warning) {
      conditions[`warning:${decision.sensor}`] = {kind: 'warning', sensor: decision.sensor};
    }
  }

  for (const alert of activeAlerts) {
    if (alert.severity === 'CRITICAL' || alert.severity === 'WARNING') {
      conditions[alertKey(alert)] = {kind: 'alert', sensor: alert.sensor, severity: alert.severity, code: alert.code};
    }
  }

  return conditions;
}

function resolvedAlertKeys(snapshot) {
  return new Set((snapshot.alert_events || [])
    .filter(event => event.event === 'RESOLVED')
    .map(alertKey));
}

function criticalAlert(snapshot) {
  return (snapshot.active_alerts || []).some(alert => alert.severity === 'CRITICAL')
    || (snapshot.alert_events || []).some(event =>
      event.severity === 'CRITICAL' && event.event !== 'RESOLVED'
    );
}

function completeOutage(snapshot) {
  const decisions = Array.isArray(snapshot.decisions) ? snapshot.decisions : [];
  return decisions.length > 0 && decisions.every(decision => decision.status === 'UNAVAILABLE');
}

function conditionCountInARow(history, current, key) {
  let count = 0;
  for (const snapshot of [...history, current].reverse()) {
    if (!conditionsFor(snapshot)[key]) break;
    count += 1;
  }
  return count;
}

function firstContinuousTimestamp(history, current, key) {
  let first = current.timestamp;
  for (const snapshot of [...history, current].reverse()) {
    if (!conditionsFor(snapshot)[key]) break;
    first = snapshot.timestamp;
  }
  return first;
}

function severityRank(severity) {
  return severity === 'CRITICAL' ? 3 : severity === 'WARNING' ? 2 : severity === 'INFO' ? 1 : 0;
}

function maximumSeverity(previous, snapshot) {
  const severities = [
    previous,
    ...(snapshot.active_alerts || []).map(alert => alert.severity),
    ...(snapshot.alert_events || []).map(event => event.severity)
  ].filter(Boolean);
  return severities.sort((a, b) => severityRank(b) - severityRank(a))[0] || 'WARNING';
}

function categoryFor(incident) {
  if (incident.completeOutage) return 'complete_monitoring_outage';
  if (incident.hadCommunication && incident.hadMeasurement) return 'combined_sensor_communication_failure';
  if (incident.hadCommunication) return 'communication_failure';
  if (incident.affectedSensors.length > 1) return 'multiple_sensor_degradation';
  return 'measurement_degradation';
}

function titleFor(category, sensors) {
  const sensorNames = sensors.map(sensor => sensor.replaceAll('_', ' '));
  if (category === 'complete_monitoring_outage') return 'Complete monitoring outage';
  if (category === 'combined_sensor_communication_failure') return 'Combined sensor and communication degradation';
  if (category === 'communication_failure') return `${sensorNames.join(', ') || 'Sensor'} communication failure`;
  if (category === 'multiple_sensor_degradation') return 'Multiple sensor degradation';
  return `${sensorNames[0] || 'Sensor'} measurement degradation`;
}

function uniqueAppend(existing, incoming, keyOf) {
  const keys = new Set(existing.map(keyOf));
  const result = existing.slice();
  for (const item of incoming) {
    const key = keyOf(item);
    if (!keys.has(key)) {
      keys.add(key);
      result.push(clone(item));
    }
  }
  return result;
}

function enrichIncident(incident, snapshot, conditions) {
  const activeConditions = {...conditions};
  const resolved = resolvedAlertKeys(snapshot);
  for (const [key, condition] of Object.entries(incident.activeConditions || {})) {
    if (condition.kind === 'alert' && !activeConditions[key] && !resolved.has(key)) {
      activeConditions[key] = condition;
    }
  }

  const affected = new Set(incident.affectedSensors);
  const trackedMeasurements = new Set(incident.trackedMeasurementSensors);
  const trackedAlerts = new Set(incident.trackedAlertKeys);
  for (const condition of Object.values(activeConditions)) {
    if (condition.sensor && condition.sensor !== 'system') affected.add(condition.sensor);
    if (condition.kind === 'measurement' || condition.kind === 'warning') {
      if (condition.sensor && condition.sensor !== 'system') trackedMeasurements.add(condition.sensor);
    }
    if (condition.kind === 'alert') trackedAlerts.add(alertKey(condition));
  }
  for (const event of snapshot.alert_events || []) {
    if (event.sensor && event.sensor !== 'system') affected.add(event.sensor);
    if (event.event !== 'RESOLVED' && (event.severity === 'WARNING' || event.severity === 'CRITICAL')) {
      trackedAlerts.add(alertKey(event));
    }
  }

  const decisions = Array.isArray(snapshot.decisions) ? snapshot.decisions : [];
  const allMeasurementsRecovered = trackedMeasurements.size > 0
    && [...trackedMeasurements].every(sensor =>
      decisions.find(decision => decision.sensor === sensor)?.status === 'OBSERVED'
    );
  const communicationWasTracked = incident.hadCommunication
    || Object.values(activeConditions).some(condition => condition.kind === 'communication');
  const communicationIsClear = !Object.values(activeConditions).some(condition => condition.kind === 'communication');
  const resolvedNow = resolved;
  const allTrackedAlertsResolved = trackedAlerts.size > 0
    && [...trackedAlerts].every(key => resolvedNow.has(key) || incident.resolvedAlertKeys.includes(key));

  const alertHistory = uniqueAppend(
    incident.recordedAlerts,
    snapshot.alert_events || [],
    item => `${item.timestamp}:${item.sensor}:${item.code}:${item.event}`
  );
  const recommendations = uniqueAppend(
    incident.recommendations,
    [
      ...(snapshot.active_alerts || []),
      ...(snapshot.alert_events || [])
    ].filter(item => item.recommendation),
    item => `${item.sensor}:${item.code}:${item.recommendation}`
  );
  const recoveryEvents = uniqueAppend(
    incident.recoveryEvents,
    snapshot.recovery_events || [],
    item => JSON.stringify(item)
  );
  const calibrationEvents = uniqueAppend(
    incident.calibrationEvents,
    snapshot.calibration_events || [],
    item => JSON.stringify(item)
  );
  const networkEvents = uniqueAppend(
    incident.networkEvents,
    snapshot.network_events || [],
    item => JSON.stringify(item)
  );

  const next = {
    ...incident,
    affectedSensors: [...affected].sort(),
    trackedMeasurementSensors: [...trackedMeasurements].sort(),
    trackedAlertKeys: [...trackedAlerts].sort(),
    activeConditions,
    recordedAlerts: alertHistory,
    recommendations,
    recoveryEvents,
    calibrationEvents,
    networkEvents,
    hadCommunication: incident.hadCommunication || Object.values(conditions).some(condition => condition.kind === 'communication'),
    hadMeasurement: incident.hadMeasurement || Object.values(conditions).some(condition => condition.kind === 'measurement' || condition.kind === 'warning'),
    hadOperatorAlerts: incident.hadOperatorAlerts
      || (snapshot.active_alerts || []).some(alert => alert.severity === 'CRITICAL' || alert.severity === 'WARNING')
      || (snapshot.alert_events || []).length > 0,
    completeOutage: incident.completeOutage || completeOutage(snapshot),
    maximumSeverity: maximumSeverity(incident.maximumSeverity, snapshot),
    updatedAt: new Date().toISOString(),
    snapshotCount: incident.snapshots.length,
    communicationRestorationTimestamp: incident.communicationRestorationTimestamp
      ?? (communicationWasTracked && communicationIsClear ? snapshot.timestamp : null),
    confirmedSensorRecoveryTimestamp: incident.confirmedSensorRecoveryTimestamp
      ?? (allMeasurementsRecovered ? snapshot.timestamp : null),
    alertResolutionTimestamp: incident.alertResolutionTimestamp
      ?? (allTrackedAlertsResolved ? snapshot.timestamp : null),
    durationSeconds: null
  };
  next.category = categoryFor(next);
  next.title = titleFor(next.category, next.affectedSensors);
  return next;
}

function snapshotForStorage(snapshot, sessionId) {
  return {
    ...clone(snapshot),
    recording_session_id: sessionId,
    recorded_at: new Date().toISOString()
  };
}

export class IncidentRecorder {
  constructor(storage = {listIncidents, saveIncident, pruneIncidents}) {
    this.storage = storage;
    this.sessionId = null;
    this.cycleId = null;
    this.recent = [];
    this.active = null;
  }

  async initialize(sessionId, cycleId) {
    const existing = await this.storage.listIncidents();
    const stale = existing.filter(incident => incident.status === 'active');
    for (const incident of stale) {
      const lastTimestamp = incident.snapshots?.at(-1)?.timestamp ?? incident.startTimestamp;
      const interrupted = {
        ...incident,
        status: 'interrupted',
        endAt: new Date().toISOString(),
        endTimestamp: lastTimestamp,
        durationSeconds: Number.isFinite(lastTimestamp)
          ? Math.max(0, lastTimestamp - incident.startTimestamp)
          : null,
        interruptionReason: 'The recording session ended before recovery was confirmed.',
        updatedAt: new Date().toISOString()
      };
      await this.storage.saveIncident(interrupted);
    }
    this.sessionId = sessionId;
    this.cycleId = cycleId;
    this.recent = [];
    this.active = null;
    return this.storage.listIncidents();
  }

  async startSession(sessionId, cycleId) {
    await this.interruptActive('The simulation recording cycle was reset or changed before recovery.');
    this.sessionId = sessionId;
    this.cycleId = cycleId;
    this.recent = [];
  }

  async interruptActive(reason) {
    if (!this.active) {
      this.recent = [];
      return null;
    }
    const lastTimestamp = this.active.snapshots.at(-1)?.timestamp ?? this.active.startTimestamp;
    const interrupted = {
      ...this.active,
      status: 'interrupted',
      endAt: new Date().toISOString(),
      endTimestamp: lastTimestamp,
      durationSeconds: Number.isFinite(lastTimestamp)
        ? Math.max(0, lastTimestamp - this.active.startTimestamp)
        : null,
      interruptionReason: reason,
      updatedAt: new Date().toISOString()
    };
    await this.storage.saveIncident(interrupted);
    this.active = null;
    this.recent = [];
    await this.storage.pruneIncidents();
    return interrupted;
  }

  async recordSnapshot(response, {cycleEnded = false} = {}) {
    if (!this.sessionId) throw new Error('Incident recording has not been initialized.');
    if (!Number.isInteger(response?.cycle_id) || !Number.isInteger(response?.timestamp)) {
      throw new Error('The API step response is missing its cycle_id or timestamp; this sample was not recorded.');
    }
    const snapshot = snapshotForStorage(response, this.sessionId);
    const conditions = conditionsFor(snapshot);

    if (!this.active) {
      const confirmed = Object.keys(conditions).filter(key =>
        conditionCountInARow(this.recent, snapshot, key) >= CONDITION_CONFIRMATION_SAMPLES
      );
      const startsImmediately = criticalAlert(snapshot) || completeOutage(snapshot);
      if (!confirmed.length && !startsImmediately) {
        this.recent = [...this.recent, snapshot].slice(-PRE_INCIDENT_SAMPLES);
        if (cycleEnded) this.recent = [];
        return null;
      }

      const triggerKeys = startsImmediately ? Object.keys(conditions) : confirmed;
      const triggerTimes = triggerKeys.map(key => firstContinuousTimestamp(this.recent, snapshot, key));
      const startTimestamp = triggerTimes.length ? Math.min(...triggerTimes) : snapshot.timestamp;
      const record = {
        id: `${this.sessionId}:${response.cycle_id}:${startTimestamp}:${makeId()}`,
        sessionId: this.sessionId,
        cycleId: response.cycle_id,
        title: '',
        category: 'measurement_degradation',
        maximumSeverity: 'WARNING',
        startedAt: new Date().toISOString(),
        startTimestamp,
        communicationRestorationTimestamp: null,
        confirmedSensorRecoveryTimestamp: null,
        alertResolutionTimestamp: null,
        endAt: null,
        endTimestamp: null,
        durationSeconds: null,
        affectedSensors: [],
        trackedMeasurementSensors: [],
        trackedAlertKeys: [],
        activeConditions: {},
        status: 'active',
        interruptionReason: null,
        hadCommunication: false,
        hadMeasurement: false,
        hadOperatorAlerts: false,
        completeOutage: false,
        clearSamples: 0,
        snapshots: [...this.recent, snapshot],
        snapshotCount: this.recent.length + 1,
        recordedAlerts: [],
        recommendations: [],
        recoveryEvents: [],
        calibrationEvents: [],
        networkEvents: [],
        resolvedAlertKeys: [],
        updatedAt: new Date().toISOString()
      };
      const enriched = enrichIncident(record, snapshot, conditions);
      this.active = enriched;
      this.recent = [];
      await this.storage.pruneIncidents();
      await this.storage.saveIncident(enriched);
      if (cycleEnded) return this.interruptActive('The recording cycle ended before recovery was confirmed.');
      return enriched;
    }

    const resolved = resolvedAlertKeys(snapshot);
    const resolvedAlertKeysList = [...new Set([...this.active.resolvedAlertKeys, ...resolved])];
    const conditionsWithResolved = {...conditions};
    for (const key of resolved) delete conditionsWithResolved[key];

    const incidentWithSnapshot = {
      ...this.active,
      snapshots: [...this.active.snapshots, snapshot],
      resolvedAlertKeys: resolvedAlertKeysList
    };
    let updated = enrichIncident(incidentWithSnapshot, snapshot, conditionsWithResolved);
    updated.resolvedAlertKeys = resolvedAlertKeysList;
    updated.clearSamples = Object.keys(updated.activeConditions).length ? 0 : this.active.clearSamples + 1;

    if (updated.clearSamples >= CONDITION_CONFIRMATION_SAMPLES) {
      updated = {
        ...updated,
        status: 'recovered',
        endAt: new Date().toISOString(),
        endTimestamp: snapshot.timestamp,
        durationSeconds: Math.max(0, snapshot.timestamp - updated.startTimestamp),
        interruptionReason: null,
        updatedAt: new Date().toISOString()
      };
    }

    updated.snapshotCount = updated.snapshots.length;
    this.active = updated.status === 'recovered'
      ? {...updated, status: 'active', endAt: null, endTimestamp: null, durationSeconds: null}
      : updated;
    await this.storage.saveIncident(updated);
    if (updated.status === 'recovered') {
      this.active = null;
      this.recent = [];
      await this.storage.pruneIncidents();
      return updated;
    }
    if (cycleEnded) {
      return this.interruptActive('The recording cycle ended before recovery was confirmed.');
    }
    return updated;
  }
}
