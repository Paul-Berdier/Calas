/** Explicit production acceptance. Owned synthetic rehearsal only; no email, real session or editorial change. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, request, expect as playwrightExpect } from '@playwright/test';
import sharp from 'sharp';

const mode = process.argv[2];
const expect = playwrightExpect.configure({ timeout: 15000 });
assert(['--apply', '--cleanup'].includes(mode), 'Use --apply for an explicit rehearsal or --cleanup for its owned fixtures.');
assert.equal(process.argv.length, 3, 'Unexpected arguments.');
const base = 'https://www.calas-conseil.fr';
const privateDir = resolve('.cache/conference-presentations-live');
const statePath = resolve(privateDir, 'state.json');
const output = resolve('artifacts/conference-presentations-release');
await mkdir(privateDir, { recursive: true }); await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), status: 'running', checks: [], externalEmails: 0, realSessionsCreated: 0, editorialContentMutations: 0, existingResourcesMutated: 0 };
const credentials = JSON.parse(await readFile(resolve('.cache/railway-review/lancement-20261109/acces-administration.json'), 'utf8'));
assert.equal(new URL(credentials.origin).origin, base);
const person = credentials.accounts.find(item => item.email === 'paul.berdo@hotmail.com'); assert(person);
let journal;
try { journal = JSON.parse(await readFile(statePath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
if (mode === '--apply') {
  assert(!journal || journal.cleaned, 'Finish the previous owned acceptance before creating another one.');
  const marker = randomUUID();
  journal = { schemaVersion: 1, base, marker, title: 'Recette présentation ' + marker, tokenName: 'Recette slides ' + marker,
    description: 'Support fictif de recette technique. Aucun participant réel.',
    question: { id: randomUUID(), title: 'Quel repère préférez-vous pour cette recette ?', type: 'single', options: [{ id: randomUUID(), label: 'Le cercle' }, { id: randomUUID(), label: 'Le carré' }], explanation: 'Éclairage fictif de recette : les deux repères sont équivalents.' },
    slideIds: Array.from({ length: 4 }, () => randomUUID()), assets: [{ kind: 'pdf', key: randomUUID() }, { kind: 'image', key: randomUUID() }], tokenIds: [], sessionIds: [], cleaned: false };
}
assert(journal?.schemaVersion === 1 && journal.base === base && /^[a-f0-9-]{36}$/.test(journal.marker), 'Owned journal missing or invalid.');
assert.equal(journal.title, 'Recette présentation ' + journal.marker);
assert.equal(journal.tokenName, 'Recette slides ' + journal.marker);
const persist = async () => { const pending = statePath + '.tmp'; await writeFile(pending, JSON.stringify(journal, null, 2) + '\n', { mode: 0o600 }); await rename(pending, statePath); };
await persist();
const mcpRequire = createRequire(resolve('apps/mcp/package.json'));
const { Client } = await import(pathToFileURL(mcpRequire.resolve('@modelcontextprotocol/client')).href);
const { StdioClientTransport } = await import(pathToFileURL(mcpRequire.resolve('@modelcontextprotocol/client/stdio')).href);
const admin = await request.newContext({ baseURL: base, timeout: 30000, extraHTTPHeaders: { Origin: base } });
const anon = await request.newContext({ baseURL: base, timeout: 30000, extraHTTPHeaders: { Origin: base } });
const voter = await request.newContext({ baseURL: base, timeout: 30000, extraHTTPHeaders: { Origin: base } });
const clients = [], browserErrors = [];
let browser, signedIn = false, stage = 'login';
const pass = name => { report.checks.push(name); console.log(name); };
const json = async response => { assert(response.ok(), 'HTTP ' + response.status()); assert.match(response.headers()['cache-control'] || '', /no-store/); return response.json(); };
const get = path => admin.get(path).then(json);
const post = (path, data) => admin.post(path, { data }).then(json);
const call = async (client, name, args) => { const result = await client.callTool({ name, arguments: args }); assert(!result.isError, name + ' rejected'); return JSON.parse(result.content[0].text); };
const notes = 'NOTE PRIVEE SYNTHETIQUE — ne jamais afficher au public ni en projection.';
const sessionTitle = journal.title + ' — répétition';

function pdfFixture() {
  const stream = '0.95 0.93 0.89 rg 0 0 640 360 re f BT /F1 30 Tf 0.08 0.13 0.22 rg 45 185 Td (Presentation de recette) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 360] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}

async function localClient() {
  journal.tokenRequested = true; await persist();
  const token = await post('/api/admin/integrations/tokens/', { name: journal.tokenName, scopes: ['read', 'conferences'] });
  journal.tokenIds.push(token.item.id); await persist();
  const client = new Client({ name: 'calas-presentation-acceptance-local', version: '1.0.0' }); clients.push(client);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve('apps/mcp/dist/index.mjs')], env: { ...process.env, CALAS_MCP_URL: base, CALAS_MCP_TOKEN: token.token }, stderr: 'pipe' }));
  return client;
}

async function cleanup() {
  if (!signedIn) throw new Error('Cleanup requires a verified session.');
  let incomplete = false;
  try {
  // Discover only the unique journal title: also covers a lost create response.
  const page = await get('/api/admin/conferences/templates/?q=' + encodeURIComponent(journal.title) + '&limit=100');
  assert(page.total <= 100, 'Owned template lookup exceeds its bound.');
  const matches = page.items.filter(item => item.title === journal.title); assert(matches.length <= 1, 'Owned fixture ambiguous.');
  assert(matches.length || !journal.templateId, 'Previously owned template no longer matches its journal.');
  if (matches[0]) {
    const template = matches[0];
    assert(!journal.templateId || template.id === journal.templateId, 'Owned template identity changed.');
    assert.equal(template.description, journal.description);
    assert.deepEqual(template.questions, [journal.question]);
    assert.deepEqual(template.slides.map(slide => slide.id), journal.slideIds);
    const sessions = await get('/api/admin/conferences/sessions/?templateId=' + template.id + '&limit=100');
    assert(sessions.total <= 100, 'Owned session lookup exceeds its bound.');
    for (const session of sessions.items) {
      assert(session.rehearsal && session.title === sessionTitle, 'Unexpected session attached to fixture.');
      assert.deepEqual(session.questions, [journal.question]); assert.deepEqual(session.slides.map(slide => slide.id), journal.slideIds);
      if (session.status !== 'ended' && Date.parse(session.expiresAt) > Date.now()) await post('/api/admin/conferences/sessions/' + session.id + '/control/', { version: session.version, action: 'end' });
    }
    if (!template.archived) await json(await admin.patch('/api/admin/conferences/templates/' + template.id + '/', { data: { title: template.title, description: template.description, questions: template.questions, slides: template.slides, version: template.version, archived: true } }));
    report.rehearsalsEndedOrExpired = sessions.items.length;
    report.templateArchived = true;
  }
  } catch { incomplete = true; report.fixtureCleanupFailed = true; }
  // Token name is unique; lookup recovers a successful create whose response was lost.
  const tokenIds = new Set(journal.tokenIds); let revoked = 0;
  try {
    const tokens = await get('/api/admin/integrations/tokens/');
    for (const item of tokens.items.filter(item => item.name === journal.tokenName)) tokenIds.add(item.id);
    // A lost response must not be silently treated as a successful revocation.
    assert(!journal.tokenRequested || tokenIds.size, 'Requested token was not recoverable.');
  } catch { incomplete = true; report.tokenLookupFailed = true; }
  for (const id of tokenIds) {
    try { await post('/api/admin/integrations/tokens/' + id + '/revoke/', {}); revoked++; }
    catch { incomplete = true; report.tokenRevocationFailed = true; }
  }
  report.tokensRevoked = revoked;
  report.privateAssetsRetained = journal.assets.filter(asset => asset.id).length;
  report.unconfirmedUploads = journal.assets.filter(asset => asset.requested && !asset.id).length;
  if (incomplete) throw new Error('Owned cleanup requires a retry.');
  journal.cleaned = true; await persist(); report.ownedResourcesCleaned = true;
}

try {
  const login = await admin.post('/api/auth/sign-in/email/', { data: { email: person.email, password: person.password } });
  assert.equal(login.status(), 200); assert.equal(Boolean((await login.json()).twoFactorRedirect), false); signedIn = true;
  if (mode === '--apply') {
    stage = 'private-import';
    assert.equal((await anon.get('/api/admin/conferences/templates/')).status(), 401);
    const pdf = pdfFixture(), image = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#345c64' } }).jpeg().toBuffer();
    for (const asset of journal.assets) {
      const file = asset.kind === 'pdf' ? { name: 'presentation-recette.pdf', mimeType: 'application/pdf', buffer: pdf } : { name: 'illustration-recette.jpg', mimeType: 'image/jpeg', buffer: image };
      const multipart = { file, idempotencyKey: asset.key };
      if (asset.kind === 'pdf') {
        assert.equal((await anon.post('/api/admin/conferences/assets/', { multipart })).status(), 401);
        assert.equal((await admin.post('/api/admin/conferences/assets/', { multipart, headers: { Origin: 'https://outside.example' } })).status(), 403);
      }
      asset.requested = true; await persist();
      const uploaded = await json(await admin.post('/api/admin/conferences/assets/', { multipart })); asset.id = uploaded.item.id; await persist();
      assert.equal(uploaded.item.mimeType, file.mimeType);
      if (asset.kind === 'pdf') assert.equal(uploaded.item.pages, 1);
      const retried = await json(await admin.post('/api/admin/conferences/assets/', { multipart: { ...multipart, idempotencyKey: asset.key.toUpperCase() } })); assert.equal(retried.item.id, asset.id);
      const path = '/api/admin/conferences/assets/' + asset.id + '/';
      assert.equal((await anon.get(path)).status(), 401);
      const downloaded = await admin.get(path); assert.equal(downloaded.status(), 200); assert.match(downloaded.headers()['cache-control'], /private.*no-store/); assert.match(downloaded.headers()['x-robots-tag'], /noindex/); assert.equal(downloaded.headers()['content-type'], uploaded.item.mimeType);
      if (asset.kind === 'pdf') assert.deepEqual(await downloaded.body(), pdf);
      else { const info = await sharp(await downloaded.body()).metadata(); assert.equal(info.width, 1280); assert.equal(info.height, 720); }
    }
    pass('Private PDF/image import, idempotent retry, access and origin boundaries verified');

    stage = 'template-session-mcp';
    const slides = [
      { id: journal.slideIds[0], kind: 'title', title: 'Présentation de recette', body: 'Support fictif de validation', notes },
      { id: journal.slideIds[1], kind: 'pdf', title: 'Document de recette', assetId: journal.assets.find(asset => asset.kind === 'pdf').id, page: 1, notes },
      { id: journal.slideIds[2], kind: 'image', title: 'Illustration de recette', assetId: journal.assets.find(asset => asset.kind === 'image').id, alt: 'Fond de recette', notes },
      { id: journal.slideIds[3], kind: 'question', title: 'Question collective de recette', questionId: journal.question.id, notes },
    ];
    journal.templateRequested = true; await persist();
    const template = await post('/api/admin/conferences/templates/', { title: journal.title, description: journal.description, questions: [journal.question], slides });
    journal.templateId = template.id; await persist();
    const local = await localClient();
    const catalogue = (await local.listTools()).tools; assert(catalogue.some(tool => tool.name === 'calas_get_conference_template')); assert.equal(catalogue.filter(tool => /conference/.test(tool.name)).length, 9);
    const read = await call(local, 'calas_get_conference_template', { id: template.id }); assert.deepEqual(read.slides, slides); assert.deepEqual(read.questions, [journal.question]);
    journal.sessionRequested = true; await persist();
    const session = await call(local, 'calas_create_conference_session', { templateId: template.id, title: sessionTitle, rehearsal: true, version: template.version, confirmation: true });
    journal.sessionIds.push(session.id); await persist();
    const detailPath = '/api/admin/conferences/sessions/' + session.id + '/';
    async function control(action, extra = {}) {
      const detail = await get(detailPath);
      return call(local, 'calas_control_conference_session', { id: session.id, version: detail.session.version, action, ...extra, confirmation: true });
    }
    assert.equal((await admin.delete('/api/admin/conferences/assets/' + journal.assets[0].id + '/')).status(), 409);
    pass('Local MCP reads the complete private deck and creates only its owned rehearsal; referenced files stay protected');

    stage = 'projection';
    browser = await chromium.launch();
    const presentationContext = await browser.newContext({ storageState: await admin.storageState() });
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    for (const context of [presentationContext, mobileContext]) {
      context.on('page', page => page.on('pageerror', () => browserErrors.push('pageerror')));
      await context.route('**/*', route => { if (new URL(route.request().url()).origin !== base) { browserErrors.push('unexpected-external-request'); return route.abort(); } return route.continue(); });
    }
    const page = await presentationContext.newPage();
    for (const [width, height] of [[1280, 720], [1920, 1080]]) {
      await page.setViewportSize({ width, height }); await control('navigate', { slideId: slides[0].id });
      await page.goto(base + '/admin/conferences/' + session.id + '/present/');
      await expect(page.getByText('Support fictif de validation', { exact: true })).toBeVisible(); assert(!(await page.locator('body').innerText()).includes(notes));
      await control('navigate', { slideId: slides[1].id });
      await expect(page.locator('canvas')).toBeVisible(); await expect.poll(() => page.locator('canvas').evaluate(canvas => canvas.width)).toBeGreaterThan(300);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
      await page.screenshot({ path: resolve(output, 'pdf-' + width + '.png'), mask: [page.locator('.conference-projection-meta'), page.locator('.conference-deck-projection-meta')] });
      await control('navigate', { slideId: slides[2].id }); await expect(page.getByAltText('Fond de recette')).toBeVisible();
      assert(!(await page.locator('body').innerText()).includes(notes));
    }
    pass('Private PDF viewer renders at 1280 and 1920 pixels; image and text slides render without private notes');

    stage = 'mobile-votes-and-reveal';
    await control('navigate', { slideId: slides[3].id }); await control('open', { questionId: journal.question.id });
    const publicPath = '/api/conferences/' + session.code + '/';
    await json(await voter.post(publicPath + 'join/', { data: {} }));
    let state = await json(await voter.get(publicPath)); assert.equal(state.explanation, null); assert.equal(state.result, null); assert(!('explanation' in state.question));
    for (const secret of [notes, journal.question.explanation, ...journal.slideIds, ...journal.assets.map(asset => asset.id)]) assert(!JSON.stringify(state).includes(secret));
    await expect(page.getByRole('heading', { name: journal.question.title, exact: true })).toBeVisible(); assert(!(await page.locator('body').innerText()).includes(journal.question.explanation));
    await json(await voter.post(publicPath + 'vote/', { data: { questionId: journal.question.id, optionIds: [journal.question.options[0].id] } }));
    const mobile = await mobileContext.newPage(); await mobile.goto(base + '/participer/' + session.code + '/');
    await mobile.getByRole('button', { name: 'Participer', exact: true }).click();
    await expect(mobile.getByRole('heading', { name: journal.question.title, exact: true })).toBeVisible();
    await mobile.getByRole('radio', { name: journal.question.options[1].label, exact: true }).check();
    await mobile.screenshot({ path: resolve(output, 'mobile-vote-390.png'), fullPage: true, mask: [mobile.locator('.cp-session-strip strong'), mobile.locator('.cp-kicker')] });
    await mobile.getByRole('button', { name: 'Envoyer ma réponse', exact: true }).click(); await expect(mobile.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    assert(!(await mobile.locator('body').innerText()).includes(journal.question.explanation));
    await control('reveal');
    state = await json(await voter.get(publicPath)); assert.equal(state.status, 'closed'); assert.equal(state.result.responses, 2); assert.equal(state.result.suppressed, false); assert.deepEqual(state.result.options.map(option => option.percentage), [50, 50]); assert.equal(state.explanation, journal.question.explanation);
    const unjoined = await json(await anon.get(publicPath)); assert.equal(unjoined.result, null); assert.equal(unjoined.explanation, null);
    await expect(mobile.getByRole('heading', { name: 'Résultats du groupe', exact: true })).toBeVisible(); await expect(mobile.getByText(journal.question.explanation, { exact: true })).toBeVisible(); await expect(page.getByText(journal.question.explanation, { exact: true })).toBeVisible();
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await mobile.screenshot({ path: resolve(output, 'mobile-results-390.png'), fullPage: true, mask: [mobile.locator('.cp-session-strip strong'), mobile.locator('.cp-kicker')] });
    await page.screenshot({ path: resolve(output, 'projection-results-1920.png'), mask: [page.locator('.conference-projection-meta'), page.locator('.conference-deck-projection-meta')] });
    const current = await get(detailPath);
    assert.equal((await admin.post(detailPath + 'control/', { data: { version: current.session.version, action: 'open', questionId: journal.question.id } })).status(), 409);
    await control('hide'); await expect(mobile.getByRole('heading', { name: 'Résultats du groupe', exact: true })).toBeHidden(); await expect(mobile.getByText(journal.question.explanation, { exact: true })).toBeHidden();
    await control('navigate', { slideId: slides[0].id }); state = await json(await voter.get(publicPath)); assert.equal(state.question, null); assert.equal(state.result, null); assert.equal(state.explanation, null);
    report.syntheticResponses = 2;
    pass('HTTP and mobile synthetic votes yield 50/50; results and explanation appear only after reveal and disappear when hidden');
    assert.equal(browserErrors.length, 0);
  }
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failedStage = stage; report.errorType = error.name; if (typeof error.code === 'number') report.errorCode = error.code; process.exitCode = 1;
  report.failureLine = /conference-presentations-live-check\.mjs:(\d+)/.exec(error.stack || '')?.[1];
  console.error('Presentation acceptance failed at ' + stage + '; no credentials or private codes displayed.');
} finally {
  for (const client of clients) await client.close().catch(() => {});
  await browser?.close();
  try { await cleanup(); } catch { report.cleanupFailed = true; report.status = 'failed'; process.exitCode = 1; }
  if (signedIn) {
    try { report.signedOut = (await admin.post('/api/auth/sign-out/', { data: {} })).ok(); } catch { report.signedOut = false; }
    if (!report.signedOut) { report.status = 'failed'; process.exitCode = 1; }
  }
  await admin.dispose(); await anon.dispose(); await voter.dispose();
  report.finishedAt = new Date().toISOString(); report.browserErrors = browserErrors;
  await writeFile(resolve(output, mode === '--apply' ? 'live-report.json' : 'cleanup-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, cleanup: report.ownedResourcesCleaned, signedOut: report.signedOut, stage: report.failedStage }));
}
