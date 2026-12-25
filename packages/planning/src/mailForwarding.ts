// Forwarding email to APM: the words a member agrees to before any forwarded mail is read.
// ONE copy: the app shows these lines, and the API records consent only against this version
// (migration 0127). Change a line and the version changes with it, so people are asked again.

export const MAIL_FORWARDING_CONSENT_VERSION = '2026-12-25';
export const MAIL_FORWARDING_CONSENT_TITLE = 'Forward an email to APM';
export const MAIL_FORWARDING_CONSENT_BUTTON = 'Agree and show my address';

export function mailForwardingConsentLines(mailbox: string): string[] {
  return [
    'You send APM one email at a time by forwarding it to your private address. APM does not connect to your Gmail and cannot open your inbox.',
    `APM reads only what you forward: sender, subject and message, including anything quoted in it. Attachments are not opened. Only mail sent from ${mailbox} is accepted.`,
    'The mail arrives through Cloudflare, which keeps its own record of the from address, your private address, the subject and a message ID for about 31 days. Deleting in APM does not remove that record.',
    'Unless it looks like a sign-in code, password reset or security alert, its text goes to an AI model reached through OpenRouter, from a provider that does not train on it or keep it.',
    'APM does not store the email. It keeps what it found: requests, deadlines and subscription notices. Subscription details are kept up to 13 months, counts of what could not be read or was left out for 30 days.',
    'Turn it off any time: the address stops working at once and items found from forwarded mail are removed. Tasks already on your list stay.',
    'Keep work mail out: forward only what you are happy for APM to read, and never work mail your employer does not allow to leave.',
    'APM never replies or sends mail from this. It is set to leave out requests to send money, but it can miss one, so never pay because of an item here. It can miss or misread things.',
  ];
}
