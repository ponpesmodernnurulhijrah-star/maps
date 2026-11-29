import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import type { LatLng, SequencedStop, TourCategory } from '../tour/types';

export type MapLayerMode = 'roadmap' | 'terrain' | 'hybrid';

const CATEGORY_COLORS: Record<TourCategory, { bg: string; border: string; label: string }> = {
  landmark: { bg: '#c2410c', border: '#9a3412', label: 'Landmark' },
  cafe: { bg: '#92400e', border: '#78350f', label: 'Cafe' },
  viewpoint: { bg: '#047857', border: '#065f46', label: 'Viewpoint' },
};

let optionsConfigured = false;

export class MapsClient {
  private container: HTMLElement;
  private map: google.maps.Map | null = null;
  private infoWindow: google.maps.InfoWindow | null = null;
  private markers: google.maps.marker.AdvancedMarkerElement[] = [];
  private routePolylines: google.maps.Polyline[] = [];
  private onSelectStop?: (stopId: string) => void;
  private mapId: string;
  private attributionId: string;
  private lastBounds: google.maps.LatLngBounds | null = null;
  private lastOrigin: LatLng | null = null;
  private is3D = true;
  private currentHeading = 0;
  private currentMapType: MapLayerMode = 'roadmap';
  private openInMapsLabel = 'Open in Google Maps';

  constructor(
    container: HTMLElement,
    options: {
      mapId: string;
      attributionId: string;
      onSelectStop?: (stopId: string) => void;
    }
  ) {
    this.container = container;
    this.mapId = options.mapId;
    this.attributionId = options.attributionId;
    this.onSelectStop = options.onSelectStop;
  }

  setOpenInMapsLabel(label: string): void {
    this.openInMapsLabel = label;
  }

  async init(apiKey: string, center: LatLng): Promise<boolean> {
    if (!apiKey) return false;

    try {
      if (!optionsConfigured) {
        setOptions({
          key: apiKey,
          v: 'weekly',
          language: 'en',
          region: 'US',
        });
        optionsConfigured = true;
      }

      const { Map, InfoWindow } = (await importLibrary('maps')) as google.maps.MapsLibrary;
      await importLibrary('marker');

      this.map = new Map(this.container, {
        center,
        zoom: 16,
        tilt: 45,
        heading: 0,
        mapId: this.mapId || 'DEMO_MAP_ID',
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        rotateControl: true,
        gestureHandling: 'greedy',
        internalUsageAttributionIds: [this.attributionId],
      } as google.maps.MapOptions);

      this.infoWindow = new InfoWindow();
      this.lastOrigin = center;
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('OverQuota') || msg.includes('Quota') || msg.includes('429')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      console.error('Failed to initialize Google Map:', err);
      return false;
    }
  }

  private isVectorMap(): boolean {
    if (!this.map || typeof google === 'undefined') return false;
    const rt = this.map.getRenderingType?.();
    return rt === google.maps.RenderingType?.VECTOR;
  }

  toggle3DTilt(): boolean {
    this.is3D = !this.is3D;
    if (this.map) {
      const center = this.map.getCenter();
      const zoom = this.map.getZoom() ?? 16;
      if (this.isVectorMap()) {
        this.map.moveCamera({
          tilt: this.is3D ? 55 : 0,
          heading: this.is3D ? this.currentHeading : 0,
          zoom: this.is3D ? Math.max(zoom, 16.5) : Math.min(zoom, 15.5),
          ...(center ? { center } : {}),
        });
      } else {
        this.map.moveCamera({
          zoom: this.is3D ? Math.max(zoom, 17) : Math.min(zoom, 15.5),
          ...(center ? { center } : {}),
        });
      }
    }
    return this.is3D;
  }

  getIs3D(): boolean {
    return this.is3D;
  }

  rotateBy(deltaDeg: number): number {
    this.currentHeading = ((this.currentHeading + deltaDeg) % 360 + 360) % 360;
    if (this.map) {
      if (!this.is3D) this.is3D = true;
      if (this.isVectorMap()) {
        this.map.moveCamera({
          heading: this.currentHeading,
          tilt: 55,
        });
      }
    }
    return this.currentHeading;
  }

  resetNorth(): void {
    this.currentHeading = 0;
    if (this.map) {
      if (this.isVectorMap()) {
        this.map.moveCamera({
          heading: 0,
          tilt: this.is3D ? 45 : 0,
        });
      } else {
        this.fitRoute();
      }
    }
  }

