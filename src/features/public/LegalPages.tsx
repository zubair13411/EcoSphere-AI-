import React from 'react';
import { Link } from 'react-router-dom';
import { Eye, FileText, Shield } from 'lucide-react';
import { PublicShell } from '../../components/layout';
import { Badge, Button, Panel } from '../../components/ui';

export const PrivacyPolicyPage: React.FC = () => {
  return (
    <PublicShell>
      <div className="max-w-4xl mx-auto space-y-8 py-4">
        <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge text="Governance & Privacy" tone="info" size="sm" icon={<Shield className="h-3 w-3" />} />
            <Badge text="Public Document" tone="neutral" size="sm" />
          </div>
          <h1 tabIndex={-1} className="type-display-m text-[var(--color-text-primary)] outline-none">
            Privacy Policy
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)]">
            How EcoSphere AI collects, masks, stores, and protects personal data, report coordinates, and photographic evidence.
          </p>
        </header>

        <div className="space-y-6">
          <Panel eyebrow="01 · Location Privacy" title="Automatic Coordinate Masking & Private Sub-Collections">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Community environmental reports never expose exact contributor GPS coordinates on public maps or unauthenticated API responses.
              Public views apply a configurable privacy grid (250 m, 500 m, or area-only zone centroid). Exact coordinates submitted with an
              observation are isolated inside access-controlled private records readable only by the report owner, verified reviewers, and administrators.
            </p>
          </Panel>

          <Panel eyebrow="02 · Media & Metadata" title="EXIF Stripping & Evidence Hashing">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Uploaded images and PDF evidence are validated by magic-byte inspection, fingerprinted with SHA-256 checksums for tamper evidence,
              and sanitized to strip EXIF/GPS metadata when generating public derivatives. Original unstripped evidence blobs remain restricted
              to authorized owners, reviewers, and administrators.
            </p>
          </Panel>

          <Panel eyebrow="03 · Accounts & Local Storage" title="Authentication, Session Scope & Demo Separation">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Real account authentication is enforced server-side via verified Firebase ID tokens and role-based access control.
              Local browser preferences (theme, reduced motion, saved dashboard filters, and draft observations) remain in your browser unless
              explicitly migrated. Sample/demo fixtures are never persisted as verified real-world observations.
            </p>
          </Panel>

          <Panel eyebrow="04 · Data Controls" title="Manage Your Privacy Preferences">
            <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
              Signed-in users can review or update public display name visibility, location precision, and metadata handling directly inside workspace settings.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/app/settings/privacy">
                <Button variant="primary">Open Privacy Settings</Button>
              </Link>
              <Link to="/contact">
                <Button variant="secondary">Contact Data Protection</Button>
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </PublicShell>
  );
};

export const TermsOfUsePage: React.FC = () => {
  return (
    <PublicShell>
      <div className="max-w-4xl mx-auto space-y-8 py-4">
        <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge text="Participation Terms" tone="info" size="sm" icon={<FileText className="h-3 w-3" />} />
            <Badge text="Public Document" tone="neutral" size="sm" />
          </div>
          <h1 tabIndex={-1} className="type-display-m text-[var(--color-text-primary)] outline-none">
            Terms of Use
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)]">
            Participation standards, data attribution obligations, scientific honesty rules, and safety boundaries across EcoSphere AI.
          </p>
        </header>

        <div className="space-y-6">
          <Panel eyebrow="01 · Scientific Honesty" title="Provenance & Non-Fabrication Requirement">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Contributors must submit truthful observations and clearly distinguish measured sensor values, official external feeds,
              community-reported observations, calculated estimates, and simulated outputs. Missing or unavailable values must remain blank
              or marked unavailable—never fabricated.
            </p>
          </Panel>

          <Panel eyebrow="02 · Third-Party Attribution" title="Open Data & External Provider Credits">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Official monitoring feeds retain their upstream licenses and attribution, including Open-Meteo / Copernicus Atmosphere Monitoring Service (CAMS),
              USGS National Water Information System (NWIS), OpenAQ v3, NASA SRTM elevation tiles, and Copernicus Data Space Ecosystem Sentinel-2 imagery.
              Exports and research citations must preserve these attributions.
            </p>
          </Panel>

          <Panel eyebrow="03 · Safety & Advisory Scope" title="Not an Official Emergency Dispatch System">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Threshold alerts, risk indications, hydrological models, and AI-assisted recommendations are advisory environmental intelligence tools.
              They do not replace statutory regulatory monitoring, legal permitting, laboratory certification, or official emergency response guidance.
              Do not enter hazardous or restricted sites to collect observations.
            </p>
          </Panel>

          <Panel eyebrow="04 · Moderation & Appeals" title="Community Verification & Disputes">
            <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
              Verified reviewers may assess reports, request additional information, or record disputes with immutable audit trails.
              Authors cannot verify or approve their own submissions.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/community/guidelines">
                <Button variant="primary">Read Community Guidelines</Button>
              </Link>
              <Link to="/privacy">
                <Button variant="secondary">Privacy Policy</Button>
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </PublicShell>
  );
};

export const AccessibilityStatementPage: React.FC = () => {
  return (
    <PublicShell>
      <div className="max-w-4xl mx-auto space-y-8 py-4">
        <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge text="WCAG 2.2 AA Target" tone="success" size="sm" icon={<Eye className="h-3 w-3" />} />
            <Badge text="Public Document" tone="neutral" size="sm" />
          </div>
          <h1 tabIndex={-1} className="type-display-m text-[var(--color-text-primary)] outline-none">
            Accessibility Statement
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)]">
            EcoSphere AI is designed to meet WCAG 2.2 Level AA accessibility standards with keyboard navigation, visible focus rings,
            semantic landmarks, and reduced-motion support.
          </p>
        </header>

        <div className="space-y-6">
          <Panel eyebrow="01 · Implemented Measures" title="Keyboard, Focus & Semantic Structure">
            <ul className="list-disc pl-5 space-y-2 type-body-m text-[var(--color-text-secondary)]">
              <li>Automatic document title updates and main heading focus management on every route transition.</li>
              <li>Visible focus indicators, skip-friendly landmark structure, and ARIA labels for interactive controls.</li>
              <li>High-contrast Field Atlas light and dark surfaces that avoid relying solely on color to convey data provenance or status.</li>
              <li>User-configurable reduced motion, data-saver mode, and keyboard accessibility settings in workspace preferences.</li>
            </ul>
          </Panel>

          <Panel eyebrow="02 · Known Limitations" title="Interactive Maps & Data Visualizations">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Interactive geographic map layers and spatial canvases convey spatial density visually. Where feasible, EcoSphere AI pairs maps
              with structured tabular station lists, CSV exports, and plain-language summaries so screen-reader and keyboard users can access the
              underlying measurements directly.
            </p>
          </Panel>

          <Panel eyebrow="03 · Feedback & Barrier Reporting" title="Report an Accessibility Barrier">
            <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
              If you encounter a keyboard trap, contrast defect, missing label, or screen-reader obstacle, please contact the platform team with
              the page URL and assistive technology used.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/contact">
                <Button variant="primary">Report a Barrier</Button>
              </Link>
              <Link to="/app/settings/accessibility">
                <Button variant="secondary">Accessibility Settings</Button>
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </PublicShell>
  );
};
