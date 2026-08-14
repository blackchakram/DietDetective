import type { MealParseResult, ParsedIngredient, PhotoKind } from './types';

export type FoodLogDraft = {
  source: 'box' | 'label' | 'manual' | 'previous_meal' | 'previous_ingredient';
  photoKind: PhotoKind;
  photoUri: string | null;
  parse: MealParseResult;
  rawJson: string;
  awaitingConfirm: boolean;
};

let draft: FoodLogDraft | null = null;
const listeners = new Set<() => void>();

export function getFoodLogDraft(): FoodLogDraft | null {
  return draft;
}

export function setFoodLogDraft(next: FoodLogDraft | null): void {
  draft = next;
  listeners.forEach((l) => l());
}

export function clearFoodLogDraft(): void {
  setFoodLogDraft(null);
}

export function subscribeFoodLogDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function draftFromParse(input: {
  source: FoodLogDraft['source'];
  photoKind: PhotoKind;
  photoUri: string | null;
  parse: MealParseResult;
  rawJson: string;
  awaitingConfirm?: boolean;
}): FoodLogDraft {
  return {
    source: input.source,
    photoKind: input.photoKind,
    photoUri: input.photoUri,
    parse: input.parse,
    rawJson: input.rawJson,
    awaitingConfirm: input.awaitingConfirm ?? true,
  };
}

export function draftFromManualIngredients(
  ingredients: ParsedIngredient[]
): FoodLogDraft {
  const parse: MealParseResult = {
    productName: null,
    brand: null,
    parseConfidence: 1,
    ingredients,
    notes: 'Manual ingredient entry',
  };
  return {
    source: 'manual',
    photoKind: 'restaurant_meal',
    photoUri: null,
    parse,
    rawJson: JSON.stringify(parse),
    awaitingConfirm: true,
  };
}
