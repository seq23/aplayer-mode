// Throwaway: undo each sign-in fix in turn and prove its test goes red. Runs on the runner only.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(process.env.GITHUB_WORKSPACE, 'apps/mobile');
const OPTS = 'src/auth/signInOptions.ts';
const HOOK = 'src/auth/useResendWait.ts';
const BOX = 'src/components/intake/AccountPanel.tsx';
const PAGE = 'app/billing/return.tsx';
const LIMITS = 'test/sign-in-limits.test.mjs';
const NEWS = 'test/whats-new.test.mjs';

const rows = [
  ['refusals are told apart by the error code', OPTS, "if (code !== 'over_email_send_rate_limit') return undefined;", '', LIMITS, 'the code decides'],
  ['sign-in box locks Resend once a code goes', BOX, "setStage('code'); resend.sent();", "setStage('code');", LIMITS, 'after a code goes'],
  ['pay-first page locks Resend once a code goes', PAGE, '\n    resend.sent();\n', '\n', LIMITS, 'after a code goes'],
  ['the wait is 60 seconds', OPTS, 'EMAIL_CODE_WAIT_SECONDS = 60', 'EMAIL_CODE_WAIT_SECONDS = 30', LIMITS, 'after a code goes'],
  ['the hourly message offers Apple on iPhone', BOX, '{resend.hourly ? otherWays : null}', '{null}', LIMITS, 'puts Apple under the hourly message'],
  ['no other way is promised where none exists', OPTS, "${another ? ', or use another way to sign in' : ''}", ', or use another way to sign in', LIMITS, 'the two mail limits'],
  ['an answered error is never called offline', OPTS, "if (!status && /network", 'if (/network', LIMITS, 'never claims a cause'],
  ['the wait counts to a clock time', HOOK, 'setTimeout(() => setNow(Date.now()), 1000)', 'setTimeout(() => setNow(now + 1000), 1000)', LIMITS, 'the wait runs while the person is away'],
  ["too soon uses the service's seconds", OPTS, 'Math.max(1, Number(wait[1]))', '60', LIMITS, 'the two mail limits|one second|too soon'],
  ['sign-in box acts on the refusal', BOX, " resend.refused(cause); }", ' }', LIMITS, 'too soon|hourly limit'],
  ['pay-first page acts on the refusal', PAGE, ' resend.refused(cause); }', ' }', LIMITS, 'too soon|hourly limit'],
  ['the next try clears the old refusal', BOX, ' resend.clear();', '', LIMITS, 'the next try takes'],
  ['sign-in box drops the too-soon sentence when the wait ends', BOX, "{error && error !== resend.stale ? <Reason>{error}</Reason> : null}\n        {resend.hourly", "{error ? <Reason>{error}</Reason> : null}\n        {resend.hourly", LIMITS, 'too soon'],
  ['pay-first page drops the too-soon sentence when the wait ends', PAGE, 'error !== resend.stale', 'true', LIMITS, 'too soon'],
  ['a shorter Play line is allowed only with its Apple lines', NEWS, "  '• Birthdays and plan status now show correctly.': [\n    '• Birthdays saved without a year now show correctly.',\n    '• Your plan status now shows correctly, with a retry if it cannot be read.',\n  ],\n", '', NEWS, 'written for the shipping version'],
  ['the address may break at @ or a dot', BOX, "email.replace(/[@.]/g, '$&\\u200B')", 'email', LIMITS, 'inside the margin'],
  ['"Use a different email" is held inside the row', BOX, "<View style={{ maxWidth: '100%' }}><LinkButton label=\"Use a different email\"", '<View><LinkButton label="Use a different email"', LIMITS, 'inside the margin'],
  ['the signed-out claim screen keeps the checkout it holds', PAGE, 'setPending((was) => (was?.id === waiting.id ? was : waiting));', 'setPending(waiting);', LIMITS, 'then stays still'],
];

const run =(file, pattern) => {
  const r = spawnSync('node', ['--test', '--test-reporter=tap', `--test-name-pattern=${pattern}`, file], { cwd: app, encoding: 'utf8', timeout: 180000 });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const n = (word) => Number(out.match(new RegExp(`^# ${word} (\\d+)$`, 'm'))?.[1] ?? -1);
  const why = out.split('\n').find((l) => /^\s+error:|AssertionError|Build failed/.test(l))?.trim() ?? '';
  const whyNext = why.startsWith('error: |') ? out.split('\n')[out.split('\n').findIndex((l) => l.trim() === why) + 1]?.trim() : '';
  return { status: r.status, pass: n('pass'), fail: n('fail'), why: `${why} ${whyNext}`.trim().slice(0, 200), out };
};

let bad = 0;
rows.forEach(([what, file, find, put, test, pattern], i) => {
  const path = join(app, file);
  const before = readFileSync(path, 'utf8');
  const hits = before.split(find).length - 1;
  if (hits !== 1) { bad += 1; console.log(`ROW ${i + 1} BROKEN: "${what}": the line is there ${hits} times`); return; }
  const clean = run(test, pattern);
  if (clean.status !== 0 || clean.fail !== 0 || clean.pass < 1) {
    bad += 1;
    console.log(`ROW ${i + 1} NOT GREEN BEFORE: "${what}": pass ${clean.pass} fail ${clean.fail} ${clean.why}`);
    console.log(clean.out.slice(-3000));
    return;
  }
  writeFileSync(path, before.split(find).join(put));
  const broken = run(test, pattern);
  writeFileSync(path, before);
  const red = broken.fail > 0 && !/Build failed/.test(broken.out);
  if (!red) bad += 1;
  console.log(`ROW ${i + 1} ${red ? 'RED' : 'STAYED GREEN'}: "${what}" | green before: pass ${clean.pass} | broken: pass ${broken.pass} fail ${broken.fail} | ${broken.why}`);
});
console.log(`MUTATIONS ${rows.length} rows, ${bad} not proven`);
process.exit(bad ? 1 : 0);
