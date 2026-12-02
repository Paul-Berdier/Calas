/** Explicit, bounded production recipe. Only creates its own rehearsal, then ends it and archives its template. No email. */
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, request, expect } from '@playwright/test';

const root = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2];
if (!['--apply', '--cleanup'].includes(mode)) {
  console.error('Usage: node scripts/conferences-live-check.mjs --apply | --cleanup. Cette recette crée uniquement une répétition technique puis la clôture.');
  process.exit(1);
}
const base = 'https://www.calas-conseil.fr';
const privateDir = resolve(root, '.cache/conferences-live-20261202');
const statePath = resolve(privateDir, 'state.json');
const output = resolve(root, 'artifacts/conferences-release');
const credentialsPath = process.env.CALAS_ADMIN_CREDENTIALS_FILE || resolve(root, '.cache/railway-review/lancement-20261109/acces-administration.json');
const checks = [], browserErrors = [], externalRequests = [];
let api, anonymous, browser, signedIn = false, journal, stage = 'prepare', failed = false;
let cleanup = { sessionEnded: false, templateArchived: false, signedOut: false };
// PostgreSQL jsonb reorders object properties; ownership must depend on values, not key order.
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const sha = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const pass = name => { checks.push(name); console.log(name); };
const persist = async () => { await mkdir(privateDir, { recursive: true }); await writeFile(statePath, JSON.stringify(journal, null, 2) + '\n', { mode: 0o600 }); };
const json = async response => {
  assert.equal(new URL(response.url()).origin, base, 'Canonical origin must be preserved.');
  assert(response.ok(), `HTTP ${response.status()}`);
  assert.match(response.headers()['cache-control'] || '', /no-store/);
  return response.json();
};
const get = async path => json(await api.get(path));
const post = async (path, data) => json(await api.post(path, { data }));
const ownTemplate = template => template && template.title === journal.input.title && sha({ title: template.title, description: template.description, questions: template.questions }) === journal.templateHash;
const publicPath = () => `/api/conferences/${journal.session.code}/`;
const detailPath = () => `/api/admin/conferences/sessions/${journal.session.id}/`;
async function command(action, questionId) {
  const detail = await get(detailPath());
  return post(detailPath() + 'control/', { version: detail.session.version, action, ...(questionId ? { questionId } : {}) });
}

// Reconcile only the explicitly named recipe resources if a create response was lost.
async function recoverOwnedResources() {
  if (!journal?.input || journal.base !== base) return;
  if (!journal.template) {
    const list = await get('/api/admin/conferences/templates/?q=' + encodeURIComponent(journal.input.title) + '&limit=100');
    const matches = list.items.filter(ownTemplate); assert(matches.length <= 1, 'Ambiguous recipe template requires operator review.');
    if (matches[0]) { journal.template = matches[0]; await persist(); }
  }
  if (journal.template && !journal.session) {
    const list = await get('/api/admin/conferences/sessions/?templateId=' + encodeURIComponent(journal.template.id) + '&limit=100');
    const matches = list.items.filter(item => item.title === journal.sessionTitle && item.rehearsal === true);
    assert(matches.length <= 1, 'Ambiguous recipe session requires operator review.');
    if (matches[0]) { journal.session = matches[0]; await persist(); }
  }
}
async function finishOwnedResources() {
  if (!signedIn || !journal || journal.base !== base) return;
  await recoverOwnedResources();
  if (journal.session) {
    const detail = await get(detailPath());
    assert.equal(detail.session.templateId, journal.template.id); assert.equal(detail.session.title, journal.sessionTitle); assert.equal(detail.session.rehearsal, true);
    if (detail.session.status !== 'ended' && Date.parse(detail.session.expiresAt) > Date.now()) await command('end');
    const ended = await get(detailPath());
    cleanup.sessionEnded = ended.session.status === 'ended' || Date.parse(ended.session.expiresAt) <= Date.now();
    assert(cleanup.sessionEnded);
  } else cleanup.sessionEnded = true;
  if (journal.template) {
    const list = await get('/api/admin/conferences/templates/?q=' + encodeURIComponent(journal.input.title) + '&limit=100');
    const template = list.items.find(item => item.id === journal.template.id);
    assert(ownTemplate(template), 'Do not archive a recipe that someone else has changed.');
    if (!template.archived) await json(await api.patch(`/api/admin/conferences/templates/${template.id}/`, { data: { ...journal.input, version: template.version, archived: true } }));
    const after = await get('/api/admin/conferences/templates/?q=' + encodeURIComponent(journal.input.title) + '&limit=100');
    cleanup.templateArchived = after.items.some(item => item.id === template.id && item.archived === true);
    assert(cleanup.templateArchived);
  } else cleanup.templateArchived = true;
  journal.status = 'closed'; journal.closedAt = new Date().toISOString(); await persist();
}

