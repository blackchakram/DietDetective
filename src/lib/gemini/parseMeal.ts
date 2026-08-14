import { EncodingType, readAsStringAsync } from 'expo-file-system/legacy';

import { GEMINI_MODEL } from '../config';
import { formatUserHealthContext, getUser } from '../db';
import type { MealParseResult, PhotoKind } from '../types';
import {
  mealJsonSchema,
  mealParseSchema,
  normalizeParseResult,
  promptForKind,
} from './schema';

function getApiKey(): string {
  const key = process.env.EXPO_PUBLIC_GEMINI_API_KEY;
  if (!key || key === 'your_gemini_api_key_here') {
    throw new Error(
      'Missing EXPO_PUBLIC_GEMINI_API_KEY. Copy .env.example to .env and add your Google AI Studio key.'
    );
  }
  return key;
}

async function readImageAsBase64(uri: string): Promise<{
  data: string;
  mimeType: string;
}> {
  const data = await readAsStringAsync(uri, {
    encoding: EncodingType.Base64,
  });
  const lower = uri.toLowerCase();
  const mimeType = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
  return { data, mimeType };
}

type GeminiResponse = {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    groundingMetadata?: {
      groundingChunks?: { web?: { uri?: string } }[];
    };
  }[];
  error?: { message?: string };
};

/**
 * Call Gemini via REST so React Native does not depend on Node-oriented SDK transports.
 */
export async function parseMealPhoto(input: {
  photoUri: string;
  photoKind: PhotoKind;
}): Promise<{ result: MealParseResult; rawJson: string }> {
  const apiKey = getApiKey();
  const { data, mimeType } = await readImageAsBase64(input.photoUri);
  const useGrounding = input.photoKind === 'front_package';
  const user = await getUser();
  const healthCtx = formatUserHealthContext(user);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const promptParts = [
    promptForKind(input.photoKind),
    healthCtx
      ? `\n${healthCtx}\nUse this only to prefer relevant ingredient granularity (e.g. gluten for celiac context). Never diagnose or invent medical claims.`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const body: Record<string, unknown> = {
    contents: [
      {
        role: 'user',
        parts: [
          { text: promptParts },
          { inline_data: { mime_type: mimeType, data } },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: mealJsonSchema,
    },
  };

  if (useGrounding) {
    body.tools = [{ google_search: {} }];
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const payload = (await res.json()) as GeminiResponse;
  if (!res.ok) {
    throw new Error(payload.error?.message ?? `Gemini HTTP ${res.status}`);
  }

  const text =
    payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ??
    '{}';

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    throw new Error(`Gemini returned non-JSON: ${text.slice(0, 200)}`);
  }

  const validated = mealParseSchema.parse(parsedJson);

  const groundingSources: string[] = [];
  const chunks = payload.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      if (typeof uri === 'string') groundingSources.push(uri);
    }
  }

  const result = normalizeParseResult(
    validated,
    input.photoKind,
    groundingSources.length ? groundingSources : undefined
  );

  return { result, rawJson: text };
}
