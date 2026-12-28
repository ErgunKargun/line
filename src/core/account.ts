import { z } from 'zod';
import type { MessageKey } from './i18n';

const ACCOUNT_ERRORS = ['offline', 'no_permission', 'cancelled', 'signed_out', 'plan_required', 'notebook_full', 'newer_format', 'payment_down', 'server_down'] as const;
export const accountError = z.enum(ACCOUNT_ERRORS);
export type AccountErrorCode = z.infer<typeof accountError>;

/** What a membership allows. A server or a stored account from before memberships leaves these out. */
export const membership = {
  plan: z.enum(['sync', 'summary']).nullable().default(null),
  summariesLeft: z.object({ today: z.number(), month: z.number() }).nullable().default(null),
};

/** The message for a failed account request; `error` is what `send` threw. */
export function accountProblem(error: unknown): MessageKey {
  const { data } = accountError.safeParse(error instanceof Error ? error.message : null);
  return data ? `account_err_${data}` : 'action_failed';
}
