import { registerSW } from 'virtual:pwa-register';
import type { ElevationProfile, SavedOfflineTour, TourPlan } from '../tour/types';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaState {
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isOnline: boolean;
}

const OFFLINE_TOURS_KEY = 'stratawalk_saved_tours_v1';
const OFFLINE_TOUR_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30-day GMP compliance retention window

export class PwaController {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private state: PwaState;
  private onChange: (state: PwaState) => void;

  constructor(onChange: (state: PwaState) => void) {
    this.onChange = onChange;
    const isStandalone =
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true);
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
    const isIOS = /iphone|ipad|ipod/.test(ua);

    this.state = {
      isInstallable: false,
      isInstalled: isStandalone,
      isIOS,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    };
  }

  init(): void {
    try {
      registerSW({ immediate: true });
    } catch {
      // Dev/non-SW environments continue gracefully
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      this.update({ isInstallable: true });
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.update({ isInstallable: false, isInstalled: true });
    });

    window.addEventListener('online', () => this.update({ isOnline: true }));
    window.addEventListener('offline', () => this.update({ isOnline: false }));
  }

  getState(): PwaState {
    return { ...this.state };
  }

  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!this.deferredPrompt) return 'unavailable';
    await this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      this.deferredPrompt = null;
      this.update({ isInstallable: false, isInstalled: true });
    }
    return outcome;
  }

  private update(patch: Partial<PwaState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.getState());
  }
}

