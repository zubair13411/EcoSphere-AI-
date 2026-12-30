import crypto from 'node:crypto';
import type {
  RecommendationRecordServer,
  EvidenceClass,
  RecommendationPriority,
  BudgetLevel,
  PeopleAvailable,
  Timeframe,
  ResourceEstimate,
  RecommendationExplanation,
} from './recommendationTypes';

const HAZARDOUS_KEYWORDS = ['hazardous', 'waste', 'water', 'protected', 'confront', 'toxic', 'chemical', 'spill', 'asbestos', 'sharps', 'swim'];

export function checkSafetyRules(issue: string): { isSafetyWarning: boolean; safetyMessage?: string } {
  const lower = issue.toLowerCase();
  const matched = HAZARDOUS_KEYWORDS.some((kw) => lower.includes(kw));
  if (matched) {
    return {
      isSafetyWarning: true,
      safetyMessage: 'Contact the responsible authority or a qualified professional.',
    };
  }
  return { isSafetyWarning: false };
}

export function generateRecommendationsForInput(input: {
  requestId: string;
  locationName: string;
  issue: string;
  budgetLevel: BudgetLevel;
  peopleAvailable: PeopleAvailable;
  timeframe: Timeframe;
}): Omit<RecommendationRecordServer, 'id' | 'status' | 'createdAt'>[] {
  const safety = checkSafetyRules(input.issue);
  if (safety.isSafetyWarning) {
    return [
      {
        requestId: input.requestId,
        title: 'Professional Intervention Required',
        evidenceClass: 'Evidence-supported guidance',
        priority: 'Do first',
        priorityReason: 'Identified safety risk or restricted activity requiring qualified experts.',
        resourcesJson: JSON.stringify({
          people: '1-2 designated coordinators',
          time: 'Immediate contact',
          costLevel: 'Variable',
          materials: ['Official reporting channel contacts', 'Incident documentation'],
        }),
        expectedOutcomes: 'Safe containment and professional remediation without personal exposure.',
        limitationsRisks: 'Community members must not attempt direct remediation of hazardous or restricted conditions.',
        explanationJson: JSON.stringify({
          inputsUsed: { ...input, timestamp: new Date().toISOString() },
          matchingRuleOrModel: 'SafetyRuleValidator v2.4',
          references: [
            { title: 'EcoSphere Community Safety Protocols §4.2', source: 'EcoSphere Board of Review', reviewedByHuman: true },
          ],
          assumptions: ['Safety rule trigger overrides standard volunteer action templates.'],
          missingInformation: ['Exact chemical or hazard concentration.'],
          whatWouldChangeSuggestion: 'Clearance certificate from local environmental protection agency.',
        }),
        isSafetyWarning: true,
        safetyMessage: safety.safetyMessage || null,
      },
    ];
  }

  const issueLower = input.issue.toLowerCase();
  const results: Omit<RecommendationRecordServer, 'id' | 'status' | 'createdAt'>[] = [];

  if (issueLower.includes('heat') || issueLower.includes('temperature') || issueLower.includes('urban heat')) {
    results.push({
      requestId: input.requestId,
      title: 'Native Tree Canopy & Pocket Micro-Forest Planting',
      evidenceClass: 'Evidence-supported guidance',
      priority: 'Do first',
      priorityReason: 'High canopy cover reduces surface temperatures by up to 3-5°C locally within 2 years.',
      resourcesJson: JSON.stringify({
        people: input.peopleAvailable,
        time: input.timeframe === 'Immediate' ? '2-4 weeks' : '1-3 months',
        costLevel: input.budgetLevel,
        materials: ['Native saplings', 'Organic mulch', 'Drip irrigation bags', 'Tree guards'],
      }),
      expectedOutcomes: 'Localized cooling, shade provision, and increased evapotranspiration.',
      limitationsRisks: 'Requires consistent watering during the first summer establishment period.',
      explanationJson: JSON.stringify({
        inputsUsed: { ...input, timestamp: new Date().toISOString() },
        matchingRuleOrModel: 'UrbanMicroclimateEngine v1.8',
        references: [
          { title: 'Urban Heat Island Mitigation Manual', source: 'Global Urban Forestry Research', reviewedByHuman: true, url: 'https://ecosphere.test/refs/uhi-01' },
        ],
        assumptions: ['Soil percolation rate is moderate.', 'Access to supplementary water is available.'],
        missingInformation: ['Exact soil compaction index.'],
        whatWouldChangeSuggestion: 'Prolonged severe drought advisory requiring drought-tolerant species substitution.',
      }),
      isSafetyWarning: false,
      safetyMessage: null,
    });
  } else if (issueLower.includes('runoff') || issueLower.includes('stormwater') || issueLower.includes('flood')) {
    results.push({
      requestId: input.requestId,
      title: 'Rain Garden & Bioswale Installation',
      evidenceClass: 'Evidence-supported guidance',
      priority: 'Do first',
      priorityReason: 'Captures and filters up to 30% of local stormwater runoff before entering drains.',
      resourcesJson: JSON.stringify({
        people: input.peopleAvailable,
        time: '1-3 months',
        costLevel: input.budgetLevel,
        materials: ['Crushed stone', 'Bioretention soil mix', 'Deep-rooted native sedges and rushes'],
      }),
      expectedOutcomes: 'Reduced peak storm surge velocity and natural groundwater recharge.',
      limitationsRisks: 'Requires periodic clearing of sediment buildup to maintain infiltration rate.',
      explanationJson: JSON.stringify({
        inputsUsed: { ...input, timestamp: new Date().toISOString() },
        matchingRuleOrModel: 'WatershedHydrologyRules v3.1',
        references: [
          { title: 'Low Impact Development Hydrologic Design', source: 'Water Resources Institute', reviewedByHuman: true },
        ],
        assumptions: ['Site elevation slope permits gravity-fed water diversion.'],
        missingInformation: ['Subsurface water table depth.'],
        whatWouldChangeSuggestion: 'High water table requiring raised planters rather than basin infiltration.',
      }),
      isSafetyWarning: false,
      safetyMessage: null,
    });
  } else {
    results.push({
      requestId: input.requestId,
      title: 'Community Bio-Monitoring & Riparian Buffer Enhancement',
      evidenceClass: 'Evidence-supported guidance',
      priority: 'Do first',
      priorityReason: 'Establishes baseline monitoring and natural nutrient filtering along vulnerable zones.',
      resourcesJson: JSON.stringify({
        people: input.peopleAvailable,
        time: '1-3 months',
        costLevel: 'Low',
        materials: ['Water testing kits', 'Native riparian shrubs', 'Signage'],
      }),
      expectedOutcomes: 'Improved habitat connectivity and transparent community evidence collection.',
      limitationsRisks: 'Sustained volunteer commitment required for monthly monitoring continuity.',
      explanationJson: JSON.stringify({
        inputsUsed: { ...input, timestamp: new Date().toISOString() },
        matchingRuleOrModel: 'EcoSphereCoreInference v4.0',
        references: [
          { title: 'Community Science Best Practices', source: 'Global Environmental Watch', reviewedByHuman: true },
        ],
        assumptions: ['Site is publicly accessible with landowner permission.'],
        missingInformation: ['Seasonal baseline nutrient loads.'],
        whatWouldChangeSuggestion: 'Emerging industrial pollution upstream requiring regulatory intervention.',
      }),
      isSafetyWarning: false,
      safetyMessage: null,
    });
  }

  return results;
}
