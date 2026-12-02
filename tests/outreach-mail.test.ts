import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Socket } from 'node:net';
import { deliverOutreachMail, mailContent, mailHtmlContent, type OutreachMail } from '../apps/web/src/server/outreach/mail';

const origin = 'https://www.calas-conseil.fr';
const example: OutreachMail = { id: '00000000-0000-4000-8000-000000000001', email: 'recipient@example.test', subject: 'Présentation Calas Conseil', body: 'Bonjour,\r\n\r\nVoici notre proposition.\nMerci à vous.', campaignLink: '/r/c_shared-test', unsubscribeLink: '/r/u_opposition-test', source: 'Rencontre professionnelle', transport: 'simulation' };
function environment(values: Record<string, string>) {
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  return () => { for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
}
const normalLines = (value: string) => value.replace(/\r\n|\r/g, '\n');

test('outreach plain text remains exactly the historical message, including original line breaks and destinations', () => {
  const restore = environment({ SITE_URL: origin, SITE_ENV: 'test' });
  try {
    assert.equal(mailContent(example), 'Bonjour,\r\n\r\nVoici notre proposition.\nMerci à vous.\n\nDécouvrir Calas Conseil : https://www.calas-conseil.fr/r/c_shared-test\n\nCalas Conseil — La voie de la qualité relationnelle\nContact : contact@calas-conseil.fr\nCe message concerne votre activité professionnelle. Provenance de l’adresse : Rencontre professionnelle.\nInformations et droits sur vos données : https://www.calas-conseil.fr/confidentialite/\nNe plus recevoir de messages de prospection : https://www.calas-conseil.fr/r/u_opposition-test');
  } finally { restore(); }
});

test('HTML uses named links, preserves line breaks, escapes every author string and loads no remote resource', () => {
  const restore = environment({ SITE_URL: origin, SITE_ENV: 'test' });
  try {
    const body = 'Bonjour <em>vous</em> & "équipe"\r\n\r\n<script>alert(1)</script>\r<img src="https://outside.example/pixel" onerror="alert(1)">\nL’équipe';
    const source = '<a href="javascript:alert(2)">Salon & clients</a>\n"Professionnels" et l’équipe';
    const html = mailHtmlContent({ ...example, body, source });
    assert(html.startsWith('<!doctype html>')); assert(html.includes('<html lang="fr">'));
    assert(html.includes('Bonjour &lt;em&gt;vous&lt;/em&gt; &amp; &quot;équipe&quot;<br>\n<br>\n'));
    assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;<br>\n&lt;img src=&quot;https://outside.example/pixel&quot; onerror=&quot;alert(1)&quot;&gt;<br>\n'));
    assert(html.includes('&lt;a href=&quot;javascript:alert(2)&quot;&gt;Salon &amp; clients&lt;/a&gt;<br>\n&quot;Professionnels&quot;'));
    assert(!/<(?:script|img|link|iframe|style)\b/i.test(html));
    assert(!/\bsrc\s*=|url\(/i.test(html.replace(/&lt;[^\n]*?&gt;/g, '')));
    const anchors = [...html.matchAll(/<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g)];
    assert.deepEqual(anchors.map(value => [value[1], value[2]]), [
      [origin + example.campaignLink, 'Découvrir Calas Conseil'],
      [origin + '/confidentialite/', 'Informations et droits sur vos données'],
      [origin + example.unsubscribeLink, 'Ne plus recevoir de messages de prospection'],
    ]);
    for (const [, href, label] of anchors) { assert.equal(new URL(href).origin, origin); assert(!label.includes('https://')); }
    assert(!html.includes('Content-Security-Policy'), 'The sandbox policy is only for the administration preview.');
  } finally { restore(); }
});

test('HTML rejects external or ambiguous link destinations and escapes attributes without rewriting valid destinations', () => {
  const restore = environment({ SITE_URL: origin, SITE_ENV: 'test' });
  try {
    for (const link of ['https://outside.example/', '//outside.example/path', '/\\outside.example/', 'javascript:alert(1)', '/r/test\r\nBcc: victim@example.test', '/r/a b']) {
      for (const field of ['campaignLink', 'unsubscribeLink']) assert.throws(() => mailHtmlContent({ ...example, [field]: link }), { status: 503, code: 'OUTREACH_CONFIGURATION' });
    }
    const campaignLink = '/r/c_test?one=1&two="quoted"&three=\'single\'';
    const html = mailHtmlContent({ ...example, campaignLink });
    assert(html.includes('href="https://www.calas-conseil.fr/r/c_test?one=1&amp;two=&quot;quoted&quot;&amp;three=&#39;single&#39;"'));
    assert(mailContent({ ...example, campaignLink }).includes(origin + campaignLink));
  } finally { restore(); }
});

test('the preview shares the email layout but disables every link and enforces a restrictive content policy', () => {
  const restore = environment({ SITE_URL: origin, SITE_ENV: 'test' });
  try {
    const live = mailHtmlContent(example), preview = mailHtmlContent(example, { preview: true });
    assert(!/\bhref=|\btarget=|\bsrc=/i.test(preview));
    assert.equal([...preview.matchAll(/aria-disabled="true"/g)].length, 3);
    assert(preview.includes('default-src &#39;none&#39;')); assert(preview.includes('form-action &#39;none&#39;'));
    const withoutPreviewPolicy = preview.replace(/<meta http-equiv="Content-Security-Policy"[^>]+>/, '');
    assert.equal(withoutPreviewPolicy, live.replace(/href="[^"]*"/g, 'aria-disabled="true"'));
  } finally { restore(); }
});

function multipart(raw: string) {
  const source = normalLines(raw), headerEnd = source.indexOf('\n\n'); assert(headerEnd >= 0);
  const headers = source.slice(0, headerEnd).replace(/\n[\t ]+/g, ' ');
  assert.match(headers, /Content-Type: multipart\/alternative;/i);
  const boundary = /boundary="([^"]+)"/i.exec(headers)?.[1]; assert(boundary);
  const parts = source.slice(headerEnd + 2).split('--' + boundary).slice(1, -1).map(part => {
    part = part.replace(/^\n/, ''); const end = part.indexOf('\n\n'); assert(end >= 0);
    const header = part.slice(0, end).replace(/\n[\t ]+/g, ' '), encoded = part.slice(end + 2).replace(/\n$/, '');
    const contentType = /Content-Type:\s*([^;\s]+)/i.exec(header)?.[1];
    const transfer = /Content-Transfer-Encoding:\s*([^\s]+)/i.exec(header)?.[1];
    let text: string;
    if (transfer === 'base64') text = Buffer.from(encoded, 'base64').toString('utf8');
    else if (transfer === 'quoted-printable') text = Buffer.from(encoded.replace(/=\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, code) => String.fromCharCode(parseInt(code, 16))), 'latin1').toString('utf8');
    else { assert(['7bit', '8bit', undefined].includes(transfer)); text = encoded; }
    return { contentType, text: normalLines(text) };
  });
  return { headers, parts };
}

