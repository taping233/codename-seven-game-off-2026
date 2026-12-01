export const isLingangMapPerfEnabled = typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('perfProbe') === '1';
const reports = new WeakMap();
const stageLimit = 128;
const drawLimit = 60;

export function markLingangMapPerf(game, stage, detail = {}) {
  if (!isLingangMapPerfEnabled || !game || !game.runActive) return;
  const run = game.discoveredPairs || game.layerData;
  let report = reports.get(game);
  if (!report || report.run !== run) {
    report = { run, events: [], draws: [] };
    reports.set(game, report);
  }
  const events = report.events;
  const time = performance.now();
  const floor = game.layerIdx + 1;
  // Continuous draw samples have their own retention budget, so they cannot evict a load or input phase.
  if (stage === 'map-draw') {
    if (time - (report.draws.at(-1)?.time ?? -Infinity) < 64) return;
    report.draws.push({ stage, time, floor, ...detail });
    if (report.draws.length > drawLimit) report.draws.shift();
    return;
  }
  if (stage === 'map-input' || stage === 'required-ready') report.nextFrame = { stage, time, floor };
  if (stage === 'frame-submitted') {
    if (report.nextFrame?.floor !== floor) return;
    detail = { ...detail, from:report.nextFrame.stage, elapsedMs:time - report.nextFrame.time };
    report.nextFrame = null;
  }
  events.push({ stage, time, floor, ...detail });
  if (events.length > stageLimit) events.shift();
}

export function readLingangMapPerf(game) {
  const report = reports.get(game);
  return report ? [...report.events, ...report.draws].sort((a,b) => a.time - b.time).map(event => ({ ...event })) : [];
}
