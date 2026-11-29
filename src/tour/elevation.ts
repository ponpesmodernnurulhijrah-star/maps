import { haversineDistanceMeters } from './polyline';
import type {
  ElevationPoint,
  ElevationProfile,
  ElevationSampleInput,
  ElevationStopMarker,
  InclineSeverity,
  LatLng,
  SequencedStop,
  SteepSegment,
} from './types';

export function downsamplePath(path: LatLng[], maxPoints = 48): LatLng[] {
  if (path.length <= maxPoints) return [...path];
  const out: LatLng[] = [path[0]];
  const step = (path.length - 1) / (maxPoints - 1);
  for (let i = 1; i < maxPoints - 1; i++) {
    out.push(path[Math.round(i * step)]);
  }
  out.push(path[path.length - 1]);
  return out;
}

export function classifyInclineSeverity(gradePercent: number): InclineSeverity {
  const abs = Math.abs(gradePercent);
  if (abs >= 8) return 'steep';
  if (abs >= 4.2) return 'moderate';
  return 'flat';
}

export function buildElevationProfile(
  samples: ElevationSampleInput[],
  stops: SequencedStop[] = [],
  source: ElevationProfile['source'] = 'google-elevation-api'
): ElevationProfile | null {
  if (!samples || samples.length < 2) return null;

  const rawDistances: number[] = [0];
  for (let i = 1; i < samples.length; i++) {
    const seg = haversineDistanceMeters(samples[i - 1], samples[i]);
    rawDistances.push(rawDistances[i - 1] + seg);
  }

  let minElevation = Infinity;
  let maxElevation = -Infinity;
  let totalAscent = 0;
  let totalDescent = 0;
  let maxUphillGrade = 0;
  let maxSteepGrade = 0;

  // Light 3-point smoothing to filter single-meter DEM noise while preserving real hill slopes
  const smoothedElevs = samples.map((s, idx) => {
    if (idx === 0 || idx === samples.length - 1) return s.elevationMeters;
    return (
      samples[idx - 1].elevationMeters * 0.2 +
      s.elevationMeters * 0.6 +
      samples[idx + 1].elevationMeters * 0.2
    );
  });

  const points: ElevationPoint[] = samples.map((s, idx) => {
    const elev = Number(smoothedElevs[idx].toFixed(1));
    if (elev < minElevation) minElevation = elev;
    if (elev > maxElevation) maxElevation = elev;

    let gradePercent = 0;
    if (idx > 0) {
      const dDist = rawDistances[idx] - rawDistances[idx - 1];
      const dElev = smoothedElevs[idx] - smoothedElevs[idx - 1];
      if (dElev > 0.35) totalAscent += dElev;
      if (dElev < -0.35) totalDescent += Math.abs(dElev);
      if (dDist >= 5) {
        gradePercent = Math.max(-35, Math.min(35, (dElev / dDist) * 100));
      }
    }

    const roundedGrade = Number(gradePercent.toFixed(1));
    if (roundedGrade > maxUphillGrade) maxUphillGrade = roundedGrade;
    if (Math.abs(roundedGrade) > maxSteepGrade) {
      maxSteepGrade = Math.abs(roundedGrade);
    }

    return {
      lat: s.lat,
      lng: s.lng,
      elevationMeters: elev,
      distanceMeters: Math.round(rawDistances[idx]),
      gradePercent: roundedGrade,
      severity: classifyInclineSeverity(roundedGrade),
    };
  });

  // Backfill point 0 grade from point 1 for smoother start visualization
  if (points.length > 1) {
    points[0].gradePercent = points[1].gradePercent;
    points[0].severity = points[1].severity;
  }

  // Group contiguous steep segments (|grade| >= 7.5%)
  const steepSegments: SteepSegment[] = [];
  let activeStartIdx: number | null = null;
  for (let i = 1; i < points.length; i++) {
    const isSteep = Math.abs(points[i].gradePercent) >= 7.5;
    if (isSteep && activeStartIdx === null) {
      activeStartIdx = i - 1;
    } else if ((!isSteep || i === points.length - 1) && activeStartIdx !== null) {
      const endIdx = isSteep ? i : i - 1;
      const startPt = points[activeStartIdx];
      const endPt = points[endIdx];
      let segMax = 0;
      for (let j = activeStartIdx + 1; j <= endIdx; j++) {
        if (Math.abs(points[j].gradePercent) > segMax) {
          segMax = Math.abs(points[j].gradePercent);
        }
      }
      const deltaElev = endPt.elevationMeters - startPt.elevationMeters;
      steepSegments.push({
        startDistanceMeters: startPt.distanceMeters,
        endDistanceMeters: endPt.distanceMeters,
        maxGradePercent: Number(segMax.toFixed(1)),
        elevationGainMeters: Number(Math.abs(deltaElev).toFixed(1)),
        direction: deltaElev >= 0 ? 'uphill' : 'downhill',
      });
      activeStartIdx = null;
    }
  }

  // Map each sequenced stop to nearest sampled point along path (respecting monotonic progression)
  const stopMarkers: ElevationStopMarker[] = [];
  let searchFrom = 0;
  for (const stop of stops) {
    let bestIdx = searchFrom;
    let bestDist = Infinity;
    for (let i = searchFrom; i < points.length; i++) {
      const d = haversineDistanceMeters(stop.place.location, points[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    searchFrom = bestIdx;
    stopMarkers.push({
      stopId: stop.place.id,
      order: stop.order,
      name: stop.place.name,
      distanceMeters: points[bestIdx].distanceMeters,
      elevationMeters: points[bestIdx].elevationMeters,
    });
  }

  const roundedAscent = Math.round(totalAscent);
  const roundedDescent = Math.round(totalDescent);
  const difficulty: ElevationProfile['difficulty'] =
    roundedAscent >= 110 || maxSteepGrade >= 10
      ? 'challenging'
      : roundedAscent >= 45 || maxSteepGrade >= 5.5
      ? 'moderate'
      : 'easy';

  return {
    points,
    minElevationMeters: Number(minElevation.toFixed(1)),
    maxElevationMeters: Number(maxElevation.toFixed(1)),
    totalAscentMeters: roundedAscent,
    totalDescentMeters: roundedDescent,
    maxUphillGradePercent: Number(maxUphillGrade.toFixed(1)),
    maxSteepGradePercent: Number(maxSteepGrade.toFixed(1)),
    steepSegments,
    stopMarkers,
    difficulty,
    source,
  };
}
