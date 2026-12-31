import { GoogleGenAI } from '@google/genai';

export const ALLOWED_GEMINI_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-argon',
  'gemini-4-carbon',
] as const;

export type SupportedGeminiModel = (typeof ALLOWED_GEMINI_MODELS)[number];

const DEFAULT_MODEL: SupportedGeminiModel = 'gemini-helium';

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-2.0-flash-thinking',
]);

export function resolveConfiguredGeminiModel(requested?: string | null): {
  model: SupportedGeminiModel;
  wasFallback: boolean;
} {
  const raw = (requested ?? process.env.GEMINI_MODEL ?? '').trim().toLowerCase();
  if (!raw) return { model: DEFAULT_MODEL, wasFallback: false };
  if (DEPRECATED_MODELS.has(raw)) {
    return { model: DEFAULT_MODEL, wasFallback: true };
  }
  if ((ALLOWED_GEMINI_MODELS as readonly string[]).includes(raw)) {
    return { model: raw as SupportedGeminiModel, wasFallback: false };
  }
  return { model: DEFAULT_MODEL, wasFallback: true };
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (cachedClient && cachedKey === apiKey) return cachedClient;
  cachedKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedClient;
}

export interface GeminiErrorInfo {
  status: number;
  code: string;
  message: string;
}

export function classifyGeminiError(err: unknown): GeminiErrorInfo {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini API error');
  const lower = raw.toLowerCase();

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return {
      status: 504,
      code: 'GEMINI_TIMEOUT',
      message: 'The AI request timed out. Please try again.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'GEMINI_RATE_LIMITED',
      message: 'AI rate limit or quota reached. Please wait briefly or check your billing tier.',
    };
  }
  if (
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      code: 'GEMINI_AUTH_ERROR',
      message: 'Gemini API key is invalid or unauthorized. Verify GEMINI_API_KEY in server secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      code: 'GEMINI_MODEL_NOT_FOUND',
      message: 'Configured Gemini model was not found. Select a supported model (default: gemini-helium).',
    };
  }
  return {
    status: 502,
    code: 'GEMINI_UPSTREAM_ERROR',
    message: raw || 'Unable to generate an AI response right now.',
  };
}

export interface GeminiGenerateOptions {
  prompt: string;
  systemInstruction?: string;
  model?: string | null;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  timeoutMs?: number;
  retries?: number;
}

export interface GeminiGenerateResult {
  text: string;
  model: SupportedGeminiModel;
  modelFallbackApplied: boolean;
}

/**
 * Generates text using @google/genai Interactions API (ai.interactions.create).
 * Never returns fabricated/simulated answers when the API key is missing or upstream fails.
 */
export async function generateGeminiResponse(
  options: GeminiGenerateOptions
): Promise<GeminiGenerateResult> {
  const ai = getGeminiClient();
  if (!ai) {
    const missingErr = new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in server secrets.'
    ) as Error & { statusCode?: number; code?: string };
    missingErr.statusCode = 503;
    missingErr.code = 'GEMINI_NOT_CONFIGURED';
    throw missingErr;
  }

  const prompt = (options.prompt ?? '').trim();
  if (!prompt || prompt.length > 8000) {
    const badErr = new Error('Prompt must be between 1 and 8000 characters.') as Error & {
      statusCode?: number;
      code?: string;
    };
    badErr.statusCode = 400;
    badErr.code = 'INVALID_PROMPT';
    throw badErr;
  }

  const { model, wasFallback } = resolveConfiguredGeminiModel(options.model);
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 25_000, 3_000), 60_000);
  const maxRetries = Math.min(Math.max(options.retries ?? 1, 0), 2);

  // Build stateless multi-turn input when prior history is supplied
  const safeHistory = Array.isArray(options.history)
    ? options.history
        .filter((t) => t && (t.role === 'user' || t.role === 'model') && typeof t.text === 'string' && t.text.trim())
        .slice(-12)
    : [];

  const input: any =
    safeHistory.length > 0
      ? [
          ...safeHistory.map((turn) =>
            turn.role === 'user'
              ? { type: 'user_input', content: [{ type: 'text', text: turn.text.trim().slice(0, 4000) }] }
              : { type: 'model_output', content: [{ type: 'text', text: turn.text.trim().slice(0, 4000) }] }
          ),
          { type: 'user_input', content: [{ type: 'text', text: prompt }] },
        ]
      : prompt;

  let lastError: unknown = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const interaction = await Promise.race([
        ai.interactions.create({
          model,
          input,
          ...(options.systemInstruction ? { system_instruction: options.systemInstruction } : {}),
          store: false,
        }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener(
            'abort',
            () => reject(new Error('Gemini request timeout')),
            { once: true }
          );
        }),
      ]);
      const text = (interaction.output_text ?? '').trim();
      if (!text) {
        throw new Error('Gemini returned an empty response.');
      }
      return {
        text,
        model,
        modelFallbackApplied: wasFallback,
      };
    } catch (err) {
      lastError = err;
      const info = classifyGeminiError(err);
      const retryable = info.status === 429 || info.status === 502 || info.status === 504;
      if (!retryable || attempt >= maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error('Gemini request failed.');
}
