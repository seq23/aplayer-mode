"""Undo each fix in turn, run the new test file, record what went red, put the file back byte for byte."""
import re
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'apps/mobile'
TEST = 'test/offline-sign-in.test.mjs'
SESSION, CLIENT = 'src/state/session.tsx', 'src/auth/supabase.ts'
GATE, LAYOUT, JOIN = 'src/components/OfflineGate.tsx', 'app/_layout.tsx', 'app/join.tsx'
MUTATIONS = [
    ('unreached server treated as an answer', SESSION, '      if (unreached) return;\n', ''),
    ('offline is never set', SESSION, 'setOffline(unreached);', 'setOffline(false);'),
    ('any sign-in error counts as offline', SESSION, 'const unreached = isAuthRetryableFetchError(sessionError);', 'const unreached = Boolean(sessionError);'),
    ('the empty first event signs her out', SESSION, "      if (event === 'INITIAL_SESSION' && !nextSession) return;\n", ''),
    ('a later answer does not clear offline', SESSION, '      setOffline(false);\n      setError(undefined);\n', '      setError(undefined);\n'),
    ('Try again keeps the old client', SESSION, '        await resetSupabaseClient();\n', ''),
    ('reset does not drop the client', CLIENT, '  client = null;\n', ''),
    ('reset does not stop the old client', CLIENT, '  await old?.auth.dispose();\n', ''),
    ('the offline screen never draws', GATE, 'if (!offline) return null;', 'return null;'),
    ('the offline screen is not mounted', LAYOUT, '        <OfflineGate />\n', ''),
    ('join: no header', JOIN, '        <Stack.Screen options={{ headerShown: true', '        <Ignored options={{ headerShown: true'),
    ('join: Back always goes back', JOIN, "(router.canGoBack() ? router.back() : router.replace('/'))", 'router.back()'),
    ('join: full-bleed screen again', JOIN, '<Screen eyebrow={copy.eyebrow} title={copy.title}>', '<Screen fullBleed eyebrow={copy.eyebrow} title={copy.title}>'),
    ('join: Back flush against the edge', JOIN, '<View style={{ paddingHorizontal: spacing.md }}>', '<View>'),
]


def run():
    result = subprocess.run(['node', '--test', '--test-timeout=60000', '--test-reporter=tap', TEST], cwd=root, capture_output=True, text=True, timeout=600)
    red = re.findall(r'^not ok \d+ - (.*)$', result.stdout, re.M)
    totals = dict(re.findall(r'^# (pass|fail) (\d+)$', result.stdout, re.M))
    return totals, red, result.stdout


bad = []
totals, red, out = run()
print('unmutated', totals, red)
if red or totals.get('pass', '0') == '0':
    print(out[-6000:])
    raise SystemExit('NOT PROVEN: unmutated is not green')
for label, rel, old, new in MUTATIONS:
    path = root / rel
    original = path.read_bytes()
    text = original.decode()
    assert text.count(old) == 1, (label, text.count(old))
    try:
        path.write_text(text.replace(old, new))
        totals, red, _ = run()
    finally:
        path.write_bytes(original)
    print(f'{label} | {totals} | {red}', flush=True)
    if not red:
        bad.append(label)
totals, red, _ = run()
print('unmutated after', totals, red)
if red:
    bad.append('unmutated after')
if bad:
    raise SystemExit(f'NOT PROVEN: {bad}')
