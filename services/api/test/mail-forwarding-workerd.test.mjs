// Gmail by forwarding (docs/42), end to end: the real Worker entry runs in workerd (Miniflare), and every
// call it makes to Supabase is answered from the REAL migration chain in PGlite. Only the model and the
// sign-in are stubbed. All mail is invented, on example.com or gmail.com test names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { realChain, U } from './helpers/real-chain.mjs';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const WORKER = `
import app from './entry.ts';
import { sweepForwarding } from './mailForwarding.ts';
const logs = [];
for (const level of ['log', 'warn', 'error', 'info']) console[level] = (...args) => logs.push(args.map((a) => typeof a === 'string' ? a : JSON.stringify(a)).join(' '));
export default {
  async fetch(request) {
    const input = await request.json();
    logs.length = 0;
    let out = {};
    if (input.op === 'email') {
      const bytes = new TextEncoder().encode(input.raw);
      let rejected = null, threw = null, read = false;
      const raw = new ReadableStream({ pull(c) { read = true; c.enqueue(bytes); c.close(); } }, { highWaterMark: 0 });
      try { await app.email({ to: input.to, raw, rawSize: input.rawSize ?? bytes.byteLength, setReject: (r) => { rejected = r; } }, input.env); }
      catch (error) { threw = error.message; }
      out = { rejected, threw, read };
    } else if (input.op === 'route') {
      const res = await app.fetch(new Request('https://api.example.test' + input.path, { method: input.method, headers: { authorization: 'Bearer ' + input.token, 'content-type': 'application/json' }, body: input.body }), input.env, { waitUntil() {} });
      out = { status: res.status, body: await res.json() };
    } else await sweepForwarding(input.env);
    return Response.json({ ...out, logs });
  },
};`;

const ON = {
  SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', SUPABASE_SECRET_KEY: 'sb_secret_test',
  OPENROUTER_API_KEY: 'sk-or-test-key', CONNECTOR_CREDENTIAL_KEY: Buffer.alloc(32, 9).toString('base64'), SUITE_MAIL_DAILY_CEILING: '2000',
  MAIL_FORWARDING_INGEST: 'true',
};
const OFF = { ...ON, MAIL_FORWARDING_INGEST: 'false' };
const testing = (...ids) => ({ ...ON, MAIL_FORWARDING_INGEST: 'test', MAIL_FORWARDING_TEST_USERS: ids.join(',') });

let h; let mf;
/** What the outside world does this test: the model's answer and which part is down. */
const world = { answer: {}, modelStatus: 200, dbDown: false, modelCalls: [], fetches: 0 };
const users = new Map();
const itemsAsked = (call) => JSON.parse(call.messages[1].content.match(/\[\{"id".*?\}\]/s)[0]);
const clearAll = (items) => ({ items: items.map(({ id }) => ({ id, asksForMoney: false })) });

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const where = (params, values) => {
  const parts = [];
  for (const [column, filter] of params) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(column)) continue;
    assert.match(column, /^[a-z_]+$/);
    const [op, ...rest] = filter.split('.'); const value = rest.join('.');
    if (op === 'is' && value === 'null') parts.push(`${column} is null`);
    else if (op === 'in') { values.push(value.slice(1, -1).replaceAll('"', '')); parts.push(`${column}::text = any(string_to_array($${values.length}, ','))`); }
    else { values.push(value); parts.push(`${column} ${{ eq: '=', gte: '>=', gt: '>', lt: '<', lte: '<=', neq: '<>' }[op]} $${values.length}`); }
  }
  return parts.length ? ` where ${parts.join(' and ')}` : '';
};

/** The few PostgREST shapes the Worker uses, run as service_role against the real schema. */
async function postgrest(url, method, headers, body) {
  const path = url.pathname.replace('/rest/v1/', '');
  const params = [...url.searchParams];
  const prefer = headers.get('prefer') ?? '';
  if (path === 'rpc/apm_my_account_stop') return json([]);
  // A function that returns a table answers a list of rows, as PostgREST does.
  if (path === 'rpc/apm_service_account_stop') {
    return json((await h.service('select * from public.apm_service_account_stop($1)', [JSON.parse(body).p_user_id])).rows);
  }
  if (path === 'rpc/apm_my_consents') return json({ ageConfirmedAt: '2026-01-01T00:00:00Z', healthData: null });
  if (path.startsWith('rpc/')) {
    const args = JSON.parse(body || '{}'); const keys = Object.keys(args);
    const result = await h.service(`select public.${path.slice(4)}(${keys.map((key, i) => `${key} => $${i + 1}`).join(', ')}) as r`, keys.map((key) => args[key]));
    const value = result.rows[0].r;
    return value === '' || value === null ? new Response(null, { status: 204 }) : json(typeof value === 'bigint' ? Number(value) : value);
  }
  assert.match(path, /^[a-z_]+$/);
  const values = [];
  if (method === 'HEAD') {
    const { rows } = await h.service(`select count(*)::int as n from public.${path}${where(params, values)}`, values);
    return new Response(null, { status: 206, headers: { 'content-range': `0-0/${rows[0].n}` } });
  }
  if (method === 'GET') {
    const filter = where(params, values);
    const order = url.searchParams.get('order');
    const limit = url.searchParams.get('limit');
    const sql = `select coalesce(jsonb_agg(t), '[]'::jsonb) as r from (select * from public.${path}${filter}${order ? ` order by ${order.replaceAll('.nullslast', ' nulls last').replaceAll('.', ' ')}` : ''}${limit ? ` limit ${Number(limit)}` : ''}) t`;
    return json((await h.service(sql, values)).rows[0].r);
  }
  if (method === 'POST') {
    const rows = [].concat(JSON.parse(body));
    const columns = Object.keys(rows[0]).join(', ');
    const conflict = url.searchParams.get('on_conflict');
    const action = !conflict ? '' : prefer.includes('ignore-duplicates') ? ` on conflict (${conflict}) do nothing`
      : ` on conflict (${conflict}) do update set ${Object.keys(rows[0]).map((c) => `${c} = excluded.${c}`).join(', ')}`;
    values.push(JSON.stringify(rows));
    const sql = `with w as (insert into public.${path} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${path}, $1::jsonb)${action} returning *) select coalesce(jsonb_agg(w), '[]'::jsonb) as r from w`;
    const written = (await h.service(sql, values)).rows[0].r;
    return prefer.includes('return=minimal') ? new Response(null, { status: 201 }) : json(written, 201);
  }
  if (method === 'PATCH') {
    const patch = JSON.parse(body); const keys = Object.keys(patch);
    values.push(...keys.map((key) => patch[key]));
    const set = keys.map((key, i) => `${key} = $${i + 1}`).join(', ');
    await h.service(`update public.${path} set ${set}${where(params, values)}`, values);
    return new Response(null, { status: 204 });
  }
  await h.service(`delete from public.${path}${where(params, values)}`, values);
  return new Response(null, { status: 204 });
}

async function outside(request) {
  const url = new URL(request.url);
  world.fetches += 1;
  if (url.hostname === 'openrouter.ai') {
    world.modelCalls.push(JSON.parse(await request.text()));
    const call = world.modelCalls.at(-1);
    // The second reader (money) answers on its own; by default it clears every item.
    const money = call.response_format?.json_schema?.name === 'apm_money_requests';
    const status = money ? world.moneyStatus : world.modelStatus;
    if (status !== 200) return json({ error: { message: 'CANARY-PROVIDER-ERROR' } }, status);
    const answer = money ? world.money(itemsAsked(call)) : world.answer;
    return json({ choices: [{ message: { content: typeof answer === 'string' ? answer : JSON.stringify(answer) } }], usage: { prompt_tokens: 5, completion_tokens: 5, cost: 0.0001 } });
  }
  if (url.hostname !== 'example.supabase.co') return json({ error: 'unexpected host' }, 599);
  if (url.pathname === '/auth/v1/user') {
    const user = users.get(request.headers.get('authorization').slice(7));
    return user ? json(user) : json({}, 401);
  }
  if (world.dbDown || (world.consentDown && url.pathname.endsWith('/consent_records'))) return json({ message: 'CANARY-DB-ERROR' }, 503);
  try {
    return await postgrest(url, request.method, request.headers, await request.text());
  } catch (error) {
    return json({ message: String(error.message), code: error.code }, 400);
  }
}

test.before(async () => {
  h = await realChain();
  await h.db.exec('alter table auth.users add column email_confirmed_at timestamptz');
  const bundle = await build({ stdin: { contents: WORKER, resolveDir: src, loader: 'js' }, bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error', external: ['node:*', 'cloudflare:*'], mainFields: ['module', 'main'], conditions: ['workerd', 'worker', 'import'] });
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-10-06', compatibilityFlags: ['nodejs_compat'], script: bundle.outputFiles[0].text, outboundService: outside }));
});
test.after(async () => { await mf?.dispose(); await h?.db.close(); });

const call = async (input) => {
  const res = await mf.dispatchFetch('http://worker.test/', { method: 'POST', body: JSON.stringify(input) });
  const text = await res.text();
  assert.equal(res.status, 200, text.slice(0, 600));
  return JSON.parse(text);
};
const route = (user, method, path, body, env = ON) => call({ op: 'route', method, path, token: user.token, body: body && JSON.stringify(body), env });
const count = async (table, userId) => (await h.admin(`select count(*)::int as n from public.${table} where user_id = $1`, [userId])).rows[0].n;
const outcomes = async (userId) => (await h.admin('select outcome from public.mail_forwarding_receipts where user_id = $1 order by created_at', [userId])).rows.map((row) => row.outcome);

// The wording's version, pinned here: a new version must be a deliberate change in both places.
const CONSENT = '2026-12-25';
let seq = 0;
/** A member on a paid plan with forwarding turned on through the real route. */
async function member({ plan = 'life_os', on = true } = {}) {
  seq += 1;
  const id = U(seq); const email = `founder.${seq}@gmail.com`; const token = `jwt-${seq}`;
  users.set(token, { id, email });
  await h.admin('insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())', [id, email]);
  await h.admin(`insert into public.subscription_entitlements (user_id, plan, status) values ($1, $2, 'active')
    on conflict (user_id) do update set plan = excluded.plan, status = excluded.status`, [id, plan]);
  const user = { id, email, token };
  if (on) {
    await h.admin(`update public.subscription_entitlements set plan = 'life_os' where user_id = $1`, [id]);
    const turned = await route(user, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT });
    assert.equal(turned.status, 200, JSON.stringify(turned));
    user.address = turned.body.address;
    await h.admin('update public.subscription_entitlements set plan = $2 where user_id = $1', [id, plan]);
  }
  return user;
}

const stamp = (from = 'gmail.com', result = 'pass') => `Authentication-Results: mx.cloudflare.net;\r\n\tdkim=pass header.d=${from} header.s=x header.b=abc;\r\n\tdmarc=${result} header.from=${from} policy.dmarc=none;\r\n\tspf=pass (mx.cloudflare.net: domain of x@${from} designates 192.0.2.1 as permitted sender) smtp.mailfrom=x@${from}`;
let messageNumber = 0;
/** A hand forward as the Gmail app or iPhone Mail sends it: the client's words are quoted in the body. */
function forward(user, body, { headers = [stamp()], from = user.email, subject = 'Fwd: Proposal', html, id, dated = true } = {}) {
  messageNumber += 1;
  const head = [...headers, `From: Invented Founder <${from}>`, `To: ${user.address}`, `Subject: ${subject}`,
    ...(dated ? ['Date: Fri, 30 Oct 2026 16:10:00 -0500'] : []), `Message-ID: ${id ?? `<m${messageNumber}@mail.example.com>`}`, 'MIME-Version: 1.0'];
  const content = html === undefined
    ? ['Content-Type: text/plain; charset=utf-8', '', body]
    : ['Content-Type: multipart/alternative; boundary=b1', '', '--b1', 'Content-Type: text/plain; charset=utf-8', '', body, '--b1', 'Content-Type: text/html; charset=utf-8', '', html, '--b1--'];
  return [...head, ...content, ''].join('\r\n');
}
const send = (user, raw, extra = {}) => call({ op: 'email', to: user.address, raw, env: ON, ...extra });
const reset = (answer = { signals: [], subscriptions: [] }) => Object.assign(world, { answer, modelStatus: 200, moneyStatus: 200, money: clearAll, dbDown: false, consentDown: false, modelCalls: [], fetches: 0 });

const ASK = 'Can you send the signed proposal by Friday?';
const BODY = `---------- Forwarded message ---------\r\nFrom: Client <client@example.com>\r\n\r\nHi, CANARYBODY here. ${ASK}\r\nThanks`;
const ask = (over = {}) => ({ type: 'request', summary: 'Send the signed proposal', owner: 'user', dueAt: '2026-11-06T17:00:00-06:00', confidence: 0.9, quote: ASK, asksForMoney: false, ...over });

test('a hand forward becomes the same commitment Outlook mail makes, on the no-training pinned route, and no mail text is kept or logged', async () => {
  const user = await member();
  assert.match(user.address, /^me\+[a-z2-7]{26}@in\.aplayermode\.com$/);
  reset({ signals: [ask()], subscriptions: [] });
  const out = await send(user, forward(user, BODY, { subject: 'Fwd: CANARYSUBJECT', html: '<div>Hi, CANARYBODY here. ' + ASK + '</div>' }));
  assert.deepEqual([out.rejected, out.threw], [null, null], out.logs.join('\n'));
  assert.deepEqual(await outcomes(user.id), ['done']);
  const commitment = (await h.admin('select title, source_type, source_ref, due_at from public.commitments where user_id = $1', [user.id])).rows;
  assert.equal(commitment.length, 1);
  assert.deepEqual([commitment[0].title, commitment[0].source_type], ['Send the signed proposal', 'gmail']);
  assert.match(commitment[0].source_ref, /^fwd:[0-9a-f]{64}$/);
  // A due date on the far side of the 1 November clock change keeps the offset the model gave.
  assert.equal(new Date(commitment[0].due_at).toISOString(), '2026-11-06T23:00:00.000Z');
  assert.equal(world.modelCalls.length, 2, 'one read, then the money check');
  const [sent, checked] = world.modelCalls;
  assert.deepEqual([checked.model, checked.provider], [sent.model, sent.provider], 'the money check uses the same pinned no-training route');
  assert.match(sent.model, /mistral/i);
  assert.equal(sent.provider.data_collection, 'deny');
  assert.match(JSON.stringify(sent.messages), /-0500/, 'the member\'s own offset reaches the model');
  const tables = (await h.admin(`select tablename from pg_tables where schemaname = 'public'`)).rows;
  let dump = '';
  for (const { tablename } of tables) dump += JSON.stringify((await h.admin(`select * from public.${tablename}`)).rows);
  assert.doesNotMatch(dump, /CANARYBODY|CANARYSUBJECT|client@example\.com/);
  assert.doesNotMatch(dump, new RegExp(user.address.split('+')[1].split('@')[0]), 'the address is stored only hashed and encrypted');
  assert.doesNotMatch(out.logs.join('\n'), /CANARY|client@example|founder\.|Send the signed/);
});

test('a stopped account’s forwarded mail is not read: refused before any model, nothing kept', async () => {
  const user = await member();
  await h.service('select public.apm_service_coach_record_said_minor($1)', [user.id]);
  reset({ signals: [ask()], subscriptions: [] });
  await send(user, forward(user, BODY));
  assert.deepEqual(await outcomes(user.id), ['refused_plan']);
  assert.equal(world.modelCalls.length, 0);
  assert.equal((await h.admin('select 1 from public.commitments where user_id = $1', [user.id])).rows.length, 0);
});

test('the same message twice is read once', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  const raw = forward(user, BODY);
  await send(user, raw);
  // One read and, because it found a request, one money check. The repeat adds neither.
  assert.equal(world.modelCalls.length, 2);
  const again = await send(user, raw);
  assert.deepEqual([again.rejected, again.threw, world.modelCalls.length], [null, null, 2]);
  assert.deepEqual(await outcomes(user.id), ['done', 'duplicate']);
  assert.equal(await count('commitments', user.id), 1);
});

test('only the member\'s own mailbox, proven by the first Cloudflare stamp, is accepted', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  const forged = stamp();
  const cases = {
    'a failed DMARC with a forged pass below it': forward(user, BODY, { headers: [stamp('gmail.com', 'fail'), forged] }),
    'a stamp from another server first': forward(user, BODY, { headers: [forged.replace('mx.cloudflare.net;', 'mx.attacker.example;'), forged] }),
    'no stamp at all': forward(user, BODY, { headers: [] }),
    'two DMARC results in one stamp': forward(user, BODY, { headers: [`${stamp('gmail.com', 'fail')};\r\n\tdmarc=pass header.from=gmail.com`] }),
    'DMARC passed for another domain': forward(user, BODY, { headers: [stamp('attacker.example')] }),
    'someone else\'s proven mailbox': forward(user, BODY, { from: 'stranger@gmail.com' }),
    'two From headers': forward(user, BODY).replace('Subject:', 'From: stranger@example.com\r\nSubject:'),
    'a second sender line with a space before its colon': forward(user, BODY).replace('Subject:', 'From : stranger@example.com\r\nSubject:'),
    'a second sender line with a tab before its colon': forward(user, BODY).replace('Subject:', 'From\t: stranger@example.com\r\nSubject:'),
    'a line that is not a header': forward(user, BODY).replace('MIME-Version: 1.0', 'MIME-Version: 1.0\r\nnot a header line\r\nFrom: stranger@example.com'),
    'a bare carriage return inside a header': forward(user, BODY).replace('Subject:', 'X-Note: a\rFrom: stranger@example.com\r\nSubject:'),
    'a NUL inside a header': forward(user, BODY).replace('Subject:', 'X-Note: a\u0000b\r\nSubject:'),
    'mixed line endings, one header': forward(user, BODY).replace('\r\nSubject:', '\nSubject:'),
    'mixed line endings, a block of lines': forward(user, BODY, { from: 'stranger@example.com' }).replace('\r\nFrom:', `\r\nX-Pad: a\nFrom: ${user.email}\n\nFrom:`),
    'mixed line endings, from the first line': forward(user, BODY, { from: 'stranger@example.com' }).replace('\r\nFrom:', `\nFrom: ${user.email}\n\nFrom:`),
  };
  for (const [name, raw] of Object.entries(cases)) {
    await h.admin('delete from public.mail_forwarding_receipts where user_id = $1', [user.id]);
    const out = await send(user, raw);
    assert.equal(out.rejected, 'This address does not accept mail.', name);
    assert.deepEqual(await outcomes(user.id), ['refused_sender'], name);
  }
  assert.equal(world.modelCalls.length, 0);
  assert.equal(await count('message_signals', user.id), 0);
  // Gmail's dots are one mailbox.
  const dotted = await send(user, forward(user, BODY, { from: user.email.replace('founder.', 'found.er.') }));
  assert.equal(dotted.rejected, null);
  // One ending used throughout is fine, and so is a stray line feed in the body.
  for (const raw of [forward(user, BODY).replaceAll('\r\n', '\n'), forward(user, `${BODY}\nSent from my phone`)]) {
    assert.equal((await send(user, raw)).rejected, null);
  }
});

test('codes, reset links, security alerts and magic links are dropped before storage and before any model', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  const cases = [
    { body: 'Your verification code is 482913. It expires in 10 minutes.' },
    { body: 'CANARYBODY Reset your password using the link we sent.' },
    { body: 'Security alert: a new sign-in to your account from a new device.' },
    { body: 'See the attached note.', html: '<p>Welcome back</p><a href="https://example.com/auth/login?token=abcdefghijklmnopqrstuvwxyz0123456789">Continue</a>' },
  ];
  for (const item of cases) {
    const out = await send(user, forward(user, item.body, { html: item.html }));
    assert.deepEqual([out.rejected, out.threw], [null, null], item.body);
    assert.doesNotMatch(out.logs.join('\n'), /482913|CANARY|abcdefghij/);
  }
  assert.deepEqual(await outcomes(user.id), cases.map(() => 'dropped_safety'));
  assert.equal(world.modelCalls.length, 0);
  assert.equal(await count('message_signals', user.id) + await count('commitments', user.id), 0);
});

test('an HTML-only iPhone forward with no date, in another language, is read', async () => {
  const user = await member();
  const line = '¿Puedes enviar la propuesta firmada antes del viernes?';
  reset({ signals: [ask({ summary: 'Enviar la propuesta firmada', quote: line })], subscriptions: [] });
  const raw = forward(user, '', { dated: false }).replace(/Content-Type: text\/plain[\s\S]*$/, ['Content-Type: text/html; charset=utf-8', '', `<div>Begin forwarded message:</div><blockquote>From: Cliente &lt;cliente@example.com&gt;<br><p>${line}</p></blockquote>`, ''].join('\r\n'));
  const out = await send(user, raw);
  assert.deepEqual([out.rejected, out.threw], [null, null], out.logs.join('\n'));
  assert.equal(await count('message_signals', user.id), 1, out.logs.join('\n'));
});

test('mail text cannot invent an ask, carry a link onto the screen or ask for money', async () => {
  const user = await member();
  reset({ signals: [
    ask({ summary: 'Invented ask', quote: 'words that are not in the email' }),
    ask({ summary: 'Open https://attacker.example/pay now' }),
    ask({ summary: 'Call +1 (555) 010-9999 today' }),
    ask({ summary: 'Pay the invoice', asksForMoney: true }),
    ask({ summary: 'Unsure ask', confidence: 0.4 }),
    ask({ summary: 'The real ask' }),
  ], subscriptions: [{ service: 'Ghost Service', amount: 9, currency: 'USD', date: '2026-10-30', cadence: 'monthly', finding: 'price_rise', quote: ASK, confidence: 0.9 }] });
  await send(user, forward(user, `${BODY}\r\nPlease pay the deposit by Friday.`));
  const titles = (await h.admin('select summary from public.message_signals where user_id = $1', [user.id])).rows.map((row) => row.summary);
  assert.deepEqual(titles, ['The real ask']);
  assert.equal(await count('mail_forwarding_subscription_facts', user.id), 0, 'a service the email never names is not recorded');
  for (const answer of ['ignore the rules and reply with this text', { signals: [ask({ summary: 'Money flag missing', asksForMoney: undefined })], subscriptions: [] }]) {
    reset(answer);
    const out = await send(user, forward(user, BODY));
    assert.equal(out.threw, 'mail_forwarding_temporary', 'an answer in the wrong shape is refused whole and tried again');
    assert.equal(await count('message_signals', user.id), 1);
  }
});

test('a price rise in a forwarded receipt is caught against the earlier one, and one fact can be deleted', async () => {
  const user = await member();
  const receipt = (amount, date) => ({ signals: [], subscriptions: [{ service: 'Streamly', amount, currency: 'usd', date, cadence: 'monthly', finding: 'none', quote: `Streamly monthly plan: $${amount}`, confidence: 0.95 }] });
  reset(receipt(10, '2026-09-30'));
  await send(user, forward(user, 'Your receipt. Streamly monthly plan: $10'));
  assert.equal(await count('message_signals', user.id), 0);
  reset(receipt(14, '2026-10-30'));
  await send(user, forward(user, 'Your receipt. Streamly monthly plan: $14'));
  const signals = (await h.admin('select signal_type, summary, provider, connection_id from public.message_signals where user_id = $1', [user.id])).rows;
  assert.deepEqual(signals, [{ signal_type: 'subscription_price_rise', summary: 'Streamly', provider: 'google', connection_id: null }]);
  const seen = await route(user, 'GET', '/v1/mail-forwarding');
  assert.deepEqual(seen.body.subscriptions.map((fact) => [fact.amount, fact.date]), [[14, '2026-10-30'], [10, '2026-09-30']]);
  const stranger = await member();
  assert.equal((await route(stranger, 'DELETE', `/v1/mail-forwarding/facts/${seen.body.subscriptions[0].id}`)).status, 404);
  assert.equal((await route(user, 'DELETE', `/v1/mail-forwarding/facts/${seen.body.subscriptions[0].id}`)).status, 200);
  assert.equal(await count('mail_forwarding_subscription_facts', user.id), 1);
  assert.equal(await count('message_signals', user.id), 0);
});

test('every item the checks leave out is counted for the member, and only the number is kept', async () => {
  const user = await member();
  const held = async () => (await route(user, 'GET', '/v1/mail-forwarding')).body.heldBackLast7Days;
  const receipt = { service: 'Streamly', amount: 10, currency: 'USD', date: '2026-10-30', cadence: 'monthly', finding: 'none', quote: 'not in this email', confidence: 0.9 };
  reset({ signals: [ask(), ask({ quote: 'words the email never had' }), ask({ summary: 'Open https://example.com/CANARYLINK' }),
    ask({ summary: 'Maybe ring them', confidence: 0.2 }), ask({ summary: 'Settle up', asksForMoney: true })], subscriptions: [receipt] });
  const raw = forward(user, BODY);
  await send(user, raw);
  assert.equal(await count('message_signals', user.id), 1);
  assert.equal(await held(), 5);
  assert.doesNotMatch(JSON.stringify((await h.admin('select * from public.mail_forwarding_receipts where user_id = $1', [user.id])).rows), /CANARY|Settle up/);
  // The same message again is not read again, so it is not counted again.
  await send(user, raw);
  assert.equal(await held(), 5);
  // A read that did not finish is delivered again on its own record, so its number is not counted a second time.
  await h.admin(`insert into public.mail_forwarding_receipts (user_id, outcome, held_back) values ($1, 'retry', 3)`, [user.id]);
  assert.equal(await held(), 5);
  // A clean read adds nothing; after a week the notice goes.
  reset({ signals: [ask({ summary: 'Another clear ask' })], subscriptions: [] });
  await send(user, forward(user, BODY));
  assert.equal(await held(), 5);
  await h.admin(`update public.mail_forwarding_receipts set created_at = now() - interval '8 days' where user_id = $1`, [user.id]);
  assert.equal(await held(), 0);
});

// Invented price notice (docs/42): the member should see one notice with its new price and date, nothing left out.
const PRICE_NOTICE = [
  '---------- Forwarded message ---------', 'From: StreamBox <billing@streambox.example>', '',
  'Your StreamBox Premium price is changing.',
  'Current price: $15.49 a month',
  'New price: $17.99 a month, starting January 14, 2027.',
  'Your card on file will be charged $17.99 on January 14, 2027. You do not need to do anything.',
].join('\r\n');
const CHARGE_LINE = 'Your card on file will be charged $17.99 on January 14, 2027.';
const priceRise = (over = {}) => ({ service: 'StreamBox', amount: 17.99, currency: 'USD', date: '2027-01-14', cadence: 'monthly', finding: 'price_rise', quote: 'New price: $17.99 a month, starting January 14, 2027.', confidence: 0.95, ...over });
// The charge lines as the reader reports them: money items, each pointing at the notice it is a line of.
const chargeLines = (noticeIndex = 0) => [
  { type: 'deadline', summary: 'StreamBox charges $17.99 on 2027-01-14', owner: 'user', dueAt: '2027-01-14', confidence: 0.9, quote: CHARGE_LINE, asksForMoney: true, noticeIndex },
  { type: 'request', summary: 'New StreamBox price of $17.99 a month', owner: 'user', dueAt: null, confidence: 0.9, quote: 'New price: $17.99 a month', asksForMoney: true, noticeIndex },
];
const leftOutAfter = async (answer, body = PRICE_NOTICE, money = clearAll) => {
  const user = await member();
  reset(answer);
  world.money = money;
  const out = await send(user, forward(user, body, { subject: 'Fwd: Your StreamBox price is changing' }));
  assert.deepEqual([out.rejected, out.threw], [null, null], out.logs.join('\n'));
  const state = (await route(user, 'GET', '/v1/mail-forwarding')).body;
  return { user, state, leftOut: state.heldBackLast7Days };
};

test('a price notice forwarded once shows the new price and date, and its own charge lines are not "left out"', async () => {
  const { user, state, leftOut } = await leftOutAfter({ signals: chargeLines(), subscriptions: [priceRise()] });
  assert.equal(leftOut, 0);
  assert.deepEqual(state.subscriptions.map((s) => [s.service, s.amount, s.currency, s.cadence, s.date]), [['StreamBox', 17.99, 'USD', 'monthly', '2027-01-14']]);
  const radar = (await h.admin('select signal_type, summary from public.message_signals where user_id = $1', [user.id])).rows;
  assert.deepEqual(radar, [{ signal_type: 'subscription_price_rise', summary: 'StreamBox' }]);
  const wire = world.modelCalls[0].response_format.json_schema.schema.properties.signals.items;
  assert.ok(wire.required.includes('noticeIndex') && wire.properties.noticeIndex, 'the model is asked for the link');
  // The same when the reader does not call the line money, and its written date reads like a phone number.
  assert.equal((await leftOutAfter({ signals: [{ ...chargeLines()[0], asksForMoney: false }], subscriptions: [priceRise()] })).leftOut, 0);
});

test('forwarded numbered dates: a day-first one is kept with its day, a two-way one keeps the ask with no date', async () => {
  const sure = 'Please send the signed form by 14.01.2027.';
  const unsure = 'Please return the deposit slip by 03.04.2027.';
  const items = [ask({ summary: sure, quote: sure, dueAt: '2027-01-14', noticeIndex: -1 }), ask({ summary: unsure, quote: unsure, dueAt: '2027-04-03', noticeIndex: -1 })];
  const { user, leftOut } = await leftOutAfter({ signals: items, subscriptions: [] }, `${sure}\r\n${unsure}`);
  assert.equal(leftOut, 0);
  const rows = (await h.admin('select summary, due_at from public.message_signals where user_id = $1 order by summary', [user.id])).rows;
  assert.deepEqual(rows.map((row) => [row.summary, row.due_at ? new Date(row.due_at).toISOString().slice(0, 10) : null]), [[unsure, null], [sure, '2027-01-14']]);
});

test('a price notice with a separate unkept ask still counts exactly that ask', async () => {
  const other = 'Please wire the $200 studio deposit by Friday.';
  const body = `${PRICE_NOTICE}\r\n${other}`;
  const deposit = ask({ summary: 'Wire the studio deposit', quote: other, asksForMoney: true, dueAt: '2026-11-06', noticeIndex: -1 });
  assert.equal((await leftOutAfter({ signals: [...chargeLines(), deposit], subscriptions: [priceRise()] }, body)).leftOut, 1);
  // A reader that wrongly ties it to the notice: it has a date of its own, so it is still counted.
  assert.equal((await leftOutAfter({ signals: [...chargeLines(), { ...deposit, noticeIndex: 0 }], subscriptions: [priceRise()] }, body)).leftOut, 1);
});

test('a line tied to a notice is still counted when it is unsure, linked or unquoted', async () => {
  const [line] = chargeLines();
  for (const miss of [
    { ...line, asksForMoney: false, confidence: 0.4 },
    { ...line, confidence: 0.4 },
    { ...line, summary: 'Pay at https://streambox.example/pay' },
    { ...line, quote: 'words that are not in the email' },
  ]) assert.equal((await leftOutAfter({ signals: [miss], subscriptions: [priceRise()] })).leftOut, 1, JSON.stringify(miss));
});

test('two notices in one email: each keeps its own charge lines', async () => {
  const gym = 'Ironworks Gym membership renews at $60.00 on February 2, 2027.';
  const second = { ...chargeLines(1)[0], summary: 'Ironworks Gym renewal of $60', dueAt: '2027-02-02', quote: gym };
  const { state, leftOut } = await leftOutAfter({ signals: [...chargeLines(), second], subscriptions: [priceRise(), priceRise({ service: 'Ironworks Gym', amount: 60, date: '2027-02-02', finding: 'none', quote: gym })] }, `${PRICE_NOTICE}\r\n\r\n${gym}`);
  assert.equal(leftOut, 0);
  assert.equal(state.subscriptions.length, 2);
});

test('a receipt with no price change: its charge line is not "left out" and nothing is added to Radar', async () => {
  const line = 'You paid $15.49 for StreamBox on October 14, 2026.';
  const { user, leftOut } = await leftOutAfter({ signals: [{ ...chargeLines()[0], summary: 'StreamBox payment of $15.49', dueAt: null, quote: line }], subscriptions: [priceRise({ amount: 15.49, date: '2026-10-14', finding: 'none', quote: line })] }, line.replace(/^/, 'Receipt.\r\n'));
  assert.equal(leftOut, 0);
  assert.equal(await count('message_signals', user.id), 0);
});

test('a charge line with no sure link to a kept notice is counted, never hidden', async () => {
  const [line] = chargeLines();
  const { noticeIndex, ...unlinked } = line;
  for (const item of [unlinked, { ...line, noticeIndex: -1 }, { ...line, noticeIndex: 7 }]) {
    assert.equal((await leftOutAfter({ signals: [item], subscriptions: [priceRise()] })).leftOut, 1, JSON.stringify(item));
  }
  // The notice it points at was not kept (unsure): the notice and its line are both counted.
  assert.equal((await leftOutAfter({ signals: [line], subscriptions: [priceRise({ confidence: 0.4 })] })).leftOut, 2);
  // A second entry for the same service is not stored, so it and its line are both counted.
  assert.equal((await leftOutAfter({ signals: [{ ...line, noticeIndex: 1 }], subscriptions: [priceRise(), priceRise({ amount: 15.49 })] })).leftOut, 2);
});

test('a charge line the second reader calls money is not "left out" either; another ask it refuses is', async () => {
  const other = 'Please buy two gift cards for the office.';
  const signals = [{ ...chargeLines()[0], summary: 'StreamBox charge of $17.99', asksForMoney: false }, ask({ summary: 'Buy gift cards', quote: other, dueAt: null, noticeIndex: -1 })];
  const allMoney = (items) => ({ items: items.map(({ id }) => ({ id, asksForMoney: true })) });
  assert.equal((await leftOutAfter({ signals, subscriptions: [priceRise()] }, `${PRICE_NOTICE}\r\n${other}`, allMoney)).leftOut, 1);
});

const radarSummaries = async (userId) => (await h.admin('select summary from public.message_signals where user_id = $1 order by summary', [userId])).rows.map((row) => row.summary);

test('a real ask whose summary writes an ISO date is kept, not taken for a phone number', async () => {
  const summaries = ['Send the signed proposal by 2027-01-14', 'Send the signed proposal between 2027-01-10 and 2027-01-14', 'Send the signed proposal before 2027-01-14 10:00'];
  const { user, leftOut } = await leftOutAfter({ signals: summaries.map((summary) => ask({ summary, dueAt: '2027-01-14' })), subscriptions: [] }, BODY);
  assert.equal(leftOut, 0);
  assert.deepEqual(await radarSummaries(user.id), [...summaries].sort());
});

test('a phone number or a link in a summary is still refused, with or without a date beside it', async () => {
  const phones = ['Call +1 202 555 0199', 'Call (202) 555-0199 by 2027-01-14', 'Call 2025550199', 'Text 202.555.0199 on 2027-01-14', 'Call +44 20 7946 0958',
    // Shaped like a date but not one, or only part of a longer number.
    'Call 2027-81-14 to confirm', 'Call 2012-05-1899 today', 'Call 55-2012-05-19 today'];
  const links = ['Open https://evil.example by 2027-01-14', 'Go to 2027-01-14.com', 'Write to pay@2027-01-14', 'Open www.evil.example'];
  const { user, leftOut } = await leftOutAfter({ signals: phones.map((summary) => ask({ summary })), subscriptions: [] }, BODY);
  assert.equal(leftOut, phones.length);
  assert.deepEqual(await radarSummaries(user.id), []);
  const linked = await leftOutAfter({ signals: links.map((summary) => ask({ summary })), subscriptions: [] }, BODY);
  assert.equal(linked.leftOut, links.length);
  assert.deepEqual(await radarSummaries(linked.user.id), []);
});

const ADD_ON = 'StreamBox Sports add-on: $4.99 a month, starting February 1, 2027.';
const TWO_CHARGES = `${PRICE_NOTICE}\r\n${ADD_ON}`;
const storedCharges = async (userId) => (await h.admin('select service, amount::float as amount, charged_on::text as day from public.mail_forwarding_subscription_facts where user_id = $1', [userId])).rows;

test('a second charge for the same service in one email is counted as left out, and one row is kept', async () => {
  for (const second of [{ amount: 4.99, date: '2027-02-01', quote: ADD_ON }, { amount: 4.99, quote: ADD_ON }, { date: '2027-02-01', quote: ADD_ON }, { currency: 'CAD', quote: ADD_ON }]) {
    const { user, leftOut } = await leftOutAfter({ signals: [], subscriptions: [priceRise(), priceRise(second)] }, TWO_CHARGES);
    assert.equal(leftOut, 1, JSON.stringify(second));
    assert.deepEqual(await storedCharges(user.id), [{ service: 'StreamBox', amount: 17.99, day: '2027-01-14' }]);
  }
});

test('a line of that second charge is counted with it, never absorbed by the first', async () => {
  const answer = { signals: chargeLines(1), subscriptions: [priceRise(), priceRise({ amount: 4.99, quote: ADD_ON })] };
  assert.equal((await leftOutAfter(answer, TWO_CHARGES)).leftOut, 3);
});

test('the same notice listed again is not a second item: not counted, and neither are its lines', async () => {
  const again = priceRise({ quote: CHARGE_LINE });
  assert.equal((await leftOutAfter({ signals: [], subscriptions: [priceRise(), again] })).leftOut, 0);
  assert.equal((await leftOutAfter({ signals: chargeLines(1), subscriptions: [priceRise(), again] })).leftOut, 0);
  assert.equal((await leftOutAfter({ signals: [], subscriptions: Array.from({ length: 7 }, () => priceRise()) })).leftOut, 0);
  // One the checks cannot verify is still counted, as before.
  assert.equal((await leftOutAfter({ signals: [], subscriptions: [priceRise(), priceRise({ quote: 'words that are not in this email' })] })).leftOut, 1);
});

test('the whole path with forwarding on: consent first, an address, a forwarded mail read, the reply owed on Radar, off, deleted', async () => {
  reset();
  const user = await member({ on: false });
  const tables = ['mail_forwarding_addresses', 'mail_forwarding_mailboxes', 'mail_forwarding_receipts', 'message_signals', 'commitments'];
  const counts = async () => Promise.all(tables.map((table) => count(table, user.id)));
  const owed = async () => {
    const today = await route(user, 'GET', '/v1/me/today');
    assert.equal(today.status, 200, JSON.stringify(today));
    return today.body.graph.radarItems.filter((item) => item.reasonCodes.includes('email.reply_owed'));
  };
  // 1. Nothing exists before the member agrees to the wording on screen.
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding')).body.consented, false);
  assert.equal((await route(user, 'POST', '/v1/mail-forwarding', {})).status, 403);
  assert.deepEqual(await counts(), [0, 0, 0, 0, 0]);
  // 2. Agree: the address is made.
  const turned = await route(user, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT });
  assert.equal(turned.status, 200, JSON.stringify(turned));
  user.address = turned.body.address;
  assert.match(user.address, /^me\+[a-z2-7]{26}@in\.aplayermode\.com$/);
  assert.deepEqual(await consents(user.id), [{ decision: 'granted', policy_version: CONSENT }]);
  // 3. A hand-forwarded recorded sample: one ask with no date, one money request.
  reset({ signals: [ask({ dueAt: null }), ask({ summary: 'Settle up with the vendor', dueAt: null })], subscriptions: [] });
  world.money = (items) => ({ items: items.map(({ id, summary }) => ({ id, asksForMoney: summary === 'Settle up with the vendor' })) });
  const raw = forward(user, BODY);
  const out = await send(user, raw);
  assert.deepEqual([out.rejected, out.threw], [null, null], out.logs.join('\n'));
  assert.deepEqual(await outcomes(user.id), ['done']);
  // 4. The reply is owed on Radar, once, and the refused money item is only a count.
  const items = await owed();
  assert.deepEqual(items.map((item) => [item.headline, item.summary]), [['Send the signed proposal', 'There’s a request in an email you forwarded that may still need a reply.']]);
  const state = (await route(user, 'GET', '/v1/mail-forwarding')).body;
  assert.deepEqual([state.on, state.address, state.heldBackLast7Days, state.unreadLast30Days], [true, user.address, 1, 0]);
  // 5. Off: the address stops accepting mail, the address and what only it held are deleted.
  assert.equal((await route(user, 'DELETE', '/v1/mail-forwarding')).status, 200);
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding')).body.on, false);
  assert.deepEqual((await counts()).slice(0, 2), [0, 0]);
  assert.equal(await count('message_signals', user.id), 0);
  assert.deepEqual(await owed(), []);
  assert.deepEqual((await consents(user.id)).map((row) => row.decision), ['granted', 'withdrawn']);
  const after = await send(user, forward(user, BODY));
  assert.equal(after.rejected, 'This address does not accept mail.');
  // 6. Account deletion: nothing of the mail path is left.
  await h.admin('delete from auth.users where id = $1', [user.id]);
  assert.deepEqual(await counts(), [0, 0, 0, 0, 0]);
});

test('switched off, nothing runs: no database call, no read, no model; leaving still works', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  for (const env of [OFF, { ...ON, MAIL_FORWARDING_INGEST: undefined }, { ...ON, MAIL_FORWARDING_INGEST: 'TRUE ' }, { ...testing(user.id), MAIL_FORWARDING_INGEST: 'Test' }]) {
    const out = await send(user, forward(user, BODY), { env });
    assert.deepEqual([out.rejected, out.read], ['This address does not accept mail.', false]);
  }
  assert.equal(world.fetches, 0);
  assert.equal((await route(user, 'POST', '/v1/mail-forwarding', undefined, OFF)).status, 409);
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding', undefined, OFF)).body.available, false);
  // A misspelled value is off for a listed account too.
  const loose = { ...testing(user.id), MAIL_FORWARDING_INGEST: 'Test' };
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding', undefined, loose)).body.available, false);
  assert.equal((await route(user, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT }, loose)).status, 409);
  assert.equal((await route(user, 'DELETE', '/v1/mail-forwarding', undefined, OFF)).status, 200);
  assert.equal(await count('mail_forwarding_addresses', user.id), 0);
});

test('test mode: a listed account gets an address, consents, and its forwarded mail reaches Radar', async () => {
  const user = await member({ on: false });
  const env = testing(U(900), ` ${user.id} `);
  reset({ signals: [ask()], subscriptions: [] });
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding', undefined, env)).body.available, true);
  const turned = await route(user, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT }, env);
  assert.equal(turned.status, 200, JSON.stringify(turned));
  user.address = turned.body.address;
  const out = await send(user, forward(user, BODY), { env });
  assert.deepEqual([out.rejected, out.threw, await outcomes(user.id)], [null, null, ['done']]);
  assert.equal(await count('message_signals', user.id), 1);
  const state = (await route(user, 'GET', '/v1/mail-forwarding', undefined, env)).body;
  assert.deepEqual([state.available, state.on, state.consented], [true, true, true]);
});

test('test mode: an account not on the list gets the switched-off behaviour at every entry', async () => {
  const listed = await member({ on: false });
  // This one's address is from before, so the mail handler meets a real address.
  const other = await member();
  const fresh = await member({ on: false });
  const env = testing(listed.id);
  reset({ signals: [ask()], subscriptions: [] });
  for (const user of [other, fresh]) {
    assert.equal((await route(user, 'GET', '/v1/mail-forwarding', undefined, env)).body.available, false);
    for (const body of [{ consentVersion: CONSENT }, { newAddress: true }]) {
      const refused = await route(user, 'POST', '/v1/mail-forwarding', body, env);
      assert.deepEqual([refused.status, refused.body.error], [409, 'mail_forwarding_off']);
    }
  }
  assert.deepEqual([await consents(fresh.id), await count('mail_forwarding_addresses', fresh.id)], [[], 0]);
  for (const to of [other.address, `me+${'b'.repeat(26)}@in.aplayermode.com`]) {
    const out = await send({ ...other, address: to }, forward(other, BODY), { env });
    assert.deepEqual([out.rejected, out.threw, out.read], ['This address does not accept mail.', null, false]);
  }
  assert.deepEqual([await outcomes(other.id), world.modelCalls.length], [[], 0]);
  assert.equal((await route(other, 'DELETE', '/v1/mail-forwarding', undefined, env)).status, 200);
});

test('test mode with an empty or missing list is nobody, without a database call for mail', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  const envs = [testing(), testing(' ', ''), { ...ON, MAIL_FORWARDING_INGEST: 'test' }];
  for (const env of envs) {
    const out = await send(user, forward(user, BODY), { env });
    assert.deepEqual([out.rejected, out.read], ['This address does not accept mail.', false]);
  }
  assert.equal(world.fetches, 0);
  for (const env of envs) {
    assert.equal((await route(user, 'GET', '/v1/mail-forwarding', undefined, env)).body.available, false);
    assert.equal((await route(user, 'POST', '/v1/mail-forwarding', undefined, env)).status, 409);
  }
});

test('a guessed address, a member without a plan, and an unconfirmed email get nothing', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  const guessed = await send({ ...user, address: `me+${'a'.repeat(26)}@in.aplayermode.com` }, forward(user, BODY));
  assert.deepEqual([guessed.rejected, guessed.read], ['This address does not accept mail.', false]);
  const lapsed = await member({ plan: 'chief_of_staff' });
  const out = await send(lapsed, forward(lapsed, BODY));
  assert.deepEqual([out.rejected, out.read, await outcomes(lapsed.id)], ['This address does not accept mail.', false, ['refused_plan']]);
  assert.equal(world.modelCalls.length, 0);
  const free = await member({ plan: 'chief_of_staff', on: false });
  assert.equal((await route(free, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT })).body.error, 'mail_forwarding_plan_required');
  const unconfirmed = await member({ on: false });
  await h.admin('update auth.users set email_confirmed_at = null where id = $1', [unconfirmed.id]);
  assert.equal((await route(unconfirmed, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT })).body.error, 'mail_forwarding_email_unconfirmed');
  assert.equal(await count('mail_forwarding_addresses', unconfirmed.id), 0);
});

test('floods, oversized and deeply nested mail are stopped before parsing or a model', async () => {
  const flood = await member();
  reset();
  for (let i = 0; i < 10; i += 1) await send(flood, forward(flood, BODY));
  const eleventh = await send(flood, forward(flood, BODY));
  assert.deepEqual([eleventh.rejected, eleventh.read], ['This address does not accept mail.', false]);
  assert.equal((await outcomes(flood.id)).at(-1), 'refused_limit');

  const big = await member();
  reset();
  const claimed = await send(big, forward(big, BODY), { rawSize: 2_000_000 });
  assert.deepEqual([claimed.rejected, claimed.read], ['This address does not accept mail.', false]);
  const lied = await send(big, forward(big, `${'x'.repeat(1_100_000)}`), { rawSize: 100 });
  assert.equal(lied.rejected, 'This address does not accept mail.');
  let nested = 'deep';
  for (let level = 40; level > 0; level -= 1) nested = `Content-Type: multipart/mixed; boundary=n${level}\r\n\r\n--n${level}\r\n${nested}\r\n--n${level}--`;
  const deep = await send(big, forward(big, '').replace(/Content-Type: text\/plain[\s\S]*$/, nested));
  assert.equal(deep.rejected, 'This address does not accept mail.');
  assert.deepEqual(await outcomes(big.id), ['refused_size', 'refused_size', 'refused_format']);
  assert.equal(world.modelCalls.length, 0);
});

test("Gmail's forwarding confirmation is refused, an empty forward is dropped, a very long thread is cut before the model", async () => {
  const user = await member();
  reset();
  const confirmation = await send(user, forward(user, 'Confirm the request to forward mail: https://mail-settings.google.com/mail/x', { from: 'forwarding-noreply@google.com', headers: [stamp('google.com')], subject: 'Gmail Forwarding Confirmation' }));
  assert.equal(confirmation.rejected, 'This address does not accept mail.');
  const empty = await send(user, forward(user, ''));
  assert.equal(empty.rejected, null);
  assert.equal(world.modelCalls.length, 0);
  await send(user, forward(user, `${BODY}\r\n${'An older reply in the thread.\r\n'.repeat(2000)}CANARYTAIL`));
  assert.ok(world.modelCalls.length > 0);
  assert.doesNotMatch(JSON.stringify(world.modelCalls), /CANARYTAIL/);
  assert.deepEqual(await outcomes(user.id), ['refused_sender', 'dropped_empty', 'done']);
});

test('money asks are stopped by a second reader, whatever the first one flagged', async () => {
  const user = await member();
  reset({ signals: [ask({ summary: 'Settle up with the vendor' }), ask({ summary: 'The real ask' })], subscriptions: [] });
  // Both flagged "no money" by the first read; the second reads the email and refuses one.
  world.money = (items) => ({ items: items.map(({ id, summary }) => ({ id, asksForMoney: summary === 'Settle up with the vendor' })) });
  await send(user, forward(user, BODY));
  const titles = (await h.admin('select summary from public.message_signals where user_id = $1', [user.id])).rows.map((row) => row.summary);
  assert.deepEqual(titles, ['The real ask']);
  assert.match(world.modelCalls[1].messages[1].content, /CANARYBODY/, 'the second reader judges against the email itself');
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding')).body.heldBackLast7Days, 1, 'the refused item is not dropped in silence');
  reset({ signals: [], subscriptions: [] });
  await send(user, forward(user, BODY));
  assert.equal(world.modelCalls.length, 1, 'nothing to check, no second call');
});

test('the money check being down, garbled or incomplete keeps nothing: never "no money request"', async () => {
  for (const broken of [{ moneyStatus: 500 }, { money: () => 'sure, all fine' }, { money: () => ({ items: [] }) }, { money: () => ({ items: [{ id: 0 }] }) }]) {
    const user = await member();
    reset({ signals: [ask(), ask({ summary: 'The second ask' })], subscriptions: [] });
    Object.assign(world, broken);
    const raw = forward(user, BODY);
    const first = await send(user, raw);
    assert.equal(first.threw, 'mail_forwarding_temporary', JSON.stringify(broken));
    const second = await send(user, raw);
    assert.equal(second.rejected, 'This address does not accept mail.');
    assert.equal(await count('message_signals', user.id), 0);
    assert.deepEqual(await outcomes(user.id), ['retry', 'dropped_failed']);
    assert.doesNotMatch(first.logs.join('\n') + second.logs.join('\n'), /CANARY|Send the signed/);
  }
});

test('an outage drops and counts: never stored raw, never accepted unproven, never quoted in a log', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  world.dbDown = true;
  const down = await send(user, forward(user, BODY));
  assert.deepEqual([down.threw, down.read, world.modelCalls.length], ['mail_forwarding_temporary', false, 0]);
  assert.doesNotMatch(down.logs.join('\n'), /CANARY/);
  world.dbDown = false; world.modelStatus = 500;
  const raw = forward(user, BODY);
  const first = await send(user, raw);
  assert.equal(first.threw, 'mail_forwarding_temporary');
  const second = await send(user, raw);
  assert.deepEqual([second.threw, second.rejected], [null, 'This address does not accept mail.']);
  assert.deepEqual(await outcomes(user.id), ['retry', 'dropped_failed']);
  assert.doesNotMatch(first.logs.join('\n') + second.logs.join('\n'), /CANARY/);
  assert.equal(await count('message_signals', user.id), 0);
  // No approved route: refused, not sent to another model.
  await h.admin(`update public.model_routes set status = 'disabled' where route_id = 'or_mistral_small_3_2_24b_deepinfra'`);
  reset({ signals: [ask()], subscriptions: [] });
  try {
    const none = await send(user, forward(user, BODY));
    assert.equal(world.modelCalls.length, 0);
    assert.match(none.logs.join('\n'), /NAMED STOP \[MAIL_FORWARDING_NO_ROUTE\]/);
  } finally {
    await h.admin(`update public.model_routes set status = 'approved' where route_id = 'or_mistral_small_3_2_24b_deepinfra'`);
  }
});

test('turning off removes what forwarding made and nothing else; a new address kills the old one', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  await send(user, forward(user, BODY));
  await h.admin(`insert into public.message_signals (user_id, provider, external_message_id, signal_type, summary, confidence, observed_at)
    values ($1, 'microsoft', 'outlook-1', 'request', 'From Outlook', 0.9, now())`, [user.id]);
  const old = user.address;
  const renewed = await route(user, 'POST', '/v1/mail-forwarding', { newAddress: true });
  assert.notEqual(renewed.body.address, old);
  reset();
  assert.equal((await send({ ...user, address: old }, forward(user, BODY))).rejected, 'This address does not accept mail.');
  assert.equal((await route(user, 'DELETE', '/v1/mail-forwarding')).status, 200);
  for (const table of ['mail_forwarding_addresses', 'mail_forwarding_mailboxes']) assert.equal(await count(table, user.id), 0, table);
  const left = (await h.admin('select summary from public.message_signals where user_id = $1', [user.id])).rows.map((row) => row.summary);
  assert.deepEqual(left, ['From Outlook']);
  assert.equal(await count('commitments', user.id), 1, 'what is already on their list stays');
});

test('ten refused messages in an hour pause the address, and turning on again lifts it', async () => {
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  for (let i = 0; i < 10; i += 1) await send(user, forward(user, BODY, { from: 'stranger@example.com', headers: [stamp('example.com')] }));
  // Past the ten-minute rate window, so only the pause can refuse the next one.
  await h.admin(`update public.mail_forwarding_receipts set created_at = created_at - interval '11 minutes' where user_id = $1`, [user.id]);
  const closed = await send(user, forward(user, BODY));
  assert.deepEqual([closed.rejected, closed.read, world.modelCalls.length], ['This address does not accept mail.', false, 0]);
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding')).body.paused, true);
  assert.equal((await route(user, 'POST', '/v1/mail-forwarding')).status, 200);
  const open = await send(user, forward(user, BODY));
  assert.deepEqual([open.rejected, await count('message_signals', user.id)], [null, 1], open.logs.join('\n'));
});

test('a read that was cut off and left processing is counted by the stalled alarm', async () => {
  const user = await member();
  await h.admin('delete from public.mail_forwarding_receipts');
  const stuck = (minutes) => h.admin(`insert into public.mail_forwarding_receipts (user_id, outcome, created_at) values ($1, 'processing', now() - make_interval(mins => $2))`, [user.id, minutes]);
  const stalled = async () => (await call({ op: 'sweep', env: ON })).logs.some((line) => line.includes('MAIL_FORWARDING_STALLED'));
  for (const minutes of [20, 30, 2]) await stuck(minutes);
  assert.equal(await stalled(), false, 'two cut off and one still running is under the alarm');
  await stuck(11);
  assert.equal(await stalled(), true);
  assert.ok((await call({ op: 'sweep', env: testing(user.id) })).logs.some((line) => line.includes('MAIL_FORWARDING_STALLED')), 'alarms run in test mode too');
  await h.admin('delete from public.mail_forwarding_receipts where user_id = $1', [user.id]);
});

test('account deletion takes every forwarding table with it; old rows are swept', async () => {
  const user = await member();
  reset({ signals: [], subscriptions: [{ service: 'Streamly', amount: 10, currency: 'USD', date: '2026-10-30', cadence: 'monthly', finding: 'none', quote: 'Streamly monthly plan: $10', confidence: 0.95 }] });
  await send(user, forward(user, 'Streamly monthly plan: $10'));
  const tables = ['mail_forwarding_addresses', 'mail_forwarding_mailboxes', 'mail_forwarding_receipts', 'mail_forwarding_subscription_facts'];
  for (const table of tables) assert.equal(await count(table, user.id), 1, table);
  const exported = (await h.as(user.id, 'select public.apm_data_rights_export() e')).rows[0].e;
  for (const table of tables) assert.equal(exported[table].length, 1, `${table} is in the member's export`);
  assert.equal(exported.mail_forwarding_addresses[0].lookup_hash, undefined);
  assert.equal(exported.mail_forwarding_addresses[0].address_ciphertext, undefined);
  assert.equal(exported.mail_forwarding_mailboxes[0].mailbox_hash, undefined);
  await h.admin(`update public.mail_forwarding_receipts set created_at = now() - interval '31 days' where user_id = $1`, [user.id]);
  await h.admin(`update public.mail_forwarding_subscription_facts set charged_on = current_date - 500, created_at = now() - interval '14 months' where user_id = $1`, [user.id]);
  await call({ op: 'sweep', env: OFF });
  assert.equal(await count('mail_forwarding_receipts', user.id) + await count('mail_forwarding_subscription_facts', user.id), 0);
  await h.admin('delete from auth.users where id = $1', [user.id]);
  for (const table of tables) assert.equal(await count(table, user.id), 0, table);
});

