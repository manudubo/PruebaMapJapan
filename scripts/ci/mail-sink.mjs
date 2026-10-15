#!/usr/bin/env node
// A tiny SMTP sink with the slice of Mailpit's HTTP API the e2e specs use, for machines without Docker
// (scripts/ci/local-real-stack.sh). CI runs the real Mailpit; the specs cannot tell the difference.
//
//   node scripts/ci/mail-sink.mjs <smtpPort> <httpPort>      (both bound to 127.0.0.1)
//
//   GET    /api/v1/messages[?limit=N]   {total, messages:[{ID, From, To, Subject, Created}]}  newest first
//   GET    /api/v1/search?query=...     same shape; understands to:"a@b" and a bare word (subject/body)
//   GET    /api/v1/message/{id}         {ID, To, Subject, Text, HTML}
//   DELETE /api/v1/messages             empties the inbox
//
// Mail lives in memory only and is never relayed anywhere.
import net from 'node:net';
import http from 'node:http';
import { Buffer } from 'node:buffer';

const [smtpPort, httpPort] = process.argv.slice(2).map(Number);
if (!smtpPort || !httpPort) {
  console.error('usage: mail-sink.mjs <smtpPort> <httpPort>');
  process.exit(2);
}
const inbox = [];
let seq = 0;

const header = (head, name) => {
  const m = new RegExp(`^${name}:[ \\t]*(.*(?:\\r?\\n[ \\t].*)*)`, 'im').exec(head);
  return m ? m[1].replace(/\r?\n[ \t]+/g, ' ').trim() : '';
};
const decodeWords = (s) =>
  s.replace(/=\?([^?]+)\?([BQbq])\?([^?]*)\?=\s*/g, (_m, _cs, enc, text) =>
    enc.toUpperCase() === 'B'
      ? Buffer.from(text, 'base64').toString('utf8')
      : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8'),
  );
const splitMessage = (raw) => {
  const i = raw.search(/\r?\n\r?\n/);
  return i < 0 ? { head: raw, body: '' } : { head: raw.slice(0, i), body: raw.slice(i).replace(/^\r?\n\r?\n/, '') };
};
const decodeBody = (head, body) => {
  const enc = header(head, 'Content-Transfer-Encoding').toLowerCase();
  if (enc === 'base64') return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  if (enc === 'quoted-printable') {
    const bytes = body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_x, h) => String.fromCharCode(parseInt(h, 16)));
    return Buffer.from(bytes, 'latin1').toString('utf8');
  }
  return body;
};
function collect(raw, out) {
  const { head, body } = splitMessage(raw);
  const type = header(head, 'Content-Type');
  const boundary = /boundary="?([^";\s]+)"?/i.exec(type)?.[1];
  if (boundary) {
    for (const part of body.split(`--${boundary}`)) {
      if (part.trim() && !part.startsWith('--')) collect(part.replace(/^\r?\n/, ''), out);
    }
  } else if (/text\/html/i.test(type)) out.HTML = decodeBody(head, body);
  else out.Text = decodeBody(head, body);
  return out;
}

net
  .createServer((sock) => {
    let buf = '';
    let inData = false;
    let rcpt = [];
    let from = '';
    sock.write('220 mail-sink ESMTP\r\n');
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          const raw = buf.slice(0, end).replace(/\r\n\.\./g, '\r\n.');
          buf = buf.slice(end + 5);
          inData = false;
          const parts = collect(raw, { Text: '', HTML: '' });
          inbox.push({
            ID: String(++seq),
            From: from,
            To: rcpt.map((address) => ({ Address: address })),
            Subject: decodeWords(header(splitMessage(raw).head, 'Subject')),
            Created: new Date().toISOString(),
            ...parts,
          });
          rcpt = [];
          sock.write('250 OK queued\r\n');
          continue;
        }
        const nl = buf.indexOf('\r\n');
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const verb = line.slice(0, 4).toUpperCase();
        if (verb === 'EHLO') sock.write('250 mail-sink\r\n');
        else if (verb === 'MAIL') {
          from = line.replace(/^MAIL FROM:\s*/i, '').replace(/[<>]|\s.*$/g, '');
          sock.write('250 OK\r\n');
        } else if (verb === 'RCPT') {
          rcpt.push(line.replace(/^RCPT TO:\s*/i, '').replace(/[<>]|\s.*$/g, ''));
          sock.write('250 OK\r\n');
        } else if (verb === 'DATA') {
          inData = true;
          sock.write('354 end with <CRLF>.<CRLF>\r\n');
        } else if (verb === 'QUIT') {
          sock.end('221 bye\r\n');
        } else sock.write('250 OK\r\n');
      }
    });
    sock.on('error', () => {});
  })
  .listen(smtpPort, '127.0.0.1');

const summary = (m) => ({ ID: m.ID, From: m.From, To: m.To, Subject: m.Subject, Created: m.Created });
const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const newestFirst = [...inbox].reverse();
    if (req.method === 'DELETE' && url.pathname === '/api/v1/messages') {
      inbox.length = 0;
      return json(res, 200, 'ok');
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
    if (url.pathname === '/api/v1/messages') {
      const limit = Number(url.searchParams.get('limit') ?? 50);
      return json(res, 200, { total: inbox.length, messages: newestFirst.slice(0, limit).map(summary) });
    }
    if (url.pathname === '/api/v1/search') {
      const query = url.searchParams.get('query') ?? '';
      const to = /to:"?([^"\s]+)"?/i.exec(query)?.[1]?.toLowerCase();
      const word = query.replace(/to:"?[^"\s]+"?/gi, '').trim().toLowerCase();
      const hits = newestFirst.filter(
        (m) =>
          (!to || m.To.some((t) => t.Address.toLowerCase() === to)) &&
          (!word || `${m.Subject}\n${m.Text}`.toLowerCase().includes(word)),
      );
      return json(res, 200, { total: hits.length, messages: hits.map(summary) });
    }
    const one = /^\/api\/v1\/message\/([^/]+)$/.exec(url.pathname);
    if (one) {
      const m = inbox.find((x) => x.ID === one[1]);
      return m ? json(res, 200, m) : json(res, 404, { error: 'not found' });
    }
    return json(res, 404, { error: 'not found' });
  })
  .listen(httpPort, '127.0.0.1');
console.log(`mail-sink: smtp 127.0.0.1:${smtpPort}, http 127.0.0.1:${httpPort}`);
