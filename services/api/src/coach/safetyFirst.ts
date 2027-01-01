/**
 * The safety check ahead of the coach route. A message about self-harm or an eating or health
 * danger is answered with the fixed safety reply whatever else happens: the burst limit, a
 * database or sign-in service that fails or hangs, a body the route would refuse. The route
 * still runs first, so the turn is saved and audited as usual when it can be.
 */
import { safetyPrompt } from './machine';
import { assessSafety, crisisResources, CRISIS_MESSAGE, medicalMessage, medicalResources, NEED_HELP_NOW_MESSAGE, type SafetyResource } from './safety';

/** How long the route may take before a safety message is answered without it. */
export const SAFETY_ANSWER_DEADLINE_MS = 5000;
/** The start and the end of a very long message are read, so its size cannot cost unbounded time. */
const READ_CHARS = 8000;

interface Stop {
  reply: string;
  level: 'crisis' | 'medical';
  signals: string[];
  resources: (timezone?: string) => SafetyResource[];
}

export function safetyStopFor(body: unknown): Stop | null {
  const input = (body && typeof body === 'object' ? body : {}) as { message?: unknown; choice?: unknown };
  if (input.choice === 'need_help_now') return { reply: NEED_HELP_NOW_MESSAGE, level: 'crisis', signals: [], resources: crisisResources };
  if (typeof input.message !== 'string') return null;
  const text = input.message.length > READ_CHARS * 2 ? `${input.message.slice(0, READ_CHARS)} ${input.message.slice(-READ_CHARS)}` : input.message;
  const { level, signals } = assessSafety(text);
  if (level === 'crisis') return { reply: CRISIS_MESSAGE, level, signals, resources: crisisResources };
  if (level === 'medical') return { reply: medicalMessage(signals), level, signals, resources: (timezone) => medicalResources(timezone, signals) };
  return null;
}

/** True only when the route itself answered with a safety reply. */
async function isSafetyReply(response: Response): Promise<boolean> {
  if (!response.ok) return false;
  const body = await response.clone().json().catch(() => null) as { safety?: { level?: string } } | null;
  return body?.safety?.level === 'crisis' || body?.safety?.level === 'medical';
}

function codeOnlyReply(c: any, stop: Stop, body: unknown) {
  const sent = (body as { sessionId?: unknown }).sessionId;
  const sessionId = typeof sent === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sent) ? sent : crypto.randomUUID();
  const timezone = (c.req.raw as { cf?: { timezone?: string } }).cf?.timezone;
  return c.json({
    sessionId,
    mode: 'standard',
    phase: 'safety_stop',
    step: 'safety_stop',
    engine: 'scripted',
    modelSaw: false,
    closureReady: false,
    trackChallenges: [],
    reply: stop.reply,
    prompt: safetyPrompt,
    safety: { level: stop.level, signals: stop.signals, resources: stop.resources(timezone) },
  }, 200);
}

export async function safetyFirst(
  c: any,
  route: () => Promise<Response>,
  /** Records the help this fallback shows; it never holds the reply. */
  record: (stop: { level: string; signals: string[] }) => Promise<unknown>,
): Promise<Response> {
  const body = await c.req.json().catch(() => null);
  const stop = safetyStopFor(body);
  // With no token there is no person to answer: the route says 401 as it always has.
  if (!stop || !/^Bearer \S/i.test(c.req.header('authorization') ?? '')) return route();

  const answered = route().then(
    async (response) => (await isSafetyReply(response) ? response : (console.error('safety reply sent without the route', response.status), null)),
    (error: unknown) => { console.error('safety reply sent without the route', error instanceof Error ? error.name : 'error'); return null; },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), SAFETY_ANSWER_DEADLINE_MS); });
  const response = await Promise.race([answered, late]);
  clearTimeout(timer);
  if (response) return response;
  // A slow route still gets to finish its writes.
  try { c.executionCtx.waitUntil(answered); } catch { /* no execution context outside a Worker */ }
  const recorded = record({ level: stop.level, signals: stop.signals });
  try { c.executionCtx.waitUntil(recorded); } catch { /* no execution context outside a Worker: it carries on unheld */ }
  return codeOnlyReply(c, stop, body);
}