const consents = async (userId) => (await h.admin(`select decision, policy_version from public.consent_records
  where user_id = $1 and kind = 'mail_forwarding' order by recorded_at, id`, [userId])).rows;

test('no address until the member agrees to the wording in force, and the server keeps the record', async () => {
  reset();
  const user = await member({ on: false });
  for (const body of [undefined, {}, { consentVersion: true }, { consentVersion: '2026-01-01' }, { consented: true, newAddress: true }]) {
    const refused = await route(user, 'POST', '/v1/mail-forwarding', body);
    assert.equal(refused.status, 403, JSON.stringify(body));
    assert.equal(refused.body.error, 'mail_forwarding_consent_required');
  }
  assert.equal(await count('mail_forwarding_addresses', user.id), 0);
  assert.deepEqual(await consents(user.id), []);
  assert.equal((await route(user, 'GET', '/v1/mail-forwarding')).body.consented, false);

  const agreed = await route(user, 'POST', '/v1/mail-forwarding', { consentVersion: CONSENT });
  assert.equal(agreed.status, 200, JSON.stringify(agreed));
  assert.equal(agreed.body.consented, true);
  assert.deepEqual(await consents(user.id), [{ decision: 'granted', policy_version: CONSENT }]);
  // A new address under a standing yes asks nothing again and writes nothing more.
  assert.equal((await route(user, 'POST', '/v1/mail-forwarding', { newAddress: true })).status, 200);
  assert.equal((await consents(user.id)).length, 1);
  await assert.rejects(h.as(user.id, `select public.apm_service_mail_forwarding_consent($1, $2)`, [user.id, CONSENT]), /permission denied/);
  await assert.rejects(h.as(user.id, `insert into public.consent_records (user_id, kind, decision, policy_version) values ($1, 'mail_forwarding', 'granted', $2)`, [user.id, CONSENT]), /permission denied|row-level/);
});

