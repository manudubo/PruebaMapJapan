/**
 * Operator mail test (MAIL-01): sends ONE clearly labelled message through the
 * transport the backend uses for sign-in codes (resolveEmailConfig +
 * deliverEmail, the same code path), and reports success or failure.
 *
 *   node /app/mail-test.mjs <recipient> [--dry-run]
 *
 * Run inside the backend container by deploy/selfhost/scripts/mail-test.sh, so
 * the credentials never leave it. Never prints the SMTP password or API key: only
 * host, port, security, the From and whether a login is configured.
 * --dry-run resolves and prints the settings without connecting or sending.
 */
import { deliverEmail, OtpEmailConfigError, resolveEmailConfig, type EmailConfig } from '../auth/otp-email';
import { renderHtml, renderText, type EmailParts } from '../email/layout';
import { isSafeAddress, SmtpError } from '../email/smtp';

export interface MailTestIo {
  out: (line: string) => void;
  err: (line: string) => void;
  now?: () => Date;
}

/** One line per fact, safe to print: no secrets. */
export function describeTransport(config: EmailConfig): string[] {
  if (config.provider === 'mailpit') return ['transport: local Mailpit (development)'];
  if (config.provider === 'resend') return ['transport: Resend API', `from: ${config.from}`];
  const { host, port, security, user, from } = config.smtp;
  return [
    `transport: SMTP ${host}:${port} (${security})`,
    `from: ${from}`,
    `login: ${user ? 'configured (user and password set; password not shown)' : 'none'}`,
  ];
}

/** Returns the process exit code: 0 sent or dry-run OK, 1 failure, 2 usage. */
export async function runMailTest(argv: string[], env: Record<string, string | undefined>, io: MailTestIo): Promise<number> {
  const dryRun = argv.includes('--dry-run');
  const positional = argv.filter((a) => !a.startsWith('--'));
  const to = positional[0];
  if (positional.length !== 1 || !to || !isSafeAddress(to)) {
    io.err('usage: mail-test <recipient@example.com> [--dry-run]');
    return 2;
  }

  let config: EmailConfig;
  try {
    config = resolveEmailConfig({ ...env, ENVIRONMENT: env['ENVIRONMENT'] || 'production' });
  } catch (err) {
    if (!(err instanceof OtpEmailConfigError)) throw err;
    io.err(`mail is not configured correctly: ${err.message}`);
    return 1;
  }
  for (const line of describeTransport(config)) io.out(line);
  io.out(`to: ${to}`);

  if (dryRun) {
    io.out('dry run: nothing was sent');
    return 0;
  }

  const stamp = (io.now ?? (() => new Date()))().toISOString();
  const subject = '[TravelMap mail test] It works - you can ignore this message';
  // Same branded layout as the real e-mails (MAIL-02), so the test also shows what recipients get.
  const parts: EmailParts = {
    lang: 'en',
    title: 'Mail test: it works',
    preheader: 'Test message from your server. It carries no code and needs no action.',
    blocks: [
      { t: 'heading', text: 'Mail test: it works' },
      { t: 'p', text: 'This is a TEST message from the TravelMap server (deploy/selfhost/scripts/mail-test.sh).' },
      { t: 'p', text: 'It carries no code and needs no action. If you can read it, the sender configuration works.' },
      { t: 'note', text: `Sent: ${stamp}` },
    ],
    ignore: 'You can ignore this message.',
    auto: 'Automated message, please do not reply.',
  };
  const text = renderText(parts);
  const html = renderHtml(parts);
  try {
    await deliverEmail(config, to, subject, text, html);
  } catch (err) {
    // SmtpError messages never contain the password; any other error is shown by name and message only.
    const detail = err instanceof SmtpError ? `${err.stage}: ${err.message}` : err instanceof Error ? err.message : 'unknown error';
    io.err(`FAILED to send: ${detail}`);
    return 1;
  }
  io.out('accepted by the mail server (check the inbox and the spam folder)');
  return 0;
}