test('Nodemailer sends a real multipart/alternative message to a local-only SMTP stub, keeping headers and acceptance semantics', { timeout: 15_000 }, async () => {
  const sockets = new Set<Socket>(); let captured = '', connections = 0;
  const smtp = createServer(socket => {
    sockets.add(socket); connections++; socket.setEncoding('utf8'); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {});
    let buffer = '', data = false, lines: string[] = [];
    socket.write('220 localhost recipe SMTP\r\n');
    socket.on('data', chunk => {
      buffer += chunk;
      while (buffer.includes('\r\n')) {
        const index = buffer.indexOf('\r\n'), line = buffer.slice(0, index); buffer = buffer.slice(index + 2);
        if (data) {
          if (line === '.') { captured = lines.join('\r\n'); data = false; socket.write('250 Message accepted locally\r\n'); }
          else lines.push(line.startsWith('..') ? line.slice(1) : line);
        } else if (/^(EHLO|HELO) /i.test(line)) socket.write('250 localhost\r\n');
        else if (/^(MAIL FROM:|RCPT TO:|RSET)/i.test(line)) socket.write('250 OK\r\n');
        else if (line === 'DATA') { data = true; lines = []; socket.write('354 End with a dot\r\n'); }
        else if (line === 'QUIT') socket.end('221 Closing\r\n');
        else socket.write('500 Unsupported local command\r\n');
      }
    });
  });
  await new Promise<void>(resolve => smtp.listen(0, '127.0.0.1', resolve));
  const address = smtp.address(); assert(address && typeof address !== 'string');
  const restore = environment({ SITE_URL: origin, SITE_ENV: 'test', AUTH_SMTP_HOST: '127.0.0.1', AUTH_SMTP_PORT: String(address.port) });
  try {
    assert.equal(await deliverOutreachMail({ ...example, transport: 'local' }), 'accepted');
    const { headers, parts } = multipart(captured);
    assert.equal(parts.length, 2);
    assert.deepEqual(parts.map(value => value.contentType), ['text/plain', 'text/html']);
    assert.equal(parts[0].text, normalLines(mailContent(example)));
    assert.equal(parts[1].text, normalLines(mailHtmlContent(example)));
    assert(headers.includes('Message-ID: <calas-outreach-' + example.id + '@www.calas-conseil.fr>'));
    assert(headers.includes('List-Unsubscribe: <' + origin + example.unsubscribeLink + '>'));
    assert(headers.includes('To: recipient@example.test'));
    assert(headers.includes('From: Calas Conseil <contact@example.test>'));
    assert.equal(connections, 1);
    assert.equal(await deliverOutreachMail(example), 'simulated'); assert.equal(connections, 1, 'Simulation must not open SMTP.');
  } finally {
    restore(); for (const socket of sockets) socket.destroy(); await new Promise<void>(resolve => smtp.close(() => resolve()));
  }
});
