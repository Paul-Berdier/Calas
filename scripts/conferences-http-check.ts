/** Isolated PostgreSQL + real Better Auth + standalone HTTP recipe. No email, public content seed or production connection. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { loadEnvFile } from 'node:process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, request, expect, type APIRequestContext } from '@playwright/test';
import { getPool, closeDatabase } from '../apps/web/src/server/db';
import { migrateDatabase } from '../apps/web/src/server/db/migrate';
import { stressConferencePreset, type ConferenceDetail, type ConferencePublicState, type ConferenceSession, type ConferenceTemplate } from '../apps/web/src/lib/conferences';

const root = fileURLToPath(new URL('../', import.meta.url));
try { loadEnvFile(resolve(root, 'apps/web/.env')); } catch { /* An explicit local test environment may be injected. */ }
const original = process.env.DATABASE_URL;
assert(original, 'Configure a local DATABASE_URL before this recipe.');
assert(['localhost', '127.0.0.1'].includes(new URL(original).hostname), 'Local database only.');
const base = 'http://localhost:4356';
// Refuse to reuse a server that could belong to another recipe.
await new Promise<void>((resolve, reject) => {
  const probe = createServer(); probe.once('error', () => reject(new Error('Port 4356 is already in use; stop its owner before running this recipe.')));
  probe.listen(4356, '127.0.0.1', () => probe.close(() => resolve()));
});
const database = `calas_conference_http_${randomUUID().replaceAll('-', '')}`;
assert(/^calas_conference_http_[a-f0-9]{32}$/.test(database));
const userId = randomUUID(), email = `conference-${randomUUID()}@example.test`, password = randomBytes(32).toString('base64url');
const clients: APIRequestContext[] = [], checks: string[] = [], browserErrors: string[] = [];
let server: ReturnType<typeof spawn> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let databaseCreated = false;
const pass = (name: string) => { checks.push(name); console.log(name); };
const makeClient = async () => { const client = await request.newContext({ baseURL: base }); clients.push(client); return client; };
try {
  await getPool().query(`CREATE DATABASE "${database}"`); databaseCreated = true; await closeDatabase();
  const isolated = new URL(original); isolated.pathname = '/' + database;
  Object.assign(process.env, {
    DATABASE_URL: isolated.href, SITE_ENV: 'staging', CONTENT_MODE: 'database', SITE_URL: base, BETTER_AUTH_URL: base,
    HOST: '127.0.0.1', PORT: '4356', BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), AUTH_TEST_PASSWORD_ONLY_USER_ID: userId,
    ALLOW_REAL_EMAIL: 'false', AUTH_MAIL_TRANSPORT: 'disabled', OUTREACH_MAIL_TRANSPORT: 'simulation', OUTREACH_RUNNER_ENABLED: 'false', CONFERENCE_RETENTION_ENABLED: 'false', TRUST_RAILWAY_PROXY: 'false', PUBLIC_SITE_ALIAS: '',
  });
  for (const key of Object.keys(process.env).filter(key => key.startsWith('STATUS_S3_') || key.startsWith('SMTP_') || key.startsWith('BACKUP_'))) delete process.env[key];
  await migrateDatabase(resolve(root, 'drizzle'));
  const webRequire = createRequire(resolve(root, 'apps/web/package.json'));
  const { hashPassword } = await import(pathToFileURL(webRequire.resolve('better-auth/crypto')).href) as { hashPassword: (password: string) => Promise<string> };
  // This account exists only in the isolated database. Use Better Auth's own password hash; never synthesize an authenticated session or MFA flag.
  await getPool().query("INSERT INTO auth_user(id,name,email,email_verified,role,disabled,two_factor_enabled) VALUES($1,'Recette conférences',$2,true,'administrator',false,false)", [userId, email]);
  await getPool().query("INSERT INTO auth_account(id,account_id,provider_id,user_id,password) VALUES($1,$2,'credential',$2,$3)", [randomUUID(), userId, await hashPassword(password)]);
  server = spawn(process.execPath, ['dist/start.mjs'], { cwd: resolve(root, 'apps/web'), env: process.env, stdio: ['ignore', 'ignore', 'ignore'], windowsHide: true });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) break;
    try { if ((await fetch(base + '/api/health/')).ok) { ready = true; break; } } catch { /* The locally built server is starting. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert(ready, 'Rebuild the standalone server before this HTTP recipe.');
  const admin = await makeClient(), anonymous = await makeClient();
  const call = (path: string, data?: unknown, origin = base) => admin.fetch(path, { method: data === undefined ? 'GET' : 'POST', data, headers: { Origin: origin } });
  async function ok<T>(path: string, data?: unknown): Promise<T> {
    const response = await call(path, data); assert(response.ok(), `${path}: HTTP ${response.status()}`);
    assert.match(response.headers()['cache-control'] ?? '', /no-store/); return response.json() as Promise<T>;
  }
  for (const path of ['/api/admin/conferences/templates/', '/api/admin/conferences/sessions/']) {
    const response = await anonymous.get(path); assert.equal(response.status(), 401); assert.match(response.headers()['cache-control'] ?? '', /no-store/);
  }
  const login = await call('/api/auth/sign-in/email/', { email, password }); assert.equal(login.status(), 200);
  const storedSessions = (await getPool().query('SELECT mfa_verified FROM auth_session WHERE user_id=$1', [userId])).rows;
  assert.equal(storedSessions.length, 1); assert.equal(storedSessions[0].mfa_verified, false);
  const preset = {...stressConferencePreset(),slides:[]};
  const explanation = 'Les besoins exprimés sont des repères collectifs.\nCette question ne constitue pas un diagnostic personnel.';
  const multipleExplanation = 'Plusieurs signaux peuvent coexister. Prenons le temps d’en parler.';
  const input = { ...preset, title: 'Conférence HTTP isolée', questions: [{ ...preset.questions[1], explanation }, { ...preset.questions[0], explanation: multipleExplanation }, ...preset.questions.slice(2)] };
  assert.equal((await call('/api/admin/conferences/templates/', input, 'https://outside.example')).status(), 403);
  assert.equal((await admin.post('/api/admin/conferences/templates/', { data: input })).status(), 403);
  assert.equal((await call('/api/admin/conferences/templates/', { ...input, extra: true })).status(), 422);
  const template = await ok<ConferenceTemplate>('/api/admin/conferences/templates/', input);
  const listed = await ok<{ items: ConferenceTemplate[]; total: number }>('/api/admin/conferences/templates/?q=HTTP&limit=1');
  assert.equal(listed.total, 1); assert.equal(listed.items[0].id, template.id);
  const session = await ok<ConferenceSession>('/api/admin/conferences/sessions/', { templateId: template.id, title: 'Session HTTP publique', rehearsal: false, version: template.version });
  const detailPath = `/api/admin/conferences/sessions/${session.id}/`;
  const controlPath = detailPath + 'control/';
  const publicPath = `/api/conferences/${session.code}/`;
  async function publicState(client: APIRequestContext): Promise<ConferencePublicState> {
    const response = await client.get(publicPath); assert.equal(response.status(), 200);
    assert.match(response.headers()['cache-control'] ?? '', /no-store/);
    const state = await response.json() as ConferencePublicState;
    assert.deepEqual(Object.keys(state).sort(), ['expiresAt', 'explanation', 'joined', 'question', 'rehearsal', 'result', 'selection', 'status', 'title', 'version']);
    assert(Number.isSafeInteger(state.version));
    if (state.question) assert.deepEqual(Object.keys(state.question).sort(), ['id', 'options', 'title', 'type']);
    return state;
  }
  async function control(action: string, questionId?: string): Promise<ConferenceDetail> {
    const current = await ok<ConferenceDetail>(detailPath);
    return ok<ConferenceDetail>(controlPath, { version: current.session.version, action, ...(questionId ? { questionId } : {}) });
  }
  pass('Authentification réelle par mot de passe, session non MFA et gardes anonyme/origine/validation');

  // Validate both allowed editorial roles and rejection of a disabled or unverified account.
  await getPool().query("UPDATE auth_user SET role='editor' WHERE id=$1", [userId]);
  assert.equal((await call(detailPath)).status(), 200);
  await getPool().query('UPDATE auth_user SET email_verified=false WHERE id=$1', [userId]);
  assert.equal((await call(detailPath)).status(), 403);
  await getPool().query('UPDATE auth_user SET email_verified=true,disabled=true WHERE id=$1', [userId]);
  assert.equal((await call(detailPath)).status(), 401);
  await getPool().query("UPDATE auth_user SET disabled=false,role='administrator' WHERE id=$1", [userId]);
  assert.equal((await call(detailPath)).status(), 200);
  pass('Droits éditeur/administrateur et refus immédiat du compte non vérifié ou suspendu');

  assert.equal((await anonymous.get(detailPath)).status(), 401);
  assert.equal((await anonymous.get(detailPath + 'export/')).status(), 401);
  const privateScreen = await anonymous.get(`/admin/conferences/${session.id}/present/`, { maxRedirects: 0 });
  assert([302, 303].includes(privateScreen.status())); assert.match(privateScreen.headers().location ?? '', /\/admin\/login\//);
  const joinPage = await anonymous.get(`/participer/${session.code}/`); assert.equal(joinPage.status(), 200);
  assert.match(joinPage.headers()['cache-control'] ?? '', /no-store/); assert.match(joinPage.headers()['x-robots-tag'] ?? '', /noindex/);
  assert.equal(joinPage.headers()['referrer-policy'], 'no-referrer');
  const entryRedirect = await anonymous.get('/participer/?code=' + session.code.slice(0, 6).toLowerCase() + '-' + session.code.slice(6).toLowerCase(), { maxRedirects: 0 });
  assert.equal(entryRedirect.status(), 303); assert.equal(entryRedirect.headers().location, `/participer/${session.code}/`);
  assert.equal((await anonymous.get('/participer/not-a-code/')).status(), 404);
  const initialState = await publicState(anonymous);
  assert.equal(initialState.question, null); assert.equal(initialState.result, null); assert.equal(initialState.explanation, null);
  assert.equal(initialState.version, session.version);
  const voters = await Promise.all(Array.from({ length: 5 }, () => makeClient()));
  const single = session.questions[0], multiple = session.questions[1];
  const answer = { questionId: single.id, optionIds: [single.options[0].id] };
  assert.equal((await anonymous.post(publicPath + 'vote/', { data: answer, headers: { Origin: base } })).status(), 401);
  assert.equal((await voters[0].post(publicPath + 'join/', { data: {}, headers: { Origin: 'https://outside.example' } })).status(), 403);
  for (const voter of voters) {
    const joined = await voter.post(publicPath + 'join/', { data: {}, headers: { Origin: base } }); assert.equal(joined.status(), 200); assert.equal((await joined.json()).joined, true);
    const cookie = (await voter.storageState()).cookies.find(item => item.name === 'calas_vote_' + session.code);
    assert(cookie); assert.equal(cookie.httpOnly, true); assert.equal(cookie.sameSite, 'Lax'); assert.equal(cookie.path, publicPath);
    assert.equal(cookie.secure, false, 'Local HTTP fixture only; HTTPS production sets Secure.');
    const repeated = await voter.post(publicPath + 'join/', { data: {}, headers: { Origin: base } }); assert.equal(repeated.status(), 200);
    assert.equal((await voter.storageState()).cookies.find(item => item.name === cookie.name)?.value, cookie.value);
  }
  pass('Projection privée, page mobile noindex/no-store, lien normalisé et cookie temporaire HttpOnly limité à la session');

  const opened = await control('open', single.id);
  assert.equal((await call(controlPath, { version: opened.session.version - 1, action: 'close' })).status(), 409);
  assert.equal((await voters[0].post(publicPath + 'vote/', { data: answer, headers: { Origin: 'https://outside.example' } })).status(), 403);
  const duplicates = await Promise.all([0, 1].map(() => voters[0].post(publicPath + 'vote/', { data: answer, headers: { Origin: base } })));
  assert(duplicates.every(response => response.status() === 200));
  assert.equal((await voters[0].post(publicPath + 'vote/', { data: { ...answer, optionIds: [single.options[1].id] }, headers: { Origin: base } })).status(), 409);
  assert.equal((await getPool().query('SELECT count(*)::int count FROM conference_responses WHERE session_id=$1', [session.id])).rows[0].count, 1);
  const ownState = await publicState(voters[0]); assert.deepEqual(ownState.selection, answer.optionIds);
  assert.equal((await publicState(voters[1])).selection, null);
  assert(!('results' in ownState)); assert(!('questions' in ownState)); assert(!('responses' in ownState));
  assert.equal(ownState.result, null); assert.equal(ownState.explanation, null); assert.equal(ownState.version, opened.session.version);
  for (let index = 1; index < 4; index++) assert.equal((await voters[index].post(publicPath + 'vote/', { data: { ...answer, optionIds: [single.options[index % 2].id] }, headers: { Origin: base } })).status(), 200);
  const underThreshold = await ok<ConferenceDetail>(detailPath), protectedResult = underThreshold.results.find(item => item.questionId === single.id)!;
  assert.equal(protectedResult.responses, 4); assert.equal(protectedResult.suppressed, true); assert(protectedResult.options.every(item => item.count === null && item.percentage === null));
  assert.equal((await voters[4].post(publicPath + 'vote/', { data: answer, headers: { Origin: base } })).status(), 200);
  const fullResult = (await ok<ConferenceDetail>(detailPath)).results.find(item => item.questionId === single.id)!;
  assert.equal(fullResult.responses, 5); assert.equal(fullResult.suppressed, false); assert.equal(fullResult.options[0].count, 3); assert.equal(fullResult.options[1].count, 2);
  assert.equal((await publicState(voters[0])).result, null, 'Five responses do not reveal themselves before the facilitator acts.');
  const revealed = await control('reveal');
  assert.equal(revealed.session.status, 'closed'); assert.equal(revealed.session.resultsVisible, true);
  assert(revealed.session.revealedQuestionIds.includes(single.id));
  const revealedState = await publicState(voters[0]);
  assert.deepEqual(revealedState.result, fullResult); assert.equal(revealedState.explanation, explanation);
  assert.deepEqual(revealedState.selection, answer.optionIds); assert.equal(revealedState.version, revealed.session.version);
  const anonymousRevealed = await publicState(anonymous);
  assert.equal(anonymousRevealed.result, null); assert.equal(anonymousRevealed.explanation, null); assert.equal(anonymousRevealed.selection, null);
  const observer = await makeClient();
  const observeJoin = await observer.post(publicPath + 'join/', { data: {}, headers: { Origin: base } }); assert.equal(observeJoin.status(), 200);
  const observerState = await publicState(observer);
  assert.equal(observerState.selection, null); assert.deepEqual(observerState.result, fullResult); assert.equal(observerState.explanation, explanation);
  assert.equal((await observer.post(publicPath + 'vote/', { data: answer, headers: { Origin: base } })).status(), 409);
  assert.equal((await voters[0].post(publicPath + 'vote/', { data: answer, headers: { Origin: base } })).status(), 200);
  assert.equal((await call(controlPath, { version: revealed.session.version, action: 'open', questionId: single.id })).status(), 409);
  const csv = await call(detailPath + 'export/'); assert.equal(csv.status(), 200); assert.match(csv.headers()['content-type'], /text\/csv/);
  const csvText = await csv.text(); assert(csvText.includes(single.title)); assert(csvText.includes('Réponses enregistrées')); assert(!csvText.includes(email)); assert(!csvText.includes('voter_hash'));
  pass('Votes simultanés idempotents, conflit de modification, cinq réponses requises et export collectif sans identifiants');
  pass('Révélation ferme le vote, résultats et explication uniquement aux participants, propre réponse conservée et reprise interdite');

  // Real browsers verify that the standalone route, CSP and React hydration work together.
  browser = await chromium.launch({ headless: true });
  await mkdir(resolve(root, 'artifacts/conferences-http'), { recursive: true });
  for (const role of ['administrator', 'editor']) {
    await getPool().query('UPDATE auth_user SET role=$2 WHERE id=$1', [userId, role]);
    const navigationContext = await browser.newContext({ storageState: await admin.storageState() });
    const navigationPage = await navigationContext.newPage(); navigationPage.on('pageerror', error => browserErrors.push(error.message));
    const count = role === 'administrator' ? 14 : 12;
    for (const [width, height] of [[1366, 768], [1280, 720], [1024, 600], [390, 844]]) {
      await navigationPage.setViewportSize({ width, height });
      await navigationPage.goto(base + '/admin/conferences/');
      await expect(navigationPage.getByRole('heading', { name: 'Conférences', exact: true })).toBeVisible();
      if (width > 800) {
        const nav = navigationPage.locator('.admin-nav');
        await expect(nav.getByRole('link')).toHaveCount(count);
        const dimensions = await nav.evaluate(element => ({ height: element.clientHeight, scroll: element.scrollHeight }));
        assert(dimensions.scroll <= dimensions.height + 1, `${role} ${width}x${height}: navigation must not scroll internally`);
        for (const link of await nav.getByRole('link').all()) await expect(link).toBeInViewport();
        await expect(navigationPage.locator('.admin-sidebar-signout')).toBeInViewport();
        if (width === 1024) await navigationPage.locator('.admin-sidebar').screenshot({ path: resolve(root, `artifacts/conferences-http/sidebar-${role}-${width}.png`) });
      } else {
        const trigger = navigationPage.getByRole('button', { name: 'Ouvrir le menu d’administration' });
        await trigger.click();
        await expect(navigationPage.locator('.admin-mobile-nav').getByRole('link')).toHaveCount(count);
        await expect(navigationPage.locator('.admin-mobile-nav').getByRole('link', { name: 'Conférences', exact: true })).toBeVisible();
        await navigationPage.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      }
      assert(await navigationPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    }
    if (role === 'administrator') {
      await navigationPage.setViewportSize({ width: 1440, height: 1000 });
      await navigationPage.getByRole('button', { name: 'Sessions et bilans', exact: true }).click();
      await navigationPage.getByRole('button', { name: 'Ouvrir la session et son bilan', exact: true }).click();
      await expect(navigationPage.getByRole('heading', { name: session.title, exact: true })).toBeVisible();
      await navigationPage.screenshot({ path: resolve(root, 'artifacts/conferences-http/regie.png'), fullPage: true });
    }
    await navigationContext.close();
  }
  await getPool().query("UPDATE auth_user SET role='administrator' WHERE id=$1", [userId]);
  pass('Navigation complète : 14 liens administrateur et 12 éditeur à 1366×768, 1280×720, 1024×600, menu mobile et retour du focus');
  const privateContext = await browser.newContext({ storageState: await admin.storageState(), viewport: { width: 1440, height: 900 } });
  const projection = await privateContext.newPage(); projection.on('pageerror', error => browserErrors.push(error.message));
  await projection.goto(base + `/admin/conferences/${session.id}/present/`);
  await expect(projection.getByRole('heading', { name: single.title })).toBeVisible();
  await expect(projection.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible();
  const hidden = await control('hide');
  assert.equal(hidden.session.status, 'closed'); assert.equal(hidden.session.resultsVisible, false);
  const hiddenState = await publicState(voters[0]);
  assert.equal(hiddenState.result, null); assert.equal(hiddenState.explanation, null);
  assert(hiddenState.version > revealedState.version);
  assert.equal((await call(controlPath, { version: hidden.session.version, action: 'open', questionId: single.id })).status(), 409, 'Hiding results must not make an exposed question votable again.');
  await expect(projection.getByRole('list', { name: 'Répartition des réponses' })).not.toBeVisible({ timeout: 8000 });
  const mobileContext = await browser.newContext({ storageState: await voters[0].storageState(), viewport: { width: 390, height: 844 } });
  const mobile = await mobileContext.newPage(); mobile.on('pageerror', error => browserErrors.push(error.message));
  await mobile.goto(base + `/participer/${session.code}/`);
  await expect(mobile.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
  await expect(mobile.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
  assert.equal(await mobile.evaluate(() => localStorage.length + sessionStorage.length), 0);
  await control('reveal');
  await expect(mobile.getByRole('heading', { name: 'Résultats du groupe' })).toBeVisible({ timeout: 8000 });
  await expect(mobile.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible();
  await expect(mobile.locator('.cp-explanation p')).toHaveText(explanation);
  await expect(mobile.locator('.cp-confirmation').getByText(single.options[0].label, { exact: true })).toBeVisible();
  await expect(projection.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible({ timeout: 8000 });
  assert(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const noJs = await browser.newContext({ javaScriptEnabled: false }); const plain = await noJs.newPage();
  await plain.goto(base + `/participer/${session.code}/`); await expect(plain.getByRole('heading', { name: 'Activez JavaScript pour participer.' })).toBeVisible(); await noJs.close();
  await mobile.screenshot({ path: resolve(root, 'artifacts/conferences-http/participant.png'), fullPage: true });
  await projection.screenshot({ path: resolve(root, 'artifacts/conferences-http/projection.png'), fullPage: true });
  pass('Vraies pages compilées : projection privée et résultats téléphone synchronisés, explication, propre réponse, absence de stockage et message sans JavaScript');

  const multipleOpened = await control('open', multiple.id);
  const multipleState = await publicState(voters[0]);
  assert.equal(multipleState.question?.id, multiple.id); assert.equal(multipleState.result, null); assert.equal(multipleState.explanation, null); assert.equal(multipleState.selection, null);
  assert.equal(multipleState.version, multipleOpened.session.version);
  await expect(mobile.getByRole('heading', { name: multiple.title })).toBeVisible({ timeout: 8000 });
  await expect(mobile.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
  await expect(mobile.getByRole('heading', { name: 'Éclairage de l’animatrice' })).toHaveCount(0);
  const exclusive = multiple.options.find(item => item.exclusive)!;
  assert.equal((await voters[0].post(publicPath + 'vote/', { data: { questionId: multiple.id, optionIds: [exclusive.id, multiple.options[0].id] }, headers: { Origin: base } })).status(), 422);
  const multiAnswer = { questionId: multiple.id, optionIds: [multiple.options[1].id, multiple.options[0].id] };
  assert.equal((await voters[0].post(publicPath + 'vote/', { data: multiAnswer, headers: { Origin: base } })).status(), 200);
  await control('close');
  assert.equal((await voters[0].post(publicPath + 'vote/', { data: multiAnswer, headers: { Origin: base } })).status(), 200, 'A response already committed stays idempotent after closure.');
  assert.equal((await voters[1].post(publicPath + 'vote/', { data: multiAnswer, headers: { Origin: base } })).status(), 409);
  assert.equal((await publicState(voters[0])).result, null, 'Closure alone does not reveal the aggregate.');
  const protectedReveal = await control('reveal');
  const protectedState = await publicState(voters[0]);
  assert.equal(protectedState.result?.responses, 1); assert.equal(protectedState.result?.suppressed, true);
  assert(protectedState.result);
  assert(protectedState.result.options.every(option => option.count === null && option.percentage === null));
  assert.equal(protectedState.explanation, multipleExplanation);
  await expect(mobile.getByText(/La répartition reste masquée : au moins 5 réponses/)).toBeVisible({ timeout: 8000 });
  await expect(mobile.getByRole('list', { name: 'Répartition des réponses' })).toHaveCount(0);
  await expect(mobile.locator('.cp-explanation p')).toHaveText(multipleExplanation);
  assert.equal((await call(controlPath, { version: protectedReveal.session.version, action: 'open', questionId: multiple.id })).status(), 409);
  await control('hide');
  assert.equal((await publicState(voters[0])).explanation, null);
  await expect(mobile.getByRole('heading', { name: 'Éclairage de l’animatrice' })).toHaveCount(0, { timeout: 8000 });
  pass('Nouvelle question masque le résultat précédent ; sous cinq réponses, explication seule et masquage synchronisé sans reprise du vote');
  const racingQuestion = session.questions[2];
  const racing = await control('open', racingQuestion.id);
  const racingAnswer = { questionId: racingQuestion.id, optionIds: [racingQuestion.options[0].id] };
  const [raceVote, raceClose] = await Promise.all([
    voters[0].post(publicPath + 'vote/', { data: racingAnswer, headers: { Origin: base } }),
    call(controlPath, { version: racing.session.version, action: 'close' }),
  ]);
  assert.equal(raceClose.status(), 200); assert([200, 409].includes(raceVote.status()));
  const afterRace = await ok<ConferenceDetail>(detailPath);
  assert.equal(afterRace.session.status, 'closed');
  assert.equal(afterRace.results.find(item => item.questionId === racingQuestion.id)?.responses, raceVote.status() === 200 ? 1 : 0);
  assert.equal((await voters[1].post(publicPath + 'vote/', { data: racingAnswer, headers: { Origin: base } })).status(), 409);
  await control('end');
  assert.equal((await (await voters[0].get(publicPath)).json()).status, 'ended');
  assert.equal((await anonymous.post(publicPath + 'join/', { data: {}, headers: { Origin: base } })).status(), 409);
  const currentEnded = await ok<ConferenceDetail>(detailPath);
  assert.equal((await call(controlPath, { version: currentEnded.session.version, action: 'open', questionId: single.id })).status(), 409);
  pass('Choix exclusif, vote concurrent à la clôture atomique, répétition identique acceptée après clôture et fin irréversible');

  const rehearsal = await ok<ConferenceSession>('/api/admin/conferences/sessions/', { templateId: template.id, title: 'Répétition HTTP', rehearsal: true, version: template.version });
  const rehearsalPath = `/api/conferences/${rehearsal.code}/`;
  assert.notEqual(rehearsal.code, session.code);
  await getPool().query("UPDATE conference_sessions SET expires_at=now()-interval '1 second' WHERE id=$1", [rehearsal.id]);
  assert.equal((await anonymous.get(rehearsalPath)).status(), 404);
  assert.equal((await anonymous.post(rehearsalPath + 'join/', { data: {}, headers: { Origin: base } })).status(), 404);
  const expiredDetail = await ok<ConferenceDetail>(`/api/admin/conferences/sessions/${rehearsal.id}/`);
  assert.equal(expiredDetail.session.rehearsal, true); assert(expiredDetail.results.every(result => result.responses === 0));
  const second = await ok<ConferenceSession>('/api/admin/conferences/sessions/', { templateId: template.id, title: 'Comparaison HTTP', rehearsal: false, version: template.version });
  const comparisonPath = '/api/admin/conferences/comparison/?sessionIds=' + session.id + ',' + second.id;
  assert.equal((await anonymous.get(comparisonPath)).status(), 401);
  const comparisonResponse = await call(comparisonPath); assert.equal(comparisonResponse.status(), 200); assert.match(comparisonResponse.headers()['cache-control'] || '', /no-store/);
  const comparison = await comparisonResponse.json();
  assert.equal(comparison.sessions.length, 2); assert.equal(comparison.questions.length, template.questions.length);
  assert.equal(comparison.referenceSessionId, session.id); assert(!JSON.stringify(comparison).includes('voter_hash'));
  assert(comparison.questions.every((question: { cells: Array<{ suppressed: boolean; options: Array<{ count: number | null; deltaPoints: number | null }> }> }) => question.cells[1].suppressed && question.cells[1].options.every(option => option.count === null && option.deltaPoints === null)));
  const exportResponse = await call('/api/admin/conferences/comparison/export/?sessionIds=' + session.id + ',' + second.id);
  assert.equal(exportResponse.status(), 200); assert.match(exportResponse.headers()['content-type'] || '', /text\/csv/);
  assert((await exportResponse.text()).includes('Répartition masquée'));
  assert.equal((await call('/api/admin/conferences/comparison/?sessionIds=' + session.id + ',' + rehearsal.id)).status(), 422);
  assert.equal((await call('/api/admin/conferences/comparison/?sessionIds=' + session.id + ',' + session.id)).status(), 422);
  assert.equal((await call('/api/admin/conferences/comparison/?sessionIds=' + session.id + ',' + second.id + '&sessionIds=' + session.id)).status(), 422);
  assert.equal((await call('/api/admin/conferences/sessions/?rehearsal=1')).status(), 422);
  const realList = await ok<{ items: ConferenceSession[]; total: number }>('/api/admin/conferences/sessions/?rehearsal=false');
  assert.equal(realList.total, 2); assert(realList.items.every(item => !item.rehearsal));
  const comparePage = await privateContext.newPage(); await comparePage.goto(base + '/admin/conferences/');
  await comparePage.getByRole('button', { name: 'Comparer les sessions', exact: true }).click();
  await expect(comparePage.getByRole('checkbox')).toHaveCount(2);
  await comparePage.getByRole('checkbox').nth(0).check(); await comparePage.getByRole('checkbox').nth(1).check();
  await comparePage.getByRole('button', { name: 'Comparer la sélection', exact: true }).click();
  await expect(comparePage.getByRole('heading', { name: 'Comparaison affichée', exact: true })).toBeVisible();
  await expect(comparePage.getByRole('button', { name: 'Exporter la comparaison CSV' })).toBeEnabled();
  pass('Comparaison authentifiée et interface compilée : instantané protégé, CSV, modes séparés, filtres et paramètres stricts');
  assert.equal((await getPool().query('SELECT count(*)::int count FROM content_documents')).rows[0].count, 0);
  assert.equal((await getPool().query('SELECT count(*)::int count FROM outreach_deliveries')).rows[0].count, 0);
  assert.deepEqual(browserErrors, []);
  await call('/api/auth/sign-out/', {});
  assert.equal((await call(detailPath)).status(), 401);
  pass('Sessions et répétitions séparées, expiration du lien, déconnexion révoquée et aucune donnée éditoriale ni livraison créée');
  await writeFile(resolve(root, 'artifacts/conferences-http/report.json'), JSON.stringify({ status: 'passed', checkedAt: new Date().toISOString(), checks, browserErrors, externalEmails: 0, productionRequests: 0, publicContentSeeded: false }, null, 2) + '\n');
} finally {
  await Promise.all(clients.map(client => client.dispose()));
  await browser?.close();
  if (server && server.exitCode === null) { server.kill(); await new Promise<void>(resolve => { server!.once('exit', () => resolve()); setTimeout(resolve, 5000); }); }
  await closeDatabase();
  if (databaseCreated) {
    process.env.DATABASE_URL = original;
    await getPool().query(`DROP DATABASE "${database}" WITH (FORCE)`);
    await closeDatabase();
  }
}
