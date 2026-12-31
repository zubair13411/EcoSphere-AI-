import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Download,
  ExternalLink,
  Flag,
  Lock,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { PublicShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Breadcrumbs,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  Panel,
  Skeleton,
  TextArea,
} from '../../components/ui';
import {
  CitationBlock,
  DataProvenanceLabel,
  ProvenanceSummary,
} from '../../components/data';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import {
  checkItemSaved,
  fetchResearchItemDetail,
  fetchResearchItems,
  fetchResearcherProfile,
  reportBrokenLink,
  saveItem,
  unsaveItem,
} from './researchService';
import { formatTimestampPair } from '../../data/provenance';
import type { ResearcherProfileRecord, ResearchItemRecord } from '../../data/types';
import { resolveResearchDetailRoute } from './researchUtils';

interface LocationStateWithBack {
  fromSearch?: string;
}

function useBackToHubHref(): string {
  const location = useLocation();
  const state = location.state as LocationStateWithBack | null;
  if (state?.fromSearch && state.fromSearch.startsWith('?')) {
    return `/research${state.fromSearch}`;
  }
  return '/research';
}

/* ==========================================================================
   Shared Save / Bookmark Action (§12.15)
   ========================================================================== */
const SaveResearchItemButton: React.FC<{ itemId: string }> = ({ itemId }) => {
  const { isAuthenticated } = useAuth();
  const [isSaved, setIsSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !itemId) return;
    let active = true;
    void checkItemSaved(itemId).then((res) => {
      if (active) setIsSaved(res);
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, itemId]);

  if (!isAuthenticated) {
    return (
      <Link to={`/sign-in?returnTo=${encodeURIComponent(window.location.pathname)}`}>
        <Button variant="secondary" size="sm" leadingIcon={<Bookmark className="h-3.5 w-3.5" />}>
          Save item
        </Button>
      </Link>
    );
  }

  return (
    <Button
      variant={isSaved ? 'primary' : 'secondary'}
      size="sm"
      disabled={busy}
      onClick={async () => {
        try {
          setBusy(true);
          if (isSaved) {
            await unsaveItem(itemId);
            setIsSaved(false);
          } else {
            await saveItem(itemId);
            setIsSaved(true);
          }
        } finally {
          setBusy(false);
        }
      }}
      leadingIcon={
        isSaved ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />
      }
    >
      {isSaved ? 'Saved' : 'Save item'}
    </Button>
  );
};

/* ==========================================================================
   Shared Broken-Link Report Dialog (§12.15: Report link problem action)
   ========================================================================== */
