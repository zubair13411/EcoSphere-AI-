export interface ExternalProviderReading {
  id: string;
  providerId: string;
  providerName: string;
  attribution: string;
  dataOrigin: 'OFFICIAL_EXTERNAL_DATA' | 'UNAVAILABLE_DATA';
  siteId: string;
  siteName: string;
  lat: number;
  lng: number;
  parameter: string;
  value: number | null;
  unit: string;
  observedAt: string;
  fetchedAt: string;
  validationStatus: 'VALIDATED' | 'UNAVAILABLE';
}

export interface ProviderFetchResult {
  providerId: string;
  providerName: string;
  status: 'LIVE_CONNECTED' | 'CONFIGURATION_REQUIRED' | 'UNAVAILABLE';
  statusCode?: string;
  message: string;
  attribution: string;
  fetchedAt: string;
  readings: ExternalProviderReading[];
}

const ALLOWED_PROVIDER_HOSTS = new Set([
  'air-quality-api.open-meteo.com',
  'waterservices.usgs.gov',
  'api.openaq.org',
  'catalogue.dataspace.copernicus.eu',
]);

export interface ProviderFetchErrorInfo extends Error {
  code: 'BLOCKED_HOST' | 'RATE_LIMITED' | 'TIMEOUT' | 'UPSTREAM_HTTP_ERROR' | 'UPSTREAM_UNAVAILABLE';
  status?: number;
  attempts: number;
  retryAfterMs?: number;
}

export interface SafeFetchOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);
const MAX_RETRY_CAP = 3;
const MAX_BACKOFF_MS = 8_000;
const MAX_RETRY_AFTER_MS = 10_000;

function makeProviderError(
  message: string,
  code: ProviderFetchErrorInfo['code'],
  attempts: number,
  extra?: { status?: number; retryAfterMs?: number },
): ProviderFetchErrorInfo {
  const err = new Error(message) as ProviderFetchErrorInfo;
  err.code = code;
  err.attempts = attempts;
  if (extra?.status !== undefined) err.status = extra.status;
  if (extra?.retryAfterMs !== undefined) err.retryAfterMs = extra.retryAfterMs;
  return err;
}

