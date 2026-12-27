// The real call screen, rendered alone for call-layout.mjs. `window.__case` picks the state.
import { createRoot } from 'react-dom/client';
import { CallScreen } from '../../src/components/coach/LiveCallSession';
import { ThemeProvider } from '../../src/theme';
import { typeScale } from '../../src/theme/tokens';
import { videoFallbackLine } from '../../src/media/avatarSession';

const { state, textScale } = window.__case;

// The web build ignores the phone's text size, so each type style grows by the same rule the phone
// uses: the chosen scale, held at that style's own cap (tokens.ts maxScale).
for (const style of Object.values(typeScale)) {
  const k = Math.min(textScale, style.maxScale);
  style.size *= k;
  style.line *= k;
}

const persona = { personaId: 'cindy_mercer', displayName: 'Cindy Mercer' };
const base = { phase: 'live', mode: 'voice', maxSeconds: 600, muted: false, coachSpeaking: false };
const views = {
  connecting: { ...base, phase: 'connecting' },
  speaking: { ...base, coachSpeaking: true },
  muted: { ...base, muted: true },
  fallback: { ...base },
  video: { ...base, mode: 'video', videoUrl: 'https://video.invalid/room' },
};
const nothing = () => undefined;

createRoot(document.getElementById('root')).render(
  <ThemeProvider>
    <CallScreen
      persona={persona}
      view={views[state]}
      elapsedSeconds={1}
      visible
      fallbackLine={state === 'fallback' ? videoFallbackLine('live_video_capacity', persona.displayName) : null}
      onMute={nothing}
      onEnd={nothing}
      onUrgentHelp={nothing}
      onVideoFailed={nothing}
    />
  </ThemeProvider>,
);
