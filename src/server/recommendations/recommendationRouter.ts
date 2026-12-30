import { Router, type Request, type Response } from 'express';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import { RecommendationRepository } from './recommendationRepository';

export function createRecommendationRouter(db: BackendDatabase, auth: ReturnType<typeof createAuthMiddleware>): Router {
  const router = Router();
  const repo = new RecommendationRepository(db.db);

  // Generate recommendations
  router.post('/generate', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { locationName, issue, budgetLevel, peopleAvailable, timeframe } = req.body;

      if (!locationName || !issue || !budgetLevel || !peopleAvailable || !timeframe) {
        res.status(400).json({
          ok: false,
          error: 'Missing required fields: locationName, issue, budgetLevel, peopleAvailable, timeframe',
        });
        return;
      }

      const result = repo.createRequestAndGenerate({
        userUid: principal?.uid || 'anonymous',
        locationName: String(locationName),
        issue: String(issue),
        budgetLevel,
        peopleAvailable,
        timeframe,
      });

      res.status(201).json({ ok: true, ...result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to generate recommendations' });
    }
  });

  // List history / requests
  router.get('/history', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const roles = principal?.roles || [];
      const isAdminOrReviewer = roles.includes('admin') || roles.includes('reviewer');

      const history = repo.listRequestsForUser(principal?.uid || 'anonymous', isAdminOrReviewer);
      res.json({ ok: true, history });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch recommendation history' });
    }
  });

  // Get recommendation detail
  router.get('/:recommendationId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const detail = repo.getRecommendationById(req.params.recommendationId);
      if (!detail) {
        res.status(404).json({ ok: false, error: 'Recommendation not found' });
        return;
      }
      res.json({ ok: true, ...detail });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch recommendation detail' });
    }
  });

  // Update status (save / dismiss)
  router.post('/:recommendationId/status', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const { status } = req.body;
      if (!['ACTIVE', 'SAVED', 'DISMISSED', 'WITHDRAWN'].includes(status)) {
        res.status(400).json({ ok: false, error: 'Invalid status' });
        return;
      }

      const success = repo.updateStatus(req.params.recommendationId, status);
      if (!success) {
        res.status(404).json({ ok: false, error: 'Recommendation not found' });
        return;
      }

      res.json({ ok: true, message: 'Status updated successfully' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to update recommendation status' });
    }
  });

  // Add feedback
  router.post('/:recommendationId/feedback', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { isHelpful, reason } = req.body;

      if (isHelpful === undefined) {
        res.status(400).json({ ok: false, error: 'isHelpful is required' });
        return;
      }

      repo.addFeedback(req.params.recommendationId, principal?.uid || 'anonymous', Boolean(isHelpful), String(reason || ''));
      res.json({ ok: true, message: 'Feedback recorded successfully' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to record feedback' });
    }
  });

  // Admin withdraw
  router.post('/:recommendationId/withdraw', auth.authenticate, auth.requireVerifiedEmail, auth.requireRoles(['admin']), (req: Request, res: Response) => {
    try {
      const success = repo.updateStatus(req.params.recommendationId, 'WITHDRAWN');
      if (!success) {
        res.status(404).json({ ok: false, error: 'Recommendation not found' });
        return;
      }
      res.json({ ok: true, message: 'Recommendation withdrawn by administrator' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to withdraw recommendation' });
    }
  });

  return router;
}
