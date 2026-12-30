import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PublicShell } from '../../components/layout';
import { Badge, Button, Panel } from '../../components/ui';
import { DataProvenanceLabel } from '../../components/data';

const ABOUT_SECTIONS = [
  { id: 'mission', label: 'Mission & vision' },
  { id: 'philosophy', label: 'Seven principles' },
  { id: 'approach', label: 'Intelligence loop' },
  { id: 'transparency', label: 'Scientific transparency' },
  { id: 'community-approach', label: 'Community model' },
  { id: 'technology', label: 'Technology overview' },
];

const PRINCIPLES = [
  {
    number: '01',
    title: 'Evidence before claims',
    detail: 'Show source, timestamp, unit, quality flag, and verification status wherever a measurement or conclusion appears.',
  },
  {
    number: '02',
    title: 'Clarity before decoration',
    detail: 'Visual structure, diagrams, and charts explain context and uncertainty; they never obscure or delay real tasks.',
  },
  {
    number: '03',
    title: 'Trust through transparency',
    detail: 'Measured, imported, community-reported, calculated, inferred, unavailable, and simulated records always look distinct and are named in text.',
  },
  {
    number: '04',
    title: 'Action-oriented, not overconfident',
    detail: 'Analytical insights connect directly to proportionate next steps with stated model assumptions and limitations.',
  },
  {
    number: '05',
    title: 'Inclusive participation',
    detail: 'A first-time observer on an entry-level phone can submit clear environmental notes without specialist terminology.',
  },
  {
    number: '06',
    title: 'Progressive disclosure',
    detail: 'Present plain-language summaries first, keeping methodology, confidence reasons, and raw values one interaction away.',
  },
  {
    number: '07',
    title: 'Absence is information',
    detail: 'Missing or disconnected records appear as Unavailable gaps—never converted silently to zero, never hidden as “all clear”.',
  },
];

const PROVENANCE_VOCABULARY = [
  {
    origin: 'MEASURED' as const,
    meaning: 'Direct reading from a calibrated physical instrument or scheduled manual probe check.',
    example: '7.2 pH from Station A optical sonde',
  },
  {
    origin: 'IMPORTED' as const,
    meaning: 'Batch records imported from an external archive, laboratory sheet, or third-party CSV feed.',
    example: 'Laboratory soil moisture & organic carbon export',
  },
  {
    origin: 'COMMUNITY_REPORTED' as const,
    meaning: 'Structured field report, photograph, or tree check submitted by a community member.',
    example: 'Culvert sediment observation awaiting review',
  },
  {
    origin: 'CALCULATED' as const,
    meaning: 'Deterministic arithmetic aggregation (mean, exceedance count, delta) over stated inputs.',
    example: 'Dry-weather 3-sample turbidity mean',
  },
  {
    origin: 'INFERRED' as const,
    meaning: 'Statistical or machine-learning estimate, forecast interval, or risk indication.',
    example: '24-hour dissolved oxygen forecast with 95% band',
  },
  {
    origin: 'UNAVAILABLE' as const,
    meaning: 'Missing packet, offline station, or unconnected provider; never coerced to zero.',
    example: 'Offline East Channel conductivity gap',
  },
];

const TECH_STATUS = [
  {
    layer: 'Field Atlas UI & Shell Architecture',
    status: 'Prototype',
    tone: 'simulated' as const,
    detail: 'Design tokens, accessible components, role navigation, and public pages running on local sample state.',
  },
  {
    layer: 'Repository & Fixture Data Services',
    status: 'Prototype',
    tone: 'simulated' as const,
    detail: 'Provider-agnostic EcoSphereRepository interface backed deterministically by sample fixtures.',
  },
  {
    layer: 'Environmental Risk & Forecast Models',
    status: 'Planned',
    tone: 'neutral' as const,
    detail: 'Currently simulated; real model serving, historical training windows, and calibration require external evaluation.',
  },
  {
    layer: 'Hardware Sensor Ingestion (MQTT / HTTP) & Copernicus Sentinel-2 APIs',
    status: 'Hybrid / Env-gated',
    tone: 'info' as const,
    detail: 'Copernicus Sentinel-2 L2A STAC scene discovery and quicklooks are live; server-side OAuth pixel processing activates when COPERNICUS_CLIENT_ID and COPERNICUS_CLIENT_SECRET are configured.',
  },
];

