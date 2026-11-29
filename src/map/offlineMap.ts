import { haversineDistanceMeters, latLngToLocalMeters } from '../tour/polyline';
import type {
  ElevationProfile,
  LatLng,
  SequencedStop,
  TourCategory,
  TourPlan,
} from '../tour/types';

export interface OfflineMapLabels {
  badgeTitle: string;
  zoomIn: string;
  zoomOut: string;
  fitRoute: string;
  gpsLocate: string;
  inclineLegendFlat: string;
  inclineLegendModerate: string;
  inclineLegendSteep: string;
  noRouteYet: string;
  northLabel: string;
}

const CATEGORY_COLOR: Record<TourCategory, string> = {
  landmark: '#c2410c',
  cafe: '#92400e',
  viewpoint: '#047857',
};

const INCLINE_COLOR = {
  flat: '#059669',
  moderate: '#d97706',
  steep: '#dc2626',
} as const;

interface StopHitTarget {
  stopId: string;
  cx: number;
  cy: number;
  r: number;
}

export class OfflineMapCanvas {
  private container: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private calloutEl: HTMLDivElement;
  private badgeEl: HTMLDivElement;
  private legendEl: HTMLDivElement;
  private controlsEl: HTMLDivElement;
  private zoomInBtn: HTMLButtonElement;
  private zoomOutBtn: HTMLButtonElement;
  private fitBtn: HTMLButtonElement;
  private gpsBtn: HTMLButtonElement;
  private resizeObserver: ResizeObserver;

  private plan: TourPlan | null = null;
  private elevation: ElevationProfile | null = null;
  private selectedStopId: string | null = null;
  private userLocation: LatLng | null = null;
  private labels: OfflineMapLabels;
  private onSelectStop?: (stopId: string) => void;

  // Pan & Zoom state in local meter coordinates relative to plan.origin
  private panX = 0; // meters East
  private panZ = 0; // meters South
  private pxPerMeter = 0.55;
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = false;
  private stopHitTargets: StopHitTarget[] = [];

  constructor(
    container: HTMLElement,
    labels: OfflineMapLabels,
    onSelectStop?: (stopId: string) => void
  ) {
    this.container = container;
    this.labels = labels;
    this.onSelectStop = onSelectStop;

    this.container.classList.add('overflow-hidden', 'select-none');

    this.canvas = document.createElement('canvas');
    this.canvas.dataset.testid = 'offline-map-canvas';
    this.canvas.className = 'w-full h-full block cursor-grab active:cursor-grabbing touch-none';
    this.ctx = this.canvas.getContext('2d')!;

    // Bottom-left selected stop / offline status callout
    this.calloutEl = document.createElement('div');
    this.calloutEl.className =
      'pointer-events-none absolute bottom-3 left-3 right-28 z-10 flex flex-col gap-1.5 items-start';

    this.badgeEl = document.createElement('div');
    this.badgeEl.className =
      'liquid-glass-hud rounded-2xl px-3 py-1.5 text-[11px] font-semibold text-stone-800 shadow-sm';
    this.badgeEl.textContent = labels.badgeTitle;

    this.legendEl = document.createElement('div');
    this.legendEl.className =
      'liquid-glass-hud rounded-xl px-2.5 py-1 text-[10px] font-semibold text-stone-700 flex flex-wrap items-center gap-2.5';

    // Bottom-right interactive zoom/fit/GPS controls
    this.controlsEl = document.createElement('div');
    this.controlsEl.className =
      'absolute bottom-3 right-3 z-10 flex flex-col gap-1.5 liquid-glass-hud rounded-2xl p-1.5';

    this.zoomInBtn = this.makeControlBtn('+', labels.zoomIn, () => this.zoomBy(1.35));
    this.zoomOutBtn = this.makeControlBtn('−', labels.zoomOut, () => this.zoomBy(1 / 1.35));
    this.fitBtn = this.makeControlBtn('⌖', labels.fitRoute, () => this.fitToRoute());
    this.gpsBtn = this.makeControlBtn('GPS', labels.gpsLocate, () => this.locateUser());
    this.gpsBtn.classList.add('text-[10px]');

    this.controlsEl.append(this.zoomInBtn, this.zoomOutBtn, this.fitBtn, this.gpsBtn);
    this.calloutEl.append(this.badgeEl, this.legendEl);
    this.container.append(this.canvas, this.calloutEl, this.controlsEl);

    this.bindPointerEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.renderLegend();
    this.resize();
  }

