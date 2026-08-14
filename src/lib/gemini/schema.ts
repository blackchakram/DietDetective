import { z } from 'zod';

import { DEFAULT_CONFIDENCE } from '../config';
import type { MealParseResult, PhotoKind } from '../types';

export const mealParseSchema = z.object({
  productName: z.string().nullable().optional(),
  brand: z.string().nullable().optional(),
  ingredients: z
    .array(
      z.object({
        displayName: z.string(),
        canonicalName: z.string(),
        confidence: z.number().min(0).max(1),
        source: z.enum(['ocr', 'grounded_label', 'estimated']),
        category: z.string().nullable().optional(),
      })
    )
    .default([]),
  parseConfidence: z.number().min(0).max(1).optional(),
  notes: z.string().nullable().optional(),
  groundingSources: z.array(z.string()).optional(),
});

export type MealParseSchema = z.infer<typeof mealParseSchema>;

/** JSON Schema for Gemini structured output (subset Gemini accepts). */
export const mealJsonSchema = {
  type: 'object',
  properties: {
    productName: { type: 'string', nullable: true },
    brand: { type: 'string', nullable: true },
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          displayName: { type: 'string' },
          canonicalName: {
            type: 'string',
            description: 'Lowercase singular canonical ingredient name',
          },
          confidence: { type: 'number' },
          source: {
            type: 'string',
            enum: ['ocr', 'grounded_label', 'estimated'],
          },
          category: {
            type: 'string',
            nullable: true,
            description:
              'Optional food category e.g. nightshade, gluten, dairy, alcohol',
          },
        },
        required: ['displayName', 'canonicalName', 'confidence', 'source'],
      },
    },
    parseConfidence: { type: 'number' },
    notes: { type: 'string', nullable: true },
  },
  required: ['ingredients', 'parseConfidence'],
} as const;

export function defaultConfidenceForKind(kind: PhotoKind): number {
  return DEFAULT_CONFIDENCE[kind];
}

export function normalizeParseResult(
  raw: MealParseSchema,
  kind: PhotoKind,
  groundingSources?: string[]
): MealParseResult {
  const floor = defaultConfidenceForKind(kind);
  const forced =
    kind === 'restaurant_meal'
      ? Math.min(raw.parseConfidence ?? floor, floor)
      : (raw.parseConfidence ?? floor);

  return {
    productName: raw.productName ?? null,
    brand: raw.brand ?? null,
    ingredients: (raw.ingredients ?? []).map((i) => ({
      displayName: i.displayName,
      canonicalName: i.canonicalName,
      confidence:
        kind === 'restaurant_meal'
          ? Math.min(i.confidence, floor)
          : i.confidence,
      source:
        kind === 'ingredient_panel'
          ? 'ocr'
          : kind === 'front_package'
            ? 'grounded_label'
            : 'estimated',
      category: i.category ?? null,
    })),
    parseConfidence: forced,
    groundingSources: groundingSources ?? raw.groundingSources,
    notes: raw.notes ?? null,
  };
}

export function promptForKind(kind: PhotoKind): string {
  switch (kind) {
    case 'ingredient_panel':
      return `You are extracting a packaged-food ingredient list via OCR.
Transcribe ingredients from the label photo. Prefer exact printed names.
Set source to "ocr". Set parseConfidence near 0.95 if the print is clear.
Return canonicalName as lowercase singular forms (tomato not tomatoes).
Do not invent medical claims.`;
    case 'front_package':
      return `You are identifying a packaged food from its front-of-package branding.
Detect brand and product name. Use Google Search grounding when available to look up the current official ingredient list for that product.
Set source to "grounded_label". Set parseConfidence near 0.85 when grounded.
canonicalName must be lowercase singular. Do not invent medical claims.`;
    case 'restaurant_meal':
      return `You are estimating ingredients from a restaurant or plated meal photo.
This is uncertain — set source to "estimated" and keep parseConfidence at or below 0.60.
List likely major ingredients only. Do not invent medical claims.`;
  }
}
