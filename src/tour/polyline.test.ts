import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodePolyline,
  haversineDistanceMeters,
  latLngToLocalMeters,
} from './polyline';

test('decodePolyline decodes standard Google encoded polyline', () => {
  // Classic Google polyline example: "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
  const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(pts.length, 3);
  assert.ok(Math.abs(pts[0].lat - 38.5) < 0.001);
  assert.ok(Math.abs(pts[0].lng - -120.2) < 0.001);
  assert.ok(Math.abs(pts[1].lat - 40.7) < 0.001);
  assert.ok(Math.abs(pts[1].lng - -120.95) < 0.001);
  assert.ok(Math.abs(pts[2].lat - 43.252) < 0.001);
  assert.ok(Math.abs(pts[2].lng - -126.453) < 0.001);
});

test('decodePolyline handles empty string safely', () => {
  assert.deepEqual(decodePolyline(''), []);
});

test('haversineDistanceMeters returns realistic city-block distance', () => {
  const coitTower = { lat: 37.8024, lng: -122.4058 };
  const washingtonSquare = { lat: 37.8008, lng: -122.4099 };
  const meters = haversineDistanceMeters(coitTower, washingtonSquare);
  assert.ok(meters > 350 && meters < 480, `Expected ~400m, got ${meters}`);
});

test('latLngToLocalMeters maps origin to (0,0) and north to negative Z', () => {
  const origin = { lat: 37.8, lng: -122.4 };
  assert.deepEqual(latLngToLocalMeters(origin, origin), { x: 0, z: 0 });
  const northPoint = { lat: 37.801, lng: -122.4 };
  const local = latLngToLocalMeters(northPoint, origin);
  assert.ok(Math.abs(local.x) < 1e-6);
  assert.ok(local.z < -100, `Expected North to be negative Z, got ${local.z}`);
});
