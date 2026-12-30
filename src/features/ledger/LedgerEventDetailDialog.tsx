import React from 'react';
import { Link } from 'react-router-dom';
import { Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import { Alert, Badge, Button, Dialog, useToast } from '../../components/ui';
import type { EvidenceLedgerRecord, VerificationResult } from '../../server/ledger/ledgerTypes';
import {
  formatVerificationStatusLabel,
  getSourceRouteLink,
  mapVerificationBadgeTone,
} from './ledgerService';

export interface LedgerEventDetailDialogProps {
  isOpen: boolean;
  onClose: () => void;
  loading: boolean;
  event: EvidenceLedgerRecord | null;
  verification: VerificationResult | null;
  relatedEvents: Array<{
    id: string;
    sequenceNumber: number;
    eventType: string;
    recordedAt: string;
    currentHash: string;
  }>;
  sourceExists: boolean;
  onSelectEvent: (eventId: string) => void;
}

export const LedgerEventDetailDialog: React.FC<LedgerEventDetailDialogProps> = ({
  isOpen,
  onClose,
  loading,
  event,
  verification,
  relatedEvents,
  sourceExists,
  onSelectEvent,
}) => {
  const { pushToast } = useToast();

  const copyText = async (label: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      pushToast({ tone: 'success', message: `${label} copied.` });
    } catch {
      pushToast({ tone: 'error', message: `Could not copy ${label}.` });
    }
  };

  let prettyPayload = event?.canonicalPayload || '{}';
  if (event?.canonicalPayload) {
    try {
      prettyPayload = JSON.stringify(JSON.parse(event.canonicalPayload), null, 2);
    } catch {
      prettyPayload = event.canonicalPayload;
    }
  }

  const sourceLink = event ? getSourceRouteLink(event.sourceType, event.sourceRecordId) : null;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={event ? `Event #${event.sequenceNumber} — ${event.eventType}` : 'Evidence Event Detail'}
      description={event ? `Immutable ledger ID: ${event.id}` : 'Loading cryptographic event envelope…'}
      size="full"
      footer={
        <div className="flex justify-end gap-2">
          {sourceLink && (
            <Link
              to={sourceLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm border border-[var(--color-border-strong)] rounded-[var(--radius-s)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-sunken)]"
            >
              Open source record
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {loading || !event ? (
        <p className="text-sm text-[var(--color-text-secondary)] py-6">Loading event details and recalculating hashes…</p>
      ) : (
        <div className="space-y-5">
          {verification && (
            <Alert
              tone={verification.status === 'VERIFIED' ? 'success' : 'error'}
              title={`Single-Event Verification: ${formatVerificationStatusLabel(verification.status)}`}
              message={verification.summaryMessage}
            />
          )}

          {!sourceExists && event.sourceType !== 'evidence_ledger_correction' && (
            <Alert
              tone="warning"
              title="Orphaned source reference"
              message={`Canonical record ${event.sourceType}:${event.sourceRecordId} was not found in the primary database table.`}
            />
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
              <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">Source Type</div>
              <div className="font-medium mt-0.5">{event.sourceType}</div>
            </div>
            <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
              <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">Source Record ID</div>
              <div className="font-mono text-xs break-all mt-0.5">{event.sourceRecordId}</div>
            </div>
            <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
              <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">Actor Role / ID</div>
              <div className="mt-0.5 flex items-center gap-1.5 flex-wrap">
                <Badge text={event.actorRole} tone="neutral" size="sm" />
                <span className="font-mono text-xs break-all text-[var(--color-text-secondary)]">{event.actorId}</span>
              </div>
            </div>
            <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
              <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">Schema / Canon</div>
              <div className="font-mono text-xs mt-0.5">
                v{event.schemaVersion} / {event.canonicalizationVersion}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
              <span className="text-[var(--color-text-muted)]">Occurred at:</span>{' '}
              <span className="font-mono">{event.occurredAt || 'Not recorded'}</span>
            </div>
            <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]">
              <span className="text-[var(--color-text-muted)]">Recorded at (server UTC):</span>{' '}
              <span className="font-mono">{event.recordedAt}</span>
            </div>
          </div>

          <div className="space-y-2">
            {[
              { label: 'Payload Hash (SHA-256)', value: event.payloadHash },
              { label: 'Previous Hash', value: event.previousHash },
              { label: 'Current Event Hash (SHA-256)', value: event.currentHash },
            ].map((item) => (
              <div
                key={item.label}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]"
              >
                <div className="min-w-0">
                  <div className="text-xs text-[var(--color-text-muted)]">{item.label}</div>
                  <div className="font-mono text-xs break-all text-[var(--color-text-primary)] mt-0.5">
                    {item.value}
                  </div>
                </div>
                <Button
                  variant="tertiary"
                  size="sm"
                  onClick={() => void copyText(item.label, item.value)}
                  aria-label={`Copy ${item.label}`}
                  leadingIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                >
                  Copy
                </Button>
              </div>
            ))}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-sm font-medium text-[var(--color-text-primary)]">
                Canonical Payload ({event.canonicalizationVersion})
              </h3>
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => void copyText('Canonical payload', event.canonicalPayload)}
                leadingIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Copy raw
              </Button>
            </div>
            <pre className="p-3 rounded-[var(--radius-s)] bg-[#141715] text-[#e7efe8] font-mono text-xs overflow-x-auto max-h-60 border border-[var(--color-border-subtle)]">
              {prettyPayload}
            </pre>
          </div>

          {relatedEvents.length > 0 && (
            <div>
              <h3 className="text-sm font-medium text-[var(--color-text-primary)] mb-2">
                Related Source Events ({relatedEvents.length})
              </h3>
              <div className="space-y-1.5">
                {relatedEvents.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => onSelectEvent(rel.id)}
                    className="w-full text-left flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] text-xs"
                  >
                    <span className="font-mono">
                      #{rel.sequenceNumber} — <strong>{rel.eventType}</strong>
                    </span>
                    <span className="flex items-center gap-2 text-[var(--color-text-muted)]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#3b6e4c]" aria-hidden="true" />
                      {rel.recordedAt.slice(0, 19).replace('T', ' ')} UTC
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {verification && (
            <div className="pt-1 flex items-center gap-2">
              <Badge
                text={formatVerificationStatusLabel(verification.status)}
                tone={mapVerificationBadgeTone(verification.status)}
                size="sm"
              />
              {event.supersedesEventId && (
                <span className="text-xs text-[var(--color-text-muted)]">
                  Supersedes event: <span className="font-mono">{event.supersedesEventId}</span>
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
};
