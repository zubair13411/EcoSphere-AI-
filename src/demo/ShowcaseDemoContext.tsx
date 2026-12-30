import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { setShowcaseDemoTransport } from '../services/demoTransport';
import type { ShowcaseIdentity } from '../server/demo/demoSession';

export const RETURN_PATH_STORAGE_KEY = 'ecosphere_showcase_return_path_v1';

export interface DemoStoryline {
  id: 'DEMO_SITE_001' | 'DEMO_SITE_002' | 'DEMO_SITE_003' | 'DEMO_SITE_TURAG_PLAN';
  code: string;
  name: string;
  domain: string;
  summary: string;
  provenanceLabel: string;
  lat: number;
  lng: number;
  linkedRoutes: Array<{ label: string; to: string; featureId: string }>;
}

export interface DemoFeatureExample {
  featureId: string;
  featureName: string;
  route: string;
  provenance: string;
  examples: Array<{ title: string; detail: string; status: string }>;
}

export interface DemoF15Preview {
  liveAiConnected: boolean;
  statusLabel: string;
  note: string;
  walkthroughs: Array<{
    id: string;
    storylineId: string;
    prompt: string;
    answerSummary: string;
    citedDemoRecords: string[];
    caveats: string;
  }>;
}

export interface DemoCatalog {
  ok: boolean;
  disclaimer: string;
  identity: ShowcaseIdentity;
  storylines: DemoStoryline[];
  featureExamples: DemoFeatureExample[];
  f15CopilotPreview: DemoF15Preview;
}

export interface ShowcaseDemoContextValue {
  isShowcaseDemo: boolean;
  isInitializing: boolean;
  showcaseIdentity: ShowcaseIdentity | null;
  catalog: DemoCatalog | null;
  demoRevision: number;
  enterDemo: (fromPath?: string) => Promise<boolean>;
  exitDemo: (targetPath?: string) => Promise<void>;
  resetDemo: () => Promise<boolean>;
  refreshCatalog: () => Promise<void>;
  showExplorerDrawer: boolean;
  setShowExplorerDrawer: (open: boolean) => void;
}

const ShowcaseDemoContext = createContext<ShowcaseDemoContextValue | undefined>(undefined);

export const ShowcaseDemoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isShowcaseDemo, setIsShowcaseDemo] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);
  const [showcaseIdentity, setShowcaseIdentity] = useState<ShowcaseIdentity | null>(null);
  const [catalog, setCatalog] = useState<DemoCatalog | null>(null);
  const [demoRevision, setDemoRevision] = useState(0);
  const [showExplorerDrawer, setShowExplorerDrawer] = useState(false);

  const fetchCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/demo/catalog');
      if (res.ok) {
        const data = (await res.json()) as DemoCatalog;
        if (data && data.ok) {
          setCatalog(data);
        }
      }
    } catch {
      // Non-blocking catalog preview fetch
    }
  }, []);

  // Check active demo session on mount via HttpOnly cookie
  useEffect(() => {
    let cancelled = false;
    async function checkActiveSession() {
      try {
        const res = await fetch('/api/v1/demo/session', {
          credentials: 'include',
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          if (data && data.active && data.identity) {
            setShowcaseDemoTransport(true);
            setIsShowcaseDemo(true);
            setShowcaseIdentity(data.identity);
          } else {
            setShowcaseDemoTransport(false);
            setIsShowcaseDemo(false);
            setShowcaseIdentity(null);
          }
        }
      } catch {
        if (!cancelled) {
          setShowcaseDemoTransport(false);
          setIsShowcaseDemo(false);
        }
      } finally {
        if (!cancelled) {
          setIsInitializing(false);
          void fetchCatalog();
        }
      }
    }
    void checkActiveSession();
    return () => {
      cancelled = true;
    };
  }, [fetchCatalog]);

  const enterDemo = useCallback(
    async (fromPath?: string): Promise<boolean> => {
      try {
        if (fromPath && typeof window !== 'undefined') {
          try {
            sessionStorage.setItem(RETURN_PATH_STORAGE_KEY, fromPath);
          } catch {
            // Ignore storage quota errors
          }
        }
        const res = await fetch('/api/v1/demo/session', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'EcoSphere-Demo',
          },
          body: JSON.stringify({ action: 'enter' }),
        });
        const data = await res.json();
        if (res.ok && data.ok && data.identity) {
          setShowcaseDemoTransport(true);
          setIsShowcaseDemo(true);
          setShowcaseIdentity(data.identity);
          setDemoRevision((prev) => prev + 1);
          return true;
        }
        return false;
      } catch (err) {
        console.error('Failed to enter showcase demo:', err);
        return false;
      }
    },
    [],
  );

  const exitDemo = useCallback(async (targetPath?: string): Promise<void> => {
    try {
      await fetch('/api/v1/demo/exit', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
    } catch {
      // Best-effort cleanup
    } finally {
      setShowcaseDemoTransport(false);
      setIsShowcaseDemo(false);
      setShowcaseIdentity(null);
      setShowExplorerDrawer(false);

      let returnUrl = targetPath || '/';
      if (!targetPath && typeof window !== 'undefined') {
        try {
          const stored = sessionStorage.getItem(RETURN_PATH_STORAGE_KEY);
          if (stored && !stored.startsWith('/app')) {
            returnUrl = stored;
          }
          sessionStorage.removeItem(RETURN_PATH_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }

      if (typeof window !== 'undefined') {
        window.location.href = returnUrl;
      }
    }
  }, []);

  const resetDemo = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/v1/demo/reset', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'EcoSphere-Demo',
        },
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setShowcaseDemoTransport(true);
        setIsShowcaseDemo(true);
        setShowcaseIdentity(data.identity);
        setDemoRevision((prev) => prev + 1);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Failed to reset showcase demo:', err);
      return false;
    }
  }, []);

  const value = useMemo<ShowcaseDemoContextValue>(
    () => ({
      isShowcaseDemo,
      isInitializing,
      showcaseIdentity,
      catalog,
      demoRevision,
      enterDemo,
      exitDemo,
      resetDemo,
      refreshCatalog: fetchCatalog,
      showExplorerDrawer,
      setShowExplorerDrawer,
    }),
    [
      isShowcaseDemo,
      isInitializing,
      showcaseIdentity,
      catalog,
      demoRevision,
      enterDemo,
      exitDemo,
      resetDemo,
      fetchCatalog,
      showExplorerDrawer,
    ],
  );

  return <ShowcaseDemoContext.Provider value={value}>{children}</ShowcaseDemoContext.Provider>;
};

export function useShowcaseDemoOptional(): ShowcaseDemoContextValue | undefined {
  return useContext(ShowcaseDemoContext);
}

export function useShowcaseDemo(): ShowcaseDemoContextValue {
  const ctx = useContext(ShowcaseDemoContext);
  if (!ctx) {
    throw new Error('useShowcaseDemo must be used within a ShowcaseDemoProvider');
  }
  return ctx;
}
