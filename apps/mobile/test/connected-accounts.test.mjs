// Connected accounts (0065; owner decision 7 Oct 2026): what the app SAYS about the
// one-calendar / one-inbox limit. The database enforces it; the app must never show a button
// that would fail, must name Autopilot from PLAN_PRICES, and must say plainly what a paused
// account means. Today names the source account only when more than one is connected.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appDir = fileURLToPath(new URL('../', import.meta.url));
let outDir; let accounts; let policy;

test.before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'apm-accounts-'));
  await build({ entryPoints: { accounts: join(appDir, 'src/integrations/accounts.ts'), policy: join(appDir, '../../packages/policy/src/index.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
  accounts = await import(pathToFileURL(join(outDir, 'accounts.js')).href);
  policy = await import(pathToFileURL(join(outDir, 'policy.js')).href);
});
test.after(async () => { if (outDir) await rm(outDir, { recursive: true, force: true }); });

const conn = (id, kind, extra = {}) => ({ id, userId: 'u', provider: 'google', kind, status: 'connected', scopes: [], ...extra });
const plan = (p, status = 'active') => ({ userId: 'u', plan: p, status });

test('"Add another account" is a button on Autopilot and an upgrade note naming Autopilot everywhere else', () => {
  const one = [conn('w', 'calendar', { isPrimary: true, label: 'Work' })];
  assert.deepEqual(accounts.addAnotherAccount(plan('autopilot'), one, 'calendar'), { allowed: true });
  assert.deepEqual(accounts.addAnotherAccount(plan('autopilot', 'trialing'), one, 'calendar'), { allowed: true });
  for (const p of ['beta', 'chief_of_staff', 'life_os']) {
    const result = accounts.addAnotherAccount(plan(p), one, 'calendar');
    assert.equal(result.allowed, false, p);
    assert.ok(result.upgradeNote.includes(policy.PLAN_PRICES.autopilot.displayName), 'names Autopilot from PLAN_PRICES');
    assert.match(result.upgradeNote, /one calendar/);
  }
  assert.equal(accounts.addAnotherAccount(plan('autopilot', 'expired'), one, 'calendar').allowed, false, 'a lapsed Autopilot is one account');
  // The first account of a kind (and the other kind) is always allowed.
  assert.deepEqual(accounts.addAnotherAccount(plan('life_os'), one, 'email'), { allowed: true });
  assert.deepEqual(accounts.addAnotherAccount(plan('chief_of_staff'), [], 'calendar'), { allowed: true });
});

test('a paused account says what it means and how to get it back, in plain words', () => {
  const paused = conn('p', 'email', { pausedAt: '2026-10-07T00:00:00Z', pausedReason: 'plan', label: 'Personal' });
  const note = accounts.pausedNote(paused, plan('life_os'));
  assert.match(note, /^Paused: your plan includes one inbox/);
  assert.match(note, /Nothing was deleted/);
  assert.ok(note.includes(`Upgrade to ${policy.PLAN_PRICES.autopilot.displayName}`));
  assert.match(accounts.pausedNote(paused, plan('autopilot')), /Reactivate it/);
  assert.equal(accounts.pausedNote(conn('x', 'email'), plan('life_os')), undefined);
});

test('Today names the source account only when more than one is connected', () => {
  const work = conn('w', 'calendar', { isPrimary: true, label: 'Work' });
  const personal = conn('p', 'calendar', { accountLabel: 'me@home.example' });
  assert.equal(accounts.sourceAccountLabel([work], 'calendar', ['w']), undefined);
  assert.equal(accounts.sourceAccountLabel([work, personal], 'calendar', ['p']), 'me@home.example');
  assert.equal(accounts.sourceAccountLabel([work, personal], 'calendar', ['w', 'p']), 'Work + me@home.example');
  assert.equal(accounts.sourceAccountLabel([work, conn('d', 'calendar', { status: 'disconnected' })], 'calendar', ['w']), undefined);
});

test('the connections screen lists accounts with labels, a primary picker and Add another account, never a dead button', async () => {
  const src = await readFile(join(appDir, 'app/settings/privacy/connections.tsx'), 'utf8');
  for (const needle of ['accountsOfKind(', 'addAnotherAccount(', 'add.upgradeNote', "'Add another account'", 'setPrimaryConnection(', 'Make this my primary', 'setConnectionLabel(', 'disconnectConnection(', 'pausedNote(']) {
    assert.ok(src.includes(needle), `connections screen uses ${needle}`);
  }
  // Disconnect is offered for every account, paused or not, on every plan.
  assert.match(src, /label=\{busy === `disconnect:\$\{account\.id\}` \? 'Disconnecting…' : 'Disconnect'\}/);
  assert.ok(!/Autopilot \(\$/.test(src) && !/'Autopilot'/.test(src), 'the plan name comes from PLAN_PRICES, never typed by hand');
});

test('the empty-state heading reads "Connect a calendar" and "Connect an inbox"', () => {
  assert.equal(accounts.connectHeading('calendar'), 'Connect a calendar');
  assert.equal(accounts.connectHeading('email'), 'Connect an inbox');
});

// What a screen says about mail follows the server's switches; unknown is off.
test('Radar and Today say "replies" only while mail is read', () => {
  const off = accounts.featuresOf(undefined);
  assert.deepEqual(off, { mailRead: false, emailActions: false });
  assert.deepEqual(accounts.featuresOf({}), off, 'an older server says nothing');
  assert.deepEqual(accounts.featuresOf({ features: { mailRead: 'yes', emailActions: 1 } }), off, 'only a real true');
  const on = accounts.featuresOf({ features: { mailRead: true, emailActions: true } });
  assert.deepEqual(on, { mailRead: true, emailActions: true });
  assert.doesNotMatch(accounts.radarSubtitle(off), /repl/i);
  assert.doesNotMatch(accounts.nothingSlippingBody(off), /reply|replies/i);
  assert.match(accounts.radarSubtitle(on), /replies/);
  assert.match(accounts.nothingSlippingBody(on), /reply/);
});

test('the setup card promises drafted replies only when mail is read and email actions are on', () => {
  const line = (mailRead, emailActions) => accounts.repliesCarryLine({ mailRead, emailActions });
  assert.match(line(false, true).does, /doesn’t read mail/);
  assert.equal(line(false, true).plain, true);
  assert.doesNotMatch(line(false, true).does, /draft|Radar/);
  assert.match(line(true, false).does, /Radar lists/);
  assert.doesNotMatch(line(true, false).does, /draft/i);
  assert.match(line(true, true).does, /draft the replies/);
});

test('Outlook mail: says before sign-in that mail is not read, and is offered only where it gives something', () => {
  const free = plan('chief_of_staff'); const suite = plan('life_os');
  assert.equal(accounts.offerMail(free, [], false), false, 'nothing to give: not offered');
  assert.equal(accounts.offerMail(undefined, [], false), false, 'unknown plan: not offered');
  assert.equal(accounts.offerMail(suite, [], false), true, 'subscription alerts');
  assert.equal(accounts.offerMail(plan('autopilot', 'expired'), [], false), false);
  assert.equal(accounts.offerMail(free, [conn('m', 'email')], false), true, 'an inbox already connected stays on screen');
  assert.equal(accounts.offerMail(free, [], true), true);
  for (const entitlement of [free, suite]) {
    assert.match(accounts.mailSectionDetail(entitlement, false), /doesn’t read mail for promises or replies you owe yet/);
    assert.match(accounts.mailAccountNote(entitlement, false), /isn’t read/);
    assert.match(accounts.mailSectionDetail(entitlement, true), /reads connected Outlook Mail/);
    assert.match(accounts.mailAccountNote(entitlement, true), /is read for/);
  }
  assert.match(accounts.mailSectionDetail(suite, false), /subscription alerts only/);
  assert.match(accounts.mailSectionDetail(free, false), /never your mail/);
  // Said before she connects: her mail will not reach the plan, on either kind of plan.
  for (const entitlement of [suite, free]) assert.match(accounts.mailSectionDetail(entitlement, false), /need an answer will not show up in your plan/);
});

test('a calendar that could not refresh says since when; a fresh one says nothing', () => {
  const now = new Date('2026-03-09T13:00:00Z');
  const cal = (extra) => conn('c', 'calendar', { lastSyncAt: '2026-03-09T12:45:00Z', ...extra });
  assert.equal(accounts.calendarRefreshNote(cal({}), now), undefined);
  assert.match(accounts.calendarRefreshNote(cal({ status: 'error' }), now), /Couldn’t refresh since/);
  assert.match(accounts.calendarRefreshNote(cal({ lastErrorCode: 'PROVIDER_UNAVAILABLE:503' }), now), /Couldn’t refresh since/);
  assert.match(accounts.calendarRefreshNote(cal({ status: 'needs_reauth' }), now), /Reconnect it/);
  assert.match(accounts.calendarRefreshNote(cal({ lastSyncAt: '2026-03-09T06:00:00Z' }), now), /Couldn’t refresh since/, 'quiet for seven hours');
  assert.equal(accounts.calendarRefreshNote(cal({ lastSyncAt: '2026-03-09T07:00:00Z' }), now), undefined, 'six hours is still fresh');
  assert.ok(accounts.calendarRefreshNote(cal({ lastSyncAt: undefined, status: 'error' }), now), 'never read');
  assert.equal(accounts.calendarRefreshNote(cal({ status: 'error', pausedAt: now.toISOString() }), now), undefined);
  assert.equal(accounts.calendarRefreshNote(conn('e', 'email', { status: 'error' }), now), undefined);
});

test('the screens use those lines, so they change back by themselves when a switch is turned on', async () => {
  const screen = (path) => readFile(join(appDir, path), 'utf8');
  for (const [path, needles] of [
    ['app/(tabs)/radar.tsx', ['radarSubtitle(featuresOf(productPlan))']],
    ['app/(tabs)/today.tsx', ['nothingSlippingBody(featuresOf(productPlan))']],
    ['src/components/intake/Interstitials.tsx', ['repliesCarryLine(']],
    ['app/settings/privacy/connections.tsx', ['offerMail(', 'mailSectionDetail(', 'mailAccountNote(', 'calendarRefreshNote(']],
    ['app/settings/autopilot.tsx', ['This one works by email, so it stays saved without running']],
    ['app/settings/privacy/autonomy.tsx', ['emailActions']],
  ]) {
    const src = await screen(path);
    for (const needle of needles) assert.ok(src.includes(needle), `${path} uses ${needle}`);
  }
});
