import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import type { AuthenticatedPrincipal } from '../types';
import { BlueprintRepository } from './blueprintRepository';
import {
  getEcoSphereIntegrationSnapshot,
  listEcoSphereRecords,
} from './ecosphereDataBridge';
import { callF20Python, getF20EngineHealth } from './pythonBridge';

const DEFAULT_MAX_GIS_BYTES = 10 * 1024 * 1024;
const ALLOWED_GIS_EXT = new Set(['.geojson', '.json', '.zip', '.gpkg']);

const createPilotSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(4000).optional(),
  organization: z.string().max(200).optional(),
  environmentalDomain: z.string().max(80).optional(),
  objectives: z.array(z.string().max(400)).max(20).optional(),
  researchQuestions: z.array(z.string().max(400)).max(20).optional(),
  intendedOutcomes: z.array(z.string().max(400)).max(20).optional(),
  deploymentScope: z.string().max(120).optional(),
  startDate: z.string().nullable().optional(),
  monitoringDurationMonths: z.number().int().min(1).max(120).optional(),
  visibility: z.enum(['PRIVATE', 'ORGANIZATION', 'PUBLIC']).optional(),
});

const siteSchema = z.object({
  siteName: z.string().trim().min(2).max(200),
  country: z.string().max(120).optional().default(''),
  region: z.string().max(120).optional().default(''),
  district: z.string().max(120).optional().default(''),
  locality: z.string().max(200).optional().default(''),
  description: z.string().max(4000).optional().default(''),
  siteCategory: z
    .enum([
      'RIVER',
      'LAKE',
      'WETLAND',
      'COASTAL',
      'URBAN_DRAINAGE',
      'INDUSTRIAL_ADJACENT',
      'AGRICULTURAL',
      'FOREST',
      'URBAN',
      'GROUNDWATER',
      'OTHER',
    ])
    .optional()
    .default('RIVER'),
  environmentalDomain: z.string().max(80).optional().default('Water'),
  ownerInstitution: z.string().max(200).optional().default(''),
  accessConditions: z.string().max(1000).optional().default(''),
  collectionDate: z.string().nullable().optional().default(null),
  latitude: z.number().min(-90).max(90).nullable().optional().default(null),
  longitude: z.number().min(-180).max(180).nullable().optional().default(null),
  sourceCrs: z.string().max(80).nullable().optional().default(null),
  boundaryGeoJson: z.record(z.string(), z.unknown()).nullable().optional().default(null),
  gisFileName: z.string().max(200).optional(),
  gisFileBase64: z.string().optional(),
});

const observationSchema = z.object({
  parameterName: z.string().trim().min(1).max(160),
  domain: z.string().max(60).optional().default('water'),
  value: z.number().finite().nullable().optional().default(null),
  textValue: z.string().max(500).nullable().optional().default(null),
  unit: z.string().max(40).optional().default(''),
  observedAt: z.string().nullable().optional().default(null),
  samplingLocation: z.string().max(200).optional().default(''),
  measurementMethod: z.string().max(300).optional().default(''),
  dataSource: z.string().max(120).optional().default('manual_input'),
  sourceModule: z.string().nullable().optional().default(null),
  sourceRecordId: z.string().nullable().optional().default(null),
  instrumentRef: z.string().nullable().optional().default(null),
  qaQcStatus: z.string().max(40).optional().default('UNVERIFIED'),
  uncertainty: z.string().max(120).nullable().optional().default(null),
  referenceMin: z.number().finite().nullable().optional().default(null),
  referenceMax: z.number().finite().nullable().optional().default(null),
  referenceSource: z.string().max(200).nullable().optional().default(null),
  notes: z.string().max(1000).optional().default(''),
});

const sourceRefSchema = z.object({
  sourceModule: z.string().trim().min(1).max(80),
  sourceRecordId: z.string().trim().min(1).max(160),
  sourceRecordType: z.string().max(120).optional().default(''),
  title: z.string().max(300).optional().default(''),
  observedAt: z.string().nullable().optional().default(null),
  updatedAt: z.string().nullable().optional().default(null),
  qualityStatus: z.string().max(80).optional().default('UNVERIFIED'),
  availability: z.enum(['AVAILABLE', 'UNAVAILABLE']).optional().default('AVAILABLE'),
  summary: z.string().max(1000).optional().default(''),
});

const locationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  purpose: z.string().max(400).optional().default(''),
  parameters: z.array(z.string().max(100)).max(30).optional().default([]),
  accessRequirements: z.string().max(400).optional().default(''),
  existingInfrastructure: z.string().max(400).optional().default(''),
  stationStatus: z
    .enum(['EXISTING', 'USER_PROPOSED', 'SYSTEM_CANDIDATE', 'FIELD_VERIFIED'])
    .optional()
    .default('USER_PROPOSED'),
});

const monitoringReqSchema = z.object({
  parameterId: z.string().max(80).optional().default(''),
  parameterName: z.string().trim().min(1).max(160),
  domain: z.string().max(60).optional().default('water'),
  unit: z.string().max(40).optional().default(''),
  objective: z.string().max(400).optional().default(''),
  measurementMethod: z.string().max(300).optional().default(''),
  samplingMethod: z.string().max(300).optional().default(''),
  frequencyPerMonth: z.number().finite().gt(0).max(1000).nullable().optional().default(null),
  frequencyLabel: z.string().max(120).optional().default(''),
  locationIds: z.array(z.string().max(80)).max(50).optional().default([]),
  instrumentCategory: z.string().max(200).optional().default(''),
  requiresLab: z.boolean().optional().default(false),
  qaQcNotes: z.string().max(1000).optional().default(''),
  responsibleRole: z.string().max(120).optional().default('Monitoring Coordinator'),
  methodReferenceStatus: z
    .enum(['VERIFIED', 'EXPERT_CONFIRMATION_REQUIRED'])
    .optional()
    .default('EXPERT_CONFIRMATION_REQUIRED'),
  methodReference: z.string().max(300).optional().default(''),
});

const infraSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum(['EQUIPMENT', 'LAB', 'UTILITIES', 'FACILITIES', 'LOGISTICS', 'PERSONNEL']),
  quantityAvailable: z.number().finite().min(0),
  quantityRequired: z.number().finite().min(0),
  unit: z.string().max(40).optional().default('unit'),
  status: z
    .enum([
      'OPERATIONAL',
      'NEEDS_MAINTENANCE',
      'INSUFFICIENT_CAPACITY',
      'UNAVAILABLE',
      'PLANNED_PROCUREMENT',
      'UNKNOWN',
    ])
    .optional()
    .default('UNKNOWN'),
  condition: z.string().max(200).optional().default(''),
  capacity: z.string().max(200).optional().default(''),
  location: z.string().max(200).optional().default(''),
  owner: z.string().max(200).optional().default(''),
  maintenanceNotes: z.string().max(500).optional().default(''),
  unitCost: z.number().finite().min(0).nullable().optional().default(null),
  currency: z.string().max(6).nullable().optional().default(null),
  costSource: z.string().max(200).optional().default(''),
});

const budgetProfileSchema = z.object({
  currency: z.string().trim().min(3).max(6).default('USD'),
  totalAvailableBudget: z.number().finite().min(0).nullable().optional().default(null),
  fundingSource: z.string().max(200).optional().default(''),
  budgetPeriodMonths: z.number().int().min(1).max(120).optional().default(6),
  contingencyPercent: z.number().finite().min(0).max(50).optional().default(10),
  taxPercent: z.number().finite().min(0).max(40).optional().default(0),
  exchangeRates: z.record(z.string(), z.number().finite().gt(0)).optional().default({}),
});

const budgetItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.enum([
    'EQUIPMENT',
    'INSTALLATION',
    'PERSONNEL',
    'FIELDWORK',
    'LABORATORY',
    'TRANSPORT',
    'SOFTWARE',
    'OPERATING',
    'MAINTENANCE',
    'CONSUMABLES',
    'TRAINING',
    'OTHER',
  ]),
  expenseType: z.enum(['CAPEX', 'OPEX', 'MAINTENANCE']).optional().default('OPEX'),
  recurrence: z.enum(['INITIAL', 'MONTHLY', 'ANNUAL']).optional().default('INITIAL'),
  quantity: z.number().finite().min(0),
  unit: z.string().max(40).optional().default('unit'),
  unitPrice: z.number().finite().min(0).nullable().optional().default(null),
  currency: z.string().trim().min(3).max(6).optional().default('USD'),
  supplierOrSource: z.string().max(200).optional().default(''),
  priceDate: z.string().nullable().optional().default(null),
  costConfidence: z
    .enum(['USER_ESTIMATE', 'INSTITUTION_PRICE', 'VERIFIED_QUOTE', 'HISTORICAL_COST', 'UNKNOWN'])
    .optional()
    .default('USER_ESTIMATE'),
  phase: z.string().max(120).optional().default(''),
  notes: z.string().max(500).optional().default(''),
  scenarioTier: z.enum(['MINIMUM', 'STANDARD', 'EXPANDED']).optional().default('STANDARD'),
});

const replicateSchema = z.object({
  targetTitle: z.string().trim().min(2).max(200),
  targetOrganization: z.string().max(200).optional(),
  targetSiteName: z.string().trim().min(2).max(200),
  targetCountry: z.string().max(120).optional().default(''),
  targetRegion: z.string().max(120).optional().default(''),
  targetSiteCategory: z
    .enum([
      'RIVER',
      'LAKE',
      'WETLAND',
      'COASTAL',
      'URBAN_DRAINAGE',
      'INDUSTRIAL_ADJACENT',
      'AGRICULTURAL',
      'FOREST',
      'URBAN',
      'GROUNDWATER',
      'OTHER',
    ])
    .optional(),
  targetLatitude: z.number().finite().min(-90).max(90).nullable().optional(),
  targetLongitude: z.number().finite().min(-180).max(180).nullable().optional(),
  targetBoundaryGeoJson: z.record(z.string(), z.unknown()).nullable().optional(),
  targetCurrency: z.string().trim().min(3).max(6).optional(),
  targetAvailableBudget: z.number().finite().min(0).nullable().optional(),
  targetObservations: z.array(observationSchema).max(100).optional().default([]),
  targetMonitoringRequirements: z.array(monitoringReqSchema).max(50).optional(),
  targetInfrastructure: z.array(infraSchema).max(100).optional(),
  targetBudgetItems: z.array(budgetItemSchema).max(150).optional(),
  sourceVersion: z.number().int().min(1).optional(),
});

function getPrincipal(req: Request): AuthenticatedPrincipal {
  return (req as Request & { principal: AuthenticatedPrincipal }).principal;
}

function isPrivileged(principal: AuthenticatedPrincipal): boolean {
  return principal.roles.includes('admin') || principal.roles.includes('reviewer');
}

function canReadPilot(principal: AuthenticatedPrincipal, pilot: { ownerUid: string; collaboratorUids: string[]; visibility: string }): boolean {
  if (isPrivileged(principal)) return true;
  if (pilot.ownerUid === principal.uid) return true;
  if (pilot.collaboratorUids.includes(principal.uid)) return true;
  return pilot.visibility === 'PUBLIC';
}

function canWritePilot(principal: AuthenticatedPrincipal, pilot: { ownerUid: string; collaboratorUids: string[] }): boolean {
  if (principal.roles.includes('admin')) return true;
  if (pilot.ownerUid === principal.uid) return true;
  return pilot.collaboratorUids.includes(principal.uid);
}

