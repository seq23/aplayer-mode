import { findSecrets } from '@apm/privacy';

/**
 * The one place a pattern check decides (panel, Security): sending the text to a model is the harm.
 * Sign-in codes, password resets, security alerts and magic links are dropped before storage and
 * before any model. Unsure means drop. It will miss some; no mail body is ever stored either.
 */
const PHRASES: Array<[string, RegExp]> = [
  ['code', /\b(verification|security|one[- ]?time|log[- ]?in|sign[- ]?in|confirmation|access|authentication|authorization|2fa|otp|two[- ]step)[ -]?(code|pin|passcode|password)\b/],
  ['code', /\byour (\w+ ){0,3}code is\b|\b(enter|use|type) (this|the|your) (\w+ )?code\b|\b\d{4,8} is your\b|\botp\b/],
  ['reset', /\b(reset|recover|change|forgot|forgotten|create|set up)\b.{0,40}\bpass(word|code)\b|\bpass(word|code)\b.{0,40}\b(reset|recovery|changed|expired)\b|temporary password|recovery (code|key|phrase)/],
  ['alert', /security (alert|warning|notice)|\bnew (sign[- ]?in|log[- ]?in|device)\b|(unusual|suspicious|unrecogni[sz]ed) (sign[- ]?in|log[- ]?in|activity|device)|if (this|it) was(n['’]?t| not) you|if you did(n['’]?t| not) (request|make|initiate|sign|try|attempt)|was this (really )?you|account (has been |was )?(locked|compromised|suspended)|(two|multi)[- ]factor/],
  ['link', /magic link|(sign|log)[- ]?in link|(link|button)( below| above)? to (securely )?(sign|log)[- ]?in|click (here|below) to (sign|log)[- ]?in|(verify|confirm|activate) (your|this|my) (e-?mail|account|address|identity|device)/],
  ['other_language', /c[oó]digo de (verificaci[oó]n|verifica[cç][aã]o|seguridad|seguran[cç]a|acceso|acesso|un solo uso)|contrase[nñ]a|\bsenha\b|alerta de (seguridad|seguran[cç]a)|enlace m[aá]gico/],
  ['other_language', /mot de passe|code de (v[eé]rification|s[eé]curit[eé]|connexion|confirmation)|alerte de s[eé]curit[eé]|nouvelle connexion/],
  ['other_language', /passwort|kennwort|(best[aä]tigungs|sicherheits|verifizierungs|anmelde|einmal)[- ]?code|sicherheitswarnung|neue anmeldung/],
  ['other_language', /codice (di )?(verifica|sicurezza|accesso|otp)|reimposta.{0,30}password|nuovo accesso|avviso di sicurezza/],
  ['other_language', /验证码|驗證碼|校验码|密码|密碼|安全提醒|安全警报|登录链接|認証コード|確認コード|パスワード|ワンタイム|인증 ?번호|인증 ?코드|비밀 ?번호|보안 알림/],
];

/** Longest link that is token-matched. A crafted mail cannot make a pattern rescan a longer one. */
const MAX_LINK_CHARS = 2048;
/** Longest unbroken value handed to the secret patterns: well over every shape's shortest match. */
const MAX_VALUE_CHARS = 128;
/** A code printed on its own line. Tested one line at a time, so blank lines cost nothing. */
const CODE_LINE = /^[>\s*]*\d{3}[ -]?\d{1,5}[*\s]*$/;

const URL_IN_TEXT = /https?:\/\/[^\s<>"'`)\]]+/g;
const SIGN_IN_PATH = /reset|recover|magic|passwordless|password|verify|verification|signin|sign-in|sign_in|login|log-in|\botp\b|activate|confirm|auth/;
/** A long opaque value: 20+ token characters with at least one digit and one letter. */
const hasToken = (value: string) => value.split(/[^A-Za-z0-9_\-.~%]+/).some((run) => run.length >= 20 && /\d/.test(run) && /[A-Za-z]/.test(run));

/** Why this text must not be kept, or null. Returns a reason code, never any of the text. */
export function sensitiveReason(parts: string[]): string | null {
  const raw = parts.join('\n').normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/&amp;/g, '&');
  const flat = raw.replace(/\s+/g, ' ');
  const text = flat.toLowerCase();
  for (const [reason, pattern] of PHRASES) if (pattern.test(text)) return reason;
  if (findSecrets(flat.replace(/[A-Za-z0-9_-]+/g, (run) => run.slice(0, MAX_VALUE_CHARS))).length) return 'secret';
  // A code printed on its own line, in mail that talks about a code.
  if (/\bcode\b|c[oó]digo|codice/.test(text) && raw.split('\n').some((line) => CODE_LINE.test(line))) return 'code';
  for (const found of raw.match(URL_IN_TEXT) ?? []) {
    let url: URL;
    try { url = new URL(found); } catch { return 'link'; }
    const rest = `${url.pathname}${url.search}${url.hash}`;
    // A sign-in link too long to read whole is dropped: unsure means drop.
    if (SIGN_IN_PATH.test(`${url.hostname}${rest}`.toLowerCase()) && (found.length > MAX_LINK_CHARS || hasToken(rest))) return 'link';
  }
  return null;
}
