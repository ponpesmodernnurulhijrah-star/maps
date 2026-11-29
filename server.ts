import express from 'express';
import type { Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';
const PORT = Number(process.env.PORT) || 3000;

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  );
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaError(status: number, bodyText: string): boolean {
  return (
    status === 429 ||
    bodyText.includes('RESOURCE_EXHAUSTED') ||
    bodyText.includes('OVER_QUERY_LIMIT')
  );
}

interface RawPlaceResult {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  types?: string[];
  currentOpeningHours?: { openNow?: boolean };
  googleMapsUri?: string;
  editorialSummary?: { text?: string };
}

function mapRawPlace(
  raw: RawPlaceResult,
  category: 'landmark' | 'cafe' | 'viewpoint'
) {
  const lat = raw.location?.latitude;
  const lng = raw.location?.longitude;
  if (!raw.id || typeof lat !== 'number' || typeof lng !== 'number') {
    return null;
  }

  const defaultDwell =
    category === 'landmark' ? 30 : category === 'cafe' ? 25 : 18;

  return {
    id: raw.id,
    name: raw.displayName?.text || 'Unnamed Stop',
    category,
    primaryTypeLabel:
      raw.primaryTypeDisplayName?.text ||
      (raw.primaryType
        ? raw.primaryType.replace(/_/g, ' ')
        : category),
    address: raw.shortFormattedAddress || raw.formattedAddress || '',
    location: { lat, lng },
    rating: typeof raw.rating === 'number' ? raw.rating : null,
    userRatingCount:
      typeof raw.userRatingCount === 'number' ? raw.userRatingCount : 0,
    openNow:
      typeof raw.currentOpeningHours?.openNow === 'boolean'
        ? raw.currentOpeningHours.openNow
        : null,
    googleMapsUri:
      raw.googleMapsUri ||
      `https://www.google.com/maps/search/?api=1&query=${lat},${lng}&query_place_id=${encodeURIComponent(raw.id)}`,
    editorialSummary: raw.editorialSummary?.text || null,
    suggestedDwellMinutes: defaultDwell,
  };
}

async function fetchNearbyBucket(
  apiKey: string,
  lat: number,
  lng: number,
  radiusMeters: number,
  includedTypes: string[],
  maxResultCount: number,
  languageCode = 'en'
): Promise<{ places: RawPlaceResult[]; quotaExceeded: boolean; error?: string }> {
  const clampedRadius = Math.max(250, Math.min(50000, radiusMeters));
  const response = await fetch(
    'https://places.googleapis.com/v1/places:searchNearby',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID,
        'X-Goog-FieldMask': [
          'places.id',
          'places.displayName',
          'places.formattedAddress',
          'places.shortFormattedAddress',
          'places.location',
          'places.rating',
          'places.userRatingCount',
          'places.primaryType',
          'places.primaryTypeDisplayName',
          'places.types',
          'places.currentOpeningHours.openNow',
          'places.googleMapsUri',
          'places.editorialSummary',
        ].join(','),
      },
      body: JSON.stringify({
        includedTypes,
        maxResultCount,
        rankPreference: 'POPULARITY',
        languageCode,
        locationRestriction: {
          circle: {
            center: { latitude: lat, longitude: lng },
            radius: clampedRadius,
          },
        },
      }),
    }
  );

  if (!response.ok) {
    const errText = await response.text();
    if (isQuotaError(response.status, errText)) {
      return { places: [], quotaExceeded: true, error: errText };
    }
    return {
      places: [],
      quotaExceeded: false,
      error: `Places Nearby error (${response.status}): ${errText}`,
    };
  }

  const json = (await response.json()) as { places?: RawPlaceResult[] };
  return { places: json.places ?? [], quotaExceeded: false };
}

