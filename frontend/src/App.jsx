import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import IncidentReplay from './pages/IncidentReplay.jsx';
import {IncidentRecorder, createRecordingSessionId} from './services/incidentRecorder.js';
import {deleteIncident as deleteStoredIncident, getIncident as getStoredIncident, listIncidents} from './services/incidentStorage.js';

const API = (
  import.meta.env.VITE_API_URL ??
  (import.meta.env.PROD ? '' : 'http://127.0.0.1:8000')
).replace(/\/$/, '');
const LEARNING_PROGRESS_KEY = 'sensefusion-learning-complete';
const finite = n => typeof n === 'number' && Number.isFinite(n);
const fmt = (n, digits=2) => finite(n) ? n.toFixed(digits) : '—';
const tone = s => s === 'OBSERVED' ? 'good' : s === 'INFERRED' ? 'warn' : s === 'UNAVAILABLE' ? 'bad' : 'muted';
const statusLabel = s => s === 'INFERRED' ? 'AI INFERRED' : s || 'AWAITING DATA';
const priority = {CRITICAL:0, WARNING:1, INFO:2};
const initialNet = {drop_rate:0, latency_ms:50, jitter_ms:10, duplicate_rate:0};
function readLearningProgress() {
  try {
    return {complete:localStorage.getItem(LEARNING_PROGRESS_KEY)==='true',error:''};
  } catch (error) {
    return {complete:false,error:`Learning progress could not be read from this browser: ${error.message}`};
  }
}
const PAGES = [
  {id:'overview', label:'System Overview', short:'Overview', icon:'overview', description:'A concise view of live health, monitoring coverage and critical conditions.'},
  {id:'sensors', label:'Sensor Intelligence', short:'Sensors', icon:'sensors', description:'Inspect sensor decisions, reconstruction evidence, uncertainty and controls.'},
  {id:'network', label:'Network Health', short:'Network', icon:'network', description:'Review simulated communication health, delivery telemetry and link controls.'},
  {id:'operator', label:'Operator Intelligence', short:'Operator', icon:'operator', description:'Prioritize active alerts, maintenance guidance and recovery history.'},
  {id:'incidents', label:'Incident Replay & Analysis', short:'Incidents', icon:'incidents', description:'Investigate persistent, recorded sensor and communication incidents without changing live replay.'},
  {id:'analytics', label:'Performance Analytics', short:'Analytics', icon:'analytics', description:'Compare offline validation results with live replay evaluation metrics.'},
  {id:'demo', label:'Demo Center', short:'Demo Center', icon:'demo', description:'Present the guided failure-and-recovery scenario with live system evidence.'}
];
const LEARN_CONCEPTS = [
  {title:'Why sensors go missing',body:'Industrial equipment is watched by sensors. A sensor or its network link can stop delivering readings, leaving an operator with an incomplete picture.',term:'A missing reading is a gap in the stream, not proof that the machine itself has failed.'},
  {title:'Observed, inferred and unavailable',body:'Observed means a value arrived from the sensor. Inferred means SenseFusion estimated a missing value. Unavailable means it did not have enough trustworthy evidence to estimate.',term:'An estimate is useful, but it is never displayed as a verified observation.'},
  {title:'Reliability and uncertainty',body:'Reliability describes how much the system trusts a sensor. An uncertainty interval shows a range around an estimate; wider ranges mean less precision.',term:'Intervals are empirical guides, not guarantees.'},
  {title:'Adaptive sensor fusion',body:'When a sensor is missing, SenseFusion can combine other eligible sensor signals to estimate it. The supporting-sensor map shows which inputs were actually used.',term:'An inferred value is not recycled as an observed input.'},
  {title:'Network health and latency',body:'Packet loss, transmission delay and jitter describe simulated communication. Python processing latency measures the backend calculation and is a separate quantity.',term:'This dashboard replays recorded data with simulated network conditions; it is not connected to physical plant hardware.'},
  {title:'Alerts, recovery and evaluation',body:'Alerts and recovery events come from the live simulation. Recommendations suggest troubleshooting steps, not confirmed causes. Offline benchmarks and live replay metrics are reported separately.',term:'The guided demo replays a fixed sequence; its measurements and decisions still come from the API.'},
  {title:'Understanding Incident Replay',body:'Imagine a factory sensor stops working while the operator is away. When they return, everything may look normal again. Incident Replay is like a flight recorder: it stores what SenseFusion saw, how it responded and when recovery was reported.',term:'Choose an incident to move through its recorded samples. Estimates and uncertainty are saved as they were reported; recorded evaluation truth was not available to the model. Reports support investigation, but do not prove a physical root cause.'},
  {title:'Following information through SenseFusion',body:'Measurements travel from sensors through a simulated network. The system checks reliability, then either reports an observed value, reconstructs a missing value from supporting sensors or marks it unavailable.',term:'The live flow diagram shows the API-reported state of each stage; it does not invent a sensor reading.'},
  {title:'Presenting SenseFusion',body:'Presentation Mode arranges the existing replay, sensor cards, reconstruction graph, fusion evidence and alerts for an audience. It uses the same live state as the rest of the dashboard.',term:'Entering or leaving presentation changes only the layout. Start the guided demonstration only when you choose to run its existing reset-and-replay sequence.'}
];
const PRODUCT_TOUR = [
  {page:'overview',target:'api-status',title:'API connection',what:'This indicator reports whether the dashboard can reach the SenseFusion API.',why:'Live sensor values and controls depend on that connection.',how:'Check for “API ONLINE” before starting a replay; reconnect using the error banner if a request fails.'},
  {page:'overview',target:'simulation-mode',title:'Simulation mode',what:'This label reminds you that the dashboard is replaying recorded data with simulated conditions.',why:'It distinguishes this research prototype from live industrial hardware.',how:'Use it as context when interpreting every reading and network metric.'},
  {page:'overview',target:'learning-entry',title:'Guided learning',what:'This sidebar option opens the separate beginner-friendly concepts stage.',why:'It explains terms before you explore the detailed controls.',how:'Choose Learn the Concepts whenever you want to review the lessons; it does not affect replay.'},
  {page:'overview',target:'sidebar-collapse',title:'Compact sidebar',what:'This button switches the navigation between full labels and a compact icon rail.',why:'It leaves more room for monitoring panels on smaller workspaces.',how:'Use the arrow to collapse or expand the sidebar. The tour will not change your layout.'},
  {page:'overview',target:'system-health',title:'System health',what:'A concise status based on the latest replay output and active alerts.',why:'It helps you see whether the system is operating, degraded or needs attention.',how:'Read it with the sensor counts and alert summary; it does not replace an operator assessment.'},
  {page:'overview',target:'overview-sensors',title:'Live sensor cards',what:'Each card shows the latest value, decision status and reliability for one sensor.',why:'You can spot observed, inferred and unavailable readings at a glance.',how:'Select a card to open that sensor’s intelligence view. Inferred values are estimates, not observations.'},
  {page:'overview',target:'replay-controls',title:'Replay controls',what:'Start or pause the stream, request one step, or reset the selected recording.',why:'They let you inspect the same recorded sequence at your own pace.',how:'Use Start/Pause for continuous replay and Step +1 for a single sample. Reset changes the simulation, so this tour will not press it.'},
  {page:'overview',target:'replay-position',title:'Replay position',what:'This counter shows the current sample position within the recording cycle.',why:'It helps correlate sensor readings, alerts and events to the same moment.',how:'Watch it advance during replay; the tour will not start or step the stream.'},
  {page:'overview',target:'cycle-selection',title:'Recording cycle',what:'This selector chooses which recorded cycle is used on the next reset or demo start.',why:'Different cycles contain different measurement histories.',how:'Choose a cycle while replay is paused; the current cycle changes when you reset or launch the demo.'},
  {page:'overview',target:'monitoring-availability',title:'Monitoring availability',what:'This count combines observed and inferred outputs from the latest sample.',why:'It shows how many sensor outputs are available without implying that estimates are verified.',how:'Compare the count with Observed, AI inferred and Unavailable beside it.'},
  {page:'overview',target:'unavailable-count',title:'Intelligent abstention',what:'Unavailable means the system did not return a value when it lacked enough trustworthy evidence.',why:'Abstaining avoids presenting an unsupported estimate as reliable.',how:'Compare this count with observed and inferred outputs; unavailable is not the same as a confirmed machine fault.'},
  {page:'overview',target:'overview-live-graph',title:'Compact live graph',what:'This small graph previews the selected sensor’s recent replay history.',why:'It gives the overview page a quick visual trend without replacing the detailed view.',how:'Open Sensor Intelligence for the full graph, uncertainty band and evaluation options.'},
  {page:'overview',target:'overview-quick-access',title:'Quick access',what:'These shortcuts open the five other monitoring workspaces.',why:'They make common page changes quick without using the sidebar.',how:'Choose a workspace shortcut; the shared replay state continues across pages.'},
  {page:'overview',target:'live-system-visualization',title:'Live information flow',what:'This diagram follows sensor measurements through communication, reliability checks, fusion and monitoring output.',why:'It shows where a missing or degraded reading changes how the system responds.',how:'Select a sensor to inspect its current route. Colors and labels separately describe measurement status and network delivery.'},
  {page:'overview',target:'system-explanation',title:'Current system explanation',what:'This short summary is assembled from the latest API decisions, alerts and recovery events.',why:'It gives operators and judges a quick explanation without inventing a root cause.',how:'Read it with the sensor and network evidence; it updates only when live samples change.'},
  {page:'overview',target:'critical-alerts',title:'Critical alerts',what:'The global indicator summarizes whether a critical alert is active.',why:'It keeps urgent operator information visible while you move between pages.',how:'Select it to open Operator Intelligence and review the reported alert details.'},
  {page:'overview',target:'presentation-mode',title:'Presentation Mode',what:'This control opens a presentation-friendly view of the existing live simulation.',why:'It brings sensor outputs, the current response, fusion evidence and alerts together for an audience.',how:'Enter or exit the layout without resetting replay. Start the guided demo only when you want to run its existing sequence.'},
  {page:'overview',target:'presentation-stage',title:'Presentation stage and progress',what:'The stage and progress bar follow the current demo sample when automation is running.',why:'They help the presenter explain what is happening and what comes next.',how:'When no demo is running, the view identifies the current replay as manual instead of pretending a demo stage is active.',requiresPresentation:true},
  {page:'overview',target:'presentation-health',title:'Presentation system health',what:'This prominent status reflects the same health and alert state as System Overview.',why:'An audience can see the current condition without reading secondary telemetry.',how:'Use it with the live explanation; it is not a safety certification.',requiresPresentation:true},
  {page:'overview',target:'presentation-sensors',title:'Presentation sensor cards',what:'These larger cards show all five live measurement decisions, reliability and network delivery.',why:'They make observed, AI-inferred and unavailable values readable on a projector.',how:'Choose a sensor card to update the live graph and comparison without advancing replay.',requiresPresentation:true},
  {page:'overview',target:'presentation-reconstruction',title:'Presentation reconstruction graph',what:'This graph plots the selected sensor’s actual replay history and any reported interval.',why:'It makes estimates and uncertainty visible instead of hiding them in a table.',how:'Use the controls to pause or step only when you choose; the tour will not operate replay.',requiresPresentation:true},
  {page:'overview',target:'presentation-fusion',title:'Presentation fusion evidence',what:'Highlighted connections come from the selected output’s reported supporting_sensors.',why:'The diagram explains which inputs contributed to a reconstruction.',how:'Follow only the highlighted supports. No connection is shown as evidence unless the API reports it.',requiresPresentation:true},
  {page:'overview',target:'presentation-comparison',title:'Presentation comparison',what:'This panel compares raw sensor availability with observed or inferred SenseFusion outputs.',why:'It explains the difference between receiving a packet and providing a usable output.',how:'Read the labels with the values; an inferred result is not verified accuracy.',requiresPresentation:true},
  {page:'overview',target:'presentation-alerts',title:'Presentation operator alert',what:'The most important active system alert is shown alongside other alerts.',why:'The audience sees urgent conditions without losing access to sensor-specific details.',how:'Review the severity and recommendation as troubleshooting guidance, not a confirmed diagnosis.',requiresPresentation:true},
  {page:'overview',target:'presentation-controls',title:'Presentation replay controls',what:'These controls reuse the existing start/pause, step, reset and guided-demo actions.',why:'A presenter can guide the audience through the same shared simulation.',how:'Run the demo or reset only when you intend to change the simulation. Entering presentation does neither.',requiresPresentation:true},
  {page:'overview',target:'presentation-fullscreen',title:'Fullscreen control',what:'This button requests browser fullscreen for the presentation layout.',why:'Fullscreen removes browser chrome where the browser allows it.',how:'Choose Enter Fullscreen. If unsupported or denied, Presentation Mode remains available in the normal window.',requiresPresentation:true},
  {page:'overview',target:'presentation-exit',title:'Exit Presentation Mode',what:'This control returns to the regular dashboard layout.',why:'The same live and historical state remains available after the presentation.',how:'Exit the layout at any time; this does not pause, reset or clear replay.',requiresPresentation:true},
  {page:'overview',target:'presentation-technical-details',title:'Optional technical details',what:'Expandable details expose live evaluation and event context without crowding the main presentation.',why:'Judges can explore technical evidence when they want more depth.',how:'Expand the section to inspect it. The content is still sourced from the current API response.',requiresPresentation:true},
  {page:'sensors',target:'sensor-selection',title:'Sensor selection',what:'This selector and the sensor cards choose which sensor’s evidence is shown.',why:'Every sensor can have different reliability, reconstruction and history.',how:'Choose a sensor to update its graph, fusion map and controls; touring does not change your selection.'},
  {page:'sensors',target:'sensor-reliability',title:'Sensor reliability',what:'Reliability is the score reported for the selected sensor decision.',why:'It helps explain whether a value is trusted or suitable as supporting evidence.',how:'Compare the score with the status and support eligibility; do not treat it as a probability.'},
  {page:'sensors',target:'measurement-graph',title:'Measurement history',what:'The graph plots the selected sensor’s observed and inferred values over replay time.',why:'A history makes changes and recovery easier to inspect than a single reading.',how:'Use the global replay controls to add samples. This tour does not start or step the simulation.'},
  {page:'sensors',target:'uncertainty-interval',title:'Prediction interval',what:'When a value is inferred, the lower and upper bounds show its reported interval.',why:'The interval communicates uncertainty instead of presenting an estimate as exact.',how:'Compare it with the graph’s amber band; intervals are empirical, not guaranteed.'},
  {page:'sensors',target:'reconstruction-model',title:'Reconstruction model',what:'This field names the model or quality flag reported for the selected sensor decision.',why:'It provides context for how the current estimate was produced.',how:'Read it with the observed/inferred status and the supporting-sensor map.'},
  {page:'sensors',target:'supporting-sensors',title:'Supporting sensors',what:'These labels identify the sensor modalities used for the current reconstruction.',why:'They make the evidence behind an inferred value visible.',how:'Read them together with the live fusion map; no support listed means none was reported for that decision.'},
  {page:'sensors',target:'adaptive-fusion',title:'Adaptive fusion map',what:'This diagram shows the live model route from eligible inputs through the fusion engine to the selected sensor.',why:'It distinguishes actual reconstruction inputs from signals that were merely available.',how:'Follow the highlighted paths. The diagram updates with API decisions and is not changed by the tour.'},
  {page:'sensors',target:'ground-truth',title:'Ground-truth comparison',what:'This toggle overlays recorded evaluation truth and enables error and coverage summaries.',why:'It helps evaluate predictions without feeding the truth into the model.',how:'Turn it on when reviewing a replay; the tour leaves its setting unchanged.'},
  {page:'sensors',target:'fault-injection',title:'Sensor fault controls',what:'These controls can apply a missing, noisy, frozen or biased sensor fault.',why:'They support controlled resilience testing in the simulation.',how:'Choose a fault and press Inject only when you intend to change the simulation. The tour will not activate it.'},
  {page:'sensors',target:'sensor-restoration',title:'Sensor restoration',what:'These actions restore one sensor or all measurement streams.',why:'Restoration lets you check how the system reports recovery.',how:'Use Restore sensor for the selected sensor. No restore action is triggered during this tour.'},
  {page:'sensors',target:'recalibration',title:'Recalibration information',what:'This area reports accepted calibration updates and the selected output’s bias correction.',why:'It helps operators see when adaptation has updated a live estimate.',how:'Review the latest sample details; benchmark recalibration results are on Performance Analytics.'},
  {page:'network',target:'network-packet-loss',title:'Packet loss setting',what:'This slider sets the simulated packet-drop rate for the selected sensor link.',why:'Lost packets can make sensor readings late or unavailable.',how:'Adjust it and choose Apply network only when you intend to change the simulation.'},
  {page:'network',target:'network-topology',title:'Live network topology',what:'This diagram shows the virtual gateway and the communication status of each sensor link.',why:'It helps distinguish a single-link problem from broader network degradation.',how:'Select a sensor link to inspect its settings; the tour will not change the selection.'},
  {page:'network',target:'network-latency',title:'Transmission latency',what:'Mean delay is simulated network delivery timing for this link.',why:'It is distinct from Python processing latency, which measures backend computation.',how:'Read it with the link table; this tour does not apply a new setting.'},
  {page:'network',target:'network-jitter',title:'Jitter',what:'Jitter is the configured variation in simulated packet delay.',why:'Uneven arrival times can affect whether a sample meets its delivery deadline.',how:'Use the slider and Apply network only for an intentional test.'},
  {page:'network',target:'network-duplicates',title:'Duplicate probability',what:'This setting controls the simulated chance of duplicate packets.',why:'Duplicate and out-of-order counts help explain delivery quality.',how:'Review the table before changing the setting; the tour will not apply it.'},
  {page:'network',target:'network-telemetry',title:'Network telemetry',what:'The table lists per-sensor packet status, delivery, delay, jitter and staleness.',why:'It separates communication problems from measurement or model decisions.',how:'Select a row to inspect that sensor’s link settings. Latency here is simulated.'},
  {page:'network',target:'network-link-actions',title:'Link controls',what:'Apply network saves the selected link settings; Restore link restores that link.',why:'Per-sensor controls let you test or recover one connection at a time.',how:'Use these only when you intend to change network simulation state.'},
  {page:'network',target:'gateway-controls',title:'Gateway outage',what:'These controls simulate a complete gateway outage or restore all network links.',why:'A gateway outage tests whether the system abstains when every stream is lost.',how:'Choose an outage or restoration action only for a deliberate test; nothing is activated by this tour.'},
  {page:'operator',target:'active-alerts',title:'Active alerts',what:'This queue shows current API-reported critical, warning and informational alerts.',why:'It helps operators prioritize current conditions.',how:'Read each message and its associated sensor; system-wide alerts are prioritized without hiding sensor details.'},
  {page:'operator',target:'alert-severity',title:'Severity levels',what:'Critical, warning and informational labels show the reported urgency.',why:'Consistent colors help you scan alerts quickly.',how:'Use severity as a prioritization aid, then review the alert text and event history.'},
  {page:'operator',target:'maintenance-guidance',title:'Maintenance recommendations',what:'Recommendations offer possible troubleshooting steps.',why:'They can guide investigation when a sensor or link is degraded.',how:'Treat them as suggestions, not confirmed root-cause diagnoses or safety authorization.'},
  {page:'operator',target:'event-history',title:'Event history',what:'The audit trail lists alert, escalation, resolution and recovery events reported by the replay.',why:'It shows how conditions changed over time.',how:'Use the timestamps and event labels to follow the sequence; the tour does not add events.'},
  {page:'operator',target:'recovery-tracking',title:'Recovery tracking',what:'Recovery events appear here when the API confirms restoration or resolution.',why:'A restored control setting alone does not prove that the system reported recovery.',how:'Look for the recovery event and its timestamp after an intentional restoration test.'},
  {page:'incidents',target:'incident-nav',title:'Incident Replay navigation',what:'This sidebar page opens the browser-local flight recorder history.',why:'It lets operators investigate prior sensor and communication symptoms after returning to live monitoring.',how:'Choose Incident Replay & Analysis to search stored incidents. Opening it does not change the live simulation.'},
  {page:'incidents',target:'incident-summary-cards',title:'Incident summary cards',what:'These cards count recorded, active, recovered, interrupted and critical incidents.',why:'They summarize history without confusing an interrupted recording with confirmed recovery.',how:'Use the counts as a quick overview, then inspect an individual record below.'},
  {page:'incidents',target:'incident-history-table',title:'Incident history table',what:'Each row represents one grouped incident with its recorded category, sensors and recovery status.',why:'The table keeps related events together instead of creating a row for every repeated warning.',how:'Use View Incident to inspect the immutable snapshots and events.'},
  {page:'incidents',target:'incident-filters',title:'Search and filters',what:'These controls narrow history by severity, category, sensor, status, session or cycle.',why:'They help locate an event when many recordings are stored.',how:'Combine filters or search by incident ID. Clearing them restores the full list.'},
  {page:'incidents',target:'incident-view',title:'View an incident',what:'This action opens the saved recording for one incident.',why:'It separates historical evidence from the current live dashboard state.',how:'Open a row to inspect replay controls, sensor decisions, network metrics and alerts.' ,requiresIncident:true},
  {page:'incidents',target:'incident-delete',title:'Delete an incident',what:'Delete removes one browser-local incident after a confirmation prompt.',why:'It lets you remove a record while reducing accidental loss of evidence.',how:'Choose Delete only when you intend to remove the selected row. The tour never deletes a record.',requiresIncident:true},
  {page:'incidents',target:'incident-empty-state',title:'No incidents recorded yet',what:'This empty state means no qualifying abnormal event has been recorded in this browser.',why:'The recorder waits for persistent evidence and never invents an incident for a tour.',how:'Skip the unavailable replay details, or open Demo Center if you want to run its existing guided scenario.',emptyOnly:true,actionLabel:'Open Demo Center'},
  {page:'incidents',target:'historical-mode',title:'Historical mode',what:'This banner identifies a stored incident replay, not the current machine state.',why:'Historical alerts and measurements never replace live monitoring.',how:'Use Return to Live Monitoring when you are finished. The top-bar controls continue to control live replay only.',requiresIncident:true},
  {page:'incidents',target:'incident-replay-controls',title:'Historical replay controls',what:'These controls play, pause, restart and move through saved snapshots.',why:'They let you inspect the sequence without calling the live step endpoint.',how:'Choose a speed or move between samples and events. These controls cannot inject faults or reset live replay.',requiresIncident:true},
  {page:'incidents',target:'incident-timeline',title:'Interactive incident timeline',what:'Markers represent changes and events found in the stored snapshots.',why:'The timeline makes failures, alerts and recovery easier to compare.',how:'Select a marker to jump to its recorded timestamp. Gaps are shown when samples were not stored.',requiresIncident:true},
  {page:'incidents',target:'historical-sensor-measurements',title:'Historical sensor measurements',what:'This view shows the saved observed, inferred and unavailable decisions with uncertainty where available.',why:'It preserves what the engine actually returned at that time.',how:'Select a sensor to inspect its trace. Recorded ground truth is evaluation-only and is never generated.',requiresIncident:true},
  {page:'incidents',target:'historical-fusion',title:'Historical fusion evidence',what:'The diagram lists the supporting sensors recorded for the selected estimate.',why:'It helps explain which available inputs contributed without rerunning the model.',how:'Follow only the supports marked as used in the stored decision.',requiresIncident:true},
  {page:'incidents',target:'historical-network',title:'Historical network telemetry',what:'This table shows the network fields saved at the selected sample.',why:'It separates cumulative cycle metrics from recent-window statistics.',how:'Compare packet status, delay, jitter and staleness. These are read-only historical values.',requiresIncident:true},
  {page:'incidents',target:'incident-alert-history',title:'Historical alert history',what:'This list shows recorded alert, resolution and recovery events with their recommendations.',why:'It helps reconstruct what operators were told and when conditions changed.',how:'Select an event to jump to its associated saved sample. Recommendations remain investigation suggestions.',requiresIncident:true},
  {page:'incidents',target:'incident-analysis-metrics',title:'Incident analysis metrics',what:'These metrics calculate availability, reconstruction rate, recovery timing and per-sensor evaluation from saved samples.',why:'They describe this incident only and keep sensors with different units separate.',how:'Read each denominator and sample count. Missing evaluation data is N/A, not zero.',requiresIncident:true},
  {page:'incidents',target:'incident-summary',title:'Factual incident summary',what:'This account is assembled deterministically from the recorded events and outputs.',why:'It gives a judge or operator a short explanation without unsupported diagnoses.',how:'Review the recorded response and timestamps; recommendations are not confirmed causes.',requiresIncident:true},
  {page:'incidents',target:'incident-export',title:'Export incident report',what:'These options download complete JSON, analysis CSV or a printable report.',why:'They make stored evidence available for offline investigation.',how:'Choose a format. Reports identify dataset replay and simulated faults; they are not real-world failure verification.',requiresIncident:true},
  {page:'incidents',target:'incident-return-live',title:'Return to live monitoring',what:'This button leaves the historical investigation and returns to the current dashboard.',why:'It prevents stored values from being mistaken for current machine state.',how:'Select it when you have finished reviewing the incident. Historical playback does not reset or pause live simulation.',requiresIncident:true},
  {page:'analytics',target:'benchmark-results',title:'Offline benchmark results',what:'This table contains the existing experimental results for recorded validation scenarios.',why:'Offline results provide context but are not live replay guarantees.',how:'Read each scenario and its notes; values are preserved as originally reported.'},
  {page:'analytics',target:'trust-mechanism',title:'Dual-trust comparison',what:'This summary explains the benchmark comparison between raw packet availability and usable reconstructed output.',why:'A delivered number is not automatically trustworthy, and an estimate is not verified truth.',how:'Use the scenario metrics below to compare availability, coverage and error without conflating them.'},
  {page:'analytics',target:'reconstruction-rate',title:'Reconstruction rate',what:'This result reports reconstructed pressure samples in the complete pressure-link-loss benchmark.',why:'It shows performance for that measured scenario only.',how:'Use the scenario table and its MAE together; do not generalize the result to every cycle.'},
  {page:'analytics',target:'inference-optimization',title:'Inference optimization',what:'This offline result compares model-only inference latency before and after optimization.',why:'It shows an experimental speed improvement without implying the whole pipeline is that fast.',how:'Read the measured times and compare them with live Python processing latency separately.'},
  {page:'analytics',target:'benchmark-recalibration',title:'Recalibration benchmark',what:'This result reports contaminated updates detected in the delayed-recalibration validation.',why:'It documents a specific experimental check of the recalibration safeguard.',how:'Treat it as an offline result for that test, not a guarantee about every live replay.'},
  {page:'analytics',target:'benchmark-coverage',title:'Offline interval coverage',what:'This column reports measured prediction-interval coverage for each offline scenario where available.',why:'It compares uncertainty calibration across experimental conditions.',how:'Treat coverage as empirical and read it alongside each scenario and sample context.'},
  {page:'analytics',target:'live-mae',title:'Live MAE',what:'Mean absolute error is calculated from available evaluation samples for the selected sensor.',why:'It measures prediction error against recorded truth during this replay.',how:'Enable ground-truth comparison on Sensor Intelligence and interpret the sample count with the value.'},
  {page:'analytics',target:'interval-coverage',title:'Interval coverage',what:'Coverage is the share of evaluated inferred samples whose recorded truth fell inside the interval.',why:'It helps assess uncertainty calibration.',how:'Check how many intervals were evaluated; an empty sample is shown as unavailable, not zero.'},
  {page:'analytics',target:'processing-latency',title:'Processing latency',what:'This live metric reports Python pipeline processing time.',why:'It should not be confused with simulated transmission delay.',how:'Compare it with the network timing on Network Health; live and offline measurements are separate.'},
  {page:'analytics',target:'known-limitations',title:'Known limitations',what:'These notes explain what the results do not establish.',why:'They prevent offline metrics and estimates from being overstated.',how:'Review them alongside benchmarks before drawing conclusions.'},
  {page:'demo',target:'demo-controls',title:'Guided demo controls',what:'This button starts the existing automated sensor and network scenario.',why:'It presents failures and recovery in a repeatable order using live API output.',how:'Start it only when you want to reset and run the selected cycle. The tour will not start it.'},
  {page:'demo',target:'demo-timeline',title:'Demonstration timeline',what:'The timeline lists each recorded-time stage and the current stage when the demo runs.',why:'It lets a presenter explain what is happening now and what comes next.',how:'Follow the highlighted stage; this tour does not advance the demo.'},
  {page:'demo',target:'demo-comparison',title:'Raw vs SenseFusion',what:'This panel compares raw sensor availability with SenseFusion outputs.',why:'It makes the difference between a missing input and a usable inferred output visible.',how:'Read the values and availability bars together; inferred output is not verified accuracy.'},
  {page:'demo',target:'demo-reconstruction',title:'Live reconstruction',what:'This graph shows the selected sensor’s live replay history and prediction interval.',why:'It visualizes how estimates and measurements change through the scenario.',how:'Use replay controls to inspect samples when you choose; the tour will not step the replay.'},
  {page:'demo',target:'demo-recovery',title:'Recovery visualization',what:'This section shows recovery and resolution events when the API reports them.',why:'It closes the story with observed system recovery evidence.',how:'After a real demo run, review the recorded event and timestamp here.'}
];

