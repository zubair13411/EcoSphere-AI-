import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_IMPACT_RECORDS } from '../../data/demo/demoFixtures';
import {
  filterFaqEntries,
  filterImpactRecords,
  formatContributorSummary,
  INITIAL_CONTACT_VALUES,
  shouldMaskContributorDetail,
  validateContactForm,
} from './publicLogic';

test('validateContactForm enforces required fields per tab without false passes', () => {
  const generalErrors = validateContactForm('general', INITIAL_CONTACT_VALUES);
  assert.ok(generalErrors.name);
  assert.ok(generalErrors.email);
  assert.ok(generalErrors.subject);
  assert.ok(generalErrors.message);
  assert.ok(generalErrors.consent);

  const validSupport = validateContactForm('support', {
    ...INITIAL_CONTACT_VALUES,
    email: 'tester@example.org',
    problemType: 'Bug or visual error',
    message: 'The station table filter did not reset cleanly.',
    consent: true,
  });
  assert.deepEqual(validSupport, {});

  const partnerMissingOrg = validateContactForm('partnership', {
    ...INITIAL_CONTACT_VALUES,
    name: 'Tester',
    email: 'tester@example.org',
    areaOfInterest: 'Water monitoring pilot',
    message: 'Checking partnership inquiry validation flow.',
    consent: true,
  });
  assert.ok(partnerMissingOrg.organisation);
});

test('small contributor groups (< 5) are masked to protect privacy (§9.4)', () => {
  assert.equal(shouldMaskContributorDetail(3), true);
  assert.equal(shouldMaskContributorDetail(4), true);
  assert.equal(shouldMaskContributorDetail(5), false);
  assert.equal(shouldMaskContributorDetail(null), true);
  assert.ok(formatContributorSummary(3).includes('Fewer than 5 contributors'));
  assert.ok(formatContributorSummary(6).includes('6 contributors'));
});

test('filterImpactRecords filters cleanly by area and category and filterFaqEntries narrows questions', () => {
  const waterOnly = filterImpactRecords(DEMO_IMPACT_RECORDS, {
    region: 'all',
    category: 'water',
    period: 'all',
  });
  assert.equal(waterOnly.length, 1);
  assert.equal(waterOnly[0].id, 'DEMO_IMP_02');

  const faqs = filterFaqEntries(
    [
      { id: '1', topic: 'Data', question: 'What data is real?', answer: 'Currently demo mode.' },
      { id: '2', topic: 'Safety', question: 'Is it an emergency service?', answer: 'No.' },
    ],
    'emergency',
  );
  assert.equal(faqs.length, 1);
  assert.equal(faqs[0].id, '2');
});
