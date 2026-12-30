import type {
  CopernicusCatalogStatus,
  CopernicusProcessingStatus,
  ImageryProductMode,
  SatelliteSceneRecord,
  SceneSearchRequest,
  SceneSearchResponse,
  SclClassBreakdown,
} from './satelliteTypes';

export const COPERNICUS_STAC_BASE_URL = 'https://stac.dataspace.copernicus.eu/v1';
export const COPERNICUS_OAUTH_TOKEN_URL =
  'https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token';
export const COPERNICUS_PROCESS_URL = 'https://sh.dataspace.copernicus.eu/api/v1/process';
export const COPERNICUS_STATISTICS_URL = 'https://sh.dataspace.copernicus.eu/api/v1/statistics';
export const COPERNICUS_ATTRIBUTION = 'Copernicus Data Space Ecosystem (Sentinel-2 Level-2A)';

const ALLOWED_COPERNICUS_HOSTS = new Set([
  'stac.dataspace.copernicus.eu',
  'catalogue.dataspace.copernicus.eu',
  'identity.dataspace.copernicus.eu',
  'sh.dataspace.copernicus.eu',
  'datahub.creodias.eu',
  'zipper.creodias.eu',
  'zipper.dataspace.copernicus.eu',
]);

function assertAllowedCopernicusUrl(rawUrl: string, allowCustomTestOrigins?: Set<string>): URL {
  const parsed = new URL(rawUrl);
  if (allowCustomTestOrigins?.has(parsed.origin)) {
    return parsed;
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Blocked non-HTTPS Copernicus upstream URL: ${parsed.protocol}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_COPERNICUS_HOSTS.has(host)) {
    throw new Error(`Blocked outbound host not on Copernicus allowlist: ${host}`);
  }
  // Reject raw IPv4/IPv6 loopback or metadata literals
  if (/^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(host) || host === 'localhost') {
    throw new Error(`Blocked private/loopback host target: ${host}`);
  }
  return parsed;
}

export class CopernicusUpstreamError extends Error {
  readonly code:
    | 'CONFIGURATION_REQUIRED'
    | 'AUTHENTICATION_FAILED'
    | 'RATE_LIMITED'
    | 'UPSTREAM_UNAVAILABLE'
    | 'PROCESSING_FAILED';
  readonly httpStatus?: number;
  readonly retryAfterSec?: number;

  constructor(
    code: CopernicusUpstreamError['code'],
    message: string,
    options?: { httpStatus?: number; retryAfterSec?: number },
  ) {
    super(message);
    this.name = 'CopernicusUpstreamError';
    this.code = code;
    this.httpStatus = options?.httpStatus;
    this.retryAfterSec = options?.retryAfterSec;
  }
}

export interface CopernicusClientConfig {
  stacBaseUrl?: string;
  oauthTokenUrl?: string;
  processUrl?: string;
  statisticsUrl?: string;
  clientId?: string;
  clientSecret?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Used strictly by deterministic local unit/integration tests for loopback test servers */
  testAllowedOrigins?: Set<string>;
}

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
}

export class CopernicusClient {
  private readonly stacBaseUrl: string;
  private readonly oauthTokenUrl: string;
  private readonly processUrl: string;
  private readonly statisticsUrl: string;
  private readonly clientIdOverride?: string;
  private readonly clientSecretOverride?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly testAllowedOrigins?: Set<string>;

  private cachedToken: CachedToken | null = null;
  private inflightTokenPromise: Promise<string> | null = null;
  private consecutiveFailures = 0;
  private circuitOpenUntilMs = 0;

  constructor(config?: CopernicusClientConfig) {
    this.stacBaseUrl = config?.stacBaseUrl ?? COPERNICUS_STAC_BASE_URL;
    this.oauthTokenUrl = config?.oauthTokenUrl ?? COPERNICUS_OAUTH_TOKEN_URL;
    this.processUrl = config?.processUrl ?? COPERNICUS_PROCESS_URL;
    this.statisticsUrl = config?.statisticsUrl ?? COPERNICUS_STATISTICS_URL;
    this.clientIdOverride = config?.clientId;
    this.clientSecretOverride = config?.clientSecret;
    this.timeoutMs = config?.timeoutMs ?? 20_000;
    this.fetchImpl = config?.fetchImpl ?? fetch;
    this.testAllowedOrigins = config?.testAllowedOrigins;
  }

