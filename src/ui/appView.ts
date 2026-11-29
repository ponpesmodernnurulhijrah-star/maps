import {
  LOCALE_OPTIONS,
  TRANSLATIONS,
  tFormat,
  type SupportedLocale,
  type TranslationStrings,
} from '../i18n/translations';
import type { MapLayerMode } from '../map/mapsClient';
import type { PwaState } from '../pwa/install';
import { STARTING_HUBS } from '../tour/types';
import type {
  DiscoveredPlace,
  ElevationProfile,
  GroundingInfo,
  SavedOfflineTour,
  SequencedStop,
  TourCategory,
  TourPlan,
  TourPreferences,
  WalkingPace,
} from '../tour/types';
import { renderElevationCard } from './elevationChart';

export type ViewportMode = 'split' | 'map' | 'diorama';

export interface AutocompleteSuggestion {
  placeId: string;
  label: string;
  mainText: string;
  secondaryText: string;
}

export interface AppCallbacks {
  onSearchInput: (query: string) => void;
  onSelectSuggestion: (placeId: string, label: string) => void;
  onSelectHub: (hubId: string) => void;
  onUseGeolocation: () => void;
  onUpdatePrefs: (patch: Partial<TourPreferences>) => void;
  onSelectStop: (stopId: string | null) => void;
  onAdjustDwell: (stopId: string, deltaMinutes: number) => void;
  onMoveStop: (stopId: string, direction: 'up' | 'down') => void;
  onRemoveStop: (stopId: string) => void;
  onAddCandidateStop: (placeId: string) => void;
  onOptimizeOrder: () => void;
  onChangeViewportMode: (mode: ViewportMode) => void;
  onRetryDiscover: () => void;
  onChangeLocale: (locale: SupportedLocale) => void;
  onClickDownloadApp: () => void;
  onNativeInstall: () => void;
  onDownloadOfflineGuide: () => void;
  onCloseInstallModal: () => void;
  onToggleMap3D: () => void;
  onRotateMap: (deltaDeg: number) => void;
  onResetMapNorth: () => void;
  onFitMapRoute: () => void;
  onChangeMapLayer: (layer: MapLayerMode) => void;
  onToggleDioramaFlythrough: () => void;
  onToggleDioramaTilt: () => void;
  onResetDiorama: () => void;
  onToggleOfflineMap: () => void;
  onSaveTourOffline: () => void;
  onLoadSavedOfflineTour: (id: string) => void;
  onDeleteSavedOfflineTour: (id: string) => void;
}

export interface AppElements {
  quotaBanner: HTMLElement;
  quotaPrefixEl: HTMLElement;
  quotaLinkEl: HTMLAnchorElement;
  quotaSuffixEl: HTMLElement;
  offlineBanner: HTMLElement;
  brandSubtitle: HTMLElement;
  searchLabel: HTMLLabelElement;
  searchInput: HTMLInputElement;
  suggestionsList: HTMLUListElement;
  geoButton: HTMLButtonElement;
  geoButtonLabel: HTMLElement;
  languageSelect: HTMLSelectElement;
  installAppButton: HTMLButtonElement;
  installAppButtonLabel: HTMLElement;
  hubsLabel: HTMLElement;
  hubButtons: Map<string, HTMLButtonElement>;
  budgetTitle: HTMLLabelElement;
  budgetSlider: HTMLInputElement;
  budgetReadout: HTMLElement;
  presetButtons: Map<number, HTMLButtonElement>;
  paceLabel: HTMLLabelElement;
  paceSelect: HTMLSelectElement;
  roundTripCheckbox: HTMLInputElement;
  roundTripLabelText: Text;
  filterButtons: Map<TourCategory, HTMLButtonElement>;
  optimizeButton: HTMLButtonElement;
  saveOfflineButton: HTMLButtonElement;
  stopsHeading: HTMLElement;
  summaryContainer: HTMLElement;
  elevationContainer: HTMLElement;
  statusBanner: HTMLElement;
  stopsList: HTMLElement;
  addMoreContainer: HTMLElement;
  groundingContainer: HTMLElement;
  savedToursContainer: HTMLElement;
  mapPane: HTMLElement;
  mapElement: HTMLElement;
  offlineMapElement: HTMLElement;
  mapFallback: HTMLElement;
  offlineMapToggleButton: HTMLButtonElement;
  mapLayerHud: HTMLElement;
  map3dButton: HTMLButtonElement;
  mapRotateLeftButton: HTMLButtonElement;
  mapRotateRightButton: HTMLButtonElement;
  mapNorthButton: HTMLButtonElement;
  mapRecenterButton: HTMLButtonElement;
  mapLayerButtons: Map<MapLayerMode, HTMLButtonElement>;
  dioramaPane: HTMLElement;
  dioramaElement: HTMLElement;
  dioramaBadge: HTMLElement;
  dioramaFlyButton: HTMLButtonElement;
  dioramaTiltButton: HTMLButtonElement;
  dioramaResetButton: HTMLButtonElement;
  modeButtons: Map<ViewportMode, HTMLButtonElement>;
  mobileTabButtons: Map<'itinerary' | 'canvas', HTMLButtonElement>;
  leftRail: HTMLElement;
  rightStage: HTMLElement;
  installModal: HTMLElement;
  installModalTitle: HTMLElement;
  installModalSubtitle: HTMLElement;
  modalNativeInstallBtn: HTMLButtonElement;
  modalIosStepsTitle: HTMLElement;
  modalIosStep1: HTMLElement;
  modalIosStep2: HTMLElement;
  modalDesktopHint: HTMLElement;
  modalDownloadOfflineBtn: HTMLButtonElement;
  modalCloseBtn: HTMLButtonElement;
}

const CATEGORY_STYLE: Record<
  TourCategory,
  { badgeClass: string; dotColor: string }
> = {
  landmark: {
    badgeClass: 'bg-orange-50/90 text-orange-800 border-orange-200/80',
    dotColor: '#c2410c',
  },
  cafe: {
    badgeClass: 'bg-amber-50/90 text-amber-900 border-amber-200/80',
    dotColor: '#92400e',
  },
  viewpoint: {
    badgeClass: 'bg-emerald-50/90 text-emerald-800 border-emerald-200/80',
    dotColor: '#047857',
  },
};

