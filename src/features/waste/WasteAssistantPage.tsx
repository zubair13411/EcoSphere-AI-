import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Sparkles,
  UploadCloud,
  ShieldAlert,
  FileText,
  BarChart3,
  Layers,
  MapPin,
  Calendar,
  User,
  PlusCircle,
  ArrowRight,
  ExternalLink,
  Info,
  RefreshCw,
  Search,
  Check,
  CheckCheck,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type {
  WasteCategory,
  CollectionStatus,
  WasteGuidanceRecord,
  WasteClassificationResult,
  WasteCollectionRequestRecord,
  WasteReductionLogRecord,
  WasteInsightsSummary,
} from '../../server/waste/wasteTypes';
import {
  fetchGuidanceRules,
  identifyWaste,
  fetchCollectionRequests,
  createCollectionRequest,
  updateCollectionStatus,
  createReductionLog,
  fetchReductionLogs,
  fetchWasteInsights,
} from './wasteService';

type ActiveTab = 'identify' | 'guidance' | 'report' | 'collection' | 'insights';

const ALL_CATEGORIES: WasteCategory[] = [
  'Organic',
  'Paper and cardboard',
  'Plastic',
  'Glass',
  'Metal',
  'E-waste',
  'Hazardous',
  'Medical or sharps',
  'Construction',
  'Mixed or unknown',
];

