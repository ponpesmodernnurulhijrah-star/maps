import {
  detectInitialLocale,
  getLocaleOption,
  TRANSLATIONS,
  type SupportedLocale,
} from './i18n/translations';
import { MapsClient, type MapLayerMode } from './map/mapsClient';
import { OfflineMapCanvas, type OfflineMapLabels } from './map/offlineMap';
import {
  deleteSavedOfflineTour,
  downloadOfflineItinerary,
  loadSavedOfflineTours,
  PwaController,
  saveTourOffline,
  type PwaState,
} from './pwa/install';
import { TourDiorama } from './scene/tourDiorama';
import { buildElevationProfile, downsamplePath } from './tour/elevation';
import {
  assemblePlanFromSequence,
  buildEstimatedTourPlan,
} from './tour/sequencer';
import {
  STARTING_HUBS,
  type DiscoveredPlace,
  type ElevationProfile,
  type ElevationSampleInput,
  type GroundingInfo,
  type LatLng,
  type RouteLeg,
  type SavedOfflineTour,
  type TourCategory,
  type TourPlan,
  type TourPreferences,
} from './tour/types';
import {
  createAppShell,
  renderSuggestions,
  renderTourView,
  type AppCallbacks,
  type AppElements,
  type AutocompleteSuggestion,
  type ViewportMode,
} from './ui/appView';