export function createAppShell(
  root: HTMLElement,
  callbacks: AppCallbacks,
  initialLocale: SupportedLocale
): AppElements {
  root.innerHTML = '';
  const t = TRANSLATIONS[initialLocale];

  // Sticky top demo-quota warning banner (hidden until 'gmp-quota-exceeded')
  const quotaBanner = document.createElement('div');
  quotaBanner.id = 'quota-banner';
  quotaBanner.hidden = true;
  quotaBanner.setAttribute('role', 'alert');
  quotaBanner.className =
    'bg-amber-50/95 backdrop-blur-md border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm';

  const quotaSpan = document.createElement('span');
  const quotaPrefixEl = document.createElement('span');
  quotaPrefixEl.textContent = `${t.quotaBannerPrefix} `;
  const quotaLinkEl = document.createElement('a');
  quotaLinkEl.href =
    'https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors';
  quotaLinkEl.target = '_blank';
  quotaLinkEl.rel = 'noopener noreferrer';
  quotaLinkEl.className =
    'underline font-semibold text-amber-950 hover:text-amber-800 mx-1';
  quotaLinkEl.textContent = t.quotaBannerLink;
  const quotaSuffixEl = document.createElement('span');
  quotaSuffixEl.textContent = ` ${t.quotaBannerSuffix}`;
  quotaSpan.append(quotaPrefixEl, quotaLinkEl, quotaSuffixEl);
  quotaBanner.appendChild(quotaSpan);
  root.appendChild(quotaBanner);

  // Offline indicator banner
  const offlineBanner = document.createElement('div');
  offlineBanner.id = 'offline-banner';
  offlineBanner.hidden = true;
  offlineBanner.className =
    'bg-stone-900/90 text-amber-200 px-4 py-1.5 text-xs font-medium text-center z-40';
  offlineBanner.textContent = t.offlineBanner;
  root.appendChild(offlineBanner);

  // Header bar (iOS 27 Liquid Glass frosted bar)
  const header = document.createElement('header');
  header.className = 'liquid-glass-header px-3.5 lg:px-6 py-2.5 shrink-0 z-30';

  const headerInner = document.createElement('div');
  headerInner.className =
    'max-w-[1720px] mx-auto flex flex-wrap items-center justify-between gap-2.5 lg:gap-3';

  // Brand lockup
  const brand = document.createElement('div');
  brand.className = 'flex items-center gap-2.5';
  const brandIcon = document.createElement('div');
  brandIcon.className =
    'w-9 h-9 rounded-2xl bg-stone-900/95 text-[#faf9f6] flex items-center justify-center shrink-0 shadow-md';
  brandIcon.setAttribute('aria-hidden', 'true');
  brandIcon.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9" />
      <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" fill="currentColor" />
    </svg>
  `;
  const brandText = document.createElement('div');
  const brandTitle = document.createElement('h1');
  brandTitle.className =
    'font-display text-2xl leading-none tracking-tight text-stone-900';
  brandTitle.textContent = 'StrataWalk';
  const brandSubtitle = document.createElement('p');
  brandSubtitle.className =
    'text-[10px] uppercase tracking-[0.13em] text-stone-500 font-semibold mt-0.5';
  brandSubtitle.textContent = t.subtitle;
  brandText.append(brandTitle, brandSubtitle);
  brand.append(brandIcon, brandText);

  // Search box + geolocation
  const searchWrap = document.createElement('div');
  searchWrap.className = 'relative flex-1 min-w-[200px] max-w-md';

  const searchLabel = document.createElement('label');
  searchLabel.htmlFor = 'starting-place-input';
  searchLabel.className = 'sr-only';
  searchLabel.textContent = t.searchLabel;

  const searchFieldRow = document.createElement('div');
  searchFieldRow.className = 'flex items-center gap-1.5';

  const searchInput = document.createElement('input');
  searchInput.id = 'starting-place-input';
  searchInput.type = 'search';
  searchInput.placeholder = t.searchPlaceholder;
  searchInput.autocomplete = 'off';
  searchInput.className =
    'w-full bg-white/80 backdrop-blur-md border border-white/90 shadow-xs rounded-2xl px-3.5 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-orange-700/30 focus:bg-white transition-all';

  const geoButton = document.createElement('button');
  geoButton.type = 'button';
  geoButton.ariaLabel = t.nearMeAria;
  geoButton.title = t.nearMeAria;
  geoButton.className =
    'liquid-pill shrink-0 px-3 py-2 rounded-2xl liquid-glass text-stone-800 hover:bg-white/95 text-xs font-semibold flex items-center gap-1.5';
  const geoSvg = document.createElement('span');
  geoSvg.setAttribute('aria-hidden', 'true');
  geoSvg.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="3"></circle>
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>
    </svg>
  `;
  const geoButtonLabel = document.createElement('span');
  geoButtonLabel.className = 'hidden sm:inline';
  geoButtonLabel.textContent = t.nearMe;
  geoButton.append(geoSvg, geoButtonLabel);

  const suggestionsList = document.createElement('ul');
  suggestionsList.id = 'place-suggestions';
  suggestionsList.setAttribute('role', 'listbox');
  suggestionsList.hidden = true;
  suggestionsList.className =
    'absolute left-0 right-12 top-full mt-2 liquid-glass rounded-2xl shadow-xl overflow-hidden z-50 divide-y divide-stone-200/60';

  searchFieldRow.append(searchInput, geoButton);
  searchWrap.append(searchLabel, searchFieldRow, suggestionsList);

  // Right utility cluster: Language Selector + Download/Install App + Viewport Mode
  const utilityCluster = document.createElement('div');
  utilityCluster.className = 'flex items-center gap-2 flex-wrap';

  // Multi-language selector
  const langWrap = document.createElement('div');
  langWrap.className = 'flex items-center';
  const languageSelect = document.createElement('select');
  languageSelect.id = 'language-select';
  languageSelect.setAttribute('aria-label', t.languageLabel);
  languageSelect.className =
    'liquid-pill liquid-glass rounded-2xl px-2.5 py-1.5 text-xs font-semibold text-stone-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-orange-700/30';
  for (const loc of LOCALE_OPTIONS) {
    const opt = document.createElement('option');
    opt.value = loc.code;
    opt.textContent = `${loc.shortCode} · ${loc.nativeLabel}`;
    if (loc.code === initialLocale) opt.selected = true;
    languageSelect.appendChild(opt);
  }
  languageSelect.addEventListener('change', () => {
    callbacks.onChangeLocale(languageSelect.value as SupportedLocale);
  });
  langWrap.appendChild(languageSelect);

  // Direct Download / Install App button
  const installAppButton = document.createElement('button');
  installAppButton.id = 'install-app-btn';
  installAppButton.type = 'button';
  installAppButton.className =
    'liquid-pill px-3 py-1.5 rounded-2xl bg-gradient-to-b from-orange-600 to-orange-700 text-white shadow-md hover:shadow-lg text-xs font-semibold flex items-center gap-1.5 border border-orange-500/40';
  const installIcon = document.createElement('span');
  installIcon.setAttribute('aria-hidden', 'true');
  installIcon.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3v12"></path>
      <polyline points="7 11 12 16 17 11"></polyline>
      <path d="M5 20h14"></path>
    </svg>
  `;
  const installAppButtonLabel = document.createElement('span');
  installAppButtonLabel.textContent = t.downloadApp;
  installAppButton.append(installIcon, installAppButtonLabel);
  installAppButton.addEventListener('click', () => callbacks.onClickDownloadApp());

  // Viewport switcher (Desktop)
  const modeGroup = document.createElement('div');
  modeGroup.className =
    'hidden lg:inline-flex items-center liquid-glass p-1 rounded-2xl gap-0.5';
  modeGroup.setAttribute('role', 'group');
  modeGroup.setAttribute('aria-label', 'Canvas view mode');

  const modeButtons = new Map<ViewportMode, HTMLButtonElement>();
  const modeDefs: Array<{ id: ViewportMode; label: string }> = [
    { id: 'split', label: t.modeSplit },
    { id: 'map', label: t.modeMap },
    { id: 'diorama', label: t.modeDiorama },
  ];
  for (const def of modeDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = def.label;
    btn.className = 'liquid-pill px-3 py-1.5 rounded-xl text-xs font-semibold';
    btn.addEventListener('click', () => callbacks.onChangeViewportMode(def.id));
    modeButtons.set(def.id, btn);
    modeGroup.appendChild(btn);
  }

  utilityCluster.append(langWrap, installAppButton, modeGroup);
  headerInner.append(brand, searchWrap, utilityCluster);
  header.appendChild(headerInner);
  root.appendChild(header);

  // Mobile switcher bar
  const mobileBar = document.createElement('div');
  mobileBar.className =
    'lg:hidden flex items-center justify-between gap-2 px-4 py-2 liquid-glass-header shrink-0';
  const mobileTabButtons = new Map<'itinerary' | 'canvas', HTMLButtonElement>();
  for (const tab of [
    { id: 'itinerary' as const, label: t.mobileTabTimeline },
    { id: 'canvas' as const, label: t.mobileTabCanvas },
  ]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = tab.label;
    btn.className =
      'liquid-pill flex-1 py-1.5 rounded-xl text-xs font-semibold border';
    mobileTabButtons.set(tab.id, btn);
    mobileBar.appendChild(btn);
  }
  root.appendChild(mobileBar);

  // Main workspace grid
  const main = document.createElement('main');
  main.className = 'flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden';

  // Left Rail: Controls + Sequenced Stops + Grounding
  const leftRail = document.createElement('aside');
  leftRail.className =
    'w-full lg:w-[440px] xl:w-[480px] shrink-0 liquid-glass-rail border-e border-white/60 flex flex-col min-h-0 overflow-hidden';

  const railScroll = document.createElement('div');
  railScroll.className =
    'flex-1 overflow-y-auto custom-scrollbar p-4 lg:p-5 space-y-4';

  // Quick starting district chips
  const hubsSection = document.createElement('section');
  hubsSection.setAttribute('aria-label', t.startDistrict);
  const hubsLabel = document.createElement('div');
  hubsLabel.className =
    'text-[11px] font-semibold uppercase tracking-[0.1em] text-stone-500 mb-2';
  hubsLabel.textContent = t.startDistrict;
  const hubsRow = document.createElement('div');
  hubsRow.className = 'flex flex-wrap gap-1.5';
  const hubButtons = new Map<string, HTMLButtonElement>();
  for (const hub of STARTING_HUBS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${hub.city} · ${hub.label}`;
    btn.className =
      'liquid-pill px-2.5 py-1 rounded-xl border text-xs font-medium';
    btn.addEventListener('click', () => callbacks.onSelectHub(hub.id));
    hubButtons.set(hub.id, btn);
    hubsRow.appendChild(btn);
  }
  hubsSection.append(hubsLabel, hubsRow);

  // Time Budget & Pace Controls Card (iOS 27 Liquid Glass Card)
  const controlsCard = document.createElement('section');
  controlsCard.setAttribute('aria-label', t.availableTime);
  controlsCard.className =
    'liquid-glass spring-card rounded-3xl p-4 space-y-3.5';

  const budgetTopRow = document.createElement('div');
  budgetTopRow.className = 'flex items-baseline justify-between gap-2';
  const budgetTitle = document.createElement('label');
  budgetTitle.htmlFor = 'time-budget-slider';
  budgetTitle.className =
    'text-xs font-bold uppercase tracking-wider text-stone-700';
  budgetTitle.textContent = t.availableTime;
  const budgetReadout = document.createElement('span');
  budgetReadout.className =
    'font-mono-num text-base font-semibold text-orange-800';
  budgetReadout.textContent = '3h 00m (180 min)';
  budgetTopRow.append(budgetTitle, budgetReadout);

  const presetRow = document.createElement('div');
  presetRow.className = 'grid grid-cols-4 gap-1.5';
  const presetButtons = new Map<number, HTMLButtonElement>();
  for (const mins of [60, 120, 180, 240]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `${mins / 60}h`;
    btn.setAttribute('aria-label', `${mins} min`);
    btn.className =
      'liquid-pill py-1.5 rounded-xl border text-xs font-semibold';
    btn.addEventListener('click', () =>
      callbacks.onUpdatePrefs({ timeBudgetMinutes: mins })
    );
    presetButtons.set(mins, btn);
    presetRow.appendChild(btn);
  }

  const budgetSlider = document.createElement('input');
  budgetSlider.id = 'time-budget-slider';
  budgetSlider.type = 'range';
  budgetSlider.min = '45';
  budgetSlider.max = '300';
  budgetSlider.step = '15';
  budgetSlider.value = '180';
  budgetSlider.className = 'w-full tour-slider cursor-pointer';

  const paceAndLoopRow = document.createElement('div');
  paceAndLoopRow.className = 'flex items-center justify-between gap-3 pt-1';

  const paceGroup = document.createElement('div');
  paceGroup.className = 'flex items-center gap-2';
  const paceLabel = document.createElement('label');
  paceLabel.htmlFor = 'walking-pace-select';
  paceLabel.className = 'text-xs font-medium text-stone-600';
  paceLabel.textContent = t.paceLabel;
  const paceSelect = document.createElement('select');
  paceSelect.id = 'walking-pace-select';
  paceSelect.className =
    'bg-white/75 border border-white/90 rounded-xl px-2.5 py-1 text-xs font-semibold text-stone-800 shadow-2xs';
  paceSelect.innerHTML = `
    <option value="leisurely">${t.paceLeisurely}</option>
    <option value="standard" selected>${t.paceStandard}</option>
    <option value="brisk">${t.paceBrisk}</option>
  `;
  paceGroup.append(paceLabel, paceSelect);

  const loopLabel = document.createElement('label');
  loopLabel.className =
    'inline-flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer select-none';
  const roundTripCheckbox = document.createElement('input');
  roundTripCheckbox.type = 'checkbox';
  roundTripCheckbox.checked = true;
  roundTripCheckbox.className = 'rounded border-stone-300 accent-orange-700';
  const roundTripLabelText = document.createTextNode(t.loopToStart);
  loopLabel.append(roundTripCheckbox, roundTripLabelText);

  paceAndLoopRow.append(paceGroup, loopLabel);

  // Category toggles + Optimize button
  const catsRow = document.createElement('div');
  catsRow.className =
    'flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200/60';
  const filterWrap = document.createElement('div');
  filterWrap.className = 'flex items-center gap-1.5 flex-wrap';
  const filterButtons = new Map<TourCategory, HTMLButtonElement>();
  for (const cat of ['landmark', 'cafe', 'viewpoint'] as TourCategory[]) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent =
      cat === 'landmark' ? t.landmarks : cat === 'cafe' ? t.cafes : t.viewpoints;
    btn.setAttribute('aria-pressed', 'true');
    btn.className =
      'liquid-pill px-2.5 py-1 rounded-xl border text-xs font-semibold';
    filterButtons.set(cat, btn);
    filterWrap.appendChild(btn);
  }

  const actionCluster = document.createElement('div');
  actionCluster.className = 'flex items-center gap-1.5 flex-wrap';

  const optimizeButton = document.createElement('button');
  optimizeButton.type = 'button';
  optimizeButton.textContent = t.optimizeWalk;
  optimizeButton.className =
    'liquid-pill px-3 py-1 rounded-xl bg-stone-900 text-white hover:bg-stone-800 text-xs font-semibold shadow-sm';
  optimizeButton.addEventListener('click', () => callbacks.onOptimizeOrder());

  const saveOfflineButton = document.createElement('button');
  saveOfflineButton.type = 'button';
  saveOfflineButton.dataset.testid = 'save-offline-btn';
  saveOfflineButton.textContent = t.saveOfflineBtn;
  saveOfflineButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl border border-stone-300/90 bg-white/85 text-stone-800 hover:bg-white text-xs font-semibold shadow-2xs';
  saveOfflineButton.addEventListener('click', () => callbacks.onSaveTourOffline());

  actionCluster.append(optimizeButton, saveOfflineButton);
  catsRow.append(filterWrap, actionCluster);
  controlsCard.append(
    budgetTopRow,
    presetRow,
    budgetSlider,
    paceAndLoopRow,
    catsRow
  );

  // Summary Metrics Strip
  const summaryContainer = document.createElement('section');
  summaryContainer.dataset.testid = 'tour-summary';
  summaryContainer.setAttribute('aria-label', 'Tour summary');

  // Elevation & Incline Visual Graph
  const elevationContainer = document.createElement('section');
  elevationContainer.setAttribute('aria-label', t.elevTitle);

  // Status / Loading / Error / Beta Notice banner
  const statusBanner = document.createElement('div');
  statusBanner.className = 'space-y-2';

  // Stop Timeline
  const stopsSection = document.createElement('section');
  stopsSection.setAttribute('aria-label', t.sequencedItinerary);
  const stopsHeading = document.createElement('h2');
  stopsHeading.className =
    'text-xs font-bold uppercase tracking-[0.1em] text-stone-500 mb-2';
  stopsHeading.textContent = t.sequencedItinerary;

  const stopsList = document.createElement('div');
  stopsList.dataset.testid = 'tour-stops-list';
  stopsList.className = 'space-y-2.5';
  stopsSection.append(stopsHeading, stopsList);

  // Add Extra Stop Drawer
  const addMoreContainer = document.createElement('section');
  addMoreContainer.setAttribute('aria-label', 'Nearby alternate stops');

  // Gemini Maps Grounding Insights
  const groundingContainer = document.createElement('section');
  groundingContainer.setAttribute(
    'aria-label',
    'Local walking notes and Google Maps links'
  );

  // Saved Offline Tours Switcher
  const savedToursContainer = document.createElement('section');
  savedToursContainer.setAttribute('aria-label', 'Saved offline maps');

  railScroll.append(
    hubsSection,
    controlsCard,
    summaryContainer,
    elevationContainer,
    statusBanner,
    stopsSection,
    addMoreContainer,
    groundingContainer,
    savedToursContainer
  );
  leftRail.appendChild(railScroll);

  // Right Stage: Interactive Google Map + 3D City Diorama
  const rightStage = document.createElement('div');
  rightStage.className =
    'flex-1 min-w-0 min-h-0 flex flex-col lg:flex-row bg-[#ede7dc] relative overflow-hidden';

  const mapPane = document.createElement('div');
  mapPane.className = 'relative flex-1 min-h-[260px] h-full';
  const mapElement = document.createElement('div');
  mapElement.dataset.testid = 'google-map-container';
  mapElement.className = 'w-full h-full';
  const offlineMapElement = document.createElement('div');
  offlineMapElement.dataset.testid = 'offline-map-container';
  offlineMapElement.hidden = true;
  offlineMapElement.className = 'absolute inset-0 z-10 bg-[#f4efe7]';
  const mapFallback = document.createElement('div');
  mapFallback.hidden = true;
  mapFallback.className =
    'absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#f4efe7] text-stone-700';

  // Apple/Google Maps style Floating Liquid-Glass HUD row (never overlaps at narrow split widths)
  const mapTopOverlay = document.createElement('div');
  mapTopOverlay.className =
    'pointer-events-none absolute top-3 inset-x-3 z-20 flex flex-wrap items-start justify-between gap-1.5';

  const mapHudLeft = document.createElement('div');
  mapHudLeft.className =
    'pointer-events-auto flex flex-wrap items-center gap-1 liquid-glass-hud rounded-2xl p-1';

  const map3dButton = document.createElement('button');
  map3dButton.type = 'button';
  map3dButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold';
  map3dButton.textContent = t.map3dToggleOn;
  map3dButton.addEventListener('click', () => callbacks.onToggleMap3D());

  const mapRotateLeftButton = document.createElement('button');
  mapRotateLeftButton.type = 'button';
  mapRotateLeftButton.className =
    'liquid-pill px-2 py-1 rounded-xl text-[11px] font-semibold text-stone-700 hover:bg-white/90';
  mapRotateLeftButton.textContent = '↺ 45°';
  mapRotateLeftButton.title = t.mapRotateLeft;
  mapRotateLeftButton.setAttribute('aria-label', t.mapRotateLeft);
  mapRotateLeftButton.addEventListener('click', () => callbacks.onRotateMap(-45));

  const mapRotateRightButton = document.createElement('button');
  mapRotateRightButton.type = 'button';
  mapRotateRightButton.className =
    'liquid-pill px-2 py-1 rounded-xl text-[11px] font-semibold text-stone-700 hover:bg-white/90';
  mapRotateRightButton.textContent = '↻ 45°';
  mapRotateRightButton.title = t.mapRotateRight;
  mapRotateRightButton.setAttribute('aria-label', t.mapRotateRight);
  mapRotateRightButton.addEventListener('click', () => callbacks.onRotateMap(45));

  const mapNorthButton = document.createElement('button');
  mapNorthButton.type = 'button';
  mapNorthButton.className =
    'liquid-pill px-2 py-1 rounded-xl text-[11px] font-semibold text-stone-700 hover:bg-white/90';
  mapNorthButton.textContent = t.mapResetNorth;
  mapNorthButton.addEventListener('click', () => callbacks.onResetMapNorth());

  const mapRecenterButton = document.createElement('button');
  mapRecenterButton.type = 'button';
  mapRecenterButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-semibold text-orange-800 hover:bg-white/90';
  mapRecenterButton.textContent = t.mapRecenter;
  mapRecenterButton.addEventListener('click', () => callbacks.onFitMapRoute());

  const offlineMapToggleButton = document.createElement('button');
  offlineMapToggleButton.type = 'button';
  offlineMapToggleButton.dataset.testid = 'offline-map-toggle';
  offlineMapToggleButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold text-stone-800 hover:bg-white/90';
  offlineMapToggleButton.textContent = t.offlineMapBtn;
  offlineMapToggleButton.addEventListener('click', () =>
    callbacks.onToggleOfflineMap()
  );

  mapHudLeft.append(
    offlineMapToggleButton,
    map3dButton,
    mapRotateLeftButton,
    mapRotateRightButton,
    mapNorthButton,
    mapRecenterButton
  );

  // Layer Switcher HUD
  const mapLayerHud = document.createElement('div');
  mapLayerHud.className =
    'pointer-events-auto inline-flex items-center gap-0.5 liquid-glass-hud rounded-2xl p-1';
  const mapLayerButtons = new Map<MapLayerMode, HTMLButtonElement>();
  const layerDefs: Array<{ id: MapLayerMode; label: string }> = [
    { id: 'roadmap', label: t.layerStandard },
    { id: 'terrain', label: t.layerTerrain },
    { id: 'hybrid', label: t.layerSatellite },
  ];
  for (const def of layerDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = def.label;
    btn.className =
      'liquid-pill px-2 py-1 rounded-xl text-[11px] font-semibold';
    btn.addEventListener('click', () => callbacks.onChangeMapLayer(def.id));
    mapLayerButtons.set(def.id, btn);
    mapLayerHud.appendChild(btn);
  }

  mapTopOverlay.append(mapHudLeft, mapLayerHud);
  mapPane.append(mapElement, offlineMapElement, mapFallback, mapTopOverlay);

  // 3D City Diorama Pane
  const dioramaPane = document.createElement('div');
  dioramaPane.className =
    'relative flex-1 min-h-[260px] h-full border-t lg:border-t-0 lg:border-s border-white/60';
  const dioramaElement = document.createElement('div');
  dioramaElement.dataset.testid = 'tour-diorama-container';
  dioramaElement.className = 'w-full h-full';

  const dioramaTopOverlay = document.createElement('div');
  dioramaTopOverlay.className =
    'pointer-events-none absolute top-3 inset-x-3 z-20 flex flex-wrap items-start justify-between gap-1.5';

  const dioramaBadge = document.createElement('div');
  dioramaBadge.className =
    'liquid-glass-hud rounded-2xl px-3 py-1 text-[11px] font-semibold text-stone-800 max-w-full';
  dioramaBadge.textContent = t.dioramaBadge;

  const dioramaControlsHud = document.createElement('div');
  dioramaControlsHud.className =
    'pointer-events-auto inline-flex items-center gap-1 liquid-glass-hud rounded-2xl p-1';

  const dioramaFlyButton = document.createElement('button');
  dioramaFlyButton.type = 'button';
  dioramaFlyButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-orange-700 text-white hover:bg-orange-600';
  dioramaFlyButton.textContent = t.dioramaFlythrough;
  dioramaFlyButton.addEventListener('click', () =>
    callbacks.onToggleDioramaFlythrough()
  );

  const dioramaTiltButton = document.createElement('button');
  dioramaTiltButton.type = 'button';
  dioramaTiltButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-semibold text-stone-800 hover:bg-white/90';
  dioramaTiltButton.textContent = '3D Tilt';
  dioramaTiltButton.addEventListener('click', () =>
    callbacks.onToggleDioramaTilt()
  );

  const dioramaResetButton = document.createElement('button');
  dioramaResetButton.type = 'button';
  dioramaResetButton.className =
    'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-semibold text-stone-700 hover:bg-white/90';
  dioramaResetButton.textContent = t.dioramaReset;
  dioramaResetButton.addEventListener('click', () => callbacks.onResetDiorama());

  dioramaControlsHud.append(
    dioramaFlyButton,
    dioramaTiltButton,
    dioramaResetButton
  );

  dioramaTopOverlay.append(dioramaBadge, dioramaControlsHud);
  dioramaPane.append(dioramaElement, dioramaTopOverlay);

  rightStage.append(mapPane, dioramaPane);
  main.append(leftRail, rightStage);
  root.appendChild(main);

  // iOS 27 Liquid Glass Install & Offline Download Modal
  const installModal = document.createElement('div');
  installModal.id = 'install-modal';
  installModal.hidden = true;
  installModal.setAttribute('role', 'dialog');
  installModal.setAttribute('aria-modal', 'true');
  installModal.setAttribute('aria-labelledby', 'install-modal-title');
  installModal.className =
    'fixed inset-0 z-50 glass-modal-backdrop flex items-center justify-center p-4';

  const modalSheet = document.createElement('div');
  modalSheet.className =
    'glass-modal-sheet w-full max-w-md rounded-3xl p-6 space-y-4 text-stone-900';

  const modalTop = document.createElement('div');
  modalTop.className = 'flex items-start justify-between gap-3';
  const modalTitleWrap = document.createElement('div');
  const installModalTitle = document.createElement('h2');
  installModalTitle.id = 'install-modal-title';
  installModalTitle.className = 'font-display text-2xl leading-tight text-stone-900';
  installModalTitle.textContent = t.installModalTitle;
  const installModalSubtitle = document.createElement('p');
  installModalSubtitle.className = 'text-xs text-stone-600 mt-1 leading-relaxed';
  installModalSubtitle.textContent = t.installModalSubtitle;
  modalTitleWrap.append(installModalTitle, installModalSubtitle);

  const modalCloseBtn = document.createElement('button');
  modalCloseBtn.type = 'button';
  modalCloseBtn.setAttribute('aria-label', t.closeModal);
  modalCloseBtn.className =
    'liquid-pill shrink-0 w-8 h-8 rounded-full bg-white/80 hover:bg-white border border-stone-200 text-stone-600 font-bold text-sm flex items-center justify-center';
  modalCloseBtn.textContent = '✕';
  modalCloseBtn.addEventListener('click', () => callbacks.onCloseInstallModal());
  modalTop.append(modalTitleWrap, modalCloseBtn);

  const modalNativeInstallBtn = document.createElement('button');
  modalNativeInstallBtn.id = 'modal-native-install-btn';
  modalNativeInstallBtn.type = 'button';
  modalNativeInstallBtn.className =
    'liquid-pill w-full py-2.5 px-4 rounded-2xl bg-stone-900 text-white hover:bg-stone-800 text-xs font-bold shadow-md';
  modalNativeInstallBtn.textContent = t.installNativeBtn;
  modalNativeInstallBtn.addEventListener('click', () => callbacks.onNativeInstall());

  const modalStepsBox = document.createElement('div');
  modalStepsBox.className =
    'rounded-2xl bg-white/70 border border-white/90 p-3.5 space-y-1.5 text-xs text-stone-700';
  const modalIosStepsTitle = document.createElement('div');
  modalIosStepsTitle.className = 'font-bold text-stone-900';
  modalIosStepsTitle.textContent = t.installIosStepsTitle;
  const modalIosStep1 = document.createElement('p');
  modalIosStep1.textContent = t.installIosStep1;
  const modalIosStep2 = document.createElement('p');
  modalIosStep2.textContent = t.installIosStep2;
  const modalDesktopHint = document.createElement('p');
  modalDesktopHint.className = 'text-stone-500 pt-1';
  modalDesktopHint.textContent = t.installDesktopHint;
  modalStepsBox.append(
    modalIosStepsTitle,
    modalIosStep1,
    modalIosStep2,
    modalDesktopHint
  );

  const modalDownloadOfflineBtn = document.createElement('button');
  modalDownloadOfflineBtn.id = 'modal-download-offline-btn';
  modalDownloadOfflineBtn.type = 'button';
  modalDownloadOfflineBtn.className =
    'liquid-pill w-full py-2.5 px-4 rounded-2xl bg-gradient-to-b from-orange-600 to-orange-700 text-white hover:brightness-105 text-xs font-bold shadow-md';
  modalDownloadOfflineBtn.textContent = t.downloadOfflineTourBtn;
  modalDownloadOfflineBtn.addEventListener('click', () =>
    callbacks.onDownloadOfflineGuide()
  );

  modalSheet.append(
    modalTop,
    modalNativeInstallBtn,
    modalStepsBox,
    modalDownloadOfflineBtn
  );
  installModal.appendChild(modalSheet);
  installModal.addEventListener('click', (e) => {
    if (e.target === installModal) callbacks.onCloseInstallModal();
  });
  root.appendChild(installModal);

  // Wire static input listeners
  let debounceTimer = 0;
  searchInput.addEventListener('input', () => {
    window.clearTimeout(debounceTimer);
    const val = searchInput.value;
    debounceTimer = window.setTimeout(() => callbacks.onSearchInput(val), 240);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      suggestionsList.hidden = true;
    }
  });
  document.addEventListener('click', (e) => {
    if (!searchWrap.contains(e.target as Node)) {
      suggestionsList.hidden = true;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !installModal.hidden) {
      callbacks.onCloseInstallModal();
    }
  });

  geoButton.addEventListener('click', () => callbacks.onUseGeolocation());

  budgetSlider.addEventListener('input', () => {
    const mins = Number(budgetSlider.value);
    budgetReadout.textContent = formatHoursMinutes(mins);
  });
  budgetSlider.addEventListener('change', () => {
    callbacks.onUpdatePrefs({ timeBudgetMinutes: Number(budgetSlider.value) });
  });

  paceSelect.addEventListener('change', () => {
    callbacks.onUpdatePrefs({ pace: paceSelect.value as WalkingPace });
  });

  roundTripCheckbox.addEventListener('change', () => {
    callbacks.onUpdatePrefs({ roundTrip: roundTripCheckbox.checked });
  });

  return {
    quotaBanner,
    quotaPrefixEl,
    quotaLinkEl,
    quotaSuffixEl,
    offlineBanner,
    brandSubtitle,
    searchLabel,
    searchInput,
    suggestionsList,
    geoButton,
    geoButtonLabel,
    languageSelect,
    installAppButton,
    installAppButtonLabel,
    hubsLabel,
    hubButtons,
    budgetTitle,
    budgetSlider,
    budgetReadout,
    presetButtons,
    paceLabel,
    paceSelect,
    roundTripCheckbox,
    roundTripLabelText,
    filterButtons,
    optimizeButton,
    saveOfflineButton,
    stopsHeading,
    summaryContainer,
    elevationContainer,
    statusBanner,
    stopsList,
    addMoreContainer,
    groundingContainer,
    savedToursContainer,
    mapPane,
    mapElement,
    offlineMapElement,
    mapFallback,
    offlineMapToggleButton,
    mapLayerHud,
    map3dButton,
    mapRotateLeftButton,
    mapRotateRightButton,
    mapNorthButton,
    mapRecenterButton,
    mapLayerButtons,
    dioramaPane,
    dioramaElement,
    dioramaBadge,
    dioramaFlyButton,
    dioramaTiltButton,
    dioramaResetButton,
    modeButtons,
    mobileTabButtons,
    leftRail,
    rightStage,
    installModal,
    installModalTitle,
    installModalSubtitle,
    modalNativeInstallBtn,
    modalIosStepsTitle,
    modalIosStep1,
    modalIosStep2,
    modalDesktopHint,
    modalDownloadOfflineBtn,
    modalCloseBtn,
  };
}