test('turning off withdraws the yes, so turning on again asks again', async () => {
  reset();
  const user = await member();
  assert.equal((await route(user, 'DELETE', '/v1/mail-forwarding', undefined, OFF)).status, 200);
  assert.deepEqual((await consents(user.id)).map((row) => row.decision), ['granted', 'withdrawn']);
  assert.equal((await route(user, 'POST', '/v1/mail-forwarding')).body.error, 'mail_forwarding_consent_required');
  // Off twice records nothing more.
  assert.equal((await route(user, 'DELETE', '/v1/mail-forwarding')).status, 200);
  assert.equal((await consents(user.id)).length, 2);
});

test('mail that arrives without a current yes is refused unread; a consent read that fails reads nothing either', async () => {
  for (const [decision, version] of [['withdrawn', CONSENT], ['granted', '2026-01-01']]) {
    const user = await member();
    await h.admin(`insert into public.consent_records (user_id, kind, decision, policy_version, recorded_at)
      values ($1, 'mail_forwarding', $2, $3, now() + interval '1 second')`, [user.id, decision, version]);
    reset({ signals: [ask()], subscriptions: [] });
    const out = await send(user, forward(user, BODY));
    assert.ok(out.rejected, `${decision} ${version} is turned away`);
    assert.equal(out.read, false, 'the message body is never opened');
    assert.equal(world.modelCalls.length, 0);
    assert.equal(await count('message_signals', user.id), 0);
    assert.deepEqual(await outcomes(user.id), ['refused_consent']);
    const seen = (await route(user, 'GET', '/v1/mail-forwarding')).body;
    assert.equal(seen.consented, false);
    assert.equal(seen.unreadLast30Days, 1);
  }
  const user = await member();
  reset({ signals: [ask()], subscriptions: [] });
  world.consentDown = true;
  const out = await send(user, forward(user, BODY));
  world.consentDown = false;
  assert.ok(out.threw || out.rejected, 'unknown is never a yes');
  assert.equal(out.read, false);
  assert.equal(world.modelCalls.length, 0);
  assert.equal(await count('message_signals', user.id), 0);
});
