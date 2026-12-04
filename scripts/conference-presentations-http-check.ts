/** Full local standalone acceptance, with an isolated PostgreSQL database and a private in-memory S3 protocol fixture. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { createServer as createPortProbe } from 'node:net';
import { spawn } from 'node:child_process';
import { loadEnvFile } from 'node:process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, request, expect } from '@playwright/test';
import sharp from 'sharp';
import { closeDatabase, getPool } from '../apps/web/src/server/db';
import { migrateDatabase } from '../apps/web/src/server/db/migrate';
import { stressConferencePreset, type ConferenceDetail, type ConferenceSession, type ConferenceTemplate } from '../apps/web/src/lib/conferences';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
try { loadEnvFile(resolve('apps/web/.env')); } catch { /* Explicit local environment. */ }
const source = process.env.DATABASE_URL!; assert(['localhost', '127.0.0.1'].includes(new URL(source).hostname));
const name = 'calas_slides_http_' + randomUUID().replaceAll('-', '');
const userId = randomUUID(), password = randomBytes(32).toString('base64url'), email = 'slides-' + randomUUID() + '@example.test';
const base = 'http://localhost:4357', objects = new Map<string, { bytes: Buffer; type: string }>();
await new Promise<void>((resolve, reject) => {
  const probe = createPortProbe(); probe.once('error', () => reject(new Error('Port 4357 is already in use; stop its owner before running this recipe.')));
  probe.listen(4357, '127.0.0.1', () => probe.close(() => resolve()));
});
const report = { status: 'running', checks: [] as string[], errors: [] as string[], externalRequests: 0, externalEmails: 0 };
const s3 = createServer(async (req, res) => {
  if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')) { res.writeHead(403); res.end(); return; }
  const url = new URL(req.url!, 'http://localhost'), key = decodeURIComponent(url.pathname.replace(/^\/private-test\//, ''));
  if (req.method === 'PUT') {
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > 21 * 1024 * 1024) { res.writeHead(413); res.end(); return; } chunks.push(chunk); }
    objects.set(key, { bytes: Buffer.concat(chunks), type: String(req.headers['content-type']) }); res.writeHead(200, { ETag: '"fixture"' }); res.end(); return;
  }
  const object = objects.get(key);
  if (req.method === 'GET' && object) { res.writeHead(200, { 'Content-Type': object.type, 'Content-Length': String(object.bytes.length) }); res.end(object.bytes); return; }
  if (req.method === 'HEAD') { res.writeHead(200); res.end(); return; }
  res.writeHead(404); res.end();
});
await new Promise<void>(resolve => s3.listen(0, '127.0.0.1', resolve)); const address = s3.address(); assert(address && typeof address !== 'string');
const clients: Awaited<ReturnType<typeof request.newContext>>[] = [];
let server: ReturnType<typeof spawn> | undefined, browser: Awaited<ReturnType<typeof chromium.launch>> | undefined, created = false;
const pass = (value: string) => { report.checks.push(value); console.log(value); };
try {
  await getPool().query(`CREATE DATABASE "${name}"`); created = true; await closeDatabase();
  const local = new URL(source); local.pathname = '/' + name;
  Object.assign(process.env, { DATABASE_URL: local.href, SITE_ENV: 'staging', CONTENT_MODE: 'database', SITE_URL: base, BETTER_AUTH_URL: base, HOST: '127.0.0.1', PORT: '4357',
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), AUTH_TEST_PASSWORD_ONLY_USER_ID: userId, AUTH_MAIL_TRANSPORT: 'disabled', ALLOW_REAL_EMAIL: 'false',
    OUTREACH_MAIL_TRANSPORT: 'simulation', OUTREACH_RUNNER_ENABLED: 'false', CONFERENCE_RETENTION_ENABLED: 'false', TRUST_RAILWAY_PROXY: 'false', PUBLIC_SITE_ALIAS: '',
    S3_ENDPOINT: `http://127.0.0.1:${address.port}`, S3_BUCKET: 'private-test', S3_REGION: 'test', S3_ACCESS_KEY_ID: 'test-access', S3_SECRET_ACCESS_KEY: 'test-secret', S3_FORCE_PATH_STYLE: 'true' });
  for (const key of Object.keys(process.env).filter(key => key.startsWith('SMTP_') || key.startsWith('STATUS_S3_'))) delete process.env[key];
  await migrateDatabase(resolve('drizzle'));
  const requireWeb = createRequire(resolve('apps/web/package.json'));
  const { hashPassword } = await import(pathToFileURL(requireWeb.resolve('better-auth/crypto')).href);
  await getPool().query("INSERT INTO auth_user(id,name,email,email_verified,role,disabled,two_factor_enabled) VALUES($1,'Recette slides',$2,true,'administrator',false,false)", [userId, email]);
  await getPool().query("INSERT INTO auth_account(id,account_id,provider_id,user_id,password) VALUES($1,$2,'credential',$2,$3)", [randomUUID(), userId, await hashPassword(password)]);
  server = spawn(process.execPath, ['dist/start.mjs'], { cwd: resolve('apps/web'), env: process.env, stdio: 'ignore', windowsHide: true });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) break;
    try { if ((await fetch(base + '/api/health/')).ok) { ready = true; break; } } catch { /* Local startup. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert(ready, 'Build standalone before this recipe.');
  const admin = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } }); clients.push(admin);
  const anon = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } }); clients.push(anon);
  assert.equal((await admin.post('/api/auth/sign-in/email/', { data: { email, password } })).status(), 200);
  const json = async <T>(response: Awaited<ReturnType<typeof admin.get>>): Promise<T> => { assert.equal(response.ok(), true, 'HTTP ' + response.status()); assert.match(response.headers()['cache-control'] || '', /no-store/); return response.json(); };
  const pdf = await readFile(resolve('artifacts/pdf-import/fixtures/texte.pdf'));
  const idempotencyKey = randomUUID(), multipart = { file: { name: 'conférence.pdf', mimeType: 'application/pdf', buffer: pdf }, idempotencyKey };
  assert.equal((await anon.post('/api/admin/conferences/assets/', { multipart })).status(), 401);
  assert.equal((await admin.post('/api/admin/conferences/assets/', { multipart, headers: { Origin: 'https://outside.example' } })).status(), 403);
  const upload = await json<{ item: { id: string; pages: number } }>(await admin.post('/api/admin/conferences/assets/', { multipart }));
  assert.equal(upload.item.pages, 1);
  const retry = await json<{ item: { id: string } }>(await admin.post('/api/admin/conferences/assets/', { multipart })); assert.equal(retry.item.id, upload.item.id); assert.equal(objects.size, 1);
  const assetUrl = '/api/admin/conferences/assets/' + upload.item.id + '/';
  assert.equal((await anon.get(assetUrl)).status(), 401);
  const privatePdf = await admin.get(assetUrl); assert.equal(privatePdf.status(), 200); assert.deepEqual(await privatePdf.body(), pdf); assert.match(privatePdf.headers()['x-robots-tag'], /noindex/);
  await getPool().query("UPDATE auth_user SET role='editor' WHERE id=$1", [userId]); assert.equal((await admin.get(assetUrl)).status(), 200);
  await getPool().query("UPDATE auth_user SET role='administrator' WHERE id=$1", [userId]);
  const image = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#e8e0cc' } }).jpeg().toBuffer();
  const imageUpload = await json<{ item: { id: string } }>(await admin.post('/api/admin/conferences/assets/', { multipart: { file: { name: 'image.jpg', mimeType: 'image/jpeg', buffer: image }, idempotencyKey: randomUUID() } }));
  pass('Private PDF/image upload, idempotent retry, anonymous/origin refusal and editor read');
  const question = { ...stressConferencePreset().questions[1], explanation: 'Explication de recette uniquement.' };
  const slides = [
    { id: randomUUID(), kind: 'title', title: 'Conférence de recette', body: 'Support fictif de validation', notes: 'SECRET NOTES SHOULD NEVER BE PROJECTED' },
    { id: randomUUID(), kind: 'pdf', title: 'PDF de recette', assetId: upload.item.id, page: 1, notes: '' },
    { id: randomUUID(), kind: 'image', title: 'Image de recette', assetId: imageUpload.item.id, alt: 'Fond de recette', notes: '' },
    { id: randomUUID(), kind: 'question', title: 'Question collective', questionId: question.id, notes: '' },
  ];
  const template = await json<ConferenceTemplate>(await admin.post('/api/admin/conferences/templates/', { data: { title: 'Présentation HTTP de recette', description: '', questions: [question], slides } }));
  const session = await json<ConferenceSession>(await admin.post('/api/admin/conferences/sessions/', { data: { templateId: template.id, version: template.version, title: 'Répétition HTTP de recette', rehearsal: true } }));
  const detailPath = '/api/admin/conferences/sessions/' + session.id + '/';
  async function control(action: string, extra: object = {}) {
    const detail = await json<ConferenceDetail>(await admin.get(detailPath));
    return json<ConferenceDetail>(await admin.post(detailPath + 'control/', { data: { version: detail.session.version, action, ...extra } }));
  }
  assert.equal((await admin.delete(assetUrl)).status(), 409);
  await json(await admin.patch('/api/admin/conferences/templates/' + template.id + '/', { data: { title: template.title, description: '', questions: [question], slides: [slides[0]], version: template.version } }));
  assert.equal((await admin.delete(assetUrl)).status(), 409, 'Session snapshot keeps the imported PDF');
  assert.equal((await json<ConferenceDetail>(await admin.get(detailPath))).session.slides.length, 4);
  pass('Session snapshot survives editing; private assets remain referenced and undeletable');
  browser = await chromium.launch();
  const context = await browser.newContext({ storageState: await admin.storageState(), viewport: { width: 1280, height: 720 } });
  await context.route('**/*', route => { if (new URL(route.request().url()).origin !== base) { report.externalRequests++; return route.abort(); } return route.continue(); });
  const page = await context.newPage(); page.on('pageerror', error => report.errors.push(error.message));
  await mkdir(resolve('artifacts/conference-presentations-http'), { recursive: true });
  for (const [width, height] of [[1280, 720], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await control('navigate', { slideId: slides[0].id });
    await page.goto(base + '/admin/conferences/' + session.id + '/present/');
    await expect(page.getByText('Support fictif de validation', { exact: true })).toBeVisible();
    assert(!(await page.locator('body').innerText()).includes('SECRET NOTES'));
    await control('navigate', { slideId: slides[1].id });
    await expect(page.locator('canvas')).toBeVisible();
    await expect.poll(() => page.locator('canvas').evaluate(canvas => (canvas as HTMLCanvasElement).width)).toBeGreaterThan(300);
    await page.screenshot({ path: resolve(`artifacts/conference-presentations-http/pdf-${width}.png`) });
    await control('navigate', { slideId: slides[2].id });
    await expect(page.getByAltText('Fond de recette')).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
  }
  await control('navigate', { slideId: slides[0].id });
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.getByText('Diapositive 1 / 4', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Plein écran', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await expect(page.getByRole('button', { name: 'Quitter le plein écran', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Diapositive précédente', exact: true })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Diapositive 2 / 4', { exact: true })).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Diapositive suivante', exact: true }).click();
  await expect(page.getByText('Diapositive 3 / 4', { exact: true })).toBeVisible();
  // The preceding mouse click must leave keyboard navigation usable without an artificial blur.
  await page.keyboard.press('Space');
  await expect(page.getByText('Diapositive 4 / 4', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Diapositive suivante', exact: true })).toBeDisabled();
  await page.keyboard.press('PageUp');
  await expect(page.getByText('Diapositive 3 / 4', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Afficher le QR de participation', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Participer à la conférence', exact: true })).toBeVisible();
  await page.keyboard.press('PageDown');
  await expect(page.getByText('Diapositive 4 / 4', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Participer à la conférence', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /^(Ouvrir|Rouvrir) le vote$/ }).click();
  await expect.poll(async () => (await json<ConferenceDetail>(await admin.get(detailPath))).session.status).toBe('open');
  const publicPath = '/api/conferences/' + session.code + '/';
  await json(await anon.post(publicPath + 'join/', { data: {} }));
  let state = await json<Record<string, unknown>>(await anon.get(publicPath)); assert.equal(state.explanation, null); assert.equal(state.result, null); assert(!JSON.stringify(state).includes('SECRET NOTES')); assert(!JSON.stringify(state).includes(question.explanation));
  await json(await anon.post(publicPath + 'vote/', { data: { questionId: question.id, optionIds: [question.options[0].id] } }));
  await page.getByRole('button', { name: 'Révéler les résultats', exact: true }).click();
  await expect.poll(async () => (await json<ConferenceDetail>(await admin.get(detailPath))).session.resultsVisible).toBe(true);
  state = await json<Record<string, unknown>>(await anon.get(publicPath)); assert.equal(state.status, 'closed'); assert.equal(state.explanation, question.explanation); assert(state.result);
  await expect(page.getByText(question.explanation, { exact: true })).toBeVisible();
  const current = await json<ConferenceDetail>(await admin.get(detailPath));
  assert.equal((await admin.post(detailPath + 'control/', { data: { version: current.session.version, action: 'open', questionId: question.id } })).status(), 409);
  await expect(page.getByRole('button', { name: 'Vote terminé', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Masquer les commandes de présentation', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Diapositive précédente', exact: true })).toHaveCount(0);
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByText('Diapositive 3 / 4', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Afficher les commandes de présentation', exact: true }).click();
  await page.getByRole('button', { name: 'Quitter le plein écran', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect(page.getByRole('button', { name: 'Plein écran', exact: true })).toBeVisible();
  pass('Actual browser fullscreen: mouse/keyboard navigation, focus, first/last limits, QR return, direct voting and hidden controls');
  await control('navigate', { slideId: slides[0].id }); state = await json<Record<string, unknown>>(await anon.get(publicPath)); assert.equal(state.result, null); assert.equal(state.explanation, null);
  pass('Real PDF projection, native text/image, private notes and revealed results/explanation with vote closure');
  assert.deepEqual(report.errors, []); assert.equal(report.externalRequests, 0); report.status = 'passed';
  await admin.post('/api/auth/sign-out/', { data: {} });
} catch (error) {
  report.status = 'failed'; report.errors.push(error instanceof Error ? error.message : 'Unknown failure');
  throw error;
} finally {
  await browser?.close(); await Promise.all(clients.map(client => client.dispose()));
  if (server && server.exitCode === null) { server.kill(); await new Promise(resolve => { server!.once('exit', resolve); setTimeout(resolve, 3000); }); }
  await new Promise<void>(resolve => s3.close(() => resolve()));
  await closeDatabase(); process.env.DATABASE_URL = source;
  if (created) await getPool().query(`DROP DATABASE "${name}" WITH (FORCE)`);
  await closeDatabase();
  await mkdir(resolve('artifacts/conference-presentations-http'), { recursive: true });
  await writeFile(resolve('artifacts/conference-presentations-http/report.json'), JSON.stringify(report, null, 2));
}
