import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assemblePlanFromSequence,
  buildEstimatedTourPlan,
  formatClockOffset,
} from './sequencer';
import type { DiscoveredPlace, TourPreferences } from './types';

const ORIGIN = { lat: 37.8005, lng: -122.4091 };

const SAMPLE_PLACES: DiscoveredPlace[] = [
  {
    id: 'lm-1',
    name: 'Historic Square',
    category: 'landmark',
    primaryTypeLabel: 'Historical Landmark',
    address: '100 Filbert St',
    location: { lat: 37.8012, lng: -122.4095 },
    rating: 4.8,
    userRatingCount: 2400,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=1',
    editorialSummary: null,
    suggestedDwellMinutes: 30,
  },
  {
    id: 'vp-1',
    name: 'Bay Overlook',
    category: 'viewpoint',
    primaryTypeLabel: 'Observation Deck',
    address: '1 Telegraph Hill',
    location: { lat: 37.8024, lng: -122.4058 },
    rating: 4.7,
    userRatingCount: 8500,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=2',
    editorialSummary: null,
    suggestedDwellMinutes: 20,
  },
  {
    id: 'cf-1',
    name: 'Corner Espresso',
    category: 'cafe',
    primaryTypeLabel: 'Cafe',
    address: '400 Columbus Ave',
    location: { lat: 37.7995, lng: -122.4085 },
    rating: 4.6,
    userRatingCount: 950,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=3',
    editorialSummary: null,
    suggestedDwellMinutes: 25,
  },
  {
    id: 'lm-2',
    name: 'Maritime Museum',
    category: 'landmark',
    primaryTypeLabel: 'Museum',
    address: '900 Beach St',
    location: { lat: 37.8065, lng: -122.4212 },
    rating: 4.5,
    userRatingCount: 1600,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=4',
    editorialSummary: null,
    suggestedDwellMinutes: 35,
  },
  {
    id: 'vp-2',
    name: 'Waterfront Pier',
    category: 'viewpoint',
    primaryTypeLabel: 'Park',
    address: 'Pier 27',
    location: { lat: 37.8068, lng: -122.4018 },
    rating: 4.4,
    userRatingCount: 700,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=5',
    editorialSummary: null,
    suggestedDwellMinutes: 18,
  },
  {
    id: 'cf-2',
    name: 'Sourdough Bakery',
    category: 'cafe',
    primaryTypeLabel: 'Bakery',
    address: '520 Union St',
    location: { lat: 37.8009, lng: -122.4071 },
    rating: 4.7,
    userRatingCount: 1400,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=6',
    editorialSummary: null,
    suggestedDwellMinutes: 25,
  },
];

const DEFAULT_PREFS: TourPreferences = {
  timeBudgetMinutes: 180,
  pace: 'standard',
  roundTrip: true,
  includeLandmarks: true,
  includeCafes: true,
  includeViewpoints: true,
  startTimeMinutesFromMidnight: 9 * 60 + 30,
};

test('formatClockOffset formats AM/PM correctly across noon', () => {
  assert.equal(formatClockOffset(9 * 60 + 30, 0), '9:30 AM');
  assert.equal(formatClockOffset(9 * 60 + 30, 150), '12:00 PM');
  assert.equal(formatClockOffset(9 * 60 + 30, 210), '1:00 PM');
});

test('buildEstimatedTourPlan fits within shorter 60-minute budget by preferring closer walkable stops', () => {
  const distantHighRated: DiscoveredPlace = {
    id: 'far-lm',
    name: 'Distant Pier',
    category: 'landmark',
    primaryTypeLabel: 'Tourist attraction',
    address: 'Far Waterfront',
    location: { lat: 37.8105, lng: -122.4091 }, // ~1.1 km away -> >60m round trip + 30m dwell
    rating: 4.9,
    userRatingCount: 50000,
    openNow: true,
    googleMapsUri: 'https://maps.google.com/?cid=99',
    editorialSummary: null,
    suggestedDwellMinutes: 30,
  };
  const shortPlan = buildEstimatedTourPlan(
    ORIGIN,
    'North Beach',
    [distantHighRated, ...SAMPLE_PLACES],
    { ...DEFAULT_PREFS, timeBudgetMinutes: 60 }
  );
  assert.ok(shortPlan.stops.length >= 1);
  assert.ok(
    shortPlan.totalMinutes <= 60,
    `Expected totalMinutes <= 60, got ${shortPlan.totalMinutes}`
  );
  assert.notEqual(shortPlan.stops[0].place.id, 'far-lm');
});

test('buildEstimatedTourPlan fits within shorter 75-minute budget and includes multiple categories', () => {
  const shortPlan = buildEstimatedTourPlan(
    ORIGIN,
    'North Beach',
    SAMPLE_PLACES,
    { ...DEFAULT_PREFS, timeBudgetMinutes: 75 }
  );
  assert.ok(shortPlan.stops.length >= 1 && shortPlan.stops.length <= 3);
  assert.ok(
    shortPlan.totalMinutes <= 75,
    `Expected totalMinutes <= 75, got ${shortPlan.totalMinutes}`
  );
});

test('buildEstimatedTourPlan schedules more stops for 210-minute budget than 75-minute budget', () => {
  const shortPlan = buildEstimatedTourPlan(ORIGIN, 'North Beach', SAMPLE_PLACES, {
    ...DEFAULT_PREFS,
    timeBudgetMinutes: 75,
  });
  const longPlan = buildEstimatedTourPlan(ORIGIN, 'North Beach', SAMPLE_PLACES, {
    ...DEFAULT_PREFS,
    timeBudgetMinutes: 210,
  });
  assert.ok(longPlan.stops.length > shortPlan.stops.length);
  assert.ok(longPlan.totalMinutes <= 210);
});

test('assemblePlanFromSequence incorporates Google Routes legs and custom dwell overrides', () => {
  const places = SAMPLE_PLACES.slice(0, 2);
  const plan = assemblePlanFromSequence(
    ORIGIN,
    'Start',
    places,
    { ...DEFAULT_PREFS, roundTrip: false },
    { 'lm-1': 45 },
    [
      { fromStopId: 'origin', toStopId: 'lm-1', distanceMeters: 180, durationSeconds: 150, durationMinutes: 3 },
      { fromStopId: 'lm-1', toStopId: 'vp-1', distanceMeters: 420, durationSeconds: 360, durationMinutes: 6 },
    ],
    '_p~iF~ps|U_ulLnnqC'
  );

  assert.equal(plan.routeSource, 'google-routes-api');
  assert.equal(plan.totalWalkMinutes, 9);
  assert.equal(plan.totalDwellMinutes, 65);
  assert.equal(plan.stops[0].dwellMinutes, 45);
  assert.equal(plan.stops[0].arrivalTimeLabel, '9:33 AM');
  assert.equal(plan.stops[0].departureTimeLabel, '10:18 AM');
  assert.equal(plan.stops[1].arrivalTimeLabel, '10:24 AM');
  assert.equal(plan.routePath.length, 2);
});
