import type { Grade, ReviewState, Word } from './types';

const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

/** Days until the next review after each consecutive success. Kept as a table so it can be explained in the UI. */
export const LADDER_DAYS = [1, 3, 7, 16, 35, 90] as const;
export const AGAIN_DELAY = 10 * MINUTE;

export const newReview = (): ReviewState => ({ step: 0, dueAt: null, lastAt: null, reps: 0, lapses: 0 });

/**
 * good  → climb one rung and wait that rung's days
 * hard  → stay on the rung and wait half of it (at least a day)
 * again → back to the bottom, ask again in ten minutes
 */
export function schedule(state: ReviewState, grade: Grade, now: number): ReviewState {
  const base = { ...state, lastAt: now, reps: state.reps + 1 };
  if (grade === 'again') return { ...base, step: 0, dueAt: now + AGAIN_DELAY, lapses: state.lapses + 1 };
  if (grade === 'hard') {
    const days = LADDER_DAYS[Math.max(0, state.step - 1)]!;
    return { ...base, dueAt: now + Math.max(1, Math.ceil(days / 2)) * DAY };
  }
  const step = Math.min(state.step + 1, LADDER_DAYS.length);
  return { ...base, step, dueAt: now + LADDER_DAYS[step - 1]! * DAY };
}

export type LearningStatus = 'new' | 'learning' | 'learned';

export function learningStatus(review: ReviewState): LearningStatus {
  if (review.reps === 0) return 'new';
  return review.step >= 4 ? 'learned' : 'learning';
}

export function isDue(word: Word, now: number): boolean {
  return word.review.dueAt !== null && word.review.dueAt <= now;
}
