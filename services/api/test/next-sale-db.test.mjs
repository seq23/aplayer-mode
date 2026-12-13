// Part 3 ("Where your next sale comes from") database proofs (migration 0122) on the REAL migration chain:
//   * selling role is off by default; creating an opportunity while disabled is refused (loop_sales_role_not_enabled);
//   * public.sales_focus_settings is select-only for authenticated own row (cannot write directly or read another user);
//   * private.sales_opportunities is server-only (anon/authenticated denied); all RPCs locked to service_role only;
//   * idempotent create on (user_id, request_id) replays cleanly and refuses reuse on different data;
//   * cross-account goal, commitment, connection, and radar references are refused;
//   * buyer_agreed_next_step without next_step_date is refused;
//   * optimistic concurrency (expectedVersion) blocks stale second-device overwrites (loop_stale_edit);
//   * tenant isolation on read, update, and delete;
//   * audit events store metadata/enums only (zero user text / deal details);
//   * data rights export and account deletion cover both public.sales_focus_settings and private.sales_opportunities.
import test from 'node:test';
import assert from 'node:assert/strict';
import { realChain, rejects, U } from './helpers/real-chain.mjs';

let h;
const A = U(511);
const B = U(512);
const REQ_1 = '11111111-1111-4111-8111-111111115001';
const REQ_2 = '11111111-1111-4111-8111-111111115002';
const REQ_3 = '11111111-1111-4111-8111-111111115003';

test.before(async () => {
  h = await realChain();
  await h.admin(
    "insert into auth.users (id, email) values ($1, 'maya-p3@example.test'), ($2, 'other-p3@example.test')",
    [A, B],
  );
  await h.admin(
    "insert into public.user_profiles (user_id, display_name, timezone) values ($1, 'Maya', 'America/Chicago'), ($2, 'Other', 'America/Chicago') on conflict (user_id) do update set display_name = excluded.display_name, timezone = excluded.timezone",
    [A, B],
  );
});

const createOpp = (userId, requestId, overrides = {}) => {
  const o = {
    alias: 'Maple',
    relationshipKind: 'prospect',
    offer: 'Inventory software trial',
    status: 'open',
    signalType: 'buyer_agreed_next_step',
    latestBuyerAction: 'Manager accepted Tuesday trial review',
    evidenceDate: '2026-12-17',
    nextStep: 'Send one-page trial outline',
    nextStepDate: '2026-12-22',
    goalId: null,
    sourceKind: 'member_entered',
    linkedRadarItemId: null,
    linkedCommitmentId: null,
    linkedSourceConnectionId: null,
    sourceLabel: 'your confirmed opportunity records',
    ...overrides,
  };
  return h.service(
    'select public.apm_service_next_sale_create_opportunity($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) as r',
    [
      userId, requestId, o.alias, o.relationshipKind, o.offer, o.status, o.signalType,
      o.latestBuyerAction, o.evidenceDate, o.nextStep, o.nextStepDate, o.goalId,
      o.sourceKind, o.linkedRadarItemId, o.linkedCommitmentId, o.linkedSourceConnectionId, o.sourceLabel,
    ],
  );
};

test('0122: off by default, opt-in required, client direct writes and RPCs locked to service_role', async () => {
  const initial = (await h.service('select public.apm_service_next_sale_read($1) as r', [A])).rows[0].r;
  assert.equal(initial.enabled, false);
  assert.deepEqual(initial.opportunities, []);

  // Creating while disabled -> refused
  await rejects(createOpp(A, REQ_1), /loop_sales_role_not_enabled/);

  // Client cannot write sales_focus_settings or read/write private.sales_opportunities or call service RPCs
  await rejects(h.as(A, 'insert into public.sales_focus_settings (user_id, enabled) values ($1, true)', [A]), /permission denied/);
  await rejects(h.as(A, 'select * from private.sales_opportunities'), /permission denied/);
  await rejects(h.as(A, 'select public.apm_service_next_sale_read($1)', [A]), /permission denied/);
  await rejects(h.as(A, 'select public.apm_service_next_sale_set_enabled($1, true)', [A]), /permission denied/);
  await rejects(h.asRole('anon', null, 'select public.apm_service_next_sale_read($1)', [A]), /permission denied/);

  // Enable for A -> A can SELECT own row via RLS, B cannot see A's row
  const enabled = (await h.service('select public.apm_service_next_sale_set_enabled($1, true) as r', [A])).rows[0].r;
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.version, 1);
  assert.deepEqual((await h.as(A, 'select enabled from public.sales_focus_settings')).rows, [{ enabled: true }]);
  assert.deepEqual((await h.as(B, 'select enabled from public.sales_focus_settings')).rows, []);
});