export function WasteAssistantPage(): React.ReactElement {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') as ActiveTab | null;
  const currentTab: ActiveTab =
    rawTab && ['identify', 'guidance', 'report', 'collection', 'insights'].includes(rawTab)
      ? rawTab
      : 'identify';

  const { firebaseUid, isDemoMode, emailVerified, roles } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const isAdminOrReviewer = roles.includes('admin') || roles.includes('reviewer');

  // Shared state
  const [selectedCategory, setSelectedCategory] = useState<WasteCategory>('Plastic');
  const [guidanceRules, setGuidanceRules] = useState<WasteGuidanceRecord[]>([]);
  const [loadingRules, setLoadingRules] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Tab 1: Identify state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isIdentifying, setIsIdentifying] = useState<boolean>(false);
  const [classificationResult, setClassificationResult] = useState<WasteClassificationResult | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoFileName, setPhotoFileName] = useState<string | null>(null);

  // Tab 3: Report / Request state
  const [reportCategory, setReportCategory] = useState<WasteCategory>('Plastic');
  const [estimatedSize, setEstimatedSize] = useState<string>('Medium / Bin');
  const [locationName, setLocationName] = useState<string>('');
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [requestNotes, setRequestNotes] = useState<string>('');
  const [isSubmittingRequest, setIsSubmittingRequest] = useState<boolean>(false);
  const [submittedRequest, setSubmittedRequest] = useState<WasteCollectionRequestRecord | null>(null);

  // Tab 4: Collection state
  const [collections, setCollections] = useState<WasteCollectionRequestRecord[]>([]);
  const [collectionFilterStatus, setCollectionFilterStatus] = useState<string>('ALL');
  const [collectionOwnOnly, setCollectionOwnOnly] = useState<boolean>(false);
  const [loadingCollections, setLoadingCollections] = useState<boolean>(false);
  const [updatingColId, setUpdatingColId] = useState<string | null>(null);
  const [collectorNameInput, setCollectorNameInput] = useState<Record<string, string>>({});
  const [scheduledDateInput, setScheduledDateInput] = useState<Record<string, string>>({});

  // Tab 5: Insights state
  const [insights, setInsights] = useState<WasteInsightsSummary | null>(null);
  const [recentLogs, setRecentLogs] = useState<WasteReductionLogRecord[]>([]);
  const [loadingInsights, setLoadingInsights] = useState<boolean>(false);
  // Log submission form
  const [logCategory, setLogCategory] = useState<WasteCategory>('Plastic');
  const [logWeight, setLogWeight] = useState<string>('12.5');
  const [logActivity, setLogActivity] = useState<string>('Community Clean-up');
  const [logDate, setLogDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [logNotes, setLogNotes] = useState<string>('');
  const [isLoggingReduction, setIsLoggingReduction] = useState<boolean>(false);
  const [logSuccessMsg, setLogSuccessMsg] = useState<string | null>(null);

  const setTab = (tab: ActiveTab) => {
    setSearchParams({ tab });
  };

  // Load guidance rules on mount
  useEffect(() => {
    loadGuidance();
  }, []);

  // Load tab-specific data
  useEffect(() => {
    if (currentTab === 'collection') {
      void loadCollections();
    } else if (currentTab === 'insights') {
      void loadInsights();
    }
  }, [currentTab, collectionFilterStatus, collectionOwnOnly, isVerifiedCloud]);

  const loadGuidance = async () => {
    try {
      setLoadingRules(true);
      setErrorMsg(null);
      const rules = await fetchGuidanceRules();
      setGuidanceRules(rules);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load waste guidance rules');
    } finally {
      setLoadingRules(false);
    }
  };

  const loadCollections = async () => {
    if (!isVerifiedCloud) {
      setCollections([]);
      setLoadingCollections(false);
      setErrorMsg(null);
      return;
    }
    try {
      setLoadingCollections(true);
      setErrorMsg(null);
      const data = await fetchCollectionRequests({
        status: collectionFilterStatus === 'ALL' ? undefined : (collectionFilterStatus as CollectionStatus),
        ownOnly: collectionOwnOnly,
      });
      setCollections(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load collection requests');
    } finally {
      setLoadingCollections(false);
    }
  };

  const loadInsights = async () => {
    try {
      setLoadingInsights(true);
      setErrorMsg(null);
      const sum = await fetchWasteInsights();
      setInsights(sum);
      if (isVerifiedCloud) {
        const logs = await fetchReductionLogs();
        setRecentLogs(logs.slice(0, 10));
      } else {
        setRecentLogs([]);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load waste insights');
    } finally {
      setLoadingInsights(false);
    }
  };

  const handleIdentifyText = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    try {
      setIsIdentifying(true);
      setErrorMsg(null);
      const res = await identifyWaste({ text: searchQuery });
      setClassificationResult(res);
      setSelectedCategory(res.category);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to classify text');
    } finally {
      setIsIdentifying(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      setErrorMsg('Choose a JPEG, PNG, or WEBP image.');
      e.target.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Choose an image smaller than 5 MB.');
      e.target.value = '';
      return;
    }

    setPhotoFileName(file.name);
    setIsIdentifying(true);
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = dataUrl.indexOf(',');
      if (commaIndex < 0) {
        setErrorMsg('Select the original image again to continue.');
        setIsIdentifying(false);
        return;
      }
      setPhotoPreview(dataUrl);
      try {
        const res = await identifyWaste({
          isPhotoUpload: true,
          photoBase64: dataUrl.slice(commaIndex + 1),
          photoMimeType: file.type,
        });
        setClassificationResult(res);
        setSelectedCategory(res.category);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Photo analysis needs another attempt. Retry the upload or review the service status.');
      } finally {
        setIsIdentifying(false);
      }
    };
    reader.onerror = () => {
      setErrorMsg('Select the original image again to continue.');
      setIsIdentifying(false);
    };
    reader.readAsDataURL(file);
  };

  const handleDetectGPS = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Geolocation is not supported by your browser');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
      },
      (err) => {
        setErrorMsg(`Unable to retrieve GPS coordinates: ${err.message}`);
      },
    );
  };

  const handleSubmitCollectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsSubmittingRequest(true);
      setErrorMsg(null);
      const created = await createCollectionRequest({
        category: reportCategory,
        estimatedSize,
        locationName: locationName || 'Reported Location',
        latitude: latitude ? parseFloat(latitude) : null,
        longitude: longitude ? parseFloat(longitude) : null,
        notes: requestNotes,
      });
      setSubmittedRequest(created);
      setLocationName('');
      setRequestNotes('');
      setLatitude('');
      setLongitude('');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit collection request');
    } finally {
      setIsSubmittingRequest(false);
    }
  };

  const handleStatusTransition = async (
    id: string,
    targetStatus: CollectionStatus,
  ) => {
    try {
      setUpdatingColId(id);
      setErrorMsg(null);
      await updateCollectionStatus(id, targetStatus, {
        assignedCollector: collectorNameInput[id],
        scheduledDate: scheduledDateInput[id],
      });
      await loadCollections();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update status');
    } finally {
      setUpdatingColId(null);
    }
  };

  const handleCreateReductionLog = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setIsLoggingReduction(true);
      setErrorMsg(null);
      setLogSuccessMsg(null);
      const parsedWeight = parseFloat(logWeight);
      if (isNaN(parsedWeight) || parsedWeight <= 0) {
        setErrorMsg('Please enter a valid weight in kilograms');
        return;
      }

      await createReductionLog({
        category: logCategory,
        weightKg: parsedWeight,
        activityType: logActivity,
        loggedDate: logDate,
        notes: logNotes,
      });

      setLogSuccessMsg(`Successfully logged ${parsedWeight} kg of ${logCategory} waste diverted!`);
      setLogNotes('');
      await loadInsights();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to record reduction log');
    } finally {
      setIsLoggingReduction(false);
    }
  };

  const currentRule = guidanceRules.find((r) => r.category === selectedCategory);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-900 to-teal-950 text-white rounded-2xl p-6 sm:p-8 shadow-xl border border-emerald-800/50">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-700/60 text-emerald-200 border border-emerald-500/30">
              <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              <span>Environmental Intelligence</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Smart Waste Management Assistant
            </h2>
            <p className="text-emerald-100/90 text-sm sm:text-base max-w-2xl leading-relaxed">
              Identify discard items, inspect official disposal rules, submit municipal collection requests, and track community waste reduction impact.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => {
                setReportCategory(selectedCategory);
                setTab('report');
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-semibold text-sm transition-all shadow-md cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Request Collection</span>
            </button>
            <Link
              to="/app/reports/new?category=waste"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-800/80 hover:bg-emerald-700 text-white font-medium text-sm transition-all border border-emerald-600/40"
            >
              <FileText className="w-4 h-4" />
              <span>Citizen Waste Report</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </Link>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="mt-8 pt-4 border-t border-emerald-800/60 flex flex-wrap gap-2 sm:gap-3">
          {[
            { id: 'identify', label: '1. Identify', icon: Search },
            { id: 'guidance', label: '2. Guidance Rules', icon: ShieldAlert },
            { id: 'report', label: '3. Report & Request', icon: FileText },
            { id: 'collection', label: '4. Collection Tracking', icon: Clock },
            { id: 'insights', label: '5. Community Insights', icon: BarChart3 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = currentTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setTab(tab.id as ActiveTab)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-white text-emerald-950 font-bold shadow-md'
                    : 'text-emerald-200 hover:text-white hover:bg-emerald-800/50'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Global Error Banner */}
      {errorMsg && (
        <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 p-4 flex items-start gap-3 text-red-800 dark:text-red-200 text-sm">
          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <span className="font-semibold">Notice: </span>
            {errorMsg}
          </div>
          <button
            onClick={() => setErrorMsg(null)}
            className="text-red-600 dark:text-red-400 hover:underline text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: IDENTIFY */}
      {/* ========================================================================= */}
      {currentTab === 'identify' && (
        <div className="space-y-8">
          {/* Top Classification Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Left: Text Search & Keyword Engine */}
            <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Search className="w-5 h-5 text-emerald-600" />
                  Item Description Search
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Type an item name (e.g., "broken fluorescent lamp", "used motor oil", "cardboard box", "smartphone battery").
                </p>
              </div>

              <form onSubmit={handleIdentifyText} className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="e.g. lithium ion battery from laptop..."
                    className="flex-1 px-4 py-2.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  <button
                    type="submit"
                    disabled={isIdentifying || !searchQuery.trim()}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium text-sm transition-all cursor-pointer inline-flex items-center gap-2"
                  >
                    {isIdentifying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    <span>Classify</span>
                  </button>
                </div>
              </form>

              {/* Sample Quick Searches */}
              <div className="pt-2">
                <span className="text-xs font-medium text-zinc-400">Quick Test Samples: </span>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {['laptop battery', 'syringe with needle', 'pizza box', 'wine bottle', 'paint solvent', 'concrete rubble'].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => {
                        setSearchQuery(sample);
                      }}
                      className="text-xs px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Photo Upload Option */}
            <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <UploadCloud className="w-5 h-5 text-emerald-600" />
                  Photo Upload (Vision Assistant)
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Upload an image of the waste item to run assisted visual identification.
                </p>
              </div>

              <div className="border-2 border-dashed border-zinc-300 dark:border-zinc-700 rounded-xl p-4 text-center hover:border-emerald-500 transition-colors">
                <input
                  type="file"
                  id="waste-photo-upload"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
                <label
                  htmlFor="waste-photo-upload"
                  className="cursor-pointer flex flex-col items-center justify-center gap-2"
                >
                  {photoPreview ? (
                    <div className="space-y-2">
                      <img
                        src={photoPreview}
                        alt="Uploaded waste item preview"
                        loading="lazy"
                        decoding="async"
                        className="max-h-24 rounded-lg object-contain mx-auto border border-zinc-200 dark:border-zinc-700"
                      />
                      <span className="text-xs text-zinc-600 dark:text-zinc-300 font-medium">
                        {photoFileName} (Click to change)
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 rounded-full">
                        <UploadCloud className="w-6 h-6" />
                      </div>
                      <div className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
                        Click or drag photo here
                      </div>
                      <div className="text-xs text-zinc-400">JPEG, PNG, or WEBP up to 5MB</div>
                    </>
                  )}
                </label>
              </div>
            </div>
          </div>

          {/* Classification Result Card (if any) */}
          {classificationResult && (
            <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Classification Result
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-300 dark:border-zinc-700">
                      Provenance: {classificationResult.provenance}
                    </span>
                  </div>
                  <h3 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                    {classificationResult.category}
                  </h3>
                </div>

                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-xs text-zinc-400">AI visual estimate</div>
                    <div className="text-xl font-bold text-emerald-600">
                      {Math.round(classificationResult.confidence * 100)}%
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedCategory(classificationResult.category);
                      setTab('guidance');
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-sm transition cursor-pointer flex items-center gap-1.5"
                  >
                    <span>View Rules</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {classificationResult.description && (
                <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
                  {classificationResult.description}
                </p>
              )}
              {classificationResult.materialBreakdown && classificationResult.materialBreakdown.length > 0 && (
                <div className="space-y-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 p-4">
                  <div className="text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-300">
                    Visible material composition estimate
                  </div>
                  {classificationResult.materialBreakdown.map((item) => (
                    <div key={item.material} className="space-y-1">
                      <div className="flex justify-between gap-3 text-xs text-zinc-700 dark:text-zinc-300">
                        <span>{item.material}</span><span className="font-semibold tabular-nums">{item.percentage}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: item.percentage + '%' }} />
                      </div>
                    </div>
                  ))}
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Percentages describe the visible surface area. Laboratory analysis can confirm material-grade composition.
                  </p>
                </div>
              )}
              {classificationResult.isDemo && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 p-3.5 text-xs text-amber-900 dark:text-amber-200">
                  {classificationResult.message || 'Sample classification result.'}
                </div>
              )}

              {/* Alternatives & Correction Pathway */}
              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-zinc-100 dark:border-zinc-800">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-zinc-500">Alternative matches:</span>
                  {classificationResult.alternatives.map((alt) => (
                    <button
                      key={alt.category}
                      onClick={() => {
                        setSelectedCategory(alt.category);
                        setClassificationResult({
                          ...classificationResult,
                          category: alt.category,
                          confidence: alt.confidence,
                          provenance: 'USER_SELECTED',
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-medium bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 text-zinc-700 dark:text-zinc-300 transition cursor-pointer flex items-center gap-1.5"
                    >
                      <span>{alt.category}</span>
                      <span className="text-[10px] text-zinc-400">({Math.round(alt.confidence * 100)}%)</span>
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => {
                    // Scroll to manual category picker
                    const el = document.getElementById('manual-category-section');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="text-xs text-emerald-600 hover:text-emerald-500 font-medium underline cursor-pointer"
                >
                  Correct this (Pick manual category)
                </button>
              </div>
            </div>
          )}

          {/* Manual Category Selector Grid (All 10 Categories) */}
          <div id="manual-category-section" className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
                  Standard Category Catalog (10 Streams)
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Select a category directly to inspect handling steps, safety protocols, and disposal centers.
                </p>
              </div>
              <span className="text-xs font-semibold text-zinc-400">10 Official Categories</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {ALL_CATEGORIES.map((cat) => {
                const isSelected = selectedCategory === cat;
                const isHazardous = cat === 'Hazardous' || cat === 'Medical or sharps';

                return (
                  <button
                    key={cat}
                    onClick={() => {
                      setSelectedCategory(cat);
                      setTab('guidance');
                    }}
                    className={`p-4 rounded-xl text-left border transition-all cursor-pointer relative flex flex-col justify-between ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 shadow-sm'
                        : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    {isHazardous && (
                      <span className="absolute top-2 right-2 flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
                      </span>
                    )}
                    <div>
                      <div className="text-xs font-bold text-zinc-400 uppercase tracking-wider mb-1">
                        {isHazardous ? (
                          <span className="text-red-600 dark:text-red-400 font-bold flex items-center gap-1">
                            <ShieldAlert className="w-3 h-3" /> Safety Alert
                          </span>
                        ) : (
                          'Stream'
                        )}
                      </div>
                      <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100">{cat}</div>
                    </div>
                    <div className="mt-3 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                      <span>View Rules</span>
                      <ArrowRight className="w-3 h-3" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: GUIDANCE RULES */}
      {/* ========================================================================= */}
      {currentTab === 'guidance' && (
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Category Sidebar */}
          <div className="lg:col-span-1 space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 px-2">
              Select Waste Category
            </h3>
            <div className="space-y-1">
              {ALL_CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                const isHaz = cat === 'Hazardous' || cat === 'Medical or sharps';
                return (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer flex items-center justify-between ${
                      active
                        ? 'bg-emerald-600 text-white font-semibold shadow-sm'
                        : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <span>{cat}</span>
                    {isHaz && (
                      <ShieldAlert
                        className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-red-500'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Guidance Detail Panel */}
          <div className="lg:col-span-3 space-y-6">
            {currentRule ? (
              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 sm:p-8 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-6">
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-zinc-100 dark:border-zinc-800">
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-600">
                      Disposal & Recycling Standard
                    </span>
                    <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                      {currentRule.title}
                    </h2>
                    <span className="text-xs text-zinc-400">Stream: {currentRule.category}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setReportCategory(currentRule.category);
                        setTab('report');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      <PlusCircle className="w-3.5 h-3.5" />
                      <span>Request Pickup</span>
                    </button>
                    <button
                      onClick={() => {
                        setLogCategory(currentRule.category);
                        setTab('insights');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 text-zinc-700 dark:text-zinc-200 font-medium text-xs transition cursor-pointer flex items-center gap-1.5"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Log Diversion</span>
                    </button>
                  </div>
                </div>

                {/* CRITICAL SAFETY WARNING (If Hazardous or Medical) */}
                {currentRule.doNotTouchWarning && (
                  <div className="rounded-xl bg-red-50 dark:bg-red-950/60 border-2 border-red-500 p-5 space-y-2 text-red-900 dark:text-red-100">
                    <div className="flex items-center gap-2 text-red-600 dark:text-red-400 font-bold text-sm tracking-wide uppercase">
                      <ShieldAlert className="w-5 h-5 shrink-0" />
                      <span>CRITICAL SAFETY DIRECTIVE: DO NOT TOUCH OR INHALE</span>
                    </div>
                    <p className="text-xs sm:text-sm leading-relaxed font-medium">
                      {currentRule.warningText}
                    </p>
                  </div>
                )}

                {/* Step-by-step Handling instructions */}
                <div className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                    <CheckCheck className="w-4 h-4 text-emerald-600" />
                    Prescribed Handling & Sorting Steps
                  </h3>
                  <div className="space-y-2">
                    {currentRule.handlingSteps.map((step, idx) => (
                      <div
                        key={idx}
                        className="flex items-start gap-3 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-100 dark:border-zinc-800 text-xs sm:text-sm text-zinc-800 dark:text-zinc-200 leading-relaxed"
                      >
                        <span className="flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-900 text-emerald-700 dark:text-emerald-300 font-bold text-xs shrink-0 mt-0.5">
                          {idx + 1}
                        </span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Local Rules Notice */}
                {currentRule.localRulesText && (
                  <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700/60 flex items-start gap-3 text-xs text-zinc-600 dark:text-zinc-300">
                    <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                        Local Municipality Disclaimer:{' '}
                      </strong>
                      {currentRule.localRulesText}
                    </div>
                  </div>
                )}

                {/* Authority Reference Standard */}
                {currentRule.sourceReference && (
                  <div className="pt-2 text-xs text-zinc-400 flex items-center gap-2">
                    <span className="font-medium">Regulatory Authority Source:</span>
                    <span className="italic">{currentRule.sourceReference}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-8 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-zinc-500">
                {loadingRules ? 'Loading guidance...' : 'Select a category to view guidelines.'}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: REPORT & REQUEST */}
      {/* ========================================================================= */}
      {currentTab === 'report' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left 2 Cols: Collection Request Form */}
          <div className="lg:col-span-2 bg-white dark:bg-zinc-900 rounded-2xl p-6 sm:p-8 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-6">
            <div>
              <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-emerald-600" />
                Submit Municipal Waste Collection Request
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Alert municipal waste coordinators to overflow, fly-tipping, hazardous waste, or community clean-up bags.
              </p>
            </div>

            {submittedRequest && (
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 space-y-2 text-emerald-900 dark:text-emerald-100">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <span>Collection Request Registered: {submittedRequest.id}</span>
                </div>
                <p className="text-xs">
                  Status is currently <strong className="uppercase">{submittedRequest.status}</strong>. You can follow
                  up or track pickup progress in the Collection Tracking tab.
                </p>
                <div className="pt-2">
                  <button
                    onClick={() => {
                      setTab('collection');
                    }}
                    className="text-xs font-bold text-emerald-700 dark:text-emerald-300 underline cursor-pointer"
                  >
                    View in Collection Tracking →
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmitCollectionRequest} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Waste Stream Category *
                  </label>
                  <select
                    value={reportCategory}
                    onChange={(e) => setReportCategory(e.target.value as WasteCategory)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {ALL_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    Estimated Pile Size / Volume *
                  </label>
                  <select
                    value={estimatedSize}
                    onChange={(e) => setEstimatedSize(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="Small / Bag">Small / Bag (1-2 bags or single item)</option>
                    <option value="Medium / Bin">Medium / Bin (Curbside bin capacity)</option>
                    <option value="Large / Truckload / Open Dump">
                      Large / Truckload / Bulk Dump (Bulk pile or fly-tipping)
                    </option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Location Name / Address Landmark *
                </label>
                <input
                  type="text"
                  required
                  value={locationName}
                  onChange={(e) => setLocationName(e.target.value)}
                  placeholder="e.g. North Riverbank Trailhead, by stormwater culvert"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                    GPS Coordinates (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={handleDetectGPS}
                    className="text-xs text-emerald-600 hover:text-emerald-500 flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="w-3 h-3" />
                    <span>Detect Current Location</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={latitude}
                    onChange={(e) => setLatitude(e.target.value)}
                    placeholder="Latitude (e.g. 37.7749)"
                    className="px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                  <input
                    type="text"
                    value={longitude}
                    onChange={(e) => setLongitude(e.target.value)}
                    placeholder="Longitude (e.g. -122.4194)"
                    className="px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Field Observations & Access Notes
                </label>
                <textarea
                  rows={3}
                  value={requestNotes}
                  onChange={(e) => setRequestNotes(e.target.value)}
                  placeholder="Note any access obstacles, odors, leaking fluids, or safety hazards..."
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSubmittingRequest || !locationName.trim()}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-sm transition shadow-md cursor-pointer flex items-center justify-center gap-2"
                >
                  {isSubmittingRequest ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>Submit Collection Request</span>
                </button>
              </div>
            </form>
          </div>

          {/* Right Col: Cross Integration & Citizen Reporting */}
          <div className="space-y-6">
            <div className="bg-gradient-to-br from-zinc-50 to-emerald-50/40 dark:from-zinc-900 dark:to-emerald-950/20 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
              <div className="p-3 bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 rounded-xl w-fit">
                <FileText className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-zinc-900 dark:text-zinc-100">
                  Citizen Observation Integration
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  Need cryptographic photo evidence, verification consensus, or environmental trust score indexing?
                  File a full Citizen Environmental Report preset to Waste Disposal.
                </p>
              </div>
              <Link
                to="/app/reports/new?category=waste"
                className="w-full py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-zinc-200 text-white dark:text-zinc-900 font-semibold text-xs transition flex items-center justify-center gap-2"
              >
                <span>Open Full Incident Report Form</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
                Collection SLA Standards
              </h4>
              <ul className="text-xs space-y-2 text-zinc-600 dark:text-zinc-400">
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-red-500"></span>
                  <strong>Hazardous / Sharps: </strong> Response target within 4 hours.
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                  <strong>Large Fly-tipping: </strong> Scheduled within 24-48 hours.
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  <strong>Clean-up Bags: </strong> Collected next scheduled business day.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: COLLECTION STATUS TRACKING */}
      {/* ========================================================================= */}
      {currentTab === 'collection' && (
        <div className="space-y-6">
          {/* Filters & Controls */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl p-4 sm:p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-zinc-400 mr-1">Status:</span>
              {['ALL', 'Reported', 'Acknowledged', 'Scheduled', 'Collected', 'Closed'].map((st) => (
                <button
                  key={st}
                  onClick={() => setCollectionFilterStatus(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    collectionFilterStatus === st
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={collectionOwnOnly}
                  onChange={(e) => setCollectionOwnOnly(e.target.checked)}
                  className="rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span>My submissions only</span>
              </label>

              <button
                onClick={loadCollections}
                className="p-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 transition cursor-pointer"
                title="Refresh collection requests"
              >
                <RefreshCw className={`w-4 h-4 ${loadingCollections ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Collection Requests List */}
          {!isVerifiedCloud ? (
            <div className="p-8 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <ShieldAlert className="w-8 h-8 text-amber-500 mx-auto" />
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                Sign in with a verified Firebase account to track collection requests
              </div>
              <p className="text-xs text-zinc-500 max-w-md mx-auto">
                Collection tickets include submitter details and scheduling workflows protected by cloud authentication. Waste identification, segregation guidance, and public insights remain available without signing in.
              </p>
              <Link
                to="/sign-in?returnTo=%2Fapp%2Fwaste%3Ftab%3Dcollection"
                className="inline-flex items-center px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition"
              >
                Sign in to Cloud Account
              </Link>
            </div>
          ) : loadingCollections ? (
            <div className="p-12 text-center text-zinc-400">Loading collection requests...</div>
          ) : collections.length === 0 ? (
            <div className="p-12 text-center bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-y-3">
              <Trash2 className="w-8 h-8 text-zinc-400 mx-auto" />
              <div className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                No collection requests found
              </div>
              <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                No active collection requests match the current filters. Submit a new collection request from the Report tab.
              </p>
              <button
                onClick={() => setTab('report')}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 transition"
              >
                Submit Collection Request
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {collections.map((col) => {
                const isOwner = col.reporterUid === firebaseUid;
                const canManage = isAdminOrReviewer;

                const statusColorMap: Record<CollectionStatus, string> = {
                  Reported: 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 border-amber-300',
                  Acknowledged: 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-300',
                  Scheduled: 'bg-zinc-200 dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 border-zinc-400',
                  Collected: 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-200 border-emerald-300',
                  Closed: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-300',
                };

                return (
                  <div
                    key={col.id}
                    className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${statusColorMap[col.status]}`}
                          >
                            {col.status}
                          </span>
                          <span className="text-xs text-zinc-400 font-mono">{col.id.slice(0, 12)}...</span>
                        </div>
                        <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-1">
                          {col.category}
                        </h4>
                      </div>

                      <div className="text-right text-xs text-zinc-400">
                        <div>{new Date(col.createdAt).toLocaleDateString()}</div>
                        <span className="px-2 py-0.5 rounded text-[10px] bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                          {col.estimatedSize}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      <div className="flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{col.locationName}</span>
                      </div>
                      {col.latitude !== null && col.longitude !== null && (
                        <div className="pl-5 text-zinc-400 text-[11px] font-mono">
                          Coordinates: {col.latitude.toFixed(4)}, {col.longitude.toFixed(4)}
                        </div>
                      )}
                      {col.notes && (
                        <div className="p-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-100 dark:border-zinc-800 text-xs italic">
                          "{col.notes}"
                        </div>
                      )}
                      {col.assignedCollector && (
                        <div className="flex items-center gap-1 text-zinc-700 dark:text-zinc-300">
                          <User className="w-3 h-3 text-zinc-400" />
                          <span>Assigned: <strong>{col.assignedCollector}</strong></span>
                        </div>
                      )}
                      {col.scheduledDate && (
                        <div className="flex items-center gap-1 text-zinc-700 dark:text-zinc-300">
                          <Calendar className="w-3 h-3 text-zinc-400" />
                          <span>Scheduled Pickup: <strong>{col.scheduledDate}</strong></span>
                        </div>
                      )}
                      {col.collectedAt && (
                        <div className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Collected at: {new Date(col.collectedAt).toLocaleString()}</span>
                        </div>
                      )}
                    </div>

                    {/* Status Management Actions (Admin / Reviewer / Creator) */}
                    {(canManage || (isOwner && col.status !== 'Closed')) && (
                      <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                        {canManage && col.status === 'Reported' && (
                          <div className="flex gap-2">
                            <button
                              disabled={updatingColId === col.id}
                              onClick={() => handleStatusTransition(col.id, 'Acknowledged')}
                              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs transition cursor-pointer flex-1"
                            >
                              Acknowledge Request
                            </button>
                            <button
                              disabled={updatingColId === col.id}
                              onClick={() => handleStatusTransition(col.id, 'Closed')}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs transition cursor-pointer"
                            >
                              Close
                            </button>
                          </div>
                        )}

                        {canManage && col.status === 'Acknowledged' && (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                placeholder="Collector name..."
                                value={collectorNameInput[col.id] || ''}
                                onChange={(e) =>
                                  setCollectorNameInput({ ...collectorNameInput, [col.id]: e.target.value })
                                }
                                className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                              />
                              <input
                                type="date"
                                value={scheduledDateInput[col.id] || ''}
                                onChange={(e) =>
                                  setScheduledDateInput({ ...scheduledDateInput, [col.id]: e.target.value })
                                }
                                className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100"
                              />
                            </div>
                            <div className="flex gap-2">
                              <button
                                disabled={updatingColId === col.id}
                                onClick={() => handleStatusTransition(col.id, 'Scheduled')}
                                className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-700 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-medium text-xs transition cursor-pointer flex-1"
                              >
                                Confirm Schedule
                              </button>
                              <button
                                disabled={updatingColId === col.id}
                                onClick={() => handleStatusTransition(col.id, 'Closed')}
                                className="px-2.5 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs transition cursor-pointer"
                              >
                                Close
                              </button>
                            </div>
                          </div>
                        )}

                        {canManage && col.status === 'Scheduled' && (
                          <div className="flex gap-2">
                            <button
                              disabled={updatingColId === col.id}
                              onClick={() => handleStatusTransition(col.id, 'Collected')}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs transition cursor-pointer flex-1"
                            >
                              Mark as Collected
                            </button>
                            <button
                              disabled={updatingColId === col.id}
                              onClick={() => handleStatusTransition(col.id, 'Closed')}
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs transition cursor-pointer"
                            >
                              Close
                            </button>
                          </div>
                        )}

                        {canManage && col.status === 'Collected' && (
                          <button
                            disabled={updatingColId === col.id}
                            onClick={() => handleStatusTransition(col.id, 'Closed')}
                            className="w-full px-3 py-1.5 rounded-lg bg-zinc-600 hover:bg-zinc-500 text-white font-medium text-xs transition cursor-pointer"
                          >
                            Close Ticket
                          </button>
                        )}

                        {!canManage && isOwner && col.status !== 'Closed' && (
                          <button
                            disabled={updatingColId === col.id}
                            onClick={() => handleStatusTransition(col.id, 'Closed')}
                            className="px-3 py-1 rounded-lg bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs transition cursor-pointer hover:bg-zinc-300"
                          >
                            Cancel / Close My Request
                          </button>
                        )}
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
      {/* TAB 5: INSIGHTS & COMMUNITY REDUCTION LOGS */}
      {/* ========================================================================= */}
      {currentTab === 'insights' && (
        <div className="space-y-8">
          {/* Top 4 Metrics */}
          {insights && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-1">
                <span className="text-xs font-semibold text-zinc-400">Total Waste Reports</span>
                <div className="text-3xl font-bold text-zinc-900 dark:text-zinc-100">
                  {insights.totalReportsCount}
                </div>
                <div className="text-[11px] text-zinc-500">Submitted collection tickets</div>
              </div>

              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-1">
                <span className="text-xs font-semibold text-zinc-400">Collections Completed</span>
                <div className="text-3xl font-bold text-emerald-600">
                  {insights.totalCollectedCount}
                </div>
                <div className="text-[11px] text-zinc-500">Cleared by municipal crews</div>
              </div>

              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-1">
                <span className="text-xs font-semibold text-zinc-400">Total Waste Diverted</span>
                <div className="text-3xl font-bold text-teal-600">
                  {insights.totalWeightDivertedKg.toLocaleString()} <span className="text-sm font-normal">kg</span>
                </div>
                <div className="text-[11px] text-zinc-500">Logged from clean-ups & compost</div>
              </div>

              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-1">
                <span className="text-xs font-semibold text-zinc-400">Active Participants</span>
                <div className="text-3xl font-bold text-zinc-900 dark:text-zinc-100">
                  {insights.participationCount}
                </div>
                <div className="text-[11px] text-zinc-500">Reporters and volunteers</div>
              </div>
            </div>
          )}

          {/* Charts & Breakdown */}
          {insights && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Reports By Category */}
              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-emerald-600" />
                  Collection Requests by Waste Stream
                </h3>
                <div className="space-y-2.5">
                  {ALL_CATEGORIES.map((cat) => {
                    const count = insights.reportsByCategory[cat] || 0;
                    const maxCount = Math.max(...Object.values(insights.reportsByCategory), 1);
                    const pct = Math.round((count / maxCount) * 100);

                    return (
                      <div key={cat} className="space-y-1">
                        <div className="flex justify-between text-xs">
                          <span className="font-medium text-zinc-700 dark:text-zinc-300">{cat}</span>
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{count} reports</span>
                        </div>
                        <div className="w-full bg-zinc-100 dark:bg-zinc-800 rounded-full h-2 overflow-hidden">
                          <div
                            className="bg-emerald-500 h-2 rounded-full transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Diversion by Activity Type */}
              <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <Layers className="w-5 h-5 text-teal-600" />
                  Waste Diverted by Community Activity
                </h3>
                <div className="space-y-3">
                  {Object.keys(insights.reductionByActivity).length === 0 ? (
                    <div className="p-8 text-center text-zinc-400 text-xs">
                      No diversion activities recorded yet. Log your clean-up or composting weight below!
                    </div>
                  ) : (
                    Object.entries(insights.reductionByActivity).map(([act, kg]) => (
                      <div key={act} className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-100 dark:border-zinc-800 flex justify-between items-center">
                        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">{act}</span>
                        <span className="text-sm font-bold text-teal-600">{kg.toFixed(1)} kg</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Log Diversion Form */}
          <div className="bg-white dark:bg-zinc-900 rounded-2xl p-6 sm:p-8 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
            <div>
              <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-teal-600" />
                Record Waste Diversion / Clean-up Log
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                Self-reported metrics feed into the Impact Engine indicators and community intervention outcomes.
              </p>
            </div>

            {logSuccessMsg && (
              <div className="p-3.5 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-300 dark:border-teal-700 text-teal-900 dark:text-teal-200 text-xs flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                <span>{logSuccessMsg}</span>
              </div>
            )}

            <form onSubmit={handleCreateReductionLog} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Waste Stream
                </label>
                <select
                  value={logCategory}
                  onChange={(e) => setLogCategory(e.target.value as WasteCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                >
                  {ALL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Weight Diverted (kg) *
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={logWeight}
                  onChange={(e) => setLogWeight(e.target.value)}
                  placeholder="e.g. 15.5"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Activity Type
                </label>
                <select
                  value={logActivity}
                  onChange={(e) => setLogActivity(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                >
                  <option value="Community Clean-up">Community Clean-up</option>
                  <option value="Home Composting">Home Composting</option>
                  <option value="Beach / River Clean-up">Beach / River Clean-up</option>
                  <option value="Material Segregation">Material Segregation</option>
                  <option value="Upcycling & Repair">Upcycling & Repair</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  Date Logged
                </label>
                <input
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <input
                  type="text"
                  value={logNotes}
                  onChange={(e) => setLogNotes(e.target.value)}
                  placeholder="Optional notes: e.g. Collected along River Trail with 6 volunteers..."
                  className="w-full px-3 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-1">
                <button
                  type="submit"
                  disabled={isLoggingReduction}
                  className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold text-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  {isLoggingReduction ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Log Reduction</span>
                </button>
              </div>
            </form>
          </div>

          {/* Cross-Platform Impact Links */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link
              to="/app/impact/baci"
              className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-emerald-500 transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-600">
                  Causal Impact
                </div>
                <div className="font-bold text-zinc-900 dark:text-zinc-100 text-sm mt-0.5">
                  BACI Impact Engine
                </div>
                <div className="text-xs text-zinc-400">Evaluate before-after interventions</div>
              </div>
              <ArrowRight className="w-4 h-4 text-zinc-400 group-hover:text-emerald-500 transition-transform group-hover:translate-x-1" />
            </Link>

            <Link
              to="/app/interventions"
              className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-teal-500 transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-teal-600">
                  Action Hub
                </div>
                <div className="font-bold text-zinc-900 dark:text-zinc-100 text-sm mt-0.5">
                  Interventions Registry
                </div>
                <div className="text-xs text-zinc-400">Organize community clean-ups</div>
              </div>
              <ArrowRight className="w-4 h-4 text-zinc-400 group-hover:text-teal-500 transition-transform group-hover:translate-x-1" />
            </Link>

            <Link
              to="/app/impact"
              className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-blue-500 transition-all flex items-center justify-between group"
            >
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-blue-600">
                  Impact Tracker
                </div>
                <div className="font-bold text-zinc-900 dark:text-zinc-100 text-sm mt-0.5">
                  Environmental Indicators
                </div>
                <div className="text-xs text-zinc-400">Track ecosystem health metrics</div>
              </div>
              <ArrowRight className="w-4 h-4 text-zinc-400 group-hover:text-blue-500 transition-transform group-hover:translate-x-1" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
