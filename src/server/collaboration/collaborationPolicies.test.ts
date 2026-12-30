import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateMilestoneProgress,
  canChangeOrgRole,
  canCompleteMilestone,
  canManageOrganization,
  canManageProject,
  canManageWorkspace,
  computeCollaborationInsights,
  evaluateEvidenceCapabilities,
  generateOpaqueToken,
  hashOpaqueToken,
  isValidTaskTransition,
  normalizeCapabilities,
  sanitizeFileName,
  sanitizeSlug,
  validateEvidenceFile,
  wouldCreateDependencyCycle,
} from './collaborationPolicies';

test('organization, workspace, and project role helpers enforce hierarchy', () => {
  assert.equal(canManageOrganization('OWNER'), true);
  assert.equal(canManageOrganization('ADMIN'), true);
  assert.equal(canManageOrganization('MEMBER'), false);
  assert.equal(canManageOrganization('VIEWER'), false);

  assert.equal(canChangeOrgRole('OWNER', 'ADMIN', 'OWNER'), true);
  assert.equal(canChangeOrgRole('ADMIN', 'OWNER', 'MEMBER'), false);
  assert.equal(canChangeOrgRole('ADMIN', 'MEMBER', 'OWNER'), false);
  assert.equal(canChangeOrgRole('ADMIN', 'MEMBER', 'LAB_CONTRIBUTOR'), true);
  assert.equal(canChangeOrgRole('MEMBER', 'VIEWER', 'MEMBER'), false);

  assert.equal(canManageWorkspace('ADMIN', 'VIEWER'), true);
  assert.equal(canManageWorkspace('VIEWER', 'OWNER'), true);
  assert.equal(canManageWorkspace('RESEARCHER', 'MEMBER'), false);

  assert.equal(canManageProject('LEAD', null, null), true);
  assert.equal(canManageProject('VIEWER', 'ADMIN', null), true);
  assert.equal(canManageProject('RESEARCHER', 'RESEARCHER', 'MEMBER'), false);
});

test('task transitions and circular/self dependency detection work accurately', () => {
  assert.equal(isValidTaskTransition('TODO', 'IN_PROGRESS'), true);
  assert.equal(isValidTaskTransition('BACKLOG', 'DONE'), false);
  assert.equal(isValidTaskTransition('DONE', 'IN_PROGRESS'), true);

  // Self dependency
  assert.equal(wouldCreateDependencyCycle('t1', 't1', []).cycle, true);

  // Direct and transitive cycles
  const edges = [
    { taskId: 't2', dependsOnTaskId: 't1' },
    { taskId: 't3', dependsOnTaskId: 't2' },
  ];
  assert.equal(wouldCreateDependencyCycle('t1', 't3', edges).cycle, true);
  assert.equal(wouldCreateDependencyCycle('t1', 't2', edges).cycle, true);
  // Valid non-cyclic edge
  assert.equal(wouldCreateDependencyCycle('t4', 't3', edges).cycle, false);
});

test('milestone progress calculation and completion gating', () => {
  assert.deepEqual(calculateMilestoneProgress([]), {
    totalTasks: 0,
    completedTasks: 0,
    progressPercent: null,
  });
  assert.deepEqual(
    calculateMilestoneProgress([{ status: 'DONE' }, { status: 'IN_PROGRESS' }, { status: 'DONE' }, { status: 'TODO' }]),
    { totalTasks: 4, completedTasks: 2, progressPercent: 50 },
  );

  assert.equal(
    canCompleteMilestone({
      requiresEvidence: true,
      linkedEvidenceCount: 0,
      requiresLeadApproval: false,
      actorCanApprove: true,
      incompleteTaskCount: 0,
    }).allowed,
    false,
  );
  assert.equal(
    canCompleteMilestone({
      requiresEvidence: false,
      linkedEvidenceCount: 0,
      requiresLeadApproval: true,
      actorCanApprove: false,
      incompleteTaskCount: 0,
    }).allowed,
    false,
  );
  assert.equal(
    canCompleteMilestone({
      requiresEvidence: true,
      linkedEvidenceCount: 1,
      requiresLeadApproval: true,
      actorCanApprove: true,
      incompleteTaskCount: 0,
    }).allowed,
    true,
  );
});

