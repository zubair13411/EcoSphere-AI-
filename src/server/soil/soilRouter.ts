import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import type { BackendDatabase } from '../db';
import type { Role } from '../../app/roles';
import type { createAuthMiddleware } from '../authMiddleware';
import {
  buildConditionOverview,
  buildDiscreteSeries,
  formatSoilSamplesCsv,
  isValidSoilParameter,
  normalizeMoistureBasis,
  parseRfc4180Csv,
  validateSoilSampleInput,
  validateSoilSiteInput,
} from './soilEngine';
import { SoilRepository } from './soilRepository';
import {
  ALL_SOIL_PARAMETERS,
  CORE_SOIL_PARAMETERS,
  NUTRIENT_SOIL_PARAMETERS,
  SOIL_COPY,
  SOIL_PARAMETER_DEFINITIONS,
  type CreateSoilSampleInput,
  type SoilMoistureBasis,
  type SoilParameter,
  type SoilQualityStatus,
} from './soilTypes';
import type { NextFunction } from 'express';

const ALLOWED_ATTACHMENT_MIMES = new Map<string, string>([
  ['application/pdf', '.pdf'],
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['text/csv', '.csv'],
  ['text/plain', '.txt'],
]);

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_QUALITY_STATUSES = new Set<SoilQualityStatus>([
  'NOT_ASSESSED',
  'VALIDATED',
  'SUSPECT',
  'INVALID',
  'POOR',
]);

function getPrimaryRole(roles: Role[]): string {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('researcher')) return 'researcher';
  if (roles.includes('reviewer')) return 'reviewer';
  return roles[0] || 'member';
}

function isElevatedSoilRole(roles: Role[] | undefined): boolean {
  if (!roles) return false;
  return roles.includes('admin') || roles.includes('researcher') || roles.includes('reviewer');
}

function canViewSite(
  site: { privacyMode: string; ownerUid: string },
  req: Request,
): boolean {
  if (site.privacyMode === 'public_approximate') return true;
  const p = req.principal;
  if (!p) return false;
  if (isElevatedSoilRole(p.roles)) return true;
  return site.ownerUid === p.uid;
}

function safeId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '');
}