try {
  try { journal = JSON.parse(await readFile(statePath, 'utf8')); } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  if (mode === '--cleanup') assert(journal?.base === base, 'No recoverable recipe for this origin.');
  else {
    assert(!journal || journal.status === 'closed', 'An unfinished rehearsal exists. Run --cleanup first; do not create another one.');
    const run = randomUUID().slice(0, 8);
    const question = (title, type, labels) => ({ id: randomUUID(), title, type, options: labels.map((label, index) => ({ id: randomUUID(), label, ...(type === 'multiple' && index === labels.length - 1 ? { exclusive: true } : {}) })) });
    const input = {
      title: `RECETTE TECHNIQUE Conférences ${run}`,
      description: 'Répétition de validation technique demandée par Paul. Aucun public invité, aucune donnée personnelle, aucun envoi de mail. Modèle archivé après contrôle.',
      questions: [
        question('Recette technique : quel repère préférez-vous ?', 'single', ['Le cercle', 'Le carré', 'Le triangle']),
        question('Recette technique : quels repères choisissez-vous ?', 'multiple', ['Le cercle', 'Le carré', 'Aucun']),
      ],
    };
    journal = { base, status: 'prepared', startedAt: new Date().toISOString(), input, templateHash: sha(input), sessionTitle: `RÉPÉTITION TECHNIQUE ${run} — aucun public invité` };
    await persist();
  }
  const credentials = JSON.parse(await readFile(credentialsPath, 'utf8'));
  assert.equal(new URL(credentials.origin).origin, base);
  const account = credentials.accounts?.find(item => item.email?.toLowerCase() === 'paul.berdo@hotmail.com');
  assert(account?.password && account.email);
  api = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base }, timeout: 30_000 });
  anonymous = await request.newContext({ baseURL: base, timeout: 30_000 });
  stage = 'login';
  const loginResponse = await api.post('/api/auth/sign-in/email/', { data: { email: account.email, password: account.password } });
  assert.equal(loginResponse.status(), 200); assert.equal(new URL(loginResponse.url()).origin, base);
  const login = await loginResponse.json(); signedIn = true;
  assert(!login.twoFactorRedirect); assert.equal(login.user?.email?.toLowerCase(), 'paul.berdo@hotmail.com');
  if (mode === '--apply') {
    stage = 'private-guards';
    for (const path of ['/api/admin/conferences/templates/', '/api/admin/conferences/sessions/']) {
      const response = await anonymous.get(path); assert.equal(response.status(), 401); assert.match(response.headers()['cache-control'] || '', /no-store/);
    }
    const wrongOrigin = await api.post('/api/admin/conferences/templates/', { data: journal.input, headers: { Origin: 'https://outside.example' } });
    assert.equal(wrongOrigin.status(), 403);
    pass('Connexion nominative réussie ; administration anonyme et origine externe refusées');
    stage = 'create-owned-rehearsal';
    journal.template = await post('/api/admin/conferences/templates/', journal.input); await persist();
    assert(ownTemplate(journal.template));
    journal.session = await post('/api/admin/conferences/sessions/', { templateId: journal.template.id, title: journal.sessionTitle, rehearsal: true, version: journal.template.version }); await persist();
    assert.equal(journal.session.rehearsal, true); journal.status = 'testing'; await persist();
    const participationPage = await anonymous.get(`/participer/${journal.session.code}/`);
    assert.equal(participationPage.status(), 200); assert.match(participationPage.headers()['cache-control'] || '', /no-store/); assert.match(participationPage.headers()['x-robots-tag'] || '', /noindex/); assert.equal(participationPage.headers()['referrer-policy'], 'no-referrer');
    const protection = await anonymous.get(`/admin/conferences/${journal.session.id}/present/`, { maxRedirects: 0 });
    assert([302, 303].includes(protection.status())); assert.match(protection.headers().location || '', /\/admin\/login\//);
    assert.equal((await anonymous.get(detailPath() + 'export/')).status(), 401);
    const waiting = await json(await anonymous.get(publicPath()));
    assert.equal(waiting.status, 'waiting'); assert.equal(waiting.question, null);
    assert.deepEqual(Object.keys(waiting).sort(), ['expiresAt', 'joined', 'question', 'rehearsal', 'selection', 'status', 'title']);
    pass('Répétition distincte créée ; lien non indexable et projection/export privés');
    stage = 'browser-join';
    browser = await chromium.launch({ headless: true });
    async function context(options = {}) {
      const value = await browser.newContext(options);
      await value.route('**/*', route => {
        const url = new URL(route.request().url());
        if (['data:', 'blob:'].includes(url.protocol) || url.origin === base) return route.continue();
        externalRequests.push(url.origin); return route.abort();
      });
      value.on('page', page => page.on('pageerror', () => browserErrors.push('browser-error')));
      return value;
    }
    const one = await context({ viewport: { width: 390, height: 844 } }), two = await context({ viewport: { width: 390, height: 844 } });
    const phone = await one.newPage(), otherPhone = await two.newPage();
    for (const page of [phone, otherPhone]) {
      await page.goto(base + `/participer/${journal.session.code}/`);
      await page.getByRole('button', { name: 'Participer', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Tout est prêt.' })).toBeVisible();
    }
    for (const value of [one, two]) {
      const cookie = (await value.cookies()).find(item => item.name === 'calas_vote_' + journal.session.code);
      assert(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Lax'); assert.equal(cookie.path, publicPath());
    }
    const [single, multiple] = journal.session.questions;
    await command('open', single.id);
    await expect(phone.getByRole('radio', { name: 'Le cercle', exact: true })).toBeVisible({ timeout: 12_000 });
    await phone.getByRole('radio', { name: 'Le cercle', exact: true }).check(); await phone.getByRole('button', { name: 'Envoyer ma réponse' }).click();
    await expect(phone.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    await otherPhone.getByRole('radio', { name: 'Le carré', exact: true }).check(); await otherPhone.getByRole('button', { name: 'Envoyer ma réponse' }).click();
    await expect(otherPhone.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    const state = await json(await one.request.get(base + publicPath()));
    assert.deepEqual(state.selection, [single.options[0].id]); assert(!('results' in state)); assert(!('questions' in state));
    await phone.reload(); await expect(phone.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    assert.equal(await phone.evaluate(() => localStorage.length + sessionStorage.length), 0);
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const firstResults = await get(detailPath()); assert.equal(firstResults.results[0].responses, 2); assert.equal(firstResults.results[0].suppressed, false);
    await command('close');
    assert.equal((await one.request.post(base + publicPath() + 'vote/', { data: { questionId: single.id, optionIds: [single.options[0].id] }, headers: { Origin: base } })).status(), 200);
    assert.equal((await one.request.post(base + publicPath() + 'vote/', { data: { questionId: single.id, optionIds: [single.options[1].id] }, headers: { Origin: base } })).status(), 409);
    pass('Deux navigateurs : vote unique, cookie sécurisé, accusé restauré et absence de résultats publics');
    stage = 'projection';
    const privateContext = await context({ storageState: await api.storageState(), viewport: { width: 1440, height: 900 } });
    const projection = await privateContext.newPage();
    await projection.goto(base + `/admin/conferences/${journal.session.id}/present/`);
    await expect(projection.getByRole('heading', { name: single.title })).toBeVisible();
    await expect(projection.getByRole('list', { name: 'Répartition des réponses' })).not.toBeVisible();
    await command('reveal');
    await expect(projection.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible({ timeout: 12_000 });
    await mkdir(output, { recursive: true });
    await projection.screenshot({ path: resolve(output, 'projection.png'), fullPage: true, mask: [projection.locator('.conference-code'), projection.locator('.conference-qr')] });
    await phone.screenshot({ path: resolve(output, 'participant.png'), fullPage: true, mask: [phone.locator('.cp-session-strip')] });
    await command('hide'); await expect(projection.getByRole('list', { name: 'Répartition des réponses' })).not.toBeVisible({ timeout: 12_000 });
    const csv = await api.get(detailPath() + 'export/'); assert.equal(csv.status(), 200); assert.match(csv.headers()['cache-control'] || '', /no-store/);
    const text = await csv.text(); assert(text.includes('Répétition')); assert(text.includes(single.title)); assert(!text.includes(journal.session.code)); assert(!text.includes(account.email));
    pass('Projection synchronisée, révélation/masquage et export collectif de la répétition');
    stage = 'multiple-choice';
    await command('open', multiple.id);
    await expect(phone.getByRole('checkbox', { name: 'Le cercle', exact: true })).toBeVisible({ timeout: 12_000 });
    await phone.getByRole('checkbox', { name: 'Le cercle', exact: true }).check();
    await phone.getByRole('checkbox', { name: /Aucun/ }).check();
    await expect(phone.getByRole('checkbox', { name: 'Le cercle', exact: true })).not.toBeChecked();
    await phone.getByRole('checkbox', { name: 'Le cercle', exact: true }).check();
    await phone.getByRole('checkbox', { name: 'Le carré', exact: true }).check();
    await expect(phone.getByRole('checkbox', { name: /Aucun/ })).not.toBeChecked();
    await phone.getByRole('button', { name: 'Envoyer ma réponse' }).click(); await expect(phone.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    await command('close');
    await expect(otherPhone.getByText('Le vote est fermé.', { exact: true })).toBeVisible({ timeout: 12_000 });
    assert.equal((await two.request.post(base + publicPath() + 'vote/', { data: { questionId: multiple.id, optionIds: [multiple.options[0].id] }, headers: { Origin: base } })).status(), 409);
    const secondResults = await get(detailPath()); assert.equal(secondResults.results[1].responses, 1); assert.equal(secondResults.results[0].responses, 2);
    pass('Choix multiples/exclusifs et refus d’un nouveau vote après fermeture');
    stage = 'navigation';
    const adminPage = await privateContext.newPage();
    for (const [width, height] of [[1366, 768], [1280, 720], [1024, 600], [390, 844]]) {
      await adminPage.setViewportSize({ width, height }); await adminPage.goto(base + '/admin/conferences/');
      await expect(adminPage.getByRole('heading', { name: 'Conférences', exact: true })).toBeVisible();
      if (width > 800) {
        const nav = adminPage.locator('.admin-nav'); await expect(nav.getByRole('link')).toHaveCount(14);
        assert(await nav.evaluate(element => element.scrollHeight <= element.clientHeight + 1));
        for (const link of await nav.getByRole('link').all()) await expect(link).toBeInViewport();
        await expect(adminPage.locator('.admin-sidebar-signout')).toBeInViewport();
        if (width === 1024) await adminPage.locator('.admin-sidebar').screenshot({ path: resolve(output, 'sidebar.png') });
      } else {
        const trigger = adminPage.getByRole('button', { name: 'Ouvrir le menu d’administration' }); await trigger.click();
        await expect(adminPage.locator('.admin-mobile-nav').getByRole('link')).toHaveCount(14); await adminPage.keyboard.press('Escape'); await expect(trigger).toBeFocused();
      }
      assert(await adminPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    }
    await adminPage.setViewportSize({ width: 1440, height: 1000 });
    await adminPage.getByRole('button', { name: 'Sessions et bilans', exact: true }).click();
    const ownedCard = adminPage.locator('.conference-list-card').filter({ has: adminPage.getByRole('heading', { name: journal.sessionTitle, exact: true }) });
    await ownedCard.getByRole('button', { name: 'Ouvrir la session et son bilan' }).click();
    await expect(adminPage.getByRole('heading', { name: journal.sessionTitle, exact: true })).toBeVisible();
    await adminPage.screenshot({ path: resolve(output, 'regie.png'), fullPage: true, mask: [adminPage.locator('.admin-user'), adminPage.locator('.conference-code'), adminPage.locator('.conference-qr'), adminPage.locator('#conference-participation-link')] });
    assert.deepEqual(browserErrors, []); assert.deepEqual(externalRequests, []);
    pass('Navigation complète sans scroll interne sur ordinateur, menu mobile et régie réservée');
    stage = 'ending';
    await command('end');
    await expect(phone.getByRole('heading', { name: 'Merci pour votre participation.' })).toBeVisible({ timeout: 12_000 });
    await expect(projection.getByRole('heading', { name: 'Merci pour votre participation' })).toBeVisible({ timeout: 12_000 });
    assert.equal((await anonymous.post(publicPath() + 'join/', { data: {}, headers: { Origin: base } })).status(), 409);
    pass('Répétition terminée ; nouvelles participations refusées');
  }
} catch (error) {
  failed = true;
  console.error(JSON.stringify({ status: 'failed', stage, errorType: error?.name || 'Error', details: 'Identifiants de recette conservés dans le journal opérateur ; aucun secret affiché.' }));
} finally {
  await browser?.close();
  try { stage = 'cleanup'; await finishOwnedResources(); }
  catch (error) { failed = true; console.error(JSON.stringify({ status: 'cleanup-required', stage, errorType: error?.name || 'Error', action: 'Relancer uniquement --cleanup après vérification opérateur.' })); }
  if (signedIn && api) {
    try { const logout = await api.post('/api/auth/sign-out/', { data: {} }); assert(logout.ok()); assert.equal((await api.get('/api/admin/conferences/templates/')).status(), 401); cleanup.signedOut = true; }
    catch { failed = true; console.error(JSON.stringify({ status: 'logout-check-failed' })); }
  }
  await api?.dispose(); await anonymous?.dispose();
  await mkdir(output, { recursive: true });
  const report = { status: failed ? 'failed' : 'passed', checkedAt: new Date().toISOString(), mode: mode.slice(2), checks, browserErrors: browserErrors.length, blockedExternalRequests: externalRequests.length, realEmails: 0, realSessionsCreated: 0, rehearsalSessionsCreated: mode === '--apply' && journal?.session ? 1 : 0, cleanup, sourceContentChanged: false, existingCampaignsChanged: false };
  await writeFile(resolve(output, mode === '--cleanup' ? 'cleanup-report.json' : 'live-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, checks: checks.length, cleanup, report: mode === '--cleanup' ? 'artifacts/conferences-release/cleanup-report.json' : 'artifacts/conferences-release/live-report.json' }));
  if (failed) process.exitCode = 1;
}