test('evidence capability evaluation enforces least privilege, expiry, and revocation', () => {
  const nowMs = Date.parse('2026-06-01T12:00:00Z');
  const baseInput = {
    userId: 'u-ext',
    isUploader: false,
    projectRole: 'EXTERNAL_COLLABORATOR' as const,
    workspaceRole: null,
    orgRole: null,
    orgStatusActive: false,
    accessLevel: 'PRIVATE' as const,
    evidenceOrgId: 'org-1',
    evidenceWorkspaceId: 'ws-1',
    evidenceProjectId: 'proj-1',
    userActiveOrgIds: [],
    userActiveWorkspaceIds: [],
    userActiveProjectIds: ['proj-1'],
    nowMs,
  };

  // Private with no grants -> empty
  assert.deepEqual(evaluateEvidenceCapabilities({ ...baseInput, grants: [] }), []);

  // Active view-only grant -> VIEW_META + VIEW, no DOWNLOAD/MANAGE_SHARING
  const viewCaps = evaluateEvidenceCapabilities({
    ...baseInput,
    grants: [
      {
        granteeType: 'USER',
        granteeId: 'u-ext',
        capabilities: ['VIEW'],
        status: 'ACTIVE',
        expiresAt: '2026-06-10T00:00:00Z',
      },
    ],
  });
  assert.equal(viewCaps.includes('VIEW'), true);
  assert.equal(viewCaps.includes('DOWNLOAD'), false);
  assert.equal(viewCaps.includes('MANAGE_SHARING'), false);

  // Expired grant -> denied
  assert.deepEqual(
    evaluateEvidenceCapabilities({
      ...baseInput,
      grants: [
        {
          granteeType: 'USER',
          granteeId: 'u-ext',
          capabilities: ['VIEW', 'DOWNLOAD'],
          status: 'ACTIVE',
          expiresAt: '2026-05-30T00:00:00Z',
        },
      ],
    }),
    [],
  );

  // Revoked grant -> denied
  assert.deepEqual(
    evaluateEvidenceCapabilities({
      ...baseInput,
      grants: [
        {
          granteeType: 'USER',
          granteeId: 'u-ext',
          capabilities: ['VIEW', 'DOWNLOAD'],
          status: 'REVOKED',
          expiresAt: null,
        },
      ],
    }),
    [],
  );

  // Normalizer adds VIEW_META automatically and strips unknown entries
  assert.deepEqual(normalizeCapabilities(['DOWNLOAD', 'BOGUS_CAP']).sort(), ['DOWNLOAD', 'VIEW_META']);
});

test('evidence file validator checks magic bytes and blocks executables/HTML/SVG', () => {
  // Valid PDF
  const pdf = new TextEncoder().encode('%PDF-1.7\n%sample');
  assert.equal(validateEvidenceFile({ fileName: 'report.pdf', declaredMimeType: 'application/pdf', bytes: pdf }).valid, true);

  // Valid CSV
  const csv = new TextEncoder().encode('station,do_mg_l\nS1,6.4\n');
  assert.equal(validateEvidenceFile({ fileName: 'samples.csv', declaredMimeType: 'text/csv', bytes: csv }).valid, true);

  // Disguised ELF executable named report.pdf
  const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
  assert.equal(validateEvidenceFile({ fileName: 'report.pdf', declaredMimeType: 'application/pdf', bytes: elf }).valid, false);

  // Blocked SVG / HTML extension
  const svg = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
  assert.equal(validateEvidenceFile({ fileName: 'chart.svg', declaredMimeType: 'image/svg+xml', bytes: svg }).valid, false);
  assert.equal(validateEvidenceFile({ fileName: 'page.html', declaredMimeType: 'text/html', bytes: svg }).valid, false);

  // Oversized file
  assert.equal(
    validateEvidenceFile({ fileName: 'big.txt', declaredMimeType: 'text/plain', bytes: new Uint8Array(2048).fill(65), maxBytes: 1024 }).valid,
    false,
  );
});

test('opaque tokens, slugs, and filenames sanitize deterministically', () => {
  const { rawToken, tokenHash } = generateOpaqueToken('f19_inv');
  assert.ok(rawToken.startsWith('f19_inv_'));
  assert.equal(hashOpaqueToken(rawToken), tokenHash);
  assert.equal(tokenHash.length, 64);

  assert.equal(sanitizeSlug('  Turag River Lab #1! '), 'turag-river-lab-1');
  assert.equal(sanitizeFileName('../../etc/passwd\n.csv'), 'passwd_.csv');
});

test('deterministic collaboration intelligence flags real risks without ML claims', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00Z');
  const insights = computeCollaborationInsights({
    nowMs,
    projects: [
      {
        id: 'p1',
        name: 'Turag Basin Audit',
        status: 'ACTIVE',
        objectives: 'Monitor DO',
        lastActivityAt: '2026-05-01T00:00:00Z',
        evidenceCount: 0,
        taskCount: 2,
      },
    ],
    tasks: [
      {
        id: 't1',
        title: 'Collect sample',
        projectId: 'p1',
        projectName: 'Turag Basin Audit',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        dueDate: '2026-06-01',
        primaryOwnerUserId: 'u1',
        incompleteDependencyCount: 1,
      },
    ],
    milestones: [
      {
        id: 'm1',
        title: 'Baseline Report',
        projectId: 'p1',
        projectName: 'Turag Basin Audit',
        status: 'IN_PROGRESS',
        dueDate: '2026-06-10',
        incompleteTaskCount: 1,
        requiresEvidence: true,
        linkedEvidenceCount: 0,
      },
    ],
    expiringGrants: [
      {
        id: 'g1',
        evidenceId: 'e1',
        evidenceTitle: 'Lab Sheet',
        expiresAt: '2026-06-18T00:00:00Z',
      },
    ],
    pendingInvitationsCount: 2,
  });

  assert.ok(insights.length >= 4);
  assert.ok(insights.every((i) => i.ruleDescription.length > 0 && i.destinationTab.length > 0));
  assert.ok(insights.some((i) => i.category === 'TASK_BOTTLENECK'));
  assert.ok(insights.some((i) => i.category === 'MILESTONE_RISK'));
  assert.ok(insights.some((i) => i.category === 'EVIDENCE_COVERAGE'));
  assert.ok(insights.some((i) => i.category === 'PERMISSION_REVIEW'));
});
