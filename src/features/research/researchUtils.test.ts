import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_RESEARCH_ITEMS, DEMO_RESEARCHERS } from '../../data/demo/demoFixtures';
import {
  buildCitationText,
  countActiveResearchFilters,
  DEFAULT_RESEARCH_QUERY,
  filterAndSortResearchItems,
  filterResearcherProfiles,
  paginateList,
  parseResearchSearchParams,
  serializeResearchSearchParams,
} from './researchUtils';

test('URL search params serialize and parse cleanly to preserve filters across detail navigation', () => {
  const serialized = serializeResearchSearchParams({
    ...DEFAULT_RESEARCH_QUERY,
    q: 'turbidity',
    tab: 'dataset',
    category: 'Water Quality',
    year: '2026',
    sort: 'newest',
    page: 2,
  });

  const parsed = parseResearchSearchParams(`?${serialized}`);
  assert.equal(parsed.q, 'turbidity');
  assert.equal(parsed.tab, 'dataset');
  assert.equal(parsed.category, 'Water Quality');
  assert.equal(parsed.year, '2026');
  assert.equal(parsed.sort, 'newest');
  assert.equal(parsed.page, 2);
  assert.equal(countActiveResearchFilters(parsed), 2);
});

test('filterAndSortResearchItems filters by query, type, category, and year deterministically', () => {
  const datasets = filterAndSortResearchItems(DEMO_RESEARCH_ITEMS, {
    ...DEFAULT_RESEARCH_QUERY,
    tab: 'dataset',
  });
  assert.ok(datasets.length >= 3);
  assert.ok(datasets.every((item) => item.type === 'dataset'));

  const waterSearch = filterAndSortResearchItems(DEMO_RESEARCH_ITEMS, {
    ...DEFAULT_RESEARCH_QUERY,
    q: 'turbidity',
    category: 'Water Quality',
  });
  assert.equal(waterSearch.length, 1);
  assert.equal(waterSearch[0].id, 'DEMO_RES_01');

  const emptySearch = filterAndSortResearchItems(DEMO_RESEARCH_ITEMS, {
    ...DEFAULT_RESEARCH_QUERY,
    q: 'nonexistent-keyword-xyz',
  });
  assert.equal(emptySearch.length, 0);
});

test('buildCitationText strictly disables citations for DEMO items (§12.15)', () => {
  const demoCitation = buildCitationText(DEMO_RESEARCH_ITEMS[0], 'apa');
  assert.equal(demoCitation.enabled, false);
  assert.equal(demoCitation.text, null);
  assert.ok(demoCitation.disabledReason?.includes('DEMO'));

  const realLikeItem = {
    ...DEMO_RESEARCH_ITEMS[0],
    isDemo: false,
    doi: '10.1234/example',
  };
  const realApa = buildCitationText(realLikeItem, 'apa');
  assert.equal(realApa.enabled, true);
  assert.ok(realApa.text?.includes('10.1234/example'));
});

test('filterResearcherProfiles and paginateList work without invented metrics', () => {
  const matched = filterResearcherProfiles(DEMO_RESEARCHERS, 'Watershed');
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, 'demo-researcher-1');

  const page = paginateList(DEMO_RESEARCH_ITEMS, 2, 4);
  assert.equal(page.currentPage, 2);
  assert.ok(page.items.length >= 1);
  assert.equal(page.totalItems, DEMO_RESEARCH_ITEMS.length);
});
