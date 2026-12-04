import React, {useEffect, useMemo, useState} from 'react';
import {exportIncidentCsv, exportIncidentJson} from '../services/incidentExport.js';
import {incidentMetrics, incidentTimeline} from '../utils/incidentMetrics.js';

const finite = value => typeof value === 'number' && Number.isFinite(value);
const format = (value, digits = 2) => finite(value) ? value.toFixed(digits) : 'N/A';
const label = value => String(value || 'Unknown').replaceAll('_', ' ');
const severityTone = severity => severity === 'CRITICAL' ? 'bad' : severity === 'WARNING' ? 'warn' : severity === 'INFO' ? 'info' : 'muted';
const statusTone = status => status === 'OBSERVED' ? 'good' : status === 'INFERRED' ? 'warn' : status === 'UNAVAILABLE' ? 'bad' : 'muted';

const CATEGORY_LABELS = {
  measurement_degradation: 'Measurement degradation',
  communication_failure: 'Communication failure',
  combined_sensor_communication_failure: 'Combined sensor and communication failure',
  multiple_sensor_degradation: 'Multiple sensor degradation',
  complete_monitoring_outage: 'Complete monitoring outage'
};

function MetricCard({label: title, value, note, tone = ''}) {
  return <article className="metric incident-metric">
    <span className="eyebrow">{title}</span>
    <strong className={tone}>{value}</strong>
    <small>{note}</small>
  </article>;
}

function SensorStatusCards({incident, snapshot, sensors, selectedSensor, onSelect}) {
  return <div className="historical-sensor-grid">
    {sensors.map(sensor => {
      const decision = snapshot?.decisions?.find(item => item.sensor === sensor.id);
      const raw = snapshot?.measurements?.[sensor.id];
      return <button
        key={sensor.id}
        className={`historical-sensor-card ${statusTone(decision?.status)} ${selectedSensor === sensor.id ? 'selected' : ''}`}
        onClick={() => onSelect(sensor.id)}
      >
        <span className="sensor-top"><strong>{sensor.label}</strong><span className={`tag ${statusTone(decision?.status)}`}>{decision?.status || 'NOT RECORDED'}</span></span>
        <span className="historical-reading">{finite(decision?.value) ? `${format(decision.value, sensor.id === 'vibration' ? 3 : 2)} ${sensor.unit}` : 'N/A'}</span>
        <span className="historical-sensor-meta">Received: {finite(raw) ? `${format(raw, 4)} ${sensor.unit}` : 'No value'}</span>
        <span className="historical-sensor-meta">Reliability: {finite(decision?.reliability) ? `${decision.reliability}/100` : 'N/A'}</span>
        {incident.affectedSensors.includes(sensor.id) && <span className="tag warn">Affected in incident</span>}
      </button>;
    })}
  </div>;
}

