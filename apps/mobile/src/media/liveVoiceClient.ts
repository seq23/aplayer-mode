// Layer 4 live real-time voice client helper (docs/39 §4).
// Connects to the short-lived signed ElevenLabs Conversational AI WebSocket URL
// returned by POST /v1/apm/coach/live/start (through media/avatarSession.ts).

export interface LiveVoiceConnection {
  sendTextTurn: (text: string) => void;
  setMuted: (muted: boolean) => void;
  close: () => void;
}

export interface LiveVoiceHandlers {
  onOpen?: () => void;
  onCoachTranscript?: (text: string) => void;
  onUserTranscript?: (text: string) => void;
  onError?: () => void;
  onClose?: () => void;
}

/** The first frame of a call: session variables only, never a prompt override. */
export function liveVoiceInitiationFrame(dynamicVariables: Record<string, string>) {
  return { type: 'conversation_initiation_client_data', dynamic_variables: { ...dynamicVariables } };
}

/** Formats remaining monthly live voice seconds for calm UI display. */
export function formatRemainingMinutes(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  if (mins === 0 && safe > 0) return 'Under 1 min left this month';
  return `${mins} min left this month`;
}

/** Formats an elapsed or remaining call timer as MM:SS. */
export function formatCallClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Opens a signed ElevenLabs Conversational AI WebSocket session. The per-call context (safety
 * stop included) goes in as the agent's `session_context` variable: the agents refuse a prompt
 * override, so sending one would end the call at the first frame.
 */
export function connectLiveVoiceSocket(
  signedUrl: string,
  dynamicVariables: Record<string, string>,
  handlers: LiveVoiceHandlers,
): LiveVoiceConnection | null {
  if (!/^wss:\/\//.test(signedUrl) || typeof WebSocket === 'undefined') return null;

  let muted = false;
  const socket = new WebSocket(signedUrl);

  socket.onopen = () => {
    try {
      socket.send(JSON.stringify(liveVoiceInitiationFrame(dynamicVariables)));
    } catch {
      handlers.onError?.();
    }
    handlers.onOpen?.();
  };

  socket.onmessage = (event) => {
    if (typeof event.data !== 'string') return;
    try {
      const msg = JSON.parse(event.data) as Record<string, unknown>;
      if (msg.type === 'ping' && typeof msg.ping_event === 'object' && msg.ping_event !== null) {
        const eventId = (msg.ping_event as { event_id?: unknown }).event_id;
        socket.send(JSON.stringify({ type: 'pong', event_id: eventId }));
        return;
      }
      if (msg.type === 'agent_response' && typeof msg.agent_response_event === 'object' && msg.agent_response_event !== null) {
        const text = (msg.agent_response_event as { agent_response?: unknown }).agent_response;
        if (typeof text === 'string' && text.trim()) handlers.onCoachTranscript?.(text.trim());
      }
      if (msg.type === 'user_transcript' && typeof msg.user_transcription_event === 'object' && msg.user_transcription_event !== null) {
        const text = (msg.user_transcription_event as { user_transcript?: unknown }).user_transcript;
        if (typeof text === 'string' && text.trim()) handlers.onUserTranscript?.(text.trim());
      }
    } catch {
      // Ignore unrecognized frames.
    }
  };

  socket.onerror = () => {
    handlers.onError?.();
  };

  socket.onclose = () => {
    handlers.onClose?.();
  };

  return {
    sendTextTurn: (text: string) => {
      if (muted || socket.readyState !== WebSocket.OPEN) return;
      try {
        socket.send(JSON.stringify({ type: 'user_message', text }));
      } catch {
        // Ignore send errors on closing socket.
      }
    },
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
    },
    close: () => {
      try {
        if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
          socket.close();
        }
      } catch {
        // Already closed.
      }
    },
  };
}
