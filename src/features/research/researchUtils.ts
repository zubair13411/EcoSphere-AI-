/**
 * Pure query, filtering, sorting, pagination, URL sync, and citation helpers
 * for Feature 15 — Open Environmental Research Hub (§9.5, §12.15).
 */

import type { ResearchCategory, ResearcherProfileRecord, ResearchItemRecord } from '../../data/types';

export type ResearchTab =
  | 'all'
  | 'article'
  | 'report'
  | 'dataset'
  | 'project'
  | 'publication'
  | 'references'
  | 'researchers';

export type ResearchSort = 'relevance' | 'newest';

export interface ResearchQueryState {
  q: string;
  tab: ResearchTab;
  category: string;
  region: string;
  year: string;
  licence: string;
  availability: string;
  peerReviewStatus: string;
  sort: ResearchSort;
  page: number;
}

export const DEFAULT_RESEARCH_QUERY: ResearchQueryState = {
  q: '',
  tab: 'all',
  category: '',
  region: '',
  year: '',
  licence: '',
  availability: '',
  peerReviewStatus: '',
  sort: 'relevance',
  page: 1,
};

export const RESEARCH_CATEGORIES: ResearchCategory[] = [
  'Water Quality',
  'Air Pollution',
  'Soil Health',
  'Climate & Weather',
  'Biodiversity',
  'Deforestation & Land',
  'Waste Management',
  'Environmental Monitoring',
  'Remote Sensing',
  'Environmental AI & Predictive Analytics',
];

const VALID_TABS: ResearchTab[] = [
  'all',
  'article',
  'report',
  'dataset',
  'project',
  'publication',
  'references',
  'researchers',
];

export function parseResearchSearchParams(search: string): ResearchQueryState {
  const params = new URLSearchParams(search);
  const rawTab = params.get('tab') as ResearchTab | null;
  const rawSort = params.get('sort') as ResearchSort | null;
  const rawPage = Number(params.get('page') ?? '1');

  return {
    q: params.get('q') ?? '',
    tab: rawTab && VALID_TABS.includes(rawTab) ? rawTab : 'all',
    category: params.get('category') ?? '',
    region: params.get('region') ?? '',
    year: params.get('year') ?? '',
    licence: params.get('licence') ?? '',
    availability: params.get('availability') ?? '',
    peerReviewStatus: params.get('review') ?? '',
    sort: rawSort === 'newest' ? 'newest' : 'relevance',
    page: Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1,
  };
}

export function serializeResearchSearchParams(state: ResearchQueryState): string {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.tab !== 'all') params.set('tab', state.tab);
  if (state.category) params.set('category', state.category);
  if (state.region) params.set('region', state.region);
  if (state.year) params.set('year', state.year);
  if (state.licence) params.set('licence', state.licence);
  if (state.availability) params.set('availability', state.availability);
  if (state.peerReviewStatus) params.set('review', state.peerReviewStatus);
  if (state.sort !== 'relevance') params.set('sort', state.sort);
  if (state.page > 1) params.set('page', String(state.page));
  return params.toString();
}

export function countActiveResearchFilters(state: ResearchQueryState): number {
  let count = 0;
  if (state.category) count += 1;
  if (state.region) count += 1;
  if (state.year) count += 1;
  if (state.licence) count += 1;
  if (state.availability) count += 1;
  if (state.peerReviewStatus) count += 1;
  return count;
}

function scoreResearchRelevance(item: ResearchItemRecord, queryLower: string): number {
  if (!queryLower) return 0;
  let score = 0;
  if (item.title.toLowerCase().includes(queryLower)) score += 10;
  if ((item.researchCategory ?? '').toLowerCase().includes(queryLower)) score += 6;
  if ((item.variables ?? []).some((v) => v.toLowerCase().includes(queryLower))) score += 5;
  if (item.authors.some((a) => a.toLowerCase().includes(queryLower))) score += 4;
  if (item.abstract.toLowerCase().includes(queryLower)) score += 3;
  if ((item.region ?? item.coverage ?? '').toLowerCase().includes(queryLower)) score += 2;
  return score;
}

