import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Sparkles, ArrowLeft, ShieldAlert, CheckCircle2, HelpCircle } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useToast, Badge, Button } from '../../components/ui';
import { AppShell } from '../../components/layout';
import type { RouteMeta } from '../../app/routeCatalog';
import type { RecommendationRecordServer, RecommendationRequestRecord, RecommendationExplanation, ResourceEstimate } from '../../server/recommendations/recommendationTypes';
import { fetchRecommendationDetail } from './recommendationService';

export const RecommendationDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { recommendationId } = useParams<{ recommendationId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [data, setData] = useState<{
    recommendation: RecommendationRecordServer;
    request: RecommendationRequestRecord;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!recommendationId) return;
    fetchRecommendationDetail(recommendationId)
      .then((res) => setData(res))
      .catch((err) => pushToast({ tone: 'error', message: err.message || 'Failed to load recommendation detail' }))
      .finally(() => setLoading(false));
  }, [recommendationId]);

  if (loading) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="p-12 text-center text-[var(--color-muted)]">Loading recommendation detail...</div>
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="p-12 text-center text-[var(--color-muted)]">Recommendation not found.</div>
      </AppShell>
    );
  }

  const { recommendation, request } = data;
  const explanation: RecommendationExplanation = JSON.parse(recommendation.explanationJson || '{}');
  const resources: ResourceEstimate = JSON.parse(recommendation.resourcesJson || '{}');

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="max-w-3xl mx-auto space-y-6 pb-12">
        <div className="flex items-center justify-between">
          <Button variant="secondary" onClick={() => navigate('/app/intelligence/recommendations')} className="flex items-center gap-2">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Recommendations</span>
          </Button>
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-muted)]">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>Recommendation Detail</span>
          </div>
        </div>

        <div className="bg-[var(--color-surface)] p-6 md:p-8 border border-[var(--color-border)] rounded-xl shadow-sm space-y-6">
          {recommendation.isSafetyWarning && (
            <div className="bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 p-4 rounded-lg flex items-center gap-3">
              <ShieldAlert className="w-6 h-6 text-red-600 shrink-0" />
              <div>
                <h4 className="text-sm font-bold text-red-900 dark:text-red-200">Safety Policy Advisory</h4>
                <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">{recommendation.safetyMessage}</p>
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center gap-2 mb-2">
              <Badge
                tone={recommendation.evidenceClass === 'Evidence-supported guidance' ? 'success' : 'warning'}
                text={recommendation.evidenceClass}
              />
              <span className="text-xs font-semibold px-2 py-0.5 bg-[var(--color-bg-sunken)] rounded text-[var(--color-text)]">
                Priority: {recommendation.priority}
              </span>
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text)]">{recommendation.title}</h2>
            <p className="text-sm text-[var(--color-muted)] mt-1">{recommendation.priorityReason}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[var(--color-bg-sunken)] p-4 rounded-lg text-xs">
            <div>
              <span className="font-semibold text-[var(--color-muted)] uppercase block mb-0.5">Location & Issue</span>
              <span className="font-semibold text-[var(--color-text)]">{request.locationName}</span>
              <div className="text-[var(--color-muted)] truncate">{request.issue}</div>
            </div>
            <div>
              <span className="font-semibold text-[var(--color-muted)] uppercase block mb-0.5">Resources</span>
              <span>{resources.people} · {resources.time} · {resources.costLevel}</span>
            </div>
            <div>
              <span className="font-semibold text-[var(--color-muted)] uppercase block mb-0.5">Status</span>
              <Badge tone="info" text={recommendation.status} />
            </div>
          </div>

          <div className="space-y-4 text-sm">
            <div>
              <h3 className="font-semibold text-xs text-[var(--color-muted)] uppercase mb-1">Expected Outcomes</h3>
              <p className="text-[var(--color-text)]">{recommendation.expectedOutcomes}</p>
            </div>
            <div>
              <h3 className="font-semibold text-xs text-[var(--color-muted)] uppercase mb-1">Limitations & Risks</h3>
              <p className="text-[var(--color-muted)]">{recommendation.limitationsRisks}</p>
            </div>
            <div>
              <h3 className="font-semibold text-xs text-[var(--color-muted)] uppercase mb-1">Evidence & References</h3>
              <ul className="list-disc list-inside space-y-1 text-xs text-[var(--color-text)]">
                {explanation.references?.map((ref, idx) => (
                  <li key={idx}>
                    <span className="font-semibold">{ref.title}</span> ({ref.source})
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
