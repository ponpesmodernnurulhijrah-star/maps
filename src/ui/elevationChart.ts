import type { ElevationProfile, InclineSeverity } from '../tour/types';

export interface ElevationChartLabels {
  title: string;
  loadingText: string;
  unavailableText: string;
  ascentLabel: string;
  maxGradeLabel: string;
  rangeLabel: string;
  difficultyEasy: string;
  difficultyModerate: string;
  difficultyChallenging: string;
  steepWarningSingular: string;
  steepWarningPlural: string;
  flatShort: string;
  moderateShort: string;
  steepShort: string;
  gradeUnit: string;
  sourceAttribution: string;
}

const SEVERITY_STROKE: Record<InclineSeverity, string> = {
  flat: '#059669',
  moderate: '#d97706',
  steep: '#dc2626',
};

export function renderElevationCard(
  container: HTMLElement,
  profile: ElevationProfile | null,
  loading: boolean,
  labels: ElevationChartLabels,
  selectedStopId: string | null,
  onSelectStop: (stopId: string) => void
): void {
  container.innerHTML = '';
  if (!loading && !profile) return;

  const card = document.createElement('div');
  card.dataset.testid = 'elevation-profile-card';
  card.className = 'liquid-glass spring-card rounded-3xl p-3.5 space-y-2.5';

  // Header row
  const header = document.createElement('div');
  header.className = 'flex items-center justify-between gap-2 flex-wrap';

  const titleEl = document.createElement('div');
  titleEl.className = 'text-xs font-bold uppercase tracking-wider text-stone-700 flex items-center gap-1.5';
  titleEl.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 19l6-10 5 6 4-5 3 9H3z"></path>
    </svg>
    <span>${escapeHtml(labels.title)}</span>
  `;
  header.appendChild(titleEl);

  if (loading && !profile) {
    card.appendChild(header);
    const loadingMsg = document.createElement('p');
    loadingMsg.className = 'text-xs text-stone-500';
    loadingMsg.textContent = labels.loadingText;
    card.appendChild(loadingMsg);
    container.appendChild(card);
    return;
  }

  if (!profile || profile.points.length < 2) {
    return;
  }

  // Difficulty pill
  const diffBadge = document.createElement('span');
  const diffMeta =
    profile.difficulty === 'challenging'
      ? { text: labels.difficultyChallenging, cls: 'bg-red-100/90 text-red-900 border-red-200' }
      : profile.difficulty === 'moderate'
      ? { text: labels.difficultyModerate, cls: 'bg-amber-100/90 text-amber-900 border-amber-200' }
      : { text: labels.difficultyEasy, cls: 'bg-emerald-100/90 text-emerald-900 border-emerald-200' };
  diffBadge.className = `px-2 py-0.5 rounded-xl border text-[10px] font-bold uppercase tracking-wide ${diffMeta.cls}`;
  diffBadge.textContent = diffMeta.text;
  header.appendChild(diffBadge);
  card.appendChild(header);

  // Metrics Grid
  const stats = document.createElement('div');
  stats.className = 'grid grid-cols-3 gap-2 text-center bg-white/50 border border-white/75 rounded-2xl py-2 px-2';
  stats.innerHTML = `
    <div>
      <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(labels.ascentLabel)}</div>
      <div class="font-mono-num text-sm font-bold text-stone-900">+${profile.totalAscentMeters} m</div>
    </div>
    <div>
      <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(labels.maxGradeLabel)}</div>
      <div class="font-mono-num text-sm font-bold ${profile.maxSteepGradePercent >= 8 ? 'text-red-700' : 'text-orange-800'}">${profile.maxSteepGradePercent.toFixed(1)}%</div>
    </div>
    <div>
      <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(labels.rangeLabel)}</div>
      <div class="font-mono-num text-sm font-bold text-stone-800">${Math.round(profile.minElevationMeters)}–${Math.round(profile.maxElevationMeters)} m</div>
    </div>
  `;
  card.appendChild(stats);

  // Interactive SVG Chart
  const svgWrap = document.createElement('div');
  svgWrap.className = 'relative w-full';

  const readoutEl = document.createElement('div');
  readoutEl.className =
    'flex items-center justify-between text-[11px] font-mono-num text-stone-600 mb-1 min-h-[16px]';
  const defaultReadout = () => {
    const startElev = profile.points[0].elevationMeters;
    const endElev = profile.points[profile.points.length - 1].elevationMeters;
    readoutEl.innerHTML = `
      <span>0.0 km → ${(profile.points[profile.points.length - 1].distanceMeters / 1000).toFixed(2)} km</span>
      <span>${startElev.toFixed(0)}m → ${endElev.toFixed(0)}m</span>
    `;
  };
  defaultReadout();

  const W = 380;
  const H = 128;
  const padL = 34;
  const padR = 12;
  const padT = 16;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxDist = Math.max(10, profile.points[profile.points.length - 1].distanceMeters);
  const elevSpanRaw = Math.max(6, profile.maxElevationMeters - profile.minElevationMeters);
  const minElevPlot = profile.minElevationMeters - elevSpanRaw * 0.12;
  const maxElevPlot = profile.maxElevationMeters + elevSpanRaw * 0.16;
  const elevPlotSpan = Math.max(4, maxElevPlot - minElevPlot);

  const toX = (distMeters: number) => padL + (distMeters / maxDist) * plotW;
  const toY = (elevMeters: number) =>
    padT + plotH - ((elevMeters - minElevPlot) / elevPlotSpan) * plotH;

  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', labels.title);
  svg.setAttribute('class', 'w-full h-[132px] overflow-visible select-none');

  // Defs for gradient area under curve
  const defs = document.createElementNS(svgNs, 'defs');
  const grad = document.createElementNS(svgNs, 'linearGradient');
  grad.setAttribute('id', 'elevAreaGrad');
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '0');
  grad.setAttribute('y2', '1');
  const stop1 = document.createElementNS(svgNs, 'stop');
  stop1.setAttribute('offset', '0%');
  stop1.setAttribute('stop-color', '#ea580c');
  stop1.setAttribute('stop-opacity', '0.32');
  const stop2 = document.createElementNS(svgNs, 'stop');
  stop2.setAttribute('offset', '100%');
  stop2.setAttribute('stop-color', '#ea580c');
  stop2.setAttribute('stop-opacity', '0.02');
  grad.append(stop1, stop2);
  defs.appendChild(grad);
  svg.appendChild(defs);

  // Shaded steep climb warning bands
  for (const seg of profile.steepSegments) {
    const x1 = toX(seg.startDistanceMeters);
    const x2 = Math.max(x1 + 4, toX(seg.endDistanceMeters));
    const rect = document.createElementNS(svgNs, 'rect');
    rect.setAttribute('x', x1.toFixed(1));
    rect.setAttribute('y', String(padT));
    rect.setAttribute('width', (x2 - x1).toFixed(1));
    rect.setAttribute('height', String(plotH));
    rect.setAttribute('rx', '4');
    rect.setAttribute('fill', 'rgba(220, 38, 38, 0.12)');
    svg.appendChild(rect);
  }

  // Horizontal reference grid lines (min, mid, max)
  const midElev = (profile.minElevationMeters + profile.maxElevationMeters) / 2;
  for (const val of [profile.minElevationMeters, midElev, profile.maxElevationMeters]) {
    const y = toY(val);
    const line = document.createElementNS(svgNs, 'line');
    line.setAttribute('x1', String(padL));
    line.setAttribute('x2', String(W - padR));
    line.setAttribute('y1', y.toFixed(1));
    line.setAttribute('y2', y.toFixed(1));
    line.setAttribute('stroke', 'rgba(120, 113, 108, 0.2)');
    line.setAttribute('stroke-dasharray', '3 3');
    svg.appendChild(line);

    const lbl = document.createElementNS(svgNs, 'text');
    lbl.setAttribute('x', String(padL - 5));
    lbl.setAttribute('y', (y + 3).toFixed(1));
    lbl.setAttribute('text-anchor', 'end');
    lbl.setAttribute('font-size', '9');
    lbl.setAttribute('fill', '#78716c');
    lbl.textContent = `${Math.round(val)}m`;
    svg.appendChild(lbl);
  }

  // Area fill polygon
  const areaCoords = [
    `${toX(profile.points[0].distanceMeters).toFixed(1)},${(padT + plotH).toFixed(1)}`,
    ...profile.points.map((pt) => `${toX(pt.distanceMeters).toFixed(1)},${toY(pt.elevationMeters).toFixed(1)}`),
    `${toX(profile.points[profile.points.length - 1].distanceMeters).toFixed(1)},${(padT + plotH).toFixed(1)}`,
  ];
  const areaPoly = document.createElementNS(svgNs, 'polygon');
  areaPoly.setAttribute('points', areaCoords.join(' '));
  areaPoly.setAttribute('fill', 'url(#elevAreaGrad)');
  svg.appendChild(areaPoly);

  // Colored incline segments
  for (let i = 1; i < profile.points.length; i++) {
    const prev = profile.points[i - 1];
    const curr = profile.points[i];
    const segLine = document.createElementNS(svgNs, 'line');
    segLine.setAttribute('x1', toX(prev.distanceMeters).toFixed(1));
    segLine.setAttribute('y1', toY(prev.elevationMeters).toFixed(1));
    segLine.setAttribute('x2', toX(curr.distanceMeters).toFixed(1));
    segLine.setAttribute('y2', toY(curr.elevationMeters).toFixed(1));
    segLine.setAttribute('stroke', SEVERITY_STROKE[curr.severity]);
    segLine.setAttribute('stroke-width', '2.8');
    segLine.setAttribute('stroke-linecap', 'round');
    svg.appendChild(segLine);
  }

  // Distance axis ticks (0, 50%, 100%)
  for (const frac of [0, 0.5, 1]) {
    const d = maxDist * frac;
    const tx = toX(d);
    const lbl = document.createElementNS(svgNs, 'text');
    lbl.setAttribute('x', tx.toFixed(1));
    lbl.setAttribute('y', String(H - 4));
    lbl.setAttribute('text-anchor', frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle');
    lbl.setAttribute('font-size', '9');
    lbl.setAttribute('fill', '#78716c');
    lbl.textContent = d >= 1000 ? `${(d / 1000).toFixed(1)}km` : `${Math.round(d)}m`;
    svg.appendChild(lbl);
  }

  // Numbered clickable Stop Markers along the elevation line
  for (const marker of profile.stopMarkers) {
    const mx = toX(marker.distanceMeters);
    const my = toY(marker.elevationMeters);
    const isSel = marker.stopId === selectedStopId;

    const g = document.createElementNS(svgNs, 'g');
    g.setAttribute('class', 'cursor-pointer');
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', `${marker.order}. ${marker.name} (${marker.elevationMeters}m)`);

    const circle = document.createElementNS(svgNs, 'circle');
    circle.setAttribute('cx', mx.toFixed(1));
    circle.setAttribute('cy', my.toFixed(1));
    circle.setAttribute('r', isSel ? '8.5' : '7');
    circle.setAttribute('fill', isSel ? '#c2410c' : '#1c1917');
    circle.setAttribute('stroke', '#ffffff');
    circle.setAttribute('stroke-width', '1.8');

    const num = document.createElementNS(svgNs, 'text');
    num.setAttribute('x', mx.toFixed(1));
    num.setAttribute('y', (my + 3).toFixed(1));
    num.setAttribute('text-anchor', 'middle');
    num.setAttribute('font-size', '8.5');
    num.setAttribute('font-weight', '700');
    num.setAttribute('fill', '#ffffff');
    num.textContent = String(marker.order);

    g.append(circle, num);
    g.addEventListener('click', () => onSelectStop(marker.stopId));
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelectStop(marker.stopId);
      }
    });
    svg.appendChild(g);
  }

  // Hover inspection line & dot
  const hoverLine = document.createElementNS(svgNs, 'line');
  hoverLine.setAttribute('y1', String(padT));
  hoverLine.setAttribute('y2', String(padT + plotH));
  hoverLine.setAttribute('stroke', 'rgba(28, 25, 23, 0.4)');
  hoverLine.setAttribute('stroke-dasharray', '2 2');
  hoverLine.style.display = 'none';
  svg.appendChild(hoverLine);

  const hoverDot = document.createElementNS(svgNs, 'circle');
  hoverDot.setAttribute('r', '4');
  hoverDot.setAttribute('fill', '#c2410c');
  hoverDot.setAttribute('stroke', '#ffffff');
  hoverDot.setAttribute('stroke-width', '1.5');
  hoverDot.style.display = 'none';
  svg.appendChild(hoverDot);

  svg.addEventListener('pointermove', (e) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (svgX - padL) / plotW));
    const targetDist = frac * maxDist;

    let closest = profile.points[0];
    let minDiff = Infinity;
    for (const pt of profile.points) {
      const diff = Math.abs(pt.distanceMeters - targetDist);
      if (diff < minDiff) {
        minDiff = diff;
        closest = pt;
      }
    }
    const cx = toX(closest.distanceMeters);
    const cy = toY(closest.elevationMeters);
    hoverLine.setAttribute('x1', cx.toFixed(1));
    hoverLine.setAttribute('x2', cx.toFixed(1));
    hoverLine.style.display = '';
    hoverDot.setAttribute('cx', cx.toFixed(1));
    hoverDot.setAttribute('cy', cy.toFixed(1));
    hoverDot.setAttribute('fill', SEVERITY_STROKE[closest.severity]);
    hoverDot.style.display = '';

    const sign = closest.gradePercent > 0 ? '+' : '';
    readoutEl.innerHTML = `
      <span>${(closest.distanceMeters / 1000).toFixed(2)} km · <strong>${closest.elevationMeters.toFixed(1)} m</strong></span>
      <span class="font-bold" style="color:${SEVERITY_STROKE[closest.severity]}">${escapeHtml(labels.gradeUnit)} ${sign}${closest.gradePercent.toFixed(1)}%</span>
    `;
  });

  svg.addEventListener('pointerleave', () => {
    hoverLine.style.display = 'none';
    hoverDot.style.display = 'none';
    defaultReadout();
  });

  svgWrap.append(readoutEl, svg);
  card.appendChild(svgWrap);

  // Steep climb warning callout or legend footer
  const footer = document.createElement('div');
  footer.className = 'space-y-1.5 pt-1 border-t border-stone-200/60';

  if (profile.steepSegments.length > 0) {
    const warn = document.createElement('div');
    warn.className =
      'rounded-xl bg-red-50/90 border border-red-200/80 px-2.5 py-1.5 text-[11px] font-medium text-red-900 flex items-center justify-between gap-2';
    const msgTemplate =
      profile.steepSegments.length === 1
        ? labels.steepWarningSingular
        : labels.steepWarningPlural;
    const textSpan = document.createElement('span');
    textSpan.textContent = msgTemplate
      .replace('{n}', String(profile.steepSegments.length))
      .replace('{grade}', `${profile.maxSteepGradePercent.toFixed(1)}%`);
    warn.appendChild(textSpan);
    footer.appendChild(warn);
  }

  const sourceText =
    profile.source === 'google-elevation-api'
      ? labels.sourceAttribution
      : 'Copernicus 30m DEM';
  const legendRow = document.createElement('div');
  legendRow.className = 'flex items-center justify-between gap-2 text-[10px] text-stone-500 flex-wrap';
  legendRow.innerHTML = `
    <div class="flex items-center gap-2.5">
      <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-emerald-600 inline-block"></span>${escapeHtml(labels.flatShort)}</span>
      <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-amber-600 inline-block"></span>${escapeHtml(labels.moderateShort)}</span>
      <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-red-600 inline-block"></span>${escapeHtml(labels.steepShort)}</span>
    </div>
    <span>${escapeHtml(sourceText)}</span>
  `;
  footer.appendChild(legendRow);

  card.appendChild(footer);
  container.appendChild(card);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
