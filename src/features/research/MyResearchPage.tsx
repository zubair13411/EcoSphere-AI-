import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bookmark,
  Search,
  FilePlus2,
  ShieldCheck,
  CheckCircle2,
  Clock,
  XCircle,
  ExternalLink,
  Trash2,
  ArrowRight,
  BookOpen,
  Filter,
  AlertTriangle,
  RefreshCw,
  Sparkles,
  Info,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type {
  ResearchItemRecordServer,
  UserSavedItemRecord,
  UserSavedSearchRecord,
  ResearchType,
  ResearchSubmissionInput,
  SubmissionStatus,
} from '../../server/research/researchTypes';
import {
  fetchSavedItems,
  unsaveItem,
  fetchSavedSearches,
  deleteSavedSearch,
  fetchMySubmissions,
  submitResource,
  fetchAdminSubmissions,
  reviewSubmission,
} from './researchService';
import { resolveResearchDetailRoute } from './researchUtils';

type ActiveTab = 'saved' | 'searches' | 'submissions' | 'submit' | 'admin';

export const MyResearchPage: React.FC = () => {
  const { firebaseUid, roles } = useAuth();
  const navigate = useNavigate();

  const isResearcher = roles.includes('researcher') || roles.includes('admin');
  const isAdmin = roles.includes('admin');

  const [activeTab, setActiveTab] = useState<ActiveTab>('saved');

  // Saved items state
  const [savedItems, setSavedItems] = useState<UserSavedItemRecord[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);

  // Saved searches state
  const [savedSearches, setSavedSearches] = useState<UserSavedSearchRecord[]>([]);
  const [loadingSearches, setLoadingSearches] = useState(false);

  // My submissions state
  const [mySubmissions, setMySubmissions] = useState<ResearchItemRecordServer[]>([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);

  // Admin moderation queue state
  const [adminSubmissions, setAdminSubmissions] = useState<ResearchItemRecordServer[]>([]);
  const [loadingAdmin, setLoadingAdmin] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  // Global notice / error state
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Submission Form State
  const [subType, setSubType] = useState<ResearchType>('article');
  const [subTitle, setSubTitle] = useState('');
  const [subAuthors, setSubAuthors] = useState('');
  const [subAbstract, setSubAbstract] = useState('');
  const [subLicence, setSubLicence] = useState('CC-BY-4.0');
  const [subCategory, setSubCategory] = useState('Water Quality');
  const [subRegion, setSubRegion] = useState('');
  const [subYear, setSubYear] = useState(new Date().getFullYear().toString());
  const [subSourceUrl, setSubSourceUrl] = useState('');
  const [subDoi, setSubDoi] = useState('');
  const [subCoverage, setSubCoverage] = useState('');
  const [subMethod, setSubMethod] = useState('');
  const [subRightsConfirmed, setSubRightsConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (activeTab === 'saved') loadSaved();
    if (activeTab === 'searches') loadSearches();
    if (activeTab === 'submissions') loadSubmissions();
    if (activeTab === 'admin' && isAdmin) loadAdmin();
  }, [activeTab]);

  const loadSaved = async () => {
    try {
      setLoadingSaved(true);
      setErrorMsg(null);
      const data = await fetchSavedItems();
      setSavedItems(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load saved items');
    } finally {
      setLoadingSaved(false);
    }
  };

  const loadSearches = async () => {
    try {
      setLoadingSearches(true);
      setErrorMsg(null);
      const data = await fetchSavedSearches();
      setSavedSearches(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load saved searches');
    } finally {
      setLoadingSearches(false);
    }
  };

  const loadSubmissions = async () => {
    try {
      setLoadingSubmissions(true);
      setErrorMsg(null);
      const data = await fetchMySubmissions();
      setMySubmissions(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load submissions');
    } finally {
      setLoadingSubmissions(false);
    }
  };

  const loadAdmin = async () => {
    try {
      setLoadingAdmin(true);
      setErrorMsg(null);
      const data = await fetchAdminSubmissions();
      setAdminSubmissions(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load publication review queue');
    } finally {
      setLoadingAdmin(false);
    }
  };

  const handleUnsave = async (itemId: string) => {
    try {
      await unsaveItem(itemId);
      setSavedItems(savedItems.filter((s) => s.itemId !== itemId));
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to remove saved item');
    }
  };

  const handleDeleteSearch = async (id: string) => {
    try {
      await deleteSavedSearch(id);
      setSavedSearches(savedSearches.filter((s) => s.id !== id));
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to delete saved search');
    }
  };

  const handleSubmitResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subRightsConfirmed) {
      setErrorMsg('You must confirm rights and open-access licensing before submitting.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      const authorsList = subAuthors
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);

      const payload: ResearchSubmissionInput = {
        type: subType,
        title: subTitle,
        authors: authorsList.length > 0 ? authorsList : ['EcoSphere Contributor'],
        abstract: subAbstract,
        licence: subLicence,
        researchCategory: subCategory,
        region: subRegion || undefined,
        year: parseInt(subYear, 10) || new Date().getFullYear(),
        sourceUrl: subSourceUrl || null,
        doi: subDoi || null,
        coverage: subCoverage || undefined,
        collectionMethod: subMethod || undefined,
        rightsConfirmed: true,
      };

      await submitResource(payload);
      setSuccessMsg('Resource submitted successfully for publication review!');
      setSubTitle('');
      setSubAuthors('');
      setSubAbstract('');
      setSubRegion('');
      setSubSourceUrl('');
      setSubDoi('');
      setSubCoverage('');
      setSubMethod('');
      setSubRightsConfirmed(false);
      setActiveTab('submissions');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit resource');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewSubmission = async (id: string, decision: 'PUBLISHED' | 'REJECTED') => {
    try {
      setReviewingId(id);
      setErrorMsg(null);
      const notes = reviewNotes[id] || (decision === 'PUBLISHED' ? 'Approved for public Research Hub.' : 'Rejected.');
      await reviewSubmission(id, decision, notes);
      await loadAdmin();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to review submission');
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-teal-900 to-emerald-950 text-white rounded-2xl p-6 sm:p-8 shadow-xl border border-teal-800/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-teal-700/60 text-teal-200 border border-teal-500/30">
              <BookOpen className="w-3.5 h-3.5 text-teal-300" />
              <span>Open Environmental Research Hub</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              My Research Workspace
            </h2>
            <p className="text-teal-100/90 text-sm sm:text-base max-w-2xl leading-relaxed">
              Manage saved research articles, datasets, queries, author submissions, and administrative publication reviews.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/research"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-teal-950 font-semibold text-sm transition-all shadow-md cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>Browse Public Hub</span>
            </Link>
            {isResearcher && (
              <button
                onClick={() => setActiveTab('submit')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-800/80 hover:bg-teal-700 text-white font-medium text-sm transition-all border border-teal-600/40 cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Submit Resource</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="mt-8 pt-4 border-t border-teal-800/60 flex flex-wrap gap-2 sm:gap-3">
          <button
            onClick={() => setActiveTab('saved')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'saved'
                ? 'bg-white text-teal-950 font-bold shadow-md'
                : 'text-teal-200 hover:text-white hover:bg-teal-800/50'
            }`}
          >
            <Bookmark className="w-4 h-4" />
            <span>Saved Library ({savedItems.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('searches')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'searches'
                ? 'bg-white text-teal-950 font-bold shadow-md'
                : 'text-teal-200 hover:text-white hover:bg-teal-800/50'
            }`}
          >
            <Search className="w-4 h-4" />
            <span>Saved Searches ({savedSearches.length})</span>
          </button>

          <button
            onClick={() => setActiveTab('submissions')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
              activeTab === 'submissions'
                ? 'bg-white text-teal-950 font-bold shadow-md'
                : 'text-teal-200 hover:text-white hover:bg-teal-800/50'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>My Submissions ({mySubmissions.length})</span>
          </button>

          {isResearcher && (
            <button
              onClick={() => setActiveTab('submit')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'submit'
                  ? 'bg-white text-teal-950 font-bold shadow-md'
                  : 'text-teal-200 hover:text-white hover:bg-teal-800/50'
              }`}
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Submit Resource</span>
            </button>
          )}

          {isAdmin && (
            <button
              onClick={() => setActiveTab('admin')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'admin'
                  ? 'bg-white text-teal-950 font-bold shadow-md'
                  : 'text-teal-200 hover:text-white hover:bg-teal-800/50'
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Publication Review</span>
            </button>
          )}
        </div>
      </div>

      {/* Global Alerts */}
      {errorMsg && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 p-4 flex items-start gap-3 text-red-800 dark:text-red-200 text-sm">
          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1 font-medium">{errorMsg}</div>
          <button onClick={() => setErrorMsg(null)} className="text-red-600 dark:text-red-400 hover:underline text-xs">
            Dismiss
          </button>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 p-4 flex items-start gap-3 text-emerald-900 dark:text-emerald-100 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="flex-1 font-medium">{successMsg}</div>
          <button onClick={() => setSuccessMsg(null)} className="text-emerald-700 dark:text-emerald-300 hover:underline text-xs">
            Dismiss
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: SAVED LIBRARY */}
      {/* ========================================================================= */}
      {activeTab === 'saved' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">
                Bookmarked Research Items
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Quickly re-read articles, inspect variable dictionaries, or download datasets you have bookmarked.
              </p>
            </div>
            <button
              onClick={loadSaved}
              className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 transition cursor-pointer"
              title="Refresh saved items"
            >
              <RefreshCw className={`w-4 h-4 ${loadingSaved ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loadingSaved ? (
            <div className="p-12 text-center text-zinc-400 text-sm">Loading your saved items...</div>
          ) : savedItems.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <Bookmark className="w-8 h-8 text-zinc-400 mx-auto" />
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                No research items saved yet
              </div>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                Explore published articles, datasets, and projects on the Research Hub and click "Save item" to add them to your workspace.
              </p>
              <Link
                to="/research"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-500 transition"
              >
                <span>Browse Research Hub</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {savedItems.map((s) => {
                const item = s.item;
                if (!item) return null;
                const detailRoute = resolveResearchDetailRoute(item);

                return (
                  <div
                    key={s.id}
                    className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                          {item.type}
                        </span>
                        <button
                          onClick={() => handleUnsave(item.id)}
                          className="text-xs text-zinc-400 hover:text-red-500 transition cursor-pointer flex items-center gap-1"
                          title="Remove bookmark"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>

                      <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 hover:text-teal-600 transition">
                        <Link to={detailRoute}>{item.title}</Link>
                      </h3>

                      <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                        {item.abstract}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs">
                      <div className="text-zinc-400">
                        {item.publishedOn || `${item.year || ''}`} · {item.licence}
                      </div>
                      <Link
                        to={detailRoute}
                        className="text-teal-600 hover:text-teal-500 font-semibold flex items-center gap-1"
                      >
                        <span>Open Record</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: SAVED SEARCHES */}
      {/* ========================================================================= */}
      {activeTab === 'searches' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">Saved Searches</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Execute complex multi-facet research queries with one click.
              </p>
            </div>
            <button
              onClick={loadSearches}
              className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 transition cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingSearches ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loadingSearches ? (
            <div className="p-12 text-center text-zinc-400 text-sm">Loading saved searches...</div>
          ) : savedSearches.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <Search className="w-8 h-8 text-zinc-400 mx-auto" />
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">No saved searches</div>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                Filter the Research Hub by category, region, or keyword, and click "Save search" to store your query filters here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {savedSearches.map((s) => {
                const params = new URLSearchParams(s.query);
                const targetUrl = `/research?${params.toString()}`;

                return (
                  <div
                    key={s.id}
                    className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="font-bold text-sm text-zinc-900 dark:text-zinc-100">{s.title}</div>
                      <div className="text-xs text-zinc-400 flex flex-wrap gap-2">
                        {Object.entries(s.query).map(([k, v]) => (
                          <span key={k} className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-[11px]">
                            {k}: {String(v)}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <Link
                        to={targetUrl}
                        className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs transition flex items-center gap-1.5"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Run Search</span>
                      </Link>
                      <button
                        onClick={() => handleDeleteSearch(s.id)}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950 transition cursor-pointer"
                        title="Delete search"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: MY SUBMISSIONS */}
      {/* ========================================================================= */}
      {activeTab === 'submissions' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">My Resource Submissions</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Track the publication review status of your submitted articles, datasets, and projects.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {isResearcher && (
                <button
                  onClick={() => setActiveTab('submit')}
                  className="px-3.5 py-1.5 rounded-xl bg-teal-600 text-white text-xs font-semibold hover:bg-teal-500 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>Submit Resource</span>
                </button>
              )}
              <button
                onClick={loadSubmissions}
                className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 transition cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loadingSubmissions ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {!isResearcher && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex items-start gap-3 text-amber-900 dark:text-amber-200 text-xs">
              <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold">Researcher Role Required: </strong>
                Submitting publications, preprints, and datasets requires the Researcher role. Contact platform
                administrators or select researcher focus in your profile to request access.
              </div>
            </div>
          )}

          {loadingSubmissions ? (
            <div className="p-12 text-center text-zinc-400 text-sm">Loading your submissions...</div>
          ) : mySubmissions.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <BookOpen className="w-8 h-8 text-zinc-400 mx-auto" />
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">No submissions yet</div>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                Prepare an environmental research paper, open monitoring dataset, or project summary and submit it for publication review.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {mySubmissions.map((sub) => {
                const statusBadgeMap: Record<SubmissionStatus, { label: string; class: string; icon: any }> = {
                  SUBMITTED: {
                    label: 'Pending Review',
                    class: 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-300',
                    icon: Clock,
                  },
                  PUBLISHED: {
                    label: 'Published',
                    class: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-300',
                    icon: CheckCircle2,
                  },
                  REJECTED: {
                    label: 'Revision Requested',
                    class: 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-300',
                    icon: XCircle,
                  },
                  DRAFT: {
                    label: 'Draft',
                    class: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-300',
                    icon: Clock,
                  },
                };

                const badge = statusBadgeMap[sub.status] || statusBadgeMap.SUBMITTED;
                const Icon = badge.icon;

                return (
                  <div
                    key={sub.id}
                    className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 ${badge.class}`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{badge.label}</span>
                          </span>
                          <span className="text-xs text-zinc-400 uppercase font-bold">{sub.type}</span>
                        </div>
                        <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-1">{sub.title}</h3>
                      </div>
                      <div className="text-xs text-zinc-400">
                        {new Date(sub.createdAt).toLocaleDateString()}
                      </div>
                    </div>

                    <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                      {sub.abstract}
                    </p>

                    {sub.reviewerNotes && (
                      <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-xs">
                        <strong className="text-zinc-800 dark:text-zinc-200">Reviewer Feedback: </strong>
                        <span className="text-zinc-600 dark:text-zinc-400">{sub.reviewerNotes}</span>
                      </div>
                    )}

                    {sub.status === 'PUBLISHED' && (
                      <div className="pt-2 flex justify-end">
                        <Link
                          to={resolveResearchDetailRoute(sub)}
                          className="text-xs text-teal-600 hover:text-teal-500 font-semibold flex items-center gap-1"
                        >
                          <span>View on Public Hub</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: SUBMIT NEW RESOURCE FORM */}
      {/* ========================================================================= */}
      {activeTab === 'submit' && isResearcher && (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 sm:p-8 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-6">
          <div>
            <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <FilePlus2 className="w-5 h-5 text-teal-600" />
              Submit Environmental Research Resource
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
              Submit your peer-reviewed article, preprint, open dataset, or research project. Submissions undergo
              administrative verification of open-access licensing and provenance before publication.
            </p>
          </div>

          <form onSubmit={handleSubmitResource} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Resource Type *
                </label>
                <select
                  value={subType}
                  onChange={(e) => setSubType(e.target.value as ResearchType)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                >
                  <option value="article">Research Article</option>
                  <option value="report">Platform Report</option>
                  <option value="dataset">Dataset</option>
                  <option value="project">Research Project</option>
                  <option value="publication">Academic Publication</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Environmental Domain / Category *
                </label>
                <select
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                >
                  <option value="Water Quality">Water Quality</option>
                  <option value="Air Pollution">Air Pollution</option>
                  <option value="Soil Health">Soil Health</option>
                  <option value="Hydrology & Flood">Hydrology & Flood</option>
                  <option value="Forestry & Trees">Forestry & Trees</option>
                  <option value="Waste Management">Waste Management</option>
                  <option value="Remote Sensing">Remote Sensing</option>
                  <option value="Urban Climate">Urban Climate</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Resource Title *
              </label>
              <input
                type="text"
                required
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                placeholder="e.g. Assessment of Dissolved Oxygen Variability in Agricultural Watersheds"
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Authors (comma-separated) *
                </label>
                <input
                  type="text"
                  required
                  value={subAuthors}
                  onChange={(e) => setSubAuthors(e.target.value)}
                  placeholder="e.g. Dr. Jane Smith, Prof. Alan Turing"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Open-Access Licence *
                </label>
                <select
                  value={subLicence}
                  onChange={(e) => setSubLicence(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
                >
                  <option value="CC-BY-4.0">Creative Commons Attribution 4.0 (CC-BY-4.0)</option>
                  <option value="CC0-1.0">Public Domain Dedication (CC0-1.0)</option>
                  <option value="ODC-By">Open Data Commons Attribution (ODC-By)</option>
                  <option value="MIT">MIT Open Source</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Abstract / Summary *
              </label>
              <textarea
                rows={4}
                required
                value={subAbstract}
                onChange={(e) => setSubAbstract(e.target.value)}
                placeholder="Provide a comprehensive abstract outlining the objective, methodology, data sources, and conclusions..."
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Geographic Region / Study Site
                </label>
                <input
                  type="text"
                  value={subRegion}
                  onChange={(e) => setSubRegion(e.target.value)}
                  placeholder="e.g. Upper Thames Basin"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Year
                </label>
                <input
                  type="number"
                  value={subYear}
                  onChange={(e) => setSubYear(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Genuine DOI (Optional)
                </label>
                <input
                  type="text"
                  value={subDoi}
                  onChange={(e) => setSubDoi(e.target.value)}
                  placeholder="e.g. 10.1000/182"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                Source Repository / Open Data URL
              </label>
              <input
                type="url"
                value={subSourceUrl}
                onChange={(e) => setSubSourceUrl(e.target.value)}
                placeholder="https://zenodo.org/record/... or https://github.com/..."
                className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
              />
            </div>

            <div className="pt-2">
              <label className="flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={subRightsConfirmed}
                  onChange={(e) => setSubRightsConfirmed(e.target.checked)}
                  className="rounded text-teal-600 focus:ring-teal-500 mt-0.5"
                />
                <span>
                  <strong>Rights & Open Licence Confirmation *: </strong> I certify that I have the right to publish
                  these research metadata, that all factual statements adhere to scientific integrity standards, and
                  that the material is released under the specified open licence without copyright infringement.
                </span>
              </label>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting || !subTitle.trim() || !subRightsConfirmed}
                className="w-full py-3 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold text-sm transition shadow-md cursor-pointer flex items-center justify-center gap-2"
              >
                {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Submit Resource for Publication Review</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: ADMIN PUBLICATION REVIEW MODERATION QUEUE */}
      {/* ========================================================================= */}
      {activeTab === 'admin' && isAdmin && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                Administrative Publication Moderation Queue
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Review submitted resources, confirm rights, verify open licence terms, and publish items to the public hub.
              </p>
            </div>
            <button
              onClick={loadAdmin}
              className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 transition cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loadingAdmin ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {loadingAdmin ? (
            <div className="p-12 text-center text-zinc-400 text-sm">Loading review queue...</div>
          ) : adminSubmissions.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                Review queue is clear
              </div>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                No research resources are currently pending publication review.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {adminSubmissions.map((item) => (
                <div
                  key={item.id}
                  className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border border-amber-300">
                          {item.status}
                        </span>
                        <span className="text-xs uppercase font-bold text-zinc-400">{item.type}</span>
                        <span className="text-xs text-zinc-400 font-mono">ID: {item.id}</span>
                      </div>
                      <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 mt-1">{item.title}</h3>
                      <div className="text-xs text-zinc-500 mt-0.5">
                        Authors: {item.authors.join(', ')} · Licence: <strong>{item.licence}</strong> · Year: {item.year}
                      </div>
                    </div>
                    <div className="text-xs text-zinc-400">
                      Submitted: {new Date(item.createdAt).toLocaleDateString()}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-100 dark:border-zinc-800 text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">
                    <strong>Abstract: </strong> {item.abstract}
                  </div>

                  {item.sourceUrl && (
                    <div className="text-xs text-zinc-500 flex items-center gap-1.5">
                      <span>Source Link:</span>
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-teal-600 hover:underline flex items-center gap-1"
                      >
                        <span>{item.sourceUrl}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}

                  {/* Review Actions */}
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
                    <input
                      type="text"
                      placeholder="Optional reviewer notes or publication comments..."
                      value={reviewNotes[item.id] || ''}
                      onChange={(e) => setReviewNotes({ ...reviewNotes, [item.id]: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                    />

                    <div className="flex gap-3">
                      <button
                        disabled={reviewingId === item.id}
                        onClick={() => handleReviewSubmission(item.id, 'PUBLISHED')}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Approve & Publish to Hub</span>
                      </button>

                      <button
                        disabled={reviewingId === item.id}
                        onClick={() => handleReviewSubmission(item.id, 'REJECTED')}
                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white font-semibold text-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject / Request Changes</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