export function loadSavedOfflineTours(): SavedOfflineTour[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_TOURS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedOfflineTour[];
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    const valid = parsed.filter(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.savedAt === 'number' &&
        now - item.savedAt <= OFFLINE_TOUR_TTL_MS &&
        item.plan &&
        Array.isArray(item.plan.stops)
    );
    if (valid.length !== parsed.length) {
      window.localStorage.setItem(OFFLINE_TOURS_KEY, JSON.stringify(valid));
    }
    return valid.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function saveTourOffline(
  plan: TourPlan,
  elevation: ElevationProfile | null,
  locale: string
): SavedOfflineTour[] {
  const existing = loadSavedOfflineTours();
  const id = `${plan.origin.lat.toFixed(3)}_${plan.origin.lng.toFixed(3)}_${plan.budgetMinutes}`;
  const entry: SavedOfflineTour = {
    id,
    savedAt: Date.now(),
    locale,
    plan,
    elevation,
  };
  const next = [entry, ...existing.filter((item) => item.id !== id)].slice(0, 6);
  try {
    window.localStorage.setItem(OFFLINE_TOURS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues
  }
  return next;
}

export function deleteSavedOfflineTour(id: string): SavedOfflineTour[] {
  const next = loadSavedOfflineTours().filter((item) => item.id !== id);
  try {
    window.localStorage.setItem(OFFLINE_TOURS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage issues
  }
  return next;
}

function buildInlineElevationSvg(elevation: ElevationProfile | null): string {
  if (!elevation || elevation.points.length < 2) return '';
  const W = 640;
  const H = 150;
  const padL = 40;
  const padR = 14;
  const padT = 18;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxDist = Math.max(10, elevation.points[elevation.points.length - 1].distanceMeters);
  const span = Math.max(6, elevation.maxElevationMeters - elevation.minElevationMeters);
  const minY = elevation.minElevationMeters - span * 0.12;
  const maxY = elevation.maxElevationMeters + span * 0.15;
  const spanY = Math.max(4, maxY - minY);
  const toX = (d: number) => padL + (d / maxDist) * plotW;
  const toY = (e: number) => padT + plotH - ((e - minY) / spanY) * plotH;

  const segments = elevation.points
    .slice(1)
    .map((pt, i) => {
      const prev = elevation.points[i];
      const stroke =
        pt.severity === 'steep' ? '#dc2626' : pt.severity === 'moderate' ? '#d97706' : '#059669';
      return `<line x1="${toX(prev.distanceMeters).toFixed(1)}" y1="${toY(prev.elevationMeters).toFixed(1)}" x2="${toX(pt.distanceMeters).toFixed(1)}" y2="${toY(pt.elevationMeters).toFixed(1)}" stroke="${stroke}" stroke-width="3" stroke-linecap="round"/>`;
    })
    .join('');

  const stops = elevation.stopMarkers
    .map(
      (m) =>
        `<circle cx="${toX(m.distanceMeters).toFixed(1)}" cy="${toY(m.elevationMeters).toFixed(1)}" r="8" fill="#1c1917" stroke="#fff" stroke-width="2"/><text x="${toX(m.distanceMeters).toFixed(1)}" y="${(toY(m.elevationMeters) + 3).toFixed(1)}" font-size="9" font-weight="700" fill="#fff" text-anchor="middle">${m.order}</text>`
    )
    .join('');

  return `
  <section style="background:#fff;border:1px solid #e7e5e4;border-radius:18px;padding:16px;margin-bottom:16px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong style="font-size:14px;">Elevation &amp; Incline Profile</strong>
      <span style="font-size:12px;color:#57534e;">+${elevation.totalAscentMeters} m gain · Max ${elevation.maxSteepGradePercent.toFixed(1)}% grade</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
      <text x="${padL - 6}" y="${toY(elevation.maxElevationMeters).toFixed(1)}" font-size="10" fill="#78716c" text-anchor="end">${Math.round(elevation.maxElevationMeters)}m</text>
      <text x="${padL - 6}" y="${toY(elevation.minElevationMeters).toFixed(1)}" font-size="10" fill="#78716c" text-anchor="end">${Math.round(elevation.minElevationMeters)}m</text>
      ${segments}
      ${stops}
    </svg>
  </section>`;
}

export function downloadOfflineItinerary(
  plan: TourPlan,
  elevation: ElevationProfile | null = null
): void {
  const safeName =
    plan.originName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'stratawalk-tour';

  const stopsHtml = plan.stops
    .map(
      (stop) => `
      <div style="border:1px solid #e7e5e4;border-radius:16px;padding:16px;margin-bottom:12px;background:#fff;">
        <div style="font-size:12px;color:#78716c;margin-bottom:6px;">
          Walk ${stop.walkFromPrevMinutes} min (${stop.walkFromPrevMeters} m) · ${escapeHtml(stop.arrivalTimeLabel)} – ${escapeHtml(stop.departureTimeLabel)}
        </div>
        <h3 style="margin:0 0 4px 0;font-size:17px;">${stop.order}. ${escapeHtml(stop.place.name)}</h3>
        <div style="font-size:13px;color:#57534e;margin-bottom:6px;">${escapeHtml(stop.place.primaryTypeLabel)} · ${escapeHtml(stop.place.address)}</div>
        ${stop.place.editorialSummary ? `<p style="font-size:13px;color:#44403c;margin:0 0 8px 0;">${escapeHtml(stop.place.editorialSummary)}</p>` : ''}
        ${
          stop.steps && stop.steps.length > 0
            ? `<ol style="margin:8px 0;padding-left:20px;font-size:12px;color:#57534e;">${stop.steps
                .map((s) => `<li>${escapeHtml(s.instruction)} (${s.distanceMeters} m)</li>`)
                .join('')}</ol>`
            : ''
        }
        <a href="${escapeHtml(stop.place.googleMapsUri)}" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:#c2410c;font-weight:600;">Open in Google Maps</a>
      </div>`
    )
    .join('');

  const embeddedData = JSON.stringify({
    origin: plan.origin,
    originName: plan.originName,
    stops: plan.stops.map((s) => ({
      order: s.order,
      name: s.place.name,
      category: s.place.category,
      location: s.place.location,
    })),
    routePath: plan.routePath,
  }).replace(/</g, '\\u003c');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>StrataWalk Offline · ${escapeHtml(plan.originName)}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;background:#f5f2eb;color:#1c1917;max-width:780px;margin:0 auto;padding:24px;">
  <h1 style="margin:0 0 6px 0;">StrataWalk Offline — ${escapeHtml(plan.originName)}</h1>
  <p style="margin:0 0 16px 0;color:#57534e;">${plan.stops.length} stops · ${(plan.totalDistanceMeters / 1000).toFixed(1)} km · ${plan.totalMinutes} min total</p>
  <section style="background:#fff;border:1px solid #e7e5e4;border-radius:18px;padding:12px;margin-bottom:16px;">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
      <strong style="font-size:14px;">Interactive Offline Route Map (Drag &amp; Wheel Zoom)</strong>
      <div>
        <button id="zi" style="padding:4px 10px;border-radius:8px;border:1px solid #d6d3d1;background:#fafaf9;cursor:pointer;">+</button>
        <button id="zo" style="padding:4px 10px;border-radius:8px;border:1px solid #d6d3d1;background:#fafaf9;cursor:pointer;">−</button>
        <button id="fit" style="padding:4px 10px;border-radius:8px;border:1px solid #d6d3d1;background:#fafaf9;cursor:pointer;">Fit</button>
      </div>
    </div>
    <canvas id="offlineMap" width="720" height="320" style="width:100%;height:320px;border-radius:12px;background:#f7f3ea;display:block;cursor:grab;touch-action:none;"></canvas>
  </section>
  ${buildInlineElevationSvg(elevation)}
  ${stopsHtml}
  <script>
    (function(){
      var data = ${embeddedData};
      var canvas = document.getElementById('offlineMap');
      var ctx = canvas.getContext('2d');
      var latScale = 111320;
      var lngScale = 111320 * Math.cos(data.origin.lat * Math.PI / 180);
      function toLocal(p){ return { x:(p.lng - data.origin.lng)*lngScale, z:-(p.lat - data.origin.lat)*latScale }; }
      var path = (data.routePath && data.routePath.length > 1 ? data.routePath : [data.origin].concat(data.stops.map(function(s){return s.location;}))).map(toLocal);
      var stops = data.stops.map(function(s){ var l=toLocal(s.location); return {order:s.order,name:s.name,x:l.x,z:l.z,cat:s.category}; });
      var panX = 0, panZ = 0, ppm = 0.5;
      function fit(){
        var minX=0,maxX=0,minZ=0,maxZ=0;
        path.forEach(function(p){ minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z); });
        panX=(minX+maxX)/2; panZ=(minZ+maxZ)/2;
        ppm=Math.max(0.15, Math.min(2.2, Math.min(580/Math.max(150,maxX-minX), 230/Math.max(150,maxZ-minZ))));
        draw();
      }
      function draw(){
        var w=canvas.width, h=canvas.height;
        ctx.clearRect(0,0,w,h);
        ctx.fillStyle='#f7f3ea'; ctx.fillRect(0,0,w,h);
        ctx.strokeStyle='rgba(120,113,108,0.14)'; ctx.lineWidth=1;
        for(var gx=-2000;gx<=2000;gx+=100){ var sx=w/2+(gx-panX)*ppm; ctx.beginPath();ctx.moveTo(sx,0);ctx.lineTo(sx,h);ctx.stroke(); }
        for(var gz=-2000;gz<=2000;gz+=100){ var sy=h/2+(gz-panZ)*ppm; ctx.beginPath();ctx.moveTo(0,sy);ctx.lineTo(w,sy);ctx.stroke(); }
        if(path.length>1){
          ctx.strokeStyle='#c2410c'; ctx.lineWidth=4; ctx.lineCap='round'; ctx.lineJoin='round';
          ctx.beginPath();
          path.forEach(function(p,i){ var x=w/2+(p.x-panX)*ppm, y=h/2+(p.z-panZ)*ppm; if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y); });
          ctx.stroke();
        }
        var ox=w/2+(0-panX)*ppm, oy=h/2+(0-panZ)*ppm;
        ctx.fillStyle='#1c1917'; ctx.beginPath(); ctx.arc(ox,oy,11,0,Math.PI*2); ctx.fill();
        ctx.fillStyle='#fff'; ctx.font='bold 11px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.fillText('S',ox,oy);
        stops.forEach(function(s){
          var sx=w/2+(s.x-panX)*ppm, sy=h/2+(s.z-panZ)*ppm;
          ctx.fillStyle=s.cat==='cafe'?'#92400e':s.cat==='viewpoint'?'#047857':'#c2410c';
          ctx.strokeStyle='#fff'; ctx.lineWidth=2;
          ctx.beginPath(); ctx.arc(sx,sy,12,0,Math.PI*2); ctx.fill(); ctx.stroke();
          ctx.fillStyle='#fff'; ctx.fillText(String(s.order),sx,sy);
        });
      }
      var drag=false,lx=0,ly=0;
      canvas.addEventListener('pointerdown',function(e){drag=true;lx=e.clientX;ly=e.clientY;});
      window.addEventListener('pointerup',function(){drag=false;});
      canvas.addEventListener('pointermove',function(e){if(!drag)return;panX-=(e.clientX-lx)/ppm;panZ-=(e.clientY-ly)/ppm;lx=e.clientX;ly=e.clientY;draw();});
      canvas.addEventListener('wheel',function(e){e.preventDefault();ppm*=e.deltaY<0?1.15:0.87;draw();},{passive:false});
      document.getElementById('zi').onclick=function(){ppm*=1.3;draw();};
      document.getElementById('zo').onclick=function(){ppm/=1.3;draw();};
      document.getElementById('fit').onclick=fit;
      fit();
    })();
  </script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `stratawalk-${safeName}.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
