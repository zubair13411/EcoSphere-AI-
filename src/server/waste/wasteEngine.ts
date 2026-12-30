import type { WasteCategory, WasteClassificationResult } from './wasteTypes';

export const ALL_WASTE_CATEGORIES: WasteCategory[] = [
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

interface KeywordRule {
  category: WasteCategory;
  keywords: string[];
  baseConfidence: number;
}

const KEYWORD_RULES: KeywordRule[] = [
  {
    category: 'Medical or sharps',
    keywords: ['needle', 'syringe', 'sharps', 'scalpel', 'lancet', 'blood', 'catheter', 'biohazard', 'bandage', 'pharma', 'vial'],
    baseConfidence: 0.96,
  },
  {
    category: 'Hazardous',
    keywords: ['pesticide', 'solvent', 'bleach', 'acid', 'corrosive', 'motor oil', 'paint thinner', 'chemical', 'toxic', 'varnish', 'chlorine', 'ammonia', 'mercury', 'asbestos'],
    baseConfidence: 0.95,
  },
  {
    category: 'E-waste',
    keywords: ['battery', 'laptop', 'phone', 'smartphone', 'cable', 'charger', 'computer', 'circuit', 'tablet', 'printer', 'television', 'monitor', 'keyboard', 'electronic'],
    baseConfidence: 0.92,
  },
  {
    category: 'Organic',
    keywords: ['food', 'apple', 'banana', 'orange', 'peel', 'vegetable', 'compost', 'coffee', 'leaves', 'grass', 'bread', 'scraps', 'produce', 'salad', 'organic', 'eggshell'],
    baseConfidence: 0.91,
  },
  {
    category: 'Paper and cardboard',
    keywords: ['cardboard', 'box', 'paper', 'newspaper', 'magazine', 'carton', 'envelope', 'corrugated', 'flyer', 'stationery'],
    baseConfidence: 0.90,
  },
  {
    category: 'Glass',
    keywords: ['glass', 'jar', 'wine', 'beer bottle', 'cullet', 'vessel', 'mason jar'],
    baseConfidence: 0.90,
  },
  {
    category: 'Metal',
    keywords: ['can', 'tin', 'aluminum', 'aluminium', 'steel', 'iron', 'foil', 'copper', 'brass', 'metal', 'soda can'],
    baseConfidence: 0.89,
  },
  {
    category: 'Plastic',
    keywords: ['plastic', 'pet', 'hdpe', 'polymer', 'bottle', 'jug', 'tub', 'polyethylene', 'straw', 'clamshell', 'plastic bag'],
    baseConfidence: 0.88,
  },
  {
    category: 'Construction',
    keywords: ['concrete', 'brick', 'drywall', 'rubble', 'timber', 'plaster', 'cement', 'tile', 'gravel', 'masonry', 'demolition'],
    baseConfidence: 0.87,
  },
];

export function classifyWasteText(text: string): WasteClassificationResult {
  const normalized = text.toLowerCase().trim();
  if (!normalized) {
    return {
      category: 'Mixed or unknown',
      confidence: 0.5,
      provenance: 'INFERRED',
      isDemo: false,
      alternatives: [
        { category: 'Plastic', confidence: 0.25 },
        { category: 'Organic', confidence: 0.25 },
      ],
      message: 'No specific waste characteristics identified. Please select category manually.',
    };
  }

  const scores: Array<{ category: WasteCategory; score: number }> = [];

  for (const rule of KEYWORD_RULES) {
    let matchCount = 0;
    for (const kw of rule.keywords) {
      if (normalized.includes(kw)) {
        matchCount++;
      }
    }
    if (matchCount > 0) {
      const score = Math.min(0.99, rule.baseConfidence + (matchCount - 1) * 0.02);
      scores.push({ category: rule.category, score });
    }
  }

  scores.sort((a, b) => b.score - a.score);

  if (scores.length === 0) {
    return {
      category: 'Mixed or unknown',
      confidence: 0.6,
      provenance: 'INFERRED',
      isDemo: false,
      alternatives: [
        { category: 'Plastic', confidence: 0.2 },
        { category: 'Organic', confidence: 0.2 },
      ],
      message: 'Uncertain classification based on text. Review suggested guidance or select category manually.',
    };
  }

  const top = scores[0];
  const alternatives: Array<{ category: WasteCategory; confidence: number }> = [];

  if (scores.length > 1) {
    for (let i = 1; i < Math.min(scores.length, 3); i++) {
      alternatives.push({
        category: scores[i].category,
        confidence: Number((scores[i].score * 0.7).toFixed(2)),
      });
    }
  } else {
    // Pick standard alternative categories
    const altCategory: WasteCategory = top.category === 'Plastic' ? 'Organic' : 'Plastic';
    alternatives.push({ category: altCategory, confidence: Number((1 - top.score).toFixed(2)) });
  }

  return {
    category: top.category,
    confidence: Number(top.score.toFixed(2)),
    provenance: 'INFERRED',
    isDemo: false,
    alternatives,
    message: `Classified based on detected keywords for ${top.category}.`,
  };
}

export function classifyWastePhotoDemo(fileName?: string): WasteClassificationResult {
  return {
    category: 'Plastic',
    confidence: 0.84,
    provenance: 'DEMO',
    isDemo: true,
    alternatives: [
      { category: 'Glass', confidence: 0.11 },
      { category: 'Mixed or unknown', confidence: 0.05 },
    ],
    message: 'Image classification is not connected. This is a sample result, not an analysis of your photo.',
  };
}
