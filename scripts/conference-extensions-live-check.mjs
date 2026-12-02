/** Explicit production acceptance: only owned rehearsals, aggregate reads and revocable MCP grants. No email. */
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, request, expect } from '@playwright/test';

const mode = process.argv[2];
assert(['--apply', '--cleanup'].includes(mode), 'Use --apply for an explicit rehearsal or --cleanup for its owned fixtures.');
const base = 'https://www.calas-conseil.fr';
const privateDir = resolve('.cache/conference-extensions-live');
const statePath = resolve(privateDir, 'state.json');
const output = resolve('artifacts/conference-extensions-release');
await mkdir(privateDir, { recursive: true }); await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), status: 'running', checks: [], externalEmails: 0, realSessionsCreated: 0, editorialContentMutations: 0 };
const credentials = JSON.parse(await readFile(resolve('.cache/railway-review/lancement-20261109/acces-administration.json'), 'utf8'));
assert.equal(new URL(credentials.origin).origin, base);
const person = credentials.accounts.find(item => item.email === 'paul.berdo@hotmail.com'); assert(person);
let journal;
try { journal = JSON.parse(await readFile(statePath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
if (mode === '--apply') {
  assert(!journal || journal.cleaned, 'Finish the previous owned acceptance before creating another one.');
  const marker = randomUUID();
  const question = title => ({ id: randomUUID(), title, type: 'single', options: [{ id: randomUUID(), label: 'Oui' }, { id: randomUUID(), label: 'Non' }] });
  journal = { base, clientName: 'Recette MCP conférences ' + marker, title: 'Recette comparaison ' + marker, questions: [question('Question commune de recette'), question('Question avant modification')], sessions: [], tokenIds: [], cleaned: false };
}
assert(journal?.base === base);
const persist = () => writeFile(statePath, JSON.stringify(journal, null, 2) + '\n', { mode: 0o600 });
await persist();
const mcpRequire = createRequire(resolve('apps/mcp/package.json'));
const { Client, StreamableHTTPClientTransport } = await import(pathToFileURL(mcpRequire.resolve('@modelcontextprotocol/client')).href);
const { StdioClientTransport } = await import(pathToFileURL(mcpRequire.resolve('@modelcontextprotocol/client/stdio')).href);
const admin = await request.newContext({ baseURL: base, timeout: 30000, extraHTTPHeaders: { Origin: base } });
const anon = await request.newContext({ baseURL: base, timeout: 30000 });
const clients = [], voters = [], browserErrors = [];
let browser, signedIn = false, stage = 'login';
const pass = name => { report.checks.push(name); console.log(name); };
const json = async response => { assert(response.ok(), 'HTTP ' + response.status()); return response.json(); };
const get = path => admin.get(path).then(json);
const post = (path, data) => admin.post(path, { data }).then(json);
const call = async (client, name, args) => { const result = await client.callTool({ name, arguments: args }); assert(!result.isError, name + ' rejected'); return JSON.parse(result.content[0].text); };
async function expectDenied(pending) {
  let result;
  try { result = await pending; }
  catch (error) { assert.equal(error.name, 'ProtocolError'); assert([-32601, -32602].includes(error.code)); return; }
  assert.equal(result.isError, true);
}
async function localClient(scopes) {
  const token = await post('/api/admin/integrations/tokens/', { name: journal.clientName.slice(0, 68) + ' local', scopes });
  journal.tokenIds.push(token.item.id); await persist();
  const client = new Client({ name: 'calas-conference-acceptance-local', version: '1.0.0' }); clients.push(client);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [resolve('apps/mcp/dist/index.mjs')], env: { ...process.env, CALAS_MCP_URL: base, CALAS_MCP_TOKEN: token.token }, stderr: 'pipe' }));
  return client;
}
async function cleanup() {
  if (!signedIn) return;
  const templates = await get('/api/admin/conferences/templates/?q=' + encodeURIComponent(journal.title) + '&limit=100');
  const matches = templates.items.filter(item => item.title === journal.title);
  assert(matches.length <= 1, 'Owned fixture ambiguous');
  if (matches[0]) {
    const template = matches[0];
    assert.deepEqual(template.questions.map(q => q.id), journal.questions.map(q => q.id));
    const sessions = await get('/api/admin/conferences/sessions/?templateId=' + template.id + '&limit=100');
    for (const session of sessions.items) {
      assert(session.rehearsal && session.title.startsWith(journal.title + ' — '));
      if (session.status !== 'ended' && Date.parse(session.expiresAt) > Date.now()) await post('/api/admin/conferences/sessions/' + session.id + '/control/', { version: session.version, action: 'end' });
    }
    if (!template.archived) await json(await admin.patch('/api/admin/conferences/templates/' + template.id + '/', { data: { title: template.title, description: template.description, questions: template.questions, version: template.version, archived: true } }));
    report.rehearsalsEnded = sessions.items.length;
  }
  for (const id of journal.tokenIds) await post('/api/admin/integrations/tokens/' + id + '/revoke/', {});
  const connections = await get('/api/admin/integrations/oauth/connections/');
  for (const item of connections.items.filter(item => item.clientName === journal.clientName && !item.revokedAt)) await post('/api/admin/integrations/oauth/connections/' + item.id + '/revoke/', {});
  journal.cleaned = true; await persist(); report.ownedResourcesCleaned = true;
}
try {
  const login = await admin.post('/api/auth/sign-in/email/', { data: { email: person.email, password: person.password } });
  assert.equal(login.status(), 200); assert.equal(Boolean((await login.json()).twoFactorRedirect), false); signedIn = true;
  if (mode === '--apply') {
    stage = 'authorization';
    assert.equal((await anon.get('/api/admin/conferences/comparison/?sessionIds=' + randomUUID() + ',' + randomUUID())).status(), 401);
    const readonly = await localClient(['read']);
    const readTools = (await readonly.listTools()).tools;
    assert.equal(readTools.filter(t => /conference/.test(t.name)).length, 4);
    await expectDenied(readonly.callTool({ name: 'calas_create_conference_template', arguments: { title: journal.title, description: '', questions: journal.questions } }));
    const local = await localClient(['read', 'conferences']);
    assert.equal((await local.listTools()).tools.filter(t => /conference/.test(t.name)).length, 8);
    const metadata = await json(await anon.get('/.well-known/oauth-authorization-server')); assert(metadata.scopes_supported.includes('conferences'));
    pass('Anonymous access and read-only grants cannot mutate conferences; local scope exposes eight tools');

    stage = 'oauth';
    const registration = await anon.post('/oauth/register/', { data: { client_name: journal.clientName, redirect_uris: ['https://client.example.test/callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] } });
    assert.equal(registration.status(), 201); const registered = await registration.json();
    const verifier = randomBytes(48).toString('base64url'), state = randomBytes(24).toString('base64url');
    const authorization = new URL(base + '/oauth/authorize/');
    authorization.search = new URLSearchParams({ response_type: 'code', client_id: registered.client_id, redirect_uri: 'https://client.example.test/callback', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', scope: 'read conferences', resource: base + '/mcp/', state }).toString();
    browser = await chromium.launch(); const context = await browser.newContext({ storageState: await admin.storageState(), viewport: { width: 1440, height: 1000 } }); const page = await context.newPage();
    page.on('pageerror', () => browserErrors.push('pageerror'));
    await page.route('https://client.example.test/callback**', route => route.fulfill({ status: 200, contentType: 'text/html', body: 'Recette terminée' }));
    await page.goto(authorization.href); await expect(page.getByText('Préparer les conférences et piloter leurs sessions', { exact: true })).toBeVisible();
    await Promise.all([page.waitForURL('https://client.example.test/callback**'), page.getByRole('button', { name: 'Autoriser la connexion' }).click()]);
    const returned = new URL(page.url()); assert.equal(returned.searchParams.get('state'), state);
    const oauth = await json(await anon.post('/oauth/token/', { form: { grant_type: 'authorization_code', client_id: registered.client_id, code: returned.searchParams.get('code'), code_verifier: verifier, redirect_uri: 'https://client.example.test/callback', resource: base + '/mcp/' } }));
    assert(oauth.scope.split(' ').includes('conferences'));
    const remote = new Client({ name: 'calas-conference-acceptance-remote', version: '1.0.0' }); clients.push(remote);
    await remote.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp/'), { requestInit: { headers: { Authorization: 'Bearer ' + oauth.access_token } } }));
    assert.equal((await remote.listTools()).tools.filter(t => /conference/.test(t.name)).length, 8);
    pass('Remote OAuth consent, PKCE and conference permission verified with official SDK');

    stage = 'mcp-lifecycle';
    let template = await call(remote, 'calas_create_conference_template', { title: journal.title, description: 'Données fictives, aucune conférence réelle.', questions: journal.questions });
    journal.templateId = template.id; await persist();
    await expectDenied(remote.callTool({ name: 'calas_create_conference_session', arguments: { templateId: template.id, title: journal.title + ' — refus attendu', rehearsal: true, version: template.version } }));
    for (let index = 0; index < 2; index++) {
      if (index === 1) {
        const questions = structuredClone(journal.questions); questions[1].title = 'Question après modification';
        template = await call(remote, 'calas_update_conference_template', { id: template.id, changes: { title: template.title, description: template.description, questions, version: template.version } });
      }
      const session = await call(remote, 'calas_create_conference_session', { templateId: template.id, title: journal.title + ' — ' + (index ? 'B' : 'A'), rehearsal: true, version: template.version, confirmation: true });
      journal.sessions.push(session.id); await persist();
      const opened = await call(local, 'calas_control_conference_session', { id: session.id, version: session.version, action: 'open', questionId: journal.questions[0].id, confirmation: true });
      await expectDenied(remote.callTool({ name: 'calas_control_conference_session', arguments: { id: session.id, version: session.version, action: 'close', confirmation: true } }));
      for (let participant = 0; participant < 2; participant++) {
        const voter = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } }); voters.push(voter);
        await json(await voter.post('/api/conferences/' + session.code + '/join/', { data: {} }));
        await json(await voter.post('/api/conferences/' + session.code + '/vote/', { data: { questionId: journal.questions[0].id, optionIds: [journal.questions[0].options[index && participant ? 1 : 0].id] } }));
      }
      const closed = await call(local, 'calas_control_conference_session', { id: session.id, version: opened.session.version, action: 'close', confirmation: true });
      await call(remote, 'calas_control_conference_session', { id: session.id, version: closed.session.version, action: 'reveal', confirmation: true });
    }
    const listed = await call(remote, 'calas_conference_sessions', { templateId: template.id, rehearsal: true }); assert.equal(listed.total, 2);
    const comparison = await call(remote, 'calas_compare_conference_sessions', { sessionIds: journal.sessions });
    assert.equal(comparison.questions.length, 1); assert.equal(comparison.excluded.length, 2);
    const cells = comparison.questions[0].cells;
    assert.equal(cells[0].options[0].percentage, 100); assert.equal(cells[1].options[0].percentage, 50); assert.equal(cells[1].options[0].deltaPoints, -50);
    assert(!JSON.stringify(comparison).includes('voter_hash')); assert(!JSON.stringify(comparison).includes('"code"'));
    pass('Both MCP transports prepare and control two rehearsals; missing confirmation and stale versions rejected');
    pass('Known votes produce 100% versus 50% and minus 50 points; changed questions excluded');

    stage = 'admin-comparison';
    const apiComparison = await get('/api/admin/conferences/comparison/?sessionIds=' + journal.sessions.join(','));
    assert.deepEqual(apiComparison.questions, comparison.questions);
    const csv = await admin.get('/api/admin/conferences/comparison/export/?sessionIds=' + journal.sessions.join(','));
    assert.equal(csv.status(), 200); assert.match(csv.headers()['cache-control'], /no-store/); assert((await csv.text()).includes('Question exclue'));
    await page.goto(base + '/admin/conferences/'); await page.getByRole('button', { name: 'Comparer les sessions', exact: true }).click();
    await page.getByRole('radio', { name: 'Répétitions', exact: true }).check(); await page.getByLabel('Rechercher une session', { exact: true }).fill(journal.title);
    await expect(page.getByRole('checkbox')).toHaveCount(2);
    await page.getByRole('checkbox', { name: new RegExp(' — A') }).check(); await page.getByRole('checkbox', { name: new RegExp(' — B') }).check();
    await page.getByRole('button', { name: 'Comparer la sélection', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Comparaison affichée', exact: true })).toBeVisible();
    await expect(page.locator('.comparison-table').getByText('-50 points', { exact: true })).toBeVisible();
    const downloaded = page.waitForEvent('download'); await page.getByRole('button', { name: 'Exporter la comparaison CSV' }).click(); const download = await downloaded;
    const exported = await readFile(await download.path(), 'utf8'); assert(exported.includes('Question exclue')); assert(exported.includes('50'));
    await page.screenshot({ path: resolve(output, 'comparison-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await expect(page.locator('.comparison-mobile').getByText('-50 points', { exact: true })).toBeVisible();
    await page.screenshot({ path: resolve(output, 'comparison-mobile.png'), fullPage: true });
    assert.equal(browserErrors.length, 0);
    pass('Live authenticated API, exact CSV snapshot and desktop/mobile comparison verified');

    stage = 'revoke';
    await anon.post('/oauth/revoke/', { form: { client_id: registered.client_id, token: oauth.refresh_token } });
    assert.equal((await anon.post('/mcp/', { headers: { Authorization: 'Bearer ' + oauth.access_token, Accept: 'application/json, text/event-stream' }, data: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).status(), 401);
    pass('Remote conference grant revocation is immediate');
  }
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failedStage = stage; report.errorType = error.name; if (typeof error.code === 'number') report.errorCode = error.code; process.exitCode = 1;
  report.failureLine = /conference-extensions-live-check\.mjs:(\d+)/.exec(error.stack || '')?.[1];
  console.error('Conference extension acceptance failed at ' + stage + '; no credentials or private codes displayed.');
} finally {
  for (const client of clients) await client.close().catch(() => {});
  for (const voter of voters) await voter.dispose(); await browser?.close();
  try { await cleanup(); } catch { report.cleanupFailed = true; report.status = 'failed'; process.exitCode = 1; }
  if (signedIn) report.signedOut = (await admin.post('/api/auth/sign-out/', { data: {} })).ok();
  await admin.dispose(); await anon.dispose(); report.finishedAt = new Date().toISOString(); report.browserErrors = browserErrors;
  await writeFile(resolve(output, mode === '--apply' ? 'live-report.json' : 'cleanup-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, cleanup: report.ownedResourcesCleaned, signedOut: report.signedOut, stage: report.failedStage }));
}
