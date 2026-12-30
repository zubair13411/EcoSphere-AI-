import React, { useEffect, useState, useTransition } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trees,
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Activity,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { useToast } from '../../components/ui';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button, EmptyState } from '../../components/ui';
import type { RouteMeta } from '../../app/routeCatalog';
import type { TreeRecordServer, TreeSummaryStats, TreeCondition } from '../../server/trees/treeTypes';
import { fetchTreeSummary, fetchTrees } from './treesService';

export const TreesRegistryPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const { firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [summary, setSummary] = useState<TreeSummaryStats | null>(null);
  const [trees, setTrees] = useState<TreeRecordServer[]>([]);
  const [loading, setLoading] = useState(true);
  const [, startTransition] = useTransition();

  const [search, setSearch] = useState('');
  const [conditionFilter, setConditionFilter] = useState<string>('ALL');
  const [campaignFilter] = useState<string>('');

  const loadData = async () => {
    if (!isVerifiedCloud) {
      setSummary(null);
      setTrees([]);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [sumRes, listRes] = await Promise.all([
        fetchTreeSummary(),
        fetchTrees({
          condition: conditionFilter !== 'ALL' ? (conditionFilter as TreeCondition) : undefined,
          campaign: campaignFilter || undefined,
          search: search || undefined,
        }),
      ]);
      setSummary(sumRes);
      setTrees(listRes);
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to load tree registry' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [isVerifiedCloud, conditionFilter, campaignFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(() => {
      loadData();
    });
  };

  const getConditionBadge = (cond: TreeCondition) => {
    switch (cond) {
      case 'Healthy-looking':
        return <Badge tone="success" text="Healthy" />;
      case 'Stressed':
        return <Badge tone="warning" text="Stressed" />;
      case 'Damaged':
        return <Badge tone="warning" text="Damaged" />;
      case 'Dead':
        return <Badge tone="error" text="Dead" />;
      case 'Not found':
        return <Badge tone="error" text="Not found" />;
      default:
        return <Badge tone="neutral" text={cond} />;
    }
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-[var(--color-surface)] p-6 rounded-xl border border-[var(--color-border)] shadow-sm">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)] mb-1">
              <Trees className="w-4 h-4 text-emerald-600" />
              <span>Smart Tree Tracking</span>
            </div>
            <h2 className="text-2xl font-bold text-[var(--color-text)]">Canopy & Tree Registry</h2>
            <p className="text-sm text-[var(--color-muted)] mt-1">
              Honest tracking of individual trees, survival rates, care maintenance, and community contributions.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button
              variant="primary"
              leadingIcon={<Plus className="w-4 h-4" />}
              onClick={() => navigate('/app/trees/new')}
            >
              Register Tree
            </Button>
          </div>
        </div>

        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Verified cloud session required for live tree records"
            message="Canopy registry summaries, tree logs, and maintenance submissions are stored in the authenticated cloud database. Sign in with a verified Firebase account to view or register trees."
            action={{ label: 'Sign in', onClick: () => navigate('/sign-in?returnTo=/app/trees') }}
          />
        )}

        {/* Summary Cards */}
        {summary && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-[var(--color-muted)] uppercase">Registered Trees</p>
                <h3 className="text-2xl font-bold text-[var(--color-text)] mt-1">{summary.registeredCount}</h3>
              </div>
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-lg">
                <Trees className="w-6 h-6" />
              </div>
            </div>
            <div className="p-5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-[var(--color-muted)] uppercase">Checked & Surviving</p>
                <h3 className="text-2xl font-bold text-[var(--color-text)] mt-1">{summary.aliveCount}</h3>
              </div>
              <div className="p-3 bg-blue-50 text-blue-600 rounded-lg">
                <CheckCircle2 className="w-6 h-6" />
              </div>
            </div>
            <div className="p-5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-[var(--color-muted)] uppercase">Due for Check (90d+)</p>
                <h3 className="text-2xl font-bold text-[var(--color-text)] mt-1">{summary.dueForCheckCount}</h3>
              </div>
              <div className="p-3 bg-amber-50 text-amber-600 rounded-lg">
                <AlertTriangle className="w-6 h-6" />
              </div>
            </div>
            <div className="p-5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl flex items-center justify-between">
              <div>
                <p className="text-xs font-medium text-[var(--color-muted)] uppercase">Not Found / Dead</p>
                <h3 className="text-2xl font-bold text-[var(--color-text)] mt-1">{summary.notFoundCount}</h3>
              </div>
              <div className="p-3 bg-red-50 text-red-600 rounded-lg">
                <XCircle className="w-6 h-6" />
              </div>
            </div>
          </div>
        )}

        {/* Survival Monitoring Banner */}
        {summary && (
          <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 p-4 rounded-xl flex items-center gap-3">
            <Activity className="w-5 h-5 text-emerald-600 shrink-0" />
            <p className="text-sm font-medium text-emerald-900 dark:text-emerald-200">
              {summary.survivalSentence}
            </p>
          </div>
        )}

        {/* Filters & Search Toolbar */}
        <div className="p-4 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl flex flex-col md:flex-row items-center justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full md:w-96">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search ID, common/scientific name, tag..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <Button type="submit" variant="secondary" className="px-4 py-2">
              Search
            </Button>
          </form>

          <div className="flex items-center gap-3 w-full md:w-auto justify-end">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[var(--color-muted)]">Condition:</span>
              <select
                value={conditionFilter}
                onChange={(e) => setConditionFilter(e.target.value)}
                className="text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="ALL">All Conditions</option>
                <option value="Healthy-looking">Healthy</option>
                <option value="Stressed">Stressed</option>
                <option value="Damaged">Damaged</option>
                <option value="Dead">Dead</option>
                <option value="Not found">Not found</option>
              </select>
            </div>
          </div>
        </div>

        {/* Registry Table */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden shadow-sm">
          {loading ? (
            <div className="p-12 text-center text-[var(--color-muted)]">Loading registered trees...</div>
          ) : trees.length === 0 ? (
            <div className="p-12">
              <EmptyState
                title="No Trees Found"
                reason="No trees registered yet matching current filters."
                action={{
                  label: 'Register first tree',
                  onClick: () => navigate('/app/trees/new'),
                }}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[var(--color-bg-sunken)] border-b border-[var(--color-border)] text-xs uppercase text-[var(--color-muted)]">
                    <th className="py-3 px-4 font-semibold">Tree ID</th>
                    <th className="py-3 px-4 font-semibold">Species / Common Name</th>
                    <th className="py-3 px-4 font-semibold">Condition</th>
                    <th className="py-3 px-4 font-semibold">Location</th>
                    <th className="py-3 px-4 font-semibold">Planted / Planter</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border)]">
                  {trees.map((t) => (
                    <tr
                      key={t.id}
                      onClick={() => navigate(`/app/trees/${t.id}`)}
                      className="hover:bg-[var(--color-bg-sunken)] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-medium text-emerald-600">{t.systemId}</td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[var(--color-text)]">{t.commonName}</div>
                        <div className="text-xs italic text-[var(--color-muted)]">{t.scientificName}</div>
                      </td>
                      <td className="py-3 px-4">{getConditionBadge(t.condition)}</td>
                      <td className="py-3 px-4 font-mono text-xs text-[var(--color-muted)]">
                        {t.latitude.toFixed(4)}, {t.longitude.toFixed(4)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[var(--color-text)]">{t.plantingDate}</div>
                        <div className="text-xs text-[var(--color-muted)]">{t.planterDisplay}</div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Button
                          variant="secondary"
                          className="px-3 py-1 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/app/trees/${t.id}`);
                          }}
                        >
                          Inspect <ChevronRight className="w-3 h-3 ml-1 inline" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
};