  getCredentials(): { clientId: string; clientSecret: string; isConfigured: boolean } {
    const clientId = (this.clientIdOverride ?? process.env.COPERNICUS_CLIENT_ID ?? '').trim();
    const clientSecret = (this.clientSecretOverride ?? process.env.COPERNICUS_CLIENT_SECRET ?? '').trim();
    const isConfigured = Boolean(
      clientId &&
        clientSecret &&
        !clientId.startsWith('MY_') &&
        !clientSecret.startsWith('MY_'),
    );
    return { clientId, clientSecret, isConfigured };
  }

  private async safeFetch(
    urlString: string,
    init: RequestInit & { timeoutMs?: number } = {},
  ): Promise<Response> {
    if (Date.now() < this.circuitOpenUntilMs) {
      throw new CopernicusUpstreamError(
        'UPSTREAM_UNAVAILABLE',
        'Copernicus circuit breaker temporarily open after repeated upstream failures. Retry shortly.',
      );
    }

    let currentUrl = urlString;
    const maxRedirects = 3;
    const timeoutMs = init.timeoutMs ?? this.timeoutMs;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      const parsed = assertAllowedCopernicusUrl(currentUrl, this.testAllowedOrigins);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const resp = await this.fetchImpl(parsed.toString(), {
          ...init,
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'EcoSphereAI-SatelliteEngine/1.0',
            ...(init.headers as Record<string, string> | undefined),
          },
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get('location');
          if (!location) {
            throw new CopernicusUpstreamError('UPSTREAM_UNAVAILABLE', 'Upstream redirect missing Location header.');
          }
          const resolvedNext = new URL(location, parsed).toString();
          assertAllowedCopernicusUrl(resolvedNext, this.testAllowedOrigins);
          currentUrl = resolvedNext;
          continue;
        }

        if (resp.status === 429) {
          const retryRaw = resp.headers.get('retry-after');
          const retrySec = retryRaw && /^\d+$/.test(retryRaw) ? Number(retryRaw) : 10;
          throw new CopernicusUpstreamError(
            'RATE_LIMITED',
            `Copernicus upstream rate limit reached (HTTP 429). Retry after ${retrySec}s.`,
            { httpStatus: 429, retryAfterSec: retrySec },
          );
        }

        if (resp.status >= 500) {
          this.consecutiveFailures += 1;
          if (this.consecutiveFailures >= 5) {
            this.circuitOpenUntilMs = Date.now() + 30_000;
          }
        } else {
          this.consecutiveFailures = 0;
        }

        return resp;
      } catch (err) {
        if (err instanceof CopernicusUpstreamError) throw err;
        this.consecutiveFailures += 1;
        if (this.consecutiveFailures >= 5) {
          this.circuitOpenUntilMs = Date.now() + 30_000;
        }
        const msg = err instanceof Error ? err.message : 'Copernicus request failed.';
        throw new CopernicusUpstreamError('UPSTREAM_UNAVAILABLE', msg);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new CopernicusUpstreamError('UPSTREAM_UNAVAILABLE', 'Exceeded maximum allowed Copernicus redirects.');
  }

