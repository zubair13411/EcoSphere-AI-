import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  MapPin,
  ShieldAlert,
  CheckCircle2,
  Bookmark,
  XCircle,
  HelpCircle,
  ArrowRight,
  Sliders,
  FileText,
  Clock,
  Users,
  DollarSign,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useToast, Badge, Button, EmptyState } from '../../components/ui';
import { AppShell } from '../../components/layout';
import type { RouteMeta } from '../../app/routeCatalog';
import type {
  RecommendationRecordServer,
  RecommendationRequestRecord,
  BudgetLevel,
  PeopleAvailable,
  Timeframe,
  RecommendationExplanation,
  ResourceEstimate,
} from '../../server/recommendations/recommendationTypes';
import { generateRecommendations, updateRecommendationStatus, submitRecommendationFeedback } from './recommendationService';

export const RecommendationEnginePage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [locationName, setLocationName] = useState('Central District Park');
  const [issue, setIssue] = useState('Urban heat island effect and high summer surface temperatures');
  const [budgetLevel, setBudgetLevel] = useState<BudgetLevel>('Moderate');
  const [peopleAvailable, setPeopleAvailable] = useState<PeopleAvailable>('6-20');
  const [timeframe, setTimeframe] = useState<Timeframe>('1-3 months');

  const [loading, setLoading] = useState(false);
  const [activeRequest, setActiveRequest] = useState<RecommendationRequestRecord | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationRecordServer[]>([]);

  // Drawer state for "Why this?" explanation
  const [selectedRecForWhy, setSelectedRecForWhy] = useState<RecommendationRecordServer | null>(null);

  // Feedback modal state
  const [feedbackRecId, setFeedbackRecId] = useState<string | null>(null);
  const [feedbackHelpful, setFeedbackHelpful] = useState<boolean>(true);
  const [feedbackReason, setFeedbackReason] = useState('');

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locationName.trim() || !issue.trim()) {
      pushToast({ tone: 'error', message: 'Please specify both a location name and an environmental issue.' });
      return;
    }

    try {
      setLoading(true);
      const res = await generateRecommendations({
        locationName: locationName.trim(),
        issue: issue.trim(),
        budgetLevel,
        peopleAvailable,
        timeframe,
      });
      setActiveRequest(res.request);
      setRecommendations(res.recommendations);
      pushToast({ tone: 'success', message: `Generated ${res.recommendations.length} AI Green Recommendations.` });
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to generate recommendations' });
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (recId: string, status: 'SAVED' | 'DISMISSED' | 'ACTIVE') => {
    try {
      await updateRecommendationStatus(recId, status);
      setRecommendations((prev) => prev.map((r) => (r.id === recId ? { ...r, status } : r)));
      pushToast({ tone: 'success', message: `Recommendation ${status === 'SAVED' ? 'saved to workspace' : 'dismissed'}.` });
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to update status' });
    }
  };

  const handleStartIntervention = (rec: RecommendationRecordServer) => {
    // Navigate to F16 Interventions proposal with prefilled data
    navigate('/app/interventions/new', {
      state: {
        title: rec.title,
        description: rec.expectedOutcomes,
        location: activeRequest?.locationName || locationName,
        category: 'Urban Greening',
      },
    });
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-[var(--color-surface)] p-6 rounded-xl border border-[var(--color-border)] shadow-sm">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] mb-1">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              <span>Green Recommendation Engine</span>
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text)]">Actionable Environmental Recommendations</h2>
            <p className="text-sm text-[var(--color-muted)] mt-1">
              Evidence-supported guidance and AI suggestions tailored to local site conditions, constraints, and community resources.
            </p>
          </div>
        </div>

        {/* Main 3/9 Grid Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Panel: Location, Issue, Constraints (3 cols) */}
          <div className="lg:col-span-3 bg-[var(--color-surface)] p-5 rounded-xl border border-[var(--color-border)] shadow-sm space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[var(--color-text)] flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-600" />
              <span>Location & Constraints</span>
            </h2>

            <form onSubmit={handleGenerate} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Location / Site Name *
                </label>
                <input
                  type="text"
                  required
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="e.g. Riverside District, Zone 4"
                  className="w-full px-3 py-2 bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Environmental Issue *
                </label>
                <textarea
                  rows={3}
                  required
                  value={issue}
                  onChange={(e) => setIssue(e.target.value)}
                  placeholder="Describe the issue (e.g. urban heat, stormwater runoff, soil erosion)..."
                  className="w-full px-3 py-2 bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Budget Level
                </label>
                <select
                  value={budgetLevel}
                  onChange={(e) => setBudgetLevel(e.target.value as BudgetLevel)}
                  className="w-full px-3 py-2 bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg text-sm"
                >
                  <option value="Low">Low (Volunteer / Minimal cost)</option>
                  <option value="Moderate">Moderate (Grant / Community fund)</option>
                  <option value="High">High (Municipal / Capital project)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  People Available
                </label>
                <select
                  value={peopleAvailable}
                  onChange={(e) => setPeopleAvailable(e.target.value as PeopleAvailable)}
                  className="w-full px-3 py-2 bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg text-sm"
                >
                  <option value="1-5">1–5 people</option>
                  <option value="6-20">6–20 volunteers</option>
                  <option value="20+">20+ community members</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Timeframe
                </label>
                <select
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value as Timeframe)}
                  className="w-full px-3 py-2 bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg text-sm"
                >
                  <option value="Immediate">Immediate (Days / Weeks)</option>
                  <option value="1-3 months">1–3 months</option>
                  <option value="6+ months">6+ months (Long-term)</option>
                </select>
              </div>

              <Button
                type="submit"
                variant="primary"
                disabled={loading}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-2 mt-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>{loading ? 'Synthesizing...' : 'Generate Recommendations'}</span>
              </Button>
            </form>
          </div>

          {/* Center Panel: Recommendation Cards (9 cols) */}
          <div className="lg:col-span-9 space-y-4">
            {recommendations.length === 0 ? (
              <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl p-12">
                <EmptyState
                  title="No Recommendations Generated Yet"
                  reason="Configure your location, issue, and constraints on the left and click Generate Recommendations."
                />
              </div>
            ) : (
              recommendations.map((rec) => {
                const resources: ResourceEstimate = JSON.parse(rec.resourcesJson || '{}');
                return (
                  <div
                    key={rec.id}
                    className="bg-[var(--color-surface)] p-6 rounded-xl border border-[var(--color-border)] shadow-sm space-y-4 relative"
                  >
                    {rec.isSafetyWarning && (
                      <div className="bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 p-4 rounded-lg flex items-center gap-3">
                        <ShieldAlert className="w-6 h-6 text-red-600 shrink-0" />
                        <div>
                          <h4 className="text-sm font-bold text-red-900 dark:text-red-200">Safety Policy Advisory</h4>
                          <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">{rec.safetyMessage}</p>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge
                          tone={rec.evidenceClass === 'Evidence-supported guidance' ? 'success' : 'warning'}
                          text={rec.evidenceClass}
                        />
                        <span className="text-xs font-semibold px-2 py-0.5 bg-[var(--color-bg-sunken)] rounded text-[var(--color-text)]">
                          Priority: {rec.priority}
                        </span>
                      </div>
                      <span className="text-xs font-mono text-[var(--color-muted)]">ID: {rec.id.slice(0, 8)}</span>
                    </div>

                    <div>
                      <h3 className="text-xl font-bold text-[var(--color-text)]">{rec.title}</h3>
                      <p className="text-sm text-[var(--color-text-secondary)] mt-1">{rec.priorityReason}</p>
                    </div>

                    {/* Resources & Outcomes Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-[var(--color-bg-sunken)] p-4 rounded-lg text-xs">
                      <div>
                        <span className="font-semibold text-[var(--color-muted)] uppercase block mb-0.5 flex items-center gap-1">
                          <Users className="w-3.5 h-3.5" /> People & Time
                        </span>
                        <span>{resources.people || 'N/A'} · {resources.time || 'N/A'}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--color-muted)] uppercase block mb-0.5 flex items-center gap-1">
                          <DollarSign className="w-3.5 h-3.5" /> Cost Level
                        </span>
                        <span>{resources.costLevel || 'N/A'}</span>
                      </div>
                      <div>
                        <span className="font-semibold text-[var(--color-muted)] uppercase block mb-0.5">Key Materials</span>
                        <span className="truncate block">{resources.materials?.join(', ') || 'None'}</span>
                      </div>
                    </div>

                    <div className="space-y-1 text-sm">
                      <div>
                        <span className="font-semibold text-xs text-[var(--color-muted)] uppercase">Expected Outcome:</span>
                        <p className="text-[var(--color-text)]">{rec.expectedOutcomes}</p>
                      </div>
                      <div>
                        <span className="font-semibold text-xs text-[var(--color-muted)] uppercase">Limitations & Risks:</span>
                        <p className="text-[var(--color-muted)] text-xs">{rec.limitationsRisks}</p>
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--color-border)]">
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          className="text-xs px-3 py-1.5 flex items-center gap-1.5"
                          onClick={() => setSelectedRecForWhy(rec)}
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          <span>Why this?</span>
                        </Button>
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          className="text-xs px-3 py-1.5"
                          onClick={() => handleStatusChange(rec.id, rec.status === 'SAVED' ? 'ACTIVE' : 'SAVED')}
                        >
                          <Bookmark className={`w-3.5 h-3.5 mr-1 inline ${rec.status === 'SAVED' ? 'fill-current' : ''}`} />
                          <span>{rec.status === 'SAVED' ? 'Saved' : 'Save'}</span>
                        </Button>
                        <Button
                          variant="secondary"
                          className="text-xs px-3 py-1.5 text-red-600 hover:bg-red-50"
                          onClick={() => handleStatusChange(rec.id, 'DISMISSED')}
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1 inline" />
                          <span>Not relevant</span>
                        </Button>
                        {!rec.isSafetyWarning && (
                          <Button
                            variant="primary"
                            className="text-xs px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                            onClick={() => handleStartIntervention(rec)}
                          >
                            <span>Start Intervention</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* "Why this?" Explanation Drawer Modal */}
        {selectedRecForWhy && (() => {
          const explanation: RecommendationExplanation = JSON.parse(selectedRecForWhy.explanationJson || '{}');
          return (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="max-w-xl w-full p-6 rounded-xl border border-[var(--color-border)] shadow-xl space-y-4 bg-[var(--color-surface)] max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-[var(--color-text)] flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-emerald-600" />
                    <span>Why This Recommendation?</span>
                  </h3>
                  <button
                    onClick={() => setSelectedRecForWhy(null)}
                    className="text-gray-400 hover:text-gray-600 text-lg font-bold"
                  >
                    ×
                  </button>
                </div>

                <div className="space-y-4 text-sm">
                  <div>
                    <span className="font-semibold text-xs text-[var(--color-muted)] uppercase block">Model / Rule Engine</span>
                    <span className="font-mono text-xs text-emerald-600">{explanation.matchingRuleOrModel}</span>
                  </div>

                  <div>
                    <span className="font-semibold text-xs text-[var(--color-muted)] uppercase block mb-1">Inputs Used</span>
                    <div className="bg-[var(--color-bg-sunken)] p-3 rounded-lg text-xs space-y-1 font-mono">
                      <div>Location: {explanation.inputsUsed?.locationName}</div>
                      <div>Issue: {explanation.inputsUsed?.issue}</div>
                      <div>Budget: {explanation.inputsUsed?.budgetLevel} | People: {explanation.inputsUsed?.peopleAvailable}</div>
                      <div>Timeframe: {explanation.inputsUsed?.timeframe}</div>
                    </div>
                  </div>

                  <div>
                    <span className="font-semibold text-xs text-[var(--color-muted)] uppercase block mb-1">References & Evidence</span>
                    <ul className="space-y-1 text-xs list-disc list-inside text-[var(--color-text)]">
                      {explanation.references?.map((ref, idx) => (
                        <li key={idx}>
                          <span className="font-semibold">{ref.title}</span> ({ref.source} — {ref.reviewedByHuman ? 'Human reviewed' : 'AI inferred'})
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <span className="font-semibold text-xs text-[var(--color-muted)] uppercase block mb-1">Assumptions & Limitations</span>
                    <ul className="space-y-1 text-xs list-disc list-inside text-[var(--color-muted)]">
                      {explanation.assumptions?.map((ass, idx) => (
                        <li key={idx}>{ass}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <span className="font-semibold text-xs text-[var(--color-muted)] uppercase block">What would change this suggestion?</span>
                    <p className="text-xs text-[var(--color-text)] mt-0.5">{explanation.whatWouldChangeSuggestion}</p>
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <Button variant="secondary" onClick={() => setSelectedRecForWhy(null)}>
                    Close
                  </Button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </AppShell>
  );
};
