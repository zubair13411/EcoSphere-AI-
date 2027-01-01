import { Router, type Request, type Response } from 'express';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import { WasteRepository } from './wasteRepository';
import { classifyWasteText, classifyWasteImage, WasteImageAnalysisError } from './wasteEngine';
import type { WasteCategory, CollectionStatus } from './wasteTypes';

export function createWasteRouter(db: BackendDatabase, auth: ReturnType<typeof createAuthMiddleware>): Router {
  const router = Router();
  const repo = new WasteRepository(db.db);

  // Guidance rules (public or authenticated)
  router.get('/guidance', (req: Request, res: Response) => {
    try {
      const category = req.query.category as WasteCategory | undefined;
      if (category) {
        const rule = repo.getGuidanceRuleByCategory(category);
        if (!rule) {
          res.status(404).json({ ok: false, error: `Guidance rule not found for category: ${category}` });
          return;
        }
        res.json({ ok: true, rule });
        return;
      }

      const rules = repo.getGuidanceRules();
      res.json({ ok: true, rules });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch guidance rules' });
    }
  });

  router.get('/guidance/:category', (req: Request, res: Response) => {
    try {
      const category = req.params.category as WasteCategory;
      const rule = repo.getGuidanceRuleByCategory(category);
      if (!rule) {
        res.status(404).json({ ok: false, error: `Guidance rule not found for category: ${category}` });
        return;
      }
      res.json({ ok: true, rule });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch guidance rule' });
    }
  });

  // Classify text with deterministic rules or a real server-side vision model.
  router.post('/identify', auth.authenticate, auth.requireVerifiedEmail, async (req: Request, res: Response) => {
    try {
      const { text, isPhotoUpload, photoBase64, photoMimeType } = req.body ?? {};

      if (isPhotoUpload) {
        if (typeof photoBase64 !== 'string' || typeof photoMimeType !== 'string') {
          res.status(400).json({
            ok: false,
            error: { code: 'IMAGE_REQUIRED', message: 'Upload a JPEG, PNG, or WEBP image to start visual analysis.' },
          });
          return;
        }
        const result = await classifyWasteImage({ imageBase64: photoBase64, mimeType: photoMimeType });
        res.json({ ok: true, result });
        return;
      }

      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({
          ok: false,
          error: { code: 'ITEM_DESCRIPTION_REQUIRED', message: 'Enter an item name or upload a photo to classify it.' },
        });
        return;
      }

      res.json({ ok: true, result: classifyWasteText(text) });
    } catch (err: unknown) {
      if (err instanceof WasteImageAnalysisError) {
        console.warn(JSON.stringify({
          event: 'waste_image_analysis_failed',
          code: err.code,
          model: err.diagnostics.model,
          attempts: err.diagnostics.attempts,
          providerStatus: err.diagnostics.providerStatus,
          providerCode: err.diagnostics.providerCode,
        }));
        res.status(err.httpStatus).json({
          ok: false,
          error: {
            code: err.code,
            message: err.message,
            retryable: [
              'GEMINI_TIMEOUT',
              'GEMINI_NETWORK_ERROR',
              'GEMINI_UPSTREAM_TIMEOUT',
              'GEMINI_CAPACITY_UNAVAILABLE',
              'GEMINI_RATE_LIMITED',
            ].includes(err.code),
          },
        });
        return;
      }
      res.status(500).json({
        ok: false,
        error: { code: 'WASTE_CLASSIFICATION_FAILED', message: 'Waste classification could not be completed. Retry the request.' },
      });
    }
  });

  // List collection requests
  router.get('/collections', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const ownOnly = req.query.ownOnly === 'true';
      const status = req.query.status as CollectionStatus | undefined;
      const category = req.query.category as WasteCategory | undefined;

      const collections = repo.getCollectionRequests({
        reporterUid: ownOnly ? principal?.uid : undefined,
        status,
        category,
      });

      res.json({ ok: true, collections });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch collection requests' });
    }
  });

  // Get collection request by ID
  router.get('/collections/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const collection = repo.getCollectionRequestById(req.params.id);
      if (!collection) {
        res.status(404).json({ ok: false, error: 'Collection request not found' });
        return;
      }
      res.json({ ok: true, collection });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch collection request' });
    }
  });

  // Create collection request
  router.post('/collections', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { category, estimatedSize, locationName, latitude, longitude, notes, reportId } = req.body;

      if (!category) {
        res.status(400).json({ ok: false, error: 'Waste category is required' });
        return;
      }

      const request = repo.createCollectionRequest({
        reporterUid: principal?.uid || 'anonymous',
        reporterDisplay: principal?.email || principal?.uid || 'Community Member',
        reportId: reportId || null,
        category,
        estimatedSize: estimatedSize || 'Medium / Bin',
        locationName: locationName || 'Reported Location',
        latitude: typeof latitude === 'number' ? latitude : null,
        longitude: typeof longitude === 'number' ? longitude : null,
        notes: notes || '',
      });

      res.status(201).json({ ok: true, request });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to create collection request' });
    }
  });

  // Update collection status (RBAC: Admin, Reviewer, or creator closing)
  router.patch('/collections/:id/status', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const roles = principal?.roles || [];
      const isAdminOrReviewer = roles.includes('admin') || roles.includes('reviewer');

      const existing = repo.getCollectionRequestById(req.params.id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Collection request not found' });
        return;
      }

      const { status, assignedCollector, scheduledDate, notes } = req.body;
      if (!status) {
        res.status(400).json({ ok: false, error: 'Target status is required' });
        return;
      }

      // If user is neither admin nor reviewer, they may only close their own request
      const isOwner = principal?.uid && principal.uid === existing.reporterUid;
      if (!isAdminOrReviewer && !(isOwner && status === 'Closed')) {
        res.status(403).json({
          ok: false,
          error: 'Only administrators or reviewers can advance collection request status',
        });
        return;
      }

      const updated = repo.updateCollectionStatus(req.params.id, status, {
        assignedCollector,
        scheduledDate,
        notes,
      });

      res.json({ ok: true, request: updated });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err.message || 'Failed to update collection status' });
    }
  });

  // Reduction logs: create
  router.post('/reduction-logs', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { category, weightKg, activityType, loggedDate, notes, interventionId } = req.body;

      if (!category || weightKg === undefined) {
        res.status(400).json({ ok: false, error: 'category and weightKg are required' });
        return;
      }

      const log = repo.createReductionLog({
        userUid: principal?.uid || 'anonymous',
        interventionId: interventionId || null,
        category,
        weightKg: Number(weightKg),
        activityType: activityType || 'Community Clean-up',
        loggedDate: loggedDate || new Date().toISOString().slice(0, 10),
        notes: notes || '',
      });

      res.status(201).json({ ok: true, log });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to create reduction log' });
    }
  });

  // Reduction logs: list
  router.get('/reduction-logs', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const ownOnly = req.query.ownOnly === 'true';
      const category = req.query.category as WasteCategory | undefined;
      const interventionId = req.query.interventionId as string | undefined;

      const logs = repo.getReductionLogs({
        userUid: ownOnly ? principal?.uid : undefined,
        category,
        interventionId,
      });

      res.json({ ok: true, logs });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch reduction logs' });
    }
  });

  // Waste insights summary
  router.get('/insights', (_req: Request, res: Response) => {
    try {
      const summary = repo.getInsightsSummary();
      res.json({ ok: true, summary });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch waste insights' });
    }
  });

  return router;
}
