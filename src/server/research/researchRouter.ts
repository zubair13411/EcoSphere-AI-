import { Router, type Request, type Response } from 'express';
import type { createAuthMiddleware } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import { ResearchRepository } from './researchRepository';
import type { ResearchSubmissionInput, SubmissionStatus } from './researchTypes';

export function createResearchRouter(db: BackendDatabase, auth: ReturnType<typeof createAuthMiddleware>): Router {
  const router = Router();
  const repo = new ResearchRepository(db.db);

  // 1. Public list of published research items with search & facets
  router.get('/items', (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const type = typeof req.query.type === 'string' ? req.query.type : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const region = typeof req.query.region === 'string' ? req.query.region : undefined;
      const year = req.query.year ? parseInt(String(req.query.year), 10) : undefined;
      const licence = typeof req.query.licence === 'string' ? req.query.licence : undefined;
      const availability = typeof req.query.availability === 'string' ? req.query.availability : undefined;
      const peerReviewStatus = typeof req.query.peerReviewStatus === 'string' ? req.query.peerReviewStatus : undefined;
      const sort = req.query.sort === 'newest' ? 'newest' : 'relevance';
      const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 10;

      const result = repo.getPublishedItems({
        q,
        type,
        category,
        region,
        year,
        licence,
        availability,
        peerReviewStatus,
        sort,
        page,
        limit,
      });

      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch research items' });
    }
  });

  // 2. Public facets summary
  router.get('/facets', (_req: Request, res: Response) => {
    try {
      const facets = repo.getFacetsSummary();
      res.json({ ok: true, facets });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch facets' });
    }
  });

  // 3. Public researcher profiles list
  router.get('/researchers', (_req: Request, res: Response) => {
    try {
      const profiles = repo.getResearcherProfiles();
      res.json({ ok: true, profiles });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch researcher profiles' });
    }
  });

  // 4. Public single researcher profile
  router.get('/researchers/:id', (req: Request, res: Response) => {
    try {
      const profile = repo.getResearcherProfileById(req.params.id);
      if (!profile) {
        res.status(404).json({ ok: false, error: 'Researcher profile not found' });
        return;
      }
      res.json({ ok: true, profile });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch researcher profile' });
    }
  });

  // 5. Public single research item detail
  router.get('/items/:id', (req: Request, res: Response) => {
    try {
      const item = repo.getItemById(req.params.id);
      if (!item || item.status !== 'PUBLISHED') {
        res.status(404).json({ ok: false, error: 'Research item not found' });
        return;
      }
      res.json({ ok: true, item });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch research item' });
    }
  });

  // 6. Dataset CSV Download
  router.get('/items/:id/download/:fileIndex', (req: Request, res: Response) => {
    try {
      const item = repo.getItemById(req.params.id);
      if (!item || item.status !== 'PUBLISHED') {
        res.status(404).send('Research item not found');
        return;
      }

      if (item.type !== 'dataset') {
        res.status(400).send('Only dataset items support data file downloads');
        return;
      }

      const fileIndex = parseInt(req.params.fileIndex, 10) || 0;
      const fileAsset = item.files?.[fileIndex];
      const previewRows = item.previewRows || [];

      if (!fileAsset || !fileAsset.isAvailable) {
        res.status(404).send('File not available. See the source link.');
        return;
      }

      // Generate formula-safe RFC 4180 CSV from previewRows or dictionary
      const dict = item.variableDictionary || [];
      const headers = dict.length > 0 ? dict.map((d) => d.name) : Object.keys(previewRows[0] || { note: 'sample_data' });

      const sanitize = (val: any) => {
        if (val === null || val === undefined) return '';
        let str = String(val);
        // Formula injection guard
        if (/^[=+\-@\t\r]/.test(str)) {
          str = `'${str}`;
        }
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvLines = [headers.map(sanitize).join(',')];
      for (const row of previewRows) {
        const line = headers.map((h) => sanitize(row[h])).join(',');
        csvLines.push(line);
      }

      const csvContent = csvLines.join('\r\n');
      const filename = `${item.id}-dataset-sample.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.status(200).send(csvContent);
    } catch (err: any) {
      res.status(500).send(err.message || 'Failed to download dataset file');
    }
  });

  // 7. Report broken link
  router.post('/items/:id/report-link', (req: Request, res: Response) => {
    try {
      const existing = repo.getItemById(req.params.id);
      if (!existing) {
        res.status(404).json({ ok: false, error: 'Research item not found' });
        return;
      }
      const { notes, reporterUid } = req.body;
      repo.reportBrokenLink(req.params.id, reporterUid, notes);
      res.json({ ok: true, message: 'Link problem recorded successfully' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to record link issue' });
    }
  });

  // =========================================================================
  // AUTHENTICATED ENDPOINTS (User Saved Items, Saved Searches, Submissions)
  // =========================================================================

  // Saved items: list
  router.get('/my/saved-items', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const saved = repo.getSavedItems(principal.uid);
      res.json({ ok: true, saved });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch saved items' });
    }
  });

  // Saved items: check status
  router.get('/my/saved-items/:itemId/status', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const isSaved = repo.isItemSaved(principal.uid, req.params.itemId);
      res.json({ ok: true, isSaved });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to check saved status' });
    }
  });

  // Saved items: save
  router.post('/my/saved-items/:itemId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      repo.saveItem(principal.uid, req.params.itemId);
      res.status(201).json({ ok: true, message: 'Item saved to your library' });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err.message || 'Failed to save item' });
    }
  });

  // Saved items: unsave
  router.delete('/my/saved-items/:itemId', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      repo.unsaveItem(principal.uid, req.params.itemId);
      res.json({ ok: true, message: 'Item removed from your library' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to unsave item' });
    }
  });

  // Saved searches: list
  router.get('/my/saved-searches', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const searches = repo.getSavedSearches(principal.uid);
      res.json({ ok: true, searches });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch saved searches' });
    }
  });

  // Saved searches: save
  router.post('/my/saved-searches', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const { title, query } = req.body;
      if (!title || !query) {
        res.status(400).json({ ok: false, error: 'title and query are required' });
        return;
      }
      const saved = repo.saveSearch(principal.uid, String(title), query);
      res.status(201).json({ ok: true, search: saved });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to save search' });
    }
  });

  // Saved searches: delete
  router.delete('/my/saved-searches/:id', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      repo.deleteSavedSearch(req.params.id, principal.uid);
      res.json({ ok: true, message: 'Saved search deleted' });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to delete saved search' });
    }
  });

  // Submissions: list my submissions
  router.get('/my/submissions', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const submissions = repo.listSubmissionsForUser(principal.uid);
      res.json({ ok: true, submissions });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch user submissions' });
    }
  });

  // Verified members may submit research resources; publication remains in the admin review queue.
  router.post('/submissions', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const input: ResearchSubmissionInput = req.body;
      const created = repo.createSubmission(input, principal.uid);
      res.status(201).json({ ok: true, submission: created });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err.message || 'Failed to submit resource' });
    }
  });

  // Admin Submissions Management: list all submissions
  router.get('/admin/submissions', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const roles = principal?.roles || [];
      if (!roles.includes('admin')) {
        res.status(403).json({ ok: false, error: 'Only administrators can access the publication review queue' });
        return;
      }

      const statusFilter = req.query.status as SubmissionStatus | undefined;
      const submissions = repo.listAllSubmissions(statusFilter);
      res.json({ ok: true, submissions });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message || 'Failed to fetch admin submissions' });
    }
  });

  // Admin Review Submission: approve/publish or reject
  router.patch('/admin/submissions/:id/review', auth.authenticate, auth.requireVerifiedEmail, (req: Request, res: Response) => {
    try {
      const principal = (req as any).principal;
      const roles = principal?.roles || [];
      if (!roles.includes('admin')) {
        res.status(403).json({ ok: false, error: 'Only administrators can review submissions' });
        return;
      }

      const targetSubmission = repo.getItemById(req.params.id);
      if (!targetSubmission) {
        res.status(404).json({ ok: false, error: 'Research submission was not found.' });
        return;
      }
      if (targetSubmission.submitterUid === principal.uid) {
        res.status(403).json({
          ok: false,
          error: 'A separate administrator must review this submission to preserve an independent publication decision.',
        });
        return;
      }

      const { decision, reviewerNotes } = req.body;
      if (decision !== 'PUBLISHED' && decision !== 'REJECTED') {
        res.status(400).json({ ok: false, error: "Decision must be 'PUBLISHED' or 'REJECTED'" });
        return;
      }

      const reviewed = repo.reviewSubmission(req.params.id, decision, reviewerNotes || '');
      res.json({ ok: true, submission: reviewed });
    } catch (err: any) {
      res.status(400).json({ ok: false, error: err.message || 'Failed to review submission' });
    }
  });

  return router;
}
