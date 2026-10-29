import { afterEach, describe, expect, it } from 'vitest';
import { startSmtpSink, type SmtpSink } from '../test-utils/smtp-sink';
import { describeTransport, runMailTest } from './mail-test';

const PASS = 'abcd efgh ijkl mnop';

let sink: SmtpSink | undefined;
afterEach(async () => {
  await sink?.close();
  sink = undefined;
});

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l), now: () => new Date('2026-10-14T12:00:00Z') } };
}

const base = (port: number) => ({
  ENVIRONMENT: 'development',
  EMAIL_PROVIDER: 'smtp',
  SMTP_HOST: 'localhost',
  SMTP_PORT: String(port),
  SMTP_SECURE: 'none',
  MAIL_FROM: 'owner@gmail.com',
  MAIL_FROM_NAME: 'Japan Trip',
});

describe('mail test (MAIL-01)', () => {
  it('sends one labelled message from the single sender and prints no secret', async () => {
    sink = await startSmtpSink({ mode: 'plain' });
    const t = io();
    const code = await runMailTest(['traveller@example.org'], { ...base(sink.port), SMTP_USER: 'owner@gmail.com', SMTP_PASS: PASS }, t.io);
    expect(code).toBe(0);
    expect(sink.messages).toHaveLength(1);
    const data = sink.messages[0]!.data;
    expect(data).toContain('From: "Japan Trip" <owner@gmail.com>');
    expect(sink.messages[0]!.rcpt).toEqual(['<traveller@example.org>']);
    const plain = /Content-Type: text\/plain[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/.exec(data)![1]!;
    expect(Buffer.from(plain.replace(/\s/g, ''), 'base64').toString()).toContain('TEST message');
    expect(data).toContain('Content-Type: text/html');
    const printed = [...t.out, ...t.err].join('\n');
    expect(printed).toContain('from: Japan Trip <owner@gmail.com>');
    expect(printed).toContain('accepted by the mail server');
    expect(printed).not.toContain(PASS);
    expect(printed).not.toContain('efgh');
  });

  it('--dry-run resolves and prints but does not connect', async () => {
    const t = io();
    const code = await runMailTest(['--dry-run', 'traveller@example.org'], { ...base(1), SMTP_USER: 'owner@gmail.com', SMTP_PASS: PASS }, t.io);
    expect(code).toBe(0);
    expect(t.out.join('\n')).toContain('dry run: nothing was sent');
    expect(t.out.join('\n')).not.toContain(PASS);
  });

  it('reports a rejected login as a failure without the password', async () => {
    sink = await startSmtpSink({ mode: 'plain', auth: { user: 'owner@gmail.com', pass: 'something else' } });
    const t = io();
    const code = await runMailTest(['traveller@example.org'], { ...base(sink.port), SMTP_USER: 'owner@gmail.com', SMTP_PASS: PASS }, t.io);
    expect(code).toBe(1);
    expect(t.err.join('\n')).toMatch(/FAILED to send: auth/);
    expect([...t.out, ...t.err].join('\n')).not.toContain(PASS);
  });

  it('refuses a mismatching sender configuration (exit 1, message names the settings)', async () => {
    const t = io();
    const code = await runMailTest(['traveller@example.org'], { ...base(1), EMAIL_FROM: 'other@gmail.com' }, t.io);
    expect(code).toBe(1);
    expect(t.err.join('\n')).toMatch(/MAIL_FROM and EMAIL_FROM name different sender addresses/);
  });

  it.each([[[]], [['not-an-address']], [['a@example.org', 'b@example.org']], [['x@example.org\r\nBcc: y@example.org']]])(
    'usage error for recipient arguments %j',
    async (argv) => {
      const t = io();
      expect(await runMailTest(argv, base(1), t.io)).toBe(2);
      expect(t.err[0]).toContain('usage:');
    },
  );

  it('describeTransport never includes the password', () => {
    const lines = describeTransport({ provider: 'smtp', smtp: { host: 'smtp.gmail.com', port: 587, security: 'starttls', from: 'a@gmail.com', user: 'a@gmail.com', pass: PASS } });
    expect(lines.join('\n')).not.toContain('efgh');
    expect(lines.join('\n')).toContain('smtp.gmail.com:587 (starttls)');
  });

  it('--alert sends the subject and body from the environment, labelled and sanitised', async () => {
    sink = await startSmtpSink({ mode: 'plain' });
    const t = io();
    const code = await runMailTest(
      ['traveller@example.org', '--alert'],
      { ...base(sink.port), ALERT_SUBJECT: 'Recovery client burst\r\nBcc: evil@example.org', ALERT_BODY: 'recovery anomalies: 1\n5xx: 0' },
      t.io,
    );
    expect(code).toBe(0);
    const data = sink.messages[0]!.data;
    expect(data).not.toMatch(/^Bcc:/im);
    const subject = /Subject: (.*)\r\n/.exec(data)![1]!;
    expect(subject).toContain('[TravelMap alert]');
    const plain = /Content-Type: text\/plain[^\r]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)\r\n--/.exec(data)![1]!;
    expect(Buffer.from(plain.replace(/\s/g, ''), 'base64').toString()).toContain('recovery anomalies: 1');
  });

  it('--alert without ALERT_SUBJECT/ALERT_BODY is a usage error and sends nothing', async () => {
    sink = await startSmtpSink({ mode: 'plain' });
    const t = io();
    const code = await runMailTest(['traveller@example.org', '--alert'], base(sink.port), t.io);
    expect(code).toBe(2);
    expect(sink.messages).toHaveLength(0);
  });
});
