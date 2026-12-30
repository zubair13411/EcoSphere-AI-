/**
 * Pure domain logic for Phase 4 Public pages:
 * - Impact filtering & < 5 contributor privacy masking (§9.4)
 * - Contact/Support tabbed form validation (§9.7)
 * - FAQ search filtering (§9.7)
 */

import type { EnvironmentalCategory, ImpactRecord } from '../../data/types';

export type ContactTabId = 'general' | 'partnership' | 'research' | 'support';

export interface ContactFormValues {
  name: string;
  email: string;
  subject: string;
  organisation: string;
  areaOfInterest: string;
  institution: string;
  researchTopic: string;
  dataNeeds: string;
  problemType: string;
  pageAffected: string;
  message: string;
  screenshotName: string;
  consent: boolean;
}

export const INITIAL_CONTACT_VALUES: ContactFormValues = {
  name: '',
  email: '',
  subject: '',
  organisation: '',
  areaOfInterest: '',
  institution: '',
  researchTopic: '',
  dataNeeds: '',
  problemType: '',
  pageAffected: '',
  message: '',
  screenshotName: '',
  consent: false,
};

export type ContactFormErrors = Partial<Record<keyof ContactFormValues, string>>;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateContactField(
  tab: ContactTabId,
  field: keyof ContactFormValues,
  values: ContactFormValues,
): string | undefined {
  const val = values[field];
  const trimmed = typeof val === 'string' ? val.trim() : '';

  switch (field) {
    case 'email':
      if (!trimmed) return 'Enter your email address so a reply channel could be identified.';
      if (!EMAIL_REGEX.test(trimmed)) return 'Enter a valid email address (for example, name@example.org).';
      return undefined;

    case 'name':
      if (tab === 'support') return undefined;
      if (!trimmed) return 'Enter your name.';
      return undefined;

    case 'subject':
      if (tab !== 'general') return undefined;
      if (!trimmed) return 'Enter a subject describing your question.';
      return undefined;

    case 'organisation':
      if (tab !== 'partnership') return undefined;
      if (!trimmed) return 'Enter your organisation or community group name.';
      return undefined;

    case 'areaOfInterest':
      if (tab !== 'partnership') return undefined;
      if (!trimmed) return 'Specify the partnership area of interest.';
      return undefined;

    case 'researchTopic':
      if (tab !== 'research') return undefined;
      if (!trimmed) return 'Enter the environmental research topic or domain.';
      return undefined;

    case 'problemType':
      if (tab !== 'support') return undefined;
      if (!trimmed) return 'Choose the type of issue you encountered.';
      return undefined;

    case 'message':
      if (!trimmed) {
        return tab === 'support'
          ? 'Describe what happened and what you expected.'
          : 'Enter your message.';
      }
      if (trimmed.length < 10) {
        return 'Add a little more detail (at least 10 characters).';
      }
      return undefined;

    case 'consent':
      if (!values.consent) {
        return 'Confirm you understand this prototype validates input locally without sending email.';
      }
      return undefined;

    default:
      return undefined;
  }
}

export function validateContactForm(
  tab: ContactTabId,
  values: ContactFormValues,
): ContactFormErrors {
  const fieldsByTab: Record<ContactTabId, Array<keyof ContactFormValues>> = {
    general: ['name', 'email', 'subject', 'message', 'consent'],
    partnership: ['name', 'email', 'organisation', 'areaOfInterest', 'message', 'consent'],
    research: ['name', 'email', 'researchTopic', 'message', 'consent'],
    support: ['email', 'problemType', 'message', 'consent'],
  };

  const errors: ContactFormErrors = {};
  for (const field of fieldsByTab[tab]) {
    const err = validateContactField(tab, field, values);
    if (err) {
      errors[field] = err;
    }
  }
  return errors;
}

/**
 * §9.4 Small numbers rule: when a contributor group has fewer than 5 contributors,
 * hide contributor count & detail to protect privacy.
 */
export function shouldMaskContributorDetail(contributorCount?: number | null): boolean {
  if (typeof contributorCount !== 'number' || Number.isNaN(contributorCount)) {
    return true;
  }
  return contributorCount < 5;
}

export function formatContributorSummary(contributorCount?: number | null): string {
  if (typeof contributorCount !== 'number' || Number.isNaN(contributorCount)) {
    return 'Contributor count not recorded';
  }
  if (contributorCount < 5) {
    return 'Fewer than 5 contributors (detail hidden for privacy)';
  }
  return `${contributorCount} contributors (aggregated total)`;
}

export interface ImpactFilterState {
  region: string;
  category: EnvironmentalCategory | 'all';
  period: 'all' | '30d' | '90d' | '1y';
}

export function filterImpactRecords(
  records: readonly ImpactRecord[],
  filters: ImpactFilterState,
): ImpactRecord[] {
  return records.filter((rec) => {
    if (filters.region !== 'all' && rec.location?.areaCode !== filters.region) {
      return false;
    }
    if (filters.category !== 'all' && rec.category !== filters.category) {
      return false;
    }
    if (filters.period === '30d') {
      // Check latest observed month for deterministic demo filtering
      const date = new Date(rec.observedAt);
      if (!Number.isNaN(date.getTime()) && date.getUTCFullYear() < 2026) {
        return false;
      }
      if (!Number.isNaN(date.getTime()) && date.getUTCMonth() < 11) {
        return false;
      }
    }
    return true;
  });
}

export interface FaqEntry {
  id: string;
  topic: string;
  question: string;
  answer: string;
}

export function filterFaqEntries(entries: readonly FaqEntry[], query: string): FaqEntry[] {
  const qLower = query.trim().toLowerCase();
  if (!qLower) return [...entries];
  return entries.filter(
    (item) =>
      item.topic.toLowerCase().includes(qLower) ||
      item.question.toLowerCase().includes(qLower) ||
      item.answer.toLowerCase().includes(qLower),
  );
}