const ReportLinkProblemButton: React.FC<{ itemId: string; resourceTitle: string; sourceUrl: string }> = ({
  itemId,
  resourceTitle,
  sourceUrl,
}) => {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [reported, setReported] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          setReported(false);
          setErrorMsg(null);
          setOpen(true);
        }}
        leadingIcon={<Flag className="h-3.5 w-3.5" />}
      >
        Report link problem
      </Button>

      <Dialog
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Report broken external source link"
        description={`Resource: ${resourceTitle}`}
        size="sm"
        isForm
        footer={
          reported ? (
            <Button variant="primary" onClick={() => setOpen(false)}>
              Done
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={submitting}
                onClick={async () => {
                  try {
                    setSubmitting(true);
                    setErrorMsg(null);
                    await reportBrokenLink(itemId, note);
                    setReported(true);
                  } catch (err: any) {
                    setErrorMsg(err?.message || 'Could not log link problem right now.');
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                {submitting ? 'Logging...' : 'Log link issue'}
              </Button>
            </>
          )
        }
      >
        {reported ? (
          <Alert
            tone="info"
            title="Link issue recorded"
            message="The broken source link report has been recorded. Administrators review broken source URLs before refreshing metadata."
          />
        ) : (
          <div className="space-y-4">
            {errorMsg && (
              <Alert tone="error" title="Could not submit report" message={errorMsg} />
            )}
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Flagged URL:{' '}
              <span className="type-mono-s text-[var(--color-text-primary)] break-all">
                {sourceUrl}
              </span>
            </p>
            <TextArea
              label="What failed when opening the link?"
              isOptional
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. HTTP 404 or certificate warning"
              maxLength={400}
            />
          </div>
        )}
      </Dialog>
    </>
  );
};

/* ==========================================================================
   1. Article / Report / Publication Detail — /research/articles/:articleId
   ========================================================================== */
export const ResearchArticleDetailPage: React.FC = () => {
  const { isDemoMode } = useAuth();
  const { articleId } = useParams<{ articleId: string }>();
  const backHref = useBackToHubHref();
  const location = useLocation();

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [item, setItem] = useState<ResearchItemRecord | null>(null);
  const [relatedDatasets, setRelatedDatasets] = useState<ResearchItemRecord[]>([]);

  const loadArticle = useCallback(async () => {
    if (!articleId) return;
    setStatus('loading');
    try {
      let found: ResearchItemRecord | null = null;
      try {
        found = (await fetchResearchItemDetail(articleId)) as unknown as ResearchItemRecord;
      } catch (liveError) {
        if (!isDemoMode) throw liveError;
        found = await defaultDemoRepository.getResearchItemById(articleId);
      }
      setItem(found);
      if (found?.relatedDatasetIds && found.relatedDatasetIds.length > 0) {
        let all: ResearchItemRecord[] = [];
        try {
          const res = await fetchResearchItems({ limit: 100 });
          all = res.items as unknown as ResearchItemRecord[];
        } catch (liveError) {
          if (!isDemoMode) throw liveError;
          all = await defaultDemoRepository.getResearchItems();
        }
        setRelatedDatasets(all.filter((d) => found?.relatedDatasetIds?.includes(d.id)));
      } else {
        setRelatedDatasets([]);
      }
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [articleId, isDemoMode]);

  useEffect(() => {
    void loadArticle();
  }, [loadArticle]);

  return (
    <PublicShell>
      {status === 'loading' ? (
        <div className="space-y-6">
          <Skeleton shape="text" />
          <Skeleton shape="panel" />
        </div>
      ) : status === 'error' ? (
        <ErrorState
          variant="page"
          kind="network"
          message="Could not load research article details."
          onRetry={() => void loadArticle()}
        />
      ) : !item ? (
        <EmptyState
          variant="page"
          icon="search"
          title="Research article not found"
          reason={`No sample article, report, or publication matched ID "${articleId}".`}
          action={{ label: 'Return to Research Hub', onClick: () => window.history.back() }}
        />
      ) : (
        <article className="space-y-8 md:space-y-10">
          <div className="space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: 'Research Hub', href: backHref },
                { label: item.title },
              ]}
            />
            <Link
              to={backHref}
              className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Research Hub results
            </Link>
          </div>

          {/* Header */}
          <header className="space-y-4 border-b border-[var(--color-border-subtle)] pb-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="type-eyebrow text-[var(--color-text-accent)]">{item.type}</span>
                {item.researchCategory && (
                  <span className="type-body-s text-[var(--color-text-muted)]">
                    · {item.researchCategory}
                  </span>
                )}
                <Badge text={item.peerReviewStatus} tone="neutral" size="sm" />
              </div>
              <SaveResearchItemButton itemId={item.id} />
            </div>

            <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none max-w-[34ch]">
              {item.title}
            </h1>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 type-body-s text-[var(--color-text-secondary)]">
              <span>
                <strong className="text-[var(--color-text-primary)]">Authors:</strong>{' '}
                {item.authors.join(', ')}
              </span>
              <span>
                <strong className="text-[var(--color-text-primary)]">Published:</strong>{' '}
                <span className="type-mono-s">{item.publishedOn ?? formatTimestampPair(item.observedAt).shortDate}</span>
              </span>
              <span>
                <strong className="text-[var(--color-text-primary)]">Licence:</strong>{' '}
                <span className="type-mono-s">{item.licence}</span>
              </span>
            </div>

            <DataProvenanceLabel
              provenance={{
                origin: item.origin,
                sourceName: item.sourceName,
                observedAt: item.observedAt,
                isDemo: item.isDemo,
                isSimulated: item.isSimulated,
                quality: item.quality,
              }}
              size="sm"
            />
          </header>

          {/* Body + Sticky TOC (lg+) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
            {item.bodySections && item.bodySections.length > 0 && (
              <aside
                aria-label="Article table of contents"
                className="lg:col-span-4 lg:sticky lg:top-24 p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3"
              >
                <span className="type-eyebrow text-[var(--color-text-accent)]">Contents</span>
                <nav>
                  <ul className="space-y-2 type-body-s">
                    <li>
                      <a href="#abstract" className="text-[var(--color-text-secondary)] hover:text-[var(--color-link)] hover:underline">
                        Abstract
                      </a>
                    </li>
                    {item.bodySections.map((sec) => (
                      <li key={sec.id}>
                        <a
                          href={`#${sec.id}`}
                          className="text-[var(--color-text-secondary)] hover:text-[var(--color-link)] hover:underline"
                        >
                          {sec.heading}
                        </a>
                      </li>
                    ))}
                    {item.limitations && (
                      <li>
                        <a href="#limitations" className="text-[var(--color-text-secondary)] hover:text-[var(--color-link)] hover:underline">
                          Limitations
                        </a>
                      </li>
                    )}
                    <li>
                      <a href="#citation" className="text-[var(--color-text-secondary)] hover:text-[var(--color-link)] hover:underline">
                        Citation &amp; datasets
                      </a>
                    </li>
                  </ul>
                </nav>
              </aside>
            )}

            <div className={item.bodySections && item.bodySections.length > 0 ? 'lg:col-span-8 space-y-8' : 'lg:col-span-10 space-y-8'}>
              <section id="abstract" className="space-y-2 max-w-[68ch]">
                <h2 className="type-heading-m text-[var(--color-text-primary)]">Abstract</h2>
                <p className="type-body-l text-[var(--color-text-secondary)]">{item.abstract}</p>
              </section>

              {item.bodySections?.map((sec) => (
                <section key={sec.id} id={sec.id} className="space-y-3 max-w-[68ch]">
                  <h2 className="type-heading-m text-[var(--color-text-primary)]">{sec.heading}</h2>
                  {sec.paragraphs.map((p, idx) => (
                    <p key={idx} className="type-body-m text-[var(--color-text-secondary)]">
                      {p}
                    </p>
                  ))}
                </section>
              ))}

              {item.figures && item.figures.length > 0 && (
                <section className="space-y-4 max-w-[68ch]">
                  {item.figures.map((fig, idx) => (
                    <figure
                      key={idx}
                      className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/55 space-y-2"
                    >
                      <figcaption className="type-heading-s text-[var(--color-text-primary)]">
                        {fig.caption}
                      </figcaption>
                      <p className="type-body-s text-[var(--color-text-secondary)]">
                        {fig.description}
                      </p>
                    </figure>
                  ))}
                </section>
              )}

              {item.limitations && (
                <section
                  id="limitations"
                  className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-editorial)] space-y-2 max-w-[68ch]"
                >
                  <span className="type-eyebrow text-[var(--color-text-accent)]">
                    Methodological limitations
                  </span>
                  <p className="type-body-s text-[var(--color-text-secondary)]">{item.limitations}</p>
                </section>
              )}

              {item.references && item.references.length > 0 && (
                <section className="space-y-2 max-w-[68ch]">
                  <h2 className="type-heading-m text-[var(--color-text-primary)]">References</h2>
                  <ol className="list-decimal pl-5 space-y-1.5 type-body-s text-[var(--color-text-secondary)]">
                    {item.references.map((ref, idx) => (
                      <li key={idx}>{ref}</li>
                    ))}
                  </ol>
                </section>
              )}

              <section id="citation" className="space-y-6 max-w-[68ch]">
                <CitationBlock item={item} />

                {relatedDatasets.length > 0 && (
                  <Panel eyebrow="Linked evidence" title="Related datasets">
                    <ul className="divide-y divide-[var(--color-border-subtle)]">
                      {relatedDatasets.map((ds) => (
                        <li key={ds.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <Link
                              to={resolveResearchDetailRoute(ds)}
                              state={{ fromSearch: (location.state as LocationStateWithBack | null)?.fromSearch }}
                              className="type-heading-s text-[var(--color-link)] hover:underline underline-offset-4"
                            >
                              {ds.title}
                            </Link>
                            <p className="type-body-s text-[var(--color-text-muted)]">{ds.licence}</p>
                          </div>
                          <ArrowRight className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}

                {item.researcherIds && item.researcherIds.length > 0 && (
                  <div className="flex flex-wrap items-center gap-3 type-body-s">
                    <span className="text-[var(--color-text-muted)]">Sample author profiles:</span>
                    {item.researcherIds.map((rid) => (
                      <Link
                        key={rid}
                        to={`/research/researchers/${rid}`}
                        state={{ fromSearch: (location.state as LocationStateWithBack | null)?.fromSearch }}
                        className="type-label text-[var(--color-link)] hover:underline underline-offset-4"
                      >
                        {rid}
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </article>
      )}
    </PublicShell>
  );
};

/* ==========================================================================
   2. Dataset Detail — /research/datasets/:datasetId (§12.15)
   ========================================================================== */
export const ResearchDatasetDetailPage: React.FC = () => {
  const { isDemoMode } = useAuth();
  const { datasetId } = useParams<{ datasetId: string }>();
  const backHref = useBackToHubHref();
  const location = useLocation();

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [item, setItem] = useState<ResearchItemRecord | null>(null);

  const loadDataset = useCallback(async () => {
    if (!datasetId) return;
    setStatus('loading');
    try {
      let found: ResearchItemRecord | null = null;
      try {
        found = (await fetchResearchItemDetail(datasetId)) as unknown as ResearchItemRecord;
      } catch (liveError) {
        if (!isDemoMode) throw liveError;
        found = await defaultDemoRepository.getResearchItemById(datasetId);
      }
      setItem(found);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [datasetId, isDemoMode]);

  useEffect(() => {
    void loadDataset();
  }, [loadDataset]);

  const previewColumns =
    item?.previewRows && item.previewRows.length > 0 ? Object.keys(item.previewRows[0]) : [];

  return (
    <PublicShell>
      {status === 'loading' ? (
        <div className="space-y-6">
          <Skeleton shape="text" />
          <Skeleton shape="panel" />
        </div>
      ) : status === 'error' ? (
        <ErrorState
          variant="page"
          kind="network"
          message="Could not load dataset record."
          onRetry={() => void loadDataset()}
        />
      ) : !item ? (
        <EmptyState
          variant="page"
          icon="search"
          title="Dataset not found"
          reason={`No sample dataset matched ID "${datasetId}".`}
          action={{ label: 'Back to Research Hub', onClick: () => window.history.back() }}
        />
      ) : (
        <div className="space-y-8 md:space-y-10">
          <div className="space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: 'Research Hub', href: backHref },
                { label: item.title },
              ]}
            />
            <Link
              to={backHref}
              className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Research Hub results
            </Link>
          </div>

          <header className="space-y-4 border-b border-[var(--color-border-subtle)] pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="type-eyebrow text-[var(--color-text-accent)]">
                  Dataset · {item.researchCategory ?? 'Open Data'}
                </span>
                <Badge text={item.availability ?? 'Metadata only'} tone="neutral" size="sm" />
              </div>
              <SaveResearchItemButton itemId={item.id} />
            </div>

            <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
              {item.title}
            </h1>
            <p className="type-body-l text-[var(--color-text-secondary)] max-w-[70ch]">
              {item.abstract}
            </p>
          </header>

          {/* Broken External Source Alert & Report Link Action (§12.15) */}
          {item.hasBrokenSourceLink && item.sourceUrl && (
            <Alert
              tone="warning"
              title="External reference link marked unreachable"
              message={`This demonstration sample simulates a broken external archive link (${item.sourceUrl}). Metadata, schema dictionary, and sample preview rows remain inspectable below.`}
            />
          )}

          {/* ProvenanceSummary (§12.15) */}
          <div className="space-y-4">
            <ProvenanceSummary
              provenance={{
                origin: item.origin,
                sourceName: item.sourceName,
                observedAt: item.lastUpdated ?? item.observedAt,
                isDemo: item.isDemo,
                isSimulated: item.isSimulated,
                quality: item.quality,
                method: item.collectionMethod,
              }}
              coverage={item.coverage}
            />

            <Panel title="Dataset metadata">
              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 type-body-s">
                <div>
                  <dt className="text-[var(--color-text-muted)]">Spatial coverage</dt>
                  <dd className="text-[var(--color-text-primary)] font-medium">
                    {item.coverage ?? item.region ?? 'Not specified'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--color-text-muted)]">Update frequency</dt>
                  <dd className="text-[var(--color-text-primary)] font-medium">
                    {item.updateFrequency ?? 'Static snapshot'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--color-text-muted)]">Last updated (UTC)</dt>
                  <dd className="type-mono-s text-[var(--color-text-primary)]">
                    {formatTimestampPair(item.lastUpdated ?? item.observedAt).utc}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--color-text-muted)]">Licence</dt>
                  <dd className="type-mono-s text-[var(--color-text-primary)]">{item.licence}</dd>
                </div>
              </dl>

              {item.sourceUrl && (
                <div className="mt-4 pt-4 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 type-body-s text-[var(--color-text-secondary)]">
                    <ExternalLink className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                    Source link:{' '}
                    <span className="type-mono-s text-[var(--color-text-primary)] break-all">
                      {item.sourceUrl}
                    </span>
                  </span>
                  <ReportLinkProblemButton itemId={item.id} resourceTitle={item.title} sourceUrl={item.sourceUrl} />
                </div>
              )}
            </Panel>
          </div>

          {/* Variable Dictionary Table (Sticky first column + horizontal scroll on mobile per §14.6) */}
          {item.variableDictionary && item.variableDictionary.length > 0 && (
            <Panel
              eyebrow="Schema documentation"
              title="Variable dictionary & missing-value codes"
            >
              <div className="overflow-x-auto rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <table className="w-full text-left border-collapse type-body-s">
                  <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)]">
                    <tr>
                      <th scope="col" className="sticky left-0 bg-[var(--color-bg-sunken)] px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)] whitespace-nowrap">
                        Variable name
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)]">
                        Description
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)] whitespace-nowrap">
                        Unit
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)] whitespace-nowrap">
                        Type
                      </th>
                      <th scope="col" className="px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)] whitespace-nowrap">
                        Missing-value code
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {item.variableDictionary.map((v) => (
                      <tr key={v.name} className="bg-[var(--color-bg-surface)]">
                        <th
                          scope="row"
                          className="sticky left-0 bg-[var(--color-bg-surface)] px-3.5 py-2.5 type-mono-s font-medium text-[var(--color-text-primary)] whitespace-nowrap"
                        >
                          {v.name}
                        </th>
                        <td className="px-3.5 py-2.5 text-[var(--color-text-secondary)]">
                          {v.description}
                        </td>
                        <td className="px-3.5 py-2.5 type-mono-s text-[var(--color-text-primary)] whitespace-nowrap">
                          {v.unit}
                        </td>
                        <td className="px-3.5 py-2.5 text-[var(--color-text-secondary)] whitespace-nowrap">
                          {v.type}
                        </td>
                        <td className="px-3.5 py-2.5 type-mono-s text-[var(--color-text-muted)] whitespace-nowrap">
                          {v.missingCode}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {/* Sample Preview Table (Never converts null to 0!) */}
          {item.previewRows && item.previewRows.length > 0 && (
            <Panel
              eyebrow="Sample preview rows"
              title={`First ${item.previewRows.length} demonstration rows`}
            >
              <div className="overflow-x-auto rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
                <table className="w-full text-left border-collapse type-body-s">
                  <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)]">
                    <tr>
                      {previewColumns.map((col, idx) => (
                        <th
                          key={col}
                          scope="col"
                          className={`px-3.5 py-2.5 font-semibold text-[var(--color-text-primary)] whitespace-nowrap ${
                            idx === 0 ? 'sticky left-0 bg-[var(--color-bg-sunken)]' : ''
                          }`}
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {item.previewRows.map((row, rIdx) => (
                      <tr key={rIdx} className="bg-[var(--color-bg-surface)]">
                        {previewColumns.map((col, cIdx) => {
                          const cell = row[col];
                          return (
                            <td
                              key={col}
                              className={`px-3.5 py-2.5 type-mono-s whitespace-nowrap tabular-nums-lining ${
                                cIdx === 0 ? 'sticky left-0 bg-[var(--color-bg-surface)] font-medium text-[var(--color-text-primary)]' : ''
                              } ${
                                cell === null || cell === undefined
                                  ? 'text-[var(--color-text-muted)]'
                                  : 'text-[var(--color-text-primary)]'
                              }`}
                            >
                              {cell === null || cell === undefined ? '— (Missing)' : String(cell)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {/* Quality & Limitations */}
          {item.limitations && (
            <Panel
              variant="editorial"
              eyebrow="Quality & limitations"
              title="Important reuse boundaries"
            >
              <p className="type-body-s text-[var(--color-text-secondary)]">{item.limitations}</p>
            </Panel>
          )}

          {/* Files Section — Unavailable download enforcement (§12.15) */}
          <Panel eyebrow="Distribution files" title="Files & archive access">
            {item.files && item.files.length > 0 ? (
              <ul className="divide-y divide-[var(--color-border-subtle)]">
                {item.files.map((file, idx) => (
                  <li
                    key={file.name}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <p className="type-mono-m font-medium text-[var(--color-text-primary)]">
                        {file.name}
                      </p>
                      <p className="type-body-s text-[var(--color-text-muted)]">
                        {file.format} · {file.sizeLabel}
                      </p>
                      {!file.isAvailable && (
                        <p className="inline-flex items-center gap-1.5 type-body-s text-[var(--color-warning)]">
                          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                          File not available. See the source link.
                        </p>
                      )}
                    </div>

                    {file.isAvailable ? (
                      <a
                        href={`/api/v1/research/items/${encodeURIComponent(item.id)}/download/${idx}`}
                        download={file.name}
                        className="inline-flex"
                      >
                        <Button variant="primary" size="sm" leadingIcon={<Download className="h-4 w-4" />}>
                          Download
                        </Button>
                      </a>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled
                        disabledReason="File not available"
                        leadingIcon={<Lock className="h-3.5 w-3.5" />}
                      >
                        Unavailable
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="type-body-s text-[var(--color-text-muted)]">
                File not available. See the source link.
              </p>
            )}
          </Panel>

          {/* Citation & Versions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7">
              <CitationBlock item={item} />
            </div>

            <Panel className="lg:col-span-5" eyebrow="History" title="Dataset versions">
              {item.versions && item.versions.length > 0 ? (
                <ul className="divide-y divide-[var(--color-border-subtle)]">
                  {item.versions.map((ver) => (
                    <li key={ver.version} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="type-mono-s font-semibold text-[var(--color-text-primary)]">
                          {ver.version}
                        </span>
                        <span className="type-mono-s text-[var(--color-text-muted)]">{ver.date}</span>
                      </div>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{ver.summary}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="type-body-s text-[var(--color-text-muted)]">
                  Initial demonstration metadata snapshot.
                </p>
              )}
              {item.researcherIds && item.researcherIds.length > 0 && (
                <div className="mt-4 pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap gap-2 type-body-s">
                  <span className="text-[var(--color-text-muted)]">Contributors:</span>
                  {item.researcherIds.map((rid) => (
                    <Link
                      key={rid}
                      to={`/research/researchers/${rid}`}
                      state={{ fromSearch: (location.state as LocationStateWithBack | null)?.fromSearch }}
                      className="text-[var(--color-link)] hover:underline underline-offset-4"
                    >
                      {rid}
                    </Link>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}
    </PublicShell>
  );
};

/* ==========================================================================
   3. Project Detail — /research/projects/:projectId (§12.15)
   ========================================================================== */
export const ResearchProjectDetailPage: React.FC = () => {
  const { isDemoMode } = useAuth();
  const { projectId } = useParams<{ projectId: string }>();
  const backHref = useBackToHubHref();
  const location = useLocation();

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [project, setProject] = useState<ResearchItemRecord | null>(null);

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    setStatus('loading');
    try {
      let found: ResearchItemRecord | null = null;
      try {
        found = (await fetchResearchItemDetail(projectId)) as unknown as ResearchItemRecord;
      } catch (liveError) {
        if (!isDemoMode) throw liveError;
        found = await defaultDemoRepository.getResearchItemById(projectId);
      }
      setProject(found);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [projectId, isDemoMode]);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  return (
    <PublicShell>
      {status === 'loading' ? (
        <Skeleton shape="panel" />
      ) : status === 'error' ? (
        <ErrorState
          variant="page"
          kind="network"
          message="Could not load research project record."
          onRetry={() => void loadProject()}
        />
      ) : !project ? (
        <EmptyState
          variant="page"
          icon="search"
          title="Research project not found"
          reason={`No sample project matched ID "${projectId}".`}
          action={{ label: 'Back to Research Hub', onClick: () => window.history.back() }}
        />
      ) : (
        <div className="space-y-8 md:space-y-10">
          <div className="space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: 'Research Hub', href: backHref },
                { label: project.title },
              ]}
            />
            <Link
              to={backHref}
              className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Research Hub results
            </Link>
          </div>

          <header className="space-y-4 border-b border-[var(--color-border-subtle)] pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="type-eyebrow text-[var(--color-text-accent)]">
                  Research project · {project.researchCategory ?? 'Watershed Pilot'}
                </span>
                {project.projectStatus && (
                  <Badge text={project.projectStatus} tone="info" size="sm" />
                )}
              </div>
              <SaveResearchItemButton itemId={project.id} />
            </div>
            <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
              {project.title}
            </h1>
            <p className="type-body-l text-[var(--color-text-secondary)] max-w-[70ch]">
              {project.abstract}
            </p>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6">
              {project.projectAim && (
                <Panel eyebrow="Project scope" title="Aim & evidence approach">
                  <p className="type-body-m text-[var(--color-text-secondary)]">
                    {project.projectAim}
                  </p>
                </Panel>
              )}

              {project.projectMilestones && project.projectMilestones.length > 0 && (
                <Panel eyebrow="Timeline" title="Planned & completed milestones">
                  <ol className="divide-y divide-[var(--color-border-subtle)]">
                    {project.projectMilestones.map((ms) => (
                      <li key={ms.title} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="type-heading-s text-[var(--color-text-primary)]">
                            {ms.title}
                          </p>
                          <span className="type-mono-s text-[var(--color-text-muted)]">{ms.date}</span>
                        </div>
                        <Badge
                          text={ms.state.replace('_', ' ')}
                          tone={ms.state === 'done' ? 'success' : ms.state === 'in_progress' ? 'info' : 'neutral'}
                          size="sm"
                        />
                      </li>
                    ))}
                  </ol>
                </Panel>
              )}
            </div>

            <div className="lg:col-span-5 space-y-6">
              {project.projectTeam && project.projectTeam.length > 0 && (
                <Panel eyebrow="Sample team (fictional)" title="Project participants">
                  <ul className="divide-y divide-[var(--color-border-subtle)]">
                    {project.projectTeam.map((member) => (
                      <li key={member.name} className="py-2.5 first:pt-0 last:pb-0">
                        <p className="type-heading-s text-[var(--color-text-primary)]">{member.name}</p>
                        <p className="type-body-s text-[var(--color-text-secondary)]">
                          {member.role} · {member.affiliation}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}

              {project.projectOutputs && project.projectOutputs.length > 0 && (
                <Panel eyebrow="Outputs & links" title="Linked datasets & interventions">
                  <ul className="space-y-3">
                    {project.projectOutputs.map((out) => (
                      <li key={out.title} className="flex items-center justify-between gap-2">
                        <div>
                          <Link
                            to={out.route}
                            state={{ fromSearch: (location.state as LocationStateWithBack | null)?.fromSearch }}
                            className="type-heading-s text-[var(--color-link)] hover:underline underline-offset-4"
                          >
                            {out.title}
                          </Link>
                          <p className="type-body-s text-[var(--color-text-muted)]">{out.type}</p>
                        </div>
                        <ArrowRight className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />
                      </li>
                    ))}
                    {project.relatedInterventionIds?.map((iid) => (
                      <li key={iid} className="pt-2 border-t border-[var(--color-border-subtle)]">
                        <Link
                          to={`/app/interventions/${iid}`}
                          className="inline-flex items-center gap-1 type-label text-[var(--color-link)] hover:underline underline-offset-4"
                        >
                          Open intervention record ({iid})
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          </div>

          <CitationBlock item={project} />
        </div>
      )}
    </PublicShell>
  );
};

/* ==========================================================================
   4. Researcher Profile Detail — /research/researchers/:researcherId (§12.15)
   Zero fabricated citation metrics or h-index scores.
   ========================================================================== */
export const ResearcherProfileDetailPage: React.FC = () => {
  const { isDemoMode } = useAuth();
  const { researcherId } = useParams<{ researcherId: string }>();
  const backHref = useBackToHubHref();
  const location = useLocation();

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [profile, setProfile] = useState<ResearcherProfileRecord | null>(null);
  const [authoredItems, setAuthoredItems] = useState<ResearchItemRecord[]>([]);

  const loadProfile = useCallback(async () => {
    if (!researcherId) return;
    setStatus('loading');
    try {
      let found: ResearcherProfileRecord | null = null;
      let items: ResearchItemRecord[] = [];
      try {
        const [p, allRes] = await Promise.all([
          fetchResearcherProfile(researcherId),
          fetchResearchItems({ limit: 100 }),
        ]);
        found = p as unknown as ResearcherProfileRecord;
        items = allRes.items as unknown as ResearchItemRecord[];
      } catch (liveError) {
        if (!isDemoMode) throw liveError;
        const [p, allDemo] = await Promise.all([
          defaultDemoRepository.getResearcherProfileById(researcherId),
          defaultDemoRepository.getResearchItems(),
        ]);
        found = p;
        items = allDemo;
      }
      setProfile(found);
      if (found) {
        setAuthoredItems(items.filter((i) => found.authoredItemIds.includes(i.id)));
      }
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [researcherId, isDemoMode]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  return (
    <PublicShell>
      {status === 'loading' ? (
        <Skeleton shape="panel" />
      ) : status === 'error' ? (
        <ErrorState
          variant="page"
          kind="network"
          message="Could not load researcher profile."
          onRetry={() => void loadProfile()}
        />
      ) : !profile ? (
        <EmptyState
          variant="page"
          icon="search"
          title="Researcher profile not found"
          reason={`No sample researcher profile matched ID "${researcherId}".`}
          action={{ label: 'Back to Research Hub', onClick: () => window.history.back() }}
        />
      ) : (
        <div className="space-y-8 md:space-y-10">
          <div className="space-y-4">
            <Breadcrumbs
              items={[
                { label: 'Home', href: '/' },
                { label: 'Research Hub', href: backHref },
                { label: profile.name },
              ]}
            />
            <Link
              to={backHref}
              className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Research Hub results
            </Link>
          </div>

          <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-6">
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-eyebrow text-[var(--color-text-accent)]">
                Researcher profile
              </span>
            </div>
            <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
              {profile.name}
            </h1>
            <p className="type-body-l text-[var(--color-text-secondary)]">
              Self-declared affiliation: {profile.selfDeclaredAffiliation}
            </p>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-6">
              <Panel eyebrow="Profile details" title="Biography & focus">
                <div className="space-y-4 type-body-s text-[var(--color-text-secondary)]">
                  <p>{profile.bio}</p>
                  <dl className="space-y-2 border-t border-[var(--color-border-subtle)] pt-3">
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Region focus</dt>
                      <dd className="text-[var(--color-text-primary)] font-medium">
                        {profile.regionFocus}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)]">Declared expertise</dt>
                      <dd className="text-[var(--color-text-primary)]">
                        {profile.expertise.join(' · ')}
                      </dd>
                    </div>
                  </dl>
                </div>
              </Panel>

              <Alert
                tone="info"
                title="No fabricated bibliometrics"
                message={
                  profile.note ??
                  'EcoSphere AI does not generate synthetic citation counts, h-index scores, or journal prestige indicators on sample or real profiles.'
                }
              />
            </div>

            <div className="lg:col-span-7">
              <Panel
                eyebrow="Hub contributions"
                title={`Sample outputs linked to this profile (${authoredItems.length})`}
              >
                {authoredItems.length === 0 ? (
                  <EmptyState
                    variant="panel"
                    icon="contour"
                    title="No sample outputs listed yet."
                    reason="Linked datasets, articles, or projects appear here when published."
                  />
                ) : (
                  <ul className="divide-y divide-[var(--color-border-subtle)]">
                    {authoredItems.map((item) => (
                      <li key={item.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="type-eyebrow text-[var(--color-text-accent)]">
                            {item.type}
                          </span>
                          <span className="type-body-s text-[var(--color-text-muted)]">
                            · {item.researchCategory} · {item.publishedOn}
                          </span>
                        </div>
                        <h3 className="type-heading-s text-[var(--color-text-primary)]">
                          <Link
                            to={resolveResearchDetailRoute(item)}
                            state={{ fromSearch: (location.state as LocationStateWithBack | null)?.fromSearch }}
                            className="hover:text-[var(--color-action-primary)] hover:underline underline-offset-4"
                          >
                            {item.title}
                          </Link>
                        </h3>
                        <p className="type-body-s text-[var(--color-text-secondary)]">
                          {item.abstract}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </div>
        </div>
      )}
    </PublicShell>
  );
};