function parseDurationSeconds(durationStr?: string): number {
  if (!durationStr) return 0;
  const match = durationStr.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/maps-config', (_req: Request, res: Response) => {
    const apiKey = getMapsApiKey();
    res.json({
      apiKey,
      hasKey: Boolean(apiKey),
      mapId: 'DEMO_MAP_ID',
      attributionId: ATTRIBUTION_ID,
    });
  });

  app.post('/api/places/discover', async (req: Request, res: Response) => {
    const apiKey = getMapsApiKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'Google Maps API key is not configured on the server.',
      });
      return;
    }

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const radiusMeters = Number(req.body?.radiusMeters) || 1800;
    const languageCode = String(req.body?.languageCode || 'en').slice(0, 10);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid lat and lng coordinates are required.' });
      return;
    }

    try {
      const [landmarksRes, cafesRes, viewpointsRes] = await Promise.all([
        fetchNearbyBucket(
          apiKey,
          lat,
          lng,
          radiusMeters,
          [
            'tourist_attraction',
            'museum',
            'historical_landmark',
            'monument',
            'art_gallery',
            'cultural_landmark',
          ],
          10,
          languageCode
        ),
        fetchNearbyBucket(
          apiKey,
          lat,
          lng,
          Math.min(radiusMeters, 1500),
          ['cafe', 'coffee_shop', 'bakery', 'tea_house'],
          8,
          languageCode
        ),
        fetchNearbyBucket(
          apiKey,
          lat,
          lng,
          radiusMeters,
          [
            'observation_deck',
            'scenic_spot',
            'park',
            'botanical_garden',
            'plaza',
          ],
          8,
          languageCode
        ),
      ]);

      if (
        landmarksRes.quotaExceeded ||
        cafesRes.quotaExceeded ||
        viewpointsRes.quotaExceeded
      ) {
        res.status(429).json({
          error: 'Google Maps Places quota exceeded.',
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }

      const seen = new Set<string>();
      const places: NonNullable<ReturnType<typeof mapRawPlace>>[] = [];

      const pushBucket = (
        rawList: RawPlaceResult[],
        category: 'landmark' | 'cafe' | 'viewpoint'
      ) => {
        for (const raw of rawList) {
          const mapped = mapRawPlace(raw, category);
          if (mapped && !seen.has(mapped.id)) {
            seen.add(mapped.id);
            places.push(mapped);
          }
        }
      };

      pushBucket(landmarksRes.places, 'landmark');
      pushBucket(viewpointsRes.places, 'viewpoint');
      pushBucket(cafesRes.places, 'cafe');

      if (
        places.length === 0 &&
        (landmarksRes.error || cafesRes.error || viewpointsRes.error)
      ) {
        res.status(502).json({
          error:
            landmarksRes.error ||
            cafesRes.error ||
            viewpointsRes.error ||
            'Failed to load nearby places.',
        });
        return;
      }

      res.json({ places });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error ? err.message : 'Failed to discover places.',
      });
    }
  });

  app.post('/api/places/autocomplete', async (req: Request, res: Response) => {
    const apiKey = getMapsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Google Maps API key is not configured.' });
      return;
    }

    const input = String(req.body?.input || '').trim();
    const languageCode = String(req.body?.languageCode || 'en').slice(0, 10);
    const sessionToken = req.body?.sessionToken
      ? String(req.body.sessionToken)
      : undefined;

    if (input.length < 2) {
      res.json({ suggestions: [] });
      return;
    }

    try {
      const response = await fetch(
        'https://places.googleapis.com/v1/places:autocomplete',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID,
            'X-Goog-FieldMask': [
              'suggestions.placePrediction.placeId',
              'suggestions.placePrediction.text.text',
              'suggestions.placePrediction.structuredFormat.mainText.text',
              'suggestions.placePrediction.structuredFormat.secondaryText.text',
            ].join(','),
          },
          body: JSON.stringify({
            input,
            languageCode,
            ...(sessionToken ? { sessionToken } : {}),
          }),
        }
      );

      if (!response.ok) {
        const errText = await response.text();
        if (isQuotaError(response.status, errText)) {
          res.status(429).json({
            error: 'Google Maps Autocomplete quota exceeded.',
            status: 'RESOURCE_EXHAUSTED',
          });
          return;
        }
        res.status(response.status).json({ error: errText });
        return;
      }

      const data = (await response.json()) as {
        suggestions?: Array<{
          placePrediction?: {
            placeId?: string;
            text?: { text?: string };
            structuredFormat?: {
              mainText?: { text?: string };
              secondaryText?: { text?: string };
            };
          };
        }>;
      };

      const suggestions = (data.suggestions ?? [])
        .map((s) => s.placePrediction)
        .filter((p): p is NonNullable<typeof p> => Boolean(p?.placeId))
        .map((p) => ({
          placeId: p.placeId!,
          label: p.text?.text || p.structuredFormat?.mainText?.text || '',
          mainText: p.structuredFormat?.mainText?.text || p.text?.text || '',
          secondaryText: p.structuredFormat?.secondaryText?.text || '',
        }));

      res.json({ suggestions });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Autocomplete failed.',
      });
    }
  });

  app.get('/api/places/details/:id', async (req: Request, res: Response) => {
    const apiKey = getMapsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Google Maps API key is not configured.' });
      return;
    }

    const placeId = String(req.params.id || '').trim();
    if (!placeId) {
      res.status(400).json({ error: 'Place ID is required.' });
      return;
    }

    const url = new URL(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`
    );
    const detailLang =
      typeof req.query.languageCode === 'string' && req.query.languageCode
        ? req.query.languageCode.slice(0, 10)
        : 'en';
    url.searchParams.set('languageCode', detailLang);
    if (typeof req.query.sessionToken === 'string' && req.query.sessionToken) {
      url.searchParams.set('sessionToken', req.query.sessionToken);
    }

    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID,
          'X-Goog-FieldMask': 'id,displayName,formattedAddress,location',
        },
      });

      if (!response.ok) {
        const errText = await response.text();
        if (isQuotaError(response.status, errText)) {
          res.status(429).json({
            error: 'Google Maps Place Details quota exceeded.',
            status: 'RESOURCE_EXHAUSTED',
          });
          return;
        }
        res.status(response.status).json({ error: errText });
        return;
      }

      const data = (await response.json()) as RawPlaceResult;
      if (
        typeof data.location?.latitude !== 'number' ||
        typeof data.location?.longitude !== 'number'
      ) {
        res.status(404).json({ error: 'Location coordinates not available for place.' });
        return;
      }

      res.json({
        id: data.id || placeId,
        name: data.displayName?.text || data.formattedAddress || 'Selected Area',
        formattedAddress: data.formattedAddress || '',
        location: {
          lat: data.location.latitude,
          lng: data.location.longitude,
        },
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Place details lookup failed.',
      });
    }
  });

  app.post('/api/routes/walk', async (req: Request, res: Response) => {
    const apiKey = getMapsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Google Maps API key is not configured.' });
      return;
    }

    const origin = req.body?.origin as { lat?: number; lng?: number } | undefined;
    const destination = req.body?.destination as
      | { lat?: number; lng?: number }
      | undefined;
    const intermediates = Array.isArray(req.body?.intermediates)
      ? (req.body.intermediates as Array<{ lat?: number; lng?: number }>)
      : [];
    const optimizeWaypointOrder =
      Boolean(req.body?.optimizeWaypointOrder) && intermediates.length >= 2;
    const languageCode = String(req.body?.languageCode || 'en-US').slice(0, 10);

    if (
      !origin ||
      !destination ||
      !Number.isFinite(origin.lat) ||
      !Number.isFinite(origin.lng) ||
      !Number.isFinite(destination.lat) ||
      !Number.isFinite(destination.lng)
    ) {
      res.status(400).json({ error: 'Valid origin and destination are required.' });
      return;
    }

    const toWaypoint = (pt: { lat?: number; lng?: number }) => ({
      location: {
        latLng: {
          latitude: Number(pt.lat),
          longitude: Number(pt.lng),
        },
      },
    });

    const fieldMaskParts = [
      'routes.duration',
      'routes.distanceMeters',
      'routes.polyline.encodedPolyline',
      'routes.legs.duration',
      'routes.legs.distanceMeters',
      'routes.legs.polyline.encodedPolyline',
      'routes.legs.steps.distanceMeters',
      'routes.legs.steps.staticDuration',
      'routes.legs.steps.navigationInstruction',
    ];
    if (optimizeWaypointOrder) {
      fieldMaskParts.push('routes.optimizedIntermediateWaypointIndex');
    }

    try {
      // Note: Do NOT pass routingPreference for travelMode: 'WALK' (unsupported on non-motorized modes).
      const response = await fetch(
        'https://routes.googleapis.com/directions/v2:computeRoutes',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID,
            'X-Goog-FieldMask': fieldMaskParts.join(','),
          },
          body: JSON.stringify({
            origin: toWaypoint(origin),
            destination: toWaypoint(destination),
            ...(intermediates.length > 0
              ? { intermediates: intermediates.map(toWaypoint) }
              : {}),
            travelMode: 'WALK',
            ...(optimizeWaypointOrder ? { optimizeWaypointOrder: true } : {}),
            languageCode,
            units: 'METRIC',
          }),
        }
      );

      if (!response.ok) {
        const errText = await response.text();
        if (isQuotaError(response.status, errText)) {
          res.status(429).json({
            error: 'Google Maps Routes quota exceeded.',
            status: 'RESOURCE_EXHAUSTED',
          });
          return;
        }
        res.status(response.status).json({ error: errText });
        return;
      }

      const data = (await response.json()) as {
        routes?: Array<{
          distanceMeters?: number;
          duration?: string;
          polyline?: { encodedPolyline?: string };
          optimizedIntermediateWaypointIndex?: number[];
          legs?: Array<{
            distanceMeters?: number;
            duration?: string;
            polyline?: { encodedPolyline?: string };
            steps?: Array<{
              distanceMeters?: number;
              staticDuration?: string;
              navigationInstruction?: {
                maneuver?: string;
                instructions?: string;
              };
            }>;
          }>;
        }>;
      };

      const route = data.routes?.[0];
      if (!route) {
        res.status(404).json({ error: 'No walkable route returned.' });
        return;
      }

      const legs = (route.legs ?? []).map((leg, idx) => {
        const durationSeconds = parseDurationSeconds(leg.duration);
        const steps = (leg.steps ?? [])
          .filter((s) => Boolean(s.navigationInstruction?.instructions))
          .map((s) => ({
            instruction: s.navigationInstruction!.instructions!,
            distanceMeters: s.distanceMeters ?? 0,
            durationSeconds: parseDurationSeconds(s.staticDuration),
            maneuver: s.navigationInstruction?.maneuver,
          }));
        return {
          fromStopId: idx === 0 ? 'origin' : `stop-${idx}`,
          toStopId: `stop-${idx + 1}`,
          distanceMeters: leg.distanceMeters ?? 0,
          durationSeconds,
          durationMinutes: Math.max(1, Math.round(durationSeconds / 60)),
          encodedPolyline: leg.polyline?.encodedPolyline,
          steps,
        };
      });

      res.json({
        distanceMeters: route.distanceMeters ?? 0,
        durationSeconds: parseDurationSeconds(route.duration),
        encodedPolyline: route.polyline?.encodedPolyline ?? null,
        optimizedIntermediateWaypointIndex:
          route.optimizedIntermediateWaypointIndex ?? null,
        legs,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Walking route calculation failed.',
      });
    }
  });

  app.post('/api/routes/elevation', async (req: Request, res: Response) => {
    const apiKey = getMapsApiKey();
    if (!apiKey) {
      res.status(503).json({ error: 'Google Maps API key is not configured.' });
      return;
    }

    const rawPoints = Array.isArray(req.body?.points)
      ? (req.body.points as Array<{ lat?: number; lng?: number }>)
      : [];
    const encodedPolyline =
      typeof req.body?.encodedPolyline === 'string'
        ? req.body.encodedPolyline.trim()
        : '';
    const requestedSamples = Number(req.body?.samples) || 48;
    const samples = Math.max(8, Math.min(64, Math.round(requestedSamples)));

    const validPoints = rawPoints
      .filter((pt) => Number.isFinite(pt?.lat) && Number.isFinite(pt?.lng))
      .slice(0, 48);

    if (validPoints.length < 2 && !encodedPolyline) {
      res.status(400).json({ error: 'At least 2 path points or an encoded polyline are required.' });
      return;
    }

    try {
      const buildElevationUrl = (useEncoded: boolean): URL => {
        const url = new URL('https://maps.googleapis.com/maps/api/elevation/json');
        const pathParam =
          useEncoded && encodedPolyline
            ? `enc:${encodedPolyline}`
            : validPoints
                .map((p) => `${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}`)
                .join('|');
        url.searchParams.set('path', pathParam);
        url.searchParams.set('samples', String(samples));
        url.searchParams.set('key', apiKey);
        return url;
      };

      const useEncInitially =
        Boolean(encodedPolyline) && encodedPolyline.length <= 1600;

      let response = await fetch(buildElevationUrl(useEncInitially).toString(), {
        headers: {
          'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID,
        },
      });

      if (!response.ok && useEncInitially && validPoints.length >= 2) {
        response = await fetch(buildElevationUrl(false).toString(), {
          headers: {
            'X-Goog-Maps-Solution-ID': ATTRIBUTION_ID,
          },
        });
      }

      const rawText = await response.text();
      if (!response.ok || isQuotaError(response.status, rawText)) {
        if (isQuotaError(response.status, rawText)) {
          res.status(429).json({
            error: 'Google Maps Elevation quota exceeded.',
            status: 'RESOURCE_EXHAUSTED',
          });
          return;
        }
        res.status(response.status).json({ error: rawText });
        return;
      }

      const data = JSON.parse(rawText) as {
        status?: string;
        error_message?: string;
        results?: Array<{
          elevation?: number;
          resolution?: number;
          location?: { lat?: number; lng?: number };
        }>;
      };

      if (data.status === 'OVER_QUERY_LIMIT') {
        res.status(429).json({
          error: data.error_message || 'Google Maps Elevation quota exceeded.',
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }

      if (data.status === 'OK' && Array.isArray(data.results)) {
        const elevationSamples = data.results
          .filter(
            (r) =>
              typeof r.elevation === 'number' &&
              typeof r.location?.lat === 'number' &&
              typeof r.location?.lng === 'number'
          )
          .map((r) => ({
            lat: r.location!.lat!,
            lng: r.location!.lng!,
            elevationMeters: r.elevation!,
            resolutionMeters: typeof r.resolution === 'number' ? r.resolution : undefined,
          }));

        res.json({ samples: elevationSamples, status: data.status, source: 'google-elevation-api' });
        return;
      }

      // If Google Cloud project has not enabled Elevation API yet (REQUEST_DENIED),
      // fall back to real Copernicus 30m Digital Elevation Model for the exact path coordinates.
      if (validPoints.length >= 2) {
        const interpPoints: Array<{ lat: number; lng: number }> = [];
        const targetCount = Math.min(48, Math.max(12, samples));
        for (let i = 0; i < targetCount; i++) {
          const t = i / (targetCount - 1);
          const scaled = t * (validPoints.length - 1);
          const idx = Math.min(validPoints.length - 2, Math.floor(scaled));
          const frac = scaled - idx;
          const a = validPoints[idx];
          const b = validPoints[idx + 1];
          interpPoints.push({
            lat: Number(a.lat) + (Number(b.lat) - Number(a.lat)) * frac,
            lng: Number(a.lng) + (Number(b.lng) - Number(a.lng)) * frac,
          });
        }

        const meteoUrl = new URL('https://api.open-meteo.com/v1/elevation');
        meteoUrl.searchParams.set(
          'latitude',
          interpPoints.map((p) => p.lat.toFixed(6)).join(',')
        );
        meteoUrl.searchParams.set(
          'longitude',
          interpPoints.map((p) => p.lng.toFixed(6)).join(',')
        );
        const demRes = await fetch(meteoUrl.toString());
        if (demRes.ok) {
          const demJson = (await demRes.json()) as { elevation?: number[] };
          if (
            Array.isArray(demJson.elevation) &&
            demJson.elevation.length === interpPoints.length
          ) {
            const demSamples = interpPoints.map((pt, idx) => ({
              lat: pt.lat,
              lng: pt.lng,
              elevationMeters: Number(demJson.elevation![idx] ?? 0),
              resolutionMeters: 30,
            }));
            res.json({ samples: demSamples, status: 'OK', source: 'copernicus-dem' });
            return;
          }
        }
      }

      res.json({
        samples: [],
        status: data.status || 'ERROR',
        error: data.error_message || `Elevation API status: ${data.status || 'UNKNOWN'}`,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Elevation query failed.',
      });
    }
  });

  app.post('/api/tour/grounding', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server.',
      });
      return;
    }

    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const originName = String(req.body?.originName || 'this neighborhood');
    const stopNames = Array.isArray(req.body?.stopNames)
      ? (req.body.stopNames as string[]).slice(0, 8)
      : [];
    const budgetMinutes = Number(req.body?.budgetMinutes) || 180;
    const languageName = String(req.body?.languageName || 'English').slice(0, 40);

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      res.status(400).json({ error: 'Valid coordinates are required.' });
      return;
    }

    try {
      const prompt = [
        `Write in ${languageName}. Provide a concise, practical walking guide (3 short bullet points, under 120 words total) for a ${budgetMinutes}-minute self-guided walk starting near ${originName}.`,
        stopNames.length > 0
          ? `The sequenced stops are: ${stopNames.join(' -> ')}.`
          : 'Highlight walkable landmarks, a great cafe stop, and scenic viewpoints nearby.',
        'Mention pedestrian character, hills or stairs if relevant, and one helpful local tip.',
      ].join(' ');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleMaps: {} }],
          toolConfig: {
            retrievalConfig: {
              latLng: {
                latitude: lat,
                longitude: lng,
              },
            },
          },
        },
      });

      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const linksMap = new Map<
        string,
        { title: string; uri: string; snippets: string[] }
      >();

      for (const chunk of chunks) {
        const mapsData = (
          chunk as {
            maps?: {
              uri?: string;
              title?: string;
              placeAnswerSources?: {
                reviewSnippets?: Array<{ content?: string }>;
              };
            };
          }
        ).maps;
        if (!mapsData?.uri) continue;
        const snippets = (mapsData.placeAnswerSources?.reviewSnippets ?? [])
          .map((s) => s.content?.trim())
          .filter((s): s is string => Boolean(s))
          .slice(0, 2);

        if (!linksMap.has(mapsData.uri)) {
          linksMap.set(mapsData.uri, {
            title: mapsData.title || 'View on Google Maps',
            uri: mapsData.uri,
            snippets,
          });
        }
      }

      res.json({
        narrative: response.text || '',
        links: Array.from(linksMap.values()),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Grounding request failed.';
      if (isQuotaError(0, msg) || msg.includes('429')) {
        res.status(429).json({
          error: 'Google Maps AI notes quota reached. Places and Walking Routes remain active.',
          status: 'RESOURCE_EXHAUSTED',
        });
        return;
      }
      res.status(500).json({ error: msg });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StrataWalk server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