async function api(path, body, method = 'POST') {
  const res = await fetch(API + path, {
    method: body === undefined && method === 'POST' ? 'GET' : method,
    ...(body !== undefined ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {}),
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}
const post = (path, body={}) => api(path, body);

function Tag({children, kind='muted',tourId}) {return <span className={`tag ${kind}`} data-tour={tourId}>{children}</span>}
function Metric({label,value,sub,kind='',tourId}) {return <div className="metric" data-tour={tourId}><div className="eyebrow">{label}</div><strong className={kind}>{value}</strong><small>{sub}</small></div>}

function Trace({history, sensor, truth, total=60}) {
  const data = history.map(frame => ({t:frame.timestamp, d:frame.decisions.find(x=>x.sensor===sensor.id), actual:frame.evaluation?.find(x=>x.sensor===sensor.id)?.actual}));
  const vals = data.flatMap(({d,actual})=>[d?.value,d?.status==='INFERRED'?d.lower_bound:null,d?.status==='INFERRED'?d.upper_bound:null,truth?actual:null]).filter(finite);
  if (!vals.length) return <div className="empty chart-empty">No numerical values available yet. Start replay or restore sensor streams.</div>;
  const low=Math.min(...vals), high=Math.max(...vals), pad=Math.max((high-low)*.1,Math.abs(high)*.005,.0001);
  const min=low-pad,max=high+pad;
  const W=760,H=270,L=76,R=22,T=16,B=38;
  const x=t=>L+t/Math.max(1,total-1)*(W-L-R);
  const y=v=>T+(max-v)/(max-min)*(H-T-B);
  const runs=[]; let run=[];
  for(const p of data){if(p.d?.status==='INFERRED'&&finite(p.d.lower_bound)&&finite(p.d.upper_bound)){run.push(p)}else if(run.length){runs.push(run);run=[]}}
  if(run.length)runs.push(run);
  const color=d=>d?.status==='INFERRED'?'#f5b74f':'#40d8ac';
  return <div className="trace"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${sensor.label} time series, observed and inferred values with prediction intervals`}>
    {[0,1,2,3,4].map(i=>{const v=min+(max-min)*i/4;return <g key={i}><line x1={L} x2={W-R} y1={y(v)} y2={y(v)} stroke="#293948" strokeDasharray="4 5"/><text x={L-10} y={y(v)+4} textAnchor="end">{fmt(v,sensor.id==='vibration'?3:2)}</text></g>})}
    {[0,10,20,30,40,50,Math.max(0,total-1)].filter((v,i,a)=>v<total&&a.indexOf(v)===i).map(t=><text key={t} x={x(t)} y={H-10} textAnchor="middle">{t}s</text>)}
    {runs.map((r,i)=>r.length>1?<polygon key={i} points={[...r.map(p=>`${x(p.t)},${y(p.d.upper_bound)}`),...r.slice().reverse().map(p=>`${x(p.t)},${y(p.d.lower_bound)}`)].join(' ')} fill="#f5b74f" opacity=".17"/>:<line key={i} x1={x(r[0].t)} x2={x(r[0].t)} y1={y(r[0].d.lower_bound)} y2={y(r[0].d.upper_bound)} stroke="#f5b74f" strokeWidth="4" opacity=".5"/>)}
    {truth&&data.slice(1).map((p,i)=>{const q=data[i];return finite(p.actual)&&finite(q.actual)&&p.t===q.t+1?<line key={i} x1={x(q.t)} x2={x(p.t)} y1={y(q.actual)} y2={y(p.actual)} stroke="#b8c6ef" strokeDasharray="3 4" strokeWidth="1.7"/>:null})}
    {data.slice(1).map((p,i)=>{const q=data[i];return finite(p.d?.value)&&finite(q.d?.value)&&p.t===q.t+1?<line key={i} x1={x(q.t)} x2={x(p.t)} y1={y(q.d.value)} y2={y(p.d.value)} stroke={color(p.d)} strokeWidth="2" strokeDasharray={p.d.status==='INFERRED'||q.d.status==='INFERRED'?'5 3':undefined}/>:null})}
    {data.map(p=>finite(p.d?.value)?<circle key={p.t} cx={x(p.t)} cy={y(p.d.value)} r="2.7" fill={color(p.d)}><title>{`${p.t}s ${p.d.status}: ${fmt(p.d.value,4)} ${sensor.unit}`}</title></circle>:null)}
  </svg><div className="legend"><span><i className="dot good-bg"/>Observed</span><span><i className="dot warn-bg"/>AI inferred</span><span><i className="band"/>Empirical interval</span>{truth&&<span><i className="truth-line"/>Recorded ground truth</span>}</div></div>
}


const DEMO = [
  {at:0, name:'Normal operation', detail:'Establish healthy sensor history.', actions:[]},
  {at:10, name:'Pressure link failure', detail:'Drop every pressure packet; infer pressure from trusted streams.', actions:[['/api/network/configure',{sensor:'pressure',drop_rate:1}]]},
  {at:20, name:'Motor power bias', detail:'Corrupt motor power while pressure communication remains down.', actions:[['/api/fault',{sensor:'motor_power',fault:'bias'}]]},
  {at:32, name:'Restore both channels', detail:'Restore measurements and communication; verify recovery.', actions:[['/api/restore-all',{}],['/api/network/restore-all',{}]]},
  {at:43, name:'Gateway outage', detail:'Drop every stream; the engine must abstain.', actions:[['/api/network/disconnect-gateway',{}]]},
  {at:48, name:'Gateway recovery', detail:'Restore links and observe recovery confirmation.', actions:[['/api/network/restore-all',{}]]}
];
const BENCHMARKS = [
  ['Healthy',0,100,100,null,null],['Pressure 10%',8.8,91.2,100,100,0.6668],
  ['Pressure 30%',33.6,66.4,100,90.48,0.6676],['Pressure 50%',55.2,44.8,100,95.65,0.4763],
  ['Pressure 100%',100,0,100,96,0.4667],['Shared 30%',29.44,70.56,64.96,93.02,null]
];
function DemoPanel({demo,latest,status}) {
  const t=latest?.timestamp??-1;
  const phase=DEMO.filter(p=>p.at<=t).at(-1);
  return <section className="panel demo-panel" aria-label="Automated demo timeline" data-tour="demo-timeline"><div className="panel-head"><div><div className="eyebrow">Guided walkthrough · 60 recorded seconds</div><h3>{demo?(status?.finished?'Demo complete':phase?.name||'Ready to begin'):'Automated demo'}</h3><p className="small">{demo?(phase?.detail||'Replay begins with normal monitoring.'):'Run a repeatable sequence of sensor and network failures using the real backend.'}</p></div><Tag kind={demo?'good':'muted'}>{demo?'DEMO MODE':'MANUAL MODE'}</Tag></div><div className="demo-timeline">{DEMO.map((p,i)=><div key={p.at} className={`demo-stage ${demo&&t>=p.at?'reached':''} ${demo&&phase?.at===p.at?'current':''}`}><span>{p.at}s</span><strong>{p.name}</strong></div>)}</div></section>
}
function FusionMap({latest,sensors,selected,tourId='adaptive-fusion',supportChanged=false}) {
  const d=latest?.decisions.find(v=>v.sensor===selected);
  const supports=d?.status==='INFERRED'?(d.supporting_sensors||[]):[];
  const inputs=sensors.filter(s=>s.id!==selected);
  const target=sensors.find(s=>s.id===selected);
  return <section className="panel fusion-panel" data-tour={tourId}><div className="panel-head"><div><div className="eyebrow">Live model routing</div><h3>Sensor fusion map</h3></div><Tag kind={tone(d?.status)}>{statusLabel(d?.status)}</Tag></div><div className="fusion-diagram"><div className="fusion-inputs">{inputs.map(s=>{const q=latest?.decisions.find(x=>x.sensor===s.id);const active=supports.includes(s.id);return <div key={s.id} className={`fusion-input ${active?'used':''}`}><div><strong>{s.label}</strong><small>{!q?'Awaiting data':active?'Used in reconstruction':q.support_eligible?'Ready · not used':'Not eligible'}</small></div><span className={active?'good':'muted'}>{active?'●':'○'}</span></div>})}</div><svg className="fusion-wires" viewBox="0 0 70 156" preserveAspectRatio="none" aria-hidden="true">{inputs.map((s,i)=><path key={s.id} d={`M0 ${19.5+i*39} C35 ${19.5+i*39} 35 78 70 78`} className={supports.includes(s.id)?'wire active':'wire'}/>)}</svg><div className={`fusion-core ${tone(d?.status)} ${supportChanged?'engine-update':''}`}><div className="eyebrow">Fusion engine</div><strong>{d?.status==='INFERRED'?(d.model_type||'Adaptive') : d?.status==='OBSERVED'?'Direct':d?.status==='UNAVAILABLE'?'Abstain':'Idle'}</strong><small>{supports.length} active supports</small></div><div className="fusion-arrow">→</div><div className="fusion-target"><div className="eyebrow">{target?.label||'Selected sensor'}</div><strong className={tone(d?.status)}>{fmt(d?.value,selected==='vibration'?3:2)} <small>{target?.unit}</small></strong><small>{statusLabel(d?.status)}</small></div></div><p className="small">Only highlighted paths are actual reconstruction inputs. Inferred values are never recycled as observed support.</p></section>
}
function Comparison({latest,history,sensors,selected,tourId='raw-comparison'}) {
  const d=latest?.decisions.find(v=>v.sensor===selected),meta=sensors.find(s=>s.id===selected);
  const raw=latest?.measurements?.[selected];
  const rows=history.flatMap(f=>f.decisions.map(q=>({raw:finite(f.measurements?.[q.sensor]),available:q.status==='OBSERVED'||q.status==='INFERRED'})));
  const percent=key=>rows.length?100*rows.filter(r=>r[key]).length/rows.length:null;
  const rawNow=latest?sensors.filter(s=>finite(latest.measurements?.[s.id])).length:null;
  const fusionNow=latest?latest.decisions.filter(q=>q.status==='OBSERVED'||q.status==='INFERRED').length:null;
  return <section className="panel compare-panel" data-tour={tourId}><div className="panel-head"><div><div className="eyebrow">Live comparison · {meta?.label||'Selected sensor'}</div><h3>Raw monitoring vs SenseFusion</h3></div></div><div className="compare-grid"><div className="compare-item"><span className="eyebrow">Raw-only baseline</span><strong className={latest&&!finite(raw)?'bad':''}>{fmt(raw,selected==='vibration'?3:2)} <small>{meta?.unit}</small></strong><Tag kind={latest?finite(raw)?'muted':'bad':'muted'}>{latest?finite(raw)?'RECEIVED':'NO VALUE':'AWAITING DATA'}</Tag><small>Current numerical inputs: {rawNow??'—'}/{sensors.length}</small></div><div className="compare-item"><span className="eyebrow">SenseFusion</span><strong className={tone(d?.status)}>{fmt(d?.value,selected==='vibration'?3:2)} <small>{meta?.unit}</small></strong><Tag kind={tone(d?.status)}>{statusLabel(d?.status)}</Tag><small>Current monitoring outputs: {fusionNow??'—'}/{sensors.length}</small></div></div><div className="compare-bars">{[['Raw numerical availability',percent('raw')],['SenseFusion output availability',percent('available')]].map(([name,v],i)=><div key={name}><div className="sensor-meta"><span>{name}</span><b>{finite(v)?`${fmt(v,1)}%`:'—'}</b></div><div className="mini-track"><div className={i?'fusion-bar':'raw-bar'} style={{width:`${v??0}%`}}/></div></div>)}</div><p className="small">Across {rows.length} displayed sensor decisions. Raw availability is not a quality guarantee; inferred availability is not verified accuracy.</p></section>
}
function Benchmarks(){return <section className="panel benchmark" id="benchmarks" data-tour="benchmark-results"><div className="panel-head"><div><div className="eyebrow">Offline experimental results · validation</div><h3>Measured resilience</h3><p className="small">30 runs, five validation cycles per scenario; not live dashboard metrics.</p></div></div><div className="benchmark-highlights"><Metric label="Pressure link completely lost" value="100%" sub="125/125 reconstructed · 0.4667 bar MAE" kind="good" tourId="reconstruction-rate"/><Metric label="Inference optimization" value="8.40×" sub="592.69 → 70.55 ms · model-only benchmark" tourId="inference-optimization"/><Metric label="Delayed recalibration" value="0/2,599" sub="Detected contaminated updates · validation" kind="good" tourId="benchmark-recalibration"/><Metric label="Shared network degradation" value="64.96%" sub="Monitoring availability · 29.44% actual loss" kind="warn"/></div><div className="table-wrap"><table><thead><tr>{['Scenario','Actual loss','Raw availability¹','Output availability¹','Interval coverage','Pressure MAE'].map(h=><th key={h} data-tour={h==='Interval coverage'?'benchmark-coverage':undefined}>{h}</th>)}</tr></thead><tbody>{BENCHMARKS.map(([name,loss,raw,fusion,coverage,mae])=><tr key={name}><td>{name}</td><td>{fmt(loss,2)}%</td><td>{fmt(raw,2)}%</td><td className={fusion<raw?'warn':'good'}>{fmt(fusion,2)}%</td><td>{finite(coverage)?`${fmt(coverage,2)}%`:'—'}</td><td>{finite(mae)?`${fmt(mae,4)} bar`:'—'}</td></tr>)}</tbody></table></div><p className="small">¹ Pressure-only scenarios report pressure packet availability and pressure output availability (all missing pressure packets reconstructed); shared scenario reports all streams. Coverage is empirical, not guaranteed. Shared loss exposes a conservative trust-policy limitation. All network conditions are simulated.</p></section>}

function NavIcon({name}) {
  const paths={
    overview:<><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    sensors:<><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="3"/><circle cx="5" cy="5" r="1"/><circle cx="19" cy="19" r="1"/></>,
    network:<><circle cx="5" cy="12" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="m7 11 10-5M7 13l10 5"/></>,
    operator:<><path d="M12 3 4 7v5c0 5 3.4 8 8 10 4.6-2 8-5 8-10V7l-8-4Z"/><path d="M12 8v5m0 3h.01"/></>,
    analytics:<><path d="M4 19V5m0 14h17"/><path d="m7 15 4-4 3 2 6-7"/></>,
    demo:<><path d="m9 6 9 6-9 6V6Z"/><circle cx="12" cy="12" r="10"/></>,
    learn:<><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z"/><path d="M4 6v16m4-15h8m-8 4h7"/></>,
    tour:<><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v2m0 16v2m10-10h-2M4 12H2"/></>,
    incidents:<><path d="M4 5h16v14H4z"/><path d="M8 5V3m8 2V3M8 10h8m-8 4h5"/></>
  };
  return <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function SensorSparkline({history,sensor}) {
  const values=history.slice(-12).map(frame=>frame.decisions?.find(item=>item.sensor===sensor.id)?.value).filter(finite);
  if(values.length<2)return <div className="sensor-sparkline-empty">Trend awaits samples</div>;
  const min=Math.min(...values),max=Math.max(...values),span=Math.max(max-min,Math.abs(max)*.005,.0001);
  const points=values.map((value,index)=>`${index*100/(values.length-1)},${20-(value-min)/span*16}`).join(' ');
  return <svg className="sensor-sparkline" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label={`${sensor.label} recent measurement trend`}>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>;
}

function SensorCards({sensors,latest,history=[],selected,onSelect,transitions={},tourId='overview-sensors'}) {
  return <section className="sensor-grid" aria-label="Live sensor measurements" data-tour={tourId}>{sensors.map(s=>{
    const d=latest?.decisions.find(x=>x.sensor===s.id),n=latest?.network_metrics?.[s.id],r=latest?.recent_network?.[s.id];
    const networkStatus=n?.current_packet_status;
    const networkTone=networkStatus==='ON_TIME'?'good':networkStatus?'bad':'muted';
    const transition=transitions[s.id];
    const recoveryReported=latest?.recovery_events?.some(event=>event.sensor===s.id);
    return <button key={s.id} type="button" className={`sensor ${selected===s.id?'selected':''} sensor-${tone(d?.status)} ${transition?`sensor-transition-${transition}`:''}`} onClick={()=>onSelect(s.id)} aria-label={`${s.label}, ${statusLabel(d?.status)}, ${fmt(d?.value,s.id==='vibration'?3:2)} ${s.unit}, reliability ${d?.reliability??'unavailable'} out of 100`}>
      <div className="sensor-top"><span className="sensor-modality" aria-hidden="true">{s.id==='temperature'?'T':s.id==='vibration'?'V':s.id==='pressure'?'P':s.id==='flow'?'F':'M'}</span><strong>{s.label}</strong><Tag kind={tone(d?.status)}>{statusLabel(d?.status)}</Tag></div>
      <div className="reading">{fmt(d?.value,s.id==='vibration'?3:2)} <small>{s.unit}</small></div>
      <div className="sensor-meta"><span data-tour="sensor-reliability">Reliability <b>{d?.reliability??'—'}/100</b></span><span className={`sensor-network ${networkTone}`} aria-label={`Network delivery: ${networkStatus?.replaceAll('_',' ')||'awaiting data'}`}><i aria-hidden="true"/>{networkStatus?.replaceAll('_',' ')||'Awaiting data'}</span></div>
      <div className="mini-track" aria-hidden="true"><div style={{width:`${d?.reliability||0}%`}}/></div>
      <SensorSparkline history={history} sensor={s}/>
      <div className="sensor-meta"><span>Recent delivery {fmt(r?.recent_network_reliability,0)}%</span><span>{recoveryReported?'Recovery confirmed':d?.measurement_warning?'Suspicious':d?.support_eligible?'Support ready':d?'Not support-eligible':'Awaiting data'}</span></div>
    </button>;
  })}</section>;
}

function SystemFlow({sensors,latest,selected,onSelect,transitions={}}) {
  const decisions=latest?.decisions||[];
  const selectedDecision=decisions.find(item=>item.sensor===selected);
  const supporting=new Set(selectedDecision?.status==='INFERRED'?(selectedDecision.supporting_sensors||[]):[]);
  const onTime=sensors.filter(sensor=>latest?.network_metrics?.[sensor.id]?.current_packet_status==='ON_TIME').length;
  const degraded=sensors.filter(sensor=>{
    const state=latest?.network_metrics?.[sensor.id]?.current_packet_status;
    return state&&state!=='ON_TIME';
  }).length;
  const eligible=decisions.filter(item=>item.support_eligible).length;
  const averageReliability=decisions.map(item=>item.reliability).filter(finite);
  const mean=averageReliability.length?averageReliability.reduce((sum,value)=>sum+value,0)/averageReliability.length:null;
  const selectedSensor=sensors.find(sensor=>sensor.id===selected);
  const outputTone=tone(selectedDecision?.status);
  return <section className="panel system-flow" aria-label="Live system information flow" data-tour="live-system-visualization">
    <div className="panel-head"><div><div className="eyebrow">LIVE SYSTEM VISUALIZATION</div><h3>From sensor to monitoring output</h3></div><Tag kind={latest?'good':'muted'}>{latest?'API-REPORTED FLOW':'AWAITING FIRST SAMPLE'}</Tag></div>
    <div className="flow-source">
      <div className="flow-stage-heading"><span className="flow-stage-number">01</span><div><strong>Sensor streams</strong><small>Measurements and delivery are separate signals</small></div></div>
      <div className="flow-sensors">{sensors.map(sensor=>{
        const decision=decisions.find(item=>item.sensor===sensor.id);
        const packet=latest?.network_metrics?.[sensor.id]?.current_packet_status;
        const measurementState=decision?.status;
        const networkState=packet==='ON_TIME'?'good':packet?'bad':'muted';
        const support=supporting.has(sensor.id);
        const transition=transitions[sensor.id];
        const confirmed=latest?.recovery_events?.some(event=>event.sensor===sensor.id);
        return <button type="button" key={sensor.id} className={`flow-sensor ${tone(measurementState)} ${selected===sensor.id?'selected':''} ${support?'support-source':''} ${transition?`sensor-transition-${transition}`:''}`} onClick={()=>onSelect(sensor.id)} aria-label={`${sensor.label}: measurement ${statusLabel(measurementState)}, network ${packet?.replaceAll('_',' ')||'awaiting data'}${support?'; used as a reported supporting sensor':''}`}>
          <strong>{sensor.label}</strong><span className="flow-reading">{fmt(decision?.value,sensor.id==='vibration'?3:2)} <small>{sensor.unit}</small></span><span className="flow-state">{statusLabel(measurementState)}</span>
          <span className={`flow-network ${networkState}`}><i aria-hidden="true"/>{packet?.replaceAll('_',' ')||'Awaiting link'}</span>
          {support&&<span className="flow-support">Supports {selectedSensor?.label}</span>}
          {confirmed&&<span className="flow-recovery">Recovery confirmed</span>}
        </button>;
      })}</div>
    </div>
    <div className="flow-connector" aria-hidden="true"><span/><b>Measured / transmitted</b></div>
    <div className="flow-stages">
      <article className={`flow-stage communication ${degraded?'degraded':''}`} data-tour="flow-communication">
        <span className="flow-stage-number">02</span><strong>Communication</strong><b>{latest?`${onTime}/${sensors.length} on time`:'—'}</b><small>{latest?`${degraded} delayed or unavailable`:'Waiting for network telemetry'}</small>
      </article>
      <span className="flow-arrow" aria-hidden="true">→</span>
      <article className="flow-stage trust" data-tour="flow-reliability">
        <span className="flow-stage-number">03</span><strong>Reliability checks</strong><b>{finite(mean)?`${fmt(mean,0)}/100`:'—'}</b><small>{latest?`${eligible}/${sensors.length} support-eligible`:'Waiting for decisions'}</small>
      </article>
      <span className="flow-arrow" aria-hidden="true">→</span>
      <article className={`flow-stage fusion ${transitions[selected]==='support-change'?'engine-update':''}`} data-tour="flow-fusion">
        <span className="flow-stage-number">04</span><strong>Adaptive fusion</strong><b>{selectedDecision?.status==='INFERRED'?(selectedDecision.model_type||'Inferred'):statusLabel(selectedDecision?.status)}</b><small>{supporting.size} reported supporting sensors</small>
      </article>
      <span className="flow-arrow" aria-hidden="true">→</span>
      <article className={`flow-stage output ${outputTone}`} data-tour="flow-output">
        <span className="flow-stage-number">05</span><strong>{selectedSensor?.label||'Monitoring output'}</strong><b>{fmt(selectedDecision?.value,selected==='vibration'?3:2)} <small>{selectedSensor?.unit}</small></b><small>{statusLabel(selectedDecision?.status)}{selectedDecision?.status==='INFERRED'&&finite(selectedDecision.lower_bound)&&finite(selectedDecision.upper_bound)?` · ${fmt(selectedDecision.lower_bound,2)} to ${fmt(selectedDecision.upper_bound,2)}`:''}</small>
      </article>
    </div>
    <p className="small flow-note">Observed measurements use teal; inferred values use amber; unavailable values use red. Network badges report simulated delivery, not physical connectivity. Only API-reported supports are highlighted.</p>
  </section>;
}

function describeSystem({health,latest,status,running,sensors,alerts,systemAlert,label}) {
  if(health===null)return {title:'Checking API connection',text:'The dashboard is waiting for its API health response. No new sensor decision is being shown as current.'};
  if(!health)return {title:'API connection unavailable',text:'SenseFusion cannot currently confirm a live API response. No new sensor decision is being shown as current.'};
  if(!latest){
    if(status?.finished)return {title:'Recording cycle complete',text:'The current cycle has no latest sample to display. Choose another cycle or reset when you intend to change the replay.'};
    if(running)return {title:'Waiting for the first sample',text:'The API is connected and replay is running, but no measurement response is available yet.'};
    return {title:'Replay is paused before its first sample',text:'No sensor output is available yet. Start replay when you are ready; this page will not start it automatically.'};
  }
  const decisions=latest.decisions||[];
  const criticalAlert=alerts.find(alert=>alert.severity==='CRITICAL');
  if(criticalAlert)return {title:criticalAlert.sensor==='system'?'System-wide critical alert':`Critical alert · ${label(criticalAlert.sensor)}`,text:`${criticalAlert.message} Review the operator queue and individual sensor details. Recommendations are troubleshooting suggestions, not confirmed causes.`};
  const recovery=(latest.recovery_events||[]).filter(event=>decisions.some(item=>item.sensor===event.sensor&&item.status==='OBSERVED'));
  if(recovery.length){
    const names=recovery.map(event=>label(event.sensor)).join(', ');
    return {title:'Recovery reported by the API',text:`${names} ${recovery.length===1?'has':'have'} an observed measurement after a degraded decision. Check the event history and continue monitoring stability.`};
  }
  const observed=decisions.filter(item=>item.status==='OBSERVED').length;
  const inferred=decisions.filter(item=>item.status==='INFERRED');
  const unavailable=decisions.filter(item=>item.status==='UNAVAILABLE').length;
  if(decisions.length===sensors.length&&observed===sensors.length){
    return {title:'All sensor measurements are observed',text:`All ${sensors.length} sensors currently report observed values. This describes the latest replay sample, not a guarantee about future readings.`};
  }
  if(inferred.length){
    const first=inferred[0];
    const supportCount=(first.supporting_sensors||[]).length;
    const supportText=supportCount?` The ${label(first.sensor)} estimate reports ${supportCount} supporting sensor${supportCount===1?'':'s'}.`:' No supporting sensor was reported for that estimate.';
    return {title:`${inferred.length} AI-inferred measurement${inferred.length===1?'':'s'}`,text:`${observed} observed and ${unavailable} unavailable out of ${sensors.length} sensor decisions.${supportText} Inferred values are estimates, not verified observations.`};
  }
  if(unavailable){
    return {title:'Some measurements are unavailable',text:`${observed} observed and ${unavailable} unavailable out of ${sensors.length} sensor decisions. The system reports no inferred estimate for the unavailable outputs in this sample.`};
  }
  if(alerts.length)return {title:'Operator attention is recommended',text:`The API reports ${alerts.length} active alert${alerts.length===1?'':'s'}. Review severity, event history and sensor-level telemetry before deciding what action to take.`};
  return {title:'Live sample received',text:'The API has returned a sample. Review measurement status, communication telemetry and reported supporting sensors together.'};
}

function SystemExplanation(props) {
  const explanation=describeSystem(props);
  const kind=props.alerts?.some(alert=>alert.severity==='CRITICAL')?'bad':props.latest?.recovery_events?.length?'info':props.latest?'good':'muted';
  return <section className={`panel system-explanation ${kind}`} data-tour={props.tourId||'system-explanation'} aria-live="polite">
    <div className="explanation-icon" aria-hidden="true">{kind==='bad'?'!':kind==='info'?'↻':kind==='good'?'✓':'…'}</div>
    <div><div className="eyebrow">CURRENT SYSTEM EXPLANATION · API-DERIVED</div><h3>{explanation.title}</h3><p>{explanation.text}</p></div>
  </section>;
}

function ReplayWaiting({health,latest,status,running,onStart,onLearn,onDemo}) {
  if(latest)return null;
  const state=health===null?'checking':!health?'disconnected':status?.finished?'finished':running?'waiting':'paused';
  const labels={checking:['Checking API connection','The dashboard is waiting for an API health response. Sensor values are not available yet.'],disconnected:['API connection unavailable','The dashboard is waiting for the monitoring API. Sensor values are not available.'],finished:['Recording cycle complete','Select another recording cycle or reset when you intend to begin again.'],waiting:['Waiting for first sample','The API is connected. The first measurement will appear when the existing replay returns it.'],paused:['Replay paused before first sample','Start replay when you are ready to receive the first live measurement.']};
  return <section className={`panel replay-waiting ${state}`} data-tour="overview-awaiting" aria-live="polite">
    <div className="waiting-mark" aria-hidden="true">{state==='disconnected'?'!':state==='finished'?'✓':'·'}</div>
    <div className="waiting-copy"><div className="eyebrow">{state==='disconnected'?'CONNECTION':state==='finished'?'CYCLE STATUS':'MONITORING STATUS'}</div><h3>{labels[state][0]}</h3><p>{labels[state][1]}</p></div>
    <div className="waiting-actions">{state==='paused'&&<button type="button" className="primary" onClick={onStart}>Start replay</button>}<button type="button" onClick={onLearn}>Learn the concepts</button><button type="button" onClick={onDemo}>Open Demo Center</button></div>
  </section>;
}

function NetworkTuning({config,setConfig,status,selected,sensorLabel,disabled,action}) {
  return <section className="panel control-panel" data-tour="network-controls"><div className="eyebrow">Per-sensor virtual link</div><h3>{sensorLabel}</h3><p className="small">Network delay is simulated delivery timing. It is separate from Python processing latency.</p>
    <div className="tour-control-field" data-tour="network-packet-loss"><label className="range-label">Packet loss <b>{Math.round(config.drop_rate*100)}%</b></label><input aria-label="Packet loss" type="range" min="0" max="100" value={Math.round(config.drop_rate*100)} onChange={e=>setConfig(c=>({...c,drop_rate:Number(e.target.value)/100}))}/></div>
    <div className="tour-control-field" data-tour="network-latency"><label className="range-label">Mean delay <b>{config.latency_ms} ms</b></label><input aria-label="Mean delay" type="range" min="0" max={Math.max(1500,config.latency_ms)} step="10" value={config.latency_ms} onChange={e=>setConfig(c=>({...c,latency_ms:Number(e.target.value)}))}/></div>
    <div className="tour-control-field" data-tour="network-jitter"><label className="range-label">Jitter SD <b>{config.jitter_ms} ms</b></label><input aria-label="Jitter" type="range" min="0" max={Math.max(300,config.jitter_ms)} step="10" value={config.jitter_ms} onChange={e=>setConfig(c=>({...c,jitter_ms:Number(e.target.value)}))}/></div>
    <div className="tour-control-field" data-tour="network-duplicates"><label className="range-label">Duplicate probability <b>{Math.round(config.duplicate_rate*100)}%</b></label><input aria-label="Duplicate probability" type="range" min="0" max="100" value={Math.round(config.duplicate_rate*100)} onChange={e=>setConfig(c=>({...c,duplicate_rate:Number(e.target.value)/100}))}/></div>
    <div className="field-row" data-tour="network-link-actions"><button className="primary" disabled={disabled} onClick={()=>action('/api/network/configure',{sensor:selected,...config})}>Apply network</button><button disabled={disabled} onClick={()=>action('/api/network/restore',{sensor:selected})}>Restore link</button></div><p className="small">Applied loss: {finite(status?.network_configs?.[selected]?.drop_rate)?`${Math.round(status.network_configs[selected].drop_rate*100)}%`:'—'} · 250 ms virtual deadline</p><hr/>
    <h4>Gateway and recovery controls</h4><div className="stack" data-tour="gateway-controls"><button className="danger-button" disabled={disabled} onClick={()=>action('/api/network/disconnect-gateway')}>Simulate gateway outage</button><button data-tour="network-restore" disabled={disabled} onClick={()=>action('/api/network/restore-all')}>Restore all network links</button></div></section>;
}

function NetworkTopology({sensors,latest,onSelect}) {
  return <section className="panel topology" data-tour="network-topology"><div className="panel-head"><div><div className="eyebrow">Live communication paths</div><h3>Gateway topology</h3></div><Tag kind={latest?'good':'muted'}>{latest?'SIMULATED LINKS':'AWAITING DATA'}</Tag></div><div className="topology-layout"><div className="gateway-node"><span className="gateway-pulse"/><strong>Gateway</strong><small>Virtual network</small></div><div className="topology-links">{sensors.map(s=>{const n=latest?.network_metrics?.[s.id],r=latest?.recent_network?.[s.id];const healthy=n?.current_packet_status==='ON_TIME';const failed=n&&n.current_packet_status!=='ON_TIME';return <button key={s.id} className={`topology-link ${healthy?'link-good':failed?'link-bad':''}`} onClick={()=>onSelect(s.id)}><span className="link-line"/><span className="link-node"><strong>{s.label}</strong><small>{n?.current_packet_status?.replaceAll('_',' ')||'Awaiting data'} · {fmt(r?.recent_network_reliability,0)}% delivery</small></span></button>})}</div></div><p className="small">Link indicators represent simulated network telemetry, not physical connectivity.</p></section>;
}

function incidentListItem(incident) {
  const {snapshots, ...summary} = incident;
  return {...summary, snapshotCount:incident.snapshotCount??snapshots?.length??0};
}

function ActiveAlerts({alerts,systemAlert,label,latest,tourId='active-alerts'}) {
  return <section className="panel" data-tour={tourId}><div className="panel-head"><div><div className="eyebrow">Live operator queue</div><h3>Active alerts</h3></div><Tag kind={alerts.length?'warn':'muted'}>{alerts.length} active</Tag></div><div className="severity-legend" data-tour="alert-severity"><span>Severity</span><Tag kind="bad">CRITICAL</Tag><Tag kind="warn">WARNING</Tag><Tag kind="info">INFO</Tag></div><div className="alert-list">{alerts.length?(systemAlert?[systemAlert]:alerts).map(a=><article key={`${a.id}:${a.severity}`} className={`alert ${a.severity.toLowerCase()}`}><div><Tag kind={a.severity==='CRITICAL'?'bad':a.severity==='WARNING'?'warn':a.severity==='INFO'?'info':'muted'}>{a.severity}</Tag> <strong>{label(a.sensor)}</strong></div><p>{a.message}</p><small>{a.recommendation} Recommendations are troubleshooting suggestions, not confirmed root-cause diagnoses.</small></article>):<div className="empty">{latest?'No active alerts.':'Waiting for first sample.'}</div>}</div>{systemAlert&&alerts.length>1&&<details className="secondary-alerts"><summary>{alerts.length-1} additional sensor alerts</summary><div className="alert-list">{alerts.filter(a=>a.id!==systemAlert.id).map(a=><article key={`${a.id}:${a.severity}`} className={`alert ${a.severity.toLowerCase()}`}><strong>{label(a.sensor)} · {a.severity}</strong><p>{a.message}</p><small>{a.recommendation}</small></article>)}</div></details>}</section>;
}

function EventHistory({events,label,latest,decision}) {
  return <section className="panel" data-tour="event-history"><div className="panel-head"><div><div className="eyebrow">Audit trail</div><h3>Alert and recovery history</h3></div><Tag>{events.length} events</Tag></div><div className="event-list" data-tour="recovery-tracking">{events.length?events.map((e,i)=><article key={`${e.timestamp}-${e.sensor}-${e.code}-${e.event}-${i}`} className={`event-${e.event.toLowerCase()}`}><div><strong>{e.timestamp}s · {label(e.sensor)}</strong><Tag kind={e.event==='RECOVERY_CONFIRMED'?'info':e.event==='RESOLVED'?'good':e.severity==='CRITICAL'?'bad':e.severity==='WARNING'?'warn':e.severity==='INFO'?'info':'muted'}>{e.event.replaceAll('_',' ')}</Tag></div><small>{e.message}</small></article>):<div className="empty">No events yet.</div>}</div><h4>Latest recalibration information</h4><p className="small">{latest?.calibration_events?.length??0} calibration updates accepted at the latest step. Bias correction on the selected output: {fmt(decision?.bias_correction,4)}. Ground truth is evaluation-only and is never used as an inference input.</p></section>;
}

function PresentationDashboard({health,latest,status,running,setRunning,disable,step,reset,startDemo,demo,sensors,history,selected,onSelect,transitions,truth,alerts,systemAlert,label,selectedMeta,decision,events,systemHealth,systemHealthTone,presentationMessage,onExit,onFullscreen,fullscreen}) {
  const stage=demo?DEMO.filter(item=>item.at<=(latest?.timestamp??-1)).at(-1):null;
  const progress=status?.total_steps?Math.min(100,100*(status.position||0)/status.total_steps):0;
  const explanation=describeSystem({health,latest,status,running,sensors,alerts,systemAlert,label});
  const criticalAlert=alerts.find(alert=>alert.severity==='CRITICAL');
  const timelineStatus=demo?(status?.finished?'Demo complete':stage?.name||'Ready to begin'):status?.finished?'Cycle complete':'Manual replay';
  return <section className="presentation-dashboard" aria-label="SenseFusion presentation mode" data-tour="presentation-dashboard">
    <header className="presentation-hero">
      <div className="presentation-brand-row">
        <div className="presentation-brand"><span className="brand-mark" aria-hidden="true">SF</span><div><div className="eyebrow">SENSEFUSION · PRESENTATION MODE</div><h1 data-tour="presentation-brand">Industrial monitoring, explained live</h1></div></div>
        <div className="presentation-mode-actions"><button type="button" className="presentation-fullscreen" data-tour="presentation-fullscreen" onClick={onFullscreen} aria-label={fullscreen?'Exit fullscreen':'Enter fullscreen'}>{fullscreen?'Exit Fullscreen':'Enter Fullscreen'}</button><button type="button" data-tour="presentation-exit" onClick={onExit}>Exit Presentation</button></div>
      </div>
      <div className="presentation-status-row">
        <div className={`presentation-health ${systemHealthTone}`} data-tour="presentation-health"><span className="status-dot" aria-hidden="true"/><div><span className="eyebrow">SYSTEM HEALTH</span><strong>{systemHealth}</strong><small>{health?'API connected':'API connection unavailable'}</small></div></div>
        <section className="presentation-stage" data-tour="presentation-stage" aria-live="polite">
          <div className="presentation-stage-title"><span className="eyebrow">{demo?'GUIDED DEMONSTRATION':'LIVE REPLAY'}</span><strong>{timelineStatus}</strong></div>
          <div className="progress" role="progressbar" aria-label="Replay progress" aria-valuenow={status?.position??0} aria-valuemin="0" aria-valuemax={status?.total_steps??60}><div style={{width:`${progress}%`}}/></div>
          <small>Cycle {status?.cycle_id||'—'} · Sample {status?.position??0}/{status?.total_steps??60}</small>
        </section>
        <div className="presentation-current-alert" data-tour="presentation-alert-summary"><span className={`alert-mark ${criticalAlert?'critical':''}`} aria-hidden="true">!</span><div><span className="eyebrow">OPERATOR PRIORITY</span><strong>{criticalAlert?criticalAlert.sensor==='system'?'System-wide critical alert':`Critical alert · ${label(criticalAlert.sensor)}`:alerts.length?`${alerts.length} active operator alert${alerts.length===1?'':'s'}`:'No active critical alert'}</strong></div></div>
      </div>
      <section className="presentation-explanation" data-tour="presentation-explanation" aria-live="polite">
        <div className="presentation-explanation-label"><span className="eyebrow">CURRENT RESPONSE</span><strong>{explanation.title}</strong></div>
        <p>{explanation.text}</p>
        {demo&&stage&&<small>Demo stage: {stage.name}. {stage.detail}</small>}
      </section>
      <div className="presentation-controls" data-tour="presentation-controls" aria-label="Presentation replay controls">
        <button type="button" className="primary" disabled={disable||status?.finished} onClick={()=>setRunning(value=>!value)}>{running?'Pause replay':'Start replay'}</button>
        <button type="button" disabled={disable||running||status?.finished} onClick={step}>Step +1</button>
        <button type="button" disabled={disable} onClick={reset}>Reset cycle</button>
        <span className="presentation-control-divider" aria-hidden="true"/>
        <button type="button" className="primary demo-launch" disabled={disable} onClick={startDemo}>{demo?'Restart guided demo':'Run guided demo'}</button>
        <span className="presentation-control-note">Guided demo intentionally resets the selected cycle.</span>
      </div>
      {presentationMessage&&<p className="presentation-message" role="status">{presentationMessage}</p>}
      <DemoPanel demo={demo} latest={latest} status={status}/>
    </header>
    <div className="presentation-sensor-section" data-tour="presentation-sensors">
      <div className="section-heading"><div><div className="eyebrow">FIVE LIVE SENSOR STREAMS</div><h2>Measurements and trust status</h2></div><span className="small">Observed values are not estimates; inferred values remain clearly labeled.</span></div>
      <SensorCards sensors={sensors} latest={latest} history={history} selected={selected} transitions={transitions} onSelect={onSelect} tourId="presentation-sensor-cards"/>
    </div>
    <div className="presentation-evidence">
      <section className="panel graph" data-tour="presentation-reconstruction"><div className="panel-head"><div><div className="eyebrow">LIVE RECONSTRUCTION</div><h3>{selectedMeta?.label||'Selected sensor'} <small>{selectedMeta?.unit}</small></h3></div><Tag kind={tone(decision?.status)}>{statusLabel(decision?.status)}</Tag></div>{selectedMeta&&<Trace history={history} sensor={selectedMeta} truth={truth} total={status?.total_steps||60}/>}</section>
      <div className="presentation-evidence-side">
        <Comparison latest={latest} history={history} sensors={sensors} selected={selected} tourId="presentation-comparison"/>
        <FusionMap latest={latest} sensors={sensors} selected={selected} tourId="presentation-fusion" supportChanged={transitions[selected]==='support-change'}/>
      </div>
    </div>
    <div className="presentation-operator">
      <ActiveAlerts alerts={alerts} systemAlert={systemAlert} label={label} latest={latest} tourId="presentation-alerts"/>
      <SystemExplanation health={health} latest={latest} status={status} running={running} sensors={sensors} alerts={alerts} systemAlert={systemAlert} label={label} tourId="presentation-explanation-detail"/>
    </div>
    <details className="panel presentation-technical-details" data-tour="presentation-technical-details">
      <summary>Optional technical details · network, events and recalibration</summary>
      <div className="presentation-technical-grid"><NetworkTopology sensors={sensors} latest={latest} onSelect={onSelect}/><EventHistory events={events} label={label} latest={latest} decision={decision}/></div>
    </details>
  </section>;
}

function useDialogFocus(dialogRef,open) {
  const previousFocus=useRef(null);
  useEffect(()=>{
    if(!open)return;
    previousFocus.current=document.activeElement;
    const dialog=dialogRef.current;
    const focusable=()=>Array.from(dialog?.querySelectorAll('button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')||[]);
    focusable()[0]?.focus();
    const onKeyDown=event=>{
      if(event.key!=='Tab')return;
      const items=focusable();
      if(!items.length){event.preventDefault();return}
      const first=items[0],last=items[items.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    };
    document.addEventListener('keydown',onKeyDown);
    return ()=>{
      document.removeEventListener('keydown',onKeyDown);
      if(previousFocus.current instanceof HTMLElement)previousFocus.current.focus();
    };
  },[open,dialogRef]);
}

function LearningDialog({open,index,complete,storageError,onPrevious,onNext,onSkip,onFinish,onTakeTour,onRestart}) {
  const dialogRef=useRef(null);
  useDialogFocus(dialogRef,open);
  if(!open)return null;
  const lesson=LEARN_CONCEPTS[index];
  return <div className="learning-backdrop"><section ref={dialogRef} className="learning-dialog" role="dialog" aria-modal="true" aria-labelledby="learning-title">
    <div className="learning-kicker">STAGE 1 · GUIDED LEARNING MODE</div>
    {storageError&&<p role="alert" className="tour-error">{storageError}</p>}
    {!complete?<><div className="learning-progress"><span>Concept {index+1} of {LEARN_CONCEPTS.length}</span><div><i style={{width:`${100*(index+1)/LEARN_CONCEPTS.length}%`}}/></div></div><h2 id="learning-title">{lesson.title}</h2><p>{lesson.body}</p><div className="learning-term"><strong>In simple terms</strong><span>{lesson.term}</span></div><div className="learning-actions"><button onClick={onPrevious} disabled={index===0}>Previous</button><button className="learn-skip" onClick={onSkip}>Skip Learning</button>{index<LEARN_CONCEPTS.length-1?<button className="primary" onClick={onNext}>Next concept</button>:<button className="primary" onClick={onNext}>Complete learning</button>}<button onClick={onFinish}>Finish Learning</button></div></>:<><h2 id="learning-title">Guided learning complete</h2><p>You have covered the core ideas behind SenseFusion. The actual dashboard is ready whenever you are.</p><div className="learning-term"><strong>Optional next stage</strong><span>Take a contextual tour of the real controls and live views. The tour will not change simulation settings or advance replay.</span></div><div className="learning-actions"><button onClick={onRestart}>Restart Learning</button><button onClick={onSkip}>Not now</button><button className="primary" onClick={onTakeTour}>Take Product Tour</button></div></>}
  </section></div>;
}

function ProductTourOverlay({step,index,total,scope,rect,error,onPrevious,onNext,onSkip,onFinish,onAction}) {
  const viewportWidth=typeof window==='undefined'?1280:window.innerWidth;
  const viewportHeight=typeof window==='undefined'?800:window.innerHeight;
  const tooltipRef=useRef(null);
  const displayRectRef=useRef(rect);
  const displayAnimationRef=useRef(null);
  const [tooltipPosition,setTooltipPosition]=useState(null);
  const [displayRect,setDisplayRect]=useState(rect);
  useDialogFocus(tooltipRef,true);
  useEffect(()=>{
    const previousAnimation=displayAnimationRef.current;
    if(previousAnimation?.frame)cancelAnimationFrame(previousAnimation.frame);
    if(!rect){
      displayAnimationRef.current=null;
      displayRectRef.current=null;
      setDisplayRect(null);
      return;
    }
    const from=displayRectRef.current;
    const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(!from||(from.target===rect.target&&!previousAnimation?.active)||reduceMotion){
      displayAnimationRef.current=null;
      displayRectRef.current=rect;
      setDisplayRect(rect);
      return;
    }
    const start=performance.now(),duration=280;
    const animation={frame:0,active:true};
    displayAnimationRef.current=animation;
    const animate=now=>{
      const progress=Math.min(1,(now-start)/duration);
      const eased=1-Math.pow(1-progress,3);
      const next={target:rect.target};
      for(const key of ['left','top','right','bottom','width','height'])next[key]=from[key]+(rect[key]-from[key])*eased;
      displayRectRef.current=next;
      setDisplayRect(next);
      if(progress<1)animation.frame=requestAnimationFrame(animate);
      else{
        animation.frame=0;
        animation.active=false;
        displayRectRef.current=rect;
      }
    };
    animation.frame=requestAnimationFrame(animate);
    return ()=>{if(animation.frame)cancelAnimationFrame(animation.frame)};
  },[rect]);
  const spot=displayRect?{left:Math.max(4,displayRect.left-7),top:Math.max(4,displayRect.top-7),width:Math.min(viewportWidth-Math.max(4,displayRect.left-7)-4,displayRect.width+14),height:Math.min(viewportHeight-Math.max(4,displayRect.top-7)-4,displayRect.height+14)}:null;
  const tooltipWidth=Math.min(370,viewportWidth-32);
  useLayoutEffect(()=>{
    const tooltip=tooltipRef.current;
    if(!tooltip)return;
    const {width,height}=tooltip.getBoundingClientRect();
    const margin=12;
    let left=(viewportWidth-width)/2;
    let top=(viewportHeight-height)/2;
    if(rect){
      const right=rect.right+16,leftOfTarget=rect.left-width-16;
      const rightFits=right+width<=viewportWidth-margin;
      const leftFits=leftOfTarget>=margin;
      if(rightFits)left=right;
      else if(leftFits)left=leftOfTarget;
      else{
        const leftSpace=rect.left-margin;
        const rightSpace=viewportWidth-margin-rect.right;
        left=rightSpace>=leftSpace?viewportWidth-width-margin:margin;
        const below=rect.bottom+16;
        const above=rect.top-height-16;
        if(below+height<=viewportHeight-margin)top=below;
        else if(above>=margin)top=above;
        else top=viewportHeight-height-margin;
      }
      if(rightFits||leftFits)top=rect.top;
    }
    left=Math.max(margin,Math.min(left,viewportWidth-width-margin));
    setTooltipPosition({left,top:Math.max(margin,Math.min(top,viewportHeight-height-margin))});
  },[step,rect,error,viewportWidth,viewportHeight]);
  const maskPath=spot?`M0 0 H${viewportWidth} V${viewportHeight} H0 Z M${spot.left} ${spot.top} H${spot.left+spot.width} V${spot.top+spot.height} H${spot.left} Z`:`M0 0 H${viewportWidth} V${viewportHeight} H0 Z`;
  return <div className="product-tour" role="presentation">
    <svg className="tour-mask" width={viewportWidth} height={viewportHeight} viewBox={`0 0 ${viewportWidth} ${viewportHeight}`} aria-hidden="true"><path d={maskPath} fill="rgba(3,9,14,.78)" fillRule="evenodd" pointerEvents="visiblePainted"/></svg>
    {spot&&<div className="tour-target-shield" style={spot} aria-hidden="true"/>}
    <section ref={tooltipRef} className="tour-tooltip" role="dialog" aria-modal="true" aria-labelledby="tour-title" style={{left:tooltipPosition?.left??16,top:tooltipPosition?.top??16,width:tooltipWidth}}>
      <div className="tour-kicker">{scope==='all'?'FULL APPLICATION TOUR':`PAGE TOUR · ${PAGES.find(p=>p.id===scope)?.label||scope}`}</div><div className="tour-progress"><span>Step {index+1} of {total}</span><div><i style={{width:`${100*(index+1)/total}%`}}/></div></div>
      <h2 id="tour-title">{step.title}</h2>
      {error?<p role="alert" className="tour-error">{error}</p>:!rect?<p className="tour-waiting">Finding this feature in the application…</p>:rect.target!==step.target?<p className="tour-waiting">Moving spotlight to {step.title}…</p>:<dl className="tour-explanation"><div><dt>What is this?</dt><dd>{step.what}</dd></div><div><dt>Why does it matter?</dt><dd>{step.why}</dd></div><div><dt>How do I use it?</dt><dd>{step.how}</dd></div></dl>}
      <div className="tour-actions"><button onClick={onPrevious} disabled={index===0}>Previous</button><button className="primary" onClick={onNext} disabled={index===total-1}>Next</button>{step.actionLabel&&<button onClick={onAction}>{step.actionLabel}</button>}<button className="tour-skip" onClick={onSkip}>Skip Tour</button><button onClick={onFinish}>Finish</button></div>
    </section>
  </div>;
}

export default function App(){
  const [health,setHealth]=useState(null),[sensors,setSensors]=useState([]),[cycles,setCycles]=useState([]),[status,setStatus]=useState(null);
  const [history,setHistory]=useState([]),[events,setEvents]=useState([]),[running,setRunning]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [selected,setSelected]=useState('pressure'),[cycleChoice,setCycleChoice]=useState(''),[truth,setTruth]=useState(false),[config,setConfig]=useState(initialNet),[fault,setFault]=useState('missing');
  const [demo,setDemo]=useState(false);
  const [page,setPage]=useState('overview'),[sidebarCollapsed,setSidebarCollapsed]=useState(false);
  const [learningOpen,setLearningOpen]=useState(false),[learningIndex,setLearningIndex]=useState(0),[learningComplete,setLearningComplete]=useState(readLearningProgress().complete),[learningStorageError,setLearningStorageError]=useState(readLearningProgress().error);
  const [tourActive,setTourActive]=useState(false),[tourScope,setTourScope]=useState('all'),[tourIndex,setTourIndex]=useState(0),[tourRect,setTourRect]=useState(null),[tourError,setTourError]=useState(''),[tourHasIncidents,setTourHasIncidents]=useState(false);
  const [presentationMode,setPresentationMode]=useState(false),[fullscreenActive,setFullscreenActive]=useState(false),[presentationMessage,setPresentationMessage]=useState('');
  const [sensorTransitions,setSensorTransitions]=useState({});
  const [incidents,setIncidents]=useState([]),[selectedIncident,setSelectedIncident]=useState(null),[incidentLoading,setIncidentLoading]=useState(false),[incidentStorageReady,setIncidentStorageReady]=useState(false),[incidentStorageError,setIncidentStorageError]=useState('');
  const [historicalIndex,setHistoricalIndex]=useState(0),[historicalPlaying,setHistoricalPlaying]=useState(false),[historicalSpeed,setHistoricalSpeed]=useState(1);
  const demoRef=useRef(false),nextTime=useRef(0);
  const locked=useRef(false),lastStart=useRef(0);
  const seenPageTours=useRef(new Set());
  const appShellRef=useRef(null),presentationTourActivated=useRef(false);
  const previousSensorStates=useRef(new Map()),sensorTransitionTimer=useRef(null);
  const incidentRecorder=useRef(null);
  const incidentListPromise=useRef(null);
  if(!incidentRecorder.current)incidentRecorder.current=new IncidentRecorder();
  const recorderInitialized=useRef(false);
  const exitPresentation=async()=>{
    setPresentationMode(false);
    setPresentationMessage('');
    if(document.fullscreenElement===appShellRef.current){
      try{await document.exitFullscreen()}
      catch(fullscreenError){setPresentationMode(true);setPresentationMessage(`Could not exit browser fullscreen: ${fullscreenError.message}`);}
    }
  };
  const togglePresentationMode=()=>{
    if(presentationMode){exitPresentation();return}
    setPresentationMessage('');
    setPresentationMode(true);
  };
  const toggleFullscreen=async()=>{
    if(document.fullscreenElement===appShellRef.current){
      try{await document.exitFullscreen()}
      catch(fullscreenError){setPresentationMessage(`Could not exit browser fullscreen: ${fullscreenError.message}`);}
      return;
    }
    if(!document.fullscreenEnabled||!appShellRef.current?.requestFullscreen){
      setPresentationMessage('Fullscreen is unavailable in this browser. Presentation Mode is still active in the current window.');
      return;
    }
    try{await appShellRef.current.requestFullscreen();setPresentationMessage('')}
    catch(fullscreenError){setPresentationMessage(`Fullscreen could not be opened: ${fullscreenError.message}`);}
  };
  useEffect(()=>{
    const handleFullscreenChange=()=>{
      const active=document.fullscreenElement===appShellRef.current;
      setFullscreenActive(active);
      if(!active)setPresentationMode(current=>current?false:current);
    };
    document.addEventListener('fullscreenchange',handleFullscreenChange);
    return()=>document.removeEventListener('fullscreenchange',handleFullscreenChange);
  },[]);
  const tourSteps=useMemo(()=>{
    const source=tourScope==='all'?PRODUCT_TOUR:PRODUCT_TOUR.filter(step=>step.page===tourScope);
    const emptyStep=source.find(step=>step.emptyOnly);
    const available=source.filter(step=>!step.emptyOnly&&(tourHasIncidents||!step.requiresIncident));
    if(!tourHasIncidents&&emptyStep){
      const filtersIndex=available.findIndex(step=>step.target==='incident-filters');
      available.splice(filtersIndex<0?available.length:filtersIndex+1,0,emptyStep);
    }
    return available;
  },[tourScope,tourHasIncidents]);
  const perform=useCallback(async fn=>{if(locked.current)return;locked.current=true;setBusy(true);setError('');try{await fn()}catch(e){setError(e.message);setRunning(false)}finally{locked.current=false;setBusy(false)}},[]);
  const refresh=useCallback(async()=>{const s=await api('/api/status');setStatus(s);return s},[]);
  const loadExistingIncidents=useCallback(()=>{
    if(!incidentListPromise.current){
      incidentListPromise.current=listIncidents().catch(storageFailure=>{
        incidentListPromise.current=null;
        throw storageFailure;
      });
    }
    return incidentListPromise.current;
  },[]);
  const applyIncidentUpdate=useCallback(incident=>{
    if(!incident)return;
    const summary=incidentListItem(incident);
    setIncidents(current=>[summary,...current.filter(item=>item.id!==summary.id)]);
    setSelectedIncident(current=>current?.id===incident.id?incident:current);
  },[]);
  const recordIncidentSnapshot=useCallback(async(response,cycleEnded)=>{
    if(!recorderInitialized.current){
      setIncidentStorageError('Incident storage is not ready. Live simulation is unchanged; reconnect to retry storage initialization.');
      return;
    }
    try{
      const incident=await incidentRecorder.current.recordSnapshot(response,{cycleEnded});
      applyIncidentUpdate(incident);
      setIncidentStorageError('');
    }catch(storageFailure){
      setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Incident recording failed unexpectedly.');
    }
  },[applyIncidentUpdate]);
  useEffect(()=>{
    let cancelled=false;
    loadExistingIncidents().then(stored=>{
      if(cancelled)return;
      setIncidents(stored.map(incidentListItem));
      setIncidentStorageReady(true);
      setIncidentStorageError('');
    }).catch(storageFailure=>{
      if(cancelled)return;
      setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not load browser incident history.');
    });
    return()=>{cancelled=true};
  },[loadExistingIncidents]);
  const connect=useCallback(()=>perform(async()=>{
    const [h,m,c,s]=await Promise.all([api('/api/health'),api('/api/sensors'),api('/api/cycles'),api('/api/status')]);
    setHealth(h);setSensors(m);setCycles(c.cycles);setStatus(s);setCycleChoice(String(s.cycle_id));setHistory([]);setEvents([]);setRunning(false);demoRef.current=false;setDemo(false);nextTime.current=s.position;
    if(!recorderInitialized.current){
      try{
        await loadExistingIncidents();
        const stored=await incidentRecorder.current.initialize(createRecordingSessionId(),s.cycle_id);
        recorderInitialized.current=true;
        setIncidents(stored.map(incidentListItem));
        setIncidentStorageReady(true);
        setIncidentStorageError('');
      }catch(storageFailure){
        setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not initialize browser incident storage.');
      }
    }
  }),[loadExistingIncidents,perform]);
  useEffect(()=>{connect()},[connect]);
  const step=useCallback(()=>perform(async()=>{
    lastStart.current=performance.now();
    if(demoRef.current){
      const stage=DEMO.find(p=>p.at===nextTime.current);
      if(stage?.actions.length){for(const [path,body] of stage.actions)await post(path,body);await refresh();}
    }
    const response=await post('/api/step');
    if(response.finished){
      setRunning(false);
      try{applyIncidentUpdate(await incidentRecorder.current.interruptActive('The recording cycle ended before recovery was confirmed.'));}
      catch(storageFailure){setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not save the interrupted incident.');}
      await refresh();
      return;
    }
    nextTime.current=response.timestamp+1;
    setHistory(old=>[...old,response].slice(-60));
    setEvents(old=>[...(response.alert_events||[]).slice().reverse(),...old].slice(0,200));
    const cycleEnded=response.timestamp+1>=(status?.total_steps||60);
    setStatus(old=>old?{...old,position:response.timestamp+1,finished:cycleEnded}:old);
    await recordIncidentSnapshot(response,cycleEnded);
  }),[applyIncidentUpdate,perform,recordIncidentSnapshot,refresh,status?.total_steps]);
  useEffect(()=>{if(!running||busy||!health)return;if(status?.finished){setRunning(false);return}const id=setTimeout(step,Math.max(0,1000-(performance.now()-lastStart.current)));return()=>clearTimeout(id)},[running,busy,health,status?.finished,step]);
  useEffect(()=>{setConfig(status?.network_configs?.[selected]||initialNet)},[selected,status?.network_configs]);
  useEffect(()=>{
    if(page==='incidents'&&!incidentStorageReady&&!incidentStorageError)return;
    if(tourActive||learningOpen||seenPageTours.current.has(page))return;
    if(!PRODUCT_TOUR.some(step=>step.page===page))return;
    seenPageTours.current.add(page);
    setTourHasIncidents(incidents.length>0);
    setTourScope(page);
    setTourIndex(0);
    setTourRect(null);
    setTourError('');
    setTourActive(true);
  },[page,tourActive,learningOpen,incidentStorageReady,incidentStorageError,incidents.length]);
  useEffect(()=>{
    if(!tourActive)return;
    const step=tourSteps[tourIndex];
    if(!step)return;
    if(page!==step.page){setPage(step.page);return}
    let cancelled=false,retries=0,frame=0,timer=0,target=null;
    const updateRect=()=>{
      if(cancelled||!target)return;
      const rect=target.getBoundingClientRect();
      setTourRect({target:step.target,left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height});
    };
    const locateTarget=()=>{
      if(cancelled)return;
      target=document.querySelector(`[data-tour="${step.target}"]`);
      if(!target){
        if(retries++<90){frame=requestAnimationFrame(locateTarget);return}
        setTourError(`Could not find “${step.title}” on ${PAGES.find(p=>p.id===step.page)?.label||step.page}. You can skip the step or finish the tour.`);
        return;
      }
      setTourError('');
      target.scrollIntoView({behavior:'instant',block:'center',inline:'nearest'});
      window.addEventListener('scroll',updateRect,true);
      window.addEventListener('resize',updateRect);
      frame=requestAnimationFrame(()=>{
        if(cancelled)return;
        const rect=target.getBoundingClientRect();
        if(rect.bottom<=0||rect.top>=window.innerHeight||rect.right<=0||rect.left>=window.innerWidth){
          setTourError(`Could not bring “${step.title}” into view. You can skip the step or finish the tour.`);
          return;
        }
        updateRect();
        timer=window.setTimeout(updateRect,250);
      });
    };
    timer=window.setTimeout(()=>{frame=requestAnimationFrame(locateTarget)},200);
    return ()=>{
      cancelled=true;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener('scroll',updateRect,true);
      window.removeEventListener('resize',updateRect);
    };
  },[tourActive,tourIndex,page,tourSteps]);
  const action=(path,body={})=>perform(async()=>{await post(path,body);await refresh()});
  const reset=()=>{setRunning(false);perform(async()=>{
    if(recorderInitialized.current){
      try{applyIncidentUpdate(await incidentRecorder.current.interruptActive('Simulation reset before recovery was confirmed.'));}
      catch(storageFailure){setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not preserve the active incident before reset.');throw storageFailure;}
    }
    demoRef.current=false;setDemo(false);await post('/api/reset',cycleChoice?{cycle_id:Number(cycleChoice)}:{});setHistory([]);setEvents([]);lastStart.current=0;nextTime.current=0;
    const resetStatus=await refresh();
    await incidentRecorder.current.startSession(createRecordingSessionId(),resetStatus.cycle_id);
  })};
  const startDemo=()=>{setRunning(false);perform(async()=>{
    if(recorderInitialized.current){
      try{applyIncidentUpdate(await incidentRecorder.current.interruptActive('Guided demonstration reset before recovery was confirmed.'));}
      catch(storageFailure){setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not preserve the active incident before starting the demo.');throw storageFailure;}
    }
    demoRef.current=false;setDemo(false);await post('/api/reset',cycleChoice?{cycle_id:Number(cycleChoice)}:{});setHistory([]);setEvents([]);setSelected('pressure');setTruth(true);nextTime.current=0;lastStart.current=0;
    const resetStatus=await refresh();
    await incidentRecorder.current.startSession(createRecordingSessionId(),resetStatus.cycle_id);
    demoRef.current=true;setDemo(true);setRunning(true);
  })};
  const openIncidentRecord=useCallback(async id=>{
    setIncidentLoading(true);setIncidentStorageError('');
    try{
      const incident=await getStoredIncident(id);
      if(!incident)throw new Error('The selected incident is no longer available in browser storage.');
      setSelectedIncident(incident);setHistoricalIndex(0);setHistoricalPlaying(false);
    }catch(storageFailure){
      setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not load the selected incident.');
    }finally{setIncidentLoading(false);}
  },[]);
  const removeIncident=useCallback(async id=>{
    const record=incidents.find(incident=>incident.id===id);
    if(!record||!window.confirm(`Delete incident ${record.id}? This removes its browser-local snapshots and cannot be undone.`))return;
    try{
      await deleteStoredIncident(id);
      setIncidents(current=>current.filter(incident=>incident.id!==id));
      setSelectedIncident(current=>current?.id===id?null:current);
      setIncidentStorageError('');
    }catch(storageFailure){
      setIncidentStorageError(storageFailure instanceof Error?storageFailure.message:'Could not delete the selected incident.');
    }
  },[incidents]);
  const returnToLive=()=>{setHistoricalPlaying(false);setSelectedIncident(null);setPage('overview')};
  const openDemoCenter=()=>setPage('demo');
  const startLearning=()=>{
    const progress=readLearningProgress();
    setLearningIndex(0);setLearningComplete(progress.complete);setLearningStorageError(progress.error);setLearningOpen(true);
  };
  const skipLearning=()=>setLearningOpen(false);
  const markLearningComplete=()=>{
    setLearningComplete(true);
    try{localStorage.setItem(LEARNING_PROGRESS_KEY,'true');setLearningStorageError('');}
    catch(storageFailure){setLearningStorageError(`Learning completion could not be saved in this browser: ${storageFailure.message}`);}
  };
  const restartLearning=()=>{
    setLearningIndex(0);setLearningComplete(false);
    try{localStorage.removeItem(LEARNING_PROGRESS_KEY);setLearningStorageError('');}
    catch(storageFailure){setLearningStorageError(`Learning progress could not be reset in this browser: ${storageFailure.message}`);}
  };
  const nextLearning=()=>{if(learningIndex===LEARN_CONCEPTS.length-1)markLearningComplete();else setLearningIndex(v=>v+1)};
  const startTour=()=>{
    presentationTourActivated.current=false;
    setLearningOpen(false);setLearningComplete(false);setTourHasIncidents(incidents.length>0);setTourScope('all');setTourIndex(0);setTourRect(null);setTourError('');setSelectedIncident(null);setHistoricalPlaying(false);setTourActive(true);setPage(PRODUCT_TOUR[0].page);
  };
  const startPageTour=scope=>{
    presentationTourActivated.current=false;
    setLearningOpen(false);setTourHasIncidents(incidents.length>0);setTourScope(scope);setTourIndex(0);setTourRect(null);setTourError('');setSelectedIncident(null);setHistoricalPlaying(false);setTourActive(true);setPage(scope);
  };
  const moveTour=index=>{
    const next=tourSteps[index];
    if(!next)return;
    setTourError('');
    if(next.requiresPresentation){
      if(!presentationMode)presentationTourActivated.current=true;
      setPresentationMode(true);
    }else if(presentationTourActivated.current){
      presentationTourActivated.current=false;
      setPresentationMode(false);
    }
    if(next.page==='incidents'&&['incident-summary-cards','incident-history-table','incident-filters','incident-view','incident-delete','incident-empty-state'].includes(next.target)){
      setSelectedIncident(null);setHistoricalPlaying(false);
    }
    if(next.requiresIncident&&!['incident-view','incident-delete'].includes(next.target)&&!selectedIncident){
      const first=incidents[0];
      if(first)openIncidentRecord(first.id);
    }
    setTourIndex(index);setPage(next.page);
  };
  const finishTour=(completed=false)=>{seenPageTours.current.add(page);if(completed)PAGES.forEach(p=>seenPageTours.current.add(p.id));if(presentationTourActivated.current){presentationTourActivated.current=false;setPresentationMode(false)}setTourActive(false);setTourRect(null);setTourError('')};
  useEffect(()=>{
    const handleKeyDown=event=>{
      if(event.key!=='Escape')return;
      if(tourActive){
        seenPageTours.current.add(page);
        if(presentationTourActivated.current){presentationTourActivated.current=false;setPresentationMode(false)}
        setTourActive(false);setTourRect(null);setTourError('');
        return;
      }
      if(learningOpen){setLearningOpen(false);return}
      if(presentationMode){
        setPresentationMode(false);setPresentationMessage('');
        if(document.fullscreenElement===appShellRef.current){
          event.preventDefault();
          document.exitFullscreen().catch(fullscreenError=>{
            setPresentationMode(true);
            setPresentationMessage(`Could not exit browser fullscreen: ${fullscreenError.message}`);
          });
        }
      }
    };
    document.addEventListener('keydown',handleKeyDown);
    return()=>document.removeEventListener('keydown',handleKeyDown);
  },[tourActive,learningOpen,presentationMode,page]);
  const latest=history.at(-1), decision=latest?.decisions.find(d=>d.sensor===selected), selectedMeta=sensors.find(s=>s.id===selected), evalRow=latest?.evaluation?.find(e=>e.sensor===selected);
  useEffect(()=>{
    if(!latest)return;
    const nextStates=new Map(),changed={};
    for(const item of latest.decisions||[]){
      const previous=previousSensorStates.current.get(item.sensor);
      const supports=(item.supporting_sensors||[]).slice().sort().join('|');
      if(previous){
        if(previous.status!==item.status){
          if(item.status==='OBSERVED'&&previous.status!=='OBSERVED')changed[item.sensor]='recovery';
          else if(item.status==='INFERRED'||item.status==='UNAVAILABLE')changed[item.sensor]='failure';
        }else if(item.status==='INFERRED'&&previous.supports!==supports)changed[item.sensor]='support-change';
      }
      nextStates.set(item.sensor,{status:item.status,supports});
    }
    previousSensorStates.current=nextStates;
    if(Object.keys(changed).length){
      setSensorTransitions(changed);
      window.clearTimeout(sensorTransitionTimer.current);
      sensorTransitionTimer.current=window.setTimeout(()=>setSensorTransitions({}),1200);
    }
  },[latest?.timestamp]);
  useEffect(()=>()=>window.clearTimeout(sensorTransitionTimer.current),[]);
  const inferred=history.flatMap(f=>f.evaluation||[]).filter(e=>e.sensor===selected&&e.status==='INFERRED'&&finite(e.absolute_error));
  const covered=inferred.filter(e=>typeof e.interval_covered==='boolean');
  const mae=inferred.length?inferred.reduce((a,e)=>a+e.absolute_error,0)/inferred.length:null;
  const coverage=covered.length?100*covered.filter(e=>e.interval_covered).length/covered.length:null;
  const alerts=[...(latest?.active_alerts||[])].sort((a,b)=>(priority[a.severity]??9)-(priority[b.severity]??9)||(a.sensor==='system'?-1:0)-(b.sensor==='system'?-1:0));
  const systemAlert=alerts.find(a=>a.sensor==='system'&&a.severity==='CRITICAL');
  const globalCritical=alerts.find(a=>a.severity==='CRITICAL');
  const label=id=>sensors.find(s=>s.id===id)?.label||id;
  const disable=busy||!health;
  const manualDisabled=disable||demo;
  const summary=latest?.summary;
  const activePage=PAGES.find(p=>p.id===page)||PAGES[0];
  const usableOutputs=(summary?.observed??0)+(summary?.inferred??0);
  const systemHealth=health===null?'Connecting':!health?'Offline':!latest?'Awaiting data':globalCritical?'Critical':alerts.some(a=>a.severity==='WARNING')||summary?.unavailable>0?'Degraded':'Operational';
  const systemHealthTone=systemHealth==='Offline'||systemHealth==='Critical'?'bad':systemHealth==='Degraded'?'warn':systemHealth==='Operational'?'good':'muted';
  const networkRows=sensors.map(s=>({sensor:s,metrics:latest?.network_metrics?.[s.id],recent:latest?.recent_network?.[s.id]}));
  const recentReliability=networkRows.map(r=>r.recent?.recent_network_reliability).filter(finite);
  const meanReliability=recentReliability.length?recentReliability.reduce((a,v)=>a+v,0)/recentReliability.length:null;
  const activeTourStep=tourSteps[tourIndex];
  return <>
  <div ref={appShellRef} className={`app-shell ${sidebarCollapsed?'is-collapsed':''} ${presentationMode?'presentation-active':''}`}>
    <aside className="sidebar">
      <div className="sidebar-brand"><span className="logo">S<span>F</span></span><div className="brand-copy"><strong>SenseFusion</strong><small>CONTROL CENTER</small></div></div>
      <div className="sidebar-caption">MONITORING</div>
      <nav className="side-nav" aria-label="Main navigation">{PAGES.map(p=><button key={p.id} className={`nav-item ${page===p.id?'active':''}`} aria-label={p.label} aria-current={page===p.id?'page':undefined} title={sidebarCollapsed?p.label:undefined} data-tour={p.id==='incidents'?'incident-nav':undefined} onClick={()=>setPage(p.id)}><NavIcon name={p.icon}/><span className="nav-label">{p.short}</span>{p.id==='operator'&&alerts.length>0&&<span className="nav-count">{alerts.length}</span>}</button>)}</nav>
      <div className="sidebar-caption onboarding-caption">GETTING STARTED</div>
      <div className="onboarding-nav"><button className={`nav-item ${learningOpen?'active':''}`} aria-label="Learn the Concepts" title={sidebarCollapsed?'Learn the Concepts':undefined} data-tour="learning-entry" onClick={startLearning}><NavIcon name="learn"/><span className="nav-label">Learn the Concepts</span></button><button className={`nav-item ${tourActive?'active':''}`} aria-label="Take Product Tour" title={sidebarCollapsed?'Take Product Tour':undefined} onClick={startTour}><NavIcon name="tour"/><span className="nav-label">Take Product Tour</span></button></div>
      <div className="sidebar-bottom"><span className={`connection-dot ${health?'online':health===null?'paused':'offline'}`}/><span className="sidebar-connection">{health?'API connected':health===null?'Checking API':'API unavailable'}</span><button className="collapse-button" data-tour="sidebar-collapse" onClick={()=>setSidebarCollapsed(v=>!v)} aria-label={sidebarCollapsed?'Expand sidebar':'Collapse sidebar'}>{sidebarCollapsed?'›':'‹'}</button></div>
    </aside>
    <div className="app-main">
      <header className="topbar"><div className="topbar-title"><span className="eyebrow">SENSEFUSION / {activePage.short.toUpperCase()}</span><strong>{activePage.label}</strong></div><div className="global-controls"><Tag kind="muted" tourId="simulation-mode">SIMULATION · RECORDED DATA</Tag><Tag kind={health?'good':health===null?'muted':'bad'} tourId="api-status"><span className="status-dot"/>{health?'API ONLINE':health===null?'CONNECTING':'API OFFLINE'}</Tag><label className="cycle global-cycle" data-tour="cycle-selection"><span>Recording</span><select value={cycleChoice} disabled={disable||running||demo} onChange={e=>setCycleChoice(e.target.value)}>{cycles.map(c=><option key={c} value={c}>{c}</option>)}</select></label><div className="replay-position" data-tour="replay-position"><small>REPLAY</small><strong>{status?.position??0}<span>/{status?.total_steps??60}s</span></strong></div><div className="global-buttons" data-tour="replay-controls"><button className="primary" disabled={disable||status?.finished} onClick={()=>setRunning(v=>!v)}>{running?'❚❚ Pause':'▶ Start'}</button><button disabled={disable||running||status?.finished} onClick={step}>Step +1</button><button disabled={disable} onClick={reset}>Reset</button></div><button className={`global-alert ${globalCritical?'has-alert':''}`} data-tour="critical-alerts" onClick={()=>setPage('operator')} title={globalCritical?.message||'No critical alerts'}><span className="alert-mark">!</span><span>{globalCritical?'Critical alert':'No critical alert'}</span></button><button type="button" className={`presentation-toggle ${presentationMode?'active':''}`} data-tour="presentation-mode" aria-pressed={presentationMode} onClick={togglePresentationMode}>{presentationMode?'Exit Presentation':'Presentation Mode'}</button></div></header>
      <div className="global-progress"><div style={{width:`${100*(status?.position||0)/(status?.total_steps||60)}%`}}/></div>
      <main key={page} className={`page-content ${presentationMode?'presentation-page':''}`}>
        {error&&<div role="alert" className="error"><strong>Request failed:</strong> {error} <button disabled={busy} onClick={connect}>Reconnect</button></div>}
        {incidentStorageError&&page!=='incidents'&&<div role="alert" className="error"><strong>Incident history:</strong> {incidentStorageError} Open Incident Replay &amp; Analysis for details.</div>}
        <section className="page-heading"><div><div className="eyebrow">INDUSTRIAL MONITORING / OPERATIONS</div><h1>{activePage.label}</h1><p>{activePage.description}</p></div><div className="page-state"><span className={`connection-dot ${running?'online':'paused'}`}/><span>{status?.finished?'Cycle complete':busy?'Processing':running?'Replay running':'Replay paused'}</span><small>Cycle {status?.cycle_id??'—'}</small></div></section>

        {page==='overview'&&<>
          <section className={`overview-health-strip ${systemHealthTone}`} data-tour="system-health" aria-live="polite"><div className="overview-health-indicator"><span className="status-dot"/><span><small>OVERALL SYSTEM HEALTH</small><strong>{systemHealth}</strong></span></div><span className="overview-health-context">{health?'API connected':health===null?'Checking API connection':'API unavailable'} · {status?.finished?'Cycle complete':running?'Replay running':'Replay paused'} · Cycle {status?.cycle_id??'—'}</span></section>
          <section className="metrics overview-metrics"><Metric label="Observed" value={summary?.observed??'—'} sub="Accepted measurements" kind="good"/><Metric label="AI inferred" value={summary?.inferred??'—'} sub="Estimates · not observations" kind="warn"/><Metric label="Unavailable" value={summary?.unavailable??'—'} sub="No reliable estimate" kind="bad" tourId="unavailable-count"/><Metric label="Monitoring availability" value={summary?`${usableOutputs}/${sensors.length}`:'—'} sub="Observed + inferred outputs" kind="good" tourId="monitoring-availability"/><Metric label="Python processing" value={finite(latest?.latency_ms)?`${fmt(latest.latency_ms,0)} ms`:'—'} sub="Backend pipeline only"/><Metric label="Critical alerts" value={summary?.critical_alerts??'—'} sub="Current active alerts" kind={summary?.critical_alerts?'bad':''}/></section>
          <ReplayWaiting health={health} latest={latest} status={status} running={running} onStart={()=>setRunning(true)} onLearn={startLearning} onDemo={openDemoCenter}/>
          {systemAlert&&<div className="critical-banner"><strong>CRITICAL · {systemAlert.message}</strong><p>{systemAlert.recommendation}</p></div>}
          <div className="section-title"><div><div className="eyebrow">CURRENT SENSOR OUTPUTS</div><h2>Live monitoring</h2></div><button className="text-button" onClick={()=>setPage('sensors')}>Sensor intelligence <span>→</span></button></div>
          <SensorCards sensors={sensors} latest={latest} history={history} selected={selected} transitions={sensorTransitions} onSelect={id=>{setSelected(id);setPage('sensors')}}/>
          <SystemFlow sensors={sensors} latest={latest} selected={selected} transitions={sensorTransitions} onSelect={setSelected}/>
          <div className="overview-lower"><section className="panel compact-graph" data-tour="overview-live-graph"><div className="panel-head"><div><div className="eyebrow">LIVE MEASUREMENT HISTORY</div><h3>{selectedMeta?.label||'Sensor'} <small>{selectedMeta?.unit}</small></h3></div><button onClick={()=>setPage('sensors')}>Open details</button></div>{selectedMeta&&<Trace history={history} sensor={selectedMeta} truth={false} total={status?.total_steps||60}/>}</section><ActiveAlerts alerts={alerts} systemAlert={systemAlert} label={label} latest={latest} tourId="overview-critical-summary"/></div>
          <SystemExplanation health={health} latest={latest} status={status} running={running} sensors={sensors} alerts={alerts} systemAlert={systemAlert} label={label}/>
          <section className="quick-access compact-quick-access" data-tour="overview-quick-access"><div><div className="eyebrow">QUICK ACCESS</div><h3>Operations workspaces</h3></div><nav className="quick-links" aria-label="Quick access workspaces">{PAGES.filter(p=>p.id!=='overview').map(p=><button key={p.id} aria-label={`Open ${p.label}`} onClick={()=>setPage(p.id)}><NavIcon name={p.icon}/><span><strong>{p.label}</strong></span><b aria-hidden="true">→</b></button>)}</nav></section>
        </>}

        {page==='sensors'&&<>
          <div className="sensor-picker" data-tour="sensor-selection"><div><div className="eyebrow">SELECT SENSOR</div><h2>{selectedMeta?.label||'Sensor'} <small>{selectedMeta?.unit}</small></h2></div><select aria-label="Selected sensor" value={selected} onChange={e=>setSelected(e.target.value)}>{sensors.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
          <SensorCards sensors={sensors} latest={latest} history={history} selected={selected} transitions={sensorTransitions} onSelect={setSelected}/>
          <div className="intelligence-grid"><Comparison latest={latest} history={history} sensors={sensors} selected={selected}/><FusionMap latest={latest} sensors={sensors} selected={selected} supportChanged={sensorTransitions[selected]==='support-change'}/></div>
          <div className="workspace"><section className="panel graph" data-tour="measurement-graph"><div className="panel-head"><div><div className="eyebrow">MEASUREMENT HISTORY</div><h3>{selectedMeta?.label||'Sensor'} <small>{selectedMeta?.unit}</small></h3></div><label className="toggle" data-tour="ground-truth"><input type="checkbox" checked={truth} onChange={e=>setTruth(e.target.checked)}/> Show ground truth</label></div>{selectedMeta&&<Trace history={history} sensor={selectedMeta} truth={truth} total={status?.total_steps||60}/>}<div className="detail-grid"><Metric label="Received value" value={fmt(latest?.measurements?.[selected],4)} sub={selectedMeta?.unit}/><Metric label="Prediction interval" value={decision?.status==='INFERRED'?`${fmt(decision.lower_bound)} – ${fmt(decision.upper_bound)}`:'—'} sub="Empirical; not guaranteed" tourId="uncertainty-interval"/><Metric label="Reconstruction model" value={decision?.model_type||'—'} sub={decision?.quality_flag||'No inference flag'} tourId="reconstruction-model"/></div><div className="support" data-tour="supporting-sensors"><span className="eyebrow">SUPPORTING MODALITIES</span><div>{decision?.supporting_sensors?.length?decision.supporting_sensors.map(s=><Tag key={s} kind="good">{label(s)}</Tag>):<span className="small">No supporting models in use.</span>}</div></div>{truth&&<div className="eval"><h4>Simulation evaluation · evaluation-only ground truth</h4><div className="detail-grid"><Metric label="Recorded actual" value={fmt(evalRow?.actual,4)} sub={selectedMeta?.unit}/><Metric label="Inferred MAE" value={fmt(mae,4)} sub={`${inferred.length} inferred samples`}/><Metric label="Interval coverage" value={finite(coverage)?`${fmt(coverage,1)}%`:'—'} sub={`${covered.length} evaluated intervals`}/></div></div>}</section>
            <div className="sensor-controls"><section className="panel control-panel" data-tour="fault-injection"><div className="eyebrow">SENSOR FAULT CONTROLS</div><h3>{selectedMeta?.label||'Sensor'}</h3><p className="small">Changes affect subsequent replay steps. Fault injection is disabled during guided demo automation.</p><div className="field-row"><select value={fault} onChange={e=>setFault(e.target.value)}>{['missing','noise','frozen','bias'].map(f=><option key={f}>{f}</option>)}</select><button disabled={manualDisabled} onClick={()=>action('/api/fault',{sensor:selected,fault})}>Inject fault</button><button data-tour="sensor-restoration" disabled={manualDisabled} onClick={()=>action('/api/restore',{sensor:selected})}>Restore sensor</button></div><p className="small">Configured fault: {status?.sensor_faults?.[selected]||'—'}</p><hr/><div className="eyebrow">RECALIBRATION STATUS</div><p className="small" data-tour="recalibration">{latest?.calibration_events?.length??0} calibration updates accepted at the latest step. Bias correction on the selected output: {fmt(decision?.bias_correction,4)}. Ground truth is not used by inference.</p></section><NetworkTuning config={config} setConfig={setConfig} status={status} selected={selected} sensorLabel={selectedMeta?.label||selected} disabled={manualDisabled} action={action}/><section className="panel control-panel"><div className="eyebrow">SYSTEM RESTORATION</div><div className="stack" data-tour="sensor-restoration"><button data-tour="sensor-restoration-all" disabled={manualDisabled} onClick={()=>action('/api/restore-all')}>Restore all measurements</button><button disabled={manualDisabled} onClick={()=>action('/api/network/restore-all')}>Restore all network links</button></div></section></div></div>
        </>}

        {page==='network'&&<>
          <section className="metrics network-metrics"><Metric label="Average recent delivery" value={finite(meanReliability)?`${fmt(meanReliability,1)}%`:'—'} sub="Mean across sensor links" kind={finite(meanReliability)&&meanReliability>=95?'good':'warn'}/><Metric label="Network transmission" value={finite(latest?.network_metrics?.[selected]?.average_latency_ms)?`${fmt(latest.network_metrics[selected].average_latency_ms,1)} ms`:'—'} sub="Simulated link timing"/><Metric label="Jitter" value={finite(latest?.network_metrics?.[selected]?.jitter_ms)?`${fmt(latest.network_metrics[selected].jitter_ms,1)} ms`:'—'} sub="Selected link · simulated"/><Metric label="Python processing" value={finite(latest?.latency_ms)?`${fmt(latest.latency_ms,0)} ms`:'—'} sub="Actual backend pipeline"/></section>
          <div className="network-layout"><div><NetworkTopology sensors={sensors} latest={latest} onSelect={setSelected}/><section className="panel network" data-tour="network-telemetry"><div className="panel-head"><div><div className="eyebrow">PER-SENSOR DELIVERY TELEMETRY</div><h3>Network health</h3></div><Tag>VIRTUAL CLOCK</Tag></div><div className="table-wrap"><table><thead><tr>{['Sensor','Packet status','On-time / expected','Recent delivery','Configured packet loss','Deadline misses','Transmission latency','Jitter','Late / duplicate / out of order','Stale age'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{networkRows.map(({sensor:s,metrics:n,recent:r})=><tr key={s.id} className={selected===s.id?'selected-row':''} onClick={()=>setSelected(s.id)}><td>{s.label}</td><td><Tag kind={n?.current_packet_status==='ON_TIME'?'good':n?'bad':'muted'}>{n?.current_packet_status?.replaceAll('_',' ')||'—'}</Tag></td><td>{n?`${n.on_time_packets} / ${n.expected_packets}`:'—'}</td><td>{fmt(r?.recent_network_reliability,1)}%</td><td>{finite(status?.network_configs?.[s.id]?.drop_rate)?`${fmt(status.network_configs[s.id].drop_rate*100,0)}%`:'—'}</td><td>{n?.deadline_misses??'—'}</td><td>{fmt(n?.average_latency_ms,1)} ms</td><td>{fmt(n?.jitter_ms,1)} ms</td><td>{n?`${n.late_packets} / ${n.duplicate_packets} / ${n.out_of_order_packets}`:'—'}</td><td>{fmt(n?.staleness_seconds,0)} s</td></tr>)}</tbody></table></div><p className="small network-note">Configured loss is the active simulation setting. Latency and jitter are virtual network metrics; processing latency measures the Python pipeline and is shown separately.</p></section></div><NetworkTuning config={config} setConfig={setConfig} status={status} selected={selected} sensorLabel={selectedMeta?.label||selected} disabled={manualDisabled} action={action}/></div>
        </>}

        {page==='operator'&&<div className="operator-grid"><ActiveAlerts alerts={alerts} systemAlert={systemAlert} label={label} latest={latest}/><EventHistory events={events} label={label} latest={latest} decision={decision}/><section className="panel operator-guidance"><div className="eyebrow">OPERATOR GUIDANCE</div><h3>Interpretation and recovery</h3><p data-tour="maintenance-guidance">Recommendations are troubleshooting suggestions, not confirmed root-cause diagnoses. A recovery or resolution event is displayed when reported by the live simulation.</p><div className="operator-summary"><Metric label="Active alerts" value={alerts.length} sub="Current API-reported alerts" kind={alerts.length?'warn':'good'}/><Metric label="Recorded events" value={events.length} sub="Escalation, resolution and recovery"/><Metric label="Current critical" value={systemAlert?'Yes':'No'} sub="System-wide alert status" kind={systemAlert?'bad':'good'}/></div></section></div>}

        {page==='incidents'&&<IncidentReplay
          incidents={incidents}
          selectedIncident={selectedIncident}
          incidentLoading={incidentLoading}
          incidentStorageError={incidentStorageError}
          sensors={sensors}
          onOpenIncident={openIncidentRecord}
          onDeleteIncident={removeIncident}
          onReturnToLive={returnToLive}
          onNavigateToDemo={openDemoCenter}
          onStartPageTour={()=>startPageTour('incidents')}
          replayIndex={historicalIndex}
          setReplayIndex={setHistoricalIndex}
          replayPlaying={historicalPlaying}
          setReplayPlaying={setHistoricalPlaying}
          replaySpeed={historicalSpeed}
          setReplaySpeed={setHistoricalSpeed}
        />}

        {page==='analytics'&&<>
          <div className="analytics-separation"><span className="live-indicator"/><div><strong>Live replay evaluation</strong><small>Computed from current API response and displayed history; not an offline benchmark.</small></div></div>
          <section className="metrics analytics-metrics"><Metric label={`${selectedMeta?.label||'Selected sensor'} inferred MAE`} value={fmt(mae,4)} sub={`${inferred.length} inferred evaluation samples · ${selectedMeta?.unit||''}`} tourId="live-mae"/><Metric label="Prediction interval coverage" value={finite(coverage)?`${fmt(coverage,1)}%`:'—'} sub={`${covered.length} evaluated intervals · empirical`} tourId="interval-coverage"/><Metric label="Latest inference latency" value={finite(latest?.latency_ms)?`${fmt(latest.latency_ms,0)} ms`:'—'} sub="Python processing pipeline" tourId="processing-latency"/><Metric label="Selected sensor reliability" value={decision?.reliability!=null?`${decision.reliability}/100`:'—'} sub="Latest live decision"/></section>
          <section className="panel trust-mechanism" data-tour="trust-mechanism"><div className="eyebrow">OFFLINE VALIDATION · DUAL-TRUST MECHANISM</div><h3>Raw delivery vs usable reconstructed output</h3><p className="small">The benchmark scenarios below compare raw packet availability with SenseFusion output availability alongside interval coverage and reconstruction error. Raw availability is not a quality guarantee; inferred availability is not verified accuracy.</p></section><Benchmarks/><section className="panel limitations" data-tour="known-limitations"><div className="eyebrow">KNOWN LIMITATIONS</div><h3>Read results in context</h3><ul><li>Prediction interval coverage is empirical and is not guaranteed.</li><li>Shared network degradation exposes a conservative trust-policy limitation; offline availability figures must not be interpreted as universal guarantees.</li><li>Recorded hydraulic data and virtual network conditions are simulated, not live industrial hardware.</li><li>Inferred output availability does not establish verified accuracy; live error and coverage require evaluation samples.</li></ul></section>
        </>}

        {page==='demo'&&<>
          <section className="demo-intro panel" data-tour="demo-controls"><div><div className="eyebrow">PRESENTATION MODE · REAL BACKEND REPLAY</div><h2>{demo?'Guided demonstration in progress':'Show the complete system'}</h2><p>Replay the existing sensor and network failure sequence. Decisions, alerts and measurements below come from the API; no demo output is fabricated.</p></div><button className="primary demo-launch" disabled={disable} onClick={startDemo}>{demo?'Restart guided demo':'▶ Run guided demo'}</button></section>
          <DemoPanel demo={demo} latest={latest} status={status}/>
          {demo&&<div className="demo-progress"><span>DEMONSTRATION PROGRESS</span><strong>{status?.position??0} / {status?.total_steps??60} seconds</strong><div className="progress"><div style={{width:`${100*(status?.position||0)/(status?.total_steps||60)}%`}}/></div><p className="small">Current stage: {status?.finished?'Demo complete':DEMO.filter(p=>p.at<=(latest?.timestamp??-1)).at(-1)?.name||'Normal operation'}</p></div>}
          <div className="intelligence-grid"><Comparison latest={latest} history={history} sensors={sensors} selected={selected} tourId="demo-comparison"/><FusionMap latest={latest} sensors={sensors} selected={selected} supportChanged={sensorTransitions[selected]==='support-change'}/></div>
          <div className="demo-live-grid"><section className="panel graph" data-tour="demo-reconstruction"><div className="panel-head"><div><div className="eyebrow">LIVE RECONSTRUCTION</div><h3>{selectedMeta?.label||'Sensor'} <small>{selectedMeta?.unit}</small></h3></div></div>{selectedMeta&&<Trace history={history} sensor={selectedMeta} truth={truth} total={status?.total_steps||60}/>}</section><ActiveAlerts alerts={alerts} systemAlert={systemAlert} label={label} latest={latest}/></div>
          <section className="panel demo-recovery" data-tour="demo-recovery"><div className="eyebrow">RECOVERY CONFIRMATION</div><h3>Operator events</h3><p className="small">Restoration and recovery are shown only when reported in the API event history.</p><EventHistory events={events.filter(e=>e.event==='RECOVERY_CONFIRMED'||e.event==='RESOLVED')} label={label} latest={latest} decision={decision}/></section>
        </>}
        {presentationMode&&<PresentationDashboard
          health={health}
          latest={latest}
          status={status}
          running={running}
          setRunning={setRunning}
          disable={disable}
          step={step}
          reset={reset}
          startDemo={startDemo}
          demo={demo}
          sensors={sensors}
          history={history}
          selected={selected}
          onSelect={setSelected}
          transitions={sensorTransitions}
          truth={truth}
          alerts={alerts}
          systemAlert={systemAlert}
          label={label}
          selectedMeta={selectedMeta}
          decision={decision}
          events={events}
          systemHealth={systemHealth}
          systemHealthTone={systemHealthTone}
          presentationMessage={presentationMessage}
          onExit={exitPresentation}
          onFullscreen={toggleFullscreen}
          fullscreen={fullscreenActive}
        />}
        <footer>SenseFusion · Research prototype · Recorded hydraulic data with simulated sensor and network faults. Recommendations are troubleshooting guidance, not safety authorization.</footer>
      </main>
    </div>
  </div>
  <LearningDialog open={learningOpen} index={learningIndex} complete={learningComplete} storageError={learningStorageError} onPrevious={()=>setLearningIndex(v=>Math.max(0,v-1))} onNext={nextLearning} onSkip={skipLearning} onFinish={markLearningComplete} onTakeTour={startTour} onRestart={restartLearning}/>
  {tourActive&&activeTourStep&&<ProductTourOverlay step={activeTourStep} index={tourIndex} total={tourSteps.length} scope={tourScope} rect={tourRect} error={tourError} onPrevious={()=>moveTour(Math.max(0,tourIndex-1))} onNext={()=>moveTour(Math.min(tourSteps.length-1,tourIndex+1))} onSkip={()=>finishTour()} onFinish={()=>finishTour(tourScope==='all'&&tourIndex===tourSteps.length-1)} onAction={()=>{finishTour();openDemoCenter()}}/>}
  </>;
}