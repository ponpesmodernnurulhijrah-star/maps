import test from 'node:test';
import assert from 'node:assert/strict';
import { buildElevationProfile, classifyInclineSeverity, downsamplePath } from './elevation';
import type { DiscoveredPlace, SequencedStop } from './types';

test('downsamplePath caps path length while preserving endpoints', () => {
  const path = Array.from({ length: 120 }, (_, i) => ({
    lat: 37.8 + i * 0.0001,
    lng: -122.4 - i * 0.0001,
  }));
  const sampled = downsamplePath(path, 40);
  assert.equal(sampled.length, 40);
  assert.deepEqual(sampled[0], path[0]);
  assert.deepEqual(sampled[sampled.length - 1], path[path.length - 1]);
});

test('classifyInclineSeverity categorizes flat, moderate, and steep grades', () => {
  assert.equal(classifyInclineSeverity(2.1), 'flat');
  assert.equal(classifyInclineSeverity(5.5), 'moderate');
  assert.equal(classifyInclineSeverity(-9.4), 'steep');
  assert.equal(classifyInclineSeverity(11.0), 'steep');
});

test('buildElevationProfile computes ascent, steep segments, difficulty, and stop markers', () => {
  const fakeStopPlace: DiscoveredPlace = {
    id: 'coit-tower',
    name: 'Coit Tower',
    category: 'landmark',
    primaryTypeLabel: 'Landmark',
    address: '1 Telegraph Hill Blvd',
    location: { lat: 37.8024, lng: -122.4058 },
    rating: 4.7,
    userRatingCount: 1200,
    openNow: true,
    googleMapsUri: 'https://maps.google.com',
    editorialSummary: null,
    suggestedDwellMinutes: 30,
  };

  const stop: SequencedStop = {
    order: 1,
    place: fakeStopPlace,
    dwellMinutes: 30,
    walkFromPrevMinutes: 8,
    walkFromPrevMeters: 420,
    arrivalOffsetMinutes: 8,
    departureOffsetMinutes: 38,
    arrivalTimeLabel: '9:38 AM',
    departureTimeLabel: '10:08 AM',
  };

  // Simulated climb up Telegraph Hill (~100m steps with steep middle incline)
  const samples = [
    { lat: 37.8000, lng: -122.4090, elevationMeters: 12 },
    { lat: 37.8008, lng: -122.4080, elevationMeters: 16 },
    { lat: 37.8016, lng: -122.4070, elevationMeters: 34 },
    { lat: 37.8024, lng: -122.4058, elevationMeters: 62 },
    { lat: 37.8032, lng: -122.4046, elevationMeters: 65 },
  ];

  const profile = buildElevationProfile(samples, [stop]);
  assert.ok(profile);
  assert.equal(profile.points.length, 5);
  assert.ok(profile.totalAscentMeters >= 45);
  assert.ok(profile.maxUphillGradePercent >= 10);
  assert.equal(profile.difficulty, 'challenging');
  assert.ok(profile.steepSegments.length >= 1);
  assert.equal(profile.stopMarkers.length, 1);
  assert.equal(profile.stopMarkers[0].stopId, 'coit-tower');
});
