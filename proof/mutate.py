"""Undo each fix in turn, run the new test file, record what went red, put the file back byte for byte."""
import re
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'apps/mobile'
TEST = 'test/signed-out-plan.test.mjs'

INTAKE = 'app/intake.tsx'
PLAN, WELCOME, ACCOUNT = 'app/settings/plan.tsx', 'app/welcome.tsx', 'app/account.tsx'
MUTATIONS = [
    ('no guard: the signed-out redirect line removed', PLAN,
     "  if (status !== 'signed_in') return <Redirect href={{ pathname: '/welcome', params: { next: 'plan' } }} />;\n", ''),
    ('loading not waited for', PLAN, "  if (status === 'loading') return null;\n", ''),
    ('guard also turns away signed-in people', PLAN, "if (status !== 'signed_in') return", "if (status !== 'x') return"),
    ('redirect drops the marker', PLAN, "{ pathname: '/welcome', params: { next: 'plan' } }", "'/welcome'"),
    ('welcome drops the marker', WELCOME, "next === 'plan' ? { pathname: '/account', params: { next: 'plan' } } : '/account'", "'/account'"),
    ('account ignores the marker', ACCOUNT, "next === 'plan' ? '/settings/plan' : '/'", "'/'"),
    ('account lands wherever the link says', ACCOUNT, "next === 'plan' ? '/settings/plan' : '/'", "next ? String(next) : '/'"),
    ('welcome forwards any marker', WELCOME, "router.push(next === 'plan' ?", "router.push(next ?"),
    ('intake: a saved plan step is shown signed out', INTAKE,
     "return status === 'signed_out' && target === 'plan' ? 'summary' : target;", 'return target;'),
    ('intake: ?q=plan is not dropped signed out', INTAKE, 'planLinkRefused.current ? undefined : params.q', 'params.q'),
    ('intake: the refusal is forgotten between renders', INTAKE, 'const planLinkRefused = useRef(false);', 'const planLinkRefused = { current: false };'),
    ('intake: signed-in people are turned away too', INTAKE, "status === 'signed_out' && target === 'plan'", "target === 'plan'"),
]


def run():
    out = subprocess.run(['node', '--test', '--test-reporter=tap', TEST], cwd=root, capture_output=True, text=True, timeout=600).stdout
    red = re.findall(r'^not ok \d+ - (.*)$', out, re.M)
    totals = dict(re.findall(r'^# (pass|fail) (\d+)$', out, re.M))
    return totals, red


bad = []
first = run()
print('unmutated', first)
if first[1] or first[0].get('pass', '0') == '0':
    bad.append('unmutated')
for label, rel, old, new in MUTATIONS:
    path = root / rel
    original = path.read_bytes()
    text = original.decode()
    assert text.count(old) == 1, (label, text.count(old))
    try:
        path.write_text(text.replace(old, new))
        totals, red = run()
    finally:
        path.write_bytes(original)
    print(f'{label} | {totals} | {red}')
    if not red:
        bad.append(label)
last = run()
print('unmutated after', last)
if last[1]:
    bad.append('unmutated after')
if bad:
    raise SystemExit(f'NOT PROVEN: {bad}')
