/** Read-only production acceptance of the mail preview. No recipient selection, send or campaign mutation. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, request, expect } from '@playwright/test';

assert.equal(process.argv[2], '--check', 'Use --check for the explicit authenticated read-only acceptance.');
const base = 'https://www.calas-conseil.fr';
const output = resolve('artifacts/outreach-mail-release');
await mkdir(output, { recursive: true });
const credentials = JSON.parse(await readFile(resolve('.cache/railway-review/lancement-20261109/acces-administration.json'), 'utf8'));
assert.equal(new URL(credentials.origin).origin, base);
const account = credentials.accounts.find(item => item.email === 'paul.berdo@hotmail.com'); assert(account);
const admin = await request.newContext({ baseURL: base, timeout: 30000, extraHTTPHeaders: { Origin: base } });
const anon = await request.newContext({ baseURL: base, timeout: 30000, extraHTTPHeaders: { Origin: base } });
const report = { startedAt: new Date().toISOString(), status: 'running', checks: [], externalEmails: 0, campaignMutations: 0, browserErrors: [], blockedRequests: [] };
let signedIn = false, browser, stage = 'login';
const pass = name => { report.checks.push(name); console.log(name); };
async function json(response) {
  assert.equal(response.status(), 200);
  assert.match(response.headers()['cache-control'] || '', /no-store/);
  return response.json();
}
try {
  const login = await admin.post('/api/auth/sign-in/email/', { data: { email: account.email, password: account.password } });
  assert.equal(login.status(), 200); assert.equal(Boolean((await login.json()).twoFactorRedirect), false); signedIn = true;
  const campaigns = await json(await admin.get('/api/admin/outreach/campaigns/?limit=1'));
  assert(campaigns.items.length, 'An existing campaign is required; this recipe never creates one.');
  const id = campaigns.items[0].id, path = `/api/admin/outreach/campaigns/${id}/preview/`;
  const historyBefore = await json(await admin.get('/api/admin/outreach/deliveries/?limit=1'));
  stage = 'preview';
  assert.equal((await anon.post(`/api/admin/outreach/campaigns/${randomUUID()}/preview/`, { data: {} })).status(), 401);
  assert.equal((await admin.post(path, { data: {}, headers: { Origin: 'https://outside.example.test' } })).status(), 403);
  const preview = await json(await admin.post(path, { data: {} }));
  assert.equal(preview.recipient, null); assert.equal(preview.unsubscribeIsExample, true); assert.equal(preview.sourceIsExample, true);
  assert.equal(typeof preview.html, 'string'); assert.equal(typeof preview.text, 'string');
  assert(preview.text.includes(preview.campaignLink)); assert(preview.text.includes(base + '/confidentialite/'));
  assert(!/\bhref=|\bsrc=|<script\b/i.test(preview.html));
  assert(preview.html.includes('Content-Security-Policy'));
  assert.equal([...preview.html.matchAll(/aria-disabled="true"/g)].length, 3);
  pass('Authenticated HTML/text preview, anonymous/origin refusal, no-store and inactive links');
  stage = 'browser';
  browser = await chromium.launch();
  const context = await browser.newContext({ storageState: await admin.storageState() });
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    const allowed = url.origin === base && !url.pathname.startsWith('/r/') &&
      (['GET', 'HEAD'].includes(req.method()) || req.method() === 'POST' && url.pathname === path);
    if (!allowed) { report.blockedRequests.push({ method: req.method(), pathname: url.pathname.replace(/[a-f0-9-]{36}/g, '[id]') }); await route.abort(); }
    else await route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', () => report.browserErrors.push('Browser execution error'));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(base + '/admin/outreach/?campaign=' + id);
    await page.getByRole('button', { name: 'Aperçu du mail final', exact: true }).click();
    const iframe = page.getByTitle('Aperçu HTML du courriel — liens désactivés');
    await expect(iframe).toBeVisible(); await expect(iframe).toHaveAttribute('sandbox', '');
    await expect(iframe).toHaveAttribute('referrerpolicy', 'no-referrer');
    const frame = await iframe.elementHandle().then(element => element.contentFrame()); assert(frame);
    await expect(frame.locator('a')).toHaveCount(3);
    await expect(frame.locator('a[href],script,img,form')).toHaveCount(0);
    await expect(frame.locator('body')).toContainText('Découvrir Calas Conseil');
    assert.equal(await frame.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await frame.locator('a').evaluateAll(anchors => anchors.forEach(anchor => anchor.click()));
    await page.getByRole('button', { name: 'Version texte', exact: true }).click();
    await expect(page.getByLabel('Version texte du courriel', { exact: true })).toHaveText(preview.text);
    await page.getByRole('button', { name: 'Rendu du mail', exact: true }).click();
    await expect(iframe).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    pass(`Live mail preview at ${width}px: HTML, text, inert links and no horizontal overflow`);
  }
  assert.deepEqual(report.browserErrors, []); assert.deepEqual(report.blockedRequests, []);
  const historyAfter = await json(await admin.get('/api/admin/outreach/deliveries/?limit=1'));
  assert.equal(historyAfter.total, historyBefore.total);
  report.deliveryCountUnchanged = true;
  pass('Existing delivery count unchanged; no send or campaign modification');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failedStage = stage;
  console.error(JSON.stringify({ status: 'failed', stage, name: error.name, code: error.code })); process.exitCode = 1;
} finally {
  await browser?.close();
  if (signedIn) { const result = await admin.post('/api/auth/sign-out/', { data: {} }); report.signedOut = result.ok(); }
  await admin.dispose(); await anon.dispose();
  report.completedAt = new Date().toISOString();
  await writeFile(resolve(output, 'live-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, signedOut: report.signedOut, externalEmails: 0 }));
}