export function createSoilMonitoringRouter(
  db: BackendDatabase,
  auth: ReturnType<typeof createAuthMiddleware>,
): Router {
  const router = Router();
  const repo = new SoilRepository(db);
  const requireVerified = [auth.authenticate, auth.requireVerifiedEmail];
  const optionalAuth = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next();
      return;
    }
    void auth.authenticate(req, res, next);
  };

  // Public read-only parameter catalog, units, validation rules, and method guidance
  router.get('/meta', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      moduleNumber: '09',
      featureName: 'Soil Health Monitoring',
      coreParameters: CORE_SOIL_PARAMETERS.map((k) => SOIL_PARAMETER_DEFINITIONS[k]),
      nutrientParameters: NUTRIENT_SOIL_PARAMETERS.map((k) => SOIL_PARAMETER_DEFINITIONS[k]),
      allParameters: SOIL_PARAMETER_DEFINITIONS,
      copy: SOIL_COPY,
      allowedAttachmentMimes: Array.from(ALLOWED_ATTACHMENT_MIMES.keys()),
      maxAttachmentBytes: MAX_ATTACHMENT_BYTES,
    });
  });

  // List soil monitoring sites (optional auth so public approximate sites & empty state load cleanly)
  router.get('/sites', optionalAuth, (req: Request, res: Response) => {
    const p = req.principal;
    const region = typeof req.query.region === 'string' && req.query.region.trim() ? req.query.region.trim() : undefined;
    const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : undefined;
    const sites = repo.listSites({
      region,
      search,
      includeRestricted: isElevatedSoilRole(p?.roles),
      ownerUid: p?.uid,
    });
    const regions = Array.from(new Set(repo.listSites({ includeRestricted: isElevatedSoilRole(p?.roles), ownerUid: p?.uid }).map((s) => s.region))).sort();
    res.json({
      ok: true,
      sites,
      regions,
      total: sites.length,
      emptyMessage: sites.length === 0 ? SOIL_COPY.emptySites : null,
    });
  });

  // Create soil monitoring site (researcher / admin)
  router.post(
    '/sites',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const validation = validateSoilSiteInput({
        name: body.name,
        region: body.region,
        lat: body.lat,
        lng: body.lng,
        precisionM: body.precisionM,
        elevationM: body.elevationM,
      });
      if (!validation.valid) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: validation.errors[0].message,
            details: validation.errors,
          },
        });
        return;
      }

      const privacyMode =
        body.privacyMode === 'restricted_organization'
          ? 'restricted_organization'
          : 'public_approximate';

      const site = repo.createSite(
        {
          name: String(body.name),
          region: String(body.region),
          description: typeof body.description === 'string' ? body.description : '',
          lat: Number(body.lat),
          lng: Number(body.lng),
          precisionM: body.precisionM !== undefined ? Number(body.precisionM) : 50,
          elevationM:
            body.elevationM !== undefined && body.elevationM !== null && body.elevationM !== ''
              ? Number(body.elevationM)
              : null,
          landUse: typeof body.landUse === 'string' ? body.landUse : '',
          soilTexture: typeof body.soilTexture === 'string' ? body.soilTexture : '',
          privacyMode,
          linkedDeviceId:
            typeof body.linkedDeviceId === 'string' && body.linkedDeviceId.trim()
              ? body.linkedDeviceId.trim()
              : null,
          isDemo: Boolean(body.isDemo),
        },
        req.principal!.uid,
      );

      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName || req.principal!.email,
        action: 'soil.site.created',
        targetType: 'soil_site',
        targetId: site.id,
        reason: `Created soil monitoring site ${site.name}`,
        metadata: { name: site.name, region: site.region, privacyMode: site.privacyMode },
        createdAt: new Date().toISOString(),
      });

      res.status(201).json({ ok: true, site });
    },
  );

  // Update soil site metadata (owner researcher or admin)
  router.patch(
    '/sites/:siteId',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const existing = repo.getSiteById(req.params.siteId);
      if (!existing) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil site not found.' } });
        return;
      }
      const p = req.principal!;
      if (!p.roles.includes('admin') && existing.ownerUid !== p.uid) {
        res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Only the site owner or an admin can edit this site.' } });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const merged = {
        name: body.name ?? existing.name,
        region: body.region ?? existing.region,
        lat: body.lat ?? existing.lat,
        lng: body.lng ?? existing.lng,
        precisionM: body.precisionM ?? existing.precisionM,
        elevationM: body.elevationM !== undefined ? body.elevationM : existing.elevationM,
      };
      const validation = validateSoilSiteInput(merged);
      if (!validation.valid) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: validation.errors[0].message, details: validation.errors },
        });
        return;
      }

      const updated = repo.updateSite(existing.id, {
        name: typeof body.name === 'string' ? body.name : undefined,
        region: typeof body.region === 'string' ? body.region : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        lat: body.lat !== undefined ? Number(body.lat) : undefined,
        lng: body.lng !== undefined ? Number(body.lng) : undefined,
        precisionM: body.precisionM !== undefined ? Number(body.precisionM) : undefined,
        elevationM:
          body.elevationM !== undefined
            ? body.elevationM === null || body.elevationM === ''
              ? null
              : Number(body.elevationM)
            : undefined,
        landUse: typeof body.landUse === 'string' ? body.landUse : undefined,
        soilTexture: typeof body.soilTexture === 'string' ? body.soilTexture : undefined,
        privacyMode:
          body.privacyMode === 'restricted_organization' || body.privacyMode === 'public_approximate'
            ? body.privacyMode
            : undefined,
        linkedDeviceId:
          body.linkedDeviceId !== undefined
            ? typeof body.linkedDeviceId === 'string' && body.linkedDeviceId.trim()
              ? body.linkedDeviceId.trim()
              : null
            : undefined,
        isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
      });

      res.json({ ok: true, site: updated });
    },
  );

  // Detailed site overview with condition cards, nutrient presence check, discrete series, and filters
  router.get('/sites/:siteId', optionalAuth, (req: Request, res: Response) => {
    const site = repo.getSiteById(req.params.siteId);
    if (!site) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil monitoring site not found.' } });
      return;
    }
    if (!canViewSite(site, req)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access to this restricted soil site requires authorization.' } });
      return;
    }

    const depthCm =
      typeof req.query.depthCm === 'string' && req.query.depthCm !== '' && Number.isFinite(Number(req.query.depthCm))
        ? Number(req.query.depthCm)
        : undefined;
    const method = typeof req.query.method === 'string' && req.query.method.trim() ? req.query.method.trim() : undefined;
    const moistureBasis =
      typeof req.query.moistureBasis === 'string' && (req.query.moistureBasis === 'VOLUMETRIC' || req.query.moistureBasis === 'GRAVIMETRIC')
        ? (req.query.moistureBasis as SoilMoistureBasis)
        : undefined;
    const fromIso = typeof req.query.fromIso === 'string' && req.query.fromIso.trim() ? req.query.fromIso.trim() : undefined;
    const toIso = typeof req.query.toIso === 'string' && req.query.toIso.trim() ? req.query.toIso.trim() : undefined;
    const activeParam = isValidSoilParameter(req.query.parameter) ? (req.query.parameter as SoilParameter) : 'moisture';

    const allSiteSamples = repo.listSamples(site.id, { limit: 500, order: 'desc' }).samples;
    const filteredSamples = repo.listSamples(site.id, {
      depthCm,
      method,
      moistureBasis,
      fromIso,
      toIso,
      limit: 500,
      order: 'desc',
    }).samples;

    const ranges = repo.listRanges(site.id);
    const overview = buildConditionOverview(site.id, filteredSamples, ranges, {
      depthCm: depthCm ?? null,
      method: method ?? null,
      moistureBasis: moistureBasis ?? null,
    });
    const seriesResult = buildDiscreteSeries(
      filteredSamples.filter((s) => s.parameter === activeParam),
      activeParam,
    );

    const availableDepths = Array.from(new Set(allSiteSamples.map((s) => s.depthCm))).sort((a, b) => a - b);
    const availableMethods = Array.from(new Set(allSiteSamples.map((s) => s.method))).sort();
    const availableMoistureBases = Array.from(
      new Set(allSiteSamples.map((s) => s.moistureBasis).filter((b): b is SoilMoistureBasis => b !== null)),
    ).sort();

    res.json({
      ok: true,
      site: {
        ...site,
        sampleCount: allSiteSamples.length,
        latestSampledAt: allSiteSamples[0]?.sampledAt ?? null,
      },
      filters: { depthCm: depthCm ?? null, method: method ?? null, moistureBasis: moistureBasis ?? null, fromIso: fromIso ?? null, toIso: toIso ?? null, parameter: activeParam },
      availableDepths,
      availableMethods,
      availableMoistureBases,
      conditionOverview: overview.items,
      hasNutrients: overview.hasNutrients,
      nutrientMessage: overview.nutrientMessage,
      noCompositeScoreNotice: SOIL_COPY.noCompositeScoreNotice,
      chart: {
        parameter: activeParam,
        mixedMethodsWarning: seriesResult.mixedMethodsWarning,
        series: seriesResult.series,
        singleSampleMessage:
          filteredSamples.filter((s) => s.parameter === activeParam && s.qualityStatus !== 'INVALID').length === 1
            ? SOIL_COPY.singleSampleTrend
            : null,
      },
      ranges,
      totalSamples: allSiteSamples.length,
      filteredSampleCount: filteredSamples.length,
    });
  });

  // Paginated sample list for a site
  router.get('/sites/:siteId/samples', optionalAuth, (req: Request, res: Response) => {
    const site = repo.getSiteById(req.params.siteId);
    if (!site) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil monitoring site not found.' } });
      return;
    }
    if (!canViewSite(site, req)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }

    const parameter = isValidSoilParameter(req.query.parameter) ? (req.query.parameter as SoilParameter) : undefined;
    const depthCm =
      typeof req.query.depthCm === 'string' && req.query.depthCm !== '' && Number.isFinite(Number(req.query.depthCm))
        ? Number(req.query.depthCm)
        : undefined;
    const method = typeof req.query.method === 'string' && req.query.method.trim() ? req.query.method.trim() : undefined;
    const moistureBasis =
      req.query.moistureBasis === 'VOLUMETRIC' || req.query.moistureBasis === 'GRAVIMETRIC'
        ? (req.query.moistureBasis as SoilMoistureBasis)
        : undefined;
    const qualityStatus =
      typeof req.query.qualityStatus === 'string' && ALLOWED_QUALITY_STATUSES.has(req.query.qualityStatus as SoilQualityStatus)
        ? (req.query.qualityStatus as SoilQualityStatus)
        : undefined;
    const fromIso = typeof req.query.fromIso === 'string' && req.query.fromIso.trim() ? req.query.fromIso.trim() : undefined;
    const toIso = typeof req.query.toIso === 'string' && req.query.toIso.trim() ? req.query.toIso.trim() : undefined;
    const order = req.query.order === 'asc' ? 'asc' : 'desc';
    const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const out = repo.listSamples(site.id, {
      parameter,
      depthCm,
      method,
      moistureBasis,
      qualityStatus,
      fromIso,
      toIso,
      order,
      limit,
      offset,
    });

    res.json({
      ok: true,
      samples: out.samples,
      pagination: { total: out.total, limit, offset },
    });
  });

  // Add one or multiple soil parameter samples atomically (researcher / admin)
  router.post(
    '/sites/:siteId/samples',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const site = repo.getSiteById(req.params.siteId);
      if (!site) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil monitoring site not found.' } });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawEntries = Array.isArray(body.samples) ? body.samples : [body];
      if (rawEntries.length === 0 || rawEntries.length > 50) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Provide between 1 and 50 sample measurements per submission.' },
        });
        return;
      }

      const validatedList: CreateSoilSampleInput[] = [];
      for (let i = 0; i < rawEntries.length; i += 1) {
        const entry = (rawEntries[i] ?? {}) as Record<string, unknown>;
        const check = validateSoilSampleInput({
          sampledAt: (entry.sampledAt ?? body.sampledAt) as string,
          depthCm: (entry.depthCm ?? body.depthCm) as number,
          parameter: entry.parameter as SoilParameter,
          value: entry.value as number,
          unit: entry.unit as string | undefined,
          moistureBasis: (entry.moistureBasis ?? body.moistureBasis) as SoilMoistureBasis | null | undefined,
          method: (entry.method ?? body.method) as string,
          extractMethod: (entry.extractMethod ?? body.extractMethod) as string | undefined,
          instrumentOrLab: (entry.instrumentOrLab ?? body.instrumentOrLab) as string | undefined,
          dataOrigin: (entry.dataOrigin ?? body.dataOrigin ?? 'MEASURED') as 'MEASURED' | 'IMPORTED' | 'SIMULATED' | 'DEMO',
          providerName: (entry.providerName ?? body.providerName) as string | undefined,
          note: (entry.note ?? body.note) as string | undefined,
          idempotencyKey: entry.idempotencyKey as string | undefined,
          supersedesSampleId: entry.supersedesSampleId as string | undefined,
          isDemo: Boolean(entry.isDemo ?? body.isDemo),
          isSimulated: Boolean(entry.isSimulated ?? body.isSimulated),
        });
        if (!check.valid || !check.normalized) {
          res.status(400).json({
            ok: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: check.errors[0].message,
              index: i,
              details: check.errors,
            },
          });
          return;
        }
        validatedList.push(check.normalized);
      }

      const actorUid = req.principal!.uid;
      const actorRole = getPrimaryRole(req.principal!.roles);
      let deduplicatedCount = 0;

      const created = db.runTransaction(() => {
        const rows = [];
        for (const item of validatedList) {
          const out = repo.createSample(site.id, item, actorUid, actorRole, {
            insideTransaction: true,
            recordLedger: true,
          });
          if (out.deduplicated) deduplicatedCount += 1;
          rows.push(out.sample);
        }
        return rows;
      });

      res.status(deduplicatedCount === created.length ? 200 : 201).json({
        ok: true,
        message: `Sample added to ${site.name}.`,
        samples: created,
        sample: created[0],
        deduplicatedCount,
      });
    },
  );

  // Assess or update quality status of a sample (reviewer / researcher / admin)
  router.post(
    '/sites/:siteId/samples/:sampleId/quality',
    ...requireVerified,
    auth.requireRoles(['reviewer', 'researcher', 'admin']),
    (req: Request, res: Response) => {
      const sample = repo.getSampleById(req.params.sampleId);
      if (!sample || sample.siteId !== req.params.siteId) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil sample not found.' } });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const status = typeof body.qualityStatus === 'string' ? body.qualityStatus : '';
      if (!ALLOWED_QUALITY_STATUSES.has(status as SoilQualityStatus)) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Invalid qualityStatus value.' },
        });
        return;
      }
      const flags = Array.isArray(body.qualityFlags)
        ? body.qualityFlags.map((f) => String(f).trim()).filter(Boolean).slice(0, 20)
        : [];
      const updated = repo.updateSampleQuality(
        sample.id,
        status as SoilQualityStatus,
        flags,
        req.principal!.uid,
        getPrimaryRole(req.principal!.roles),
      );
      res.json({ ok: true, sample: updated });
    },
  );

  // Append-only correction superseding an existing sample (preserves full provenance + F08 ledger link)
  router.post(
    '/sites/:siteId/samples/:sampleId/correct',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const original = repo.getSampleById(req.params.sampleId);
      if (!original || original.siteId !== req.params.siteId) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Original soil sample not found.' } });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const check = validateSoilSampleInput({
        sampledAt: (body.sampledAt as string) ?? original.sampledAt,
        depthCm: body.depthCm !== undefined ? Number(body.depthCm) : original.depthCm,
        parameter: (body.parameter as SoilParameter) ?? original.parameter,
        value: body.value !== undefined ? Number(body.value) : original.value,
        unit: (body.unit as string) ?? original.unit,
        moistureBasis: (body.moistureBasis as SoilMoistureBasis | null) ?? original.moistureBasis,
        method: (body.method as string) ?? original.method,
        extractMethod: (body.extractMethod as string) ?? original.extractMethod,
        instrumentOrLab: (body.instrumentOrLab as string) ?? original.instrumentOrLab,
        dataOrigin: original.dataOrigin,
        providerName: original.providerName,
        note: typeof body.note === 'string' && body.note.trim() ? body.note : `Correction of ${original.id}`,
        supersedesSampleId: original.id,
        isDemo: original.isDemo,
        isSimulated: original.isSimulated,
      });
      if (!check.valid || !check.normalized) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: check.errors[0].message, details: check.errors },
        });
        return;
      }

      const out = db.runTransaction(() => {
        const created = repo.createSample(
          original.siteId,
          check.normalized!,
          req.principal!.uid,
          getPrimaryRole(req.principal!.roles),
          { insideTransaction: true, recordLedger: true },
        );
        repo.updateSampleQuality(
          original.id,
          'INVALID',
          Array.from(new Set([...original.qualityFlags, `SUPERSEDED_BY:${created.sample.id}`])),
          req.principal!.uid,
          getPrimaryRole(req.principal!.roles),
          { insideTransaction: true },
        );
        return created.sample;
      });

      res.status(201).json({ ok: true, sample: out, supersededSampleId: original.id });
    },
  );

  // Safe attachment upload (base64 JSON) for lab sheet / field photo
  router.post(
    '/sites/:siteId/samples/:sampleId/attachment',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const sample = repo.getSampleById(req.params.sampleId);
      if (!sample || sample.siteId !== req.params.siteId) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil sample not found.' } });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const fileName = typeof body.fileName === 'string' ? path.basename(body.fileName).replace(/[^a-zA-Z0-9._-]/g, '_') : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
      const contentBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64.trim() : '';

      const ext = ALLOWED_ATTACHMENT_MIMES.get(mimeType);
      if (!ext || !fileName || !contentBase64) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Allowed attachment types: PDF, PNG, JPEG, CSV, or TXT with valid fileName and contentBase64.',
          },
        });
        return;
      }

      const buf = Buffer.from(contentBase64, 'base64');
      if (buf.byteLength === 0 || buf.byteLength > MAX_ATTACHMENT_BYTES) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Attachment must be between 1 byte and 5 MB.' },
        });
        return;
      }

      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const storageName = `${safeId(sample.id)}-${sha256.slice(0, 12)}${ext}`;
      fs.mkdirSync(db.soilArtifactsDir, { recursive: true });
      const targetPath = path.resolve(db.soilArtifactsDir, storageName);
      if (!targetPath.startsWith(path.resolve(db.soilArtifactsDir) + path.sep)) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_PATH', message: 'Invalid storage path.' } });
        return;
      }
      fs.writeFileSync(targetPath, buf);

      const updated = repo.attachFileToSample(sample.id, {
        originalName: fileName,
        mimeType,
        sizeBytes: buf.byteLength,
        sha256,
        storageName,
      });

      res.json({ ok: true, sample: updated });
    },
  );

  // Download sample attachment safely
  router.get('/sites/:siteId/samples/:sampleId/attachment', optionalAuth, (req: Request, res: Response) => {
    const site = repo.getSiteById(req.params.siteId);
    const sample = repo.getSampleById(req.params.sampleId);
    if (!site || !sample || sample.siteId !== site.id || !sample.attachmentStorageName) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Attachment not found.' } });
      return;
    }
    if (!canViewSite(site, req)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    const baseDir = path.resolve(db.soilArtifactsDir);
    const filePath = path.resolve(baseDir, path.basename(sample.attachmentStorageName));
    if (!filePath.startsWith(baseDir + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Attachment file missing.' } });
      return;
    }

    res.setHeader('Content-Type', sample.attachmentMime || 'application/octet-stream');
    const safeAttachmentName = path.basename(sample.attachmentName || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeAttachmentName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (sample.attachmentSha256) {
      res.setHeader('X-Artifact-Sha256', sample.attachmentSha256);
    }
    res.sendFile(filePath);
  });

  // Lab CSV Import (records data_origin = IMPORTED with explicit provider attribution)
  router.post(
    '/sites/:siteId/import-csv',
    ...requireVerified,
    auth.requireRoles(['researcher', 'admin']),
    (req: Request, res: Response) => {
      const site = repo.getSiteById(req.params.siteId);
      if (!site) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil monitoring site not found.' } });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const providerName = typeof body.providerName === 'string' ? body.providerName.trim() : '';
      const fileName = typeof body.fileName === 'string' ? path.basename(body.fileName).slice(0, 120) : 'soil-lab-import.csv';
      const csvText = typeof body.csvText === 'string' ? body.csvText : '';

      if (providerName.length < 2) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'Lab or provider name is required for CSV imports.' },
        });
        return;
      }
      if (!csvText.trim() || csvText.length > 2 * 1024 * 1024) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'CSV text is required and must be under 2 MB.' },
        });
        return;
      }

      const rows = parseRfc4180Csv(csvText);
      if (rows.length < 2) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'CSV must contain a header row and at least one data row.' },
        });
        return;
      }

      const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
      const col = (r: string[], name: string): string => {
        const idx = header.indexOf(name);
        return idx >= 0 && idx < r.length ? r[idx].trim() : '';
      };

      const requiredCols = ['sampled_at', 'depth_cm', 'parameter', 'value', 'method'];
      const missingCols = requiredCols.filter((c) => !header.includes(c));
      if (missingCols.length > 0) {
        res.status(400).json({
          ok: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: `CSV is missing required column(s): ${missingCols.join(', ')}.`,
          },
        });
        return;
      }

      const sha256 = crypto.createHash('sha256').update(csvText, 'utf8').digest('hex');
      const actorUid = req.principal!.uid;
      const actorRole = getPrimaryRole(req.principal!.roles);
      const dataRows = rows.slice(1, 501);
      const rowErrors: Array<{ row: number; message: string }> = [];
      const validItems: CreateSoilSampleInput[] = [];

      for (let i = 0; i < dataRows.length; i += 1) {
        const r = dataRows[i];
        const rowNum = i + 2;
        const paramRaw = col(r, 'parameter').toLowerCase();
        const moistureBasisRaw = col(r, 'moisture_basis');
        const check = validateSoilSampleInput({
          sampledAt: col(r, 'sampled_at'),
          depthCm: Number(col(r, 'depth_cm')),
          parameter: paramRaw as SoilParameter,
          value: Number(col(r, 'value')),
          unit: col(r, 'unit') || undefined,
          moistureBasis: isValidSoilParameter(paramRaw)
            ? normalizeMoistureBasis(paramRaw, moistureBasisRaw)
            : null,
          method: col(r, 'method'),
          extractMethod: col(r, 'extract_method') || undefined,
          instrumentOrLab: col(r, 'instrument_or_lab') || providerName,
          dataOrigin: 'IMPORTED',
          providerName,
          note: col(r, 'note') || undefined,
          idempotencyKey: `csv:${site.id}:${sha256.slice(0, 12)}:${rowNum}`,
        });
        if (!check.valid || !check.normalized) {
          rowErrors.push({ row: rowNum, message: check.errors.map((e) => e.message).join(' ') });
        } else {
          validItems.push(check.normalized);
        }
      }

      const batchResult = db.runTransaction(() => {
        const batch = repo.createImportBatch({
          siteId: site.id,
          providerName,
          fileName,
          sha256,
          rowCount: dataRows.length,
          acceptedCount: validItems.length,
          rejectedCount: rowErrors.length,
          errors: rowErrors,
          actorUid,
        });

        let created = 0;
        let deduplicated = 0;
        for (const item of validItems) {
          const out = repo.createSample(
            site.id,
            { ...item, importBatchId: batch.id },
            actorUid,
            actorRole,
            { insideTransaction: true, recordLedger: true },
          );
          if (out.deduplicated) deduplicated += 1;
          else created += 1;
        }
        return { batch, created, deduplicated };
      });

      res.status(validItems.length > 0 ? 201 : 400).json({
        ok: validItems.length > 0,
        batch: batchResult.batch,
        createdCount: batchResult.created,
        deduplicatedCount: batchResult.deduplicated,
        errors: rowErrors,
      });
    },
  );

  // Import batch history
  router.get('/sites/:siteId/imports', optionalAuth, (req: Request, res: Response) => {
    const site = repo.getSiteById(req.params.siteId);
    if (!site) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil site not found.' } });
      return;
    }
    if (!canViewSite(site, req)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }
    res.json({ ok: true, imports: repo.listImportBatches(site.id) });
  });

  // Export site samples as formula-safe CSV or structured JSON with provenance & SHA-256 header
  router.get('/sites/:siteId/export', optionalAuth, (req: Request, res: Response) => {
    const site = repo.getSiteById(req.params.siteId);
    if (!site) {
      res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Soil monitoring site not found.' } });
      return;
    }
    if (!canViewSite(site, req)) {
      res.status(403).json({ ok: false, error: { code: 'FORBIDDEN', message: 'Access denied.' } });
      return;
    }

    const format = String(req.query.format || 'csv').toLowerCase() === 'json' ? 'json' : 'csv';
    const depthCm =
      typeof req.query.depthCm === 'string' && req.query.depthCm !== '' && Number.isFinite(Number(req.query.depthCm))
        ? Number(req.query.depthCm)
        : undefined;
    const method = typeof req.query.method === 'string' && req.query.method.trim() ? req.query.method.trim() : undefined;
    const out = repo.listSamples(site.id, { depthCm, method, limit: 500, order: 'asc' });

    if (format === 'json') {
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          feature: 'F09_SOIL_HEALTH_MONITORING',
          site,
          filters: { depthCm: depthCm ?? null, method: method ?? null },
          noCompositeScoreNotice: SOIL_COPY.noCompositeScoreNotice,
          sampleCount: out.samples.length,
          samples: out.samples,
        },
        null,
        2,
      );
      const sha = crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeId(site.id)}-soil-samples.json"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Artifact-Sha256', sha);
      res.send(payload);
      return;
    }

    const csv = formatSoilSamplesCsv(out.samples, site.name);
    const sha = crypto.createHash('sha256').update(csv, 'utf8').digest('hex');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeId(site.id)}-soil-samples.csv"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Artifact-Sha256', sha);
    res.send(csv);
  });

  // Parameter range configuration (read all, admin write/delete)
  router.get('/ranges', optionalAuth, (req: Request, res: Response) => {
    const siteId = typeof req.query.siteId === 'string' && req.query.siteId.trim() ? req.query.siteId.trim() : null;
    res.json({ ok: true, ranges: repo.listRanges(siteId) });
  });

  router.post(
    '/ranges',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const parameter = body.parameter;
      if (!isValidSoilParameter(parameter)) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: `Unsupported parameter. Allowed: ${ALL_SOIL_PARAMETERS.join(', ')}.` },
        });
        return;
      }
      const def = SOIL_PARAMETER_DEFINITIONS[parameter];
      const unit = (typeof body.unit === 'string' && body.unit.trim()) || def.defaultUnit;
      const minValue = Number(body.minValue);
      const maxValue = Number(body.maxValue);
      if (!Number.isFinite(minValue) || !Number.isFinite(maxValue) || maxValue < minValue) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'minValue and maxValue must be finite numbers with maxValue >= minValue.' },
        });
        return;
      }
      if (parameter === 'ph' && (minValue < 0 || maxValue > 14)) {
        res.status(400).json({
          ok: false,
          error: { code: 'VALIDATION_ERROR', message: 'pH must be between 0 and 14.' },
        });
        return;
      }

      const siteId = typeof body.siteId === 'string' && body.siteId.trim() ? body.siteId.trim() : null;
      if (siteId && !repo.getSiteById(siteId)) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Target soil site not found.' } });
        return;
      }
      const depthCm =
        body.depthCm !== undefined && body.depthCm !== null && body.depthCm !== '' && Number.isFinite(Number(body.depthCm))
          ? Number(body.depthCm)
          : null;
      const moistureBasis = normalizeMoistureBasis(parameter, body.moistureBasis);

      const range = repo.upsertRange({
        siteId,
        parameter,
        unit,
        moistureBasis,
        depthCm,
        minValue,
        maxValue,
        referenceStandard: typeof body.referenceStandard === 'string' ? body.referenceStandard.trim().slice(0, 160) : '',
        actorUid: req.principal!.uid,
      });

      res.status(201).json({ ok: true, range });
    },
  );

  router.delete(
    '/ranges/:rangeId',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const deleted = repo.deleteRange(req.params.rangeId);
      if (!deleted) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Reference range not found.' } });
        return;
      }
      res.json({ ok: true, deletedId: req.params.rangeId });
    },
  );

  return router;
}
