export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

const RETIRED_MODELS = new Set(['gemini-2.5-flash', 'models/gemini-2.5-flash']);

export function normalizeModel(value, defaultValue = '') {
  const model = String(value || defaultValue).trim();
  return RETIRED_MODELS.has(model) ? DEFAULT_MODEL : model;
}
