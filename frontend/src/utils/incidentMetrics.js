const finite = value => typeof value === 'number' && Number.isFinite(value);

export function incidentMetrics(incident) {
  const snapshots = incident?.snapshots || [];
  const decisions = snapshots.flatMap(snapshot => snapshot.decisions || []);
  const observed = decisions.filter(decision => decision.status === 'OBSERVED').length;
  const inferred = decisions.filter(decision => decision.status === 'INFERRED').length;
  const unavailable = decisions.filter(decision => decision.status === 'UNAVAILABLE').length;
  const eligible = inferred + unavailable;
  const available = observed + inferred;
  const latencies = snapshots.map(snapshot => snapshot.latency_ms).filter(finite);
  const bySensor = new Map();

  for (const snapshot of snapshots) {
    for (const row of snapshot.evaluation || []) {
      if (row.status !== 'INFERRED') continue;
      const item = bySensor.get(row.sensor) || {errors: [], intervals: 0, covered: 0};
      if (finite(row.absolute_error)) item.errors.push(row.absolute_error);
      if (typeof row.interval_covered === 'boolean') {
        item.intervals += 1;
        if (row.interval_covered) item.covered += 1;
      }
      bySensor.set(row.sensor, item);
    }
  }

  const sensorMetrics = Object.fromEntries([...bySensor].map(([sensor, item]) => [
    sensor,
    {
      mae: item.errors.length
        ? item.errors.reduce((total, value) => total + value, 0) / item.errors.length
        : null,
      maeSamples: item.errors.length,
      intervalCoverage: item.intervals
        ? 100 * item.covered / item.intervals
        : null,
      intervalSamples: item.intervals
    }
  ]));

  const duration = (timestamp, startTimestamp) =>
    Number.isFinite(timestamp) && Number.isFinite(startTimestamp)
      ? Math.max(0, timestamp - startTimestamp)
      : null;

  return {
    affectedSensorCount: incident?.affectedSensors?.length || 0,
    missingOrRejected: inferred + unavailable,
    observed,
    inferred,
    unavailable,
    reconstructionRate: eligible ? 100 * inferred / eligible : null,
    reconstructionDenominator: eligible,
    monitoringAvailability: decisions.length ? 100 * available / decisions.length : null,
    monitoringDenominator: decisions.length,
    confirmedRecoveryDuration: duration(incident?.confirmedSensorRecoveryTimestamp, incident?.startTimestamp),
    communicationRestorationDuration: duration(incident?.communicationRestorationTimestamp, incident?.startTimestamp),
    alertResolutionDuration: duration(incident?.alertResolutionTimestamp, incident?.startTimestamp),
    averageProcessingLatency: latencies.length
      ? latencies.reduce((total, value) => total + value, 0) / latencies.length
      : null,
    maximumProcessingLatency: latencies.length ? Math.max(...latencies) : null,
    sensorMetrics
  };
}

export function incidentTimeline(incident) {
  const snapshots = incident?.snapshots || [];
  const events = [];
  const seen = new Set();
  const add = (event, index, kind, label, severity = null) => {
    const timestamp = snapshots[index]?.timestamp;
    if (!Number.isFinite(timestamp)) return;
    const key = `${timestamp}:${kind}:${label}:${event?.sensor || ''}:${event?.code || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    events.push({id: key, index, timestamp, kind, label, severity, data: event || null});
  };

  if (snapshots.length) add(null, 0, 'start', 'Recording window begins', 'INFO');
  snapshots.forEach((snapshot, index) => {
    if (index > 0) {
      const previous = snapshots[index - 1];
      if (snapshot.timestamp - previous.timestamp > 1) {
        add(null, index, 'gap', `${snapshot.timestamp - previous.timestamp - 1} sample(s) not recorded`);
      }
      for (const decision of snapshot.decisions || []) {
        const prior = (previous.decisions || []).find(item => item.sensor === decision.sensor);
        if (prior?.status !== decision.status) {
          add(decision, index, 'measurement', `${decision.sensor.replaceAll('_', ' ')}: ${decision.status}`, decision.status);
        }
      }
      for (const [sensor, metrics] of Object.entries(snapshot.network_metrics || {})) {
        const prior = previous.network_metrics?.[sensor];
        if (prior?.current_packet_status !== metrics.current_packet_status) {
          add({sensor}, index, 'network', `${sensor.replaceAll('_', ' ')} link: ${metrics.current_packet_status}`, metrics.current_packet_status);
        }
      }
    }
    for (const event of snapshot.network_events || []) {
      add(event, index, 'network', event.message || event.type || 'Network event', event.severity);
    }
    for (const event of snapshot.alert_events || []) {
      add(event, index, 'alert', event.message || `${event.event} · ${event.code}`, event.severity);
    }
    for (const event of snapshot.recovery_events || []) {
      add(event, index, 'recovery', event.message || event.event || 'Recovery event', 'INFO');
    }
    for (const event of snapshot.calibration_events || []) {
      add(event, index, 'calibration', event.message || event.event || 'Recalibration update', 'INFO');
    }
  });
  return events.sort((a, b) => a.index - b.index || a.timestamp - b.timestamp);
}