export function filterAndSortResearchItems(
  items: readonly ResearchItemRecord[],
  state: ResearchQueryState,
): ResearchItemRecord[] {
  const qLower = state.q.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (state.tab === 'references') {
      if (item.type !== 'report' && item.type !== 'publication' && item.type !== 'article') {
        return false;
      }
    } else if (state.tab !== 'all' && state.tab !== 'researchers') {
      if (item.type !== state.tab) return false;
    }

    if (state.category && item.researchCategory !== state.category) {
      return false;
    }
    if (state.region && (item.region ?? '') !== state.region) {
      return false;
    }
    if (state.year) {
      const itemYear = item.year ?? (item.publishedOn ? Number(item.publishedOn.slice(0, 4)) : 0);
      if (String(itemYear) !== state.year) return false;
    }
    if (state.licence && item.licence !== state.licence) {
      return false;
    }
    if (state.availability && item.availability !== state.availability) {
      return false;
    }
    if (state.peerReviewStatus && item.peerReviewStatus !== state.peerReviewStatus) {
      return false;
    }

    if (qLower) {
      const searchable = [
        item.title,
        item.abstract,
        item.researchCategory ?? '',
        item.region ?? '',
        item.coverage ?? '',
        item.licence,
        ...item.authors,
        ...(item.variables ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(qLower)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (state.sort === 'relevance' && qLower) {
      const diff = scoreResearchRelevance(b, qLower) - scoreResearchRelevance(a, qLower);
      if (diff !== 0) return diff;
    }
    const dateA = new Date(a.publishedOn ?? a.observedAt).getTime();
    const dateB = new Date(b.publishedOn ?? b.observedAt).getTime();
    return dateB - dateA;
  });
}

export function filterResearcherProfiles(
  profiles: readonly ResearcherProfileRecord[],
  query: string,
  category?: string,
): ResearcherProfileRecord[] {
  const qLower = query.trim().toLowerCase();
  return profiles.filter((profile) => {
    if (category && !profile.expertise.includes(category)) {
      return false;
    }
    if (!qLower) return true;
    const haystack = [
      profile.name,
      profile.selfDeclaredAffiliation,
      profile.bio,
      profile.regionFocus,
      ...profile.expertise,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(qLower);
  });
}

export function paginateList<T>(
  items: readonly T[],
  page: number,
  pageSize = 6,
): {
  items: T[];
  totalItems: number;
  totalPages: number;
  currentPage: number;
} {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    totalItems,
    totalPages,
    currentPage,
  };
}

export function resolveResearchDetailRoute(item: Pick<ResearchItemRecord, 'id' | 'type'>): string {
  switch (item.type) {
    case 'dataset':
      return `/research/datasets/${item.id}`;
    case 'project':
      return `/research/projects/${item.id}`;
    case 'article':
    case 'report':
    case 'publication':
    default:
      return `/research/articles/${item.id}`;
  }
}

export function buildCitationText(
  item: ResearchItemRecord,
  format: 'apa' | 'bibtex',
): { enabled: boolean; text: string | null; disabledReason?: string } {
  if (item.isDemo) {
    return {
      enabled: false,
      text: null,
      disabledReason:
        'Citations are disabled for DEMO platform sample entries. No invented DOIs, real authors, or journal claims are generated.',
    };
  }

  const year = item.publishedOn ? item.publishedOn.slice(0, 4) : 'n.d.';
  const authorsText = item.authors.join(', ');
  const doiPart = item.doi ? ` https://doi.org/${item.doi}` : '';

  if (format === 'bibtex') {
    const key = item.id.replace(/[^a-zA-Z0-9_-]/g, '');
    return {
      enabled: true,
      text: `@misc{ecosphere_${key}_${year},\n  author = {${authorsText}},\n  title = {${item.title}},\n  year = {${year}},\n  note = {Licence: ${item.licence}}${item.doi ? `,\n  doi = {${item.doi}}` : ''}\n}`,
    };
  }

  return {
    enabled: true,
    text: `${authorsText} (${year}). ${item.title}. EcoSphere AI Research Hub. Licence: ${item.licence}.${doiPart}`,
  };
}