  private makeControlBtn(
    text: string,
    ariaLabel: string,
    onClick: () => void
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    btn.title = ariaLabel;
    btn.setAttribute('aria-label', ariaLabel);
    btn.className =
      'liquid-pill w-8 h-8 rounded-xl bg-white/85 hover:bg-white text-stone-800 font-bold text-sm flex items-center justify-center shadow-2xs';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  setLabels(labels: OfflineMapLabels): void {
    this.labels = labels;
    this.badgeEl.textContent = labels.badgeTitle;
    this.zoomInBtn.title = labels.zoomIn;
    this.zoomInBtn.setAttribute('aria-label', labels.zoomIn);
    this.zoomOutBtn.title = labels.zoomOut;
    this.zoomOutBtn.setAttribute('aria-label', labels.zoomOut);
    this.fitBtn.title = labels.fitRoute;
    this.fitBtn.setAttribute('aria-label', labels.fitRoute);
    this.gpsBtn.title = labels.gpsLocate;
    this.gpsBtn.setAttribute('aria-label', labels.gpsLocate);
    this.renderLegend();
    this.draw();
  }

  private renderLegend(): void {
    this.legendEl.innerHTML = `
      <span class="inline-flex items-center gap-1"><span class="w-2.5 h-1 rounded-full bg-emerald-600 inline-block"></span>${this.escape(this.labels.inclineLegendFlat)}</span>
      <span class="inline-flex items-center gap-1"><span class="w-2.5 h-1 rounded-full bg-amber-600 inline-block"></span>${this.escape(this.labels.inclineLegendModerate)}</span>
      <span class="inline-flex items-center gap-1"><span class="w-2.5 h-1 rounded-full bg-red-600 inline-block"></span>${this.escape(this.labels.inclineLegendSteep)}</span>
    `;
  }

  updateTour(
    plan: TourPlan | null,
    elevation: ElevationProfile | null,
    selectedStopId: string | null,
    refit = false
  ): void {
    const originChanged =
      !this.plan ||
      !plan ||
      this.plan.origin.lat !== plan.origin.lat ||
      this.plan.origin.lng !== plan.origin.lng ||
      this.plan.stops.length !== plan.stops.length;

    this.plan = plan;
    this.elevation = elevation;
    this.selectedStopId = selectedStopId;

    if (refit || originChanged) {
      this.fitToRoute();
    } else if (selectedStopId && plan) {
      const stop = plan.stops.find((s) => s.place.id === selectedStopId);
      if (stop) {
        const local = latLngToLocalMeters(stop.place.location, plan.origin);
        this.panX = local.x;
        this.panZ = local.z;
      }
      this.draw();
    } else {
      this.draw();
    }
  }

  fitToRoute(): void {
    if (!this.plan) {
      this.panX = 0;
      this.panZ = 0;
      this.pxPerMeter = 0.55;
      this.draw();
      return;
    }

    const pts = [
      { x: 0, z: 0 },
      ...this.plan.stops.map((s) => latLngToLocalMeters(s.place.location, this.plan!.origin)),
      ...this.plan.routePath.map((p) => latLngToLocalMeters(p, this.plan!.origin)),
    ];

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const pt of pts) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.z < minZ) minZ = pt.z;
      if (pt.z > maxZ) maxZ = pt.z;
    }

    const width = Math.max(280, this.container.clientWidth || 560);
    const height = Math.max(240, this.container.clientHeight || 420);
    const spanX = Math.max(180, maxX - minX);
    const spanZ = Math.max(180, maxZ - minZ);
    const usableW = Math.max(140, width - 130);
    const usableH = Math.max(140, height - 150);

    this.panX = (minX + maxX) / 2;
    this.panZ = (minZ + maxZ) / 2;
    this.pxPerMeter = Math.max(0.14, Math.min(2.6, Math.min(usableW / spanX, usableH / spanZ)));
    this.draw();
  }

  zoomBy(factor: number): void {
    this.pxPerMeter = Math.max(0.1, Math.min(4.2, this.pxPerMeter * factor));
    this.draw();
  }

  locateUser(): void {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.userLocation = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        if (this.plan) {
          const local = latLngToLocalMeters(this.userLocation, this.plan.origin);
          this.panX = local.x;
          this.panZ = local.z;
          this.pxPerMeter = Math.max(this.pxPerMeter, 0.9);
        }
        this.draw();
      },
      () => {
        // Ignore denied geolocation silently in offline vector view
      },
      { enableHighAccuracy: false, timeout: 6000 }
    );
  }

  resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.dragMoved = false;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.canvas.setPointerCapture(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      if (Math.hypot(dx, dy) > 3) {
        this.dragMoved = true;
      }
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.panX -= dx / this.pxPerMeter;
      this.panZ -= dy / this.pxPerMeter;
      this.draw();
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      if (!this.dragMoved) {
        const rect = this.canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        for (let i = this.stopHitTargets.length - 1; i >= 0; i--) {
          const hit = this.stopHitTargets[i];
          if (Math.hypot(px - hit.cx, py - hit.cy) <= hit.r + 6) {
            this.onSelectStop?.(hit.stopId);
            break;
          }
        }
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        this.zoomBy(factor);
      },
      { passive: false }
    );
  }

  private toScreen(xMeters: number, zMeters: number, w: number, h: number): { x: number; y: number } {
    return {
      x: w / 2 + (xMeters - this.panX) * this.pxPerMeter,
      y: h / 2 + (zMeters - this.panZ) * this.pxPerMeter,
    };
  }

  private getSeverityForPoint(pt: LatLng): 'flat' | 'moderate' | 'steep' | null {
    if (!this.elevation || this.elevation.points.length === 0) return null;
    let best = this.elevation.points[0];
    let bestDist = Infinity;
    for (const ep of this.elevation.points) {
      const d = haversineDistanceMeters(pt, ep);
      if (d < bestDist) {
        bestDist = d;
        best = ep;
      }
    }
    return best.severity;
  }

  draw(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;

    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    // Warm cartographic paper background
    const bgGrad = ctx.createLinearGradient(0, 0, w, h);
    bgGrad.addColorStop(0, '#f7f3ea');
    bgGrad.addColorStop(1, '#ede5d5');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Adaptive metric street/contour grid (every 100m or 250m depending on zoom)
    const gridMeters = this.pxPerMeter > 0.45 ? 100 : 250;
    const halfWMeters = w / (2 * this.pxPerMeter);
    const halfHMeters = h / (2 * this.pxPerMeter);
    const startX = Math.floor((this.panX - halfWMeters) / gridMeters) * gridMeters;
    const endX = Math.ceil((this.panX + halfWMeters) / gridMeters) * gridMeters;
    const startZ = Math.floor((this.panZ - halfHMeters) / gridMeters) * gridMeters;
    const endZ = Math.ceil((this.panZ + halfHMeters) / gridMeters) * gridMeters;

    ctx.lineWidth = 1;
    for (let gx = startX; gx <= endX; gx += gridMeters) {
      const sx = this.toScreen(gx, 0, w, h).x;
      ctx.strokeStyle = gx % (gridMeters * 2) === 0 ? 'rgba(120,113,108,0.18)' : 'rgba(120,113,108,0.09)';
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
      ctx.stroke();
    }
    for (let gz = startZ; gz <= endZ; gz += gridMeters) {
      const sy = this.toScreen(0, gz, w, h).y;
      ctx.strokeStyle = gz % (gridMeters * 2) === 0 ? 'rgba(120,113,108,0.18)' : 'rgba(120,113,108,0.09)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
    }

    // Concentric distance rings around starting hub (250m, 500m, 1000m)
    const originScreen = this.toScreen(0, 0, w, h);
    ctx.save();
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = 'rgba(180, 83, 9, 0.18)';
    for (const rMeters of [250, 500, 1000]) {
      const rPx = rMeters * this.pxPerMeter;
      if (rPx > 28 && rPx < Math.max(w, h) * 1.4) {
        ctx.beginPath();
        ctx.arc(originScreen.x, originScreen.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();

    if (!this.plan) {
      ctx.fillStyle = '#57534e';
      ctx.font = '600 13px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(this.labels.noRouteYet, w / 2, h / 2);
      this.drawHudOverlays(w, h);
      return;
    }

    const pathPoints =
      this.plan.routePath.length >= 2
        ? this.plan.routePath
        : [this.plan.origin, ...this.plan.stops.map((s) => s.place.location)];

    // Halo under route path
    if (pathPoints.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      pathPoints.forEach((pt, idx) => {
        const local = latLngToLocalMeters(pt, this.plan!.origin);
        const s = this.toScreen(local.x, local.z, w, h);
        if (idx === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.stroke();

      // Colored incline segments
      for (let i = 1; i < pathPoints.length; i++) {
        const aLocal = latLngToLocalMeters(pathPoints[i - 1], this.plan.origin);
        const bLocal = latLngToLocalMeters(pathPoints[i], this.plan.origin);
        const aScr = this.toScreen(aLocal.x, aLocal.z, w, h);
        const bScr = this.toScreen(bLocal.x, bLocal.z, w, h);
        const midPt: LatLng = {
          lat: (pathPoints[i - 1].lat + pathPoints[i].lat) / 2,
          lng: (pathPoints[i - 1].lng + pathPoints[i].lng) / 2,
        };
        const sev = this.getSeverityForPoint(midPt);
        ctx.strokeStyle = sev ? INCLINE_COLOR[sev] : '#c2410c';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(aScr.x, aScr.y);
        ctx.lineTo(bScr.x, bScr.y);
        ctx.stroke();
      }

      // Direction arrows every ~N segments
      const step = Math.max(1, Math.floor(pathPoints.length / 8));
      for (let i = step; i < pathPoints.length; i += step) {
        const aLocal = latLngToLocalMeters(pathPoints[i - 1], this.plan.origin);
        const bLocal = latLngToLocalMeters(pathPoints[i], this.plan.origin);
        const aScr = this.toScreen(aLocal.x, aLocal.z, w, h);
        const bScr = this.toScreen(bLocal.x, bLocal.z, w, h);
        if (Math.hypot(bScr.x - aScr.x, bScr.y - aScr.y) < 10) continue;
        const angle = Math.atan2(bScr.y - aScr.y, bScr.x - aScr.x);
        const mx = (aScr.x + bScr.x) / 2;
        const my = (aScr.y + bScr.y) / 2;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(angle);
        ctx.fillStyle = '#1c1917';
        ctx.beginPath();
        ctx.moveTo(5, 0);
        ctx.lineTo(-4, -3.5);
        ctx.lineTo(-4, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Start Marker ("S")
    ctx.save();
    ctx.fillStyle = '#1c1917';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(originScreen.x, originScreen.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('S', originScreen.x, originScreen.y + 0.5);
    ctx.restore();

    // Stop Pins + Labels
    this.stopHitTargets = [];
    for (const stop of this.plan.stops) {
      const local = latLngToLocalMeters(stop.place.location, this.plan.origin);
      const scr = this.toScreen(local.x, local.z, w, h);
      const isSelected = stop.place.id === this.selectedStopId;
      const r = isSelected ? 16 : 13;
      const color = CATEGORY_COLOR[stop.place.category];

      if (isSelected) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(scr.x, scr.y, r + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.shadowColor = 'rgba(28, 25, 23, 0.25)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = color;
      ctx.strokeStyle = isSelected ? '#1c1917' : '#ffffff';
      ctx.lineWidth = isSelected ? 2.5 : 2;
      ctx.beginPath();
      ctx.arc(scr.x, scr.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${isSelected ? 12 : 11}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(stop.order), scr.x, scr.y + 0.5);

      // Name pill beside stop pin
      const shortName =
        stop.place.name.length > 20 ? `${stop.place.name.slice(0, 19)}…` : stop.place.name;
      ctx.font = '600 10.5px "Plus Jakarta Sans", system-ui, sans-serif';
      const tw = ctx.measureText(shortName).width;
      const lx = scr.x + r + 6;
      const ly = scr.y - 9;
      ctx.fillStyle = isSelected ? 'rgba(28, 25, 23, 0.9)' : 'rgba(255, 255, 255, 0.88)';
      this.roundRect(ctx, lx, ly, tw + 10, 18, 6);
      ctx.fill();
      ctx.fillStyle = isSelected ? '#ffffff' : '#1c1917';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(shortName, lx + 5, scr.y);
      ctx.restore();

      this.stopHitTargets.push({ stopId: stop.place.id, cx: scr.x, cy: scr.y, r });
    }

    // Live GPS blue dot if acquired
    if (this.userLocation) {
      const uLocal = latLngToLocalMeters(this.userLocation, this.plan.origin);
      const uScr = this.toScreen(uLocal.x, uLocal.z, w, h);
      ctx.save();
      ctx.fillStyle = 'rgba(37, 99, 235, 0.2)';
      ctx.beginPath();
      ctx.arc(uScr.x, uScr.y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2563eb';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(uScr.x, uScr.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    this.drawHudOverlays(w, h);
  }

  private drawHudOverlays(w: number, h: number): void {
    const ctx = this.ctx;

    // North compass badge at top-right below map HUD row
    const cx = w - 30;
    const cy = 78;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
    ctx.strokeStyle = 'rgba(120, 113, 108, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c2410c';
    ctx.font = '800 10px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.labels.northLabel, cx, cy - 3);
    ctx.beginPath();
    ctx.moveTo(cx, cy + 1);
    ctx.lineTo(cx - 4, cy + 8);
    ctx.lineTo(cx + 4, cy + 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Metric Scale Bar at top-left below map HUD row
    const targetMeters = this.pickScaleMeters(72 / this.pxPerMeter);
    const barPx = targetMeters * this.pxPerMeter;
    const bx = 14;
    const by = 82;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    this.roundRect(ctx, bx - 6, by - 16, barPx + 14, 24, 8);
    ctx.fill();
    ctx.strokeStyle = '#1c1917';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by - 4);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + barPx, by);
    ctx.lineTo(bx + barPx, by - 4);
    ctx.stroke();
    ctx.fillStyle = '#1c1917';
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      targetMeters >= 1000 ? `${targetMeters / 1000} km` : `${targetMeters} m`,
      bx + 2,
      by - 6
    );
    ctx.restore();

    // Selected Stop quick summary chip just above controls if height allows
    if (this.plan && this.selectedStopId && h > 260) {
      const stop: SequencedStop | undefined = this.plan.stops.find(
        (s) => s.place.id === this.selectedStopId
      );
      if (stop) {
        ctx.save();
        const label = `${stop.order}. ${stop.place.name} · ${stop.arrivalTimeLabel} (${stop.dwellMinutes}m)`;
        ctx.font = '600 11px "Plus Jakarta Sans", system-ui, sans-serif';
        const boxW = Math.min(w - 140, ctx.measureText(label).width + 20);
        const sx = 12;
        const sy = h - 98;
        ctx.fillStyle = 'rgba(28, 25, 23, 0.88)';
        this.roundRect(ctx, sx, sy, boxW, 26, 10);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, sx + 10, sy + 13, boxW - 20);
        ctx.restore();
      }
    }
  }

  private pickScaleMeters(approxMeters: number): number {
    const candidates = [25, 50, 100, 200, 250, 500, 1000, 2000];
    for (const c of candidates) {
      if (c >= approxMeters * 0.75) return c;
    }
    return 2000;
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  private escape(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    this.container.innerHTML = '';
  }
}
