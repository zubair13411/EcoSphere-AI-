import { Router, type Request, type Response } from 'express';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import { TreeRepository, haversineDistanceMeters } from './treeRepository';

export function createTreeRouter(db: BackendDatabase, auth: ReturnType<typeof createAuthMiddleware>): Router {
  const router = Router();
  const repo = new TreeRepository(db.db);

  // GET summary stats
  router.get('/summary', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const stats = repo.getSummaryStats();
      res.json({ ok: true, stats });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch tree summary' });
    }
  });

  // GET all trees with filters
  router.get('/', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const { species, campaign, condition, planter, search } = req.query;
      const trees = repo.getAllTrees({
        species: species ? String(species) : undefined,
        campaign: campaign ? String(campaign) : undefined,
        condition: condition ? (String(condition) as any) : undefined,
        planter: planter ? String(planter) : undefined,
        search: search ? String(search) : undefined,
      });
      res.json({ ok: true, trees });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to list trees' });
    }
  });

  // POST create tree (with duplicate check within 15m)
  router.post('/', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const {
        commonName,
        scientificName,
        identificationConfidence,
        physicalTag,
        plantingDate,
        plantingCampaign,
        planterDisplay,
        latitude,
        longitude,
        siteNote,
        condition,
        provenance,
        photoUrl,
        allowDuplicateOverride,
      } = req.body;

      if (!commonName || latitude === undefined || longitude === undefined || !plantingDate) {
        res.status(400).json({
          ok: false,
          error: 'Missing required fields: commonName, latitude, longitude, plantingDate',
        });
        return;
      }

      // Check duplicates within 15 meters
      if (!allowDuplicateOverride) {
        const nearby = repo.findNearbyTrees(Number(latitude), Number(longitude), 15);
        if (nearby.length > 0) {
          res.status(409).json({
            ok: false,
            error: 'POTENTIAL_DUPLICATE_TREE',
            message: `Another tree record (${nearby[0].systemId} - ${nearby[0].commonName}) exists within 15 meters.`,
            nearbyTrees: nearby,
          });
          return;
        }
      }

      const tree = repo.createTree({
        commonName: String(commonName),
        scientificName: String(scientificName || 'Unidentified'),
        identificationConfidence: identificationConfidence || 'Probable',
        physicalTag: physicalTag ? String(physicalTag) : null,
        plantingDate: String(plantingDate),
        plantingCampaign: plantingCampaign ? String(plantingCampaign) : null,
        planterDisplay: String(planterDisplay || principal?.displayName || principal?.email || 'Community Member'),
        ownerUid: principal?.uid || 'anonymous',
        latitude: Number(latitude),
        longitude: Number(longitude),
        siteNote: String(siteNote || ''),
        condition: condition || 'Healthy-looking',
        provenance: provenance || 'COMMUNITY-REPORTED',
        photoUrl: photoUrl ? String(photoUrl) : null,
      });

      res.status(201).json({ ok: true, tree });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to create tree record' });
    }
  });

  // GET tree detail with observations & maintenance
  router.get('/:treeId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const detail = repo.getTreeById(req.params.treeId);
      if (!detail) {
        res.status(404).json({ ok: false, error: 'Tree record not found' });
        return;
      }
      res.json({ ok: true, ...detail });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch tree detail' });
    }
  });

  // POST observation
  router.post('/:treeId/observations', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { observationDate, condition, heightM, stemDiameterCm, notes, photoUrl } = req.body;

      if (!observationDate || !condition) {
        res.status(400).json({ ok: false, error: 'observationDate and condition are required' });
        return;
      }

      const observation = repo.addObservation(req.params.treeId, principal?.uid || 'anonymous', {
        observationDate: String(observationDate),
        condition,
        heightM: heightM !== undefined && heightM !== null ? Number(heightM) : null,
        stemDiameterCm: stemDiameterCm !== undefined && stemDiameterCm !== null ? Number(stemDiameterCm) : null,
        notes: String(notes || ''),
        photoUrl: photoUrl ? String(photoUrl) : null,
      });

      res.status(201).json({ ok: true, observation });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to add observation' });
    }
  });

  // POST maintenance
  router.post('/:treeId/maintenance', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { maintenanceDate, activity, notes } = req.body;

      if (!maintenanceDate || !activity) {
        res.status(400).json({ ok: false, error: 'maintenanceDate and activity are required' });
        return;
      }

      const maintenance = repo.addMaintenance(req.params.treeId, principal?.uid || 'anonymous', {
        maintenanceDate: String(maintenanceDate),
        activity,
        notes: String(notes || ''),
      });

      res.status(201).json({ ok: true, maintenance });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to add maintenance record' });
    }
  });

  // POST merge duplicate (Admin only)
  router.post('/:treeId/merge', auth.authenticate, auth.requireVerifiedEmail, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { duplicateTreeId } = req.body;
      if (!duplicateTreeId) {
        res.status(400).json({ ok: false, error: 'duplicateTreeId is required' });
        return;
      }

      const success = repo.mergeOrArchiveDuplicate(req.params.treeId, String(duplicateTreeId), principal?.uid || 'admin');
      if (!success) {
        res.status(404).json({ ok: false, error: 'One or both tree records not found' });
        return;
      }

      res.json({ ok: true, message: 'Tree records merged successfully' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to merge trees' });
    }
  });

  return router;
}
