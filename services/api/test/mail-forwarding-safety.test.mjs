import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

// The safety stop of Gmail by forwarding (docs/42): codes, resets, alerts and sign-in links are
// dropped before storage and before any model. Only invented mail on example.com.
const bundle = await build({ entryPoints: [new URL('../src/mailForwardingSafety.ts', import.meta.url).pathname], bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error' });
const { sensitiveReason } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const DROPPED = {
  code: ['Your verification code is 481920', 'Enter this code to continue', 'Here is your code\n\n  481 920\n'],
  reset: ['Click the button to reset your password'],
  alert: ['New sign-in to your account. If this wasn’t you, act now.'],
  link: ['Use this link to sign in to Example', 'Open https://example.com/auth/callback?token=abc123def456ghi789jkl012 to continue', 'veri\u200bfy your email'],
  other_language: ['Tu código de verificación es 4821', 'Restablece tu contraseña aquí', 'Réinitialisez votre mot de passe', 'Ihr Sicherheitscode lautet 4821'],
};

test('sign-in codes, resets, alerts and magic links are dropped, in more than one language', () => {
  for (const [reason, samples] of Object.entries(DROPPED)) {
    for (const sample of samples) assert.equal(sensitiveReason(['Fwd: note', sample]), reason, sample);
  }
});

test('an ordinary ask, receipt or document link is read, not dropped', () => {
  for (const sample of [
    'Can you send the signed proposal by Friday?',
    'Your Streamly plan goes from $10 to $14 on November 30.',
    'The draft is at https://docs.example.com/d/proposal-2026-final-version for your review.',
    '¿Puedes enviar la propuesta firmada antes del viernes?',
    'Order 481920 ships next week.',
  ]) assert.equal(sensitiveReason(['Fwd: note', sample]), null, sample);
});

test('a crafted mail near the size limit is judged quickly, not by rescanning it', () => {
  const cases = {
    'blank lines': ['the code', '\n'.repeat(80_000), 'x'],
    'blank space': ['the code', `1${' \n\t'.repeat(40_000)}x`],
    'one very long link': [`https://example.com/login/${'a'.repeat(80_000)}`],
    'many long links': [`https://example.com/login/${'a'.repeat(1_900)} `.repeat(400)],
    'one very long token-shaped value': ['-eyJ'.repeat(100_000)],
    'many long token-shaped values': [`${'-eyJ'.repeat(512)} `.repeat(510)],
  };
  for (const [name, parts] of Object.entries(cases)) {
    const started = performance.now();
    sensitiveReason(parts);
    // Each takes well under a second; the margin is for a slow, busy machine.
    assert.ok(performance.now() - started < 2_000, `${name} took ${Math.round(performance.now() - started)} ms`);
  }
});

test('a sign-in link too long to read whole is dropped, a long ordinary link is not', () => {
  assert.equal(sensitiveReason([`https://example.com/login/${'a'.repeat(3_000)}`]), 'link');
  assert.equal(sensitiveReason([`https://docs.example.com/d/${'a'.repeat(3_000)}`]), null);
});