export function parseRetryAfterMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
    }
  }
  const asDateMs = Date.parse(trimmed);
  if (Number.isFinite(asDateMs)) {
    const delta = asDateMs - Date.now();
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, delta));
  }
  return undefined;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function safeFetchJson(
  urlString: string,
  headersOrOptions: Record<string, string> | SafeFetchOptions = {},
  timeoutMsArg = 15_000,
): Promise<unknown> {
  const isOptionsObject =
    'headers' in headersOrOptions ||
    'timeoutMs' in headersOrOptions ||
    'maxRetries' in headersOrOptions ||
    'baseDelayMs' in headersOrOptions ||
    'fetchImpl' in headersOrOptions ||
    'sleepImpl' in headersOrOptions;

  const opts: SafeFetchOptions = isOptionsObject
    ? (headersOrOptions as SafeFetchOptions)
    : { headers: headersOrOptions as Record<string, string>, timeoutMs: timeoutMsArg };

  const headers = opts.headers ?? {};
  const timeoutMs = Math.max(500, Math.min(30_000, opts.timeoutMs ?? timeoutMsArg));
  const maxRetries = Math.max(0, Math.min(MAX_RETRY_CAP, opts.maxRetries ?? 2));
  const baseDelayMs = Math.max(10, Math.min(2_000, opts.baseDelayMs ?? 300));
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleepImpl = opts.sleepImpl ?? defaultSleep;

  const parsed = new URL(urlString);
  if (parsed.protocol !== 'https:' || !ALLOWED_PROVIDER_HOSTS.has(parsed.hostname)) {
    throw makeProviderError(
      `Blocked outbound host not in official environmental provider allowlist: ${parsed.hostname}`,
      'BLOCKED_HOST',
      0,
    );
  }

  let lastError: ProviderFetchErrorInfo | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetchImpl(parsed.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'EcoSphereAI-Monitor/1.0',
          ...headers,
        },
        signal: controller.signal,
      });

      if (!resp.ok) {
        const retryAfterMs = resp.status === 429 ? parseRetryAfterMs(resp.headers.get('retry-after')) : undefined;
        const code: ProviderFetchErrorInfo['code'] = resp.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_HTTP_ERROR';
        const err = makeProviderError(
          `Provider HTTP ${resp.status} ${resp.statusText}`,
          code,
          attempt + 1,
          { status: resp.status, retryAfterMs },
        );
        if (RETRYABLE_HTTP_STATUSES.has(resp.status) && attempt < maxRetries) {
          lastError = err;
          const expDelay = Math.min(MAX_BACKOFF_MS, baseDelayMs * 2 ** attempt);
          const waitMs = retryAfterMs !== undefined ? retryAfterMs : expDelay;
          await sleepImpl(waitMs);
          continue;
        }
        throw err;
      }

      return await resp.json();
    } catch (rawErr) {
      if ((rawErr as ProviderFetchErrorInfo)?.code === 'BLOCKED_HOST') {
        throw rawErr;
      }
      if (
        (rawErr as ProviderFetchErrorInfo)?.code === 'UPSTREAM_HTTP_ERROR' &&
        (rawErr as ProviderFetchErrorInfo)?.status !== undefined &&
        !RETRYABLE_HTTP_STATUSES.has((rawErr as ProviderFetchErrorInfo).status!)
      ) {
        throw rawErr;
      }

      const isAbort =
        (rawErr instanceof Error && rawErr.name === 'AbortError') ||
        (rawErr instanceof DOMException && rawErr.name === 'AbortError');
      const existingCode = (rawErr as ProviderFetchErrorInfo)?.code;
      const err =
        existingCode === 'RATE_LIMITED' || existingCode === 'UPSTREAM_HTTP_ERROR'
          ? (rawErr as ProviderFetchErrorInfo)
          : makeProviderError(
              rawErr instanceof Error ? rawErr.message : 'Network error calling upstream provider.',
              isAbort ? 'TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
              attempt + 1,
            );
      lastError = err;

      if (attempt < maxRetries) {
        const expDelay = Math.min(MAX_BACKOFF_MS, baseDelayMs * 2 ** attempt);
        await sleepImpl(err.retryAfterMs !== undefined ? err.retryAfterMs : expDelay);
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? makeProviderError('Upstream provider request exhausted retries.', 'UPSTREAM_UNAVAILABLE', maxRetries + 1);
}

export async function fetchOpenMeteoAirQuality(options?: {
  lat?: number;
  lng?: number;
  siteName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}): Promise<ProviderFetchResult> {
  const lat = Number.isFinite(options?.lat) ? Number(options!.lat) : 51.5072;
  const lng = Number.isFinite(options?.lng) ? Number(options!.lng) : -0.1276;
  const siteName = options?.siteName?.trim() || `Coordinates (${lat.toFixed(2)}, ${lng.toFixed(2)})`;
  const fetchedAt = new Date().toISOString();
  const attribution = 'Open-Meteo Air Quality API / Copernicus Atmosphere Monitoring Service (CAMS)';

  try {
    const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    url.searchParams.set('latitude', String(lat));
    url.searchParams.set('longitude', String(lng));
    url.searchParams.set('current', 'pm10,pm2_5,nitrogen_dioxide,ozone,us_aqi,european_aqi');
    url.searchParams.set('timezone', 'UTC');

    const json = (await safeFetchJson(url.toString(), {
      ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options?.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
      ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    })) as {
      latitude?: number;
      longitude?: number;
      current?: Record<string, string | number | null>;
    };

    const current = json.current;
    if (!current || typeof current.time !== 'string') {
      throw new Error('Open-Meteo response missing current air-quality fields.');
    }

    const observedAt = `${current.time}Z`;
    const metrics: Array<{ key: string; param: string; unit: string }> = [
      { key: 'pm2_5', param: 'pm25', unit: 'ug/m3' },
      { key: 'pm10', param: 'pm10', unit: 'ug/m3' },
      { key: 'nitrogen_dioxide', param: 'no2', unit: 'ug/m3' },
      { key: 'ozone', param: 'o3', unit: 'ug/m3' },
      { key: 'us_aqi', param: 'aqi', unit: 'AQI' },
    ];

    const readings: ExternalProviderReading[] = metrics.map((m) => {
      const raw = current[m.key];
      const numVal = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
      return {
        id: `openmeteo-${m.param}-${observedAt}`,
        providerId: 'open-meteo-aq',
        providerName: 'Open-Meteo Air Quality',
        attribution,
        dataOrigin: numVal === null ? 'UNAVAILABLE_DATA' : 'OFFICIAL_EXTERNAL_DATA',
        siteId: `openmeteo-${lat.toFixed(2)}-${lng.toFixed(2)}`,
        siteName,
        lat: Number(json.latitude ?? lat),
        lng: Number(json.longitude ?? lng),
        parameter: m.param,
        value: numVal,
        unit: m.unit,
        observedAt,
        fetchedAt,
        validationStatus: numVal === null ? 'UNAVAILABLE' : 'VALIDATED',
      };
    });

    return {
      providerId: 'open-meteo-aq',
      providerName: 'Open-Meteo Air Quality',
      status: 'LIVE_CONNECTED',
      message: 'Live atmospheric quality readings retrieved from Open-Meteo / CAMS.',
      attribution,
      fetchedAt,
      readings,
    };
  } catch (err) {
    const code = (err as ProviderFetchErrorInfo)?.code;
    return {
      providerId: 'open-meteo-aq',
      providerName: 'Open-Meteo Air Quality',
      status: 'UNAVAILABLE',
      statusCode: code === 'RATE_LIMITED' ? 'RATE_LIMITED' : code === 'TIMEOUT' ? 'TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
      message: err instanceof Error ? err.message : 'Open-Meteo connection needs attention. Check the provider connection and retry.',
      attribution,
      fetchedAt,
      readings: [],
    };
  }
}

export interface OpenMeteoHourlySeries {
  parameter: 'pm25' | 'pm10' | 'no2' | 'o3';
  label: string;
  unit: string;
  historical: Array<{ timestamp: string; value: number }>;
  camsForecast: Array<{ timestamp: string; value: number }>;
}

export interface OpenMeteoTimeSeriesResult {
  ok: boolean;
  lat: number;
  lng: number;
  siteName: string;
  attribution: string;
  fetchedAt: string;
  series: OpenMeteoHourlySeries[];
  error?: string;
}

export async function fetchOpenMeteoAirQualityTimeSeries(options?: {
  lat?: number;
  lng?: number;
  siteName?: string;
  pastDays?: number;
  forecastDays?: number;
  timeoutMs?: number;
}): Promise<OpenMeteoTimeSeriesResult> {
  const lat = Number.isFinite(options?.lat) ? Number(options!.lat) : 23.8103;
  const lng = Number.isFinite(options?.lng) ? Number(options!.lng) : 90.4125;
  const siteName = options?.siteName?.trim() || `Coordinates (${lat.toFixed(2)}, ${lng.toFixed(2)})`;
  const pastDays = Math.max(1, Math.min(7, Math.round(options?.pastDays ?? 4)));
  const forecastDays = Math.max(1, Math.min(7, Math.round(options?.forecastDays ?? 7)));
  const fetchedAt = new Date().toISOString();
  const attribution = 'Open-Meteo Air Quality API / Copernicus Atmosphere Monitoring Service (CAMS)';

  try {
    const url = new URL('https://air-quality-api.open-meteo.com/v1/air-quality');
    url.searchParams.set('latitude', String(lat));
    url.searchParams.set('longitude', String(lng));
    url.searchParams.set('hourly', 'pm2_5,pm10,nitrogen_dioxide,ozone');
    url.searchParams.set('past_days', String(pastDays));
    url.searchParams.set('forecast_days', String(forecastDays));
    url.searchParams.set('timezone', 'UTC');

    const json = (await safeFetchJson(url.toString(), {}, options?.timeoutMs ?? 12_000)) as {
      latitude?: number;
      longitude?: number;
      hourly?: Record<string, Array<string | number | null>>;
    };

    const hourly = json.hourly;
    const times = Array.isArray(hourly?.time) ? (hourly!.time as string[]) : [];
    if (times.length === 0) {
      throw new Error('Open-Meteo hourly payload contained no timestamps.');
    }

    const nowMs = Date.now();
    const specs: Array<{ key: string; param: OpenMeteoHourlySeries['parameter']; label: string; unit: string }> = [
      { key: 'pm2_5', param: 'pm25', label: 'Fine Particulate Matter (PM2.5)', unit: 'ug/m3' },
      { key: 'pm10', param: 'pm10', label: 'Coarse Particulate Matter (PM10)', unit: 'ug/m3' },
      { key: 'nitrogen_dioxide', param: 'no2', label: 'Nitrogen Dioxide (NO2)', unit: 'ug/m3' },
      { key: 'ozone', param: 'o3', label: 'Ground-Level Ozone (O3)', unit: 'ug/m3' },
    ];

    const series: OpenMeteoHourlySeries[] = specs.map((spec) => {
      const vals = Array.isArray(hourly?.[spec.key]) ? hourly![spec.key] : [];
      const historical: Array<{ timestamp: string; value: number }> = [];
      const camsForecast: Array<{ timestamp: string; value: number }> = [];

      for (let i = 0; i < times.length; i += 1) {
        const rawTime = times[i];
        const rawVal = vals[i];
        if (typeof rawTime !== 'string' || typeof rawVal !== 'number' || !Number.isFinite(rawVal)) continue;
        const iso = rawTime.endsWith('Z') ? rawTime : `${rawTime}:00Z`;
        const ms = Date.parse(iso);
        if (!Number.isFinite(ms)) continue;
        if (ms <= nowMs) {
          historical.push({ timestamp: new Date(ms).toISOString(), value: rawVal });
        } else {
          camsForecast.push({ timestamp: new Date(ms).toISOString(), value: rawVal });
        }
      }

      return {
        parameter: spec.param,
        label: spec.label,
        unit: spec.unit,
        historical,
        camsForecast,
      };
    });

    return {
      ok: true,
      lat: Number(json.latitude ?? lat),
      lng: Number(json.longitude ?? lng),
      siteName,
      attribution,
      fetchedAt,
      series,
    };
  } catch (err) {
    return {
      ok: false,
      lat,
      lng,
      siteName,
      attribution,
      fetchedAt,
      series: [],
      error: err instanceof Error ? err.message : 'Unable to fetch hourly atmospheric series.',
    };
  }
}

export async function fetchUsgsWaterServices(options?: {
  siteIds?: string[];
  period?: string;
  startDT?: string;
  endDT?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  maxRetries?: number;
}): Promise<ProviderFetchResult> {
  const sites = options?.siteIds?.length ? options.siteIds : ['01646500', '11447650'];
  const fetchedAt = new Date().toISOString();
  const attribution = 'U.S. Geological Survey (USGS) National Water Information System (NWIS)';

  try {
    const url = new URL('https://waterservices.usgs.gov/nwis/iv/');
    url.searchParams.set('format', 'json');
    url.searchParams.set('sites', sites.join(','));
    // 00010 Temp C, 00300 Dissolved Oxygen mg/L, 00400 pH, 63680 Turbidity FNU, 00095 Conductivity uS/cm
    url.searchParams.set('parameterCd', '00010,00300,00400,63680,00095');
    url.searchParams.set('siteStatus', 'active');
    if (options?.startDT && options?.endDT) {
      url.searchParams.set('startDT', options.startDT);
      url.searchParams.set('endDT', options.endDT);
    } else if (options?.period) {
      url.searchParams.set('period', options.period);
    } else {
      url.searchParams.set('period', 'PT2H');
    }

    const json = (await safeFetchJson(url.toString(), {
      ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options?.maxRetries !== undefined ? { maxRetries: options.maxRetries } : {}),
      ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    })) as {
      value?: {
        timeSeries?: Array<{
          sourceInfo?: {
            siteName?: string;
            siteCode?: Array<{ value?: string }>;
            geoLocation?: { geogLocation?: { latitude?: number; longitude?: number } };
          };
          variable?: {
            variableCode?: Array<{ value?: string }>;
            variableName?: string;
            unit?: { unitCode?: string };
          };
          values?: Array<{
            value?: Array<{ value?: string; dateTime?: string }>;
          }>;
        }>;
      };
    };

    const series = json?.value?.timeSeries ?? [];
    const paramMap: Record<string, { param: string; unit: string }> = {
      '00010': { param: 'temperature', unit: 'C' },
      '00300': { param: 'dissolved_oxygen', unit: 'mg/L' },
      '00400': { param: 'ph', unit: 'pH' },
      '63680': { param: 'turbidity', unit: 'FNU' },
      '00095': { param: 'conductivity', unit: 'uS/cm' },
    };

    const readings: ExternalProviderReading[] = [];
    for (const item of series) {
      const siteCode = item.sourceInfo?.siteCode?.[0]?.value || 'usgs-site';
      const siteName = item.sourceInfo?.siteName || `USGS Station ${siteCode}`;
      const lat = item.sourceInfo?.geoLocation?.geogLocation?.latitude ?? 0;
      const lng = item.sourceInfo?.geoLocation?.geogLocation?.longitude ?? 0;
      const varCode = item.variable?.variableCode?.[0]?.value || '';
      const mapped = paramMap[varCode];
      if (!mapped) continue;

      const latestSample = item.values?.[0]?.value?.[0];
      if (!latestSample?.dateTime) continue;

      const parsedNum = Number(latestSample.value);
      const isMissingSentinel =
        latestSample.value === undefined ||
        latestSample.value === '' ||
        Number.isNaN(parsedNum) ||
        parsedNum <= -99999;
      const finalValue = isMissingSentinel ? null : parsedNum;

      readings.push({
        id: `usgs-${siteCode}-${varCode}-${latestSample.dateTime}`,
        providerId: 'usgs-nwis',
        providerName: 'USGS Water Services (NWIS)',
        attribution,
        dataOrigin: finalValue === null ? 'UNAVAILABLE_DATA' : 'OFFICIAL_EXTERNAL_DATA',
        siteId: siteCode,
        siteName,
        lat,
        lng,
        parameter: mapped.param,
        value: finalValue,
        unit: mapped.unit,
        observedAt: latestSample.dateTime,
        fetchedAt,
        validationStatus: finalValue === null ? 'UNAVAILABLE' : 'VALIDATED',
      });
    }

    return {
      providerId: 'usgs-nwis',
      providerName: 'USGS Water Services (NWIS)',
      status: readings.length > 0 ? 'LIVE_CONNECTED' : 'UNAVAILABLE',
      statusCode: readings.length > 0 ? undefined : 'NO_RECENT_READINGS',
      message:
        readings.length > 0
          ? `Retrieved ${readings.length} official USGS hydrological measurements.`
          : 'USGS endpoint responded without recent instantaneous parameter readings for target sites.',
      attribution,
      fetchedAt,
      readings,
    };
  } catch (err) {
    const code = (err as ProviderFetchErrorInfo)?.code;
    return {
      providerId: 'usgs-nwis',
      providerName: 'USGS Water Services (NWIS)',
      status: 'UNAVAILABLE',
      statusCode: code === 'RATE_LIMITED' ? 'RATE_LIMITED' : code === 'TIMEOUT' ? 'TIMEOUT' : 'UPSTREAM_UNAVAILABLE',
      message: err instanceof Error ? err.message : 'USGS Water Services connection needs attention. Check the provider connection and retry.',
      attribution,
      fetchedAt,
      readings: [],
    };
  }
}