function buildPythonPayload(
  bundle: NonNullable<ReturnType<BlueprintRepository['getPilotBundle']>>,
  unavailableModules: string[],
  options: {
    blueprintVersion: number;
    blueprintStatus: string;
    authorName: string;
    changeSummary: string;
    sectionOverrides?: Record<string, string>;
  },
): Record<string, unknown> {
  const site = bundle.site || {
    id: `site-default-${bundle.pilot.id}`,
    siteName: `${bundle.pilot.title} Site (Unspecified)`,
    country: '',
    region: '',
    district: '',
    locality: '',
    description: '',
    siteCategory: 'RIVER',
    environmentalDomain: bundle.pilot.environmentalDomain,
    ownerInstitution: bundle.pilot.organization,
    accessConditions: '',
    collectionDate: null,
    latitude: null,
    longitude: null,
    boundaryGeoJson: null,
    sourceCrs: null,
  };

  return {
    pilot: {
      id: bundle.pilot.id,
      title: bundle.pilot.title,
      description: bundle.pilot.description,
      organization: bundle.pilot.organization,
      ownerName: bundle.pilot.ownerName,
      environmentalDomain: bundle.pilot.environmentalDomain,
      objectives: bundle.pilot.objectives,
      researchQuestions: bundle.pilot.researchQuestions,
      intendedOutcomes: bundle.pilot.intendedOutcomes,
      deploymentScope: bundle.pilot.deploymentScope,
      startDate: bundle.pilot.startDate,
      monitoringDurationMonths: bundle.pilot.monitoringDurationMonths,
    },
    site: {
      id: site.id,
      siteName: site.siteName,
      country: site.country,
      region: site.region,
      district: site.district,
      locality: site.locality,
      description: site.description,
      siteCategory: site.siteCategory,
      environmentalDomain: site.environmentalDomain,
      ownerInstitution: site.ownerInstitution,
      accessConditions: site.accessConditions,
      collectionDate: site.collectionDate,
      latitude: site.latitude,
      longitude: site.longitude,
      boundaryGeoJson: site.boundaryGeoJson,
      sourceCrs: site.sourceCrs,
    },
    observations: bundle.observations.map((o) => ({
      id: o.id,
      parameterName: o.parameterName,
      domain: o.domain,
      value: o.value,
      textValue: o.textValue,
      unit: o.unit,
      observedAt: o.observedAt,
      samplingLocation: o.samplingLocation,
      measurementMethod: o.measurementMethod,
      dataSource: o.dataSource,
      sourceModule: o.sourceModule,
      sourceRecordId: o.sourceRecordId,
      instrumentRef: o.instrumentRef,
      qaQcStatus: o.qaQcStatus,
      uncertainty: o.uncertainty,
      referenceMin: o.referenceMin,
      referenceMax: o.referenceMax,
      referenceSource: o.referenceSource,
      notes: o.notes,
    })),
    sourceReferences: bundle.sourceReferences.map((r) => ({
      sourceModule: r.sourceModule,
      sourceRecordId: r.sourceRecordId,
      sourceRecordType: r.sourceRecordType,
      title: r.title,
      observedAt: r.observedAt,
      updatedAt: r.updatedAt,
      qualityStatus: r.qualityStatus,
      availability: r.availability,
      summary: r.summary,
    })),
    unavailableModules,
    monitoringLocations: bundle.monitoringLocations.map((l) => ({
      id: l.id,
      name: l.name,
      latitude: l.latitude,
      longitude: l.longitude,
      purpose: l.purpose,
      parameters: l.parameters,
      accessRequirements: l.accessRequirements,
      existingInfrastructure: l.existingInfrastructure,
      stationStatus: l.stationStatus,
    })),
    monitoringRequirements: bundle.monitoringRequirements.map((m) => ({
      id: m.id,
      parameterId: m.parameterId,
      parameterName: m.parameterName,
      domain: m.domain,
      unit: m.unit,
      objective: m.objective,
      measurementMethod: m.measurementMethod,
      samplingMethod: m.samplingMethod,
      frequencyPerMonth: m.frequencyPerMonth,
      frequencyLabel: m.frequencyLabel,
      locationIds: m.locationIds,
      instrumentCategory: m.instrumentCategory,
      requiresLab: m.requiresLab,
      qaQcNotes: m.qaQcNotes,
      responsibleRole: m.responsibleRole,
      methodReferenceStatus: m.methodReferenceStatus,
      methodReference: m.methodReference,
    })),
    infrastructure: bundle.infrastructure.map((i) => ({
      id: i.id,
      name: i.name,
      category: i.category,
      quantityAvailable: i.quantityAvailable,
      quantityRequired: i.quantityRequired,
      unit: i.unit,
      status: i.status,
      condition: i.condition,
      capacity: i.capacity,
      location: i.location,
      owner: i.owner,
      maintenanceNotes: i.maintenanceNotes,
      unitCost: i.unitCost,
      currency: i.currency,
      costSource: i.costSource,
    })),
    budgetProfile: {
      currency: bundle.budgetProfile.currency,
      totalAvailableBudget: bundle.budgetProfile.totalAvailableBudget,
      fundingSource: bundle.budgetProfile.fundingSource,
      budgetPeriodMonths: bundle.budgetProfile.budgetPeriodMonths,
      contingencyPercent: bundle.budgetProfile.contingencyPercent,
      taxPercent: bundle.budgetProfile.taxPercent,
      exchangeRates: bundle.budgetProfile.exchangeRates,
    },
    budgetItems: bundle.budgetItems.map((b) => ({
      id: b.id,
      name: b.name,
      category: b.category,
      expenseType: b.expenseType,
      recurrence: b.recurrence,
      quantity: b.quantity,
      unit: b.unit,
      unitPrice: b.unitPrice,
      currency: b.currency,
      supplierOrSource: b.supplierOrSource,
      priceDate: b.priceDate,
      costConfidence: b.costConfidence,
      phase: b.phase,
      notes: b.notes,
      scenarioTier: b.scenarioTier,
    })),
    blueprintVersion: options.blueprintVersion,
    blueprintStatus: options.blueprintStatus,
    authorName: options.authorName,
    changeSummary: options.changeSummary,
    sectionOverrides: options.sectionOverrides || {},
  };
}

