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


export interface WasteImageAnalysisDiagnostics {
  model?: string;
  attempts?: number;
  providerStatus?: number;
  providerCode?: string;
}

export class WasteImageAnalysisError extends Error {
  constructor(
    public code: string,
    message: string,
    public httpStatus = 502,
    public diagnostics: WasteImageAnalysisDiagnostics = {},
  ) {
    super(message);
    this.name = 'WasteImageAnalysisError';
  }
}

export interface WasteImageAnalysisInput {
  imageBase64: string;
  mimeType: string;
}

const GEMINI_MAX_ATTEMPTS = 3;
const GEMINI_RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function waitBeforeRetry(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getGeminiRetryDelay(response: Response | null, attempt: number, testOverride?: number): number {
  if (testOverride !== undefined) return Math.max(0, testOverride);
  const retryAfter = response?.headers.get('retry-after');
  const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN;
  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
    return Math.min(2_500, retryAfterSeconds * 1_000);
  }
  return Math.min(1_600, 350 * 2 ** (attempt - 1));
}

async function readGeminiProviderError(response: Response): Promise<{ providerCode?: string }> {
  try {
    const body = await response.json() as { error?: { status?: unknown; code?: unknown } };
    const status = typeof body?.error?.status === 'string' ? body.error.status : undefined;
    const code = typeof body?.error?.code === 'number' ? String(body.error.code) : undefined;
    return { providerCode: status || code };
  } catch {
    return {};
  }
}