  async getAccessToken(forceRefresh = false): Promise<string> {
    const { clientId, clientSecret, isConfigured } = this.getCredentials();
    if (!isConfigured) {
      throw new CopernicusUpstreamError(
        'CONFIGURATION_REQUIRED',
        'Copernicus Data Space OAuth2 credentials (COPERNICUS_CLIENT_ID, COPERNICUS_CLIENT_SECRET) are not configured on the server.',
      );
    }

    const now = Date.now();
    if (!forceRefresh && this.cachedToken && this.cachedToken.expiresAtMs > now + 60_000) {
      return this.cachedToken.accessToken;
    }

    if (this.inflightTokenPromise && !forceRefresh) {
      return this.inflightTokenPromise;
    }

    this.inflightTokenPromise = (async () => {
      try {
        const body = new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
        });
        const resp = await this.safeFetch(this.oauthTokenUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: body.toString(),
          timeoutMs: 12_000,
        });

        if (resp.status === 401 || resp.status === 403 || resp.status === 400) {
          this.cachedToken = null;
          throw new CopernicusUpstreamError(
            'AUTHENTICATION_FAILED',
            `Copernicus OAuth2 token exchange rejected (HTTP ${resp.status}). Verify COPERNICUS_CLIENT_ID and COPERNICUS_CLIENT_SECRET.`,
            { httpStatus: resp.status },
          );
        }

        if (!resp.ok) {
          throw new CopernicusUpstreamError(
            'UPSTREAM_UNAVAILABLE',
            `Copernicus OAuth2 endpoint returned HTTP ${resp.status}.`,
            { httpStatus: resp.status },
          );
        }

        const json = (await resp.json()) as { access_token?: string; expires_in?: number };
        if (!json.access_token || typeof json.access_token !== 'string') {
          throw new CopernicusUpstreamError(
            'AUTHENTICATION_FAILED',
            'Copernicus OAuth2 response did not include an access_token.',
          );
        }

        const expiresInSec = typeof json.expires_in === 'number' && json.expires_in > 0 ? json.expires_in : 600;
        this.cachedToken = {
          accessToken: json.access_token,
          expiresAtMs: Date.now() + expiresInSec * 1000,
        };
        return json.access_token;
      } finally {
        this.inflightTokenPromise = null;
      }
    })();

    return this.inflightTokenPromise;
  }

  async probeStatus(): Promise<{
    catalogStatus: CopernicusCatalogStatus;
    processingStatus: CopernicusProcessingStatus;
    oauthConfigured: boolean;
    message: string;
  }> {
    let catalogStatus: CopernicusCatalogStatus = 'UPSTREAM_UNAVAILABLE';
    let catalogMessage = '';
    try {
      const colResp = await this.safeFetch(`${this.stacBaseUrl}/collections/sentinel-2-l2a`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        timeoutMs: 8_000,
      });
      if (colResp.ok) {
        catalogStatus = 'CATALOG_AVAILABLE';
        catalogMessage = 'Copernicus Sentinel-2 L2A STAC catalogue reachable.';
      } else if (colResp.status === 429) {
        catalogStatus = 'RATE_LIMITED';
        catalogMessage = 'Copernicus STAC catalogue rate limited.';
      } else {
        catalogStatus = 'UPSTREAM_UNAVAILABLE';
        catalogMessage = `Copernicus STAC catalogue returned HTTP ${colResp.status}.`;
      }
    } catch (err) {
      if (err instanceof CopernicusUpstreamError && err.code === 'RATE_LIMITED') {
        catalogStatus = 'RATE_LIMITED';
      } else {
        catalogStatus = 'UPSTREAM_UNAVAILABLE';
      }
      catalogMessage = err instanceof Error ? err.message : 'STAC catalogue unreachable.';
    }

    const { isConfigured } = this.getCredentials();
    if (!isConfigured) {
      return {
        catalogStatus,
        processingStatus: 'CONFIGURATION_REQUIRED',
        oauthConfigured: false,
        message: `${catalogMessage} Sentinel Hub Processing API requires server credentials COPERNICUS_CLIENT_ID and COPERNICUS_CLIENT_SECRET.`,
      };
    }

    try {
      await this.getAccessToken(false);
      return {
        catalogStatus,
        processingStatus: 'PROCESSING_READY',
        oauthConfigured: true,
        message: `${catalogMessage} OAuth2 processing credentials verified.`,
      };
    } catch (err) {
      if (err instanceof CopernicusUpstreamError) {
        return {
          catalogStatus,
          processingStatus:
            err.code === 'AUTHENTICATION_FAILED'
              ? 'AUTHENTICATION_FAILED'
              : err.code === 'RATE_LIMITED'
                ? 'RATE_LIMITED'
                : 'UPSTREAM_UNAVAILABLE',
          oauthConfigured: true,
          message: `${catalogMessage} ${err.message}`,
        };
      }
      return {
        catalogStatus,
        processingStatus: 'UPSTREAM_UNAVAILABLE',
        oauthConfigured: true,
        message: `${catalogMessage} Copernicus OAuth verification failed.`,
      };
    }
  }

  private mapStacFeatureToScene(feature: Record<string, unknown>): SatelliteSceneRecord {
    const props = (feature.properties ?? {}) as Record<string, unknown>;
    const assets = (feature.assets ?? {}) as Record<string, { href?: string }>;
    const links = Array.isArray(feature.links) ? (feature.links as Array<{ rel?: string; href?: string }>) : [];
    const priv = (props._private ?? {}) as Record<string, unknown>;
    const stats = props.statistics as Record<string, unknown> | undefined;

    const sceneId = String(feature.id || 'unknown-scene');
    const datetimeUtc = String(props.datetime || props.start_datetime || new Date().toISOString());
    const bboxRaw = Array.isArray(feature.bbox) ? (feature.bbox as number[]) : [0, 0, 0, 0];
    const bbox: [number, number, number, number] = [
      Number(bboxRaw[0] ?? 0),
      Number(bboxRaw[1] ?? 0),
      Number(bboxRaw[2] ?? 0),
      Number(bboxRaw[3] ?? 0),
    ];

    const numOrNull = (val: unknown): number | null =>
      typeof val === 'number' && Number.isFinite(val) ? val : null;

    const sclStatisticsPct: SclClassBreakdown | null = stats
      ? {
          nodata: numOrNull(stats.nodata),
          saturatedDefective: numOrNull(stats.saturated_defective),
          darkArea: numOrNull(stats.dark_area),
          cloudShadow: numOrNull(stats.cloud_shadow),
          vegetation: numOrNull(stats.vegetation),
          notVegetated: numOrNull(stats.not_vegetated),
          water: numOrNull(stats.water),
          unclassified: numOrNull(stats.unclassified),
          mediumProbaClouds: numOrNull(stats.medium_proba_clouds),
          highProbaClouds: numOrNull(stats.high_proba_clouds),
          thinCirrus: numOrNull(stats.thin_cirrus),
          snowIce: numOrNull(stats.snow_ice),
        }
      : null;

    const hasQuicklook = Boolean(assets.thumbnail?.href);
    const selfLink = links.find((l) => l.rel === 'self')?.href ?? null;

    return {
      sceneId,
      collection: 'sentinel-2-l2a',
      acquisitionDatetimeUtc: datetimeUtc,
      acquisitionDate: datetimeUtc.slice(0, 10),
      platform: String(props.platform || 'sentinel-2'),
      constellation: String(props.constellation || 'sentinel-2'),
      productType: String(props['product:type'] || 'S2MSI2A'),
      processingLevel: String(props['processing:level'] || 'L2'),
      processingBaseline: props['processing:version'] ? String(props['processing:version']) : null,
      mgrsTile: props['grid:code'] ? String(props['grid:code']) : null,
      relativeOrbit: numOrNull(props['sat:relative_orbit']),
      absoluteOrbit: numOrNull(props['sat:absolute_orbit']),
      orbitState: props['sat:orbit_state'] ? String(props['sat:orbit_state']) : null,
      cloudCoverPercent: numOrNull(props['eo:cloud_cover']),
      snowCoverPercent: numOrNull(props['eo:snow_cover']),
      sunElevationDeg: numOrNull(props['view:sun_elevation']),
      sunAzimuthDeg: numOrNull(props['view:sun_azimuth']),
      incidenceAngleDeg: numOrNull(props['view:incidence_angle']),
      gsdMeters: numOrNull(props.gsd) ?? 10,
      productSizeBytes: numOrNull(priv.product_size),
      bbox,
      geometry: (feature.geometry ?? {}) as Record<string, unknown>,
      sclStatisticsPct,
      quicklookAvailable: hasQuicklook,
      quicklookProxyUrl: hasQuicklook
        ? `/api/v1/monitoring/satellite/scenes/${encodeURIComponent(sceneId)}/quicklook`
        : null,
      stacSelfUrl: selfLink,
      origin: 'OFFICIAL_EXTERNAL_DATA',
      attribution: COPERNICUS_ATTRIBUTION,
      cachedAt: new Date().toISOString(),
    };
  }

  async searchSentinel2Scenes(params: {
    bbox: [number, number, number, number];
    geometry?: Record<string, unknown>;
    dateFrom: string;
    dateTo: string;
    maxCloudCover: number;
    limit: number;
    paginationToken?: string | null;
  }): Promise<SceneSearchResponse & { rawAssetThumbnailUrls: Map<string, string> }> {
    const startIso = params.dateFrom.includes('T') ? params.dateFrom : `${params.dateFrom}T00:00:00Z`;
    const endIso = params.dateTo.includes('T') ? params.dateTo : `${params.dateTo}T23:59:59Z`;
    const limit = Math.min(50, Math.max(1, params.limit));
    const maxCloudCover = Math.min(100, Math.max(0, params.maxCloudCover));

    const body: Record<string, unknown> = {
      collections: ['sentinel-2-l2a'],
      datetime: `${startIso}/${endIso}`,
      limit,
    };
    if (params.geometry) {
      body.intersects = params.geometry;
    } else {
      body.bbox = params.bbox;
    }
    if (maxCloudCover < 100) {
      body['filter-lang'] = 'cql2-json';
      body.filter = {
        op: 'lte',
        args: [{ property: 'eo:cloud_cover' }, maxCloudCover],
      };
    }
    if (params.paginationToken) {
      body.token = params.paginationToken;
    }

    const resp = await this.safeFetch(`${this.stacBaseUrl}/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/geo+json, application/json',
      },
      body: JSON.stringify(body),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new CopernicusUpstreamError(
        resp.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_UNAVAILABLE',
        `Copernicus STAC search failed (HTTP ${resp.status}): ${errText.slice(0, 200)}`,
        { httpStatus: resp.status },
      );
    }

    const data = (await resp.json()) as {
      features?: Array<Record<string, unknown>>;
      links?: Array<{ rel?: string; body?: { token?: string }; href?: string }>;
    };

    const features = Array.isArray(data.features) ? data.features : [];
    const scenes: SatelliteSceneRecord[] = [];
    const rawAssetThumbnailUrls = new Map<string, string>();

    for (const f of features) {
      const mapped = this.mapStacFeatureToScene(f);
      scenes.push(mapped);
      const thumbHref = (f.assets as Record<string, { href?: string }> | undefined)?.thumbnail?.href;
      if (thumbHref) {
        rawAssetThumbnailUrls.set(mapped.sceneId, thumbHref);
      }
    }

    const nextLink = Array.isArray(data.links) ? data.links.find((l) => l.rel === 'next') : undefined;
    let nextToken: string | null = nextLink?.body?.token ?? null;
    if (!nextToken && nextLink?.href) {
      try {
        nextToken = new URL(nextLink.href).searchParams.get('token');
      } catch {
        nextToken = null;
      }
    }

    return {
      ok: true,
      catalogStatus: 'CATALOG_AVAILABLE',
      scenes,
      nextPaginationToken: nextToken,
      totalReturned: scenes.length,
      query: {
        bbox: params.bbox,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        maxCloudCover,
        limit,
      },
      attribution: COPERNICUS_ATTRIBUTION,
      message:
        scenes.length > 0
          ? `Retrieved ${scenes.length} Copernicus Sentinel-2 L2A acquisitions matching criteria.`
          : 'No Sentinel-2 L2A scenes matched the requested AOI, date range, and cloud cover limit.',
      rawAssetThumbnailUrls,
    };
  }

  async getSentinel2SceneDetail(sceneId: string): Promise<{
    scene: SatelliteSceneRecord;
    thumbnailHref: string | null;
  } | null> {
    const resp = await this.safeFetch(
      `${this.stacBaseUrl}/collections/sentinel-2-l2a/items/${encodeURIComponent(sceneId)}`,
      {
        method: 'GET',
        headers: { Accept: 'application/geo+json, application/json' },
      },
    );
    if (resp.status === 404) return null;
    if (!resp.ok) {
      throw new CopernicusUpstreamError(
        'UPSTREAM_UNAVAILABLE',
        `Failed to fetch scene ${sceneId} from Copernicus STAC (HTTP ${resp.status}).`,
        { httpStatus: resp.status },
      );
    }
    const feature = (await resp.json()) as Record<string, unknown>;
    const scene = this.mapStacFeatureToScene(feature);
    const thumbnailHref =
      (feature.assets as Record<string, { href?: string }> | undefined)?.thumbnail?.href ?? null;
    return { scene, thumbnailHref };
  }

  async fetchQuicklookBytes(thumbnailUrl: string): Promise<{ bytes: Buffer; mimeType: 'image/jpeg' | 'image/png' }> {
    const resp = await this.safeFetch(thumbnailUrl, {
      method: 'GET',
      headers: { Accept: 'image/jpeg, image/png, application/octet-stream' },
      timeoutMs: 12_000,
    });
    if (!resp.ok) {
      throw new CopernicusUpstreamError(
        'UPSTREAM_UNAVAILABLE',
        `Copernicus quicklook download failed (HTTP ${resp.status}).`,
        { httpStatus: resp.status },
      );
    }
    const arr = new Uint8Array(await resp.arrayBuffer());
    const buf = Buffer.from(arr);
    // Validate magic bytes (JPEG FF D8 FF or PNG 89 50 4E 47)
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { bytes: buf, mimeType: 'image/jpeg' };
    }
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return { bytes: buf, mimeType: 'image/png' };
    }
    throw new CopernicusUpstreamError(
      'PROCESSING_FAILED',
      'Upstream quicklook response failed JPEG/PNG magic-byte verification.',
    );
  }

  private async postAuthenticatedJson(
    url: string,
    payload: unknown,
    acceptHeader: string,
  ): Promise<Response> {
    let token = await this.getAccessToken(false);
    let resp = await this.safeFetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: acceptHeader,
      },
      body: JSON.stringify(payload),
    });

    if (resp.status === 401) {
      // Refresh OAuth token once on expiry
      token = await this.getAccessToken(true);
      resp = await this.safeFetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: acceptHeader,
        },
        body: JSON.stringify(payload),
      });
    }

    if (resp.status === 401 || resp.status === 403) {
      throw new CopernicusUpstreamError(
        'AUTHENTICATION_FAILED',
        `Copernicus Processing/Statistical API authentication failed (HTTP ${resp.status}).`,
        { httpStatus: resp.status },
      );
    }

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new CopernicusUpstreamError(
        resp.status >= 500 ? 'UPSTREAM_UNAVAILABLE' : 'PROCESSING_FAILED',
        `Copernicus API returned HTTP ${resp.status}: ${errBody.slice(0, 260)}`,
        { httpStatus: resp.status },
      );
    }

    return resp;
  }

  /**
   * Fetches calibrated Sentinel-2 L2A multi-band GeoTIFF (FLOAT32):
   * Band 0: B02 (Blue)
   * Band 1: B03 (Green)
   * Band 2: B04 (Red)
   * Band 3: B08 (NIR)
   * Band 4: B11 (SWIR-1, 20m native)
   * Band 5: SCL (Scene Classification Layer, 20m native)
   * Band 6: dataMask (0 or 1)
   */
  async fetchSentinel2MultiBandGeoTiff(params: {
    bbox: [number, number, number, number];
    geometry?: Record<string, unknown>;
    dateFrom: string;
    dateTo: string;
    width: number;
    height: number;
    mosaickingOrder?: 'leastCC' | 'mostRecent' | 'leastRecent';
    maxCloudCoverage?: number;
  }): Promise<Buffer> {
    const startIso = params.dateFrom.includes('T') ? params.dateFrom : `${params.dateFrom}T00:00:00Z`;
    const endIso = params.dateTo.includes('T') ? params.dateTo : `${params.dateTo}T23:59:59Z`;

    const evalscript = `//VERSION=3
function setup() {
  return {
    input: [{
      bands: ["B02", "B03", "B04", "B08", "B11", "SCL", "dataMask"],
      units: "REFLECTANCE"
    }],
    output: {
      bands: 7,
      sampleType: "FLOAT32"
    }
  };
}
function evaluatePixel(sample) {
  return [sample.B02, sample.B03, sample.B04, sample.B08, sample.B11, sample.SCL, sample.dataMask];
}`;

    const bounds: Record<string, unknown> = params.geometry
      ? {
          geometry: params.geometry,
          properties: { crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' },
        }
      : {
          bbox: params.bbox,
          properties: { crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' },
        };

    const payload = {
      input: {
        bounds,
        data: [
          {
            type: 'sentinel-2-l2a',
            dataFilter: {
              timeRange: { from: startIso, to: endIso },
              maxCloudCoverage: params.maxCloudCoverage ?? 100,
              mosaickingOrder: params.mosaickingOrder ?? 'leastCC',
            },
          },
        ],
      },
      output: {
        width: params.width,
        height: params.height,
        responses: [
          {
            identifier: 'default',
            format: { type: 'image/tiff' },
          },
        ],
      },
      evalscript,
    };

    const resp = await this.postAuthenticatedJson(this.processUrl, payload, 'image/tiff');
    return Buffer.from(new Uint8Array(await resp.arrayBuffer()));
  }

  async fetchCopernicusStatistics(params: {
    bbox: [number, number, number, number];
    geometry?: Record<string, unknown>;
    dateFrom: string;
    dateTo: string;
    mode: ImageryProductMode;
  }): Promise<unknown> {
    const startIso = params.dateFrom.includes('T') ? params.dateFrom : `${params.dateFrom}T00:00:00Z`;
    const endIso = params.dateTo.includes('T') ? params.dateTo : `${params.dateTo}T23:59:59Z`;

    const evalscript = `//VERSION=3
function setup() {
  return {
    input: [{ bands: ["B03", "B04", "B08", "B11", "SCL", "dataMask"], units: "REFLECTANCE" }],
    output: [
      { id: "ndvi", bands: 1, sampleType: "FLOAT32" },
      { id: "ndwi", bands: 1, sampleType: "FLOAT32" },
      { id: "mndwi", bands: 1, sampleType: "FLOAT32" },
      { id: "dataMask", bands: 1 }
    ]
  };
}
function evaluatePixel(s) {
  var validScl = (s.SCL === 4 || s.SCL === 5 || s.SCL === 6);
  var mask = (s.dataMask === 1 && validScl) ? 1 : 0;
  var ndvi = (s.B08 + s.B04) > 1e-6 ? (s.B08 - s.B04) / (s.B08 + s.B04) : 0;
  var ndwi = (s.B03 + s.B08) > 1e-6 ? (s.B03 - s.B08) / (s.B03 + s.B08) : 0;
  var mndwi = (s.B03 + s.B11) > 1e-6 ? (s.B03 - s.B11) / (s.B03 + s.B11) : 0;
  return {
    ndvi: [ndvi],
    ndwi: [ndwi],
    mndwi: [mndwi],
    dataMask: [mask]
  };
}`;

    const bounds: Record<string, unknown> = params.geometry
      ? { geometry: params.geometry, properties: { crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' } }
      : { bbox: params.bbox, properties: { crs: 'http://www.opengis.net/def/crs/OGC/1.3/CRS84' } };

    const payload = {
      input: {
        bounds,
        data: [{ type: 'sentinel-2-l2a', dataFilter: { mosaickingOrder: 'leastCC' } }],
      },
      aggregation: {
        timeRange: { from: startIso, to: endIso },
        aggregationInterval: { of: 'P5D' },
        evalscript,
        resx: 0.0002,
        resy: 0.0002,
      },
    };

    const resp = await this.postAuthenticatedJson(this.statisticsUrl, payload, 'application/json');
    return await resp.json();
  }
}