  setMapLayer(layer: MapLayerMode): void {
    this.currentMapType = layer;
    if (this.map) {
      this.map.setMapTypeId(layer);
    }
  }

  getMapLayer(): MapLayerMode {
    return this.currentMapType;
  }

  fitRoute(): void {
    if (!this.map) return;
    if (this.lastBounds) {
      this.map.fitBounds(this.lastBounds, { top: 88, right: 44, bottom: 48, left: 44 });
      if (this.is3D && this.isVectorMap()) {
        window.setTimeout(() => {
          this.map?.moveCamera({ tilt: 45, heading: this.currentHeading });
        }, 120);
      }
    } else if (this.lastOrigin) {
      this.map.moveCamera({
        center: this.lastOrigin,
        zoom: 16,
        ...(this.isVectorMap()
          ? { tilt: this.is3D ? 45 : 0, heading: this.currentHeading }
          : {}),
      });
    }
  }

  async updateTour(
    origin: LatLng,
    originName: string,
    stops: SequencedStop[],
    routePath: LatLng[],
    selectedStopId: string | null
  ): Promise<void> {
    if (!this.map) return;
    this.lastOrigin = origin;

    const { AdvancedMarkerElement } = (await importLibrary(
      'marker'
    )) as google.maps.MarkerLibrary;
    const { LatLngBounds } = (await importLibrary(
      'core'
    )) as google.maps.CoreLibrary;

    // Clear existing markers and polylines
    for (const marker of this.markers) {
      marker.map = null;
    }
    this.markers = [];

    for (const poly of this.routePolylines) {
      poly.setMap(null);
    }
    this.routePolylines = [];

    const bounds = new LatLngBounds();
    bounds.extend(origin);

    // Draw walking route polyline (translucent glowing halo + crisp dashed pedestrian ribbon)
    if (routePath.length >= 2) {
      const halo = new google.maps.Polyline({
        path: routePath,
        geodesic: true,
        strokeColor: '#ffffff',
        strokeOpacity: 0.92,
        strokeWeight: 8,
        map: this.map,
      });

      const lineSymbol: google.maps.Symbol = {
        path: 'M 0,-1 0,1',
        strokeOpacity: 1,
        scale: 3.2,
      };

      const walkLine = new google.maps.Polyline({
        path: routePath,
        geodesic: true,
        strokeColor: '#c2410c',
        strokeOpacity: 0,
        strokeWeight: 4,
        icons: [
          {
            icon: lineSymbol,
            offset: '0',
            repeat: '14px',
          },
        ],
        map: this.map,
      });

      this.routePolylines.push(halo, walkLine);
    }

    // Origin marker
    const originPin = document.createElement('div');
    originPin.className =
      'flex items-center justify-center w-8 h-8 rounded-full bg-stone-900 text-white border-2 border-white shadow-lg text-xs font-bold';
    originPin.textContent = 'S';

    const originMarker = new AdvancedMarkerElement({
      map: this.map,
      position: origin,
      title: `Start: ${originName}`,
    });
    originMarker.append(originPin);
    this.markers.push(originMarker);

    // Sequenced stop markers
    for (const stop of stops) {
      bounds.extend(stop.place.location);
      const palette = CATEGORY_COLORS[stop.place.category];
      const isSelected = stop.place.id === selectedStopId;

      const pinEl = document.createElement('div');
      pinEl.style.backgroundColor = palette.bg;
      pinEl.style.borderColor = isSelected ? '#1c1917' : '#ffffff';
      pinEl.style.transform = isSelected ? 'scale(1.2)' : 'scale(1)';
      pinEl.className =
        'flex items-center justify-center w-8 h-8 rounded-full text-white border-2 shadow-lg text-xs font-bold transition-transform cursor-pointer';
      pinEl.textContent = String(stop.order);

      const marker = new AdvancedMarkerElement({
        map: this.map,
        position: stop.place.location,
        title: `${stop.order}. ${stop.place.name}`,
        zIndex: isSelected ? 100 : stop.order,
      });
      marker.append(pinEl);

      marker.addEventListener('gmp-click', () => {
        this.onSelectStop?.(stop.place.id);
        this.openStopInfoWindow(stop, marker);
      });

      this.markers.push(marker);

      if (isSelected) {
        this.map.moveCamera({
          center: stop.place.location,
          zoom: Math.max(this.map.getZoom() ?? 16, 16.5),
          ...(this.isVectorMap()
            ? { tilt: this.is3D ? 55 : 0, heading: this.currentHeading }
            : {}),
        });
        this.openStopInfoWindow(stop, marker);
      }
    }

    this.lastBounds = stops.length > 0 ? bounds : null;

    if (!selectedStopId && stops.length > 0) {
      this.map.fitBounds(bounds, { top: 88, right: 44, bottom: 48, left: 44 });
      if (this.is3D && this.isVectorMap()) {
        window.setTimeout(() => {
          this.map?.moveCamera({ tilt: 45, heading: this.currentHeading });
        }, 100);
      }
    } else if (stops.length === 0) {
      this.map.moveCamera({
        center: origin,
        zoom: 16,
        ...(this.isVectorMap()
          ? { tilt: this.is3D ? 45 : 0, heading: this.currentHeading }
          : {}),
      });
    }
  }

