import React, { useState } from 'react';
import { Check, Copy, Lock } from 'lucide-react';
import type { ResearchItemRecord } from '../../data/types';
import { buildCitationText } from '../../features/research/researchUtils';
import { Alert, Button, SegmentedControl } from '../ui';

export interface CitationBlockProps {
  item: ResearchItemRecord;
  className?: string;
}

/**
 * CitationBlock (§12.15 & §20.8).
 * Strictly disables APA/BibTeX export for DEMO sample items to avoid inventing DOIs or journals.
 */
export const CitationBlock: React.FC<CitationBlockProps> = ({ item, className }) => {
  const [format, setFormat] = useState<'apa' | 'bibtex'>('apa');
  const [copied, setCopied] = useState(false);

  const citation = buildCitationText(item, format);

  const handleCopy = async () => {
    if (!citation.enabled || !citation.text) return;
    try {
      await navigator.clipboard.writeText(citation.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-label="Citation guidance"
      className={`rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-editorial)]/65 p-4 md:p-5 space-y-3 ${className ?? ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="type-eyebrow text-[var(--color-text-accent)]">Citation</span>
          <h3 className="type-heading-s text-[var(--color-text-primary)]">
            How to reference this resource
          </h3>
        </div>
        <SegmentedControl
          ariaLabel="Citation format"
          value={format}
          disabled={!citation.enabled}
          onChange={(next) => setFormat(next as 'apa' | 'bibtex')}
          options={[
            { value: 'apa', label: 'APA' },
            { value: 'bibtex', label: 'BibTeX' },
          ]}
        />
      </div>

      {!citation.enabled ? (
        <Alert
          tone="info"
          title="Citation export unavailable for sample items"
          message={citation.disabledReason ?? 'Platform sample entries cannot be cited as peer-reviewed publications. No invented DOIs, authors, or journals are issued.'}
        />
      ) : (
        <>
          <pre className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] type-mono-s text-[var(--color-text-primary)] overflow-x-auto whitespace-pre-wrap break-words">
            {citation.text}
          </pre>
          <div className="flex items-center justify-between gap-3">
            <span className="type-body-s text-[var(--color-text-muted)]">
              Licence: {item.licence}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleCopy}
              leadingIcon={copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            >
              {copied ? 'Citation copied' : 'Copy citation'}
            </Button>
          </div>
        </>
      )}

      {!citation.enabled && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="inline-flex items-center gap-1.5 type-body-s text-[var(--color-text-muted)]">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            Format preview unavailable until a verified record is published.
          </span>
          <Button variant="secondary" size="sm" disabled disabledReason="Unavailable for sample items">
            Copy citation
          </Button>
        </div>
      )}
    </section>
  );
};
