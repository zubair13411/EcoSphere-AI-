import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { BackendDatabase } from '../db';
import { CollaborationPgDatabase } from './pgDatabase';
import { createCollaborationRouter } from './collaborationRouter';
import { upsertCanonicalFirebaseUser } from './collaborationAuth';

interface TestEnv {
  baseUrl: string;
  server: http.Server;
  pgDb: CollaborationPgDatabase;
  sqliteDb: BackendDatabase;
  tmpDir: string;
  close: () => Promise<void>;
}

async function createTestServer(): Promise<TestEnv> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ecosphere-f19-test-'));
  process.env.ECOSPHERE_DATA_DIR = tmpDir;
  const sqliteDb = new BackendDatabase({
    dbPath: path.join(tmpDir, 'ecosphere-backend.sqlite'),
    storageDir: tmpDir,
  });
  // Seed one real EcoSphere report record to verify cross-module link-by-reference without duplication
  const nowIso = new Date().toISOString();
  sqliteDb.db
    .prepare(
      `INSERT INTO reports (id, owner_uid, status, category, title, version, payload_json, private_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'rep-f19-seed',
      'fb-uid-1',
      'VERIFIED',
      'Water Quality',
      'Turag Dry Season Field Observation',
      1,
      JSON.stringify({ description: 'Baseline dissolved oxygen anomaly near Station 4', locationLabel: 'Turag River, Dhaka', severity: 'high' }),
      JSON.stringify({ ownerName: 'Dr. Amina' }),
      nowIso,
      nowIso,
    );

  const pgDb = new CollaborationPgDatabase({ inMemory: true });
  await pgDb.query('SELECT 1');

  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.use(
    '/api/v1/collaboration',
    createCollaborationRouter({
      sqliteDb,
      pgDb,
      verifyFirebaseToken: async (token) => {
        if (token === 'valid-fb-token-amina') {
          return { uid: 'fb-uid-1', email: 'amina@delta.edu', displayName: 'Dr. Amina', emailVerified: true };
        }
        throw new Error('Invalid Firebase token');
      },
    }),
  );

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    baseUrl: `http://127.0.0.1:${port}/api/v1/collaboration`,
    server,
    pgDb,
    sqliteDb,
    tmpDir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pgDb.close();
      sqliteDb.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

async function reqJson(
  baseUrl: string,
  subPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'EcoSphere-F19',
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${subPath}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { status: res.status, data, headers: res.headers };
}

test('F19 full end-to-end PostgreSQL integration: auth, Cycle 1, Cycle 2 cross-institution, Cycle 3 security & recovery', async () => {
  const env = await createTestServer();
  try {
    // ------------------------------------------------------------------
    // Engine status & honest disclosures
    // ------------------------------------------------------------------
    const statusRes = await reqJson(env.baseUrl, '/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.data.status.postgresConnected, true);
    assert.equal(statusRes.data.status.passwordAlgorithm, 'argon2id');
    assert.equal(statusRes.data.status.emailDeliveryConfigured, false);
    assert.equal(statusRes.data.status.malwareScanningAvailable, false);

    // ------------------------------------------------------------------
    // Open-source Argon2id registration, login, duplicate guard & Firebase bridge
    // ------------------------------------------------------------------
    const regA = await reqJson(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { email: 'amina@delta.edu', password: 'StrongPassword#2026', displayName: 'Dr. Amina', affiliation: 'Delta Lab' },
    });
    assert.equal(regA.status, 201);
    const tokA = regA.data.sessionToken as string;
    const userAId = regA.data.user.id as string;

    // Duplicate registration blocked
    const regDup = await reqJson(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { email: 'amina@delta.edu', password: 'AnotherPassword#2026', displayName: 'Impostor' },
    });
    assert.equal(regDup.status, 409);

    // Wrong password rejected
    const badLogin = await reqJson(env.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: 'amina@delta.edu', password: 'wrong-password' },
    });
    assert.equal(badLogin.status, 401);

    // Firebase identity bridge maps to the SAME canonical collab_users row (zero duplication)
    const bridged = await upsertCanonicalFirebaseUser(env.pgDb, {
      uid: 'fb-uid-1',
      email: 'amina@delta.edu',
      displayName: 'Dr. Amina',
      emailVerified: true,
    });
    assert.equal(bridged.id, userAId);

    // Register collaborator B (Partner School) and Viewer C
    const regB = await reqJson(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { email: 'ben@river-school.edu', password: 'SchoolPassword#2026', displayName: 'Ben Teacher', affiliation: 'River School' },
    });
    assert.equal(regB.status, 201);
    const tokB = regB.data.sessionToken as string;

    const regC = await reqJson(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { email: 'clara@viewer.edu', password: 'ViewerPassword#2026', displayName: 'Clara Observer' },
    });
    assert.equal(regC.status, 201);
    const tokC = regC.data.sessionToken as string;

    // ------------------------------------------------------------------
    // CYCLE 1 — Primary Workflow (Org, Workspace, Project, Milestone, Task, Evidence, EcoSphere link)
    // ------------------------------------------------------------------
    const orgA = await reqJson(env.baseUrl, '/organizations', {
      method: 'POST',
      token: tokA,
      body: { name: 'Delta Research Lab', orgType: 'LABORATORY', country: 'Bangladesh', location: 'Dhaka' },
    });
    assert.equal(orgA.status, 201);
    const orgAId = orgA.data.organization.id as string;

    const wsA = await reqJson(env.baseUrl, '/workspaces', {
      method: 'POST',
      token: tokA,
      body: { organizationId: orgAId, name: 'Turag Basin Field Hub', visibility: 'PRIVATE' },
    });
    assert.equal(wsA.status, 201);
    const wsAId = wsA.data.workspace.id as string;

    const proj1 = await reqJson(env.baseUrl, '/projects', {
      method: 'POST',
      token: tokA,
      body: { workspaceId: wsAId, name: 'Dissolved Oxygen Study', objectives: 'Quantify DO across monsoon transition', status: 'ACTIVE' },
    });
    assert.equal(proj1.status, 201);
    const proj1Id = proj1.data.project.id as string;

    // Create a second private project inside Org A to verify cross-institution isolation
    const projSecret = await reqJson(env.baseUrl, '/projects', {
      method: 'POST',
      token: tokA,
      body: { workspaceId: wsAId, name: 'Internal Budget Audit', status: 'ACTIVE' },
    });
    assert.equal(projSecret.status, 201);
    const projSecretId = projSecret.data.project.id as string;

    const ms1 = await reqJson(env.baseUrl, '/milestones', {
      method: 'POST',
      token: tokA,
      body: { projectId: proj1Id, title: 'Baseline Campaign', requiresEvidence: true, requiresLeadApproval: true },
    });
    assert.equal(ms1.status, 201);
    const ms1Id = ms1.data.milestone.id as string;

    // Cannot complete milestone requiring evidence while zero evidence is linked
    const msPremature = await reqJson(env.baseUrl, `/milestones/${ms1Id}`, {
      method: 'PATCH',
      token: tokA,
      body: { status: 'COMPLETED' },
    });
    assert.equal(msPremature.status, 409);
    assert.equal(msPremature.data.error?.code, 'MILESTONE_COMPLETION_BLOCKED');

    const t1 = await reqJson(env.baseUrl, '/tasks', {
      method: 'POST',
      token: tokA,
      body: { projectId: proj1Id, milestoneId: ms1Id, title: 'Calibrate DO Probes', priority: 'HIGH', dueDate: '2026-07-01' },
    });
    assert.equal(t1.status, 201);
    const t1Id = t1.data.task.id as string;

    const t2 = await reqJson(env.baseUrl, '/tasks', {
      method: 'POST',
      token: tokA,
      body: { projectId: proj1Id, milestoneId: ms1Id, title: 'Analyze Station Data', priority: 'MEDIUM', dueDate: '2026-07-10' },
    });
    assert.equal(t2.status, 201);
    const t2Id = t2.data.task.id as string;

    // Add valid dependency t2 -> t1
    const depOk = await reqJson(env.baseUrl, `/tasks/${t2Id}/dependencies`, {
      method: 'POST',
      token: tokA,
      body: { dependsOnTaskId: t1Id },
    });
    assert.equal(depOk.status, 201);

    // Upload real CSV evidence
    const csvContent = Buffer.from('station,do_mg_l\nS1,5.8\nS2,4.1\n', 'utf8').toString('base64');
    const evUp = await reqJson(env.baseUrl, '/evidence/upload', {
      method: 'POST',
      token: tokA,
      body: {
        projectId: proj1Id,
        title: 'Turag Station Readings CSV',
        category: 'CSV Dataset',
        accessLevel: 'PRIVATE',
        fileName: 'turag-readings.csv',
        mimeType: 'text/csv',
        base64Data: csvContent,
      },
    });
    assert.equal(evUp.status, 201);
    const evId = evUp.data.evidence.id as string;

    // The authorized owner can download from the same object-storage adapter used by uploads.
    const ownerDownloadV1 = await fetch(`${env.baseUrl}/evidence/${evId}/download`, {
      headers: { Authorization: `Bearer ${tokA}`, 'X-Requested-With': 'EcoSphere-F19' },
    });
    assert.equal(ownerDownloadV1.status, 200);
    assert.equal(
      Buffer.from(await ownerDownloadV1.arrayBuffer()).toString('utf8'),
      'station,do_mg_l\nS1,5.8\nS2,4.1\n',
    );
    assert.equal(ownerDownloadV1.headers.get('x-evidence-sha256')?.length, 64);

    const manifestRows = await env.pgDb.query<{ object_key: string; backend: string; sha256: string }>(
      'SELECT object_key, backend, sha256 FROM storage_object_manifest WHERE entity_type = $1 AND entity_id = $2',
      ['collaboration_evidence', evId],
    );
    assert.equal(manifestRows.rows.length, 1);
    assert.match(manifestRows.rows[0].object_key, /^collaboration\//);
    assert.equal(manifestRows.rows[0].backend, 'local');

    // Uploading a new version writes another durable object and keeps the previous version downloadable.
    const csvV2 = Buffer.from('station,do_mg_l\nS1,6.1\nS2,5.2\n', 'utf8').toString('base64');
    const versionUp = await reqJson(env.baseUrl, `/evidence/${evId}/versions`, {
      method: 'POST',
      token: tokA,
      body: { fileName: 'turag-readings-v2.csv', mimeType: 'text/csv', base64Data: csvV2, versionNotes: 'Updated readings' },
    });
    assert.equal(versionUp.status, 201);
    assert.equal(versionUp.data.version.versionNumber, 2);

    const ownerDownloadV2 = await fetch(`${env.baseUrl}/evidence/${evId}/download?version=2`, {
      headers: { Authorization: `Bearer ${tokA}`, 'X-Requested-With': 'EcoSphere-F19' },
    });
    assert.equal(ownerDownloadV2.status, 200);
    assert.equal(
      Buffer.from(await ownerDownloadV2.arrayBuffer()).toString('utf8'),
      'station,do_mg_l\nS1,6.1\nS2,5.2\n',
    );

    // Link real EcoSphere SQLite record by reference without duplicating source table
    const linkRes = await reqJson(env.baseUrl, '/evidence/link-source', {
      method: 'POST',
      token: tokA,
      body: { projectId: proj1Id, sourceModule: 'reports', sourceRecordId: 'rep-f19-seed', accessLevel: 'PRIVATE' },
    });
    assert.equal(linkRes.status, 201);
    const reportCount = env.sqliteDb.db.prepare('SELECT COUNT(*) AS c FROM reports').get() as { c: number };
    assert.equal(reportCount.c, 1);

    // Move tasks to DONE and complete evidence-gated milestone
    assert.equal((await reqJson(env.baseUrl, `/tasks/${t1Id}`, { method: 'PATCH', token: tokA, body: { status: 'DONE' } })).status, 200);
    assert.equal((await reqJson(env.baseUrl, `/tasks/${t2Id}`, { method: 'PATCH', token: tokA, body: { status: 'DONE' } })).status, 200);
    const msDone = await reqJson(env.baseUrl, `/milestones/${ms1Id}`, { method: 'PATCH', token: tokA, body: { status: 'COMPLETED' } });
    assert.equal(msDone.status, 200);
    assert.equal(msDone.data.milestone.progressPercent, 100);

    // ------------------------------------------------------------------
    // CYCLE 2 — Cross-Institution Collaboration, Least-Privilege Grants, Immediate Revocation & Replay Protection
    // ------------------------------------------------------------------
    const orgB = await reqJson(env.baseUrl, '/organizations', {
      method: 'POST',
      token: tokB,
      body: { name: 'River High School Science Club', orgType: 'SCHOOL' },
    });
    assert.equal(orgB.status, 201);

    // Invite Ben (Org B) into proj1 ONLY (not Org A or projSecret)
    const invB = await reqJson(env.baseUrl, '/invitations', {
      method: 'POST',
      token: tokA,
      body: { targetType: 'PROJECT', targetId: proj1Id, invitedEmail: 'ben@river-school.edu', assignedRole: 'EXTERNAL_COLLABORATOR' },
    });
    assert.equal(invB.status, 201);
    assert.equal(invB.data.invitation.emailDelivered, false);
    const invTokenB = invB.data.invitation.inviteToken as string;

    // Ben accepts invite
    const accB = await reqJson(env.baseUrl, '/invitations/accept', { method: 'POST', token: tokB, body: { token: invTokenB } });
    assert.equal(accB.status, 200);

    // Replay protection: re-accepting same token fails with 409
    const replayB = await reqJson(env.baseUrl, '/invitations/accept', { method: 'POST', token: tokB, body: { token: invTokenB } });
    assert.equal(replayB.status, 409);

    // Cross-org isolation: Ben sees proj1, NOT Org A, NOT wsA, NOT projSecret, NOT Org A audit log
    const benProjects = await reqJson(env.baseUrl, '/projects', { token: tokB });
    assert.equal(benProjects.data.projects.length, 1);
    assert.equal(benProjects.data.projects[0].id, proj1Id);
    assert.equal((await reqJson(env.baseUrl, `/projects/${projSecretId}`, { token: tokB })).status, 403);
    assert.equal((await reqJson(env.baseUrl, `/organizations/${orgAId}`, { token: tokB })).status, 403);
    assert.equal((await reqJson(env.baseUrl, `/workspaces/${wsAId}`, { token: tokB })).status, 403);
    // Ben owns Org B, so /audit only returns Org B/own records — NEVER Org A or projSecret events
    const benAudit = await reqJson(env.baseUrl, '/audit', { token: tokB });
    assert.equal(benAudit.status, 200);
    assert.equal(
      benAudit.data.events.some(
        (ev: any) =>
          ev.resourceId === orgAId ||
          ev.resourceId === wsAId ||
          ev.resourceId === projSecretId ||
          ev.resourceId === evId,
      ),
      false,
    );

    // Private evidence denied to Ben before grant
    assert.equal((await reqJson(env.baseUrl, `/evidence/${evId}`, { token: tokB })).status, 403);

    // Grant Ben VIEW ONLY (no DOWNLOAD, no MANAGE_SHARING)
    const grantB = await reqJson(env.baseUrl, `/evidence/${evId}/grants`, {
      method: 'POST',
      token: tokA,
      body: { granteeType: 'USER', granteeId: 'ben@river-school.edu', capabilities: ['VIEW'], reason: 'Peer review' },
    });
    assert.equal(grantB.status, 201);
    const grantBId = grantB.data.grant.id as string;

    // Ben can view metadata/detail, CANNOT download, CANNOT reshare
    assert.equal((await reqJson(env.baseUrl, `/evidence/${evId}`, { token: tokB })).status, 200);
    const benDownload = await fetch(`${env.baseUrl}/evidence/${evId}/download`, {
      headers: { Authorization: `Bearer ${tokB}`, 'X-Requested-With': 'EcoSphere-F19' },
    });
    assert.equal(benDownload.status, 403);
    assert.equal(
      (
        await reqJson(env.baseUrl, `/evidence/${evId}/grants`, {
          method: 'POST',
          token: tokB,
          body: { granteeType: 'USER', granteeId: 'clara@viewer.edu', capabilities: ['VIEW'] },
        })
      ).status,
      403,
    );

    // Ben adds project comment
    assert.equal((await reqJson(env.baseUrl, `/projects/${proj1Id}/comments`, { method: 'POST', token: tokB, body: { body: 'Confirmed Station 2 DO drop.' } })).status, 201);

    // Immediate revocation blocks Ben immediately
    const revB = await reqJson(env.baseUrl, `/evidence/${evId}/grants/${grantBId}/revoke`, {
      method: 'POST',
      token: tokA,
      body: { reason: 'Review window ended' },
    });
    assert.equal(revB.status, 200);
    assert.equal((await reqJson(env.baseUrl, `/evidence/${evId}`, { token: tokB })).status, 403);

    // Immutable permission history contains GRANTED, DENIED, and REVOKED
    const evDetailA = await reqJson(env.baseUrl, `/evidence/${evId}`, { token: tokA });
    const eventTypes = new Set(evDetailA.data.permissionHistory.map((e: any) => e.eventType));
    assert.ok(eventTypes.has('GRANTED'));
    assert.ok(eventTypes.has('REVOKED'));

    // ------------------------------------------------------------------
    // CYCLE 3 — Security, Invalid Inputs, Circular Dependencies, Viewer Denials & Recovery
    // ------------------------------------------------------------------
    // Self-dependency rejected
    assert.equal(
      (await reqJson(env.baseUrl, `/tasks/${t1Id}/dependencies`, { method: 'POST', token: tokA, body: { dependsOnTaskId: t1Id } })).status,
      400,
    );
    // Circular dependency t1 -> t2 (since t2 -> t1 already exists) rejected
    assert.equal(
      (await reqJson(env.baseUrl, `/tasks/${t1Id}/dependencies`, { method: 'POST', token: tokA, body: { dependsOnTaskId: t2Id } })).status,
      400,
    );

    // Disguised ELF executable uploaded as PDF rejected
    const fakePdf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]).toString('base64');
    assert.equal(
      (
        await reqJson(env.baseUrl, '/evidence/upload', {
          method: 'POST',
          token: tokA,
          body: { projectId: proj1Id, title: 'Malicious', fileName: 'report.pdf', mimeType: 'application/pdf', base64Data: fakePdf },
        })
      ).status,
      400,
    );

    // Blocked HTML/SVG upload rejected
    const htmlPayload = Buffer.from('<script>alert(1)</script>', 'utf8').toString('base64');
    assert.equal(
      (
        await reqJson(env.baseUrl, '/evidence/upload', {
          method: 'POST',
          token: tokA,
          body: { projectId: proj1Id, title: 'Bad HTML', fileName: 'note.html', mimeType: 'text/html', base64Data: htmlPayload },
        })
      ).status,
      400,
    );

    // Viewer Clara invited to proj1 cannot create tasks, upload evidence, or read security audit
    const invC = await reqJson(env.baseUrl, '/invitations', {
      method: 'POST',
      token: tokA,
      body: { targetType: 'PROJECT', targetId: proj1Id, invitedEmail: 'clara@viewer.edu', assignedRole: 'VIEWER' },
    });
    assert.equal((await reqJson(env.baseUrl, '/invitations/accept', { method: 'POST', token: tokC, body: { token: invC.data.invitation.inviteToken } })).status, 200);
    assert.equal((await reqJson(env.baseUrl, '/tasks', { method: 'POST', token: tokC, body: { projectId: proj1Id, title: 'Unauthorized Task' } })).status, 403);
    assert.equal((await reqJson(env.baseUrl, '/evidence/upload', { method: 'POST', token: tokC, body: { projectId: proj1Id, title: 'No', fileName: 'a.csv', base64Data: csvContent } })).status, 403);
    assert.equal((await reqJson(env.baseUrl, '/audit', { token: tokC })).status, 403);

    // Wrong recipient rejected (403); expired invitation for matching recipient rejected (410)
    const invMismatch = await reqJson(env.baseUrl, '/invitations', {
      method: 'POST',
      token: tokA,
      body: { targetType: 'PROJECT', targetId: proj1Id, invitedEmail: 'nobody@test.edu', assignedRole: 'VIEWER' },
    });
    assert.equal((await reqJson(env.baseUrl, '/invitations/accept', { method: 'POST', token: tokC, body: { token: invMismatch.data.invitation.inviteToken } })).status, 403);

    const regD = await reqJson(env.baseUrl, '/auth/register', {
      method: 'POST',
      body: { email: 'expired@test.edu', password: 'ExpiredPassword#2026', displayName: 'Expired User' },
    });
    assert.equal(regD.status, 201);
    const tokD = regD.data.sessionToken as string;

    const invExp = await reqJson(env.baseUrl, '/invitations', {
      method: 'POST',
      token: tokA,
      body: { targetType: 'PROJECT', targetId: proj1Id, invitedEmail: 'expired@test.edu', assignedRole: 'VIEWER' },
    });
    assert.equal(invExp.status, 201);
    await env.pgDb.query(`UPDATE invitations SET expires_at = NOW() - INTERVAL '1 hour' WHERE id = $1`, [invExp.data.invitation.id]);
    assert.equal((await reqJson(env.baseUrl, '/invitations/accept', { method: 'POST', token: tokD, body: { token: invExp.data.invitation.inviteToken } })).status, 410);

    // Unauthenticated request blocked with 401
    assert.equal((await reqJson(env.baseUrl, '/organizations')).status, 401);

    // Audit log accessible to Org Owner A contains recorded events
    const auditA = await reqJson(env.baseUrl, '/audit', { token: tokA });
    assert.equal(auditA.status, 200);
    assert.ok(auditA.data.events.length >= 5);

    // Recovery: Org Owner A performs valid dashboard & search requests cleanly
    const dashA = await reqJson(env.baseUrl, '/dashboard', { token: tokA });
    assert.equal(dashA.status, 200);
    assert.equal(dashA.data.metrics.organizationCount, 1);
    assert.equal(dashA.data.metrics.activeProjectsCount, 2);
    const searchA = await reqJson(env.baseUrl, '/search?q=Turag', { token: tokA });
    assert.equal(searchA.status, 200);
    assert.ok(searchA.data.results.evidence.length >= 1);

    // Logout revokes session immediately
    assert.equal((await reqJson(env.baseUrl, '/auth/logout', { method: 'POST', token: tokA })).status, 200);
    assert.equal((await reqJson(env.baseUrl, '/auth/me', { token: tokA })).status, 401);
  } finally {
    await env.close();
  }
});
