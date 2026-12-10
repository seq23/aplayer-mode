// The Outlook HTML-body reader runs on the Workers platform's HTMLRewriter, so it is tested
// inside workerd itself (Miniflare), never against a stand-in parser. The real email.ts is
// bundled into a test Worker: htmlToText is called directly, and fetchMicrosoftMessages is
// called with Graph answered by a stub, so the async body path, the draft filter and the
// 16,000-character cap are proven end to end. Fixtures are invented; no real person's mail.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const connectors = fileURLToPath(new URL('../src/connectors/', import.meta.url));
const WORKER = `
import { htmlToText, fetchMicrosoftMessages, MAX_BODY_CHARS } from './email.ts';
export default {
  async fetch(request) {
    const input = await request.json();
    if (input.op === 'text') return Response.json({ text: await htmlToText(input.html) });
    const realFetch = globalThis.fetch;
    const seen = [];
    globalThis.fetch = async (url, init) => { seen.push({ url: String(url), prefer: new Headers(init?.headers).get('prefer') }); return Response.json({ value: input.graph }); };
    try { return Response.json({ messages: await fetchMicrosoftMessages('token', 25), seen, max: MAX_BODY_CHARS }); }
    finally { globalThis.fetch = realFetch; }
  },
};`;

let mf;
test.before(async () => {
  const bundle = await build({ stdin: { contents: WORKER, resolveDir: connectors, loader: 'js' }, bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'error' });
  mf = new Miniflare(convertV4MiniflareOptions({ modules: true, compatibilityDate: '2026-10-06', compatibilityFlags: ['nodejs_compat'], script: bundle.outputFiles[0].text }));
});
test.after(async () => { await mf?.dispose(); });

const call = async (body) => (await mf.dispatchFetch('http://worker.test/', { method: 'POST', body: JSON.stringify(body) })).json();
const text = async (html) => (await call({ op: 'text', html })).text;

test('workerd: script and style bodies never reach the text, in any letter case', async () => {
  assert.equal(await text('<p>Practice moved to 4pm</p><SCRIPT type="text/javascript">steal("cookie")</SCRIPT><p>Bring the permission slip</p>'), 'Practice moved to 4pm Bring the permission slip');
  assert.equal(await text('<Style>.x{color:red}</Style><p>Field trip Friday</p><style >p{}</style >'), 'Field trip Friday');
  assert.equal(await text('<p>Hi</p><script>var s = "</p><p>leak";</script ><p>there</p>'), 'Hi there');
  assert.equal(await text('<p>Hi</p><script>if (a < b) { leak() }</script><p>there</p>'), 'Hi there');
});

test('workerd: an unclosed script hides everything after it; comments and attributes never become text', async () => {
  assert.equal(await text('<p>Game at noon</p><script>leak(); <p>still script</p>'), 'Game at noon');
  assert.equal(await text('<p>Bus at 7</p><!-- internal note: leak --><p>Gym bag</p>'), 'Bus at 7 Gym bag');
  assert.equal(await text('<a title="a > b leak" href="https://example.test/?q=1>2">Sign the form</a>'), 'Sign the form');
});

test('workerd: every tag is a word break and the visible text is kept whole', async () => {
  assert.equal(await text('<div><p>Pick up</p><p>at 3</p></div>Thanks<br>Coach'), 'Pick up at 3 Thanks Coach');
  assert.equal(await text('plain words, no tags'), 'plain words, no tags');
  assert.equal(await text(''), '');
});

test('workerd: fetchMicrosoftMessages reads HTML bodies through HTMLRewriter, drops drafts, caps the body at 16,000 chars', async () => {
  const long = `<p>${'word '.repeat(5_000)}</p><script>${'leak '.repeat(10)}</script>`;
  const graph = [
    { id: 'm1', conversationId: 't1', subject: 'Practice', receivedDateTime: '2026-12-01T08:00:00Z', isDraft: false, from: { emailAddress: { address: 'coach@example.test' } }, body: { contentType: 'html', content: '<p>Practice moved</p><SCRIPT>leak()</SCRIPT>' } },
    { id: 'm2', isDraft: true, body: { contentType: 'html', content: '<p>draft</p>' } },
    { id: 'm3', isDraft: false, body: { contentType: 'HTML', content: long } },
    { id: 'm4', isDraft: false, body: { contentType: 'text', content: '<b>kept as sent</b>' } },
  ];
  const { messages, seen, max } = await call({ op: 'outlook', graph });
  assert.equal(max, 16_000);
  assert.deepEqual(messages.map((m) => m.externalMessageId), ['m1', 'm3', 'm4']);
  assert.equal(messages[0].body, 'Practice moved');
  assert.equal(messages[0].from, 'coach@example.test');
  assert.equal(messages[1].body.length, 16_000);
  assert.ok(!messages.some((m) => /leak/.test(m.body)));
  assert.equal(messages[2].body, '<b>kept as sent</b>');
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /^https:\/\/graph\.microsoft\.com\/v1\.0\/me\/messages\?/);
});

test('outage: with no HTMLRewriter the read is refused, never an empty body passed on', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'apm-html-outage-'));
  try {
    await build({ entryPoints: { email: join(connectors, 'email.ts') }, bundle: true, format: 'esm', platform: 'neutral', outdir: outDir, logLevel: 'silent' });
    const email = await import(pathToFileURL(join(outDir, 'email.js')).href);
    assert.equal(typeof globalThis.HTMLRewriter, 'undefined');
    await assert.rejects(email.htmlToText('<p>hi</p>'));
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ value: [{ id: 'm1', isDraft: false, body: { contentType: 'html', content: '<p>hi</p>' } }] });
    try { await assert.rejects(email.fetchMicrosoftMessages('token', 25)); }
    finally { globalThis.fetch = realFetch; }
  } finally { await rm(outDir, { recursive: true, force: true }); }
});