  private openStopInfoWindow(
    stop: SequencedStop,
    anchor: google.maps.marker.AdvancedMarkerElement
  ): void {
    if (!this.map || !this.infoWindow) return;

    const wrapper = document.createElement('div');
    wrapper.style.maxWidth = '240px';
    wrapper.style.fontFamily = "'Plus Jakarta Sans', system-ui, sans-serif";
    wrapper.style.color = '#1c1917';

    const badge = document.createElement('div');
    badge.style.fontSize = '11px';
    badge.style.fontWeight = '700';
    badge.style.textTransform = 'uppercase';
    badge.style.letterSpacing = '0.06em';
    badge.style.color = CATEGORY_COLORS[stop.place.category].bg;
    badge.textContent = `${stop.order}. ${stop.place.primaryTypeLabel}`;

    const title = document.createElement('div');
    title.style.fontSize = '15px';
    title.style.fontWeight = '700';
    title.style.marginTop = '2px';
    title.textContent = stop.place.name;

    const timing = document.createElement('div');
    timing.style.fontSize = '12px';
    timing.style.color = '#57534e';
    timing.style.marginTop = '4px';
    timing.textContent = `${stop.arrivalTimeLabel} – ${stop.departureTimeLabel} (${stop.dwellMinutes}m)`;

    const addr = document.createElement('div');
    addr.style.fontSize = '12px';
    addr.style.color = '#78716c';
    addr.style.marginTop = '2px';
    addr.textContent = stop.place.address;

    wrapper.append(badge, title, timing, addr);

    if (stop.place.googleMapsUri) {
      const link = document.createElement('a');
      link.href = stop.place.googleMapsUri;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.style.display = 'inline-block';
      link.style.marginTop = '8px';
      link.style.fontSize = '12px';
      link.style.fontWeight = '600';
      link.style.color = '#c2410c';
      link.style.textDecoration = 'underline';
      link.textContent = this.openInMapsLabel;
      wrapper.append(link);
    }

    this.infoWindow.setContent(wrapper);
    this.infoWindow.open({
      map: this.map,
      anchor,
    });
  }

  resize(): void {
    if (this.map && typeof google !== 'undefined' && google.maps?.event) {
      google.maps.event.trigger(this.map, 'resize');
      if (this.lastBounds) {
        this.map.fitBounds(this.lastBounds, { top: 64, right: 52, bottom: 64, left: 52 });
      }
    }
  }

  async fetchElevationAlongPath(
    path: LatLng[],
    samples = 48
  ): Promise<Array<{ lat: number; lng: number; elevationMeters: number; resolutionMeters?: number }> | null> {
    if (path.length < 2) return null;
    try {
      const { ElevationService } = (await importLibrary(
        'elevation'
      )) as google.maps.ElevationLibrary;
      const elevator = new ElevationService();
      const response = await elevator.getElevationAlongPath({
        path,
        samples: Math.max(8, Math.min(64, samples)),
      });
      const results = response?.results ?? [];
      if (results.length < 2) return null;
      return results.map((r) => ({
        lat: r.location?.lat() ?? 0,
        lng: r.location?.lng() ?? 0,
        elevationMeters: r.elevation,
        resolutionMeters: r.resolution,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('OVER_QUERY_LIMIT') || msg.includes('Quota') || msg.includes('429')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      return null;
    }
  }
}