// Tier 1 Demo Key Quota Defense: global auth failure & map tile error tap
(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  if (
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
};

function notifyQuotaIf429(status: number, payload?: { status?: string }): boolean {
  if (status === 429 || payload?.status === 'RESOURCE_EXHAUSTED') {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

interface AppState {
  locale: SupportedLocale;
  pwa: PwaState;
  installModalOpen: boolean;
  map3D: boolean;
  mapLayer: MapLayerMode;
  dioramaFlythrough: boolean;
  dioramaLowAngle: boolean;
  origin: LatLng;
  originName: string;
  activeHubId: string | null;
  prefs: TourPreferences;
  allCandidates: DiscoveredPlace[];
  orderedPlaces: DiscoveredPlace[];
  customDwellById: Record<string, number>;
  plan: TourPlan | null;
  elevation: ElevationProfile | null;
  elevationLoading: boolean;
  offlineMapActive: boolean;
  offlineMapSavedFlash: boolean;
  savedOfflineTours: SavedOfflineTour[];
  selectedStopId: string | null;
  loading: boolean;
  routingLoading: boolean;
  error: string | null;
  grounding: GroundingInfo | null;
  groundingLoading: boolean;
  groundingError: string | null;
  viewportMode: ViewportMode;
  mobileTab: 'itinerary' | 'canvas';
  sessionToken: string;
}

function getOfflineMapLabels(locale: SupportedLocale): OfflineMapLabels {
  const t = TRANSLATIONS[locale];
  return {
    badgeTitle: t.offlineMapBadge,
    zoomIn: t.offlineZoomIn,
    zoomOut: t.offlineZoomOut,
    fitRoute: t.mapRecenter,
    gpsLocate: t.offlineGpsLocate,
    inclineLegendFlat: t.elevFlatShort,
    inclineLegendModerate: t.elevModerateShort,
    inclineLegendSteep: t.elevSteepShort,
    noRouteYet: t.offlineNoRoute,
    northLabel: t.offlineNorth,
  };
}

function makeSessionToken(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function applyDocumentLocale(locale: SupportedLocale): void {
  const opt = getLocaleOption(locale);
  document.documentElement.lang = opt.googleLang;
  document.documentElement.dir = opt.dir;
  try {
    window.localStorage.setItem('stratawalk_locale', locale);
  } catch {
    // Ignore storage quota / private mode issues
  }
}

async function bootstrap() {
  const root = document.getElementById('app');
  if (!root) return;

  const initialLocale = detectInitialLocale();
  applyDocumentLocale(initialLocale);

  const defaultHub = STARTING_HUBS[0];
  let pwaController: PwaController;

  const state: AppState = {
    locale: initialLocale,
    pwa: {
      isInstallable: false,
      isInstalled: false,
      isIOS: false,
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    },
    installModalOpen: false,
    map3D: true,
    mapLayer: 'roadmap',
    dioramaFlythrough: false,
    dioramaLowAngle: false,
    origin: { ...defaultHub.center },
    originName: `${defaultHub.city} · ${defaultHub.label}`,
    activeHubId: defaultHub.id,
    prefs: {
      timeBudgetMinutes: 180,
      pace: 'standard',
      roundTrip: true,
      includeLandmarks: true,
      includeCafes: true,
      includeViewpoints: true,
      startTimeMinutesFromMidnight: 9 * 60 + 30,
    },
    allCandidates: [],
    orderedPlaces: [],
    customDwellById: {},
    plan: null,
    elevation: null,
    elevationLoading: false,
    offlineMapActive: typeof navigator !== 'undefined' ? !navigator.onLine : false,
    offlineMapSavedFlash: false,
    savedOfflineTours: loadSavedOfflineTours(),
    selectedStopId: null,
    loading: true,
    routingLoading: false,
    error: null,
    grounding: null,
    groundingLoading: false,
    groundingError: null,
    viewportMode: 'split',
    mobileTab: 'itinerary',
    sessionToken: makeSessionToken(),
  };

  let mapsClient: MapsClient | null = null;
  let offlineMap: OfflineMapCanvas | null = null;
  let diorama: TourDiorama | null = null;
  let els: AppElements;
  let routeRequestVersion = 0;
  let elevationRequestVersion = 0;
  let savedFlashTimer = 0;

  const syncVisualCanvases = () => {
    if (offlineMap) {
      offlineMap.updateTour(state.plan, state.elevation, state.selectedStopId);
    }
    if (!state.plan) return;
    if (mapsClient) {
      mapsClient.setOpenInMapsLabel(TRANSLATIONS[state.locale].openInMaps);
      void mapsClient.updateTour(
        state.origin,
        state.originName,
        state.plan.stops,
        state.plan.routePath,
        state.selectedStopId
      );
    }
    if (diorama) {
      diorama.updateTour(
        state.origin,
        state.plan.stops,
        state.plan.routePath,
        state.selectedStopId,
        state.elevation
      );
    }
  };

  const render = () => {
    renderTourView(els, state, callbacks);
  };

  const fetchElevationProfile = async (plan: TourPlan) => {
    const reqVersion = ++elevationRequestVersion;
    const pathSource =
      plan.routePath.length >= 2
        ? plan.routePath
        : [plan.origin, ...plan.stops.map((s) => s.place.location)];

    if (pathSource.length < 2) {
      state.elevation = null;
      state.elevationLoading = false;
      render();
      return;
    }

    state.elevationLoading = true;
    render();

    const sampledPath = downsamplePath(pathSource, 48);
    let samples: ElevationSampleInput[] | null = null;
    let elevSource: ElevationProfile['source'] = 'google-elevation-api';

    try {
      const res = await fetch('/api/routes/elevation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          points: sampledPath,
          encodedPolyline: plan.routeEncodedPolyline,
          samples: 48,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        samples?: ElevationSampleInput[];
        status?: string;
        source?: ElevationProfile['source'];
      };
      if (reqVersion !== elevationRequestVersion) return;
      if (res.ok && Array.isArray(data.samples) && data.samples.length >= 2) {
        samples = data.samples;
        if (data.source) elevSource = data.source;
      } else {
        notifyQuotaIf429(res.status, data);
      }
    } catch {
      // Fall back to Maps JS ElevationService if available
    }

    if (!samples && mapsClient) {
      samples = await mapsClient.fetchElevationAlongPath(sampledPath, 48);
      if (reqVersion !== elevationRequestVersion) return;
      elevSource = 'google-elevation-api';
    }

    state.elevationLoading = false;
    state.elevation = samples ? buildElevationProfile(samples, plan.stops, elevSource) : null;
    render();
    syncVisualCanvases();
  };

  const fetchRealWalkingRoute = async (
    optimizeOrder: boolean,
    allowBudgetTrim = false
  ) => {
    const requestVersion = ++routeRequestVersion;
    if (state.orderedPlaces.length === 0) {
      state.plan = assemblePlanFromSequence(
        state.origin,
        state.originName,
        [],
        state.prefs,
        state.customDwellById
      );
      render();
      syncVisualCanvases();
      return;
    }

    state.routingLoading = true;
    render();

    const destination = state.prefs.roundTrip
      ? state.origin
      : state.orderedPlaces[state.orderedPlaces.length - 1].location;

    const intermediates = state.prefs.roundTrip
      ? state.orderedPlaces.map((p) => p.location)
      : state.orderedPlaces.slice(0, -1).map((p) => p.location);

    const localeOpt = getLocaleOption(state.locale);

    try {
      const res = await fetch('/api/routes/walk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: state.origin,
          destination,
          intermediates,
          optimizeWaypointOrder: optimizeOrder && intermediates.length >= 2,
          languageCode: localeOpt.googleLang,
        }),
      });

      if (requestVersion !== routeRequestVersion) return;

      const data = (await res.json().catch(() => ({}))) as {
        status?: string;
        error?: string;
        encodedPolyline?: string | null;
        optimizedIntermediateWaypointIndex?: number[] | null;
        legs?: RouteLeg[];
      };

      if (!res.ok) {
        notifyQuotaIf429(res.status, data);
        state.routingLoading = false;
        render();
        return;
      }

      if (
        optimizeOrder &&
        Array.isArray(data.optimizedIntermediateWaypointIndex) &&
        data.optimizedIntermediateWaypointIndex.length === intermediates.length
      ) {
        const reordered = data.optimizedIntermediateWaypointIndex.map(
          (idx) => state.orderedPlaces[idx]
        );
        if (!state.prefs.roundTrip) {
          reordered.push(state.orderedPlaces[state.orderedPlaces.length - 1]);
        }
        state.orderedPlaces = reordered.filter(Boolean);
      }

      const assembled = assemblePlanFromSequence(
        state.origin,
        state.originName,
        state.orderedPlaces,
        state.prefs,
        state.customDwellById,
        data.legs,
        data.encodedPolyline ?? null
      );

      // If real Google Walking Routes durations push auto-sequenced tour over budget, trim final stop and re-route once
      if (
        allowBudgetTrim &&
        assembled.totalMinutes > state.prefs.timeBudgetMinutes &&
        state.orderedPlaces.length > 1
      ) {
        state.orderedPlaces = state.orderedPlaces.slice(0, -1);
        if (
          state.selectedStopId &&
          !state.orderedPlaces.some((p) => p.id === state.selectedStopId)
        ) {
          state.selectedStopId = null;
        }
        await fetchRealWalkingRoute(false, false);
        return;
      }

      state.plan = assembled;
      state.routingLoading = false;
      render();
      syncVisualCanvases();
      void fetchElevationProfile(assembled);
    } catch {
      if (requestVersion !== routeRequestVersion) return;
      state.routingLoading = false;
      render();
    }
  };

  const fetchGrounding = async () => {
    state.groundingLoading = true;
    state.groundingError = null;
    render();
    const localeOpt = getLocaleOption(state.locale);
    try {
      const res = await fetch('/api/tour/grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: state.origin.lat,
          lng: state.origin.lng,
          originName: state.originName,
          stopNames: state.orderedPlaces.map((p) => p.name),
          budgetMinutes: state.prefs.timeBudgetMinutes,
          languageName: localeOpt.geminiLangName,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as GroundingInfo & {
        error?: string;
      };
      if (!res.ok) {
        state.groundingError =
          data.error || 'Local area guide is temporarily unavailable.';
        state.groundingLoading = false;
        render();
        return;
      }
      state.grounding = data;
    } catch {
      state.groundingError = 'Unable to reach local area guide.';
    } finally {
      state.groundingLoading = false;
      render();
    }
  };

  const resequenceFromCandidates = (optimizeViaApi = false) => {
    const estPlan = buildEstimatedTourPlan(
      state.origin,
      state.originName,
      state.allCandidates,
      state.prefs,
      state.customDwellById
    );
    state.orderedPlaces = estPlan.stops.map((s) => s.place);
    state.plan = estPlan;
    state.elevation = null;
    if (
      state.selectedStopId &&
      !state.orderedPlaces.some((p) => p.id === state.selectedStopId)
    ) {
      state.selectedStopId = null;
    }
    render();
    syncVisualCanvases();
    void fetchRealWalkingRoute(optimizeViaApi, true);
  };

  const discoverAndPlanTour = async () => {
    state.loading = true;
    state.error = null;
    state.grounding = null;
    state.groundingError = null;
    render();

    const radiusMeters = Math.max(
      1000,
      Math.min(3500, Math.round(state.prefs.timeBudgetMinutes * 16))
    );
    const localeOpt = getLocaleOption(state.locale);

    try {
      const res = await fetch('/api/places/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: state.origin.lat,
          lng: state.origin.lng,
          radiusMeters,
          languageCode: localeOpt.googleLang,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        places?: DiscoveredPlace[];
        error?: string;
        status?: string;
      };

      if (!res.ok) {
        notifyQuotaIf429(res.status, data);
        state.loading = false;
        state.error =
          data.error ||
          'Unable to load nearby Google Maps places. Please try another location or retry.';
        render();
        return;
      }

      state.allCandidates = data.places ?? [];
      state.loading = false;
      resequenceFromCandidates(false);
      void fetchGrounding();
    } catch (err) {
      state.loading = false;
      state.error =
        err instanceof Error
          ? err.message
          : 'Network error while fetching nearby places.';
      render();
    }
  };

  const callbacks: AppCallbacks = {
    onSearchInput: async (query) => {
      if (query.trim().length < 2) {
        renderSuggestions(els.suggestionsList, [], () => {});
        return;
      }
      const localeOpt = getLocaleOption(state.locale);
      try {
        const res = await fetch('/api/places/autocomplete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: query.trim(),
            sessionToken: state.sessionToken,
            languageCode: localeOpt.googleLang,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          suggestions?: AutocompleteSuggestion[];
          status?: string;
        };
        if (!res.ok) {
          notifyQuotaIf429(res.status, data);
          return;
        }
        renderSuggestions(
          els.suggestionsList,
          data.suggestions ?? [],
          (placeId, label) => callbacks.onSelectSuggestion(placeId, label)
        );
      } catch {
        // Ignore transient typing cancellation
      }
    },

    onSelectSuggestion: async (placeId, label) => {
      els.searchInput.value = label;
      state.activeHubId = null;
      state.loading = true;
      state.error = null;
      render();

      const localeOpt = getLocaleOption(state.locale);
      try {
        const token = encodeURIComponent(state.sessionToken);
        const lang = encodeURIComponent(localeOpt.googleLang);
        const res = await fetch(
          `/api/places/details/${encodeURIComponent(placeId)}?sessionToken=${token}&languageCode=${lang}`
        );
        state.sessionToken = makeSessionToken();
        const data = (await res.json().catch(() => ({}))) as {
          name?: string;
          location?: LatLng;
          error?: string;
          status?: string;
        };
        if (!res.ok || !data.location) {
          notifyQuotaIf429(res.status, data);
          state.loading = false;
          state.error = data.error || 'Could not resolve selected location.';
          render();
          return;
        }

        state.origin = data.location;
        state.originName = data.name || label;
        state.selectedStopId = null;
        await discoverAndPlanTour();
      } catch {
        state.loading = false;
        state.error = 'Failed to resolve location details.';
        render();
      }
    },

    onSelectHub: (hubId) => {
      const hub = STARTING_HUBS.find((h) => h.id === hubId);
      if (!hub) return;
      state.activeHubId = hub.id;
      state.origin = { ...hub.center };
      state.originName = `${hub.city} · ${hub.label}`;
      state.selectedStopId = null;
      els.searchInput.value = '';
      void discoverAndPlanTour();
    },

    onUseGeolocation: () => {
      if (!navigator.geolocation) {
        state.error = 'Geolocation is not supported in this browser.';
        render();
        return;
      }
      state.loading = true;
      state.error = null;
      render();
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          state.activeHubId = null;
          state.origin = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
          };
          state.originName = 'GPS';
          state.selectedStopId = null;
          void discoverAndPlanTour();
        },
        () => {
          state.loading = false;
          state.error =
            'Location access was denied. Search a neighborhood or pick a starting district above.';
          render();
        },
        { enableHighAccuracy: false, timeout: 8000 }
      );
    },

    onUpdatePrefs: (patch) => {
      state.prefs = { ...state.prefs, ...patch };
      resequenceFromCandidates(false);
    },

    onSelectStop: (stopId) => {
      state.selectedStopId = stopId;
      render();
      syncVisualCanvases();
    },

    onAdjustDwell: (stopId, deltaMinutes) => {
      const stop = state.plan?.stops.find((s) => s.place.id === stopId);
      if (!stop) return;
      const next = Math.max(5, Math.min(90, stop.dwellMinutes + deltaMinutes));
      state.customDwellById[stopId] = next;
      state.plan = assemblePlanFromSequence(
        state.origin,
        state.originName,
        state.orderedPlaces,
        state.prefs,
        state.customDwellById,
        undefined,
        state.plan?.routeEncodedPolyline
      );
      render();
      void fetchRealWalkingRoute(false);
    },

    onMoveStop: (stopId, direction) => {
      const idx = state.orderedPlaces.findIndex((p) => p.id === stopId);
      if (idx < 0) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= state.orderedPlaces.length) return;
      const copy = [...state.orderedPlaces];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      state.orderedPlaces = copy;
      state.plan = assemblePlanFromSequence(
        state.origin,
        state.originName,
        state.orderedPlaces,
        state.prefs,
        state.customDwellById
      );
      render();
      syncVisualCanvases();
      void fetchRealWalkingRoute(false);
    },

    onRemoveStop: (stopId) => {
      state.orderedPlaces = state.orderedPlaces.filter((p) => p.id !== stopId);
      if (state.selectedStopId === stopId) state.selectedStopId = null;
      state.plan = assemblePlanFromSequence(
        state.origin,
        state.originName,
        state.orderedPlaces,
        state.prefs,
        state.customDwellById
      );
      render();
      syncVisualCanvases();
      void fetchRealWalkingRoute(false);
    },

    onAddCandidateStop: (placeId) => {
      const candidate = state.allCandidates.find((c) => c.id === placeId);
      if (!candidate) return;
      if (state.orderedPlaces.some((p) => p.id === placeId)) return;
      state.orderedPlaces = [...state.orderedPlaces, candidate];
      state.selectedStopId = candidate.id;
      state.plan = assemblePlanFromSequence(
        state.origin,
        state.originName,
        state.orderedPlaces,
        state.prefs,
        state.customDwellById
      );
      render();
      syncVisualCanvases();
      void fetchRealWalkingRoute(false);
    },

    onOptimizeOrder: () => {
      void fetchRealWalkingRoute(true);
    },

    onChangeViewportMode: (mode) => {
      state.viewportMode = mode;
      render();
      window.setTimeout(() => {
        mapsClient?.resize();
        offlineMap?.resize();
        diorama?.resize();
      }, 30);
    },

    onRetryDiscover: () => {
      void discoverAndPlanTour();
    },

    onChangeLocale: (locale) => {
      state.locale = locale;
      applyDocumentLocale(locale);
      offlineMap?.setLabels(getOfflineMapLabels(locale));
      render();
      void discoverAndPlanTour();
    },

    onClickDownloadApp: () => {
      if (state.pwa.isInstallable) {
        void pwaController.promptInstall().then((outcome) => {
          if (outcome !== 'accepted') {
            state.installModalOpen = true;
            render();
          }
        });
      } else {
        state.installModalOpen = true;
        render();
      }
    },

    onNativeInstall: () => {
      void pwaController.promptInstall().then(() => {
        state.installModalOpen = false;
        render();
      });
    },

    onDownloadOfflineGuide: () => {
      if (state.plan) {
        downloadOfflineItinerary(state.plan, state.elevation);
      }
    },

    onCloseInstallModal: () => {
      state.installModalOpen = false;
      render();
    },

    onToggleMap3D: () => {
      if (mapsClient) {
        state.map3D = mapsClient.toggle3DTilt();
      } else {
        state.map3D = !state.map3D;
      }
      render();
    },

    onRotateMap: (deltaDeg) => {
      if (mapsClient) {
        mapsClient.rotateBy(deltaDeg);
        state.map3D = mapsClient.getIs3D();
        render();
      }
    },

    onResetMapNorth: () => {
      mapsClient?.resetNorth();
    },

    onFitMapRoute: () => {
      state.selectedStopId = null;
      mapsClient?.fitRoute();
      render();
    },

    onChangeMapLayer: (layer) => {
      state.mapLayer = layer;
      mapsClient?.setMapLayer(layer);
      render();
    },

    onToggleDioramaFlythrough: () => {
      if (diorama) {
        state.dioramaFlythrough = diorama.toggleFlythrough();
        if (state.dioramaFlythrough) {
          state.dioramaLowAngle = true;
        }
        render();
      }
    },

    onToggleDioramaTilt: () => {
      if (diorama) {
        state.dioramaLowAngle = diorama.toggleLowAngle3D();
        render();
      }
    },

    onResetDiorama: () => {
      diorama?.resetOverview();
      state.selectedStopId = null;
      state.dioramaFlythrough = false;
      render();
    },

    onToggleOfflineMap: () => {
      state.offlineMapActive = !state.offlineMapActive;
      render();
      window.setTimeout(() => {
        if (state.offlineMapActive) {
          offlineMap?.resize();
          offlineMap?.fitToRoute();
        } else {
          mapsClient?.resize();
        }
      }, 20);
    },

    onSaveTourOffline: () => {
      if (!state.plan || state.plan.stops.length === 0) return;
      state.savedOfflineTours = saveTourOffline(
        state.plan,
        state.elevation,
        state.locale
      );
      state.offlineMapSavedFlash = true;
      window.clearTimeout(savedFlashTimer);
      savedFlashTimer = window.setTimeout(() => {
        state.offlineMapSavedFlash = false;
        render();
      }, 2200);
      render();
    },

    onLoadSavedOfflineTour: (id) => {
      const found = state.savedOfflineTours.find((item) => item.id === id);
      if (!found) return;
      state.activeHubId = null;
      state.origin = { ...found.plan.origin };
      state.originName = found.plan.originName;
      state.plan = found.plan;
      state.orderedPlaces = found.plan.stops.map((s) => s.place);
      state.elevation = found.elevation;
      state.elevationLoading = false;
      state.selectedStopId = null;
      state.loading = false;
      state.error = null;
      state.offlineMapActive = true;
      render();
      syncVisualCanvases();
      offlineMap?.fitToRoute();
    },

    onDeleteSavedOfflineTour: (id) => {
      state.savedOfflineTours = deleteSavedOfflineTour(id);
      render();
    },
  };

  els = createAppShell(root, callbacks, state.locale);

  pwaController = new PwaController((pwaState) => {
    const wentOffline = state.pwa.isOnline && !pwaState.isOnline;
    state.pwa = pwaState;
    if (wentOffline) {
      state.offlineMapActive = true;
    }
    render();
    if (wentOffline) {
      window.setTimeout(() => {
        offlineMap?.resize();
        offlineMap?.fitToRoute();
      }, 20);
    }
  });
  pwaController.init();
  state.pwa = pwaController.getState();

  // Wire category toggle buttons
  const catPropMap: Record<TourCategory, keyof TourPreferences> = {
    landmark: 'includeLandmarks',
    cafe: 'includeCafes',
    viewpoint: 'includeViewpoints',
  };
  for (const [cat, btn] of els.filterButtons.entries()) {
    btn.addEventListener('click', () => {
      const key = catPropMap[cat];
      const currentVal = Boolean(state.prefs[key]);
      const nextPrefs = { ...state.prefs, [key]: !currentVal };
      if (
        !nextPrefs.includeLandmarks &&
        !nextPrefs.includeCafes &&
        !nextPrefs.includeViewpoints
      ) {
        return; // Keep at least one category active
      }
      callbacks.onUpdatePrefs({ [key]: !currentVal });
    });
  }

  // Mobile tab buttons
  for (const [tab, btn] of els.mobileTabButtons.entries()) {
    btn.addEventListener('click', () => {
      state.mobileTab = tab;
      render();
      window.setTimeout(() => {
        mapsClient?.resize();
        diorama?.resize();
      }, 30);
    });
  }

  // Listen to Tier 1/2 quota events
  window.addEventListener('gmp-quota-exceeded', () => {
    els.quotaBanner.hidden = false;
  });

  // Resize listener
  window.addEventListener('resize', () => {
    render();
    mapsClient?.resize();
    offlineMap?.resize();
    diorama?.resize();
  });

  // Initialize Offline Vector Map Canvas
  offlineMap = new OfflineMapCanvas(
    els.offlineMapElement,
    getOfflineMapLabels(state.locale),
    (stopId) => callbacks.onSelectStop(stopId)
  );

  // Initialize 3D Diorama
  diorama = new TourDiorama(
    els.dioramaElement,
    (stopId) => {
      callbacks.onSelectStop(stopId);
    },
    (flyActive) => {
      state.dioramaFlythrough = flyActive;
      render();
    }
  );

  render();

  // If device launches completely offline with a saved tour, restore it right away
  if (!state.pwa.isOnline && state.savedOfflineTours.length > 0) {
    callbacks.onLoadSavedOfflineTour(state.savedOfflineTours[0].id);
    return;
  }

  // Fetch Maps JS API config and initialize Map + initial tour discovery
  try {
    const cfgRes = await fetch('/api/maps-config');
    const cfg = (await cfgRes.json()) as {
      apiKey: string;
      hasKey: boolean;
      mapId: string;
      attributionId: string;
    };

    if (cfg.hasKey && cfg.apiKey) {
      mapsClient = new MapsClient(els.mapElement, {
        mapId: cfg.mapId,
        attributionId: cfg.attributionId,
        onSelectStop: (stopId) => callbacks.onSelectStop(stopId),
      });
      mapsClient.setOpenInMapsLabel(TRANSLATIONS[state.locale].openInMaps);
      const ok = await mapsClient.init(cfg.apiKey, state.origin);
      if (!ok) {
        state.offlineMapActive = true;
        render();
      }
    } else {
      state.offlineMapActive = true;
      render();
    }
  } catch {
    state.offlineMapActive = true;
    render();
  }

  await discoverAndPlanTour();
}

document.addEventListener('DOMContentLoaded', () => {
  void bootstrap();
});