test('0122: idempotent create, cross-account ref rejection, optimistic concurrency, tenant isolation, and zero-text audits', async () => {
  const goalA = (await h.admin("insert into public.goals (user_id, title, status, health, priority, provenance_kind, source_type) values ($1, 'Two shop trials', 'active', 'on_track', 1, 'stated', 'manual') returning id", [A])).rows[0].id;
  const goalB = (await h.admin("insert into public.goals (user_id, title, status, health, priority, provenance_kind, source_type) values ($1, 'B goal', 'active', 'on_track', 1, 'stated', 'manual') returning id", [B])).rows[0].id;
  const commB = (await h.admin("insert into public.commitments (user_id, title, owner, status, provenance_kind, source_type) values ($1, 'B promise', 'user', 'understood', 'stated', 'manual') returning id", [B])).rows[0].id;
  const connB = (await h.admin("insert into public.integration_connections (user_id, provider, kind, status) values ($1, 'google', 'calendar', 'connected') returning id", [B])).rows[0].id;

  // Cross-account refs rejected
  await rejects(createOpp(A, REQ_1, { goalId: goalB }), /loop_goal_not_found/);
  await rejects(createOpp(A, REQ_1, { linkedCommitmentId: commB }), /loop_commitment_not_found/);
  await rejects(createOpp(A, REQ_1, { linkedSourceConnectionId: connB }), /loop_invalid_request/);

  // buyer_agreed_next_step without nextStepDate rejected
  await rejects(createOpp(A, REQ_1, { nextStepDate: null }), /loop_invalid_request/);

  // Create succeeds + exact replay returns same id without duplicate
  const first = (await createOpp(A, REQ_1, { goalId: goalA })).rows[0].r;
  assert.equal(first.replayed, false);
  assert.equal(first.opportunity.alias, 'Maple');
  assert.equal(first.opportunity.version, 1);

  const replay = (await createOpp(A, REQ_1, { goalId: goalA })).rows[0].r;
  assert.equal(replay.replayed, true);
  assert.equal(replay.opportunity.id, first.opportunity.id);

  // Reusing requestId with different offer -> refused
  await rejects(createOpp(A, REQ_1, { offer: 'Different offer', goalId: goalA }), /loop_request_reused/);

  // Renewal record (existing_customer) succeeds
  const renewal = (await createOpp(A, REQ_2, {
    alias: 'Birch clinic',
    relationshipKind: 'existing_customer',
    offer: 'Annual renewal',
    signalType: 'buyer_requested_proposal_or_renewal',
    latestBuyerAction: 'Ops lead asked for renewal terms',
    nextStep: 'Send renewal summary',
    nextStepDate: null,
  })).rows[0].r;
  assert.equal(renewal.opportunity.relationshipKind, 'existing_customer');

  // Update increments version; stale expectedVersion rejected
  const oppId = first.opportunity.id;
  const updated = (await h.service(
    'select public.apm_service_next_sale_update_opportunity($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) as r',
    [A, oppId, 1, 'Maple', 'prospect', 'Inventory software trial', 'closed', 'buyer_agreed_next_step', 'Manager accepted Tuesday trial review', '2026-12-17', 'Send one-page trial outline', '2026-12-22', goalA, 'member_entered', null, null, null, 'your confirmed opportunity records'],
  )).rows[0].r;
  assert.equal(updated.opportunity.status, 'closed');
  assert.equal(updated.opportunity.version, 2);

  await rejects(
    h.service(
      'select public.apm_service_next_sale_update_opportunity($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
      [A, oppId, 1, 'Maple', 'prospect', 'Inventory software trial', 'open', 'buyer_agreed_next_step', 'Stale edit', '2026-12-17', null, '2026-12-22', goalA, 'member_entered', null, null, null, 'your confirmed opportunity records'],
    ),
    /loop_stale_edit/,
  );

  // Enable B, verify B cannot update or delete A's opportunity
  await h.service('select public.apm_service_next_sale_set_enabled($1, true)', [B]);
  await rejects(
    h.service(
      'select public.apm_service_next_sale_update_opportunity($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',
      [B, oppId, 2, 'Hijack', 'prospect', 'Steal', 'open', 'explicit_buyer_interest', 'Nope', '2026-12-17', null, null, null, 'member_entered', null, null, null, 'your confirmed opportunity records'],
    ),
    /loop_opportunity_not_found/,
  );
  await rejects(
    h.service('select public.apm_service_next_sale_delete_opportunity($1, $2)', [B, oppId]),
    /loop_opportunity_not_found/,
  );

  // Audit metadata NEVER contains user text (alias, offer, action, next step)
  const audits = (await h.admin("select event_type, metadata from public.audit_events where user_id = $1 and event_type like 'next_sale.%'", [A])).rows;
  assert.ok(audits.length >= 3);
  const serialized = JSON.stringify(audits);
  for (const secretText of ['Maple', 'Birch', 'Inventory software', 'Tuesday trial review', 'one-page trial']) {
    assert.equal(serialized.includes(secretText), false, `audit must never contain "${secretText}"`);
  }
});

test('0122: data rights export includes both tables for own user only, and account delete erases everything', async () => {
  const reg = (await h.admin("select table_schema, table_name from private.data_rights_tables where table_name in ('sales_focus_settings', 'sales_opportunities') order by table_name")).rows;
  assert.deepEqual(reg, [
    { table_schema: 'public', table_name: 'sales_focus_settings' },
    { table_schema: 'private', table_name: 'sales_opportunities' },
  ]);

  const exportA = (await h.as(A, 'select public.apm_data_rights_export() as e')).rows[0].e;
  const exportB = (await h.as(B, 'select public.apm_data_rights_export() as e')).rows[0].e;
  assert.equal(exportA.sales_focus_settings.length, 1);
  assert.equal(exportA['private.sales_opportunities'].length, 2);
  assert.equal(exportB['private.sales_opportunities'].length, 0);

  // Deleting A's auth user cascades both tables
  await h.admin('delete from auth.users where id = $1', [A]);
  assert.equal((await h.admin('select count(*)::int as n from public.sales_focus_settings where user_id = $1', [A])).rows[0].n, 0);
  assert.equal((await h.admin('select count(*)::int as n from private.sales_opportunities where user_id = $1', [A])).rows[0].n, 0);
});
