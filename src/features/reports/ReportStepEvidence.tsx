import React, { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';
import { Alert, ProgressBar } from '../../components/ui';
import type { EvidenceItem } from '../../data/types';
import {
  MAX_EVIDENCE_FILE_BYTES,
  MAX_REPORT_EVIDENCE_COUNT,
  MAX_REPORT_EVIDENCE_TOTAL_BYTES,
} from './evidenceSecurity';
import { useAuth } from '../../app/authContext';
import { uploadEvidenceToCloudAndBackend } from './evidenceCloudStorage';
import { ReportEvidenceCard } from './ReportEvidencePreview';
import type { ReportViewerContext } from './reportLifecycle';
import { defaultReportService } from './reportService';

export interface ReportStepEvidenceProps {
  evidence: EvidenceItem[];
  viewer: ReportViewerContext;
  reportId?: string;
  onChange: (next: EvidenceItem[]) => void;
}

export const ReportStepEvidence: React.FC<ReportStepEvidenceProps> = ({
  evidence,
  viewer,
  reportId,
  onChange,
}) => {
  const { isDemoMode, emailVerified } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const totalBytes = evidence.reduce((sum, e) => sum + e.sizeBytes, 0);

  const processFiles = async (files: FileList | File[]) => {
    setUploadError(null);
    const list = Array.from(files);
    if (list.length === 0) return;

    setIsProcessing(true);
    let current = [...evidence];
    const errors: string[] = [];

    for (const file of list) {
      try {
        if (!isDemoMode && emailVerified) {
          const cloudRes = await uploadEvidenceToCloudAndBackend({
            reportId: reportId || `RPT-PENDING-${Date.now()}`,
            file,
          });
          if (cloudRes.ok && cloudRes.item) {
            current = [...current, cloudRes.item];
            continue;
          } else if (cloudRes.error) {
            errors.push(`${file.name}: ${cloudRes.error}`);
            continue;
          }
        }

        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const res = await defaultReportService.attachValidatedEvidenceFile({
          fileName: file.name,
          mimeType: file.type,
          bytes,
          existingEvidence: current,
          viewer,
        });
        if (!res.ok) {
          errors.push(`${file.name}: ${res.error.message}`);
        } else {
          current = [...current, res.data];
        }
      } catch {
        errors.push(`${file.name}: Unable to read selected file.`);
      }
    }

    onChange(current);
    if (errors.length > 0) {
      setUploadError(errors.join(' '));
    }
    setIsProcessing(false);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-5">
      <Alert
        tone="info"
        title="Privacy & evidence security checks"
        message={`Accepted formats: JPEG, PNG, WebP images and PDF documents (max ${(MAX_EVIDENCE_FILE_BYTES / (1024 * 1024)).toFixed(0)} MB per file, ${(MAX_REPORT_EVIDENCE_TOTAL_BYTES / (1024 * 1024)).toFixed(0)} MB total, up to ${MAX_REPORT_EVIDENCE_COUNT} files). EXIF location/camera tags are stripped locally for public previews, and SHA-256 checksums are computed solely for integrity and duplicate matching. Avoid photographing identifiable faces or licence plates.`}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files.length > 0) {
            void processFiles(e.dataTransfer.files);
          }
        }}
        className={`rounded-[var(--radius-m)] border-2 border-dashed p-6 text-center transition-colors ${
          isDragging
            ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-selected)]'
            : 'border-[var(--color-border-control)] bg-[var(--color-bg-sunken)]/40'
        }`}
      >
        <input
          ref={inputRef}
          id="report-evidence-file-input"
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf"
          onChange={(e) => {
            if (e.target.files) {
              void processFiles(e.target.files);
            }
          }}
          className="sr-only"
        />
        <div className="flex flex-col items-center gap-2">
          <UploadCloud className="h-8 w-8 text-[var(--color-text-secondary)]" aria-hidden="true" />
          <p className="type-heading-s text-[var(--color-text-primary)]">
            Attach supporting photos or PDF evidence
          </p>
          <p className="type-body-s text-[var(--color-text-muted)] max-w-md">
            Files are inspected by binary magic bytes, stored locally in IndexedDB, and never accepted as scripts, SVG, or HTML.
          </p>
          <label
            htmlFor="report-evidence-file-input"
            className="mt-1 inline-flex items-center justify-center min-h-[40px] px-4 rounded-[var(--radius-s)] bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] type-label cursor-pointer hover:opacity-90"
          >
            Choose files
          </label>
        </div>
      </div>

      {isProcessing && (
        <ProgressBar label="Validating file signatures, stripping EXIF, and hashing SHA-256" variant="indeterminate" />
      )}

      {uploadError && (
        <Alert
          tone="error"
          title="Evidence file rejected"
          message={uploadError}
          isUrgent
          onDismiss={() => setUploadError(null)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 type-body-s text-[var(--color-text-secondary)]">
        <span>
          Attached files: <strong className="tabular-nums-lining">{evidence.length} / {MAX_REPORT_EVIDENCE_COUNT}</strong>
        </span>
        <span className="tabular-nums-lining">
          Total size: <strong>{(totalBytes / (1024 * 1024)).toFixed(2)} MB</strong> / {(MAX_REPORT_EVIDENCE_TOTAL_BYTES / (1024 * 1024)).toFixed(0)} MB
        </span>
      </div>

      {evidence.length > 0 && (
        <div className="space-y-3">
          {evidence.map((item) => (
            <ReportEvidenceCard
              key={item.id}
              item={item}
              viewer={viewer}
              canViewOriginal
              onRemove={(id) => onChange(evidence.filter((e) => e.id !== id))}
              onAltTextChange={(id, altText) =>
                onChange(evidence.map((e) => (e.id === id ? { ...e, altText } : e)))
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
