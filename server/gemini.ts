import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_FALLBACK_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;

export function hasGeminiKey(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getGeminiClient(): GoogleGenAI {
  if (!hasGeminiKey()) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your API key in the Settings > Secrets panel.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
        timeout: 20000,
      },
    });
  }
  return cachedClient;
}

function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
}

async function withRetry<T>(fn: (model: string) => Promise<T>, maxRetries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(GEMINI_MODEL);
    } catch (err: unknown) {
      lastError = err;
      if (isQuotaError(err)) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('INTERNAL') ||
        msg.includes('ETIMEDOUT') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastError;
}

export async function generateText(params: {
  systemInstruction: string;
  input: string;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}): Promise<string> {
  const ai = getGeminiClient();
  const interaction = await withRetry((model) =>
    ai.interactions.create({
      model,
      input: params.input,
      system_instruction: params.systemInstruction,
      generation_config: params.thinkingLevel
        ? { thinking_level: params.thinkingLevel }
        : undefined,
      store: false,
    })
  );
  return (interaction.output_text ?? '').trim();
}

export async function generateJson<T>(params: {
  systemInstruction: string;
  input: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
}): Promise<T> {
  const ai = getGeminiClient();
  const interaction = await withRetry((model) =>
    ai.interactions.create({
      model,
      input: params.input,
      system_instruction: params.systemInstruction,
      generation_config: params.thinkingLevel
        ? { thinking_level: params.thinkingLevel }
        : undefined,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: params.schema,
      },
      store: false,
    })
  );
  const raw = (interaction.output_text ?? '').trim();
  if (!raw) {
    throw new Error('Empty JSON response returned from model');
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    return JSON.parse(cleaned) as T;
  }
}

export function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return 'Gemini API key error. Please check your key in the Settings > Secrets panel.';
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return 'Gemini API quota reached. Check your billing-enabled API key in Settings > Secrets.';
  }
  return msg;
}
