function download(filename, contents, type) {
  const blob = new Blob([contents], {type});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  const text = value == null ? '' : Array.isArray(value) ? value.join('|') : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

function filenamePart(value) {
  return String(value || 'incident').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
}

export function exportIncidentJson(incident) {
  download(
    `sensefusion-${filenamePart(incident.id)}.json`,
    JSON.stringify(incident, null, 2),
    'application/json;charset=utf-8'
  );
}

export function exportIncidentCsv(incident) {
  const headings = [
    'session_id', 'cycle_id', 'timestamp', 'sensor', 'measurement', 'status', 'estimate',
    'lower_bound', 'upper_bound', 'reliability', 'supporting_sensors', 'model_type',
    'quality_flag', 'packet_status', 'network_reliability', 'latency_ms', 'jitter_ms',
    'active_alerts', 'alert_events'
  ];
  const rows = [headings.map(csvCell).join(',')];
  for (const snapshot of incident.snapshots || []) {
    for (const decision of snapshot.decisions || []) {
      const network = snapshot.network_metrics?.[decision.sensor] || {};
      const alerts = (snapshot.active_alerts || [])
        .filter(alert => alert.sensor === decision.sensor || alert.sensor === 'system')
        .map(alert => `${alert.severity}: ${alert.message}`);
      const events = (snapshot.alert_events || [])
        .filter(event => event.sensor === decision.sensor || event.sensor === 'system')
        .map(event => `${event.event}: ${event.message}`);
      const row = [
        incident.sessionId,
        snapshot.cycle_id,
        snapshot.timestamp,
        decision.sensor,
        snapshot.measurements?.[decision.sensor],
        decision.status,
        decision.value,
        decision.lower_bound,
        decision.upper_bound,
        decision.reliability,
        decision.supporting_sensors,
        decision.model_type,
        decision.quality_flag,
        network.current_packet_status,
        network.network_reliability,
        snapshot.latency_ms,
        network.jitter_ms,
        alerts,
        events
      ];
      rows.push(row.map(csvCell).join(','));
    }
  }
  download(
    `sensefusion-${filenamePart(incident.id)}.csv`,
    rows.join('\r\n'),
    'text/csv;charset=utf-8'
  );
}
