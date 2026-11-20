export const SPEECH_RATES = [0.5, 0.75, 1, 1.25, 1.5] as const;
export const DEFAULT_SPEECH_RATE = 1;

// Display older saved rates using the closest current choice without rewriting
// immutable Drive snapshots or discarding the rest of the user's preferences.
export function normalizeSpeechRate(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SPEECH_RATE;
  return SPEECH_RATES.reduce<number>(
    (closest, rate) =>
      Math.abs(rate - value) < Math.abs(closest - value) ? rate : closest,
    DEFAULT_SPEECH_RATE,
  );
}