export async function classifyWasteImage(
  input: WasteImageAnalysisInput,
  options: {
    apiKey?: string;
    model?: string;
    fetchImpl?: typeof fetch;
    retryDelayMs?: number;
    requestTimeoutMs?: number;
  } = {},
): Promise<WasteClassificationResult> {
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!allowed.has(input.mimeType)) {
    throw new WasteImageAnalysisError('UNSUPPORTED_IMAGE_TYPE', 'Choose a JPEG, PNG, or WEBP image.', 400);
  }
  const encoded = input.imageBase64.trim().replace(/^data:[^,]+,/, '');
  if (
    !encoded ||
    encoded.length > Math.ceil((5 * 1024 * 1024 * 4) / 3) + 4 ||
    encoded.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
  ) {
    throw new WasteImageAnalysisError('INVALID_IMAGE_DATA', 'The selected image could not be read. Upload it again.', 400);
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024 ||
      bytes.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) {
    throw new WasteImageAnalysisError('INVALID_IMAGE_DATA', 'The image must be a valid file smaller than 5 MB.', 400);
  }
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.length >= 12 && bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP';
  if (!((input.mimeType === 'image/png' && png) || (input.mimeType === 'image/jpeg' && jpeg) || (input.mimeType === 'image/webp' && webp))) {
    throw new WasteImageAnalysisError('IMAGE_CONTENT_MISMATCH', 'The image content does not match its file type.', 400);
  }

  const key = (options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!key || key.startsWith('MY_')) {
    throw new WasteImageAnalysisError('GEMINI_API_KEY_MISSING',
      'Photo analysis is ready to activate. Add GEMINI_API_KEY to the Render service Environment, then redeploy.', 503);
  }
  const model = (options.model ?? process.env.GEMINI_VISION_MODEL ?? 'gemini-3.8-flash').trim();
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(model)) {
    throw new WasteImageAnalysisError('GEMINI_MODEL_CONFIGURATION_INVALID',
      'The configured Gemini model name is invalid. Check GEMINI_VISION_MODEL in Render.', 503,
      { model: 'invalid', attempts: 0 });
  }

  const prompt = [
    'Inspect this waste item image and return a single JSON object only.',
    'category must be one of: ' + ALL_WASTE_CATEGORIES.join(', ') + '. Use Mixed or unknown when uncertain.',
    'confidence is a 0..1 model-generated visual certainty estimate for screening and comparison.',
    'description briefly explains visible evidence. visibleMaterials lists only clearly visible materials.',
    'materialBreakdown lists visible material types and their estimated percentages of visible surface, totaling 100. If this cannot be estimated, return []. Never infer hidden layers, chemical composition, or purity.',
    'alternatives contains up to three other allowed categories with confidence 0..1.',
    'For possible medical/sharps or hazardous items, state safe handling is required; never advise touching, opening, or testing.',
    'JSON shape: {"category":"Plastic","confidence":0.82,"description":"...","visibleMaterials":["plastic"],"materialBreakdown":[{"material":"plastic","percentage":100}],"alternatives":[]}',
  ].join('\n');

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response | null = null;
  let lastNetworkError: unknown = null;
  let attempts = 0;

  for (let attempt = 1; attempt <= GEMINI_MAX_ATTEMPTS; attempt++) {
    attempts = attempt;
    try {
      response = await fetchImpl(
        'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [
              { text: prompt },
              { inlineData: { mimeType: input.mimeType, data: bytes.toString('base64') } },
            ] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1, maxOutputTokens: 700 },
          }),
          signal: AbortSignal.timeout(options.requestTimeoutMs ?? 45_000),
        },
      );
      lastNetworkError = null;
    } catch (error) {
      lastNetworkError = error;
      if (attempt < GEMINI_MAX_ATTEMPTS) {
        await waitBeforeRetry(getGeminiRetryDelay(null, attempt, options.retryDelayMs));
        continue;
      }
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      const message = timedOut
        ? 'Gemini is taking longer than expected. The app retried the request; try the photo again shortly.'
        : 'The app could not connect to Gemini after retrying. Check the Gemini service status and try again.';
      throw new WasteImageAnalysisError(
        timedOut ? 'GEMINI_TIMEOUT' : 'GEMINI_NETWORK_ERROR',
        message,
        timedOut ? 504 : 502,
        { model, attempts },
      );
    }

    if (response.ok) break;

    if (GEMINI_RETRYABLE_STATUSES.has(response.status) && attempt < GEMINI_MAX_ATTEMPTS) {
      const delayMs = getGeminiRetryDelay(response, attempt, options.retryDelayMs);
      try {
        await response.body?.cancel();
      } catch {
        // The response body may already be closed by the upstream runtime.
      }
      await waitBeforeRetry(delayMs);
      continue;
    }

    const providerError = await readGeminiProviderError(response);
    const status = response.status;
    let code = 'GEMINI_UPSTREAM_ERROR';
    let message = 'Gemini returned an unexpected response. Check the service diagnostics before retrying.';
    if (status === 401 || status === 403) {
      code = 'GEMINI_AUTH_FAILED';
      message = 'Gemini did not authorize this request. Check the API key and Gemini API access for its Google project.';
    } else if (status === 404) {
      code = 'GEMINI_MODEL_UNAVAILABLE';
      message = 'The configured Gemini model is not available for this API request. Check GEMINI_VISION_MODEL in Render.';
    } else if (status === 400) {
      code = 'GEMINI_REQUEST_REJECTED';
      message = 'Gemini rejected the image-analysis request. Check the model configuration and request format.';
    } else if (status === 429) {
      code = 'GEMINI_RATE_LIMITED';
      message = 'Gemini request capacity or quota is currently exhausted. Check the project quota and retry later.';
    } else if (status === 503 || status === 500 || status === 502 || status === 504) {
      code = 'GEMINI_CAPACITY_UNAVAILABLE';
      message = 'Gemini is temporarily busy or unavailable. The app retried automatically; try the photo again shortly.';
    } else if (status === 408) {
      code = 'GEMINI_UPSTREAM_TIMEOUT';
      message = 'Gemini did not finish the analysis in time. Try the photo again.';
    }

    throw new WasteImageAnalysisError(code, message, status >= 500 || status === 429 ? 503 : 502, {
      model,
      attempts,
      providerStatus: status,
      providerCode: providerError.providerCode,
    });
  }

  if (!response || !response.ok) {
    const timedOut = lastNetworkError instanceof Error &&
      (lastNetworkError.name === 'TimeoutError' || lastNetworkError.name === 'AbortError');
    throw new WasteImageAnalysisError(
      timedOut ? 'GEMINI_TIMEOUT' : 'GEMINI_NETWORK_ERROR',
      timedOut ? 'Gemini is taking longer than expected. Try the photo again shortly.' : 'The app could not connect to Gemini.',
      timedOut ? 504 : 502,
      { model, attempts },
    );
  }

  const envelope = await response.json().catch(() => null) as any;
  const raw = envelope?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim();
  if (!raw) throw new WasteImageAnalysisError('AI_RESPONSE_EMPTY', 'The image analysis returned no result. Try a clearer photo.', 502, { model, attempts });
  const clean = raw.trim().replace(/^\`\`\`(?:json)?\s*/i, '').replace(/\s*\`\`\`$/, '');
  let result: any;
  try {
    result = JSON.parse(clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1));
  } catch {
    throw new WasteImageAnalysisError('AI_RESPONSE_INVALID', 'The image analysis response could not be interpreted. Retry with a clearer photo.', 502, { model, attempts });
  }
  const isCategory = (v: unknown): v is WasteCategory =>
    typeof v === 'string' && ALL_WASTE_CATEGORIES.includes(v as WasteCategory);
  const category: WasteCategory = isCategory(result.category) ? result.category : 'Mixed or unknown';
  const confidenceValue = Number(result.confidence);
  const confidence = Number.isFinite(confidenceValue) ? Math.min(1, Math.max(0, confidenceValue)) : 0.35;
  const visibleMaterials = Array.isArray(result.visibleMaterials)
    ? result.visibleMaterials.filter((v: unknown): v is string => typeof v === 'string').map((v: string) => v.slice(0,60)).slice(0,8)
    : [];
  const breakdown = Array.isArray(result.materialBreakdown)
    ? result.materialBreakdown.filter((v: any) => v && typeof v.material === 'string' && Number.isFinite(Number(v.percentage)))
        .map((v: any) => ({ material: v.material.slice(0,60), percentage: Math.min(100, Math.max(0, Math.round(Number(v.percentage)))) }))
        .filter((v: any) => v.material && v.percentage > 0).slice(0,8)
    : [];
  const total = breakdown.reduce((sum: number, item: {percentage:number}) => sum + item.percentage, 0);
  const materialBreakdown = total >= 95 && total <= 105 ? breakdown : [];
  const alternatives = Array.isArray(result.alternatives)
    ? result.alternatives.filter((v: any) => v && isCategory(v.category) && Number.isFinite(Number(v.confidence)) && v.category !== category)
        .slice(0,3).map((v: any) => ({ category: v.category, confidence: Math.min(1,Math.max(0,Number(v.confidence))) }))
    : [];
  return {
    category, confidence, provenance: 'INFERRED', isDemo: false, alternatives,
    message: 'AI-assisted estimate of visible surface composition. Laboratory analysis can confirm material-grade composition.',
    description: typeof result.description === 'string' ? result.description.slice(0,500) : '',
    visibleMaterials, materialBreakdown,
  };
}