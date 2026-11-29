export type TourCategory = 'landmark' | 'cafe' | 'viewpoint';

export type WalkingPace = 'leisurely' | 'standard' | 'brisk';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface DiscoveredPlace {
  id: string;
  name: string;
  category: TourCategory;
  primaryTypeLabel: string;
  address: string;
  location: LatLng;
  rating: number | null;
  userRatingCount: number;
  openNow: boolean | null;
  googleMapsUri: string;
  editorialSummary: string | null;
  suggestedDwellMinutes: number;
}

export interface WalkStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  maneuver?: string;
}

export interface RouteLeg {
  fromStopId: string;
  toStopId: string;
  distanceMeters: number;
  durationSeconds: number;
  durationMinutes: number;
  encodedPolyline?: string;
  steps?: WalkStep[];
}

export interface SequencedStop {
  order: number;
  place: DiscoveredPlace;
  dwellMinutes: number;
  walkFromPrevMinutes: number;
  walkFromPrevMeters: number;
  arrivalOffsetMinutes: number;
  departureOffsetMinutes: number;
  arrivalTimeLabel: string;
  departureTimeLabel: string;
  steps?: WalkStep[];
}

export interface TourPreferences {
  timeBudgetMinutes: number;
  pace: WalkingPace;
  roundTrip: boolean;
  includeLandmarks: boolean;
  includeCafes: boolean;
  includeViewpoints: boolean;
  startTimeMinutesFromMidnight?: number;
}

export type InclineSeverity = 'flat' | 'moderate' | 'steep';

export interface ElevationSampleInput {
  lat: number;
  lng: number;
  elevationMeters: number;
  resolutionMeters?: number;
}

export interface ElevationPoint {
  lat: number;
  lng: number;
  elevationMeters: number;
  distanceMeters: number;
  gradePercent: number;
  severity: InclineSeverity;
}

export interface SteepSegment {
  startDistanceMeters: number;
  endDistanceMeters: number;
  maxGradePercent: number;
  elevationGainMeters: number;
  direction: 'uphill' | 'downhill';
}

export interface ElevationStopMarker {
  stopId: string;
  order: number;
  name: string;
  distanceMeters: number;
  elevationMeters: number;
}

export interface ElevationProfile {
  points: ElevationPoint[];
  minElevationMeters: number;
  maxElevationMeters: number;
  totalAscentMeters: number;
  totalDescentMeters: number;
  maxUphillGradePercent: number;
  maxSteepGradePercent: number;
  steepSegments: SteepSegment[];
  stopMarkers: ElevationStopMarker[];
  difficulty: 'easy' | 'moderate' | 'challenging';
  source: 'google-elevation-api' | 'copernicus-dem' | 'unavailable';
}

export interface TourPlan {
  origin: LatLng;
  originName: string;
  stops: SequencedStop[];
  totalWalkMinutes: number;
  totalDwellMinutes: number;
  totalMinutes: number;
  totalDistanceMeters: number;
  budgetMinutes: number;
  returnWalkMinutes: number;
  returnWalkMeters: number;
  routeEncodedPolyline: string | null;
  routePath: LatLng[];
  routeSource: 'google-routes-api' | 'estimated';
  utilizationRatio: number;
}

export interface SavedOfflineTour {
  id: string;
  savedAt: number;
  locale: string;
  plan: TourPlan;
  elevation: ElevationProfile | null;
}

export interface GroundingLink {
  title: string;
  uri: string;
  snippets: string[];
}

export interface GroundingInfo {
  narrative: string;
  links: GroundingLink[];
}

export interface StartingHub {
  id: string;
  label: string;
  city: string;
  center: LatLng;
}

export const STARTING_HUBS: StartingHub[] = [
  {
    id: 'sf-north-beach',
    label: 'North Beach & Coit',
    city: 'San Francisco',
    center: { lat: 37.8005, lng: -122.4091 },
  },
  {
    id: 'kyoto-higashiyama',
    label: 'Higashiyama',
    city: 'Kyoto',
    center: { lat: 34.9985, lng: 135.7805 },
  },
  {
    id: 'paris-marais',
    label: 'Le Marais & Seine',
    city: 'Paris',
    center: { lat: 48.8566, lng: 2.3578 },
  },
  {
    id: 'nyc-soho-hudson',
    label: 'SoHo & Hudson River',
    city: 'New York',
    center: { lat: 40.7233, lng: -74.003 },
  },
];
