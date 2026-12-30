import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Layers,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { hasAnyRole } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  type BadgeTone,
  Button,
  Dialog,
  EmptyState,
  Panel,
  SearchField,
  Select,
  TextArea,
} from '../../components/ui';
import { ChartFrame, type ChartSeries } from '../../components/data/ChartFrame';
import { apiRequest } from '../../services/apiClient';
import type {
  AnomalyAnalysisRunRecord,
  AnomalyEventRecord,
  AnomalyEventStatus,
  AnomalyFeedbackRecord,
  AnomalyInterpretationStatus,
  AnomalyModelProfile,
  AnomalyReviewPriority,
} from '../../server/anomaly/anomalyTypes';
import type { EnvironmentalDeviceDto } from '../monitoring/monitoringTypes';

export interface AnomalySummaryDto {
  activeAnomaliesCount: number;
  highPriorityCount: number;
  sensorIssuesCount: number;
  readyBaselinesCount: number;
  insufficientDataCount: number;
  lastAnalysisTimestamp: string | null;
}

export interface StoredMeasurementDto {
  id: string;
  deviceId: string;
  measuredAt: string;
  measurementType: string;
  rawValue: number | null;
  unit: string;
  validationStatus: string;
  qualityFlags: string[];
}

export const AnomalyIntelligencePage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { roles } = useAuth();
  const isPrivileged = hasAnyRole(roles, ['admin', 'researcher', 'reviewer']);
  const [searchParams, setSearchParams] = useSearchParams();

  // Summary and status
  const [summary, setSummary] = useState<AnomalySummaryDto | null>(null);
  const [engineStatus, setEngineStatus] = useState<{ operationalStatus?: string; version?: string } | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(true);

  // Events list
  const [events, setEvents] = useState<AnomalyEventRecord[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState(true);

  // Filters
  const [selectedDeviceFilter, setSelectedDeviceFilter] = useState('');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState('');
  const [selectedPriorityFilter, setSelectedPriorityFilter] = useState('');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('OPEN');
  const [searchQuery, setSearchQuery] = useState('');

  // Devices list
  const [devices, setDevices] = useState<EnvironmentalDeviceDto[]>([]);

  // Baselines & analysis runs
  const [baselines, setBaselines] = useState<AnomalyModelProfile[]>([]);
  const [analysisRuns, setAnalysisRuns] = useState<AnomalyAnalysisRunRecord[]>([]);
  const [isLoadingBaselines, setIsLoadingBaselines] = useState(false);

  // Time-Series chart state
  const [chartDevice, setChartDevice] = useState('');
  const [chartParam, setChartParam] = useState('pm25');
  const [chartMeasurements, setChartMeasurements] = useState<StoredMeasurementDto[]>([]);
  const [isLoadingChart, setIsLoadingChart] = useState(false);

  // Active review dialog state
  const [reviewEvent, setReviewEvent] = useState<AnomalyEventRecord | null>(null);
  const [reviewFeedbackHistory, setReviewFeedbackHistory] = useState<AnomalyFeedbackRecord[]>([]);
  const [reviewDecision, setReviewDecision] = useState<AnomalyInterpretationStatus>('LIKELY_ENVIRONMENTAL_SIGNAL');
  const [reviewComment, setReviewComment] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  // Action states
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);
  const [actionErrorMessage, setActionErrorMessage] = useState<string | null>(null);
  const [isTriggeringAnalysis, setIsTriggeringAnalysis] = useState(false);
  const [isRebuildingBaselines, setIsRebuildingBaselines] = useState(false);

  // Active workspace tab
  const [activeTab, setActiveTab] = useState<'events' | 'inspector' | 'health' | 'baselines' | 'methods'>('events');

  // Load summary and devices
  const loadSummaryAndMeta = useCallback(async () => {
    setIsLoadingSummary(true);
    try {
      const [summaryRes, statusRes, devicesRes] = await Promise.all([
        apiRequest<{ summary?: AnomalySummaryDto }>('/monitoring/anomalies/summary'),
        apiRequest<{ operationalStatus?: string; version?: string }>('/monitoring/anomalies/status'),
        apiRequest<{ devices?: EnvironmentalDeviceDto[] }>('/monitoring/devices'),
      ]);

      if (summaryRes.ok && summaryRes.data?.summary) {
        setSummary(summaryRes.data.summary);
      }
      if (statusRes.ok && statusRes.data) {
        setEngineStatus(statusRes.data);
      }
      if (devicesRes.ok && devicesRes.data?.devices) {
        setDevices(devicesRes.data.devices);
        if (devicesRes.data.devices.length > 0 && !chartDevice) {
          const firstDev = devicesRes.data.devices[0];
          setChartDevice(firstDev.deviceId);
          if (firstDev.supportedMeasurements && firstDev.supportedMeasurements.length > 0) {
            setChartParam(firstDev.supportedMeasurements[0].measurementType);
          }
        }
      }
    } catch (err) {
      console.error('Failed to load anomaly engine summary:', err);
    } finally {
      setIsLoadingSummary(false);
    }
  }, [chartDevice]);

  // Load events
  const loadEvents = useCallback(async () => {
    setIsLoadingEvents(true);
    try {
      const queryParams = new URLSearchParams();
      if (selectedDeviceFilter) queryParams.set('deviceId', selectedDeviceFilter);
      if (selectedTypeFilter) queryParams.set('anomalyType', selectedTypeFilter);
      if (selectedPriorityFilter) queryParams.set('reviewPriority', selectedPriorityFilter);
      if (selectedStatusFilter) queryParams.set('eventStatus', selectedStatusFilter);
      queryParams.set('limit', '150');

      const res = await apiRequest<any>(`/monitoring/anomalies/events?${queryParams.toString()}`);
      if (res.ok && res.data?.events) {
        setEvents(res.data.events);
      }
    } catch (err) {
      console.error('Failed to load anomaly events:', err);
    } finally {
      setIsLoadingEvents(false);
    }
  }, [selectedDeviceFilter, selectedTypeFilter, selectedPriorityFilter, selectedStatusFilter]);

  // Load baselines and analysis runs
  const loadBaselines = useCallback(async () => {
    setIsLoadingBaselines(true);
    try {
      const [baseRes, runsRes] = await Promise.all([
        apiRequest<{ profiles?: AnomalyModelProfile[] }>('/monitoring/anomalies/baselines'),
        apiRequest<{ runs?: AnomalyAnalysisRunRecord[] }>('/monitoring/anomalies/runs'),
      ]);
      if (baseRes.ok && baseRes.data?.profiles) {
        setBaselines(baseRes.data.profiles);
      }
      if (runsRes.ok && runsRes.data?.runs) {
        setAnalysisRuns(runsRes.data.runs);
      }
    } catch (err) {
      console.error('Failed to load model profiles:', err);
    } finally {
      setIsLoadingBaselines(false);
    }
  }, []);

  // Load measurements for chart
  const loadChartMeasurements = useCallback(async (devId: string, param: string) => {
    if (!devId || !param) return;
    setIsLoadingChart(true);
    try {
      const res = await apiRequest<any>(`/monitoring/measurements?deviceId=${devId}&measurementType=${param}&limit=80`);
      if (res.ok && res.data?.measurements) {
        // Reverse to chronological order
        const chrono = [...res.data.measurements].reverse();
        setChartMeasurements(chrono);
      } else {
        setChartMeasurements([]);
      }
    } catch (err) {
      console.error('Failed to load measurements for chart:', err);
      setChartMeasurements([]);
    } finally {
      setIsLoadingChart(false);
    }
  }, []);

  useEffect(() => {
    loadSummaryAndMeta();
    loadBaselines();
  }, [loadSummaryAndMeta, loadBaselines]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (activeTab === 'baselines' || activeTab === 'health' || activeTab === 'inspector') {
      loadBaselines();
    }
  }, [activeTab, loadBaselines]);

  useEffect(() => {
    if (chartDevice && chartParam) {
      loadChartMeasurements(chartDevice, chartParam);
    }
  }, [chartDevice, chartParam, loadChartMeasurements]);

  // Open review modal
  const handleOpenReview = useCallback(async (event: AnomalyEventRecord) => {
    setReviewEvent(event);
    setReviewDecision(
      event.interpretationStatus !== 'CANDIDATE' ? event.interpretationStatus : 'LIKELY_ENVIRONMENTAL_SIGNAL',
    );
    setReviewComment('');
    setReviewError(null);

    try {
      const res = await apiRequest<any>(`/monitoring/anomalies/events/${event.id}`);
      if (res.ok && res.data?.feedback) {
        setReviewFeedbackHistory(res.data.feedback);
      } else {
        setReviewFeedbackHistory([]);
      }
    } catch {
      setReviewFeedbackHistory([]);
    }
  }, []);

  const handleCloseReview = useCallback(() => {
    setReviewEvent(null);
    if (searchParams.has('eventId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('eventId');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Support deep-link ?eventId=... from notifications
  const deepLinkEventId = searchParams.get('eventId');
  useEffect(() => {
    if (!deepLinkEventId) return;
    if (reviewEvent?.id === deepLinkEventId) return;
    const match = events.find((e) => e.id === deepLinkEventId);
    if (match) {
      void handleOpenReview(match);
      return;
    }
    let active = true;
    void apiRequest<{ event?: AnomalyEventRecord; feedback?: AnomalyFeedbackRecord[] }>(
      `/monitoring/anomalies/events/${encodeURIComponent(deepLinkEventId)}`,
    ).then((res) => {
      if (!active || !res.ok || !res.data?.event) return;
      setReviewEvent(res.data.event);
      setReviewFeedbackHistory(res.data.feedback ?? []);
      setReviewDecision('LIKELY_ENVIRONMENTAL_SIGNAL');
      setReviewComment('');
      setReviewError(null);
    });
    return () => {
      active = false;
    };
  }, [deepLinkEventId, events, handleOpenReview, reviewEvent?.id]);

  // Submit human review decision
  const handleSubmitReview = async () => {
    if (!reviewEvent) return;
    setIsSubmittingReview(true);
    setReviewError(null);

    try {
      const res = await apiRequest<any>(`/monitoring/anomalies/events/${reviewEvent.id}/feedback`, {
        method: 'POST',
        requireAuth: true,
        body: {
          decision: reviewDecision,
          explanation: reviewComment.trim(),
          supportingMeasurementIds: [reviewEvent.sourceMeasurementId],
        },
      });

      if (res.ok) {
        setActionSuccessMessage(`Review decision "${reviewDecision}" recorded for ${reviewEvent.id}.`);
        handleCloseReview();
        loadEvents();
        loadSummaryAndMeta();
      } else {
        setReviewError(res.error?.message || 'Failed to submit review decision.');
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmittingReview(false);
    }
  };

  // Update event lifecycle status (OPEN / ACKNOWLEDGED / RESOLVED)
  const handleUpdateEventStatus = async (nextStatus: AnomalyEventStatus) => {
    if (!reviewEvent) return;
    setIsUpdatingStatus(true);
    setReviewError(null);
    try {
      const res = await apiRequest<{ event?: AnomalyEventRecord }>(
        `/monitoring/anomalies/events/${reviewEvent.id}/status`,
        {
          method: 'PATCH',
          requireAuth: true,
          body: { eventStatus: nextStatus },
        },
      );
      if (res.ok && res.data?.event) {
        setReviewEvent(res.data.event);
        setActionSuccessMessage(`Event ${reviewEvent.id} marked as ${nextStatus}.`);
        loadEvents();
        loadSummaryAndMeta();
      } else {
        setReviewError(res.error?.message || 'Failed to update event status.');
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // Trigger on-demand analysis
  const handleTriggerAnalysis = async () => {
    if (!chartDevice || !chartParam) return;
    setIsTriggeringAnalysis(true);
    setActionSuccessMessage(null);
    setActionErrorMessage(null);
    try {
      const res = await apiRequest<any>('/monitoring/anomalies/analyze', {
        method: 'POST',
        requireAuth: true,
        body: { deviceId: chartDevice, measurementType: chartParam },
      });
      if (res.ok) {
        const sum = res.data?.summary;
        setActionSuccessMessage(
          `Analysis finished: Evaluated ${sum?.totalEvaluated ?? 0} historical samples. Identified ${sum?.newlyFlaggedAnomalies ?? 0} new anomalies. Baseline status: ${sum?.baselineStatus}.`,
        );
        loadEvents();
        loadSummaryAndMeta();
        loadChartMeasurements(chartDevice, chartParam);
      } else {
        setActionErrorMessage(res.error?.message || 'Analysis run failed.');
      }
    } catch (err) {
      setActionErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsTriggeringAnalysis(false);
    }
  };

  // Trigger rebuild baselines
  const handleRebuildBaselines = async () => {
    setIsRebuildingBaselines(true);
    setActionSuccessMessage(null);
    setActionErrorMessage(null);
    try {
      const res = await apiRequest<any>('/monitoring/anomalies/baselines/rebuild', {
        method: 'POST',
        requireAuth: true,
      });
      if (res.ok) {
        setActionSuccessMessage(res.data?.message || 'Baselines rebuilt successfully.');
        loadBaselines();
        loadSummaryAndMeta();
      } else {
        setActionErrorMessage(res.error?.message || 'Failed to rebuild baselines.');
      }
    } catch (err) {
      setActionErrorMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setIsRebuildingBaselines(false);
    }
  };

  // Helper tones
  const getPriorityTone = (priority: AnomalyReviewPriority): BadgeTone => {
    switch (priority) {
      case 'HIGH':
        return 'risk-high';
      case 'MODERATE':
        return 'risk-moderate';
      case 'LOW':
      default:
        return 'neutral';
    }
  };

  const getInterpretationTone = (status: AnomalyInterpretationStatus): BadgeTone => {
    switch (status) {
      case 'LIKELY_ENVIRONMENTAL_SIGNAL':
        return 'warning';
      case 'LIKELY_SENSOR_ISSUE':
        return 'error';
      case 'RESOLVED':
        return 'success';
      case 'FALSE_POSITIVE':
        return 'neutral';
      case 'UNDER_REVIEW':
        return 'info';
      case 'INSUFFICIENT_EVIDENCE':
        return 'neutral';
      case 'CANDIDATE':
      default:
        return 'inferred';
    }
  };

  // Filtered events
  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const match =
          e.deviceId.toLowerCase().includes(q) ||
          e.measurementType.toLowerCase().includes(q) ||
          e.anomalyType.toLowerCase().includes(q) ||
          e.explanation.toLowerCase().includes(q) ||
          e.id.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [events, searchQuery]);

  // Construct ChartFrame series
  const chartSeries = useMemo<ChartSeries[]>(() => {
    if (chartMeasurements.length === 0) return [];

    // Find baseline profile for this device/param
    const activeProfile = baselines.find(
      (b) => b.deviceId === chartDevice && b.measurementType === chartParam,
    );
    const medianVal = activeProfile?.baselineMedian ?? null;
    const madVal = activeProfile?.baselineMad ?? 0;
    const iqrSpread = madVal > 0 ? madVal * 1.5 : 2;

    // Series 1: Observed Telemetry Values
    const obsPoints = chartMeasurements.map((m) => ({
      timestamp: m.measuredAt,
      label: new Date(m.measuredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      value: m.rawValue,
      quality: (
        m.validationStatus === 'INVALID'
          ? 'POOR'
          : m.validationStatus === 'SUSPECT'
          ? 'SUSPECT'
          : m.validationStatus === 'UNAVAILABLE'
          ? 'MISSING'
          : 'GOOD'
      ) as 'GOOD' | 'SUSPECT' | 'POOR' | 'MISSING',
      upperBand: medianVal !== null ? medianVal + iqrSpread * 2 : undefined,
      lowerBand: medianVal !== null ? Math.max(0, medianVal - iqrSpread * 2) : undefined,
    }));

    // Series 2: Statistical Baseline Median
    const basePoints = chartMeasurements.map((m) => ({
      timestamp: m.measuredAt,
      label: new Date(m.measuredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      value: medianVal,
    }));

    return [
      {
        id: 'telemetry-series',
        label: `${chartParam.toUpperCase()} Observed Value`,
        origin: 'MEASURED',
        points: obsPoints,
      },
      {
        id: 'baseline-series',
        label: `Robust Baseline Median (${medianVal?.toFixed(1) ?? '—'})`,
        origin: 'CALCULATED',
        strokeKind: 'dashed',
        points: basePoints,
      },
    ];
  }, [chartMeasurements, chartDevice, chartParam, baselines, events]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {/* Compact Engine Action Bar (AppShell already renders page title & subtitle) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--color-border-subtle)]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              text={`In-Process Deterministic AI · ${engineStatus?.operationalStatus ?? 'ACTIVE'}`}
              tone="info"
              size="sm"
            />
            <span className="type-body-s text-[var(--color-text-secondary)]">
              Robust MAD, EWMA, CUSUM &amp; seeded Isolation Forest
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                loadSummaryAndMeta();
                loadEvents();
                loadBaselines();
                if (chartDevice && chartParam) loadChartMeasurements(chartDevice, chartParam);
              }}
              leadingIcon={<RefreshCw className="h-4 w-4" />}
            >
              Refresh
            </Button>
            {isPrivileged && (
              <Button
                variant="primary"
                size="sm"
                onClick={handleRebuildBaselines}
                isLoading={isRebuildingBaselines}
                leadingIcon={<Layers className="h-4 w-4" />}
              >
                Rebuild Baselines
              </Button>
            )}
          </div>
        </div>

        {/* Action alerts */}
        {actionSuccessMessage && (
          <Alert
            tone="success"
            title="Operation Successful"
            message={actionSuccessMessage}
            onDismiss={() => setActionSuccessMessage(null)}
          />
        )}
        {actionErrorMessage && (
          <Alert
            tone="error"
            title="Action Could Not Complete"
            message={actionErrorMessage}
            onDismiss={() => setActionErrorMessage(null)}
          />
        )}

        {/* Executive Summary Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[var(--color-text-muted)]">
              <span className="type-body-s font-medium">Active Candidate Anomalies</span>
              <AlertTriangle className="h-5 w-5 text-[var(--color-warning)]" />
            </div>
            <div className="mt-3">
              <span className="type-heading-l font-bold text-[var(--color-text-primary)] tabular-nums-lining">
                {isLoadingSummary ? '…' : summary?.activeAnomaliesCount ?? 0}
              </span>
              <span className="type-body-s text-[var(--color-text-muted)] ml-2">events requiring review</span>
            </div>
          </div>

          <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[var(--color-text-muted)]">
              <span className="type-body-s font-medium">High Priority Exceedances</span>
              <ShieldAlert className="h-5 w-5 text-[var(--color-error)]" />
            </div>
            <div className="mt-3">
              <span className="type-heading-l font-bold text-[var(--color-error)] tabular-nums-lining">
                {isLoadingSummary ? '…' : summary?.highPriorityCount ?? 0}
              </span>
              <span className="type-body-s text-[var(--color-text-muted)] ml-2">severe deviations</span>
            </div>
          </div>

          <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[var(--color-text-muted)]">
              <span className="type-body-s font-medium">Sensor Health Warnings</span>
              <Cpu className="h-5 w-5 text-[var(--color-info)]" />
            </div>
            <div className="mt-3">
              <span className="type-heading-l font-bold text-[var(--color-text-primary)] tabular-nums-lining">
                {isLoadingSummary ? '…' : summary?.sensorIssuesCount ?? 0}
              </span>
              <span className="type-body-s text-[var(--color-text-muted)] ml-2">stuck / drift / noise</span>
            </div>
          </div>

          <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col justify-between">
            <div className="flex items-center justify-between text-[var(--color-text-muted)]">
              <span className="type-body-s font-medium">Calibrated Baselines</span>
              <CheckCircle2 className="h-5 w-5 text-[var(--color-success)]" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="type-heading-l font-bold text-[var(--color-success)] tabular-nums-lining">
                {isLoadingSummary ? '…' : summary?.readyBaselinesCount ?? 0}
              </span>
              <span className="type-body-s text-[var(--color-text-muted)]">
                ready ({summary?.insufficientDataCount ?? 0} gathering history)
              </span>
            </div>
          </div>
        </div>

        {/* Workspace Navigation Tabs */}
        <div className="border-b border-[var(--color-border-subtle)] overflow-x-auto">
          <nav className="flex space-x-2 sm:space-x-4 whitespace-nowrap" role="tablist" aria-label="Anomaly workspace sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'events'}
              onClick={() => setActiveTab('events')}
              className={`py-2 px-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'events'
                  ? 'border-[var(--color-action-primary)] text-[var(--color-action-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Candidate Anomalies ({events.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'inspector'}
              onClick={() => setActiveTab('inspector')}
              className={`py-2 px-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'inspector'
                  ? 'border-[var(--color-action-primary)] text-[var(--color-action-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Time-Series Baseline Inspector
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'health'}
              onClick={() => setActiveTab('health')}
              className={`py-2 px-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'health'
                  ? 'border-[var(--color-action-primary)] text-[var(--color-action-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Sensor Diagnostics
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'baselines'}
              onClick={() => setActiveTab('baselines')}
              className={`py-2 px-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'baselines'
                  ? 'border-[var(--color-action-primary)] text-[var(--color-action-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Model Baselines &amp; Readiness
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'methods'}
              onClick={() => setActiveTab('methods')}
              className={`py-2 px-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'methods'
                  ? 'border-[var(--color-action-primary)] text-[var(--color-action-primary)]'
                  : 'border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Mathematical Models
            </button>
          </nav>
        </div>

        {/* TAB 1: CANDIDATE ANOMALIES & EVENTS */}
        {activeTab === 'events' && (
          <div className="space-y-4">
            {/* Filter Toolbar */}
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[220px]">
                <SearchField
                  label="Search"
                  showLabel
                  value={searchQuery}
                  onChange={(val) => setSearchQuery(val)}
                  placeholder="Filter by device, anomaly type, or description..."
                />
              </div>

              <div className="w-[180px]">
                <Select
                  label="Status"
                  value={selectedStatusFilter}
                  onChange={(e) => setSelectedStatusFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'OPEN', label: 'Open Events' },
                    { value: 'ACKNOWLEDGED', label: 'Acknowledged' },
                    { value: 'RESOLVED', label: 'Resolved' },
                  ]}
                />
              </div>

              <div className="w-[170px]">
                <Select
                  label="Priority"
                  value={selectedPriorityFilter}
                  onChange={(e) => setSelectedPriorityFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Priorities' },
                    { value: 'HIGH', label: 'High Priority' },
                    { value: 'MODERATE', label: 'Moderate' },
                    { value: 'LOW', label: 'Low' },
                  ]}
                />
              </div>

              <div className="w-[180px]">
                <Select
                  label="Anomaly Class"
                  value={selectedTypeFilter}
                  onChange={(e) => setSelectedTypeFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Classes' },
                    { value: 'ENVIRONMENTAL_SIGNAL_ANOMALY', label: 'Pollution Spike' },
                    { value: 'SENSOR_STUCK', label: 'Stuck Sensor' },
                    { value: 'SENSOR_DRIFT', label: 'Sensor Drift' },
                    { value: 'SENSOR_SPIKE', label: 'Single Spike' },
                    { value: 'SENSOR_NOISE', label: 'Excessive Noise' },
                    { value: 'COLLECTIVE_SHIFT', label: 'CUSUM Shift' },
                  ]}
                />
              </div>

              <div className="w-[180px]">
                <Select
                  label="Device"
                  value={selectedDeviceFilter}
                  onChange={(e) => setSelectedDeviceFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Devices' },
                    ...devices.map((d) => ({ value: d.deviceId, label: d.deviceName || d.deviceId })),
                  ]}
                />
              </div>
            </div>

            {/* Events Table */}
            <Panel
              title="Detected Environmental Anomalies"
              eyebrow="Review Candidates & Alerts"
              actions={
                <span className="type-body-s text-[var(--color-text-muted)]">
                  Showing {filteredEvents.length} events
                </span>
              }
            >
              {isLoadingEvents ? (
                <div className="py-12 text-center text-[var(--color-text-muted)]">
                  Loading detected anomaly candidates...
                </div>
              ) : filteredEvents.length === 0 ? (
                <EmptyState
                  title="No Anomaly Events Found"
                  reason={
                    searchQuery || selectedStatusFilter || selectedPriorityFilter
                      ? 'No events match the selected search and filter criteria.'
                      : 'No statistical anomalies detected. Environmental measurements remain within robust baseline limits.'
                  }
                  action={
                    searchQuery || selectedStatusFilter
                      ? {
                          label: 'Reset Filters',
                          onClick: () => {
                            setSearchQuery('');
                            setSelectedStatusFilter('');
                            setSelectedPriorityFilter('');
                            setSelectedTypeFilter('');
                            setSelectedDeviceFilter('');
                          },
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)] text-[var(--color-text-primary)] font-semibold">
                      <tr>
                        <th scope="col" className="px-3.5 py-2.5">Detected</th>
                        <th scope="col" className="px-3.5 py-2.5">Device</th>
                        <th scope="col" className="px-3.5 py-2.5">Parameter</th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">Observed vs Baseline</th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">Modified Z</th>
                        <th scope="col" className="px-3.5 py-2.5">Classification</th>
                        <th scope="col" className="px-3.5 py-2.5">Priority</th>
                        <th scope="col" className="px-3.5 py-2.5">Interpretation</th>
                        <th scope="col" className="px-3.5 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {filteredEvents.map((evt) => (
                        <tr key={evt.id} className="hover:bg-[var(--color-bg-sunken)]/40 transition-colors">
                          <td className="px-3.5 py-2.5 whitespace-nowrap type-mono-s text-[var(--color-text-muted)]">
                            {new Date(evt.lastDetectedAt).toLocaleDateString()}{' '}
                            {new Date(evt.lastDetectedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-[var(--color-text-primary)]">
                            {evt.deviceId}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span className="type-mono-s font-semibold uppercase">{evt.measurementType}</span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums-lining">
                            <span className="font-bold text-[var(--color-text-primary)]">
                              {evt.observedValue.toFixed(1)} {evt.unit}
                            </span>
                            <span className="block text-xs text-[var(--color-text-muted)]">
                              base: {evt.baselineValue.toFixed(1)} (Δ {evt.deviation > 0 ? '+' : ''}{evt.deviation.toFixed(1)})
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums-lining font-mono font-medium">
                            {(() => {
                              const z = evt.technicalDetails?.modifiedZScore;
                              const numZ = typeof z === 'number' ? z : null;
                              return (
                                <span
                                  className={
                                    numZ !== null && Math.abs(numZ) >= 4.0
                                      ? 'text-[var(--color-error)]'
                                      : 'text-[var(--color-warning)]'
                                  }
                                >
                                  {numZ !== null ? numZ.toFixed(2) : '—'}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Badge
                              text={evt.anomalyType.replace(/_/g, ' ')}
                              tone={
                                evt.anomalyType.includes('SENSOR')
                                  ? 'error'
                                  : evt.anomalyType === 'COLLECTIVE_SHIFT'
                                  ? 'info'
                                  : 'warning'
                              }
                              size="sm"
                            />
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Badge text={evt.reviewPriority} tone={getPriorityTone(evt.reviewPriority)} size="sm" />
                          </td>
                          <td className="px-3.5 py-2.5">
                            <Badge
                              text={evt.interpretationStatus.replace(/_/g, ' ')}
                              tone={getInterpretationTone(evt.interpretationStatus)}
                              size="sm"
                            />
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenReview(evt)}
                            >
                              Review
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        )}

        {/* TAB 2: TIME-SERIES BASELINE INSPECTOR */}
        {activeTab === 'inspector' && (
          <div className="space-y-4">
            {/* Inspector Controls */}
            <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-wrap items-end justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3 flex-1">
                <div className="min-w-[260px] flex-1 sm:flex-initial">
                  <Select
                    label="Select Device"
                    value={chartDevice}
                    onChange={(e) => {
                      const nextDevId = e.target.value;
                      setChartDevice(nextDevId);
                      const dev = devices.find((d) => d.deviceId === nextDevId);
                      if (
                        dev?.supportedMeasurements?.length &&
                        !dev.supportedMeasurements.some((m) => m.measurementType === chartParam)
                      ) {
                        setChartParam(dev.supportedMeasurements[0].measurementType);
                      }
                    }}
                    options={
                      devices.length > 0
                        ? devices.map((d) => ({
                            value: d.deviceId,
                            label: `${d.deviceName || d.deviceId} (${d.protocol})`,
                          }))
                        : [{ value: '', label: 'No devices registered' }]
                    }
                  />
                </div>

                <div className="min-w-[230px] flex-1 sm:flex-initial">
                  <Select
                    label="Measurement Parameter"
                    value={chartParam}
                    onChange={(e) => setChartParam(e.target.value)}
                    options={[
                      { value: 'pm25', label: 'PM2.5 (Air Particulate)' },
                      { value: 'pm10', label: 'PM10 (Coarse Particulate)' },
                      { value: 'turbidity', label: 'Turbidity (Water Clarity)' },
                      { value: 'ph', label: 'pH (Acidity)' },
                      { value: 'dissolved_oxygen', label: 'Dissolved Oxygen' },
                      { value: 'temperature', label: 'Temperature' },
                      { value: 'humidity', label: 'Humidity' },
                    ]}
                  />
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!chartDevice}
                  onClick={() => loadChartMeasurements(chartDevice, chartParam)}
                  isLoading={isLoadingChart}
                  leadingIcon={<RefreshCw className="h-4 w-4" />}
                >
                  Reload Telemetry
                </Button>
              </div>

              {isPrivileged && (
                <div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!chartDevice}
                    onClick={handleTriggerAnalysis}
                    isLoading={isTriggeringAnalysis}
                    leadingIcon={<Play className="h-4 w-4" />}
                  >
                    Run Anomaly Analysis
                  </Button>
                </div>
              )}
            </div>

            {/* Time Series Chart */}
            <ChartFrame
              title={`${chartParam.toUpperCase()} Time-Series Baseline & Anomaly Flags`}
              description="Continuous observed telemetry series contrasted with robust running median and IQR dispersion control bands."
              metric={chartParam.toUpperCase()}
              unit={chartMeasurements[0]?.unit || 'units'}
              locationLabel={chartDevice || 'Unknown Station'}
              timeRangeLabel="Recent Historical Window"
              lastUpdatedAt={chartMeasurements[chartMeasurements.length - 1]?.measuredAt || new Date().toISOString()}
              provenance={{
                origin: 'MEASURED',
                sourceName: `EcoSphere Ingest Pipeline (${chartDevice})`,
                observedAt: chartMeasurements[chartMeasurements.length - 1]?.measuredAt || new Date().toISOString(),
                isDemo: false,
                isSimulated: false,
              }}
              series={chartSeries}
              status={isLoadingChart ? 'loading' : chartMeasurements.length === 0 ? 'empty' : 'ready'}
              emptyTitle="No Telemetry Data Available"
              emptyReason={`No validated historical readings found for ${chartDevice} / ${chartParam}. Send telemetry through the ingestion worker to build baselines.`}
            />

            {/* Point by point audit log for the current view */}
            <Panel title="Telemetry Observations in Selected Window" eyebrow="Chronological Log">
              {chartMeasurements.length === 0 ? (
                <div className="py-6 text-center text-[var(--color-text-muted)]">No measurements in window.</div>
              ) : (
                <div className="overflow-x-auto max-h-[320px]">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead className="sticky top-0 bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)] text-[var(--color-text-primary)]">
                      <tr>
                        <th className="px-3.5 py-2">Timestamp</th>
                        <th className="px-3.5 py-2">Reading ID</th>
                        <th className="px-3.5 py-2 text-right">Value</th>
                        <th className="px-3.5 py-2">QA/QC Status</th>
                        <th className="px-3.5 py-2">Flags</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {chartMeasurements.map((m) => {
                        const isFlagged = events.some((e) => e.sourceMeasurementId === m.id);
                        return (
                          <tr
                            key={m.id}
                            className={
                              isFlagged
                                ? 'bg-[var(--color-bg-warning)]/20 hover:bg-[var(--color-bg-warning)]/30'
                                : 'hover:bg-[var(--color-bg-sunken)]/40'
                            }
                          >
                            <td className="px-3.5 py-2 type-mono-s text-[var(--color-text-muted)]">
                              {new Date(m.measuredAt).toLocaleString()}
                            </td>
                            <td className="px-3.5 py-2 type-mono-s text-xs">{m.id}</td>
                            <td className="px-3.5 py-2 text-right tabular-nums-lining font-bold">
                              {m.rawValue !== null ? `${m.rawValue} ${m.unit}` : 'null (UNAVAILABLE)'}
                            </td>
                            <td className="px-3.5 py-2">
                              <Badge
                                text={m.validationStatus}
                                tone={
                                  m.validationStatus === 'VALIDATED'
                                    ? 'success'
                                    : m.validationStatus === 'INVALID'
                                    ? 'error'
                                    : 'warning'
                                }
                                size="sm"
                              />
                            </td>
                            <td className="px-3.5 py-2">
                              {isFlagged ? (
                                <Badge text="ANOMALY FLAGGED" tone="error" size="sm" />
                              ) : (
                                <span className="text-xs text-[var(--color-text-muted)]">
                                  {m.qualityFlags.length > 0 ? m.qualityFlags.join(', ') : 'Normal'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        )}

        {/* TAB 3: SENSOR DIAGNOSTICS */}
        {activeTab === 'health' && (
          <div className="space-y-4">
            <Panel
              title="Sensor Degradation & Hardware Health Diagnostics"
              eyebrow="Integrity Engine"
              actions={
                <Button variant="secondary" size="sm" onClick={loadBaselines} leadingIcon={<RefreshCw className="h-4 w-4" />}>
                  Refresh Diagnostics
                </Button>
              }
            >
              <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
                The sensor integrity engine identifies physical instrument failure patterns without misclassifying them
                as environmental crises:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50">
                  <div className="flex items-center gap-2 mb-2">
                    <AlertOctagon className="h-5 w-5 text-[var(--color-error)]" />
                    <h3 className="type-heading-s font-semibold">Stuck Sensor Detection</h3>
                  </div>
                  <p className="type-body-s text-[var(--color-text-secondary)]">
                    Triggered when an analog sensor outputs identical values across ≥ 8 consecutive readings in a
                    parameter where natural micro-fluctuations normally occur.
                  </p>
                </div>

                <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50">
                  <div className="flex items-center gap-2 mb-2">
                    <TrendingUp className="h-5 w-5 text-[var(--color-warning)]" />
                    <h3 className="type-heading-s font-semibold">Monotonic Calibration Drift</h3>
                  </div>
                  <p className="type-body-s text-[var(--color-text-secondary)]">
                    Identifies gradual electrochemical sensor wear or membrane fouling (e.g. pH or optical dissolved
                    oxygen sensors) shifting away from baseline by &gt; 2.5 MAD units.
                  </p>
                </div>

                <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50">
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles className="h-5 w-5 text-[var(--color-info)]" />
                    <h3 className="type-heading-s font-semibold">Isolated Single-Point Spikes</h3>
                  </div>
                  <p className="type-body-s text-[var(--color-text-secondary)]">
                    Detects electrical transients, optical dust bursts, or radio transmission glitches where a single
                    reading jumps &gt; 3.5 Z-scores and immediately returns to normal baseline.
                  </p>
                </div>

                <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50">
                  <div className="flex items-center gap-2 mb-2">
                    <Activity className="h-5 w-5 text-[var(--color-warning)]" />
                    <h3 className="type-heading-s font-semibold">Excessive High-Frequency Noise</h3>
                  </div>
                  <p className="type-body-s text-[var(--color-text-secondary)]">
                    Flags loose grounding or moisture in sensor housing when short-term variance exceeds 4x historical
                    variance.
                  </p>
                </div>
              </div>

              {/* Sensor events list */}
              <div className="mt-6">
                <h4 className="type-heading-s font-medium mb-3">Active Sensor Health Events</h4>
                {events.filter((e) => e.anomalyType.startsWith('SENSOR_')).length === 0 ? (
                  <div className="p-6 text-center border border-dashed border-[var(--color-border-subtle)] rounded-[var(--radius-s)] text-[var(--color-text-muted)]">
                    No active sensor degradation or failure warnings detected.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                    {events
                      .filter((e) => e.anomalyType.startsWith('SENSOR_'))
                      .map((e) => (
                        <div key={e.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <Badge text={e.anomalyType} tone="error" size="sm" />
                              <span className="font-semibold text-[var(--color-text-primary)]">{e.deviceId}</span>
                              <span className="type-mono-s text-xs text-[var(--color-text-muted)]">({e.measurementType})</span>
                            </div>
                            <p className="type-body-s text-[var(--color-text-secondary)] mt-1">{e.explanation}</p>
                          </div>
                          <Button variant="secondary" size="sm" onClick={() => handleOpenReview(e)}>
                            Investigate
                          </Button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </Panel>
          </div>
        )}

        {/* TAB 4: MODEL BASELINES & READINESS */}
        {activeTab === 'baselines' && (
          <div className="space-y-4">
            <Panel
              title="Statistical Model Profiles & Baseline Status"
              eyebrow="Scientific Defensibility"
              actions={
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={loadBaselines} leadingIcon={<RefreshCw className="h-4 w-4" />}>
                    Refresh
                  </Button>
                  {isPrivileged && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleRebuildBaselines}
                      isLoading={isRebuildingBaselines}
                      leadingIcon={<Layers className="h-4 w-4" />}
                    >
                      Rebuild Profiles
                    </Button>
                  )}
                </div>
              }
            >
              <Alert
                tone="info"
                title="Strict Baseline Threshold Rule"
                message="To guarantee scientific integrity and prevent manufactured conclusions, EcoSphere requires a minimum of 15 validated observations before issuing statistical anomaly scores. Devices with insufficient observations are honestly presented as COLLECTING_HISTORY."
                className="mb-4"
              />

              {isLoadingBaselines ? (
                <div className="py-8 text-center text-[var(--color-text-muted)]">Loading model baseline profiles...</div>
              ) : baselines.length === 0 ? (
                <EmptyState
                  title="No Model Profiles Initialized"
                  reason="Model profiles are generated automatically when incoming telemetry arrives or when Rebuild Profiles is executed."
                  action={
                    isPrivileged
                      ? {
                          label: 'Initialize Profiles Now',
                          onClick: handleRebuildBaselines,
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)] text-[var(--color-text-primary)] font-semibold">
                      <tr>
                        <th className="px-3.5 py-2.5">Device</th>
                        <th className="px-3.5 py-2.5">Parameter</th>
                        <th className="px-3.5 py-2.5">Baseline Status</th>
                        <th className="px-3.5 py-2.5 text-right">Sample Count</th>
                        <th className="px-3.5 py-2.5 text-right">Robust Median</th>
                        <th className="px-3.5 py-2.5 text-right">MAD Dispersion</th>
                        <th className="px-3.5 py-2.5">Model Version</th>
                        <th className="px-3.5 py-2.5">Last Analysis</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {baselines.map((prof) => (
                        <tr key={prof.id} className="hover:bg-[var(--color-bg-sunken)]/40 transition-colors">
                          <td className="px-3.5 py-2.5 font-medium">{prof.deviceId}</td>
                          <td className="px-3.5 py-2.5 type-mono-s uppercase font-semibold">{prof.measurementType}</td>
                          <td className="px-3.5 py-2.5">
                            <Badge
                              text={prof.baselineStatus}
                              tone={
                                prof.baselineStatus === 'READY'
                                  ? 'success'
                                  : prof.baselineStatus === 'INSUFFICIENT_DATA'
                                  ? 'warning'
                                  : 'neutral'
                              }
                              size="sm"
                            />
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums-lining">
                            <span className={prof.baselineSampleCount >= 15 ? 'font-bold' : 'text-[var(--color-text-muted)]'}>
                              {prof.baselineSampleCount} / 15 min
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums-lining font-mono">
                            {prof.baselineStatus === 'READY' ? `${prof.baselineMedian.toFixed(2)} ${prof.unit}` : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums-lining font-mono">
                            {prof.baselineStatus === 'READY' ? `± ${prof.baselineMad.toFixed(2)}` : '—'}
                          </td>
                          <td className="px-3.5 py-2.5 text-xs text-[var(--color-text-muted)]">v{prof.modelVersion}</td>
                          <td className="px-3.5 py-2.5 text-xs text-[var(--color-text-muted)] whitespace-nowrap">
                            {prof.lastAnalysisAt ? new Date(prof.lastAnalysisAt).toLocaleString() : 'Pending'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {analysisRuns.length > 0 && (
              <Panel title="Recent Analysis Runs" eyebrow="Execution Audit Log">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse type-body-s">
                    <thead className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)] text-[var(--color-text-primary)] font-semibold">
                      <tr>
                        <th className="px-3.5 py-2">Completed</th>
                        <th className="px-3.5 py-2">Device / Parameter</th>
                        <th className="px-3.5 py-2">Mode</th>
                        <th className="px-3.5 py-2 text-right">Eligible / Input</th>
                        <th className="px-3.5 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {analysisRuns.slice(0, 10).map((run) => (
                        <tr key={run.id} className="hover:bg-[var(--color-bg-sunken)]/40">
                          <td className="px-3.5 py-2 type-mono-s text-xs text-[var(--color-text-muted)]">
                            {new Date(run.completedAt).toLocaleString()}
                          </td>
                          <td className="px-3.5 py-2">
                            <span className="font-medium">{run.deviceId}</span>{' '}
                            <span className="type-mono-s text-xs uppercase text-[var(--color-text-muted)]">
                              ({run.measurementType})
                            </span>
                          </td>
                          <td className="px-3.5 py-2 text-xs">{run.analysisMode}</td>
                          <td className="px-3.5 py-2 text-right tabular-nums-lining">
                            {run.eligibleSampleCount} / {run.inputSampleCount}
                          </td>
                          <td className="px-3.5 py-2">
                            <Badge
                              text={run.executionStatus}
                              tone={run.executionStatus === 'COMPLETED' ? 'success' : 'warning'}
                              size="sm"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            )}
          </div>
        )}

        {/* TAB 5: MATHEMATICAL MODELS & METHODOLOGY */}
        {activeTab === 'methods' && (
          <div className="space-y-4">
            <Panel title="Scientific Anomaly Detection Architecture" eyebrow="Detection Methodology">
              <div className="prose max-w-none text-[var(--color-text-secondary)] space-y-4 type-body-s">
                <p>
                  EcoSphere Anomaly Detection adheres to non-negotiable scientific standards:
                  <strong> zero hallucinated predictions, complete mathematical transparency, and robust division-by-zero protection.</strong>
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 not-prose my-4">
                  <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40">
                    <h3 className="type-heading-s font-semibold text-[var(--color-text-primary)]">1. Robust Modified Z-Score</h3>
                    <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                      Standard Z-scores use mean and standard deviation, which are corrupted by the very pollution spikes we
                      wish to detect. EcoSphere AI uses median and Median Absolute Deviation (MAD):
                    </p>
                    <div className="p-3 my-2 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded font-mono text-xs">
                      MAD = median(|x_i - median(X)|)<br />
                      M_i = 0.6745 * (x_i - median(X)) / max(MAD, IQR/1.349, 1e-4)
                    </div>
                  </div>

                  <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40">
                    <h3 className="type-heading-s font-semibold text-[var(--color-text-primary)]">2. Exponentially Weighted Moving Average (EWMA)</h3>
                    <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                      Tracks moving average with exponential weighting factor λ = 0.2 and dynamic time-varying control limits:
                    </p>
                    <div className="p-3 my-2 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded font-mono text-xs">
                      z_t = λ * x_t + (1 - λ) * z_(t-1)<br />
                      UCL/LCL = μ_0 ± L * σ * sqrt((λ / (2 - λ)) * [1 - (1 - λ)^(2t)])
                    </div>
                  </div>

                  <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40">
                    <h3 className="type-heading-s font-semibold text-[var(--color-text-primary)]">3. Cumulative Sum (CUSUM) Control Chart</h3>
                    <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                      Detects subtle, persistent shifts that individual point thresholds miss (e.g. chronic industrial effluent discharge):
                    </p>
                    <div className="p-3 my-2 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded font-mono text-xs">
                      C_i^+ = max(0, x_i - (μ_0 + k) + C_(i-1)^+)<br />
                      C_i^- = max(0, (μ_0 - k) - x_i + C_(i-1)^-)
                    </div>
                  </div>

                  <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/40">
                    <h3 className="type-heading-s font-semibold text-[var(--color-text-primary)]">4. In-Process Isolation Forest</h3>
                    <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                      Implemented in pure TypeScript with seeded LCG PRNG for 100% deterministic reproducibility.
                      Isolates anomalous feature vectors with fewer random recursive hyperplane cuts:
                    </p>
                    <div className="p-3 my-2 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded font-mono text-xs">
                      Score s(x, n) = 2^(-E(h(x)) / c(n))<br />
                      c(n) = 2 * (ln(n - 1) + 0.5772156649) - (2 * (n - 1) / n)
                    </div>
                  </div>
                </div>
              </div>
            </Panel>
          </div>
        )}

        {/* HUMAN REVIEW MODAL DIALOG */}
        {reviewEvent && (
          <Dialog
            isOpen={Boolean(reviewEvent)}
            onClose={handleCloseReview}
            title={`Review Anomaly: ${reviewEvent.measurementType.toUpperCase()} on ${reviewEvent.deviceId}`}
            description={`Event ID: ${reviewEvent.id} · Fingerprint: ${reviewEvent.eventFingerprint.slice(0, 12)} · Status: ${reviewEvent.eventStatus}`}
            size="md"
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2 w-full">
                <div className="flex items-center gap-2">
                  {isPrivileged && reviewEvent.eventStatus === 'OPEN' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleUpdateEventStatus('ACKNOWLEDGED')}
                      isLoading={isUpdatingStatus}
                    >
                      Acknowledge
                    </Button>
                  )}
                  {isPrivileged && reviewEvent.eventStatus !== 'RESOLVED' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleUpdateEventStatus('RESOLVED')}
                      isLoading={isUpdatingStatus}
                    >
                      Mark Resolved
                    </Button>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    onClick={handleCloseReview}
                    disabled={isSubmittingReview || isUpdatingStatus}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    onClick={handleSubmitReview}
                    isLoading={isSubmittingReview}
                    disabled={!isPrivileged || isUpdatingStatus}
                  >
                    Save Review Decision
                  </Button>
                </div>
              </div>
            }
          >
            <div className="space-y-4">
              {reviewError && <Alert tone="error" title="Review Error" message={reviewError} />}

              {!isPrivileged && (
                <Alert
                  tone="warning"
                  title="Observer Mode"
                  message="Signed-in users may inspect statistical evidence. Official adjudication requires a Reviewer, Researcher, or Administrator role."
                />
              )}

              {/* Statistical Metrics Breakdown */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] text-sm">
                <div>
                  <span className="text-[var(--color-text-muted)] block text-xs">Observed Measurement</span>
                  <span className="font-bold text-[var(--color-text-primary)] text-base">
                    {reviewEvent.observedValue} {reviewEvent.unit}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--color-text-muted)] block text-xs">Baseline Median (MAD)</span>
                  <span className="font-medium text-[var(--color-text-primary)] text-base">
                    {reviewEvent.baselineValue.toFixed(2)} (±
                    {typeof reviewEvent.technicalDetails?.baselineMad === 'number'
                      ? reviewEvent.technicalDetails.baselineMad.toFixed(2)
                      : '—'}
                    )
                  </span>
                </div>
                <div>
                  <span className="text-[var(--color-text-muted)] block text-xs">Modified Z-Score</span>
                  <span className="font-mono font-bold text-[var(--color-error)] text-base">
                    {typeof reviewEvent.technicalDetails?.modifiedZScore === 'number'
                      ? reviewEvent.technicalDetails.modifiedZScore.toFixed(3)
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--color-text-muted)] block text-xs">Primary Detection Method</span>
                  <span className="font-medium text-[var(--color-text-primary)]">
                    {reviewEvent.detectionMethod}
                  </span>
                </div>
              </div>

              {/* Formula & Explanation */}
              <div className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
                <span className="type-eyebrow text-[var(--color-text-accent)]">Algorithmic Explanation</span>
                <p className="type-body-s text-[var(--color-text-secondary)] mt-1">{reviewEvent.explanation}</p>
              </div>

              {/* Decision form */}
              {isPrivileged && (
                <div className="space-y-3 pt-2">
                  <Select
                    label="Adjudication Decision"
                    value={reviewDecision}
                    onChange={(e) => setReviewDecision(e.target.value as AnomalyInterpretationStatus)}
                    options={[
                      { value: 'LIKELY_ENVIRONMENTAL_SIGNAL', label: 'Likely Environmental Event (Valid Spike)' },
                      { value: 'LIKELY_SENSOR_ISSUE', label: 'Likely Sensor Issue (Hardware Failure/Drift)' },
                      { value: 'FALSE_POSITIVE', label: 'False Positive (Close Candidate)' },
                      { value: 'UNDER_REVIEW', label: 'Under Review' },
                      { value: 'INSUFFICIENT_EVIDENCE', label: 'Insufficient Evidence' },
                      { value: 'RESOLVED', label: 'Resolved / Action Completed' },
                    ]}
                  />

                  <TextArea
                    label="Reviewer Rationale & Field Notes"
                    placeholder="Provide evidence rationale for this decision (e.g. verified with nearby secondary station, or instrument serviced on site)..."
                    value={reviewComment}
                    onChange={(e) => setReviewComment(e.target.value)}
                    rows={3}
                  />
                </div>
              )}

              {/* Feedback History */}
              {reviewFeedbackHistory.length > 0 && (
                <div className="pt-2">
                  <h4 className="type-heading-s font-semibold mb-2">Previous Review Audit Trail</h4>
                  <div className="space-y-2 max-h-[140px] overflow-y-auto">
                    {reviewFeedbackHistory.map((fb) => (
                      <div key={fb.id} className="p-2 rounded bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] text-xs">
                        <div className="flex items-center justify-between font-medium">
                          <span>{fb.actorDisplay}</span>
                          <span className="text-[var(--color-text-muted)]">{new Date(fb.createdAt).toLocaleString()}</span>
                        </div>
                        <div className="mt-1 font-semibold text-[var(--color-action-primary)]">
                          {fb.decision.replace(/_/g, ' ')}
                        </div>
                        {fb.explanation && <p className="mt-1 text-[var(--color-text-secondary)]">{fb.explanation}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Dialog>
        )}
      </div>
    </AppShell>
  );
};
