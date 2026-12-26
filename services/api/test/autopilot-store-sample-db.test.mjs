// The App Store and Google Play picture of Autopilot shows one finished run. Its words are not typed: the
// web preview reads apps/mobile/src/preview/autopilotRun.json, and this test makes the database produce that
// run. The whole migration chain is applied, so only the kinds of action production has switched on (0106)
// can run; the sample rule is granted as written, a sample meeting is claimed and recorded, and the
// database's own done list must say exactly what the file says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ALL_WRITE_SCOPES } from './helpers/autopilot-substrate.mjs';
import { realChain, U } from './helpers/real-chain.mjs';

const fixture = JSON.parse(await readFile(fileURLToPath(new URL('../../../apps/mobile/src/preview/autopilotRun.json', import.meta.url)), 'utf8'));
const USER = U(901);
const DAY = 86_400_000;

test('the Autopilot run in the store picture is what the database returns for the sample rule', async () => {
  const h = await realChain();
  try {
    const rpc = async (fn, args, values) => (await h.as(USER, `select public.${fn}(${args}) as r`, values)).rows[0].r;
    await h.admin(`insert into auth.users (id) values ($1)`, [USER]);
    await h.admin(`insert into public.subscription_entitlements (user_id, plan, status) values ($1, 'autopilot', 'active')
      on conflict (user_id) do update set plan = excluded.plan, status = excluded.status`, [USER]);
    const connection = (await h.as(USER,
      `insert into public.integration_connections (user_id, provider, kind, external_account_id, account_label, status, scopes, encrypted_credentials, credential_iv)
       values ($1, 'google', 'calendar', 'sample', 'sample', 'connected', $2, 'cipher', 'iv') returning id`, [USER, ALL_WRITE_SCOPES])).rows[0].id;
    await h.admin(`insert into public.permissions (user_id, domain, action_type, autonomy_level, enabled) values ($1, 'calendar', $2, 5, true)
      on conflict (user_id, domain, action_type) do update set autonomy_level = 5, enabled = true`, [USER, fixture.rule.actionClass]);

    const grant = (constraints) => rpc('apm_autopilot_grant_rule', '$1, $2::jsonb, $3::timestamptz',
      [fixture.rule.actionClass, JSON.stringify(constraints), new Date(Date.now() + 30 * DAY).toISOString()]);
    // The rule exactly as the preview shows it is one the database accepts.
    const asWritten = await grant(fixture.rule.constraints);
    await rpc('apm_autopilot_revoke_rule', '$1::uuid', [asWritten.id]);
    // A claim also checks the new time against the rule's days and hours, and this test runs any day of the
    // week: the same rule, every day and all day.
    const rule = await grant({ ...fixture.rule.constraints, weekdays: [1, 2, 3, 4, 5, 6, 7], windowStart: '00:00', windowEnd: '23:59' });

    const at = (hour) => { const d = new Date(Date.now() + DAY); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
    const event = (await h.admin(
      `insert into public.calendar_events (user_id, provider, external_event_id, connection_id, title, starts_at, ends_at, availability, organizer, attendees)
       values ($1, 'google', 'store-sample', $2, $3, $4, $5, 'busy', $6, $7) returning id`,
      [USER, connection, fixture.event.title, at(10), at(11), JSON.stringify({ self: true }),
        JSON.stringify([{ email: 'me@example.com', self: true }, { email: 'alex@example.com' }])])).rows[0].id;
    const claimed = await rpc('apm_autopilot_claim', '$1::uuid, $2, $3::jsonb, $4',
      [rule.id, 'store-sample-0001', JSON.stringify({ eventId: event, startsAt: at(14), endsAt: at(15) }), 'Standing rule run']);
    await h.service('select public.apm_service_autopilot_record_result($1::uuid, $2::uuid, $3, $4, $5)',
      [USER, claimed.execution.id, 'verified', 'store-sample', null]);

    const done = await rpc('apm_autopilot_done_list', '$1::date', [new Date().toISOString().slice(0, 10)]);
    // Ids and the time belong to the run; the preview sets its own.
    const shown = done.map(({ executionId, actionId, at: _at, ...item }) => Object.fromEntries(Object.entries(item).filter(([, value]) => value !== null)));
    assert.deepEqual(shown, fixture.done);
  } finally {
    await h.db.close();
  }
});
