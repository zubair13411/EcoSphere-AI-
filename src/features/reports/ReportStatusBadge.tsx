import React from 'react';
import { Badge } from '../../components/ui';
import type { ReportStatus } from '../../data/types';
import { getReportStatusDisplay } from './reportLifecycle';

export interface ReportStatusBadgeProps {
  status: ReportStatus;
  size?: 'sm' | 'md';
}

export const ReportStatusBadge: React.FC<ReportStatusBadgeProps> = ({ status, size = 'sm' }) => {
  const display = getReportStatusDisplay(status);
  return (
    <span title={display.description} className="inline-flex items-center">
      <Badge text={display.label} tone={display.tone} size={size} />
    </span>
  );
};
