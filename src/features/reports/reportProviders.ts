/**
 * External Integration Provider Interfaces & Honest Unconfigured / Local-Demo Boundaries.
 * Future Firebase Storage, Firestore, Gemini classification, and Outbound Email providers
 * plug into these typed contracts without changing UI components.
 */

export interface ProviderReadinessStatus {
  providerId: string;
  label: string;
  mode: 'LOCAL_DEMO' | 'CONNECTED' | 'UNCONFIGURED';
  detail: string;
  requiredEnvKeys?: readonly string[];
}

export interface EmailDispatchResult {
  dispatched: boolean;
  status: 'UNAVAILABLE' | 'NOT_SENT_PREFERENCE_OFF' | 'QUEUED';
  detail: string;
}

export interface AiCategorySuggestionResult {
  available: boolean;
  status: 'UNCONFIGURED' | 'OK';
  detail: string;
  suggestedCategory?: string;
}

export interface OutboundEmailProvider {
  getReadiness(): ProviderReadinessStatus;
  dispatchReportNotificationEmail(params: {
    toEmail: string | null;
    enabledInSettings: boolean;
    subject: string;
  }): Promise<EmailDispatchResult>;
}

export interface AiReportClassificationProvider {
  getReadiness(): ProviderReadinessStatus;
  suggestCategory(description: string): Promise<AiCategorySuggestionResult>;
}

export class UnconfiguredEmailNotificationProvider implements OutboundEmailProvider {
  getReadiness(): ProviderReadinessStatus {
    return {
      providerId: 'outbound-email',
      label: 'Outbound Email Delivery',
      mode: 'UNCONFIGURED',
      detail:
        'Email notification delivery is unavailable because no backend mail transport provider is configured. In-app notifications remain active locally.',
      requiredEnvKeys: ['SMTP_HOST', 'EMAIL_FROM_ADDRESS'],
    };
  }

  async dispatchReportNotificationEmail(params: {
    toEmail: string | null;
    enabledInSettings: boolean;
    subject: string;
  }): Promise<EmailDispatchResult> {
    if (!params.enabledInSettings) {
      return {
        dispatched: false,
        status: 'NOT_SENT_PREFERENCE_OFF',
        detail: 'Email alerts disabled in Notification Preferences.',
      };
    }
    return {
      dispatched: false,
      status: 'UNAVAILABLE',
      detail:
        'Email delivery skipped: backend email provider is not connected in local workspace mode.',
    };
  }
}

export class UnconfiguredAiClassificationProvider implements AiReportClassificationProvider {
  getReadiness(): ProviderReadinessStatus {
    return {
      providerId: 'ai-report-assist',
      label: 'AI Report Category Suggestion',
      mode: 'UNCONFIGURED',
      detail:
        'Automated AI category tagging is unconfigured on this prototype; category selection and duplicate checks use deterministic user input and local rules.',
      requiredEnvKeys: ['GEMINI_API_KEY'],
    };
  }

  async suggestCategory(_description: string): Promise<AiCategorySuggestionResult> {
    return {
      available: false,
      status: 'UNCONFIGURED',
      detail: 'Automated category classification is unavailable without a configured backend AI service.',
    };
  }
}

export function getReportingIntegrationStatuses(params: {
  hasIndexedDb: boolean;
  firebaseConfigured: boolean;
}): ProviderReadinessStatus[] {
  return [
    {
      providerId: 'report-persistence',
      label: 'Report & Draft Persistence',
      mode: params.firebaseConfigured ? 'CONNECTED' : 'LOCAL_DEMO',
      detail: params.firebaseConfigured
        ? 'Connected to cloud persistence.'
        : 'Saved locally in browser storage. Single-browser scope only.',
      requiredEnvKeys: ['VITE_FIREBASE_PROJECT_ID', 'VITE_FIREBASE_API_KEY'],
    },
    {
      providerId: 'evidence-blob-storage',
      label: 'Evidence Media Storage',
      mode: params.hasIndexedDb ? 'LOCAL_DEMO' : 'UNCONFIGURED',
      detail: params.hasIndexedDb
        ? 'Binary files stored locally in browser IndexedDB with EXIF stripping and SHA-256 checksums. Cloud object bucket not connected.'
        : 'In-memory session store active (IndexedDB unavailable).',
      requiredEnvKeys: ['VITE_FIREBASE_STORAGE_BUCKET'],
    },
    new UnconfiguredEmailNotificationProvider().getReadiness(),
    new UnconfiguredAiClassificationProvider().getReadiness(),
  ];
}