export const AboutPage: React.FC = () => {
  return (
    <PublicShell>
      <div className="space-y-12">
        {/* Header */}
        <header className="space-y-4 border-b border-[var(--color-border-subtle)] pb-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-eyebrow text-[var(--color-text-accent)]">About EcoSphere AI</span>
            <Badge text="Field Atlas Design Spec" tone="info" size="sm" />
          </div>
          <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] max-w-[18ch] outline-none">
            Shared, traceable evidence for environmental action.
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)] max-w-[64ch]">
            EcoSphere AI is designed to bridge local field observations, instrument monitoring, and
            open research without blurring measured facts with speculative claims.
          </p>
          <div className="pt-1">
            <Link to="/how-it-works">
              <Button variant="primary" size="md" trailingIcon={<ArrowRight className="h-4 w-4" />}>
                See how it works
              </Button>
            </Link>
          </div>
        </header>

        {/* Mobile horizontal section index (< lg) */}
        <nav
          aria-label="About sections"
          className="lg:hidden flex items-center gap-2 overflow-x-auto pb-2 border-b border-[var(--color-border-subtle)]"
        >
          {ABOUT_SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="px-3 py-2 min-h-[40px] rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] type-label whitespace-nowrap shrink-0 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            >
              {sec.label}
            </a>
          ))}
        </nav>

        {/* Sticky left index + reading column */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <aside className="hidden lg:block lg:col-span-3 lg:sticky lg:top-24">
            <nav aria-label="About page outline" className="space-y-1 border-l border-[var(--color-border-subtle)] pl-4">
              <p className="type-eyebrow text-[var(--color-text-muted)] pb-2">On this page</p>
              {ABOUT_SECTIONS.map((sec) => (
                <a
                  key={sec.id}
                  href={`#${sec.id}`}
                  className="block py-1.5 type-body-s text-[var(--color-text-secondary)] hover:text-[var(--color-action-primary)] hover:underline underline-offset-4"
                >
                  {sec.label}
                </a>
              ))}
            </nav>
          </aside>

          <div className="lg:col-span-9 space-y-14 max-w-[70ch]">
            {/* Mission & Vision */}
            <section id="mission" className="space-y-6 scroll-mt-24">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <Panel eyebrow="Mission" title="Purpose">
                  <p className="type-body-m text-[var(--color-text-primary)]">
                    To connect environmental observation with informed, accountable action.
                  </p>
                </Panel>
                <Panel eyebrow="Vision" title="Working model" variant="editorial">
                  <p className="type-body-m text-[var(--color-text-primary)]">
                    Communities, researchers and decision-makers working from shared, traceable
                    evidence.
                  </p>
                </Panel>
              </div>
            </section>

            {/* Philosophy: 7 Design Principles */}
            <section id="philosophy" className="space-y-5 scroll-mt-24">
              <div className="space-y-1">
                <span className="type-eyebrow text-[var(--color-text-accent)]">Philosophy</span>
                <h2 className="type-display-s text-[var(--color-text-primary)]">
                  Seven non-negotiable design principles
                </h2>
              </div>

              <ol className="divide-y divide-[var(--color-border-subtle)] border-t border-b border-[var(--color-border-subtle)]">
                {PRINCIPLES.map((p) => (
                  <li key={p.number} className="py-4 flex items-baseline gap-4">
                    <span className="type-mono-s text-[var(--color-text-accent)] shrink-0">
                      {p.number}
                    </span>
                    <div className="space-y-1">
                      <h3 className="type-heading-s text-[var(--color-text-primary)]">{p.title}</h3>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{p.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>

            {/* Environmental Intelligence Approach Diagram */}
            <section id="approach" className="space-y-5 scroll-mt-24">
              <div className="space-y-1">
                <span className="type-eyebrow text-[var(--color-text-accent)]">
                  Environmental intelligence approach
                </span>
                <h2 className="type-display-s text-[var(--color-text-primary)]">
                  From field signal to accountable next step
                </h2>
              </div>

              <figure className="p-5 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-4">
                <ol className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    '1. Observation',
                    '2. Quality check',
                    '3. Context',
                    '4. Analysis',
                    '5. Uncertainty',
                    '6. Action',
                  ].map((step) => (
                    <li
                      key={step}
                      className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/55 type-label text-[var(--color-text-primary)]"
                    >
                      {step}
                    </li>
                  ))}
                </ol>
                <figcaption className="type-body-s text-[var(--color-text-muted)]">
                  Fig. 2 — Analytical workflow separating raw observation intake, validation checks,
                  contextual metadata, uncertainty bounds, and intervention planning.
                </figcaption>
              </figure>
            </section>

            {/* Scientific Transparency */}
            <section id="transparency" className="space-y-6 scroll-mt-24">
              <div className="space-y-1">
                <span className="type-eyebrow text-[var(--color-text-accent)]">
                  Scientific transparency
                </span>
                <h2 className="type-display-s text-[var(--color-text-primary)]">
                  Provenance vocabulary, quality flags &amp; AI limits
                </h2>
              </div>

              <div className="overflow-x-auto rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
                <table className="w-full text-left border-collapse type-body-s">
                  <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)]">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-semibold text-[var(--color-text-primary)]">
                        Origin tag
                      </th>
                      <th scope="col" className="px-4 py-3 font-semibold text-[var(--color-text-primary)]">
                        Meaning
                      </th>
                      <th scope="col" className="px-4 py-3 font-semibold text-[var(--color-text-primary)]">
                        Example
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {PROVENANCE_VOCABULARY.map((row) => (
                      <tr key={row.origin}>
                        <td className="px-4 py-3 align-top">
                          <DataProvenanceLabel
                            provenance={{
                              origin: row.origin,
                              sourceName: 'Vocabulary guide',
                              observedAt: '2026-12-10T00:00:00Z',
                              isDemo: false,
                              isSimulated: false,
                            }}
                            showReviewState={false}
                            showQuality={false}
                            showConfidence={false}
                          />
                        </td>
                        <td className="px-4 py-3 text-[var(--color-text-secondary)]">{row.meaning}</td>
                        <td className="px-4 py-3 text-[var(--color-text-muted)]">{row.example}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Panel eyebrow="Quality & AI boundaries" title="What automated output is and is not" variant="editorial">
                <div className="space-y-3 type-body-s text-[var(--color-text-secondary)]">
                  <p>
                    <strong className="text-[var(--color-text-primary)]">Quality flags:</strong>{' '}
                    Every numeric reading carries <code className="type-mono-s">GOOD</code>,{' '}
                    <code className="type-mono-s">SUSPECT</code>,{' '}
                    <code className="type-mono-s">POOR</code>,{' '}
                    <code className="type-mono-s">MISSING</code>, or{' '}
                    <code className="type-mono-s">NOT ASSESSED</code>. Suspect readings are
                    excluded from default summaries while remaining auditable.
                  </p>
                  <p>
                    <strong className="text-[var(--color-text-primary)]">AI output limits:</strong>{' '}
                    Forecast curves, waste classifications, and risk indications are analytical aids
                    only. They carry explicit uncertainty bands or confidence reasons and never
                    replace qualified laboratory testing or safety authority guidance.
                  </p>
                  <p>
                    <strong className="text-[var(--color-text-primary)]">Corrections:</strong>{' '}
                    Review decisions and metadata amendments append chronological audit history
                    rather than overwriting original field submissions silently.
                  </p>
                </div>
              </Panel>
            </section>

            {/* Community-Centred Approach */}
            <section id="community-approach" className="space-y-4 scroll-mt-24">
              <div className="space-y-1">
                <span className="type-eyebrow text-[var(--color-text-accent)]">
                  Community-centred approach
                </span>
                <h2 className="type-display-s text-[var(--color-text-primary)]">
                  Five roles, independent review &amp; contributor privacy
                </h2>
              </div>
              <p className="type-body-m text-[var(--color-text-secondary)]">
                Public visitors browse open maps and research freely. Community members submit
                observations and log stewardship updates; environmental researchers query and share
                metadata; data reviewers apply the TS-1 completeness rubric (and cannot decide their
                own reports); administrators manage configuration and station visibility.
              </p>
              <p className="type-body-s text-[var(--color-text-muted)]">
                Location precision masking (±250 m / ±500 m) and small-group contributor suppression
                (&lt; 5 contributors) protect privacy by default across public surfaces.
              </p>
            </section>

            {/* Technology Overview */}
            <section id="technology" className="space-y-5 scroll-mt-24">
              <div className="space-y-1">
                <span className="type-eyebrow text-[var(--color-text-accent)]">
                  Technology overview
                </span>
                <h2 className="type-display-s text-[var(--color-text-primary)]">
                  Current prototype boundary &amp; planned integrations
                </h2>
              </div>

              <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] bg-[var(--color-bg-surface)]">
                {TECH_STATUS.map((item) => (
                  <div
                    key={item.layer}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <h3 className="type-heading-s text-[var(--color-text-primary)]">
                        {item.layer}
                      </h3>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{item.detail}</p>
                    </div>
                    <Badge text={item.status} tone={item.tone} size="sm" />
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </PublicShell>
  );
};
