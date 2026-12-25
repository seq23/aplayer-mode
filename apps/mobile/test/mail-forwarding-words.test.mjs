// Forwarding email to APM: the screen and the privacy page must say the same thing, because the
// member agrees to these words before any forwarded mail is read (safety text, pinned line by line).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFile(fileURLToPath(new URL(`../../../${rel}`, import.meta.url)), 'utf8');

test('the privacy page carries every line the member agrees to, and no longer says it is not on', async () => {
  const shared = await read('packages/planning/src/mailForwarding.ts');
  const lines = [...shared.split('return [')[1].split('];')[0].matchAll(/^\s*['`](.+)['`],$/gm)]
    .map((match) => match[1].replace('${mailbox}', 'the email address you sign in with'));
  assert.equal(lines.length, 8);
  const page = await read('apps/mobile/public/privacy/index.html');
  for (const line of lines) assert.ok(page.includes(`<li>${line}</li>`), `privacy page is missing: ${line}`);
  const section = page.match(/<p><strong>Forwarding an email to APM\.<\/strong>[^\n]*/)?.[0];
  assert.ok(section, 'the privacy page has the forwarding section');
  assert.doesNotMatch(section, /not switched on|switched off/i);
  const how = await read('apps/mobile/app/settings/privacy/how-ai-works.tsx');
  assert.match(how, /title="Forwarded email" detail="An email you choose to forward/);
});

test('the screen shows those same lines before the agree button, and sends the version it showed', async () => {
  const screen = await read('apps/mobile/app/settings/privacy/forwarding.tsx');
  assert.match(screen, /const words = mailForwardingConsentLines\(mailbox\);/);
  assert.match(screen, /\{words\.map\(\(line\) => <Body key=\{line\}>\{line\}<\/Body>\)\}\s*<Button label=\{MAIL_FORWARDING_CONSENT_BUTTON\}/);
  assert.match(screen, /turnOn\('agree', \{ consentVersion: MAIL_FORWARDING_CONSENT_VERSION \}\)/);
});

test('the screen has a header title, and the private address is shown whole, not in a one-line box', async () => {
  const layout = await read('apps/mobile/app/_layout.tsx');
  assert.match(layout, /name="settings\/privacy\/forwarding" options=\{\{ title: 'Forwarded email' \}\}/);
  const screen = await read('apps/mobile/app/settings/privacy/forwarding.tsx');
  assert.match(screen, /<Body strong>\{state\.address\}<\/Body>/);
  assert.doesNotMatch(screen, /TextField/);
});

test('the privacy centre offers the row on web only, and only when the server says so', async () => {
  const index = await read('apps/mobile/app/settings/privacy/index.tsx');
  assert.match(index, /if \(Platform\.OS !== 'web'\) return;/);
  assert.match(index, /setShown\(state\.available \|\| state\.on\)\)\.catch\(\(\) => setShown\(false\)\)/);
  assert.match(index, /if \(!shown\) return null;/);
});

test('something left out of a forwarded email is told on Radar and on the forwarding screen', async () => {
  const radar = await read('apps/mobile/app/(tabs)/radar.tsx');
  assert.match(radar, /<ForwardedHeldBack \/>/);
  const screen = await read('apps/mobile/app/settings/privacy/forwarding.tsx');
  assert.match(screen, /\{state\?\.on \? <HeldBackNotice count=\{state\.heldBackLast7Days\} \/> : null\}/);
  const notice = await read('apps/mobile/src/components/HeldBackNotice.tsx');
  assert.match(notice, /setCount\(state\.on \? state\.heldBackLast7Days : 0\)/);
  assert.match(notice, /APM left out 1 item it found in your forwarded email in the last 7 days\./);
});