export async function fetchOpenAqProvider(
  options: { apiKey?: string; fetchImpl?: typeof fetch } = {},
): Promise<ProviderFetchResult> {
  const apiKey = (options.apiKey ?? process.env.OPENAQ_API_KEY ?? '').trim();
  const fetchedAt = new Date().toISOString();
  const attribution = 'OpenAQ v3 Global Air Quality Network';

  if (!apiKey || apiKey.startsWith('MY_')) {
    return {
      providerId: 'openaq-v3',
      providerName: 'OpenAQ v3 Global Network',
      status: 'CONFIGURATION_REQUIRED',
      statusCode: 'OPENAQ_API_KEY_MISSING',
      message: 'OpenAQ v3 is an optional live-station source. Add OPENAQ_API_KEY to the Render service Environment to activate it; the configured Open-Meteo/CAMS source remains available for air-quality data.',
      attribution,
      fetchedAt,
      readings: [],
    };
  }

  const headers = { 'X-API-Key': apiKey };
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const locationPayload = (await safeFetchJson(
      'https://api.openaq.org/v3/locations?limit=3',
      { headers, fetchImpl, maxRetries: 1 },
    )) as {
      results?: Array<{
        id?: number;
        name?: string;
        coordinates?: { latitude?: number; longitude?: number };
        sensors?: Array<{
          id?: number;
          name?: string;
          parameter?: { name?: string; displayName?: string; units?: string };
        }>;
      }>;
    };

    const locations = (locationPayload.results ?? []).filter(
      (location) => Number.isInteger(location.id) && Number(location.id) > 0,
    );

    const latestPayloads = await Promise.allSettled(
      locations.map(async (location) => {
        const [sensorPayload, latestPayload] = await Promise.all([
          safeFetchJson(
            'https://api.openaq.org/v3/locations/' + location.id + '/sensors',
            { headers, fetchImpl, maxRetries: 1 },
          ),
          safeFetchJson(
            'https://api.openaq.org/v3/locations/' + location.id + '/latest?limit=100',
            { headers, fetchImpl, maxRetries: 1 },
          ),
        ]);
        const sensorData = sensorPayload as {
          results?: Array<{
            id?: number;
            name?: string;
            parameter?: { name?: string; displayName?: string | null; units?: string };
          }>;
        };
        const latestData = latestPayload as {
          results?: Array<{
            datetime?: { utc?: string };
            value?: number;
            coordinates?: { latitude?: number; longitude?: number };
            sensorsId?: number;
            locationsId?: number;
          }>;
        };
        return {
          location,
          sensors: sensorData.results ?? [],
          results: latestData.results ?? [],
        };
      }),
    );

    const readings: ExternalProviderReading[] = [];
    let locationsWithData = 0;
    for (const result of latestPayloads) {
      if (result.status !== 'fulfilled') continue;
      const { location, sensors: sensorRecords, results } = result.value;
      const sensors = new Map(
        (sensorRecords ?? [])
          .filter((sensor) => Number.isInteger(sensor.id))
          .map((sensor) => [Number(sensor.id), sensor]),
      );
      let addedForLocation = 0;
      for (const measurement of results) {
        const sensorId = Number(measurement.sensorsId);
        const sensor = sensors.get(sensorId);
        const value = Number(measurement.value);
        const observedAt = measurement.datetime?.utc;
        const parsedDate = observedAt ? Date.parse(observedAt) : NaN;
        const lat = Number(measurement.coordinates?.latitude ?? location.coordinates?.latitude);
        const lng = Number(measurement.coordinates?.longitude ?? location.coordinates?.longitude);
        if (
          !sensor ||
          !Number.isFinite(value) ||
          !Number.isFinite(parsedDate) ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          lat < -90 || lat > 90 || lng < -180 || lng > 180
        ) {
          continue;
        }
        const parameterName = sensor.parameter?.displayName || sensor.parameter?.name || sensor.name || 'Unknown parameter';
        readings.push({
          id: 'openaq:' + location.id + ':' + sensorId + ':' + new Date(parsedDate).toISOString(),
          providerId: 'openaq-v3',
          providerName: 'OpenAQ v3 Global Network',
          attribution,
          dataOrigin: 'OFFICIAL_EXTERNAL_DATA',
          siteId: String(location.id),
          siteName: location.name || 'OpenAQ station ' + location.id,
          lat,
          lng,
          parameter: parameterName,
          value,
          unit: sensor.parameter?.units || '',
          observedAt: new Date(parsedDate).toISOString(),
          fetchedAt,
          validationStatus: 'VALIDATED',
        });
        addedForLocation += 1;
      }
      if (addedForLocation > 0) locationsWithData += 1;
    }

    return {
      providerId: 'openaq-v3',
      providerName: 'OpenAQ v3 Global Network',
      status: 'LIVE_CONNECTED',
      statusCode: readings.length > 0 ? undefined : 'NO_LATEST_MEASUREMENTS',
      message: readings.length > 0
        ? 'Connected to OpenAQ v3 and retrieved ' + readings.length + ' latest measurements from ' + locationsWithData + ' monitoring locations.'
        : 'OpenAQ v3 is connected. The queried stations currently have no latest measurement records to display.',
      attribution,
      fetchedAt,
      readings,
    };
  } catch (err) {
    const code = (err as ProviderFetchErrorInfo)?.code;
    return {
      providerId: 'openaq-v3',
      providerName: 'OpenAQ v3 Global Network',
      status: 'UNAVAILABLE',
      statusCode: code === 'RATE_LIMITED' ? 'RATE_LIMITED' : code === 'TIMEOUT' ? 'TIMEOUT' : 'UPSTREAM_ERROR',
      message: err instanceof Error ? err.message : 'OpenAQ v3 connection needs attention. Check API configuration and retry.',
      attribution,
      fetchedAt,
      readings: [],
    };
  }
}