function HistoricalChart({incident, sensor, showTruth, onShowTruth}) {
  const rows = (incident.snapshots || []).map(snapshot => ({
    timestamp: snapshot.timestamp,
    decision: snapshot.decisions?.find(item => item.sensor === sensor.id),
    actual: snapshot.evaluation?.find(item => item.sensor === sensor.id)?.actual
  }));
  const values = rows.flatMap(row => [
    row.decision?.value,
    row.decision?.status === 'INFERRED' ? row.decision.lower_bound : null,
    row.decision?.status === 'INFERRED' ? row.decision.upper_bound : null,
    showTruth ? row.actual : null
  ]).filter(finite);
  if (!values.length) {
    return <div className="empty incident-chart-empty">No numerical values were stored for this sensor in this incident.</div>;
  }
  const width = 820;
  const height = 250;
  const left = 74;
  const right = 22;
  const top = 16;
  const bottom = 34;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = Math.max((high - low) * 0.1, Math.abs(high) * 0.005, 0.0001);
  const minimum = low - padding;
  const maximum = high + padding;
  const x = index => left + index / Math.max(1, rows.length - 1) * (width - left - right);
  const y = value => top + (maximum - value) / (maximum - minimum) * (height - top - bottom);
  const intervals = [];
  let interval = [];
  rows.forEach((row, index) => {
    if (row.decision?.status === 'INFERRED' && finite(row.decision.lower_bound) && finite(row.decision.upper_bound)) {
      interval.push({...row, index});
    } else if (interval.length) {
      intervals.push(interval);
      interval = [];
    }
  });
  if (interval.length) intervals.push(interval);
  const actualCount = rows.filter(row => finite(row.actual)).length;
  const axisIndices = [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])];

  return <div className="incident-chart">
    {actualCount > 0 && <label className="toggle"><input type="checkbox" checked={showTruth} onChange={event => onShowTruth(event.target.checked)}/> Show recorded evaluation truth <span className="small">(not an inference input)</span></label>}
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${sensor.label} historical measurements for ${incident.title}`}>
      {[0, 1, 2, 3, 4].map(index => {
        const value = minimum + (maximum - minimum) * index / 4;
        return <g key={index}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} stroke="#293948" strokeDasharray="4 5"/><text x={left - 9} y={y(value) + 4} textAnchor="end">{format(value, sensor.id === 'vibration' ? 3 : 2)}</text></g>;
      })}
      {axisIndices.map(index => <text key={index} x={x(index)} y={height - 8} textAnchor="middle">{rows[index]?.timestamp}s</text>)}
      {intervals.map((points, index) => points.length > 1
        ? <polygon key={`band-${index}`} points={[
          ...points.map(point => `${x(point.index)},${y(point.decision.upper_bound)}`),
          ...points.slice().reverse().map(point => `${x(point.index)},${y(point.decision.lower_bound)}`)
        ].join(' ')} fill="#f5b74f" opacity=".17"/>
        : <line key={`band-${index}`} x1={x(points[0].index)} x2={x(points[0].index)} y1={y(points[0].decision.lower_bound)} y2={y(points[0].decision.upper_bound)} stroke="#f5b74f" strokeWidth="4" opacity=".55"/>
      )}
      {rows.slice(1).map((row, index) => {
        const previous = rows[index];
        if (!finite(row.decision?.value) || !finite(previous.decision?.value) || row.timestamp - previous.timestamp > 1) return null;
        const inferred = row.decision.status === 'INFERRED' || previous.decision.status === 'INFERRED';
        return <line key={`output-${row.timestamp}`} x1={x(index)} x2={x(index + 1)} y1={y(previous.decision.value)} y2={y(row.decision.value)} stroke={inferred ? '#f5b74f' : '#40d8ac'} strokeWidth="2" strokeDasharray={inferred ? '5 3' : undefined}/>;
      })}
      {showTruth && rows.slice(1).map((row, index) => {
        const previous = rows[index];
        if (!finite(row.actual) || !finite(previous.actual) || row.timestamp - previous.timestamp > 1) return null;
        return <line key={`truth-${row.timestamp}`} x1={x(index)} x2={x(index + 1)} y1={y(previous.actual)} y2={y(row.actual)} stroke="#b8c6ef" strokeWidth="1.7" strokeDasharray="3 4"/>;
      })}
      {rows.map((row, index) => finite(row.decision?.value)
        ? <circle key={`point-${row.timestamp}`} cx={x(index)} cy={y(row.decision.value)} r="3" fill={row.decision.status === 'INFERRED' ? '#f5b74f' : '#40d8ac'}>
          <title>{`${row.timestamp}s · ${row.decision.status} · ${format(row.decision.value, 4)} ${sensor.unit}`}</title>
        </circle>
        : null
      )}
      {rows.slice(1).map((row, index) => row.timestamp - rows[index].timestamp > 1
        ? <g key={`gap-${row.timestamp}`}><line x1={x(index)} x2={x(index + 1)} y1={height - bottom + 7} y2={height - bottom + 7} stroke="#8795a0" strokeWidth="3" strokeDasharray="2 3"/><title>Recording gap</title></g>
        : null
      )}
    </svg>
    <div className="legend">
      <span><i className="dot good-bg"/>Observed</span><span><i className="dot warn-bg"/>AI inferred</span><span><i className="band"/>Uncertainty interval</span>
      {showTruth && actualCount > 0 && <span><i className="truth-line"/>Recorded evaluation truth</span>}
      {rows.some((row, index) => index > 0 && row.timestamp - rows[index - 1].timestamp > 1) && <span className="muted">Dotted marks indicate missing recording samples</span>}
    </div>
  </div>;
}

function HistoricalFusion({snapshot, sensors, selectedSensor}) {
  const decision = snapshot?.decisions?.find(item => item.sensor === selectedSensor);
  const supports = decision?.status === 'INFERRED' ? decision.supporting_sensors || [] : [];
  return <section className="panel" data-tour="historical-fusion">
    <div className="panel-head"><div><div className="eyebrow">RECORDED MODEL ROUTING</div><h3>Historical fusion evidence</h3></div><span className={`tag ${statusTone(decision?.status)}`}>{decision?.status || 'NOT RECORDED'}</span></div>
    <div className="historical-fusion-grid">
      <div className="historical-support-list">
        {sensors.filter(sensor => sensor.id !== selectedSensor).map(sensor => {
          const supportDecision = snapshot?.decisions?.find(item => item.sensor === sensor.id);
          const used = supports.includes(sensor.id);
          return <div className={`historical-support ${used ? 'used' : ''}`} key={sensor.id}>
            <strong>{sensor.label}</strong>
            <span>{used ? 'Used in reconstruction' : supportDecision?.support_eligible ? 'Eligible, not used' : supportDecision ? 'Not eligible' : 'No recorded decision'}</span>
            <span className={used ? 'good' : 'muted'}>{used ? '●' : '○'}</span>
          </div>;
        })}
      </div>
      <div className="historical-fusion-arrow">→</div>
      <div className="historical-fusion-result">
        <span className="eyebrow">Selected output</span>
        <strong>{decision?.model_type || (decision?.status === 'OBSERVED' ? 'Direct observation' : decision?.status === 'UNAVAILABLE' ? 'Abstained' : 'No model recorded')}</strong>
        <small>{supports.length} recorded supporting sensor(s)</small>
        {decision?.quality_flag && <small>Quality flag: {decision.quality_flag}</small>}
      </div>
    </div>
    <p className="small">Only the stored API decision is shown. No model is rerun during historical replay.</p>
  </section>;
}

function HistoricalNetwork({snapshot, sensors}) {
  return <section className="panel" data-tour="historical-network">
    <div className="panel-head"><div><div className="eyebrow">RECORDED COMMUNICATION</div><h3>Network condition at {snapshot?.timestamp ?? '—'}s</h3></div><span className="tag info">HISTORICAL</span></div>
    {!snapshot ? <div className="empty">No network snapshot is selected.</div> : <div className="table-wrap">
      <table className="incident-table historical-network-table">
        <thead><tr><th>Sensor</th><th>Packet status</th><th>Network reliability · cumulative</th><th>Deadline misses · cumulative</th><th>Late / duplicate / out of order</th><th>Latency / jitter</th><th>Recent-window reliability</th><th>Consecutive missing / stale age</th></tr></thead>
        <tbody>{sensors.map(sensor => {
          const metrics = snapshot.network_metrics?.[sensor.id];
          const recent = snapshot.recent_network?.[sensor.id];
          return <tr key={sensor.id}>
            <td>{sensor.label}</td>
            <td><span className={`tag ${metrics?.current_packet_status === 'ON_TIME' ? 'good' : metrics ? 'bad' : 'muted'}`}>{metrics?.current_packet_status || 'N/A'}</span></td>
            <td>{finite(metrics?.network_reliability) ? `${format(metrics.network_reliability, 1)}%` : 'N/A'}</td>
            <td>{metrics?.deadline_misses ?? 'N/A'} / {metrics?.expected_packets ?? 'N/A'}</td>
            <td>{metrics ? `${metrics.late_packets ?? 0} / ${metrics.duplicate_packets ?? 0} / ${metrics.out_of_order_packets ?? 0}` : 'N/A'}</td>
            <td>{finite(metrics?.average_latency_ms) ? `${format(metrics.average_latency_ms, 1)} ms` : 'N/A'} / {finite(metrics?.jitter_ms) ? `${format(metrics.jitter_ms, 1)} ms` : 'N/A'}</td>
            <td>{finite(recent?.recent_network_reliability) ? `${format(recent.recent_network_reliability, 1)}%` : 'N/A'}</td>
            <td>{metrics ? `${metrics.consecutive_missing ?? 'N/A'} / ${finite(metrics.staleness_seconds) ? `${metrics.staleness_seconds}s` : 'N/A'}` : 'N/A'}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    <p className="small">Network metrics are the values stored at this timestamp. Cumulative cycle totals and recent-window statistics are labelled separately. Historical controls cannot change live network settings.</p>
  </section>;
}

function AlertHistory({incident, timeline, onJump}) {
  const alertEvents = timeline.filter(event => event.kind === 'alert' || event.kind === 'recovery');
  return <section className="panel" data-tour="incident-alert-history">
    <div className="panel-head"><div><div className="eyebrow">RECORDED OPERATOR EVENTS</div><h3>Alert and recovery history</h3></div><span className="tag">{alertEvents.length} event(s)</span></div>
    {alertEvents.length ? <div className="incident-event-list">
      {alertEvents.map(event => <button key={event.id} onClick={() => onJump(event.index)}>
        <span className={`tag ${event.kind === 'recovery' ? 'info' : severityTone(event.severity)}`}>{event.kind === 'recovery' ? 'RECOVERY' : event.severity || 'EVENT'}</span>
        <span><strong>{event.timestamp}s · {event.label}</strong><small>{event.data?.recommendation || 'Recorded event; no additional recommendation was supplied.'}</small></span>
        <span>Jump to event →</span>
      </button>)}
    </div> : <div className="empty">No alert or recovery events were included in this recording.</div>}
    <div className="incident-recommendations"><strong>Recorded maintenance recommendations</strong>
      {incident.recommendations?.length
        ? <ul>{incident.recommendations.map((item, index) => <li key={`${item.sensor}-${item.code}-${index}`}>{item.recommendation} <span>({label(item.sensor)})</span></li>)}</ul>
        : <p className="small">No recommendations were recorded. No root cause is inferred here.</p>}
    </div>
  </section>;
}

function IncidentSummary({incident, metrics}) {
  const firstAlert = incident.recordedAlerts?.find(event => event.event === 'RAISED' || event.event === 'ESCALATED');
  const firstInferred = incident.snapshots?.find(snapshot => snapshot.decisions?.some(decision => decision.status === 'INFERRED'));
  const firstUnavailable = incident.snapshots?.find(snapshot => snapshot.decisions?.some(decision => decision.status === 'UNAVAILABLE'));
  return <section className="panel" data-tour="incident-summary">
    <div className="panel-head"><div><div className="eyebrow">FACTUAL INCIDENT ACCOUNT</div><h3>Incident summary</h3></div><span className="tag info">Dataset replay · simulated faults</span></div>
    <div className="incident-summary-lines">
      <p><strong>Incident detected:</strong> {incident.title}. Recorded category: {CATEGORY_LABELS[incident.category] || label(incident.category)}.</p>
      <p><strong>Observed system response:</strong> {firstInferred ? `an AI-inferred value was recorded at ${firstInferred.timestamp}s` : firstUnavailable ? `an unavailable output was recorded at ${firstUnavailable.timestamp}s` : 'no inference or unavailable output was recorded in the stored samples'}.</p>
      {firstAlert && <p><strong>Operator alert:</strong> {firstAlert.message} ({firstAlert.severity}) at {firstAlert.timestamp}s.</p>}
      {incident.communicationRestorationTimestamp != null && <p><strong>Communication restoration:</strong> recorded at {incident.communicationRestorationTimestamp}s.</p>}
      {incident.confirmedSensorRecoveryTimestamp != null && <p><strong>Observed sensor recovery:</strong> confirmed at {incident.confirmedSensorRecoveryTimestamp}s.</p>}
      {incident.alertResolutionTimestamp != null && <p><strong>Alert resolution:</strong> recorded at {incident.alertResolutionTimestamp}s.</p>}
      {incident.status === 'interrupted' && <p><strong>Recording ended before recovery was confirmed:</strong> {incident.interruptionReason || 'No recovery confirmation was stored.'}</p>}
      <p><strong>Evaluation context:</strong> {metrics.inferred} inferred and {metrics.unavailable} unavailable decisions; these counts describe stored replay samples and do not establish a physical root cause.</p>
    </div>
  </section>;
}

function PrintableReport({incident, metrics, sensors}) {
  return <article className="printable-incident-report">
    <h1>SenseFusion Incident Report</h1>
    <p className="print-report-notice">Industrial dataset replay with simulated faults. This report does not verify a real-world industrial failure.</p>
    <h2>{incident.title}</h2>
    <dl>
      <dt>Incident ID</dt><dd>{incident.id}</dd>
      <dt>Recording session</dt><dd>{incident.sessionId}</dd>
      <dt>Recording cycle</dt><dd>{incident.cycleId}</dd>
      <dt>Category / maximum severity</dt><dd>{CATEGORY_LABELS[incident.category] || label(incident.category)} / {incident.maximumSeverity}</dd>
      <dt>Status</dt><dd>{incident.status}</dd>
      <dt>Simulation timestamps</dt><dd>{incident.startTimestamp}s – {incident.endTimestamp ?? 'incomplete'}s</dd>
      <dt>Duration</dt><dd>{finite(incident.durationSeconds) ? `${incident.durationSeconds}s` : 'N/A'}</dd>
      <dt>Affected sensors</dt><dd>{incident.affectedSensors.map(sensor => sensors.find(item => item.id === sensor)?.label || label(sensor)).join(', ') || 'N/A'}</dd>
      <dt>Communication restoration</dt><dd>{incident.communicationRestorationTimestamp == null ? 'N/A' : `${incident.communicationRestorationTimestamp}s`}</dd>
      <dt>Confirmed sensor recovery</dt><dd>{incident.confirmedSensorRecoveryTimestamp == null ? 'N/A' : `${incident.confirmedSensorRecoveryTimestamp}s`}</dd>
      <dt>Alert resolution</dt><dd>{incident.alertResolutionTimestamp == null ? 'N/A' : `${incident.alertResolutionTimestamp}s`}</dd>
    </dl>
    <h2>Recorded analysis</h2>
    <p>Observed: {metrics.observed}; inferred: {metrics.inferred}; unavailable: {metrics.unavailable}; reconstruction rate: {finite(metrics.reconstructionRate) ? `${format(metrics.reconstructionRate, 1)}%` : 'N/A'} (inferred / inferred plus unavailable).</p>
    <p>Monitoring availability: {finite(metrics.monitoringAvailability) ? `${format(metrics.monitoringAvailability, 1)}%` : 'N/A'} (observed plus inferred / all recorded sensor decisions).</p>
    <p>Average / maximum Python processing latency: {finite(metrics.averageProcessingLatency) ? `${format(metrics.averageProcessingLatency, 2)} ms` : 'N/A'} / {finite(metrics.maximumProcessingLatency) ? `${format(metrics.maximumProcessingLatency, 2)} ms` : 'N/A'}.</p>
    <h2>Recorded alerts and recommendations</h2>
    <ul>{(incident.recordedAlerts || []).map((event, index) => <li key={index}>{event.timestamp}s · {event.severity} · {event.event} · {event.message}</li>)}</ul>
    <ul>{(incident.recommendations || []).map((item, index) => <li key={index}>{item.sensor}: {item.recommendation}</li>)}</ul>
    <h2>Sensor-specific evaluation</h2>
    <table><thead><tr><th>Sensor</th><th>Unit</th><th>MAE</th><th>MAE samples</th><th>Interval coverage</th><th>Coverage samples</th></tr></thead>
      <tbody>{sensors.map(sensor => {
        const values = metrics.sensorMetrics[sensor.id];
        return <tr key={sensor.id}><td>{sensor.label}</td><td>{sensor.unit}</td><td>{finite(values?.mae) ? format(values.mae, 4) : 'N/A'}</td><td>{values?.maeSamples ?? 0}</td><td>{finite(values?.intervalCoverage) ? `${format(values.intervalCoverage, 1)}%` : 'N/A'}</td><td>{values?.intervalSamples ?? 0}</td></tr>;
      })}</tbody>
    </table>
    <h2>Known limitations</h2>
    <p>Predictions and uncertainty are the recorded API output; models are not rerun. Ground truth is included only when present in recorded evaluation fields and was not an inference input. Browser-local records are not a centralized historian and do not synchronize across devices. Recommendations are investigation suggestions, not confirmed diagnoses.</p>
  </article>;
}

export default function IncidentReplay({
  incidents,
  selectedIncident,
  incidentLoading,
  incidentStorageError,
  sensors,
  onOpenIncident,
  onDeleteIncident,
  onReturnToLive,
  onNavigateToDemo,
  onStartPageTour,
  replayIndex,
  setReplayIndex,
  replayPlaying,
  setReplayPlaying,
  replaySpeed,
  setReplaySpeed
}) {
  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sensorFilter, setSensorFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sessionFilter, setSessionFilter] = useState('');
  const [cycleFilter, setCycleFilter] = useState('');
  const [selectedSensor, setSelectedSensor] = useState('');
  const [showTruth, setShowTruth] = useState(false);
  const [exportError, setExportError] = useState('');
  const snapshots = selectedIncident?.snapshots || [];
  const currentIndex = Math.min(replayIndex, Math.max(0, snapshots.length - 1));
  const currentSnapshot = snapshots[currentIndex] || null;
  const timeline = useMemo(() => incidentTimeline(selectedIncident), [selectedIncident]);
  const metrics = useMemo(() => incidentMetrics(selectedIncident), [selectedIncident]);
  const selectedMeta = sensors.find(sensor => sensor.id === selectedSensor) || sensors[0];
  const hasIncidents = incidents.length > 0;

  useEffect(() => {
    if (!selectedIncident) return;
    setReplayIndex(0);
    setReplayPlaying(false);
    setShowTruth(false);
    setSelectedSensor(selectedIncident.affectedSensors?.[0] || sensors[0]?.id || '');
  }, [selectedIncident?.id, setReplayIndex, setReplayPlaying, sensors]);

  useEffect(() => {
    if (!replayPlaying || snapshots.length < 2) return undefined;
    if (currentIndex >= snapshots.length - 1) {
      setReplayPlaying(false);
      return undefined;
    }
    const current = snapshots[currentIndex];
    const next = snapshots[currentIndex + 1];
    const seconds = Math.max(1, next.timestamp - current.timestamp);
    const delay = Math.min(5000, Math.max(120, seconds * 1000 / replaySpeed));
    const timer = window.setTimeout(() => setReplayIndex(index => Math.min(snapshots.length - 1, index + 1)), delay);
    return () => window.clearTimeout(timer);
  }, [replayPlaying, snapshots, currentIndex, replaySpeed, setReplayIndex, setReplayPlaying]);

  const filteredIncidents = incidents.filter(incident => {
    const text = `${incident.id} ${incident.title} ${incident.sessionId} ${incident.affectedSensors.join(' ')}`.toLowerCase();
    return (!search || text.includes(search.toLowerCase()))
      && (!severityFilter || incident.maximumSeverity === severityFilter)
      && (!categoryFilter || incident.category === categoryFilter)
      && (!sensorFilter || incident.affectedSensors.includes(sensorFilter))
      && (!statusFilter || incident.status === statusFilter)
      && (!sessionFilter || incident.sessionId === sessionFilter)
      && (!cycleFilter || String(incident.cycleId) === cycleFilter);
  });
  const sessions = [...new Set(incidents.map(incident => incident.sessionId))];
  const cycles = [...new Set(incidents.map(incident => String(incident.cycleId)))];
  const uniqueSensors = [...new Set(incidents.flatMap(incident => incident.affectedSensors))];
  const summary = {
    total: incidents.length,
    active: incidents.filter(incident => incident.status === 'active').length,
    recovered: incidents.filter(incident => incident.status === 'recovered').length,
    interrupted: incidents.filter(incident => incident.status === 'interrupted').length,
    critical: incidents.filter(incident => incident.maximumSeverity === 'CRITICAL').length
  };
  const recoveredDurations = incidents
    .filter(incident => incident.status === 'recovered' && finite(incident.confirmedSensorRecoveryTimestamp))
    .map(incident => incident.confirmedSensorRecoveryTimestamp - incident.startTimestamp)
    .filter(finite);
  const averageRecovery = recoveredDurations.length
    ? recoveredDurations.reduce((total, duration) => total + duration, 0) / recoveredDurations.length
    : null;

  const jumpToEvent = direction => {
    const candidates = timeline.filter(event => direction > 0
      ? event.index > currentIndex
      : event.index < currentIndex);
    const target = direction > 0 ? candidates[0] : candidates.at(-1);
    if (target) setReplayIndex(target.index);
  };
  const play = () => {
    if (!snapshots.length) return;
    if (currentIndex >= snapshots.length - 1) setReplayIndex(0);
    setReplayPlaying(true);
  };
  const exportAction = action => {
    setExportError('');
    try {
      action(selectedIncident);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Incident export failed.');
    }
  };

  return <div className="incident-page">
    {incidentStorageError && <div role="alert" className="error incident-storage-error"><strong>Incident recording:</strong> {incidentStorageError}</div>}
    {exportError && <div role="alert" className="error"><strong>Export failed:</strong> {exportError}</div>}
    {incidentLoading && !selectedIncident && <div className="empty" role="status">Loading stored incident…</div>}
    {!selectedIncident ? <>
      <section className="incident-heading">
        <div><div className="eyebrow">BROWSER-LOCAL FLIGHT RECORDER</div><h2>Incident Replay &amp; Analysis</h2><p>Investigate recorded sensor and communication symptoms without changing live monitoring.</p></div>
        <div className="incident-heading-actions">
          <button onClick={onStartPageTour}>Take Incident Tour</button>
          <button className="text-button" onClick={onNavigateToDemo}>Open Demo Center →</button>
        </div>
      </section>
      <section className="incident-summary-cards" data-tour="incident-summary-cards">
        <MetricCard label="Total recorded" value={summary.total} note="Stored in this browser"/>
        <MetricCard label="Active" value={summary.active} note="Abnormal conditions still tracked" tone={summary.active ? 'warn' : ''}/>
        <MetricCard label="Recovered" value={summary.recovered} note="Required recovery was confirmed" tone="good"/>
        <MetricCard label="Interrupted" value={summary.interrupted} note="Recording ended before confirmation"/>
        <MetricCard label="Critical" value={summary.critical} note="Reached a critical operator alert" tone={summary.critical ? 'bad' : ''}/>
        <MetricCard label="Avg. confirmed recovery" value={finite(averageRecovery) ? `${format(averageRecovery, 1)}s` : 'N/A'} note={`${recoveredDurations.length} valid recovery record(s)`}/>
      </section>
      <section className="panel incident-history-panel" data-tour="incident-history-table">
        <div className="panel-head"><div><div className="eyebrow">SEARCHABLE HISTORY</div><h3>Recorded incidents</h3></div><span className="tag info">{filteredIncidents.length} shown / {incidents.length} total</span></div>
        <div className="incident-filters" data-tour="incident-filters">
          <label>Search<input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="ID, sensor, session…"/></label>
          <label>Severity<select value={severityFilter} onChange={event => setSeverityFilter(event.target.value)}><option value="">All</option><option>CRITICAL</option><option>WARNING</option><option>INFO</option></select></label>
          <label>Category<select value={categoryFilter} onChange={event => setCategoryFilter(event.target.value)}><option value="">All categories</option>{Object.entries(CATEGORY_LABELS).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
          <label>Sensor<select value={sensorFilter} onChange={event => setSensorFilter(event.target.value)}><option value="">All sensors</option>{uniqueSensors.map(sensor => <option key={sensor} value={sensor}>{label(sensor)}</option>)}</select></label>
          <label>Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">All</option><option value="active">Active</option><option value="recovered">Recovered</option><option value="interrupted">Interrupted</option></select></label>
          <label>Recording session<select value={sessionFilter} onChange={event => setSessionFilter(event.target.value)}><option value="">All sessions</option>{sessions.map(session => <option key={session} value={session}>{session}</option>)}</select></label>
          <label>Cycle<select value={cycleFilter} onChange={event => setCycleFilter(event.target.value)}><option value="">All cycles</option>{cycles.map(cycle => <option key={cycle} value={cycle}>{cycle}</option>)}</select></label>
        </div>
        {incidents.length ? <div className="table-wrap">
          <table className="incident-table">
            <thead><tr><th>Incident ID</th><th>Incident type</th><th>Affected sensors</th><th>Maximum severity</th><th>Started</th><th>Duration</th><th>Recovery status</th><th><span data-tour="incident-view">View Incident</span> / <span data-tour="incident-delete">Delete</span></th></tr></thead>
            <tbody>{filteredIncidents.map(incident => <tr key={incident.id}>
              <td title={incident.id}>{incident.id.slice(0, 26)}</td>
              <td>{CATEGORY_LABELS[incident.category] || label(incident.category)}</td>
              <td>{incident.affectedSensors.map(label).join(', ') || 'N/A'}</td>
              <td><span className={`tag ${severityTone(incident.maximumSeverity)}`}>{incident.maximumSeverity}</span></td>
              <td>{new Date(incident.startedAt).toLocaleString()}</td>
              <td>{finite(incident.durationSeconds) ? `${incident.durationSeconds}s` : 'In progress'}</td>
              <td><span className={`tag ${incident.status === 'recovered' ? 'good' : incident.status === 'active' ? 'warn' : 'muted'}`}>{label(incident.status)}</span></td>
              <td className="incident-row-actions">
                <button onClick={() => onOpenIncident(incident.id)}>View Incident</button>
                <button className="danger-button" onClick={() => onDeleteIncident(incident.id)}>Delete</button>
              </td>
            </tr>)}</tbody>
          </table>
          {!filteredIncidents.length && <div className="empty">No recorded incidents match these filters. Clear filters or search terms to see the full history.</div>}
        </div> : <div className="incident-empty-state" data-tour="incident-empty-state">
          <div className="incident-empty-icon">◷</div>
          <h3>No incidents recorded yet</h3>
          <p>Incidents appear automatically when qualifying abnormal conditions persist in real simulation responses. Transient warnings are grouped or ignored; no sample incident is fabricated.</p>
          <p className="small">The recorder keeps up to five preceding samples, then stores actual API snapshots during the incident and recovery. Storage stays in this browser.</p>
          <button onClick={onNavigateToDemo}>Open Demo Center</button>
        </div>}
        {!hasIncidents && <p className="incident-retention-note">Browser-local history is not a centralized industrial historian and does not synchronize across devices.</p>}
      </section>
    </> : <>
      <section className="historical-mode-banner" data-tour="historical-mode">
        <div><span className="tag info">HISTORICAL MODE — RECORDED DATA</span><strong>{selectedIncident.title}</strong><small>This view never represents the current machine state. Top-bar replay controls still control live monitoring only.</small></div>
        <button data-tour="incident-return-live" onClick={onReturnToLive}>Return to Live Monitoring</button>
      </section>
      {incidentLoading && <div className="empty">Loading stored incident snapshots…</div>}
      <section className="incident-detail-heading">
        <div><div className="eyebrow">INCIDENT INVESTIGATION</div><h2>{selectedIncident.title}</h2><p>{CATEGORY_LABELS[selectedIncident.category] || label(selectedIncident.category)} · {selectedIncident.affectedSensors.map(label).join(', ') || 'No sensor recorded'} · Cycle {selectedIncident.cycleId}</p></div>
        <div className="incident-heading-actions"><span className={`tag ${severityTone(selectedIncident.maximumSeverity)}`}>{selectedIncident.maximumSeverity}</span><button onClick={onStartPageTour}>Restart Incident Tour</button></div>
      </section>
      <section className="incident-replay-controls panel" data-tour="incident-replay-controls">
        <div className="incident-replay-buttons">
          <button onClick={() => setReplayIndex(0)} disabled={!snapshots.length}>Restart replay</button>
          <button onClick={() => setReplayIndex(index => Math.max(0, index - 1))} disabled={currentIndex <= 0}>Previous snapshot</button>
          {replayPlaying ? <button className="primary" onClick={() => setReplayPlaying(false)}>Pause</button> : <button className="primary" onClick={play} disabled={!snapshots.length}>Play</button>}
          <button onClick={() => setReplayIndex(index => Math.min(snapshots.length - 1, index + 1))} disabled={!snapshots.length || currentIndex >= snapshots.length - 1}>Next snapshot</button>
          <button onClick={() => jumpToEvent(-1)} disabled={!timeline.some(event => event.index < currentIndex)}>Previous event</button>
          <button onClick={() => jumpToEvent(1)} disabled={!timeline.some(event => event.index > currentIndex)}>Next event</button>
          <label>Speed<select value={replaySpeed} onChange={event => setReplaySpeed(Number(event.target.value))}><option value={0.5}>0.5×</option><option value={1}>1×</option><option value={2}>2×</option><option value={4}>4×</option></select></label>
        </div>
        <div className="incident-replay-slider"><input aria-label="Historical snapshot position" type="range" min="0" max={Math.max(0, snapshots.length - 1)} value={currentIndex} disabled={!snapshots.length} onChange={event => setReplayIndex(Number(event.target.value))}/><span>Sample {snapshots.length ? currentIndex + 1 : 0} / {snapshots.length}</span></div>
        <div className="incident-replay-time"><span>Recorded time: <strong>{currentSnapshot ? `${currentSnapshot.timestamp}s` : 'N/A'}</strong></span><span>Total recorded duration: <strong>{snapshots.length > 1 ? `${snapshots.at(-1).timestamp - snapshots[0].timestamp}s` : 'N/A'}</strong></span><span>Recording status: <strong>{label(selectedIncident.status)}</strong></span></div>
      </section>
      <section className="panel incident-timeline" data-tour="incident-timeline">
        <div className="panel-head"><div><div className="eyebrow">EVENT-ALIGNED NAVIGATION</div><h3>Incident timeline</h3></div><span className="small">Select a marker to jump to its stored snapshot.</span></div>
        {snapshots.length ? <div className="timeline-track" aria-label="Recorded incident timeline">
          <div className="timeline-base"/>
          {timeline.map(event => {
            const position = snapshots.length > 1 ? 100 * event.index / (snapshots.length - 1) : 0;
            const tone = event.kind === 'recovery' || event.kind === 'calibration' ? 'info' : event.kind === 'alert' ? severityTone(event.severity) : event.kind === 'measurement' ? statusTone(event.severity) : event.kind === 'gap' ? 'muted' : 'warn';
            return <button key={event.id} className={`timeline-marker ${tone}`} style={{left:`${position}%`}} onClick={() => setReplayIndex(event.index)} aria-label={`${event.timestamp}s: ${event.label}`} title={`${event.timestamp}s · ${event.label}`}/>;
          })}
          <div className="timeline-gaps">{snapshots.slice(1).map((snapshot, index) => snapshot.timestamp - snapshots[index].timestamp > 1
            ? <span key={snapshot.timestamp} style={{left:`${100 * (index + 0.5) / Math.max(1, snapshots.length - 1)}%`}} title="Samples missing from this recording">Recording gap</span>
            : null
          )}</div>
        </div> : <div className="empty">No snapshots are available for this incident.</div>}
        <div className="incident-event-legend"><span><i className="dot good-bg"/>Observed</span><span><i className="dot warn-bg"/>Inference / warning</span><span><i className="dot bad-bg"/>Unavailable / critical alert</span><span><i className="dot info-bg"/>Recovery / information</span><span><i className="dot muted-bg"/>Gap / unknown</span></div>
      </section>
      {currentSnapshot && <>
        <section className="panel historical-measurements" data-tour="historical-sensor-measurements">
          <div className="panel-head"><div><div className="eyebrow">STORED API DECISIONS · {currentSnapshot.timestamp}s</div><h3>Historical sensor measurements</h3></div><span className="tag info">Not live values</span></div>
          <SensorStatusCards incident={selectedIncident} snapshot={currentSnapshot} sensors={sensors} selectedSensor={selectedMeta?.id} onSelect={setSelectedSensor}/>
          {selectedMeta && <><div className="historical-chart-heading"><h4>{selectedMeta.label} historical trace</h4><span className="small">Prediction intervals and evaluation truth appear only when recorded.</span></div><HistoricalChart incident={selectedIncident} sensor={selectedMeta} showTruth={showTruth} onShowTruth={setShowTruth}/></>}
          <div className="historical-decision-details">
            {(() => {
              const decision = currentSnapshot.decisions?.find(item => item.sensor === selectedMeta?.id);
              const evaluation = currentSnapshot.evaluation?.find(item => item.sensor === selectedMeta?.id);
              return <>
                <MetricCard label="Recorded output" value={finite(decision?.value) ? `${format(decision.value, 4)} ${selectedMeta?.unit || ''}` : 'N/A'} note={decision?.status || 'No decision'} tone={statusTone(decision?.status)}/>
                <MetricCard label="Prediction interval" value={decision?.status === 'INFERRED' && finite(decision.lower_bound) && finite(decision.upper_bound) ? `${format(decision.lower_bound, 4)} – ${format(decision.upper_bound, 4)}` : 'N/A'} note="Empirical; not guaranteed" tone="warn"/>
                <MetricCard label="Reliability / support" value={finite(decision?.reliability) ? `${decision.reliability}/100` : 'N/A'} note={`${decision?.supporting_sensors?.length || 0} supporting sensor(s)`}/>
                <MetricCard label="Model / quality flag" value={decision?.model_type || 'N/A'} note={decision?.quality_flag || 'No quality flag recorded'}/>
                <MetricCard label="Recorded evaluation truth" value={finite(evaluation?.actual) ? `${format(evaluation.actual, 4)} ${selectedMeta?.unit || ''}` : 'N/A'} note="Evaluation-only; never used as an inference input"/>
              </>;
            })()}
          </div>
        </section>
        <HistoricalFusion snapshot={currentSnapshot} sensors={sensors} selectedSensor={selectedMeta?.id}/>
        <HistoricalNetwork snapshot={currentSnapshot} sensors={sensors}/>
      </>}
      <AlertHistory incident={selectedIncident} timeline={timeline} onJump={setReplayIndex}/>
      <section className="panel incident-analysis" data-tour="incident-analysis-metrics">
        <div className="panel-head"><div><div className="eyebrow">RECORDED-SAMPLE ANALYSIS</div><h3>Incident metrics</h3></div><span className="tag info">N/A when data or denominator is unavailable</span></div>
        <div className="incident-metric-grid">
          <MetricCard label="Affected sensors" value={metrics.affectedSensorCount} note="Unique sensor IDs in recorded symptoms"/>
          <MetricCard label="Missing / rejected" value={metrics.missingOrRejected} note="Inferred plus unavailable decisions"/>
          <MetricCard label="Observed / inferred / unavailable" value={`${metrics.observed} / ${metrics.inferred} / ${metrics.unavailable}`} note={`${metrics.monitoringDenominator} total sensor decisions`}/>
          <MetricCard label="Reconstruction rate" value={finite(metrics.reconstructionRate) ? `${format(metrics.reconstructionRate, 1)}%` : 'N/A'} note={`${metrics.inferred} inferred / ${metrics.reconstructionDenominator} inferred + unavailable`}/>
          <MetricCard label="Monitoring availability" value={finite(metrics.monitoringAvailability) ? `${format(metrics.monitoringAvailability, 1)}%` : 'N/A'} note={`${metrics.observed + metrics.inferred} observed or inferred / ${metrics.monitoringDenominator} decisions`}/>
          <MetricCard label="Confirmed sensor recovery" value={finite(metrics.confirmedRecoveryDuration) ? `${metrics.confirmedRecoveryDuration}s` : 'N/A'} note="Confirmed observed readings minus incident start"/>
          <MetricCard label="Communication restoration" value={finite(metrics.communicationRestorationDuration) ? `${metrics.communicationRestorationDuration}s` : 'N/A'} note="First restored-link timestamp minus incident start"/>
          <MetricCard label="Alert resolution" value={finite(metrics.alertResolutionDuration) ? `${metrics.alertResolutionDuration}s` : 'N/A'} note="Recorded resolution timestamp minus incident start"/>
          <MetricCard label="Average / maximum processing latency" value={finite(metrics.averageProcessingLatency) ? `${format(metrics.averageProcessingLatency, 2)} / ${format(metrics.maximumProcessingLatency, 2)} ms` : 'N/A'} note="Python processing from stored snapshots"/>
        </div>
        <p className="small">Reconstruction rate denominator is inferred + unavailable decisions (eligible missing/rejected outputs). Monitoring availability denominator is all recorded sensor decisions. MAE and interval coverage are calculated per sensor and never combined across physical units.</p>
        <div className="table-wrap"><table className="incident-table"><thead><tr><th>Sensor</th><th>Unit</th><th>Inferred MAE</th><th>MAE samples</th><th>Prediction interval coverage</th><th>Evaluated intervals</th></tr></thead>
          <tbody>{sensors.map(sensor => {
            const value = metrics.sensorMetrics[sensor.id];
            return <tr key={sensor.id}><td>{sensor.label}</td><td>{sensor.unit}</td><td>{finite(value?.mae) ? format(value.mae, 4) : 'N/A'}</td><td>{value?.maeSamples ?? 0}</td><td>{finite(value?.intervalCoverage) ? `${format(value.intervalCoverage, 1)}%` : 'N/A'}</td><td>{value?.intervalSamples ?? 0}</td></tr>;
          })}</tbody>
        </table></div>
      </section>
      <IncidentSummary incident={selectedIncident} metrics={metrics}/>
      <section className="panel incident-export" data-tour="incident-export">
        <div><div className="eyebrow">SHARE RECORDED EVIDENCE</div><h3>Export incident report</h3><p className="small">Exports contain recorded dataset replay and simulated conditions; they are not verified real-world failure reports.</p></div>
        <div className="incident-export-actions">
          <button onClick={() => exportAction(exportIncidentJson)}>Download JSON</button>
          <button onClick={() => exportAction(exportIncidentCsv)}>Download CSV</button>
          <button onClick={() => window.print()}>Print / Save as PDF</button>
        </div>
      </section>
      <PrintableReport incident={selectedIncident} metrics={metrics} sensors={sensors}/>
    </>}
  </div>;
}
