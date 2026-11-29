import { decodePolyline, haversineDistanceMeters } from './polyline';
import type {
  DiscoveredPlace,
  LatLng,
  RouteLeg,
  SequencedStop,
  TourCategory,
  TourPlan,
  TourPreferences,
  WalkingPace,
} from './types';

const PACE_METERS_PER_MINUTE: Record<WalkingPace, number> = {
  leisurely: 58, // ~3.5 km/h
  standard: 75,  // ~4.5 km/h
  brisk: 92,     // ~5.5 km/h
};

// Street-grid winding multiplier when estimating walking distance from straight-line haversine
const URBAN_DETOUR_FACTOR = 1.42;

export function getDefaultDwellMinutes(category: TourCategory): number {
  switch (category) {
    case 'landmark':
      return 30;
    case 'cafe':
      return 25;
    case 'viewpoint':
      return 18;
  }
}

export function estimateWalkLeg(
  from: LatLng,
  to: LatLng,
  pace: WalkingPace
): { distanceMeters: number; durationMinutes: number } {
  const straight = haversineDistanceMeters(from, to);
  const distanceMeters = Math.round(straight * URBAN_DETOUR_FACTOR);
  const speed = PACE_METERS_PER_MINUTE[pace];
  const durationMinutes =
    distanceMeters < 20 ? 0 : Math.max(1, Math.round(distanceMeters / speed));
  return { distanceMeters, durationMinutes };
}

