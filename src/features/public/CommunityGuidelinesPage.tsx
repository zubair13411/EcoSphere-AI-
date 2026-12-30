import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ShieldAlert } from 'lucide-react';
import { PublicShell } from '../../components/layout';
import { Alert, Badge, Breadcrumbs, Button, Panel } from '../../components/ui';

const GUIDELINE_SECTIONS = [
  {
    number: '01',
    title: 'Report what you personally observed',
    detail:
      'Describe dates, approximate locations, visible conditions, and photographs or notes you recorded directly. Keep factual descriptions separate from guesses about causes or responsible parties.',
  },
  {
    number: '02',
    title: 'Stay safe — do not trespass or touch hazardous material',
    detail:
      'Observe from safe public paths, roads, or publicly accessible waterside verges. Never climb fences, enter private industrial sites, open unlabelled drums, or handle chemical runoff, sharps, or unidentified waste.',
  },
  {
    number: '03',
    title: 'Do not photograph people or private property without consent',
    detail:
      'Frame photographs strictly on environmental features (culvert outlets, roadside litter piles, tree canopies). Avoid faces, number plates, residential windows, and private yards; public uploads also strip EXIF GPS headers when configured.',
  },
  {
    number: '04',
    title: 'No accusations against named individuals',
    detail:
      'EcoSphere AI documents environmental conditions rather than personal disputes. Reports naming private individuals or alleging criminal intent are removed or held by moderators.',
  },
  {
    number: '05',
    title: 'Urgent danger goes to local emergency services',
    detail:
      'Active chemical spills, fumes causing dizziness, fires, downed power lines, or wildlife distress require immediate reporting to local emergency services or environmental protection hotlines—not EcoSphere AI.',
  },
  {
    number: '06',
    title: 'How moderation, verification, and appeals work',
    detail:
      'Volunteer reviewers check observations against the TS-1 completeness rubric and may request extra clarification ("Needs information"), mark duplicates, or withhold public visibility ("Withdrawn" / "Not verified"). Submitters can view status reasons in report history and request reconsideration through Contact & Support.',
  },
];

export const CommunityGuidelinesPage: React.FC = () => {
  return (
    <PublicShell>
      <div className="space-y-10 md:space-y-12 max-w-[960px]">
        <div className="space-y-4">
          <Breadcrumbs
            items={[
              { label: 'Home', href: '/' },
              { label: 'Community', href: '/community' },
              { label: 'Guidelines' },
            ]}
          />
          <Link
            to="/community"
            className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to community overview
          </Link>
        </div>

        <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="type-eyebrow text-[var(--color-text-accent)]">
              Community governance &amp; safety
            </span>
          </div>
          <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
            Community reporting &amp; safety guidelines
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)] max-w-[64ch]">
            Plain-language rules protecting contributors, bystanders, private privacy boundaries, and
            evidence integrity across community observations.
          </p>
        </header>

        <Alert
          tone="warning"
          title="Safety first — not an emergency dispatch channel"
          message="Never put yourself at physical risk to photograph an observation. Urgent hazards must be reported directly to local emergency services."
        />

        <ol className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] bg-[var(--color-bg-surface)]">
          {GUIDELINE_SECTIONS.map((rule) => (
            <li key={rule.number} className="p-5 md:p-6 grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-2">
                <span className="type-mono-m font-semibold text-[var(--color-text-accent)]">
                  Rule {rule.number}
                </span>
              </div>
              <div className="md:col-span-10 space-y-1.5">
                <h2 className="type-heading-m text-[var(--color-text-primary)]">{rule.title}</h2>
                <p className="type-body-m text-[var(--color-text-secondary)]">{rule.detail}</p>
              </div>
            </li>
          ))}
        </ol>

        <Panel
          variant="editorial"
          eyebrow="Next steps"
          title="Ready to contribute or raise an appeal?"
          actions={<ShieldAlert className="h-4 w-4 text-[var(--color-text-accent)]" aria-hidden="true" />}
        >
          <div className="flex flex-wrap gap-3">
            <Link to="/community">
              <Button variant="primary" size="md">
                Back to community
              </Button>
            </Link>
            <Link to="/contact?tab=support">
              <Button variant="secondary" size="md" trailingIcon={<ArrowRight className="h-4 w-4" />}>
                Moderation question or appeal
              </Button>
            </Link>
          </div>
        </Panel>
      </div>
    </PublicShell>
  );
};
