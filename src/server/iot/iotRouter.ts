import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import type { EnvironmentalDeviceRecord } from '../types';
import {
  computeFleetSummaryCounts,
  computeIngestionSummary,
  computeOfflineMessage,
  formatMeasurementsCsv,
  getDisplayStatus,
  validateDeviceConfigPatch,
  validateStationInput,
} from './iotEngine';
import { IotRepository } from './iotRepository';
import { IOT_COPY } from './iotTypes';

function getPrimaryRole(roles: string[]): string {
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('researcher')) return 'researcher';
  if (roles.includes('reviewer')) return 'reviewer';
  return 'member';
}

function canViewRestricted(
  device: EnvironmentalDeviceRecord,
  principal: Request['principal'] | undefined,
): boolean {
  if (device.privacyMode !== 'restricted_organization') return true;
  if (!principal) return false;
  if (principal.uid === device.ownerUid) return true;
  return principal.roles.includes('admin') || principal.roles.includes('researcher');
}

export function createIotExtensionsRouter(
  db: BackendDatabase,
  auth: ReturnType<typeof createAuthMiddleware>,
): Router {
  const router = Router();
  const repo = new IotRepository(db);
  const requireVerified = [auth.authenticate, auth.requireVerifiedEmail];

  const optionalAuth = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next();
      return;
    }
    auth.authenticate(req, res, next);
  };

  // Summary strip counts (Physical connected, Physical not connected, Simulated counted separately)
  router.get('/summary', optionalAuth, (_req: Request, res: Response) => {
    const devices = db.listDevices();
    const stations = repo.listStations();
    res.json({
      ok: true,
      counts: computeFleetSummaryCounts(devices, stations.length),
      copy: IOT_COPY,
    });
  });

  // --------------------------------------------------------------------------
  // Monitoring Stations Registry (/api/v1/monitoring/stations)
  // --------------------------------------------------------------------------
  router.get('/stations', optionalAuth, (req: Request, res: Response) => {
    const region = typeof req.query.region === 'string' ? req.query.region.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const principal = req.principal;
    const isPrivileged = Boolean(
      principal && (principal.roles.includes('admin') || principal.roles.includes('researcher')),
    );

    const stations = repo.listStations().filter((s) => {
      if (s.privacyMode === 'restricted_organization' && !isPrivileged) return false;
      if (region && !s.region.toLowerCase().includes(region)) return false;
      if (status && s.status !== status) return false;
      return true;
    });

    const regions = Array.from(new Set(stations.map((s) => s.region))).sort();
    res.json({ ok: true, stations, regions, total: stations.length });
  });

  router.post(
    '/stations',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const check = validateStationInput((req.body ?? {}) as Record<string, unknown>);
      if (!check.valid || !check.normalized) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_STATION', message: check.errors[0], details: check.errors },
        });
        return;
      }
      if (repo.getStationByCode(check.normalized.code)) {
        res.status(409).json({
          ok: false,
          error: { code: 'STATION_CODE_EXISTS', message: `Station code "${check.normalized.code}" already exists.` },
        });
        return;
      }
      const station = repo.createStation(check.normalized, req.principal!.uid);
      db.appendAuditEvent({
        id: `aud-${crypto.randomUUID().slice(0, 10)}`,
        actorUid: req.principal!.uid,
        actorDisplay: req.principal!.displayName,
        action: 'STATION_CREATED',
        targetType: 'station',
        targetId: station.id,
        reason: `Created monitoring station "${station.name}" (${station.code}).`,
        metadata: { region: station.region, status: station.status },
        createdAt: new Date().toISOString(),
      });
      res.status(201).json({ ok: true, station });
    },
  );

  router.patch(
    '/stations/:stationId',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const existing = repo.getStationById(req.params.stationId);
      if (!existing) {
        res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Station not found.' } });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const merged = {
        name: body.name ?? existing.name,
        code: body.code ?? existing.code,
        region: body.region ?? existing.region,
        lat: body.lat ?? existing.lat,
        lng: body.lng ?? existing.lng,
        precisionM: body.precisionM ?? existing.precisionM,
        privacyMode: body.privacyMode ?? existing.privacyMode,
        organization: body.organization ?? existing.organization,
        description: body.description ?? existing.description,
        status: body.status ?? existing.status,
      };
      const check = validateStationInput(merged);
      if (!check.valid || !check.normalized) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_STATION', message: check.errors[0], details: check.errors },
        });
        return;
      }
      const conflict = repo.getStationByCode(check.normalized.code);
      if (conflict && conflict.id !== existing.id) {
        res.status(409).json({
          ok: false,
          error: { code: 'STATION_CODE_EXISTS', message: `Station code "${check.normalized.code}" already exists.` },
        });
        return;
      }
      const updated = repo.updateStation(existing.id, check.normalized);
      res.json({ ok: true, station: updated });
    },
  );

  // --------------------------------------------------------------------------
  // Device Configuration, Ingestion Summary, History, Maintenance, Retire & Export
  // --------------------------------------------------------------------------
  router.patch(
    '/devices/:deviceId',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const device = db.getDevice(req.params.deviceId);
      if (!device) {
        res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
        return;
      }
      const check = validateDeviceConfigPatch((req.body ?? {}) as Record<string, unknown>);
      if (!check.valid || !check.patch) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_CONFIG', message: check.errors[0], details: check.errors },
        });
        return;
      }

      let resolvedStationName = device.stationName ?? null;
      if (check.patch.stationId !== undefined) {
        if (check.patch.stationId === null) {
          resolvedStationName = null;
        } else {
          const stn = repo.getStationById(check.patch.stationId);
          if (!stn) {
            res.status(400).json({
              ok: false,
              error: { code: 'STATION_NOT_FOUND', message: `Station "${check.patch.stationId}" does not exist.` },
            });
            return;
          }
          resolvedStationName = stn.name;
        }
      }

      const nowIso = new Date().toISOString();
      const updated: EnvironmentalDeviceRecord = {
        ...device,
        ...check.patch,
        stationName: resolvedStationName,
        updatedAt: nowIso,
      };

      db.runTransaction(() => {
        db.saveDevice(updated);
        repo.recordLifecycleEvent(
          {
            deviceId: updated.deviceId,
            eventType: 'CONFIG_UPDATED',
            actorUid: req.principal!.uid,
            actorDisplay: req.principal!.displayName,
            summary: `Updated configuration (${Object.keys(check.patch!).join(', ')})`,
            details: check.patch as Record<string, unknown>,
            occurredAt: nowIso,
          },
          { insideTransaction: true, actorRole: getPrimaryRole(req.principal!.roles) },
        );
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: req.principal!.uid,
          actorDisplay: req.principal!.displayName,
          action: 'DEVICE_CONFIG_UPDATED',
          targetType: 'device',
          targetId: updated.deviceId,
          reason: 'Administrator updated device ingestion/mapping configuration.',
          metadata: check.patch as Record<string, unknown>,
          createdAt: nowIso,
        });
      });

      res.json({
        ok: true,
        device: updated,
        message: IOT_COPY.configSavedServer,
      });
    },
  );

  // Soft-delete / Retire device (preserves historical measurements permanently!)
  router.delete(
    '/devices/:deviceId',
    ...requireVerified,
    auth.requireRoles(['admin']),
    (req: Request, res: Response) => {
      const device = db.getDevice(req.params.deviceId);
      if (!device) {
        res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
        return;
      }
      const nowIso = new Date().toISOString();
      const reason = String((req.body as Record<string, unknown> | undefined)?.reason || req.query.reason || 'Administrator retired device; historical measurements retained.');
      let retired: EnvironmentalDeviceRecord | null = null;

      db.runTransaction(() => {
        const disabled = db.revokeDeviceCredential(device.deviceId);
        retired = {
          ...(disabled ?? device),
          operationalStatus: 'DISABLED',
          retiredAt: nowIso,
          updatedAt: nowIso,
        };
        db.saveDevice(retired);
        repo.recordLifecycleEvent(
          {
            deviceId: device.deviceId,
            eventType: 'RETIRED',
            actorUid: req.principal!.uid,
            actorDisplay: req.principal!.displayName,
            summary: `Device retired (historical records preserved): ${reason}`,
            details: { reason },
            occurredAt: nowIso,
          },
          { insideTransaction: true, actorRole: getPrimaryRole(req.principal!.roles) },
        );
        db.appendAuditEvent({
          id: `aud-${crypto.randomUUID().slice(0, 10)}`,
          actorUid: req.principal!.uid,
          actorDisplay: req.principal!.displayName,
          action: 'DEVICE_RETIRED',
          targetType: 'device',
          targetId: device.deviceId,
          reason,
          metadata: { historicalRecordsRetained: true },
          createdAt: nowIso,
        });
      });

      res.json({ ok: true, device: retired, historicalRecordsRetained: true });
    },
  );

  router.get('/devices/:deviceId/ingestion', optionalAuth, (req: Request, res: Response) => {
    const device = db.getDevice(req.params.deviceId);
    if (!device) {
      res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
      return;
    }
    if (!canViewRestricted(device, req.principal)) {
      res.status(403).json({ ok: false, error: { code: 'RESTRICTED_DEVICE', message: 'Restricted device.' } });
      return;
    }
    const measurements = db.listMeasurements({ deviceId: device.deviceId, limit: 250 });
    const deadLetters = db.listDeadLettersForDevice(device.deviceId, 100);
    const ingestion = computeIngestionSummary(device.deviceId, measurements, deadLetters);
    res.json({
      ok: true,
      displayStatus: getDisplayStatus(device),
      offlineMessage: computeOfflineMessage(device),
      ingestion,
    });
  });

  router.get('/devices/:deviceId/history', optionalAuth, (req: Request, res: Response) => {
    const device = db.getDevice(req.params.deviceId);
    if (!device) {
      res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
      return;
    }
    if (!canViewRestricted(device, req.principal)) {
      res.status(403).json({ ok: false, error: { code: 'RESTRICTED_DEVICE', message: 'Restricted device.' } });
      return;
    }
    const events = repo.listLifecycleEvents(device.deviceId, 150);
    const calibrations = db.listCalibrationRecords(device.deviceId);
    res.json({ ok: true, events, calibrations });
  });

  router.post(
    '/devices/:deviceId/maintenance',
    ...requireVerified,
    auth.requireRoles(['admin', 'researcher']),
    (req: Request, res: Response) => {
      const device = db.getDevice(req.params.deviceId);
      if (!device) {
        res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const summary = typeof body.summary === 'string' ? body.summary.trim() : '';
      if (summary.length < 4) {
        res.status(400).json({
          ok: false,
          error: { code: 'INVALID_MAINTENANCE', message: 'Maintenance summary must be at least 4 characters.' },
        });
        return;
      }
      const event = repo.recordLifecycleEvent(
        {
          deviceId: device.deviceId,
          eventType: 'MAINTENANCE',
          actorUid: req.principal!.uid,
          actorDisplay: req.principal!.displayName,
          summary,
          details: {
            workType: typeof body.workType === 'string' ? body.workType.trim() : 'Routine inspection',
            firmwareAfter: typeof body.firmwareAfter === 'string' ? body.firmwareAfter.trim() : null,
            notes: typeof body.notes === 'string' ? body.notes.trim() : '',
          },
          occurredAt: typeof body.occurredAt === 'string' && !Number.isNaN(Date.parse(body.occurredAt))
            ? new Date(body.occurredAt).toISOString()
            : new Date().toISOString(),
        },
        { actorRole: getPrimaryRole(req.principal!.roles) },
      );
      res.status(201).json({ ok: true, event });
    },
  );

  router.get('/devices/:deviceId/export', optionalAuth, (req: Request, res: Response) => {
    const device = db.getDevice(req.params.deviceId);
    if (!device) {
      res.status(404).json({ ok: false, error: { code: 'DEVICE_NOT_FOUND', message: 'Device not found.' } });
      return;
    }
    if (!canViewRestricted(device, req.principal)) {
      res.status(403).json({ ok: false, error: { code: 'RESTRICTED_DEVICE', message: 'Restricted device.' } });
      return;
    }
    const format = String(req.query.format ?? 'csv').toLowerCase();
    const measurements = db.listMeasurements({ deviceId: device.deviceId, limit: 1000 });
    const exportedAt = new Date().toISOString();

    if (format === 'json') {
      const payload = JSON.stringify(
        {
          schema: 'ecosphere.iot.telemetry.v1',
          exportedAt,
          device: {
            deviceId: device.deviceId,
            deviceName: device.deviceName,
            deviceType: device.deviceType,
            mode: device.mode ?? 'PHYSICAL',
            stationId: device.stationId ?? null,
            protocol: device.protocol,
            calibrationStatus: device.calibrationStatus,
            operationalStatus: getDisplayStatus(device),
            credentialNote: IOT_COPY.credentialServerNote,
          },
          limitations:
            device.mode === 'SIMULATED'
              ? IOT_COPY.simulatorBanner
              : 'Raw measurements preserve explicit nulls as UNAVAILABLE and include QA/QC flags.',
          count: measurements.length,
          measurements,
        },
        null,
        2,
      );
      const sha = crypto.createHash('sha256').update(payload).digest('hex');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="ecosphere-device-${device.deviceId}.json"`);
      res.setHeader('X-Artifact-SHA256', sha);
      res.send(payload);
      return;
    }

    const csv = formatMeasurementsCsv(device, measurements);
    const sha = crypto.createHash('sha256').update(csv).digest('hex');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ecosphere-device-${device.deviceId}.csv"`);
    res.setHeader('X-Artifact-SHA256', sha);
    res.send(csv);
  });

  return router;
}