export function getCopernicusProviderStatus(): ProviderFetchResult {
  const clientId = process.env.COPERNICUS_CLIENT_ID?.trim() || '';
  const clientSecret = process.env.COPERNICUS_CLIENT_SECRET?.trim() || '';
  const fetchedAt = new Date().toISOString();
  const attribution = 'Copernicus Data Space Ecosystem (Sentinel-2 L2A)';

  if (!clientId || !clientSecret || clientId.startsWith('MY_')) {
    return {
      providerId: 'copernicus-dataspace',
      providerName: 'Copernicus Data Space (Sentinel-2 L2A)',
      status: 'CONFIGURATION_REQUIRED',
      statusCode: 'COPERNICUS_CREDENTIALS_MISSING',
      message:
        'Sentinel-2 L2A scene discovery is active. Add COPERNICUS_CLIENT_ID and COPERNICUS_CLIENT_SECRET to the Render service Environment to enable authenticated raster processing.',
      attribution,
      fetchedAt,
      readings: [],
    };
  }

  return {
    providerId: 'copernicus-dataspace',
    providerName: 'Copernicus Data Space (Sentinel-2 L2A)',
    status: 'UNAVAILABLE',
    statusCode: 'OAUTH_PROBE_REQUIRED',
    message: 'Copernicus OAuth2 credentials are present; awaiting live token verification.',
    attribution,
    fetchedAt,
    readings: [],
  };
}

export async function probeCopernicusProviderStatus(): Promise<ProviderFetchResult> {
  const { CopernicusClient } = await import('./satellite/copernicusClient');
  const client = new CopernicusClient();
  const probe = await client.probeStatus();
  const fetchedAt = new Date().toISOString();
  const attribution = 'Copernicus Data Space Ecosystem (Sentinel-2 L2A)';

  let status: ProviderFetchResult['status'] = 'UNAVAILABLE';
  if (probe.processingStatus === 'PROCESSING_READY') {
    status = 'LIVE_CONNECTED';
  } else if (probe.processingStatus === 'CONFIGURATION_REQUIRED') {
    status = 'CONFIGURATION_REQUIRED';
  }

  return {
    providerId: 'copernicus-dataspace',
    providerName: 'Copernicus Data Space (Sentinel-2 L2A)',
    status,
    statusCode: probe.processingStatus,
    message: probe.message,
    attribution,
    fetchedAt,
    readings: [],
  };
}