export function formatClockOffset(
  baseMinutesFromMidnight: number,
  offsetMinutes: number
): string {
  const total = ((Math.round(baseMinutesFromMidnight + offsetMinutes) % 1440) + 1440) % 1440;
  const hours24 = Math.floor(total / 60);
  const mins = total % 60;
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(mins).padStart(2, '0')} ${period}`;
}

export function scoreCandidatePlace(
  place: DiscoveredPlace,
  origin: LatLng,
  maxWalkableRadiusMeters: number
): number {
  const ratingScore = place.rating ? (place.rating - 3.5) * 20 : 12;
  const popularityScore = Math.min(25, Math.log10(Math.max(1, place.userRatingCount)) * 6.5);
  const openBonus = place.openNow === false ? -40 : place.openNow === true ? 10 : 0;
  const dist = haversineDistanceMeters(origin, place.location);
  const proximityRatio = Math.min(1.5, dist / Math.max(400, maxWalkableRadiusMeters));
  const proximityPenalty = proximityRatio * 14;
  return ratingScore + popularityScore + openBonus - proximityPenalty;
}

function getEnabledCategories(prefs: TourPreferences): TourCategory[] {
  const cats: TourCategory[] = [];
  if (prefs.includeLandmarks) cats.push('landmark');
  if (prefs.includeViewpoints) cats.push('viewpoint');
  if (prefs.includeCafes) cats.push('cafe');
  return cats;
}

/**
 * Selects and orders a walkable half-day sequence of landmarks, cafes, and viewpoints
 * that fits comfortably inside `prefs.timeBudgetMinutes`.
 */
export function buildEstimatedTourPlan(
  origin: LatLng,
  originName: string,
  candidates: DiscoveredPlace[],
  prefs: TourPreferences,
  customDwellById: Record<string, number> = {}
): TourPlan {
  const budget = Math.max(45, Math.min(360, prefs.timeBudgetMinutes));
  const enabledCats = getEnabledCategories(prefs);
  const baseStart = prefs.startTimeMinutesFromMidnight ?? 9 * 60 + 30; // 9:30 AM default

  const filtered = candidates.filter(
    (c) => enabledCats.includes(c.category) && c.openNow !== false
  );
  const pool =
    filtered.length > 0
      ? filtered
      : candidates.filter((c) => enabledCats.includes(c.category));

  // Target stop count scales smoothly with time budget (e.g., 60m -> 2-3 stops, 180m -> 5-6 stops, 240m -> 6-7 stops)
  const targetMaxStops = Math.max(2, Math.min(8, Math.round(budget / 34)));
  const maxRadius = Math.max(900, Math.min(3200, budget * PACE_METERS_PER_MINUTE[prefs.pace] * 0.28));

  const scoredByCategory: Record<TourCategory, DiscoveredPlace[]> = {
    landmark: [],
    cafe: [],
    viewpoint: [],
  };

  for (const place of pool) {
    scoredByCategory[place.category].push(place);
  }

  for (const cat of ['landmark', 'cafe', 'viewpoint'] as TourCategory[]) {
    scoredByCategory[cat].sort(
      (a, b) =>
        scoreCandidatePlace(b, origin, maxRadius) -
        scoreCandidatePlace(a, origin, maxRadius)
    );
  }

  // Natural pacing pattern: start with landmark -> viewpoint -> cafe break -> landmark -> viewpoint -> cafe/landmark
  const rhythmPattern: TourCategory[] = [
    'landmark',
    'viewpoint',
    'cafe',
    'landmark',
    'viewpoint',
    'landmark',
    'cafe',
    'viewpoint',
  ].filter((cat): cat is TourCategory => enabledCats.includes(cat as TourCategory));

  const picked: DiscoveredPlace[] = [];
  const usedIds = new Set<string>();
  let currentPoint = origin;
  let elapsedMinutes = 0;

  // Greedily pick next stop matching the natural category rhythm, staying within budget
  let patternIdx = 0;
  let safetyCounter = 0;
  while (picked.length < targetMaxStops && safetyCounter < 24) {
    safetyCounter++;
    const desiredCat =
      rhythmPattern.length > 0
        ? rhythmPattern[patternIdx % rhythmPattern.length]
        : enabledCats[0];
    patternIdx++;

    // Find best nearby unused candidate in desiredCat (or fallback to any enabled category)
    const searchOrder: TourCategory[] = [
      desiredCat,
      ...enabledCats.filter((c) => c !== desiredCat),
    ];

    let chosen: DiscoveredPlace | null = null;
    let fallbackFirst: { place: DiscoveredPlace; cost: number } | null = null;

    for (const cat of searchOrder) {
      const available = scoredByCategory[cat].filter((p) => !usedIds.has(p.id));
      if (available.length === 0) continue;

      // Pick top-scoring candidate weighted by closeness to currentPoint
      available.sort((a, b) => {
        const distA = haversineDistanceMeters(currentPoint, a.location);
        const distB = haversineDistanceMeters(currentPoint, b.location);
        const scoreA = scoreCandidatePlace(a, origin, maxRadius) - distA * 0.015;
        const scoreB = scoreCandidatePlace(b, origin, maxRadius) - distB * 0.015;
        return scoreB - scoreA;
      });

      for (const candidate of available) {
        const legToCandidate = estimateWalkLeg(currentPoint, candidate.location, prefs.pace);
        const dwell = customDwellById[candidate.id] ?? candidate.suggestedDwellMinutes;
        const returnLeg = prefs.roundTrip
          ? estimateWalkLeg(candidate.location, origin, prefs.pace)
          : { distanceMeters: 0, durationMinutes: 0 };

        const projectedTotal =
          elapsedMinutes + legToCandidate.durationMinutes + dwell + returnLeg.durationMinutes;

        if (projectedTotal <= budget) {
          chosen = candidate;
          elapsedMinutes += legToCandidate.durationMinutes + dwell;
          break;
        }
        if (picked.length === 0 && (!fallbackFirst || projectedTotal < fallbackFirst.cost)) {
          fallbackFirst = { place: candidate, cost: projectedTotal };
        }
      }
      if (chosen) break;
    }

    if (!chosen && picked.length === 0 && fallbackFirst) {
      chosen = fallbackFirst.place;
      const leg = estimateWalkLeg(currentPoint, chosen.location, prefs.pace);
      const dwell = customDwellById[chosen.id] ?? chosen.suggestedDwellMinutes;
      elapsedMinutes += leg.durationMinutes + dwell;
    }

    if (!chosen) break;
    usedIds.add(chosen.id);
    picked.push(chosen);
    currentPoint = chosen.location;
  }

  // Order picked stops via nearest-neighbor from origin (keeping the tour genuinely walkable without zig-zagging)
  const ordered = orderStopsNearestNeighbor(origin, picked, prefs.roundTrip);

  return assemblePlanFromSequence(
    origin,
    originName,
    ordered,
    prefs,
    customDwellById,
    undefined,
    undefined,
    baseStart
  );
}

export function orderStopsNearestNeighbor(
  origin: LatLng,
  stops: DiscoveredPlace[],
  roundTrip: boolean
): DiscoveredPlace[] {
  if (stops.length <= 2) return [...stops];
  const remaining = [...stops];
  const ordered: DiscoveredPlace[] = [];
  let cursor = origin;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestCost = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineDistanceMeters(cursor, remaining[i].location);
      // Slight bias on final stop to be closer to origin if roundTrip
      const returnBias =
        roundTrip && remaining.length === 1
          ? 0.3 * haversineDistanceMeters(remaining[i].location, origin)
          : 0;
      if (d + returnBias < bestCost) {
        bestCost = d + returnBias;
        bestIdx = i;
      }
    }
    const [next] = remaining.splice(bestIdx, 1);
    ordered.push(next);
    cursor = next.location;
  }

  return ordered;
}

export function assemblePlanFromSequence(
  origin: LatLng,
  originName: string,
  orderedPlaces: DiscoveredPlace[],
  prefs: TourPreferences,
  customDwellById: Record<string, number> = {},
  googleLegs?: RouteLeg[],
  encodedPolyline?: string | null,
  baseStartMinutes?: number
): TourPlan {
  const budget = Math.max(45, Math.min(360, prefs.timeBudgetMinutes));
  const startClock = baseStartMinutes ?? prefs.startTimeMinutesFromMidnight ?? 9 * 60 + 30;

  let cursorPoint = origin;
  let runningMinutes = 0;
  let totalWalkMinutes = 0;
  let totalDwellMinutes = 0;
  let totalDistanceMeters = 0;

  const stops: SequencedStop[] = orderedPlaces.map((place, idx) => {
    const apiLeg = googleLegs?.[idx];
    const walkLeg = apiLeg
      ? {
          distanceMeters: apiLeg.distanceMeters,
          durationMinutes: apiLeg.durationMinutes,
        }
      : estimateWalkLeg(cursorPoint, place.location, prefs.pace);

    const dwellMinutes = Math.max(
      5,
      Math.min(90, customDwellById[place.id] ?? place.suggestedDwellMinutes)
    );

    const arrivalOffset = runningMinutes + walkLeg.durationMinutes;
    const departureOffset = arrivalOffset + dwellMinutes;

    totalWalkMinutes += walkLeg.durationMinutes;
    totalDwellMinutes += dwellMinutes;
    totalDistanceMeters += walkLeg.distanceMeters;
    runningMinutes = departureOffset;
    cursorPoint = place.location;

    return {
      order: idx + 1,
      place,
      dwellMinutes,
      walkFromPrevMinutes: walkLeg.durationMinutes,
      walkFromPrevMeters: walkLeg.distanceMeters,
      arrivalOffsetMinutes: arrivalOffset,
      departureOffsetMinutes: departureOffset,
      arrivalTimeLabel: formatClockOffset(startClock, arrivalOffset),
      departureTimeLabel: formatClockOffset(startClock, departureOffset),
      steps: apiLeg?.steps,
    };
  });

  let returnWalkMinutes = 0;
  let returnWalkMeters = 0;
  if (prefs.roundTrip && orderedPlaces.length > 0) {
    const returnLeg = googleLegs?.[orderedPlaces.length];
    if (returnLeg) {
      returnWalkMinutes = returnLeg.durationMinutes;
      returnWalkMeters = returnLeg.distanceMeters;
    } else {
      const est = estimateWalkLeg(
        orderedPlaces[orderedPlaces.length - 1].location,
        origin,
        prefs.pace
      );
      returnWalkMinutes = est.durationMinutes;
      returnWalkMeters = est.distanceMeters;
    }
    totalWalkMinutes += returnWalkMinutes;
    totalDistanceMeters += returnWalkMeters;
  }

  const totalMinutes = totalWalkMinutes + totalDwellMinutes;
  const decodedPath = encodedPolyline ? decodePolyline(encodedPolyline) : [];
  const fallbackPath: LatLng[] = [
    origin,
    ...orderedPlaces.map((p) => p.location),
    ...(prefs.roundTrip && orderedPlaces.length > 0 ? [origin] : []),
  ];

  return {
    origin,
    originName,
    stops,
    totalWalkMinutes,
    totalDwellMinutes,
    totalMinutes,
    totalDistanceMeters,
    budgetMinutes: budget,
    returnWalkMinutes,
    returnWalkMeters,
    routeEncodedPolyline: encodedPolyline ?? null,
    routePath: decodedPath.length >= 2 ? decodedPath : fallbackPath,
    routeSource: googleLegs && googleLegs.length > 0 ? 'google-routes-api' : 'estimated',
    utilizationRatio: budget > 0 ? totalMinutes / budget : 0,
  };
}
