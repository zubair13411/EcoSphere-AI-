import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Filter,
  RotateCcw,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { PublicShell } from '../../components/layout';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Drawer,
  EmptyState,
  ErrorState,
  Panel,
  SearchField,
  Select,
  Skeleton,
  Tabs,
  type TabItem,
} from '../../components/ui';
import { DataProvenanceLabel } from '../../components/data';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import { fetchResearchItems, fetchResearcherProfiles, saveSearch } from './researchService';
import { formatTimestampPair } from '../../data/provenance';
import type { ResearcherProfileRecord, ResearchItemRecord } from '../../data/types';
import {
  countActiveResearchFilters,
  DEFAULT_RESEARCH_QUERY,
  filterAndSortResearchItems,
  filterResearcherProfiles,
  paginateList,
  parseResearchSearchParams,
  RESEARCH_CATEGORIES,
  resolveResearchDetailRoute,
  serializeResearchSearchParams,
  type ResearchQueryState,
  type ResearchSort,
  type ResearchTab,
} from './researchUtils';

const PAGE_SIZE = 6;

const FOR_RESEARCHERS_ITEMS = [
  {
    id: 'submit',
    title: 'How to submit a resource',
    summary: 'Researcher submits metadata, coverage & rights; Admin reviews and publishes.',
    body: 'Users with the Researcher role prepare a resource draft inside /app/research (type, title, authors, abstract, licence, source URL or file, coverage, and rights confirmation). Administrators review provenance and licensing metadata before publishing items into the public Research Hub.',
  },
  {
    id: 'access',
    title: 'Requesting researcher access',
    summary: 'Opt in during account creation or request role elevation from account settings.',
    body: 'Creating a standard account grants Member participation rights. Select "I am interested in researcher access" on Create Account or contact platform administrators with institutional or community-science context to review and grant Researcher access.',
  },
  {
    id: 'citation',
    title: 'Citation guidance & sample rules',
    summary: 'Verified records provide APA & BibTeX export; platform samples lock citation export.',
    body: 'Every genuine published article, dataset, or report carries explicit APA and BibTeX citation blocks with real DOIs when minted. Platform samples deliberately disable citation export so placeholder entries cannot be mis-cited.',
  },
  {
    id: 'licences',
    title: 'Open licence guide',
    summary: 'Clear open-data licensing: CC0-1.0 for datasets and CC-BY-4.0 for written guidance.',
    body: 'Every dataset and article requires an explicit licence before publication. Metadata templates use CC0-1.0 (public domain dedication) or CC-BY-4.0 (attribution required), matching source restrictions whenever an item links out to an external repository.',
  },
  {
    id: 'conventions',
    title: 'Data variable & provenance conventions',
    summary: 'UTC timestamps, units, explicit missing-value codes, and origin separation.',
    body: 'Datasets document every column inside a variable dictionary specifying machine name, plain description, SI or domain units, value type, and missing-value codes (NULL / —). Missing observations never default to 0, and simulated runs remain isolated from measured archives.',
  },
];

