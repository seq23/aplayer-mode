import { ApiError, plainError } from '../../api/errors';
import type {
  SaveNextActionRequest,
  SaveNextActionResponse,
  ThinkingToolKey,
} from '../../api/apmApi';

export interface ThinkingToolCardMeta {
  key: ThinkingToolKey;
  title: string;
  summary: string;
}

export const THINKING_TOOL_CARDS: ReadonlyArray<ThinkingToolCardMeta> = [
  {
    key: 'expert_panel',
    title: 'Expert Panel',
    summary: 'Strategy, Execution, and Stakeholder AI perspectives on one decision and its trade-off.',
  },
  {
    key: 'reverse_engineer_win',
    title: 'Reverse-Engineer a Win',
    summary: 'Separate observed steps from your hypothesis and pick one repeatable step for this week.',
  },
  {
    key: 'first_principles',
    title: 'First Principles',
    summary: 'Put outcome, known fact, and assumption in separate rows, then pick the smallest reversible test.',
  },
];

export const ACTION_MINUTE_CHOICES = [10, 25, 45, 60] as const;

export type SaveActionOutcome =
  | { kind: 'saved'; response: SaveNextActionResponse }
  | { kind: 'refused'; message: string };

/**
 * Saves one previewed next action. A lost response (status 0) is retried once with the
 * SAME requestId so the server returns the original row instead of creating a second one.
 * A second loss or 5xx throws and is never shown as saved.
 */
export async function saveNextActionOnce(
  body: SaveNextActionRequest,
  save: (body: SaveNextActionRequest) => Promise<SaveNextActionResponse>,
): Promise<SaveActionOutcome> {
  const attempt = async (): Promise<SaveActionOutcome> => {
    try {
      const response = await save(body);
      if (!response?.action?.id) throw new ApiError(502, { error: 'service_unavailable' });
      return { kind: 'saved', response };
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 400) {
        return { kind: 'refused', message: plainError(cause, 'Write one concrete physical step you can actually do.') };
      }
      throw cause;
    }
  };
  try {
    return await attempt();
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 0) return attempt();
    throw cause;
  }
}

/**
 * Synchronous in-flight guard so two taps in the same frame cannot dispatch two saves
 * even before React re-renders the disabled state.
 */
export function createSingleFlightGuard() {
  let active = false;
  return {
    get isRunning() {
      return active;
    },
    async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (active) return undefined;
      active = true;
      try {
        return await fn();
      } finally {
        active = false;
      }
    },
  };
}
