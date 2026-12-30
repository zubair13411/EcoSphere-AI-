import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const rulesText = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.join(root, 'firebase-blueprint.json'), 'utf8'));
const storageRules = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');

test('firestore.rules enforces Eight Pillars and covers all blueprint collections', () => {
  assert.match(rulesText, /rules_version = '2';/);
  assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rulesText, /function isValidId\(id\)/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time|incoming\(\)\.receivedAt == request\.time/);

  const blueprintPaths = Object.keys(blueprint.firestore);
  for (const p of blueprintPaths) {
    const seg = p.split('/').filter((s) => s && !s.startsWith('{')).pop();
    assert.ok(seg && rulesText.includes(`match /${seg}/`), `Missing match block for ${p}`);
  }
});

test('Dirty Dozen security assertions are encoded in firestore.rules & storage.rules', () => {
  // Author self-review block
  assert.match(rulesText, /\.data\.ownerUid != request\.auth\.uid/);
  // Immutable reviews, trustScoreHistory, auditEvents
  assert.match(rulesText, /match \/verificationReviews\/\{reviewId\}[\s\S]*allow update, delete: if false;/);
  assert.match(rulesText, /match \/trustScoreHistory\/\{historyId\}[\s\S]*allow update, delete: if false;/);
  assert.match(rulesText, /match \/auditEvents\/\{eventId\}[\s\S]*allow update, delete: if false;/);
  // PII split collections
  assert.match(rulesText, /match \/private\/\{docId\}/);
  assert.match(rulesText, /match \/privateData\/\{docId\}/);
  // Storage rules isolate private originals and require EXIF stripped on public derivatives
  assert.match(storageRules, /match \/evidence-originals\/\{ownerUid\}/);
  assert.match(storageRules, /request\.resource\.metadata\['exifStripped'\] == 'true'/);
});