export function createBlueprintRouter(
  db: BackendDatabase,
  auth: ReturnType<typeof createAuthMiddleware>,
  options?: { exportsDir?: string },
): Router {
  const router = Router();
  const repo = new BlueprintRepository(db.db, options);
  const maxGisBytes = Number(process.env.F20_MAX_GIS_BYTES || DEFAULT_MAX_GIS_BYTES);

  // Public health check for F20 Python engine & schema availability (no sensitive data)
  router.get('/health', async (_req: Request, res: Response) => {
    const engine = await getF20EngineHealth();
    res.status(engine.ok ? 200 : 503).json({
      ok: engine.ok,
      module: 'F20 Deployment Blueprint Generator',
      engine,
      maxGisBytes,
    });
  });

  // Overview stats + EcoSphere read-only integration availability
  router.get('/overview', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const priv = isPrivileged(principal);
    const pilots = repo.listPilots(principal.uid, priv);
    const blueprints = repo.listBlueprintsForUser(principal.uid, priv);
    const replications = repo.listReplicationsForUser(principal.uid, priv);
    const exportsList = repo.listExportsForUser(principal.uid, priv);
    const integration = getEcoSphereIntegrationSnapshot(db.db, principal);
    const engine = await getF20EngineHealth();
    const audit = priv ? repo.listAuditEvents(undefined, 25) : [];

    res.json({
      ok: true,
      counts: {
        pilots: pilots.length,
        blueprints: blueprints.length,
        approvedForPlanning: blueprints.filter((b) => b.status === 'APPROVED_FOR_PLANNING').length,
        replications: replications.length,
        exports: exportsList.length,
      },
      engine,
      integration,
      recentPilots: pilots.slice(0, 6),
      recentBlueprints: blueprints.slice(0, 6),
      recentReplications: replications.slice(0, 6),
      recentAudit: audit,
    });
  });

  // Browse authorized EcoSphere F01–F15 source records read-only
  router.get('/ecosphere-sources', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const snapshot = getEcoSphereIntegrationSnapshot(db.db, principal);
    const records = listEcoSphereRecords(db.db, principal, 15);
    res.json({ ok: true, snapshot, records });
  });

  // List pilots
  router.get('/pilots', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilots = repo.listPilots(principal.uid, isPrivileged(principal));
    res.json({ ok: true, pilots });
  });

  // Create pilot
  router.post('/pilots', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const parsed = createPilotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid pilot payload.', issues: parsed.error.issues });
      return;
    }
    const pilot = repo.createPilot({
      ownerUid: principal.uid,
      ownerName: principal.displayName || principal.email,
      ...parsed.data,
    });
    repo.logAudit({
      pilotId: pilot.id,
      actorUid: principal.uid,
      actorName: principal.displayName || principal.email,
      action: 'PILOT_CREATED',
      entityType: 'pilot_project',
      entityId: pilot.id,
      detail: { title: pilot.title },
    });
    res.status(201).json({ ok: true, pilot });
  });

  // Get full pilot bundle
  router.get('/pilots/:pilotId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const bundle = repo.getPilotBundle(req.params.pilotId);
    if (!bundle) {
      res.status(404).json({ ok: false, error: 'Pilot project not found.' });
      return;
    }
    if (!canReadPilot(principal, bundle.pilot)) {
      res.status(403).json({ ok: false, error: 'You do not have access to this pilot project.' });
      return;
    }
    const audit = repo.listAuditEvents(bundle.pilot.id, 40);
    res.json({ ok: true, ...bundle, audit });
  });

  // Update pilot metadata
  router.patch('/pilots/:pilotId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot project not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden: only pilot owner, collaborators, or admins may edit.' });
      return;
    }
    const parsed = createPilotSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid pilot update payload.', issues: parsed.error.issues });
      return;
    }
    const updated = repo.updatePilot(pilot.id, parsed.data);
    repo.logAudit({
      pilotId: pilot.id,
      actorUid: principal.uid,
      actorName: principal.displayName || principal.email,
      action: 'PILOT_UPDATED',
      entityType: 'pilot_project',
      entityId: pilot.id,
    });
    res.json({ ok: true, pilot: updated });
  });

  // Upsert site profile + validate GIS via Python GeoPandas engine
  router.put('/pilots/:pilotId/site', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot project not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden: cannot modify this site profile.' });
      return;
    }
    const parsed = siteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid site profile payload.', issues: parsed.error.issues });
      return;
    }
    const data = parsed.data;
    let boundarySha: string | null = null;
    let safeFileName: string | null = null;

    if (data.gisFileName && data.gisFileBase64) {
      const ext = path.extname(data.gisFileName).toLowerCase();
      if (!ALLOWED_GIS_EXT.has(ext)) {
        res.status(400).json({
          ok: false,
          error: `Unsupported GIS file extension '${ext}'. Allowed: .geojson, .json, .zip (Shapefile), .gpkg.`,
        });
        return;
      }
      const rawBytes = Buffer.from(data.gisFileBase64, 'base64');
      if (rawBytes.byteLength > maxGisBytes) {
        res.status(413).json({ ok: false, error: `GIS file exceeds ${maxGisBytes} byte limit.` });
        return;
      }
      safeFileName = path.basename(data.gisFileName).replace(/[^a-zA-Z0-9._-]/g, '_');
      boundarySha = crypto.createHash('sha256').update(rawBytes).digest('hex');
    } else if (data.boundaryGeoJson) {
      boundarySha = crypto.createHash('sha256').update(JSON.stringify(data.boundaryGeoJson)).digest('hex');
    }

    try {
      const locs = repo.listMonitoringLocations(pilot.id);
      const spatialRes = await callF20Python<{ ok: true; spatial: Record<string, unknown> }>({
        op: 'validate_gis',
        boundaryGeoJson: data.boundaryGeoJson,
        latitude: data.latitude,
        longitude: data.longitude,
        sourceCrs: data.sourceCrs,
        fileName: safeFileName,
        fileBase64: data.gisFileBase64,
        monitoringLocations: locs,
      });

      const spatial = spatialRes.spatial;
      const normalizedGeoJson =
        (spatial.normalizedGeoJson as Record<string, unknown> | undefined) || data.boundaryGeoJson || null;
      const centroid =
        spatial.centroid && typeof spatial.centroid === 'object'
          ? (spatial.centroid as { latitude?: number; longitude?: number })
          : null;

      const saved = repo.upsertSite(pilot.id, {
        siteName: data.siteName,
        country: data.country,
        region: data.region,
        district: data.district,
        locality: data.locality,
        description: data.description,
        siteCategory: data.siteCategory,
        environmentalDomain: data.environmentalDomain,
        ownerInstitution: data.ownerInstitution,
        accessConditions: data.accessConditions,
        collectionDate: data.collectionDate,
        latitude: data.latitude ?? (typeof centroid?.latitude === 'number' ? centroid.latitude : null),
        longitude: data.longitude ?? (typeof centroid?.longitude === 'number' ? centroid.longitude : null),
        sourceCrs: (spatial.sourceCrs as string | null) || data.sourceCrs,
        boundaryGeoJson: normalizedGeoJson,
        spatialSummary: spatial,
        boundaryFileName: safeFileName,
        boundarySha256: boundarySha,
      });

      repo.logAudit({
        pilotId: pilot.id,
        actorUid: principal.uid,
        actorName: principal.displayName || principal.email,
        action: 'SITE_UPDATED_GIS_VALIDATED',
        entityType: 'pilot_site',
        entityId: saved.id,
        detail: {
          valid: spatial.valid,
          areaKm2: spatial.areaKm2,
          projectedCrs: spatial.projectedCrs,
          boundaryFileName: safeFileName,
        },
      });
      res.json({ ok: true, site: saved, spatial });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'GIS validation failed.',
      });
    }
  });

  // Observations CRUD
  router.post('/pilots/:pilotId/observations', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = observationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid observation payload.', issues: parsed.error.issues });
      return;
    }
    const obs = repo.addObservation(pilot.id, parsed.data);
    res.status(201).json({ ok: true, observation: obs });
  });

  router.delete('/pilots/:pilotId/observations/:obsId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const removed = repo.deleteObservation(pilot.id, req.params.obsId);
    res.json({ ok: removed });
  });

  // Link read-only EcoSphere source reference
  router.post('/pilots/:pilotId/source-references', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = sourceRefSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid source reference.', issues: parsed.error.issues });
      return;
    }
    const ref = repo.addSourceReference(pilot.id, parsed.data);
    res.status(201).json({ ok: true, sourceReference: ref });
  });

  // Monitoring locations CRUD
  router.post('/pilots/:pilotId/locations', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = locationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid monitoring location.', issues: parsed.error.issues });
      return;
    }
    const loc = repo.addMonitoringLocation(pilot.id, parsed.data);
    res.status(201).json({ ok: true, location: loc });
  });

  router.delete('/pilots/:pilotId/locations/:locId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    res.json({ ok: repo.deleteMonitoringLocation(pilot.id, req.params.locId) });
  });

  // Monitoring requirements CRUD
  router.post('/pilots/:pilotId/monitoring-requirements', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = monitoringReqSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid monitoring requirement.', issues: parsed.error.issues });
      return;
    }
    const requirement = repo.addMonitoringRequirement(pilot.id, parsed.data);
    res.status(201).json({ ok: true, requirement });
  });

  router.delete('/pilots/:pilotId/monitoring-requirements/:reqId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    res.json({ ok: repo.deleteMonitoringRequirement(pilot.id, req.params.reqId) });
  });

  // Infrastructure inventory CRUD
  router.post('/pilots/:pilotId/infrastructure', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = infraSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid infrastructure item.', issues: parsed.error.issues });
      return;
    }
    const item = repo.addInfrastructure(pilot.id, parsed.data);
    res.status(201).json({ ok: true, item });
  });

  router.delete('/pilots/:pilotId/infrastructure/:itemId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    res.json({ ok: repo.deleteInfrastructure(pilot.id, req.params.itemId) });
  });

  // Budget profile & items
  router.put('/pilots/:pilotId/budget-profile', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = budgetProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid budget profile.', issues: parsed.error.issues });
      return;
    }
    const profile = repo.upsertBudgetProfile(pilot.id, parsed.data);
    res.json({ ok: true, budgetProfile: profile });
  });

  router.post('/pilots/:pilotId/budget-items', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const parsed = budgetItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid budget item.', issues: parsed.error.issues });
      return;
    }
    const item = repo.addBudgetItem(pilot.id, parsed.data);
    res.status(201).json({ ok: true, item });
  });

  router.delete('/pilots/:pilotId/budget-items/:itemId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilot = repo.getPilot(req.params.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    if (!canWritePilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    res.json({ ok: repo.deleteBudgetItem(pilot.id, req.params.itemId) });
  });

  // Generate Blueprint (persistent job + idempotency key + Python Jinja2/GeoPandas/planning pipeline)
  router.post('/pilots/:pilotId/generate', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const bundle = repo.getPilotBundle(req.params.pilotId);
    if (!bundle) {
      res.status(404).json({ ok: false, error: 'Pilot project not found.' });
      return;
    }
    if (!canWritePilot(principal, bundle.pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden: only owner, collaborators, or admins can generate blueprints.' });
      return;
    }

    const idempotencyKey =
      typeof req.headers['idempotency-key'] === 'string'
        ? req.headers['idempotency-key'].trim().slice(0, 120)
        : typeof req.body?.idempotencyKey === 'string'
          ? req.body.idempotencyKey.trim().slice(0, 120)
          : null;

    if (idempotencyKey) {
      const priorJob = repo.findJobByIdempotencyKey(bundle.pilot.id, idempotencyKey);
      if (priorJob && priorJob.status === 'COMPLETED' && priorJob.blueprintId && priorJob.resultingVersion) {
        const bp = repo.getBlueprintById(priorJob.blueprintId);
        const ver = bp ? repo.getVersion(bp.id, priorJob.resultingVersion) : null;
        if (bp && ver) {
          res.json({ ok: true, idempotentReplay: true, job: priorJob, blueprint: bp, version: ver });
          return;
        }
      }
      if (priorJob && priorJob.status === 'FAILED') {
        res.status(409).json({
          ok: false,
          error: 'A previous attempt with this idempotency key failed. Supply a new idempotency key to retry.',
          job: priorJob,
        });
        return;
      }
    }

    const nextVersion = (bundle.blueprint?.currentVersion || 0) + 1;
    const changeSummary =
      typeof req.body?.changeSummary === 'string' && req.body.changeSummary.trim()
        ? req.body.changeSummary.trim().slice(0, 500)
        : nextVersion === 1
          ? 'Initial blueprint generation'
          : `Regenerated v${nextVersion}`;
    const sectionOverrides =
      req.body?.sectionOverrides && typeof req.body.sectionOverrides === 'object'
        ? (req.body.sectionOverrides as Record<string, string>)
        : {};

    const job = repo.createJob({
      pilotId: bundle.pilot.id,
      idempotencyKey,
      requestedByUid: principal.uid,
    });

    try {
      const integration = getEcoSphereIntegrationSnapshot(db.db, principal);
      const pyPayload = buildPythonPayload(bundle, integration.unavailableModules, {
        blueprintVersion: nextVersion,
        blueprintStatus: 'GENERATED',
        authorName: principal.displayName || principal.email,
        changeSummary,
        sectionOverrides,
      });

      const genRes = await callF20Python<{
        ok: true;
        package: Record<string, unknown>;
        blueprintMarkdown: string;
        monitoringProtocolMarkdown: string;
        markdownSha256: string;
      }>({
        op: 'assess_and_generate',
        payload: pyPayload,
      });

      const meta = (genRes.package.meta || {}) as Record<string, unknown>;
      const committed = repo.commitBlueprintVersion({
        pilotId: bundle.pilot.id,
        title: bundle.pilot.title,
        templateVersion: String(meta.templateVersion || 'f20-template-v1.0'),
        generatorVersion: String(meta.generatorVersion || 'f20-py-1.0.0'),
        changeSummary,
        authorUid: principal.uid,
        authorName: principal.displayName || principal.email,
        packageJson: genRes.package,
        blueprintMarkdown: genRes.blueprintMarkdown,
        monitoringProtocolMarkdown: genRes.monitoringProtocolMarkdown,
        markdownSha256: genRes.markdownSha256,
        sectionOverrides,
        status: 'GENERATED',
      });

      // Automatically persist Markdown & Protocol exports with SHA-256 checksums
      const mdExport = repo.saveExportFile({
        pilotId: bundle.pilot.id,
        blueprintId: committed.blueprint.id,
        version: committed.version.version,
        exportType: 'BLUEPRINT_MD',
        fileName: `${bundle.pilot.id}-v${committed.version.version}-blueprint.md`,
        mimeType: 'text/markdown; charset=utf-8',
        content: Buffer.from(genRes.blueprintMarkdown, 'utf8'),
        createdByUid: principal.uid,
      });
      const protocolExport = repo.saveExportFile({
        pilotId: bundle.pilot.id,
        blueprintId: committed.blueprint.id,
        version: committed.version.version,
        exportType: 'PROTOCOL_MD',
        fileName: `${bundle.pilot.id}-v${committed.version.version}-monitoring-protocol.md`,
        mimeType: 'text/markdown; charset=utf-8',
        content: Buffer.from(genRes.monitoringProtocolMarkdown, 'utf8'),
        createdByUid: principal.uid,
      });

      repo.completeJob(job.id, committed.blueprint.id, committed.version.version);
      repo.logAudit({
        pilotId: bundle.pilot.id,
        actorUid: principal.uid,
        actorName: principal.displayName || principal.email,
        action: 'BLUEPRINT_GENERATED',
        entityType: 'blueprint_version',
        entityId: committed.version.id,
        detail: { version: committed.version.version, markdownSha256: genRes.markdownSha256 },
      });

      res.status(201).json({
        ok: true,
        job: repo.getJob(job.id),
        blueprint: committed.blueprint,
        version: committed.version,
        exports: [mdExport, protocolExport],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blueprint generation failed.';
      repo.failJob(job.id, msg);
      repo.logAudit({
        pilotId: bundle.pilot.id,
        actorUid: principal.uid,
        actorName: principal.displayName || principal.email,
        action: 'BLUEPRINT_GENERATION_FAILED',
        entityType: 'generation_job',
        entityId: job.id,
        detail: { error: msg },
      });
      res.status(500).json({ ok: false, error: msg, job: repo.getJob(job.id) });
    }
  });

  // List blueprints accessible to current user
  router.get('/blueprints', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const blueprints = repo.listBlueprintsForUser(principal.uid, isPrivileged(principal));
    res.json({ ok: true, blueprints });
  });

  // Get blueprint details + versions
  router.get('/blueprints/:blueprintId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const bp = repo.getBlueprintById(req.params.blueprintId);
    if (!bp) {
      res.status(404).json({ ok: false, error: 'Blueprint not found.' });
      return;
    }
    const pilot = repo.getPilot(bp.pilotId);
    if (!pilot || !canReadPilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const versions = repo.listVersions(bp.id);
    const exportsList = repo.listExportsForUser(principal.uid, isPrivileged(principal), bp.pilotId);
    res.json({ ok: true, blueprint: bp, pilot, versions, exports: exportsList });
  });

  // Review / approve blueprint for planning use (explicit human status update)
  router.post('/blueprints/:blueprintId/status', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const bp = repo.getBlueprintById(req.params.blueprintId);
    if (!bp) {
      res.status(404).json({ ok: false, error: 'Blueprint not found.' });
      return;
    }
    const pilot = repo.getPilot(bp.pilotId);
    if (!pilot) {
      res.status(404).json({ ok: false, error: 'Pilot not found.' });
      return;
    }
    const status = String(req.body?.status || '') as
      | 'IN_REVIEW'
      | 'APPROVED_FOR_PLANNING'
      | 'ARCHIVED'
      | 'DRAFT';
    if (!['IN_REVIEW', 'APPROVED_FOR_PLANNING', 'ARCHIVED', 'DRAFT'].includes(status)) {
      res.status(400).json({ ok: false, error: 'Invalid status value.' });
      return;
    }

    if (status === 'APPROVED_FOR_PLANNING') {
      if (!isPrivileged(principal) && pilot.ownerUid !== principal.uid) {
        res.status(403).json({ ok: false, error: 'Only reviewers, admins, or the pilot owner may approve for planning use.' });
        return;
      }
    } else if (!canWritePilot(principal, pilot) && !isPrivileged(principal)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }

    const updated = repo.updateBlueprintStatus(bp.id, status, {
      uid: principal.uid,
      name: principal.displayName || principal.email,
    });
    repo.logAudit({
      pilotId: pilot.id,
      actorUid: principal.uid,
      actorName: principal.displayName || principal.email,
      action: `BLUEPRINT_STATUS_${status}`,
      entityType: 'blueprint',
      entityId: bp.id,
    });
    res.json({ ok: true, blueprint: updated });
  });

  // Render & save real ReportLab PDF export for a blueprint version
  router.post('/blueprints/:blueprintId/export/pdf', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const bp = repo.getBlueprintById(req.params.blueprintId);
    if (!bp) {
      res.status(404).json({ ok: false, error: 'Blueprint not found.' });
      return;
    }
    const pilot = repo.getPilot(bp.pilotId);
    if (!pilot || !canReadPilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const versionNum = Number(req.body?.version || bp.currentVersion);
    const ver = repo.getVersion(bp.id, versionNum);
    if (!ver) {
      res.status(404).json({ ok: false, error: `Blueprint version v${versionNum} not found.` });
      return;
    }

    try {
      const pdfRes = await callF20Python<{
        ok: true;
        pdfBase64: string;
        sizeBytes: number;
        sha256: string;
      }>({
        op: 'render_pdf',
        package: ver.packageJson,
      });

      const pdfBuffer = Buffer.from(pdfRes.pdfBase64, 'base64');
      const exp = repo.saveExportFile({
        pilotId: pilot.id,
        blueprintId: bp.id,
        version: ver.version,
        exportType: 'BLUEPRINT_PDF',
        fileName: `${pilot.id}-v${ver.version}-blueprint.pdf`,
        mimeType: 'application/pdf',
        content: pdfBuffer,
        createdByUid: principal.uid,
      });
      repo.logAudit({
        pilotId: pilot.id,
        actorUid: principal.uid,
        actorName: principal.displayName || principal.email,
        action: 'EXPORT_PDF_CREATED',
        entityType: 'document_export',
        entityId: exp.id,
        detail: { version: ver.version, sizeBytes: exp.sizeBytes, sha256: exp.sha256 },
      });
      res.status(201).json({ ok: true, export: exp });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'PDF generation failed.',
      });
    }
  });

  // List exports accessible to current user
  router.get('/exports', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const pilotId = typeof req.query.pilotId === 'string' ? req.query.pilotId : undefined;
    const exportsList = repo.listExportsForUser(principal.uid, isPrivileged(principal), pilotId);
    res.json({ ok: true, exports: exportsList });
  });

  // Safe authenticated export download with path-confinement, ownership check, nosniff & attachment headers
  router.get('/exports/:exportId/download', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const exp = repo.getExport(req.params.exportId);
    if (!exp) {
      res.status(404).json({ ok: false, error: 'Export not found.' });
      return;
    }
    const pilot = repo.getPilot(exp.pilotId);
    if (!pilot || !canReadPilot(principal, pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden: you do not have permission to download this export.' });
      return;
    }
    const allowedRoot = path.resolve(repo.exportsDir);
    const resolvedTarget = path.resolve(exp.storagePath);
    if (!resolvedTarget.startsWith(allowedRoot + path.sep) || !fs.existsSync(resolvedTarget)) {
      res.status(404).json({ ok: false, error: 'Stored export file missing or unavailable.' });
      return;
    }
    res.setHeader('Content-Type', exp.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const safeExportName = exp.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeExportName}"`);
    res.setHeader('X-EcoSphere-SHA256', exp.sha256);
    res.sendFile(resolvedTarget);
  });

  // Self-Replication Engine: clone into independent target pilot, recalculate, compare, never mutate source!
  router.post('/blueprints/:blueprintId/replicate', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const srcBp = repo.getBlueprintById(req.params.blueprintId);
    if (!srcBp) {
      res.status(404).json({ ok: false, error: 'Source blueprint not found.' });
      return;
    }
    const srcBundle = repo.getPilotBundle(srcBp.pilotId);
    if (!srcBundle || !canReadPilot(principal, srcBundle.pilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden: cannot read source blueprint.' });
      return;
    }

    const parsed = replicateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid replication payload.', issues: parsed.error.issues });
      return;
    }
    const d = parsed.data;
    const srcVerNum = d.sourceVersion || srcBp.currentVersion;
    const srcVer = repo.getVersion(srcBp.id, srcVerNum);
    if (!srcVer) {
      res.status(404).json({ ok: false, error: `Source blueprint version v${srcVerNum} not found.` });
      return;
    }

    // Create independent target pilot project (source remains untouched!)
    const targetPilot = repo.createPilot({
      ownerUid: principal.uid,
      ownerName: principal.displayName || principal.email,
      organization: d.targetOrganization ?? srcBundle.pilot.organization,
      title: d.targetTitle,
      description: `Replicated from ${srcBundle.pilot.title} (v${srcVer.version}) — independently localized for ${d.targetSiteName}.`,
      environmentalDomain: srcBundle.pilot.environmentalDomain,
      objectives: [...srcBundle.pilot.objectives],
      researchQuestions: [...srcBundle.pilot.researchQuestions],
      intendedOutcomes: [...srcBundle.pilot.intendedOutcomes],
      deploymentScope: srcBundle.pilot.deploymentScope,
      monitoringDurationMonths: srcBundle.pilot.monitoringDurationMonths,
      visibility: 'PRIVATE',
      sourcePilotId: srcBundle.pilot.id,
    });

    // Save target site profile
    repo.upsertSite(targetPilot.id, {
      siteName: d.targetSiteName,
      country: d.targetCountry,
      region: d.targetRegion,
      district: '',
      locality: '',
      description: `Target replication site for ${d.targetTitle}`,
      siteCategory: d.targetSiteCategory || srcBundle.site?.siteCategory || 'RIVER',
      environmentalDomain: srcBundle.pilot.environmentalDomain,
      ownerInstitution: d.targetOrganization ?? srcBundle.pilot.organization,
      accessConditions: '',
      collectionDate: null,
      latitude: d.targetLatitude ?? null,
      longitude: d.targetLongitude ?? null,
      sourceCrs: null,
      boundaryGeoJson: d.targetBoundaryGeoJson || null,
      spatialSummary: null,
      boundaryFileName: null,
      boundarySha256: null,
    });

    // Populate independent target observations (never copy source measurements blindly!)
    for (const obs of d.targetObservations) {
      repo.addObservation(targetPilot.id, obs);
    }

    // Reuse monitoring requirement templates (editable independently in target)
    const reqList = d.targetMonitoringRequirements ?? srcBundle.monitoringRequirements;
    for (const r of reqList) {
      repo.addMonitoringRequirement(targetPilot.id, {
        parameterId: r.parameterId || '',
        parameterName: r.parameterName,
        domain: r.domain || 'water',
        unit: r.unit || '',
        objective: r.objective || '',
        measurementMethod: r.measurementMethod || '',
        samplingMethod: r.samplingMethod || '',
        frequencyPerMonth: r.frequencyPerMonth ?? null,
        frequencyLabel: r.frequencyLabel || '',
        locationIds: [],
        instrumentCategory: r.instrumentCategory || '',
        requiresLab: Boolean(r.requiresLab),
        qaQcNotes: r.qaQcNotes || '',
        responsibleRole: r.responsibleRole || 'Monitoring Coordinator',
        methodReferenceStatus: r.methodReferenceStatus || 'EXPERT_CONFIRMATION_REQUIRED',
        methodReference: r.methodReference || '',
      });
    }

    // Target infrastructure (only copy explicitly supplied items, never assume source equipment exists at target!)
    if (d.targetInfrastructure) {
      for (const inf of d.targetInfrastructure) {
        repo.addInfrastructure(targetPilot.id, inf);
      }
    }

    // Target budget profile & items (explicitly preserve currency independence)
    const targetCurrency = (d.targetCurrency || srcBundle.budgetProfile.currency).toUpperCase();
    repo.upsertBudgetProfile(targetPilot.id, {
      currency: targetCurrency,
      totalAvailableBudget: d.targetAvailableBudget ?? null,
      fundingSource: '',
      budgetPeriodMonths: srcBundle.budgetProfile.budgetPeriodMonths,
      contingencyPercent: srcBundle.budgetProfile.contingencyPercent,
      taxPercent: srcBundle.budgetProfile.taxPercent,
      exchangeRates: {},
    });
    if (d.targetBudgetItems) {
      for (const bi of d.targetBudgetItems) {
        repo.addBudgetItem(targetPilot.id, bi);
      }
    }

    const targetBundle = repo.getPilotBundle(targetPilot.id)!;
    try {
      const integration = getEcoSphereIntegrationSnapshot(db.db, principal);
      const sourcePayload = buildPythonPayload(srcBundle, integration.unavailableModules, {
        blueprintVersion: srcVer.version,
        blueprintStatus: srcVer.status,
        authorName: srcVer.authorName,
        changeSummary: srcVer.changeSummary,
      });
      const targetPayload = buildPythonPayload(targetBundle, integration.unavailableModules, {
        blueprintVersion: 1,
        blueprintStatus: 'GENERATED',
        authorName: principal.displayName || principal.email,
        changeSummary: `Replicated from ${srcBundle.pilot.title} v${srcVer.version}`,
      });

      const cmpRes = await callF20Python<{
        ok: true;
        comparison: Record<string, unknown>;
        comparisonMarkdown: string;
        checklistMarkdown: string;
        targetPackage: Record<string, unknown>;
        targetBlueprintMarkdown: string;
        targetProtocolMarkdown: string;
      }>({
        op: 'compare_replication',
        sourcePayload,
        targetPayload,
      });

      const tgtSpatial = (cmpRes.targetPackage.spatial || {}) as Record<string, unknown>;
      repo.upsertSite(targetPilot.id, {
        ...targetBundle.site!,
        spatialSummary: tgtSpatial,
        boundaryGeoJson:
          (tgtSpatial.normalizedGeoJson as Record<string, unknown> | undefined) || targetBundle.site!.boundaryGeoJson,
      });

      const tgtMeta = (cmpRes.targetPackage.meta || {}) as Record<string, unknown>;
      const mdSha = crypto.createHash('sha256').update(cmpRes.targetBlueprintMarkdown, 'utf8').digest('hex');
      const tgtCommitted = repo.commitBlueprintVersion({
        pilotId: targetPilot.id,
        title: targetPilot.title,
        templateVersion: String(tgtMeta.templateVersion || 'f20-template-v1.0'),
        generatorVersion: String(tgtMeta.generatorVersion || 'f20-py-1.0.0'),
        changeSummary: `Replicated from ${srcBundle.pilot.title} v${srcVer.version}`,
        authorUid: principal.uid,
        authorName: principal.displayName || principal.email,
        packageJson: cmpRes.targetPackage,
        blueprintMarkdown: cmpRes.targetBlueprintMarkdown,
        monitoringProtocolMarkdown: cmpRes.targetProtocolMarkdown,
        markdownSha256: mdSha,
        status: 'GENERATED',
      });

      const rawChecklist = Array.isArray(cmpRes.comparison.checklist)
        ? (cmpRes.comparison.checklist as Array<Record<string, unknown>>)
        : [];
      const now = new Date().toISOString();
      const checklistItems = rawChecklist.map((c, idx) => ({
        id: `chk-${idx + 1}`,
        category: String(c.category || 'General'),
        item: String(c.item || ''),
        responsibleRole: String(c.responsibleRole || 'Project Coordinator'),
        evidenceRequired: String(c.evidenceRequired || ''),
        status: 'PENDING' as const,
        updatedAt: now,
      }));

      const rep = repo.createReplication({
        sourcePilotId: srcBundle.pilot.id,
        sourceBlueprintId: srcBp.id,
        sourceBlueprintVersion: srcVer.version,
        targetPilotId: targetPilot.id,
        targetBlueprintId: tgtCommitted.blueprint.id,
        compatibilityVerdict: String(cmpRes.comparison.compatibilityVerdict || 'INSUFFICIENT DATA FOR RELIABLE COMPARISON'),
        comparisonJson: cmpRes.comparison,
        comparisonMarkdown: cmpRes.comparisonMarkdown,
        checklistMarkdown: cmpRes.checklistMarkdown,
        checklistItems,
        createdByUid: principal.uid,
      });

      repo.saveExportFile({
        pilotId: targetPilot.id,
        blueprintId: tgtCommitted.blueprint.id,
        version: 1,
        exportType: 'REPLICATION_MD',
        fileName: `${rep.id}-comparison.md`,
        mimeType: 'text/markdown; charset=utf-8',
        content: Buffer.from(cmpRes.comparisonMarkdown, 'utf8'),
        createdByUid: principal.uid,
      });
      repo.saveExportFile({
        pilotId: targetPilot.id,
        blueprintId: tgtCommitted.blueprint.id,
        version: 1,
        exportType: 'CHECKLIST_MD',
        fileName: `${rep.id}-checklist.md`,
        mimeType: 'text/markdown; charset=utf-8',
        content: Buffer.from(cmpRes.checklistMarkdown, 'utf8'),
        createdByUid: principal.uid,
      });

      repo.logAudit({
        pilotId: targetPilot.id,
        actorUid: principal.uid,
        actorName: principal.displayName || principal.email,
        action: 'REPLICATION_CREATED',
        entityType: 'replication_project',
        entityId: rep.id,
        detail: {
          sourcePilotId: srcBundle.pilot.id,
          sourceBlueprintVersion: srcVer.version,
          verdict: rep.compatibilityVerdict,
        },
      });

      res.status(201).json({
        ok: true,
        replication: rep,
        targetPilot,
        targetBlueprint: tgtCommitted.blueprint,
        targetVersion: tgtCommitted.version,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Replication engine failed.',
      });
    }
  });

  // List replications
  router.get('/replications', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const replications = repo.listReplicationsForUser(principal.uid, isPrivileged(principal));
    res.json({ ok: true, replications });
  });

  // Update replication checklist item status
  router.patch('/replications/:replicationId/checklist/:itemId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    const principal = getPrincipal(req);
    const rep = repo.getReplication(req.params.replicationId);
    if (!rep) {
      res.status(404).json({ ok: false, error: 'Replication project not found.' });
      return;
    }
    const targetPilot = repo.getPilot(rep.targetPilotId);
    if (!targetPilot || !canWritePilot(principal, targetPilot)) {
      res.status(403).json({ ok: false, error: 'Forbidden.' });
      return;
    }
    const status = String(req.body?.status || '');
    if (!['PENDING', 'IN_PROGRESS', 'COMPLETE', 'NOT_APPLICABLE'].includes(status)) {
      res.status(400).json({ ok: false, error: 'Invalid checklist status.' });
      return;
    }
    const updated = repo.updateChecklistItemStatus(
      rep.id,
      req.params.itemId,
      status as 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'NOT_APPLICABLE',
    );
    res.json({ ok: true, replication: updated });
  });

  return router;
}
