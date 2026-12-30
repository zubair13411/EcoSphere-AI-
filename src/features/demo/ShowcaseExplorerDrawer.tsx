import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Compass,
  RotateCcw,
  LogOut,
  ExternalLink,
  ShieldAlert,
  Sparkles,
  Layers,
  MapPin,
  CheckCircle,
  FileText,
} from 'lucide-react';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { Drawer, Badge, Button } from '../../components/ui';

export const ShowcaseExplorerDrawer: React.FC = () => {
  const {
    showExplorerDrawer,
    setShowExplorerDrawer,
    catalog,
    showcaseIdentity,
    resetDemo,
    exitDemo,
  } = useShowcaseDemo();

  const [activeTab, setActiveTab] = useState<'storylines' | 'features' | 'f15'>('storylines');
  const [resetting, setResetting] = useState(false);

  const handleReset = async () => {
    setResetting(true);
    await resetDemo();
    setResetting(false);
  };

  if (!catalog) return null;

  return (
    <Drawer
      isOpen={showExplorerDrawer}
      onClose={() => setShowExplorerDrawer(false)}
      title="Showcase Demo Explorer"
      description="Explore preloaded storylines, all 20 modules, and precomputed copilot previews."
    >
      <div className="space-y-6 text-stone-900 pb-8">
        {/* Banner / Identity Summary */}
        <div className="p-4 bg-stone-100/80 border border-stone-200 rounded-lg space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge text="DEMO ACCOUNT" tone="simulated" size="sm" />
              <span className="text-sm font-semibold">{showcaseIdentity?.displayName}</span>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-stone-500 font-mono">
              <span>Roles:</span>
              <span className="font-medium text-stone-700">Member • Researcher • Reviewer • Admin</span>
            </div>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">
            Organization: <strong className="text-stone-800">{showcaseIdentity?.organizationName}</strong>. Operating inside an isolated, in-memory sandbox. Mutations do not affect real data.
          </p>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-stone-200 gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('storylines')}
            className={`pb-2.5 transition-colors border-b-2 -mb-[2px] ${
              activeTab === 'storylines'
                ? 'border-stone-900 text-stone-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            Connected Storylines (3)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('features')}
            className={`pb-2.5 transition-colors border-b-2 -mb-[2px] ${
              activeTab === 'features'
                ? 'border-stone-900 text-stone-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            All 20 Features (F01–F20)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('f15')}
            className={`pb-2.5 transition-colors border-b-2 -mb-[2px] flex items-center gap-1.5 ${
              activeTab === 'f15'
                ? 'border-stone-900 text-stone-900'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-600" />
            <span>F15 Copilot Preview</span>
          </button>
        </div>

        {/* Tab 1: Connected Storylines */}
        {activeTab === 'storylines' && (
          <div className="space-y-4">
            {catalog.storylines.map((st) => (
              <div
                key={st.id}
                className="p-4 bg-white border border-stone-200 rounded-lg shadow-sm space-y-3 hover:border-stone-300 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs px-1.5 py-0.5 bg-stone-100 rounded text-stone-700 font-semibold">
                        {st.code}
                      </span>
                      <h4 className="font-semibold text-stone-900 text-base">{st.name}</h4>
                    </div>
                    <p className="text-xs text-stone-500 mt-0.5">{st.domain}</p>
                  </div>
                  <span className="text-[11px] font-mono px-2 py-0.5 bg-stone-50 border border-stone-200 text-stone-600 rounded">
                    {st.provenanceLabel}
                  </span>
                </div>

                <p className="text-xs text-stone-600 leading-relaxed">{st.summary}</p>

                {st.linkedRoutes && st.linkedRoutes.length > 0 && (
                  <div className="pt-2 border-t border-stone-100 flex flex-wrap gap-2">
                    {st.linkedRoutes.map((lr) => (
                      <Link
                        key={lr.to}
                        to={lr.to}
                        onClick={() => setShowExplorerDrawer(false)}
                        className="inline-flex items-center gap-1 text-xs px-2.5 py-1 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded text-stone-700 font-medium transition-colors"
                      >
                        <span className="font-mono text-[10px] text-stone-400">{lr.featureId}</span>
                        <span>{lr.label}</span>
                        <ExternalLink className="w-3 h-3 text-stone-400 ml-0.5" />
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Tab 2: Feature Directory (F01–F20) */}
        {activeTab === 'features' && (
          <div className="space-y-3">
            <p className="text-xs text-stone-500">
              Every feature module runs against the isolated demonstration sandbox with 2–3 preloaded records.
            </p>
            <div className="grid grid-cols-1 gap-2.5">
              {catalog.featureExamples.map((fe) => (
                <div
                  key={fe.featureId}
                  className="p-3 bg-white border border-stone-200 rounded-lg text-xs space-y-2 hover:border-stone-300 transition"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-stone-700 bg-stone-100 px-1.5 py-0.5 rounded text-[11px]">
                        {fe.featureId}
                      </span>
                      <Link
                        to={fe.route}
                        onClick={() => setShowExplorerDrawer(false)}
                        className="font-semibold text-stone-900 hover:text-emerald-700 hover:underline underline-offset-2 flex items-center gap-1"
                      >
                        {fe.featureName}
                        <ExternalLink className="w-3 h-3 text-stone-400" />
                      </Link>
                    </div>
                    <span className="font-mono text-[10px] text-stone-500 bg-stone-50 px-1.5 py-0.5 border border-stone-200 rounded">
                      {fe.provenance}
                    </span>
                  </div>

                  <ul className="space-y-1 pl-1">
                    {fe.examples.map((ex, i) => (
                      <li key={i} className="flex items-baseline justify-between gap-2 text-stone-600">
                        <span className="truncate">• {ex.title}: <span className="text-stone-500">{ex.detail}</span></span>
                        <span className="shrink-0 font-mono text-[10px] text-stone-400">[{ex.status}]</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Tab 3: F15 Copilot Preview */}
        {activeTab === 'f15' && (
          <div className="space-y-4">
            <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-lg space-y-1.5">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-xs">
                <Sparkles className="w-4 h-4 text-amber-700" />
                <span>{catalog.f15CopilotPreview.statusLabel}</span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                {catalog.f15CopilotPreview.note}
              </p>
            </div>

            <div className="space-y-3">
              {catalog.f15CopilotPreview.walkthroughs.map((w) => (
                <div key={w.id} className="p-4 bg-white border border-stone-200 rounded-lg space-y-2 text-xs">
                  <div className="font-medium text-stone-900 flex items-start gap-2">
                    <span className="text-stone-400 font-mono">Q:</span>
                    <span>{w.prompt}</span>
                  </div>
                  <div className="p-3 bg-stone-50 border border-stone-200/80 rounded text-stone-700 leading-relaxed space-y-2">
                    <p>{w.answerSummary}</p>
                    <div className="pt-2 border-t border-stone-200/60 flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-stone-500">
                      <span>Cites sandbox records:</span>
                      {w.citedDemoRecords.map((cr) => (
                        <span key={cr} className="px-1.5 py-0.5 bg-white border border-stone-200 rounded text-stone-700">
                          {cr}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="text-[10px] text-stone-400 italic">
                    {w.caveats}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Drawer Actions */}
        <div className="pt-4 border-t border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleReset}
              disabled={resetting}
              className="flex items-center gap-1.5 text-xs text-stone-700"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
              <span>{resetting ? 'Resetting...' : 'Reset Sandbox'}</span>
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/sign-up"
              onClick={() => {
                setShowExplorerDrawer(false);
                void exitDemo('/sign-up');
              }}
              className="text-xs text-stone-600 hover:text-stone-900 underline underline-offset-4 font-medium"
            >
              Create your own account
            </Link>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setShowExplorerDrawer(false);
                void exitDemo();
              }}
              className="flex items-center gap-1.5 text-xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit Demo</span>
            </Button>
          </div>
        </div>
      </div>
    </Drawer>
  );
};