export function formatHoursMinutes(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, '0')}m (${mins} min)`;
}

export function renderSuggestions(
  listEl: HTMLUListElement,
  suggestions: AutocompleteSuggestion[],
  onSelect: (placeId: string, label: string) => void
): void {
  listEl.innerHTML = '';
  if (suggestions.length === 0) {
    listEl.hidden = true;
    return;
  }

  for (const item of suggestions) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className =
      'w-full text-left px-3.5 py-2.5 hover:bg-white/80 transition-colors flex flex-col';
    const main = document.createElement('span');
    main.className = 'text-sm font-semibold text-stone-900';
    main.textContent = item.mainText;
    const sub = document.createElement('span');
    sub.className = 'text-xs text-stone-500';
    sub.textContent = item.secondaryText;
    btn.append(main, sub);
    btn.addEventListener('click', () => {
      listEl.hidden = true;
      onSelect(item.placeId, item.label);
    });
    li.appendChild(btn);
    listEl.appendChild(li);
  }

  listEl.hidden = false;
}

export function renderTourView(
  els: AppElements,
  state: {
    locale: SupportedLocale;
    pwa: PwaState;
    installModalOpen: boolean;
    map3D: boolean;
    mapLayer: MapLayerMode;
    dioramaFlythrough: boolean;
    dioramaLowAngle: boolean;
    activeHubId: string | null;
    prefs: TourPreferences;
    plan: TourPlan | null;
    elevation: ElevationProfile | null;
    elevationLoading: boolean;
    offlineMapActive: boolean;
    offlineMapSavedFlash: boolean;
    savedOfflineTours: SavedOfflineTour[];
    allCandidates: DiscoveredPlace[];
    selectedStopId: string | null;
    loading: boolean;
    routingLoading: boolean;
    error: string | null;
    grounding: GroundingInfo | null;
    groundingLoading: boolean;
    groundingError: string | null;
    origin: { lat: number; lng: number };
    originName: string;
    viewportMode: ViewportMode;
    mobileTab: 'itinerary' | 'canvas';
  },
  callbacks: AppCallbacks
): void {
  const t = TRANSLATIONS[state.locale];

  // Sync localized static chrome text
  els.quotaPrefixEl.textContent = `${t.quotaBannerPrefix} `;
  els.quotaLinkEl.textContent = t.quotaBannerLink;
  els.quotaSuffixEl.textContent = ` ${t.quotaBannerSuffix}`;
  els.offlineBanner.textContent = t.offlineBanner;
  els.offlineBanner.hidden = state.pwa.isOnline;

  els.brandSubtitle.textContent = t.subtitle;
  els.searchLabel.textContent = t.searchLabel;
  els.searchInput.placeholder = t.searchPlaceholder;
  els.geoButton.ariaLabel = t.nearMeAria;
  els.geoButton.title = t.nearMeAria;
  els.geoButtonLabel.textContent = t.nearMe;
  els.languageSelect.setAttribute('aria-label', t.languageLabel);
  els.languageSelect.value = state.locale;

  if (state.pwa.isInstalled) {
    els.installAppButtonLabel.textContent = t.appInstalled;
  } else if (state.pwa.isInstallable) {
    els.installAppButtonLabel.textContent = t.installApp;
  } else {
    els.installAppButtonLabel.textContent = t.downloadApp;
  }

  els.hubsLabel.textContent = t.startDistrict;
  els.budgetTitle.textContent = t.availableTime;
  els.paceLabel.textContent = t.paceLabel;
  els.paceSelect.options[0].text = t.paceLeisurely;
  els.paceSelect.options[1].text = t.paceStandard;
  els.paceSelect.options[2].text = t.paceBrisk;
  els.roundTripLabelText.nodeValue = t.loopToStart;
  els.optimizeButton.textContent = t.optimizeWalk;
  els.saveOfflineButton.textContent = state.offlineMapSavedFlash
    ? t.savedOfflineBtn
    : t.saveOfflineBtn;
  els.saveOfflineButton.disabled = !state.plan || state.plan.stops.length === 0;
  els.saveOfflineButton.className = state.offlineMapSavedFlash
    ? 'liquid-pill px-2.5 py-1 rounded-xl border border-emerald-600 bg-emerald-700 text-white text-xs font-semibold shadow-2xs'
    : 'liquid-pill px-2.5 py-1 rounded-xl border border-stone-300/90 bg-white/85 text-stone-800 hover:bg-white text-xs font-semibold shadow-2xs disabled:opacity-45';
  els.stopsHeading.textContent = t.sequencedItinerary;

  const filterLabelMap: Record<TourCategory, string> = {
    landmark: t.landmarks,
    cafe: t.cafes,
    viewpoint: t.viewpoints,
  };
  for (const [cat, btn] of els.filterButtons.entries()) {
    btn.textContent = filterLabelMap[cat];
  }

  const modeLabelMap: Record<ViewportMode, string> = {
    split: t.modeSplit,
    map: t.modeMap,
    diorama: t.modeDiorama,
  };
  for (const [mode, btn] of els.modeButtons.entries()) {
    btn.textContent = modeLabelMap[mode];
  }

  const mobileLabelMap: Record<'itinerary' | 'canvas', string> = {
    itinerary: t.mobileTabTimeline,
    canvas: t.mobileTabCanvas,
  };
  for (const [tab, btn] of els.mobileTabButtons.entries()) {
    btn.textContent = mobileLabelMap[tab];
  }

  // Sync Map & Offline Vector Map & Diorama HUD labels & active states
  els.offlineMapElement.hidden = !state.offlineMapActive;
  els.offlineMapToggleButton.textContent = state.offlineMapActive
    ? t.liveMapBtn
    : t.offlineMapBtn;
  els.offlineMapToggleButton.className = state.offlineMapActive
    ? 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-orange-700 text-white shadow-xs'
    : 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-white/80 text-stone-800 hover:bg-white';

  const hideLiveControls = state.offlineMapActive;
  els.map3dButton.hidden = hideLiveControls;
  els.mapRotateLeftButton.hidden = hideLiveControls;
  els.mapRotateRightButton.hidden = hideLiveControls;
  els.mapNorthButton.hidden = hideLiveControls;
  els.mapRecenterButton.hidden = hideLiveControls;
  els.mapLayerHud.hidden = hideLiveControls;

  els.map3dButton.textContent = state.map3D ? t.map3dToggleOn : t.map3dToggleOff;
  els.map3dButton.className = state.map3D
    ? 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-stone-900 text-white shadow-xs'
    : 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-white/80 text-stone-800';
  els.mapRotateLeftButton.title = t.mapRotateLeft;
  els.mapRotateRightButton.title = t.mapRotateRight;
  els.mapNorthButton.textContent = t.mapResetNorth;
  els.mapRecenterButton.textContent = t.mapRecenter;

  const layerLabels: Record<MapLayerMode, string> = {
    roadmap: t.layerStandard,
    terrain: t.layerTerrain,
    hybrid: t.layerSatellite,
  };
  for (const [layer, btn] of els.mapLayerButtons.entries()) {
    btn.textContent = layerLabels[layer];
    const active = state.mapLayer === layer;
    btn.className = active
      ? 'liquid-pill px-2 py-1 rounded-xl text-[11px] font-bold bg-stone-900 text-white shadow-xs'
      : 'liquid-pill px-2 py-1 rounded-xl text-[11px] font-semibold text-stone-700 hover:bg-white/90';
  }

  els.dioramaBadge.textContent = t.dioramaBadge;
  els.dioramaFlyButton.textContent = state.dioramaFlythrough
    ? t.dioramaStopFlythrough
    : t.dioramaFlythrough;
  els.dioramaFlyButton.className = state.dioramaFlythrough
    ? 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-stone-900 text-white shadow-xs'
    : 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-orange-700 text-white hover:bg-orange-600 shadow-xs';
  els.dioramaTiltButton.className = state.dioramaLowAngle
    ? 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-bold bg-stone-900 text-white shadow-xs'
    : 'liquid-pill px-2.5 py-1 rounded-xl text-[11px] font-semibold text-stone-800 hover:bg-white/90';
  els.dioramaResetButton.textContent = t.dioramaReset;

  // Sync Install Modal
  els.installModal.hidden = !state.installModalOpen;
  els.installModalTitle.textContent = t.installModalTitle;
  els.installModalSubtitle.textContent = t.installModalSubtitle;
  els.modalNativeInstallBtn.hidden = !state.pwa.isInstallable;
  els.modalNativeInstallBtn.textContent = t.installNativeBtn;
  els.modalIosStepsTitle.textContent = t.installIosStepsTitle;
  els.modalIosStep1.textContent = t.installIosStep1;
  els.modalIosStep2.textContent = t.installIosStep2;
  els.modalDesktopHint.textContent = t.installDesktopHint;
  els.modalDownloadOfflineBtn.textContent = t.downloadOfflineTourBtn;
  els.modalDownloadOfflineBtn.disabled = !state.plan || state.plan.stops.length === 0;
  els.modalCloseBtn.setAttribute('aria-label', t.closeModal);

  // Update hub pills
  for (const [hubId, btn] of els.hubButtons.entries()) {
    const active = state.activeHubId === hubId;
    btn.className = active
      ? 'liquid-pill px-2.5 py-1 rounded-xl border border-stone-900 bg-stone-900 text-white text-xs font-semibold shadow-sm'
      : 'liquid-pill px-2.5 py-1 rounded-xl liquid-glass text-stone-800 hover:bg-white text-xs font-medium';
  }

  // Update budget controls
  els.budgetSlider.value = String(state.prefs.timeBudgetMinutes);
  els.budgetReadout.textContent = formatHoursMinutes(state.prefs.timeBudgetMinutes);
  for (const [mins, btn] of els.presetButtons.entries()) {
    const active = state.prefs.timeBudgetMinutes === mins;
    btn.className = active
      ? 'liquid-pill py-1.5 rounded-xl border border-orange-700 bg-orange-700 text-white text-xs font-semibold shadow-xs'
      : 'liquid-pill py-1.5 rounded-xl border border-white/90 bg-white/75 text-stone-700 hover:bg-white text-xs font-semibold';
  }

  els.paceSelect.value = state.prefs.pace;
  els.roundTripCheckbox.checked = state.prefs.roundTrip;

  // Category buttons
  const catState: Record<TourCategory, boolean> = {
    landmark: state.prefs.includeLandmarks,
    cafe: state.prefs.includeCafes,
    viewpoint: state.prefs.includeViewpoints,
  };
  for (const [cat, btn] of els.filterButtons.entries()) {
    const enabled = catState[cat];
    btn.setAttribute('aria-pressed', String(enabled));
    btn.className = enabled
      ? 'liquid-pill px-2.5 py-1 rounded-xl border border-stone-800 bg-stone-800 text-white text-xs font-semibold shadow-2xs'
      : 'liquid-pill px-2.5 py-1 rounded-xl border border-white/80 bg-white/60 text-stone-500 hover:bg-white text-xs font-medium';
  }

  // Viewport mode buttons
  for (const [mode, btn] of els.modeButtons.entries()) {
    const active = state.viewportMode === mode;
    btn.className = active
      ? 'liquid-pill px-3 py-1.5 rounded-xl text-xs font-semibold bg-white text-stone-900 shadow-xs'
      : 'liquid-pill px-3 py-1.5 rounded-xl text-xs font-semibold text-stone-600 hover:text-stone-900';
  }

  // Pane visibility (Desktop + Mobile)
  const isDesktop = window.innerWidth >= 1024;
  if (isDesktop) {
    els.leftRail.hidden = false;
    els.rightStage.hidden = false;
    els.mapPane.hidden = state.viewportMode === 'diorama';
    els.dioramaPane.hidden = state.viewportMode === 'map';
  } else {
    els.leftRail.hidden = state.mobileTab !== 'itinerary';
    els.rightStage.hidden = state.mobileTab !== 'canvas';
    els.mapPane.hidden = false;
    els.dioramaPane.hidden = false;
  }

  for (const [tab, btn] of els.mobileTabButtons.entries()) {
    const active = state.mobileTab === tab;
    btn.className = active
      ? 'liquid-pill flex-1 py-1.5 rounded-xl text-xs font-semibold border border-stone-900 bg-stone-900 text-white'
      : 'liquid-pill flex-1 py-1.5 rounded-xl text-xs font-semibold border border-white/80 bg-white/75 text-stone-700';
  }

  // Summary strip
  els.summaryContainer.innerHTML = '';
  if (state.plan) {
    const km = (state.plan.totalDistanceMeters / 1000).toFixed(1);
    const overBudget = state.plan.totalMinutes > state.plan.budgetMinutes;
    const pct = Math.min(100, Math.round(state.plan.utilizationRatio * 100));

    const card = document.createElement('div');
    card.className =
      'liquid-glass spring-card rounded-3xl p-3.5 space-y-2.5';
    card.innerHTML = `
      <div class="grid grid-cols-4 gap-2 text-center">
        <div>
          <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(t.stopsLabel)}</div>
          <div class="font-mono-num text-base font-bold text-stone-900">${state.plan.stops.length}</div>
        </div>
        <div>
          <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(t.walkLabel)}</div>
          <div class="font-mono-num text-base font-bold text-stone-900">${km} km</div>
        </div>
        <div>
          <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(t.walkingLabel)}</div>
          <div class="font-mono-num text-base font-bold text-orange-800">${state.plan.totalWalkMinutes}m</div>
        </div>
        <div>
          <div class="text-[10px] uppercase tracking-wider text-stone-500 font-semibold">${escapeHtml(t.totalLabel)}</div>
          <div class="font-mono-num text-base font-bold ${overBudget ? 'text-red-700' : 'text-emerald-800'}">${state.plan.totalMinutes}m</div>
        </div>
      </div>
      <div>
        <div class="flex justify-between text-[11px] text-stone-500 mb-1">
          <span>${escapeHtml(state.plan.routeSource === 'google-routes-api' ? t.googleWalkingRoutes : t.estimatedWalkTiming)}${state.routingLoading ? ` · ${escapeHtml(t.updating)}` : ''}</span>
          <span class="font-mono-num">${state.plan.totalMinutes} / ${state.plan.budgetMinutes} min (${pct}%)</span>
        </div>
        <div class="w-full h-1.5 bg-stone-200/70 rounded-full overflow-hidden">
          <div class="h-full ${overBudget ? 'bg-red-600' : 'bg-orange-700'} transition-all" style="width:${pct}%"></div>
        </div>
      </div>
    `;
    els.summaryContainer.appendChild(card);
  }

  // Elevation & Incline Visual Graph
  renderElevationCard(
    els.elevationContainer,
    state.elevation,
    state.elevationLoading,
    {
      title: t.elevTitle,
      loadingText: t.elevLoading,
      unavailableText: t.elevUnavailable,
      ascentLabel: t.elevAscent,
      maxGradeLabel: t.elevMaxGrade,
      rangeLabel: t.elevRange,
      difficultyEasy: t.elevDiffEasy,
      difficultyModerate: t.elevDiffModerate,
      difficultyChallenging: t.elevDiffChallenging,
      steepWarningSingular: t.elevSteepSingular,
      steepWarningPlural: t.elevSteepPlural,
      flatShort: t.elevFlatShort,
      moderateShort: t.elevModerateShort,
      steepShort: t.elevSteepShort,
      gradeUnit: t.elevGradeUnit,
      sourceAttribution: t.elevAttribution,
    },
    state.selectedStopId,
    (stopId) => callbacks.onSelectStop(stopId)
  );

  // Status / Error / Mandatory Walking Beta Notice
  els.statusBanner.innerHTML = '';
  if (state.loading) {
    const loadingBox = document.createElement('div');
    loadingBox.className =
      'liquid-glass rounded-2xl px-3.5 py-3 text-xs text-stone-700 font-medium';
    loadingBox.textContent = t.discoveringBanner;
    els.statusBanner.appendChild(loadingBox);
  }

  if (state.error) {
    const errBox = document.createElement('div');
    errBox.setAttribute('role', 'alert');
    errBox.className =
      'rounded-2xl border border-red-200 bg-red-50/90 backdrop-blur-md px-3.5 py-3 text-xs text-red-900 flex items-center justify-between gap-2';
    const msg = document.createElement('span');
    msg.textContent = state.error;
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.textContent = t.retry;
    retryBtn.className =
      'liquid-pill shrink-0 px-2.5 py-1 rounded-xl bg-red-800 text-white font-semibold hover:bg-red-700';
    retryBtn.addEventListener('click', () => callbacks.onRetryDiscover());
    errBox.append(msg, retryBtn);
    els.statusBanner.appendChild(errBox);
  }

  if (state.plan && state.plan.stops.length > 0) {
    const betaNotice = document.createElement('p');
    betaNotice.className =
      'text-[11px] leading-snug text-stone-600 bg-white/55 backdrop-blur-sm border border-white/80 rounded-2xl px-3 py-2';
    betaNotice.textContent = t.walkingBetaNotice;
    els.statusBanner.appendChild(betaNotice);
  }

  // Sequenced stops list
  els.stopsList.innerHTML = '';
  if (!state.loading && state.plan && state.plan.stops.length === 0) {
    const empty = document.createElement('div');
    empty.className =
      'liquid-glass rounded-3xl p-5 text-center text-xs text-stone-600';
    empty.textContent = t.emptyStops;
    els.stopsList.appendChild(empty);
  } else if (state.plan) {
    state.plan.stops.forEach((stop, idx) => {
      const card = buildStopCard(
        stop,
        idx,
        state.plan!.stops.length,
        stop.place.id === state.selectedStopId,
        t,
        callbacks
      );
      els.stopsList.appendChild(card);
    });

    if (state.prefs.roundTrip && state.plan.stops.length > 0) {
      const returnCard = document.createElement('div');
      returnCard.className =
        'liquid-glass rounded-2xl px-3.5 py-2.5 text-xs text-stone-700 flex items-center justify-between';
      returnCard.innerHTML = `
        <span class="font-medium">${escapeHtml(tFormat(t.returnWalkTo, { name: state.plan.originName }))}</span>
        <span class="font-mono-num text-stone-600">${state.plan.returnWalkMinutes} min · ${state.plan.returnWalkMeters} m</span>
      `;
      els.stopsList.appendChild(returnCard);
    }
  }

  // Add Extra Stop Suggestions (unused Google Maps candidates)
  els.addMoreContainer.innerHTML = '';
  if (state.plan && state.allCandidates.length > state.plan.stops.length) {
    const usedIds = new Set(state.plan.stops.map((s) => s.place.id));
    const extras = state.allCandidates
      .filter((c) => !usedIds.has(c.id))
      .slice(0, 6);
    if (extras.length > 0) {
      const details = document.createElement('details');
      details.className = 'liquid-glass rounded-3xl p-3.5';
      const summary = document.createElement('summary');
      summary.className =
        'cursor-pointer text-xs font-bold uppercase tracking-wider text-stone-700 select-none';
      summary.textContent = tFormat(t.nearbyAlternates, { n: extras.length });
      const list = document.createElement('div');
      list.className = 'mt-2.5 space-y-2';
      for (const extra of extras) {
        const row = document.createElement('div');
        row.className =
          'flex items-center justify-between gap-2 text-xs border-t border-stone-200/60 pt-2';
        const info = document.createElement('div');
        info.className = 'min-w-0';
        const nm = document.createElement('div');
        nm.className = 'font-semibold text-stone-800 truncate';
        nm.textContent = extra.name;
        const meta = document.createElement('div');
        meta.className = 'text-[11px] text-stone-500 capitalize';
        meta.textContent = `${extra.primaryTypeLabel}${extra.rating ? ` · ★ ${extra.rating.toFixed(1)}` : ''}`;
        info.append(nm, meta);

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.textContent = t.addButton;
        addBtn.setAttribute('aria-label', `${t.addButton} ${extra.name}`);
        addBtn.className =
          'liquid-pill shrink-0 px-2.5 py-1 rounded-xl border border-stone-300 bg-white/80 hover:bg-stone-900 hover:text-white text-[11px] font-semibold';
        addBtn.addEventListener('click', () => callbacks.onAddCandidateStop(extra.id));
        row.append(info, addBtn);
        list.appendChild(row);
      }
      details.append(summary, list);
      els.addMoreContainer.appendChild(details);
    }
  }

  // Gemini Maps Grounding Section
  els.groundingContainer.innerHTML = '';
  if (state.groundingLoading || state.grounding || state.groundingError) {
    const box = document.createElement('div');
    box.className = 'liquid-glass rounded-3xl p-4 space-y-2.5';
    const heading = document.createElement('h2');
    heading.className =
      'text-xs font-bold uppercase tracking-[0.1em] text-stone-500';
    heading.textContent = t.areaGuideTitle;
    box.appendChild(heading);

    if (state.groundingLoading && !state.grounding) {
      const p = document.createElement('p');
      p.className = 'text-xs text-stone-500';
      p.textContent = t.gatheringContext;
      box.appendChild(p);
    } else if (state.groundingError && !state.grounding) {
      const p = document.createElement('p');
      p.className = 'text-xs text-stone-600 leading-relaxed';
      p.textContent = state.groundingError;
      box.appendChild(p);

      const areaLink = document.createElement('a');
      areaLink.href = `https://www.google.com/maps/search/?api=1&query=${state.origin.lat},${state.origin.lng}`;
      areaLink.target = '_blank';
      areaLink.rel = 'noopener noreferrer';
      areaLink.className =
        'inline-block text-xs font-semibold text-orange-800 hover:text-orange-700 underline';
      areaLink.textContent = tFormat(t.openAreaInMaps, {
        name: state.originName,
      });
      box.appendChild(areaLink);
    } else if (state.grounding) {
      if (state.grounding.narrative) {
        const body = document.createElement('div');
        body.className =
          'text-xs leading-relaxed text-stone-700 whitespace-pre-line';
        body.textContent = state.grounding.narrative.replace(/\*\*/g, '');
        box.appendChild(body);
      }

      if (state.grounding.links.length > 0) {
        const linksLabel = document.createElement('div');
        linksLabel.className =
          'text-[11px] font-semibold uppercase tracking-wider text-stone-500 pt-1';
        linksLabel.textContent = t.groundedLinksLabel;
        box.appendChild(linksLabel);

        const ul = document.createElement('ul');
        ul.className = 'space-y-1.5';
        for (const link of state.grounding.links) {
          const li = document.createElement('li');
          li.className = 'text-xs';
          const a = document.createElement('a');
          a.href = link.uri;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.className =
            'font-semibold text-orange-800 hover:text-orange-700 underline';
          a.textContent = link.title;
          li.appendChild(a);
          if (link.snippets.length > 0) {
            const snip = document.createElement('p');
            snip.className = 'text-[11px] text-stone-500 mt-0.5';
            snip.textContent = `“${link.snippets[0]}”`;
            li.appendChild(snip);
          }
          ul.appendChild(li);
        }
        box.appendChild(ul);
      }
    }
    els.groundingContainer.appendChild(box);
  }

  // Saved Offline Maps Section
  els.savedToursContainer.innerHTML = '';
  if (state.savedOfflineTours.length > 0 || !state.pwa.isOnline) {
    const details = document.createElement('details');
    details.dataset.testid = 'saved-offline-tours';
    details.className = 'liquid-glass rounded-3xl p-3.5';
    if (!state.pwa.isOnline || state.offlineMapSavedFlash) {
      details.open = true;
    }

    const summary = document.createElement('summary');
    summary.className =
      'cursor-pointer text-xs font-bold uppercase tracking-wider text-stone-700 select-none';
    summary.textContent = tFormat(t.savedToursTitle, {
      n: state.savedOfflineTours.length,
    });
    details.appendChild(summary);

    if (state.savedOfflineTours.length === 0) {
      const emptyMsg = document.createElement('p');
      emptyMsg.className = 'text-xs text-stone-500 mt-2';
      emptyMsg.textContent = t.savedToursEmpty;
      details.appendChild(emptyMsg);
    } else {
      const list = document.createElement('div');
      list.className = 'mt-2.5 space-y-2';
      for (const saved of state.savedOfflineTours) {
        const row = document.createElement('div');
        row.className =
          'flex items-center justify-between gap-2 text-xs border-t border-stone-200/60 pt-2';
        const info = document.createElement('div');
        info.className = 'min-w-0';
        const title = document.createElement('div');
        title.className = 'font-semibold text-stone-800 truncate';
        title.textContent = saved.plan.originName;
        const meta = document.createElement('div');
        meta.className = 'text-[11px] text-stone-500 font-mono-num';
        meta.textContent = `${saved.plan.stops.length} ${t.stopsLabel.toLowerCase()} · ${(saved.plan.totalDistanceMeters / 1000).toFixed(1)} km${saved.elevation ? ` · +${saved.elevation.totalAscentMeters}m` : ''}`;
        info.append(title, meta);

        const btnGroup = document.createElement('div');
        btnGroup.className = 'flex items-center gap-1 shrink-0';
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.textContent = t.loadTourBtn;
        openBtn.className =
          'liquid-pill px-2.5 py-1 rounded-xl bg-stone-900 text-white hover:bg-stone-800 text-[11px] font-semibold';
        openBtn.addEventListener('click', () =>
          callbacks.onLoadSavedOfflineTour(saved.id)
        );
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.textContent = t.deleteTourBtn;
        delBtn.className =
          'liquid-pill px-2 py-1 rounded-xl border border-stone-200 bg-white/80 hover:bg-red-50 hover:text-red-700 text-[11px] font-semibold text-stone-600';
        delBtn.addEventListener('click', () =>
          callbacks.onDeleteSavedOfflineTour(saved.id)
        );
        btnGroup.append(openBtn, delBtn);
        row.append(info, btnGroup);
        list.appendChild(row);
      }
      details.appendChild(list);
    }

    els.savedToursContainer.appendChild(details);
  }
}

