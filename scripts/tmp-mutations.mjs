// Temporary: undoes each fix in turn on a CI runner and records which test goes red. Never merged.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const API = 'services/api/src/mailForwarding.ts';
const EMAIL = 'services/api/src/connectors/email.ts';
const tests = {
  api: ['node --test test/mail-forwarding-workerd.test.mjs', 'services/api'],
  radar: ['npm run test', 'packages/radar'],
  words: ['node --test test/mail-forwarding-words.test.mjs', 'apps/mobile'],
};
const mutations = [
  ['held count stored as 0', API, 'JSON.stringify({ held_back: heldBack })', 'JSON.stringify({ held_back: 0 })', 'api'],
  ['code checks report nothing left out', API, "heldBack: list('signals').length + list('subscriptions').length - signals.length - subscriptions.length", 'heldBack: 0', 'api'],
  ['money second read removed', API, 'const signals = await dropMoneyAsks(env, userId, source, found.signals);', 'const signals = found.signals;', 'api'],
  ['quote-in-the-email check removed (mail text invents an ask)', API, 'quoted(item?.quote) && item.asksForMoney === false', 'item.asksForMoney === false', 'api'],
  ['first read off the pinned mail route', EMAIL, "userId: input.userId,\n    suiteMail: true,\n    task: {\n      taskType: 'forwarded_mail_signals'", "userId: input.userId,\n    suiteMail: false,\n    task: {\n      taskType: 'forwarded_mail_signals'", 'api'],
  ['money read off the pinned mail route', API, 'userId, suiteMail: true,', 'userId, suiteMail: false,', 'api'],
  ['switch shipped on in one environment', 'services/api/wrangler.jsonc', '"MAIL_FORWARDING_INGEST": "false"', '"MAIL_FORWARDING_INGEST": "true"', 'api'],
  ['switch read as on unless it says false', API, "env.MAIL_FORWARDING_INGEST === 'true'", "env.MAIL_FORWARDING_INGEST !== 'false'", 'api'],
  ['turning off keeps what forwarding read', 'services/api/migrations/0127_mail_forwarding_consent.sql', 'perform public.apm_service_mail_forwarding_wipe(p_user_id);\n  insert into public.consent_records', 'insert into public.consent_records', 'api'],
  ['any consent version accepted', API, 'if (consentVersion !== MAIL_FORWARDING_CONSENT_VERSION) throw', 'if (false) throw', 'api'],
  ['unfinished reads counted as left out', API, '&outcome=eq.done&held_back=gt.0', '&held_back=gt.0', 'api'],
  ['left-out count never ages out', API, 'const week = new Date(Date.now() - 7 * 86_400_000)', 'const week = new Date(Date.now() - 70 * 86_400_000)', 'api'],
  ['forwarded ask never owed a reply', 'packages/radar/src/index.ts', '(!signal.externalThreadId && !forwarded)', '!signal.externalThreadId', 'radar'],
  ['forwarded ask shown twice when due soon', 'packages/radar/src/index.ts', 'if (forwarded && days !== undefined && days <= 7) continue;', '', 'radar'],
  ['notice taken off Radar', 'apps/mobile/app/(tabs)/radar.tsx', '<ForwardedHeldBack />', '', 'words'],
  ['notice taken off the forwarding screen', 'apps/mobile/app/settings/privacy/forwarding.tsx', '{state?.on ? <HeldBackNotice count={state.heldBackLast7Days} /> : null}', '', 'words'],
];

function run(name) {
  const [command, cwd] = tests[name];
  const out = spawnSync(command, { cwd, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const text = `${out.stdout}${out.stderr}`;
  const red = [...text.matchAll(/^not ok \d+ - (.*)$/gm)].map((m) => m[1]);
  return { status: out.status, red, text };
}

let bad = 0;
for (const name of Object.keys(tests)) {
  const base = run(name);
  console.log(`MUT|baseline ${name}|exit ${base.status}|${base.red.join(' ; ')}`);
  if (base.status !== 0) { bad += 1; console.log(base.text.slice(-4000)); }
}
for (const [label, file, from, to, test] of mutations) {
  const original = readFileSync(file, 'utf8');
  if (!original.includes(from)) { console.log(`MUT|${label}|NO MATCH in ${file}`); bad += 1; continue; }
  writeFileSync(file, original.replace(from, () => to));
  const result = run(test);
  writeFileSync(file, original);
  const proven = result.status !== 0;
  if (!proven) bad += 1;
  console.log(`MUT|${label}|${proven ? 'RED' : 'GREEN (not proven)'}|${result.red.slice(0, 3).join(' ; ') || (proven ? result.text.split('\n').find((l) => /error/i.test(l)) : '')}`);
}
console.log(`MUT|done|${mutations.length} mutations|${bad} problems`);
process.exit(bad ? 1 : 0);
