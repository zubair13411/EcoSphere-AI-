import React, { useEffect, useState } from 'react';
import { Download, FileText, Image as ImageIcon, ShieldCheck, Trash2 } from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import type { EvidenceItem } from '../../data/types';
import type { ReportViewerContext } from './reportLifecycle';
import { defaultReportService } from './reportService';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface ReportEvidenceCardProps {
  reportId?: string;
  item: EvidenceItem;
  viewer: ReportViewerContext;
  canViewOriginal?: boolean;
  onRemove?: (id: string) => void;
  onAltTextChange?: (id: string, altText: string) => void;
}

export const ReportEvidenceCard: React.FC<ReportEvidenceCardProps> = ({
  reportId,
  item,
  viewer,
  canViewOriginal = false,
  onRemove,
  onAltTextChange,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewNote, setPreviewNote] = useState<string | null>(null);

  const isImage = item.mimeType.startsWith('image/');

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;

    async function loadPreview() {
      if (!isImage) return;
      const key = item.publicBlobKey ?? item.originalBlobKey;
      if (!key) {
        setPreviewNote('Illustrative sample placeholder (no binary image stored).');
        return;
      }

      if (reportId) {
        const res = await defaultReportService.readAuthorizedEvidenceBlob({
          reportId,
          evidenceId: item.id,
          variant: 'public',
          viewer,
        });
        if (!res.ok) {
          if (!cancelled) setPreviewNote(res.error.message);
          return;
        }
        const copy = new Uint8Array(res.data.bytes.byteLength);
        copy.set(res.data.bytes);
        activeUrl = URL.createObjectURL(new Blob([copy.buffer], { type: res.data.mimeType }));
        if (!cancelled) setPreviewUrl(activeUrl);
        return;
      }

      const blob = await defaultReportService.evidenceStorage.getBlob(key);
      if (!blob) {
        if (!cancelled) setPreviewNote('Local preview unavailable in this tab.');
        return;
      }
      const copy = new Uint8Array(blob.bytes.byteLength);
      copy.set(blob.bytes);
      activeUrl = URL.createObjectURL(new Blob([copy.buffer], { type: blob.mimeType }));
      if (!cancelled) setPreviewUrl(activeUrl);
    }

    void loadPreview();
    return () => {
      cancelled = true;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
      }
    };
  }, [isImage, item.id, item.originalBlobKey, item.publicBlobKey, reportId, viewer]);

  const handleDownload = async (variant: 'public' | 'original') => {
    if (!reportId) return;
    const res = await defaultReportService.readAuthorizedEvidenceBlob({
      reportId,
      evidenceId: item.id,
      variant,
      viewer,
    });
    if (!res.ok) {
      setPreviewNote(res.error.message);
      return;
    }
    const copy = new Uint8Array(res.data.bytes.byteLength);
    copy.set(res.data.bytes);
    const url = URL.createObjectURL(new Blob([copy.buffer], { type: res.data.mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = variant === 'public' ? `public-${res.data.fileName}` : res.data.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-3.5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] flex items-center justify-center shrink-0">
            {isImage ? (
              <ImageIcon className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <p className="type-label text-[var(--color-text-primary)] truncate">{item.fileName}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge text={item.mimeType} tone="neutral" size="sm" />
              <Badge text={formatBytes(item.sizeBytes)} tone="neutral" size="sm" />
              {item.exifStripped && (
                <Badge
                  text="EXIF stripped (public)"
                  tone="success"
                  size="sm"
                  icon={<ShieldCheck className="h-3 w-3" />}
                />
              )}
              <Badge text="LOCAL STORAGE" tone="neutral" size="sm" />
            </div>
          </div>
        </div>

        {onRemove && (
          <Button
            type="button"
            variant="tertiary"
            size="sm"
            leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={() => onRemove(item.id)}
          >
            Remove
          </Button>
        )}
      </div>

      {isImage && previewUrl && (
        <div className="rounded-[var(--radius-xs)] overflow-hidden border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] max-h-[220px] flex items-center justify-center">
          <img
            src={previewUrl}
            alt={item.altText || `Sanitized preview of ${item.fileName}`}
            loading="lazy"
            decoding="async"
            className="max-h-[220px] w-auto object-contain"
          />
        </div>
      )}

      {previewNote && (
        <p className="type-body-s text-[var(--color-text-muted)]">{previewNote}</p>
      )}

      {onAltTextChange ? (
        <div>
          <label className="block type-body-s font-medium text-[var(--color-text-secondary)] mb-1">
            Accessibility description (optional)
          </label>
          <input
            type="text"
            value={item.altText ?? ''}
            onChange={(e) => onAltTextChange(item.id, e.target.value)}
            placeholder="Describe what this photo or PDF shows without naming private individuals"
            maxLength={180}
            className="w-full min-h-[38px] px-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s text-[var(--color-text-primary)]"
          />
        </div>
      ) : (
        item.altText && (
          <p className="type-body-s text-[var(--color-text-secondary)]">
            <strong>Description:</strong> {item.altText}
          </p>
        )
      )}

      {item.exifNotice && (
        <p className="type-body-s text-[var(--color-text-muted)]">{item.exifNotice}</p>
      )}

      {item.sha256 && (
        <div className="rounded-[var(--radius-xs)] bg-[var(--color-bg-sunken)]/60 p-2 border border-[var(--color-border-subtle)] space-y-0.5">
          <p className="type-mono-s text-[var(--color-text-primary)] break-all">
            SHA-256: {item.sha256}
          </p>
          <p className="text-[11px] text-[var(--color-text-muted)]">
            Integrity &amp; duplicate checksum identifier only — not proof of scene authenticity.
          </p>
        </div>
      )}

      {reportId && (item.publicBlobKey || item.originalBlobKey) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {item.publicBlobKey && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleDownload('public')}
            >
              Download sanitized copy
            </Button>
          )}
          {canViewOriginal && item.originalBlobKey && (
            <Button
              type="button"
              variant="tertiary"
              size="sm"
              leadingIcon={<Download className="h-3.5 w-3.5" />}
              onClick={() => void handleDownload('original')}
            >
              Download internal original (authorized)
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