export const ResearchHubPage: React.FC = () => {
  const { isAuthenticated, isDemoMode } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const queryState = useMemo(
    () => parseResearchSearchParams(searchParams.toString()),
    [searchParams],
  );

  // Local input mirror for responsive typing before 300ms debounced URL sync
  const [searchInput, setSearchInput] = useState(queryState.q);
  useEffect(() => {
    setSearchInput(queryState.q);
  }, [queryState.q]);

  const [mobileFacetsOpen, setMobileFacetsOpen] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [allItems, setAllItems] = useState<ResearchItemRecord[]>([]);
  const [allResearchers, setAllResearchers] = useState<ResearcherProfileRecord[]>([]);
  const [saveSearchNotice, setSaveSearchNotice] = useState<string | null>(null);
  const [savingSearch, setSavingSearch] = useState(false);

  const loadResearch = useCallback(async () => {
    setStatus('loading');
    try {
      const [backendItems, backendResearchers] = await Promise.allSettled([
        fetchResearchItems({ limit: 100 }),
        fetchResearcherProfiles(),
      ]);

      let items: ResearchItemRecord[] = [];
      let researchers: ResearcherProfileRecord[] = [];

      if (backendItems.status === 'fulfilled') {
        items = backendItems.value.items as unknown as ResearchItemRecord[];
      } else if (isDemoMode) {
        items = await defaultDemoRepository.getResearchItems();
      } else {
        throw backendItems.reason instanceof Error
          ? backendItems.reason
          : new Error('Live research records are temporarily unavailable.');
      }

      if (backendResearchers.status === 'fulfilled') {
        researchers = backendResearchers.value as unknown as ResearcherProfileRecord[];
      } else if (isDemoMode) {
        researchers = await defaultDemoRepository.getResearcherProfiles();
      } else {
        throw backendResearchers.reason instanceof Error
          ? backendResearchers.reason
          : new Error('Live researcher profiles are temporarily unavailable.');
      }

      setAllItems(items);
      setAllResearchers(researchers);
      setStatus('ready');
    } catch {
      setAllItems([]);
      setAllResearchers([]);
      setStatus('error');
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadResearch();
  }, [loadResearch]);

  const commitQuery = useCallback(
    (patch: Partial<ResearchQueryState>, resetPage = true) => {
      const next: ResearchQueryState = {
        ...queryState,
        q: patch.q !== undefined ? patch.q : searchInput,
        ...patch,
        page: resetPage ? 1 : (patch.page ?? queryState.page),
      };
      const serialized = serializeResearchSearchParams(next);
      setSearchParams(new URLSearchParams(serialized), { replace: true });
    },
    [queryState, searchInput, setSearchParams],
  );

  const handleDebouncedSearch = useCallback(
    (nextValue: string) => {
      if (nextValue !== queryState.q) {
        commitQuery({ q: nextValue }, true);
      }
    },
    [commitQuery, queryState.q],
  );

  const clearAllFilters = () => {
    setSearchInput('');
    setSaveSearchNotice(null);
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const handleSaveCurrentSearch = async () => {
    if (!isAuthenticated) return;
    try {
      setSavingSearch(true);
      setSaveSearchNotice(null);
      const parts: string[] = [];
      if (queryState.q) parts.push(`"${queryState.q}"`);
      if (queryState.category) parts.push(queryState.category);
      if (queryState.region) parts.push(queryState.region);
      if (queryState.tab && queryState.tab !== 'all') parts.push(queryState.tab);
      const title = parts.length > 0 ? parts.join(' · ') : 'All Research Hub items';

      const queryObj: Record<string, string> = {};
      if (queryState.q) queryObj.q = queryState.q;
      if (queryState.tab && queryState.tab !== 'all') queryObj.tab = queryState.tab;
      if (queryState.category) queryObj.category = queryState.category;
      if (queryState.region) queryObj.region = queryState.region;
      if (queryState.year) queryObj.year = queryState.year;
      if (queryState.licence) queryObj.licence = queryState.licence;
      if (queryState.availability) queryObj.availability = queryState.availability;
      if (queryState.peerReviewStatus) queryObj.peerReviewStatus = queryState.peerReviewStatus;

      await saveSearch(title, queryObj);
      setSaveSearchNotice(`Saved search "${title}" to My Research.`);
    } catch (err: any) {
      setSaveSearchNotice(err.message || 'Could not save search.');
    } finally {
      setSavingSearch(false);
    }
  };

  // Derive facet option sets dynamically alongside the 10 standard §12.15 domain categories
  const facetOptions = useMemo(() => {
    const regions = Array.from(new Set(allItems.map((i) => i.region).filter(Boolean))) as string[];
    const years = Array.from(
      new Set(allItems.map((i) => String(i.year ?? i.publishedOn?.slice(0, 4) ?? '')).filter(Boolean)),
    ).sort((a, b) => Number(b) - Number(a));
    const licences = Array.from(new Set(allItems.map((i) => i.licence).filter(Boolean)));
    const availabilities = Array.from(
      new Set(allItems.map((i) => i.availability).filter(Boolean)),
    ) as string[];
    const peerStatuses = Array.from(
      new Set(allItems.map((i) => i.peerReviewStatus).filter(Boolean)),
    );
    return { regions, years, licences, availabilities, peerStatuses };
  }, [allItems]);

  // Compute tab counts respecting current search query + non-tab facets
  const tabCounts = useMemo(() => {
    const baseState: ResearchQueryState = { ...queryState, tab: 'all', page: 1 };
    const baseMatched = filterAndSortResearchItems(allItems, baseState);
    return {
      all: baseMatched.length,
      article: baseMatched.filter((i) => i.type === 'article').length,
      report: baseMatched.filter((i) => i.type === 'report').length,
      dataset: baseMatched.filter((i) => i.type === 'dataset').length,
      project: baseMatched.filter((i) => i.type === 'project').length,
      publication: baseMatched.filter((i) => i.type === 'publication').length,
      references: baseMatched.filter(
        (i) => i.type === 'report' || i.type === 'publication' || i.type === 'article',
      ).length,
      researchers: filterResearcherProfiles(allResearchers, queryState.q, queryState.category).length,
    };
  }, [allItems, allResearchers, queryState]);

  const tabItems: TabItem[] = [
    { id: 'all', label: 'All', count: tabCounts.all },
    { id: 'article', label: 'Articles', count: tabCounts.article },
    { id: 'report', label: 'Reports', count: tabCounts.report },
    { id: 'dataset', label: 'Datasets', count: tabCounts.dataset },
    { id: 'project', label: 'Projects', count: tabCounts.project },
    { id: 'publication', label: 'Publications', count: tabCounts.publication },
    { id: 'references', label: 'References', count: tabCounts.references },
    { id: 'researchers', label: 'Researchers', count: tabCounts.researchers },
  ];

  const matchingItems = useMemo(
    () =>
      queryState.tab === 'researchers'
        ? []
        : filterAndSortResearchItems(allItems, queryState),
    [allItems, queryState],
  );

  const matchingResearchers = useMemo(
    () =>
      queryState.tab === 'researchers'
        ? filterResearcherProfiles(allResearchers, queryState.q, queryState.category)
        : [],
    [allResearchers, queryState.tab, queryState.q, queryState.category],
  );

  const paginatedItems = useMemo(
    () => paginateList(matchingItems, queryState.page, PAGE_SIZE),
    [matchingItems, queryState.page],
  );

  const paginatedResearchers = useMemo(
    () => paginateList(matchingResearchers, queryState.page, PAGE_SIZE),
    [matchingResearchers, queryState.page],
  );

  const activeFilterCount = countActiveResearchFilters(queryState);
  const submitResourceHref = isAuthenticated
    ? '/app/research'
    : '/sign-in?returnTo=%2Fapp%2Fresearch';

  const currentSearchQueryString = location.search;

  const renderFacetControls = () => (
    <div className="space-y-4">
      <Select
        label="Category"
        value={queryState.category}
        onChange={(e) => commitQuery({ category: e.target.value })}
        options={[
          { value: '', label: 'All 10 research domains' },
          ...RESEARCH_CATEGORIES.map((cat) => ({ value: cat, label: cat })),
        ]}
      />

      <Select
        label="Region"
        value={queryState.region}
        onChange={(e) => commitQuery({ region: e.target.value })}
        options={[
          { value: '', label: 'All regions' },
          ...facetOptions.regions.map((r) => ({ value: r, label: r })),
        ]}
      />

      <Select
        label="Year"
        value={queryState.year}
        onChange={(e) => commitQuery({ year: e.target.value })}
        options={[
          { value: '', label: 'Any year' },
          ...facetOptions.years.map((y) => ({ value: y, label: y })),
        ]}
      />

      <Select
        label="Licence"
        value={queryState.licence}
        onChange={(e) => commitQuery({ licence: e.target.value })}
        options={[
          { value: '', label: 'All licences' },
          ...facetOptions.licences.map((lic) => ({ value: lic, label: lic })),
        ]}
      />

      <Select
        label="Availability"
        value={queryState.availability}
        onChange={(e) => commitQuery({ availability: e.target.value })}
        options={[
          { value: '', label: 'Any availability' },
          ...facetOptions.availabilities.map((a) => ({ value: a, label: a })),
        ]}
      />

      <Select
        label="Peer-review status"
        value={queryState.peerReviewStatus}
        onChange={(e) => commitQuery({ peerReviewStatus: e.target.value })}
        options={[
          { value: '', label: 'Any status' },
          ...facetOptions.peerStatuses.map((s) => ({ value: s, label: s })),
        ]}
      />

      {(activeFilterCount > 0 || queryState.q) && (
        <Button
          variant="tertiary"
          size="sm"
          fullWidth
          onClick={clearAllFilters}
          leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}
        >
          Clear filters
        </Button>
      )}
    </div>
  );

  const totalResultCount =
    queryState.tab === 'researchers' ? matchingResearchers.length : matchingItems.length;
  const activePagination = queryState.tab === 'researchers' ? paginatedResearchers : paginatedItems;

  return (
    <PublicShell>
      <div className="space-y-10 md:space-y-12">
        {/* Title + DEMO Notice + Submit Action (§9.5, §12.15) */}
        <header className="space-y-4 border-b border-[var(--color-border-subtle)] pb-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-eyebrow text-[var(--color-text-accent)]">
              Open Environmental Research Hub
            </span>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-2 max-w-[68ch]">
              <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
                Research Hub: open sample datasets, articles &amp; projects
              </h1>
              <p className="type-body-l text-[var(--color-text-secondary)]">
                Find, understand, and inspect schema documentation, variable dictionaries, and open
                licences across all sample records.
              </p>
            </div>

            <Link to={submitResourceHref} className="shrink-0">
              <Button variant="secondary" size="md" leadingIcon={<FilePlus2 className="h-4 w-4" />}>
                Submit resource
              </Button>
            </Link>
          </div>
        </header>

        {/* Search + Type Tabs (§9.5, §12.15) — Sticky search on mobile */}
        <section aria-label="Research search and navigation" className="space-y-4">
          <div className="sticky top-[72px] z-[calc(var(--z-sticky)-1)] lg:static bg-[var(--color-bg-canvas)]/95 backdrop-blur-xs py-2 lg:py-0 space-y-3">
            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
              <div className="flex-1">
                <SearchField
                  label="Search research articles, datasets, variables, authors, or regions"
                  value={searchInput}
                  onChange={setSearchInput}
                  onDebouncedChange={handleDebouncedSearch}
                  size="lg"
                  placeholder="Search by keyword, variable (e.g. ph, pm25), author, or basin..."
                />
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={() => setMobileFacetsOpen(true)}
                  leadingIcon={<Filter className="h-4 w-4" />}
                  className="lg:hidden shrink-0"
                >
                  Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                </Button>

                {queryState.tab !== 'researchers' && (
                  <div className="w-[175px] shrink-0">
                    <Select
                      label="Sort results"
                      aria-label="Sort results"
                      value={queryState.sort}
                      onChange={(e) => commitQuery({ sort: e.target.value as ResearchSort })}
                      options={[
                        { value: 'relevance', label: 'Sort: Relevance' },
                        { value: 'newest', label: 'Sort: Newest' },
                      ]}
                      className="[&>label]:sr-only"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          <Tabs
            ariaLabel="Research resource types"
            items={tabItems}
            activeId={queryState.tab}
            onChange={(nextTab) => commitQuery({ tab: nextTab as ResearchTab }, true)}
          />

          <Drawer
            isOpen={mobileFacetsOpen}
            onClose={() => setMobileFacetsOpen(false)}
            title="Filter research resources"
            description="Narrow results by environmental category, region, year, licence, and review status."
            placement="bottom"
            footer={
              <>
                <Button variant="secondary" onClick={clearAllFilters}>
                  Clear all
                </Button>
                <Button variant="primary" onClick={() => setMobileFacetsOpen(false)}>
                  Show {totalResultCount} {totalResultCount === 1 ? 'result' : 'results'}
                </Button>
              </>
            }
          >
            {renderFacetControls()}
          </Drawer>
        </section>

        {/* Main 3 / 9 Directory Split (§12.15) */}
        {status === 'loading' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="hidden lg:block lg:col-span-3">
              <Skeleton shape="panel" />
            </div>
            <div className="lg:col-span-9 space-y-4">
              <Skeleton shape="panel" />
              <Skeleton shape="panel" />
              <Skeleton shape="panel" />
            </div>
          </div>
        ) : status === 'error' ? (
          <ErrorState
            variant="panel"
            kind="network"
            message="Could not load Research Hub entries. Your search query and selected filters have been kept."
            onRetry={() => void loadResearch()}
          />
        ) : allItems.length === 0 ? (
          <EmptyState
            variant="panel"
            icon="contour"
            title="No research items have been published yet."
            reason="Researchers submit items through the workspace, and administrators verify metadata and licences before public listing."
            action={{ label: 'Reload index', onClick: () => void loadResearch() }}
          />
        ) : (
          <section aria-label="Research directory results" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Desktop Facet Sidebar (3 columns) */}
            <aside
              aria-label="Category and metadata facets"
              className="hidden lg:block lg:col-span-3 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-5 sticky top-24 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] pb-2.5">
                <span className="type-eyebrow text-[var(--color-text-accent)]">Facets</span>
                {activeFilterCount > 0 && (
                  <span className="type-mono-s text-[var(--color-text-muted)]">
                    {activeFilterCount} active
                  </span>
                )}
              </div>
              {renderFacetControls()}
            </aside>

            {/* Results Editorial Column (9 columns, Editorial Rows per §12.15) */}
            <div className="lg:col-span-9 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--color-border-subtle)]">
                <p className="type-body-s text-[var(--color-text-secondary)]" aria-live="polite">
                  Showing{' '}
                  <strong className="text-[var(--color-text-primary)]">{totalResultCount}</strong>{' '}
                  {queryState.tab === 'researchers'
                    ? totalResultCount === 1
                      ? 'sample researcher profile'
                      : 'sample researcher profiles'
                    : totalResultCount === 1
                      ? 'sample resource'
                      : 'sample resources'}
                  {queryState.q ? ` for “${queryState.q}”` : ''}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {isAuthenticated && (activeFilterCount > 0 || queryState.q || queryState.tab !== DEFAULT_RESEARCH_QUERY.tab) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={savingSearch}
                      onClick={() => void handleSaveCurrentSearch()}
                      leadingIcon={<Bookmark className="h-3.5 w-3.5" />}
                    >
                      {savingSearch ? 'Saving...' : 'Save search'}
                    </Button>
                  )}
                  {(activeFilterCount > 0 || queryState.q || queryState.tab !== DEFAULT_RESEARCH_QUERY.tab) && (
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={clearAllFilters}
                      leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    >
                      Reset search &amp; filters
                    </Button>
                  )}
                </div>
              </div>
              {saveSearchNotice && (
                <Alert tone="info" title="Search saved" message={saveSearchNotice} />
              )}

              {queryState.tab === 'researchers' ? (
                matchingResearchers.length === 0 ? (
                  <EmptyState
                    variant="panel"
                    icon="search"
                    title={
                      queryState.q
                        ? `No items match '${queryState.q}'.`
                        : 'No researcher profiles match the active filters.'
                    }
                    reason="Remove the category filter or broaden your search keywords."
                    action={{ label: 'Clear filters', onClick: clearAllFilters }}
                  />
                ) : (
                  <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] bg-[var(--color-bg-surface)]">
                    {paginatedResearchers.items.map((profile) => (
                      <li key={profile.id} className="p-5 md:p-6 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
                              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Sample researcher profile
                            </span>
                          </div>
                          <span className="type-mono-s text-[var(--color-text-muted)]">
                            {profile.authoredItemIds.length} sample items
                          </span>
                        </div>

                        <div>
                          <h2 className="type-heading-m text-[var(--color-text-primary)]">
                            <Link
                              to={`/research/researchers/${profile.id}`}
                              state={{ fromSearch: currentSearchQueryString }}
                              className="hover:text-[var(--color-action-primary)] hover:underline underline-offset-4"
                            >
                              {profile.name}
                            </Link>
                          </h2>
                          <p className="type-body-s text-[var(--color-text-secondary)]">
                            {profile.selfDeclaredAffiliation} · Focus: {profile.regionFocus}
                          </p>
                        </div>

                        <p className="type-body-s text-[var(--color-text-secondary)] max-w-[70ch]">
                          {profile.bio}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <span className="type-body-s text-[var(--color-text-muted)]">
                            Expertise: {profile.expertise.join(' · ')}
                          </span>
                          <Link
                            to={`/research/researchers/${profile.id}`}
                            state={{ fromSearch: currentSearchQueryString }}
                            className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4"
                          >
                            View profile <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      </li>
                    ))}
                  </ul>
                )
              ) : matchingItems.length === 0 ? (
                <EmptyState
                  variant="panel"
                  icon="search"
                  title={
                    queryState.q
                      ? `No items match '${queryState.q}'.`
                      : 'No research items match the selected filters.'
                  }
                  reason="Suggestions: remove a category or licence filter, or broaden dates."
                  action={{ label: 'Clear filters', onClick: clearAllFilters }}
                />
              ) : (
                <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] bg-[var(--color-bg-surface)]">
                  {paginatedItems.items.map((item) => {
                    const detailHref = resolveResearchDetailRoute(item);
                    const dateLabel = item.publishedOn ?? formatTimestampPair(item.observedAt).shortDate;
                    return (
                      <li key={item.id} className="p-5 md:p-6 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="type-eyebrow text-[var(--color-text-accent)]">
                              {item.type}
                            </span>
                            {item.researchCategory && (
                              <span className="type-body-s text-[var(--color-text-muted)]">
                                · {item.researchCategory}
                              </span>
                            )}
                            <span className="type-mono-s text-[var(--color-text-muted)]">
                              · {dateLabel}
                            </span>
                          </div>
                          <Badge text={item.peerReviewStatus} tone="neutral" size="sm" />
                        </div>

                        <h2 className="type-heading-m text-[var(--color-text-primary)]">
                          <Link
                            to={detailHref}
                            state={{ fromSearch: currentSearchQueryString }}
                            className="hover:text-[var(--color-action-primary)] hover:underline underline-offset-4"
                          >
                            {item.title}
                          </Link>
                        </h2>

                        <p className="type-body-s text-[var(--color-text-secondary)] max-w-[74ch]">
                          {item.abstract}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <DataProvenanceLabel
                            provenance={{
                              origin: item.origin,
                              sourceName: item.sourceName,
                              observedAt: item.observedAt,
                              isDemo: item.isDemo,
                              isSimulated: item.isSimulated,
                              quality: item.quality,
                            }}
                            variant="inline"
                            showQuality={false}
                            showConfidence={false}
                          />

                          <div className="flex flex-wrap items-center gap-3 type-body-s text-[var(--color-text-muted)]">
                            <span className="type-mono-s">{item.licence}</span>
                            <Link
                              to={detailHref}
                              state={{ fromSearch: currentSearchQueryString }}
                              className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4"
                            >
                              Open record <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {/* Pagination Controls */}
              {activePagination.totalPages > 1 && (
                <nav
                  aria-label="Research results pagination"
                  className="flex flex-wrap items-center justify-between gap-3 pt-2"
                >
                  <span className="type-body-s text-[var(--color-text-muted)]">
                    Page {activePagination.currentPage} of {activePagination.totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={activePagination.currentPage <= 1}
                      onClick={() =>
                        commitQuery({ page: activePagination.currentPage - 1 }, false)
                      }
                      leadingIcon={<ChevronLeft className="h-4 w-4" />}
                    >
                      Previous
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={activePagination.currentPage >= activePagination.totalPages}
                      onClick={() =>
                        commitQuery({ page: activePagination.currentPage + 1 }, false)
                      }
                      trailingIcon={<ChevronRight className="h-4 w-4" />}
                    >
                      Next
                    </Button>
                  </div>
                </nav>
              )}
            </div>
          </section>
        )}

        {/* "For Researchers" Guidance Section (§9.5 — structured panel on md+, accordion on mobile) */}
        <section
          aria-labelledby="for-researchers-heading"
          className="rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-editorial)] p-6 md:p-8 space-y-6"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[var(--color-border-strong)]/60 pb-4">
            <div className="space-y-1.5">
              <span className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                For researchers
              </span>
              <h2 id="for-researchers-heading" className="type-display-s text-[var(--color-text-primary)]">
                Submission standards, access, licences &amp; citation conventions
              </h2>
            </div>

            <Link to={submitResourceHref}>
              <Button variant="primary" size="md" leadingIcon={<FilePlus2 className="h-4 w-4" />}>
                Open submission workflow
              </Button>
            </Link>
          </div>

          <Alert
            tone="info"
            title="Publication workflow and citation boundaries"
            message="Researchers prepare drafts inside the signed-in workspace, and Administrators publish accepted records after checking licence, origin, and variable dictionary completeness. Sample entries never mint real DOIs."
          />

          {/* Desktop/Tablet grid (md+) */}
          <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {FOR_RESEARCHERS_ITEMS.map((guide) => (
              <Panel key={guide.id} title={guide.title}>
                <p className="type-body-s text-[var(--color-text-secondary)]">{guide.body}</p>
              </Panel>
            ))}
          </div>

          {/* Mobile Accordion (< md, per §9.5) */}
          <div className="md:hidden">
            <Accordion
              allowMultiple
              defaultOpenIds={['submit']}
              items={FOR_RESEARCHERS_ITEMS.map((guide) => ({
                id: guide.id,
                title: guide.title,
                summary: guide.summary,
                content: <p className="type-body-s text-[var(--color-text-secondary)]">{guide.body}</p>,
              }))}
            />
          </div>
        </section>
      </div>
    </PublicShell>
  );
};