function buildStopCard(
  stop: SequencedStop,
  idx: number,
  total: number,
  isSelected: boolean,
  t: TranslationStrings,
  callbacks: AppCallbacks
): HTMLElement {
  const styleMeta = CATEGORY_STYLE[stop.place.category];

  const wrapper = document.createElement('article');
  wrapper.className = isSelected
    ? 'liquid-glass spring-card rounded-3xl border-2 border-orange-700 p-3.5 shadow-md space-y-2.5'
    : 'liquid-glass spring-card rounded-3xl p-3.5 space-y-2.5';

  // Walk leg chip above stop
  const walkLine = document.createElement('div');
  walkLine.className =
    'flex items-center justify-between text-[11px] text-stone-500 pb-1.5 border-b border-stone-200/60';
  const legLabel = document.createElement('span');
  legLabel.textContent =
    idx === 0 ? t.walkFromStart : tFormat(t.walkFromStop, { n: idx });
  const legMetric = document.createElement('span');
  legMetric.className = 'font-mono-num font-medium text-stone-700';
  legMetric.textContent = `${stop.walkFromPrevMinutes} min · ${stop.walkFromPrevMeters} m`;
  walkLine.append(legLabel, legMetric);

  // Header row with numbered circle + native select button + category badge
  const topRow = document.createElement('div');
  topRow.className = 'flex items-start gap-2.5';

  const orderBadge = document.createElement('span');
  orderBadge.style.backgroundColor = styleMeta.dotColor;
  orderBadge.className =
    'w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 shadow-xs';
  orderBadge.textContent = String(stop.order);

  const infoCol = document.createElement('div');
  infoCol.className = 'min-w-0 flex-1';

  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className =
    'text-left font-bold text-sm text-stone-900 hover:text-orange-800 leading-snug transition-colors';
  titleBtn.textContent = stop.place.name;
  titleBtn.setAttribute(
    'aria-label',
    `Focus ${stop.order}: ${stop.place.name}`
  );
  titleBtn.addEventListener('click', () =>
    callbacks.onSelectStop(isSelected ? null : stop.place.id)
  );

  const subRow = document.createElement('div');
  subRow.className = 'flex flex-wrap items-center gap-1.5 mt-1';

  const catBadge = document.createElement('span');
  catBadge.className = `inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-semibold capitalize ${styleMeta.badgeClass}`;
  catBadge.textContent = stop.place.primaryTypeLabel;
  subRow.appendChild(catBadge);

  if (stop.place.rating !== null) {
    const ratingSpan = document.createElement('span');
    ratingSpan.className = 'text-[11px] font-mono-num text-stone-600';
    ratingSpan.textContent = `★ ${stop.place.rating.toFixed(1)} (${stop.place.userRatingCount.toLocaleString()})`;
    subRow.appendChild(ratingSpan);
  }

  if (stop.place.openNow === true) {
    const openSpan = document.createElement('span');
    openSpan.className = 'text-[11px] font-semibold text-emerald-700';
    openSpan.textContent = t.openNow;
    subRow.appendChild(openSpan);
  }

  const addr = document.createElement('p');
  addr.className = 'text-[11px] text-stone-500 mt-1 truncate';
  addr.textContent = stop.place.address;

  if (stop.place.editorialSummary) {
    const summary = document.createElement('p');
    summary.className = 'text-xs text-stone-600 mt-1.5 leading-relaxed';
    summary.textContent = stop.place.editorialSummary;
    infoCol.append(titleBtn, subRow, addr, summary);
  } else {
    infoCol.append(titleBtn, subRow, addr);
  }

  topRow.append(orderBadge, infoCol);

  // Collapsible Turn-by-Turn Pedestrian Navigation Steps (Google/Apple Maps style)
  let stepsSection: HTMLElement | null = null;
  if (stop.steps && stop.steps.length > 0) {
    const details = document.createElement('details');
    details.className =
      'rounded-2xl bg-white/55 border border-white/80 px-3 py-2 text-[11px] text-stone-700';
    const summary = document.createElement('summary');
    summary.className =
      'cursor-pointer font-semibold text-stone-800 flex items-center justify-between select-none';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = t.turnByTurnTitle;
    const countSpan = document.createElement('span');
    countSpan.className = 'font-mono-num text-[10px] text-stone-500';
    countSpan.textContent = tFormat(t.stepsCount, { n: stop.steps.length });
    summary.append(titleSpan, countSpan);

    const ol = document.createElement('ol');
    ol.className =
      'mt-2 space-y-1.5 list-decimal list-inside border-t border-stone-200/60 pt-2';
    for (const step of stop.steps) {
      const li = document.createElement('li');
      li.className = 'leading-snug text-stone-700';
      const distText =
        step.distanceMeters >= 1000
          ? `${(step.distanceMeters / 1000).toFixed(1)} km`
          : `${step.distanceMeters} m`;
      li.textContent = `${step.instruction} (${distText})`;
      ol.appendChild(li);
    }

    details.append(summary, ol);
    stepsSection = details;
  }

  // Footer row: Clock window + dwell stepper + reorder/remove/maps link
  const footer = document.createElement('div');
  footer.className =
    'flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200/60';

  const clockEl = document.createElement('span');
  clockEl.className = 'font-mono-num text-[11px] font-medium text-stone-700';
  clockEl.textContent = `${stop.arrivalTimeLabel} – ${stop.departureTimeLabel}`;

  const controls = document.createElement('div');
  controls.className = 'flex items-center gap-1';

  const decBtn = document.createElement('button');
  decBtn.type = 'button';
  decBtn.textContent = '−5m';
  decBtn.setAttribute('aria-label', `-5m ${stop.place.name}`);
  decBtn.className =
    'liquid-pill px-2 py-0.5 rounded-lg border border-stone-200/80 bg-white/70 text-[11px] font-mono-num text-stone-700 hover:bg-white';
  decBtn.addEventListener('click', () =>
    callbacks.onAdjustDwell(stop.place.id, -5)
  );

  const dwellReadout = document.createElement('span');
  dwellReadout.className =
    'px-1.5 text-[11px] font-mono-num font-semibold text-stone-900';
  dwellReadout.textContent = `${stop.dwellMinutes}m`;

  const incBtn = document.createElement('button');
  incBtn.type = 'button';
  incBtn.textContent = '+5m';
  incBtn.setAttribute('aria-label', `+5m ${stop.place.name}`);
  incBtn.className =
    'liquid-pill px-2 py-0.5 rounded-lg border border-stone-200/80 bg-white/70 text-[11px] font-mono-num text-stone-700 hover:bg-white';
  incBtn.addEventListener('click', () =>
    callbacks.onAdjustDwell(stop.place.id, 5)
  );

  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.textContent = '↑';
  upBtn.disabled = idx === 0;
  upBtn.setAttribute('aria-label', `Move ${stop.place.name} up`);
  upBtn.className =
    'liquid-pill px-1.5 py-0.5 rounded-lg border border-stone-200/80 bg-white/70 text-[11px] text-stone-700 hover:bg-white disabled:opacity-35';
  upBtn.addEventListener('click', () =>
    callbacks.onMoveStop(stop.place.id, 'up')
  );

  const downBtn = document.createElement('button');
  downBtn.type = 'button';
  downBtn.textContent = '↓';
  downBtn.disabled = idx === total - 1;
  downBtn.setAttribute('aria-label', `Move ${stop.place.name} down`);
  downBtn.className =
    'liquid-pill px-1.5 py-0.5 rounded-lg border border-stone-200/80 bg-white/70 text-[11px] text-stone-700 hover:bg-white disabled:opacity-35';
  downBtn.addEventListener('click', () =>
    callbacks.onMoveStop(stop.place.id, 'down')
  );

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.textContent = '×';
  removeBtn.setAttribute('aria-label', `Remove ${stop.place.name}`);
  removeBtn.className =
    'liquid-pill px-2 py-0.5 rounded-lg border border-stone-200/80 bg-white/70 text-xs font-bold text-stone-500 hover:bg-red-50 hover:text-red-700 hover:border-red-200';
  removeBtn.addEventListener('click', () =>
    callbacks.onRemoveStop(stop.place.id)
  );

  const mapsLink = document.createElement('a');
  mapsLink.href = stop.place.googleMapsUri;
  mapsLink.target = '_blank';
  mapsLink.rel = 'noopener noreferrer';
  mapsLink.setAttribute('aria-label', `${t.openInMaps}: ${stop.place.name}`);
  mapsLink.className =
    'liquid-pill ms-1 px-2 py-0.5 rounded-lg bg-white/90 border border-stone-200/90 hover:bg-stone-900 hover:text-white text-[11px] font-semibold text-stone-800';
  mapsLink.textContent = t.mapsShort;

  controls.append(
    decBtn,
    dwellReadout,
    incBtn,
    upBtn,
    downBtn,
    removeBtn,
    mapsLink
  );
  footer.append(clockEl, controls);

  if (stepsSection) {
    wrapper.append(walkLine, topRow, stepsSection, footer);
  } else {
    wrapper.append(walkLine, topRow, footer);
  }
  return wrapper;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
