/** Standalone HTTP, real Better Auth and isolated PostgreSQL. All files and votes are synthetic; no production or email. */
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
import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import { closeDatabase, getPool } from '../apps/web/src/server/db';
import { migrateDatabase } from '../apps/web/src/server/db/migrate';
import { stressConferencePreset, type ConferenceDetail, type ConferenceSession, type ConferenceTemplate } from '../apps/web/src/lib/conferences';

const root = fileURLToPath(new URL('../', import.meta.url));
try { loadEnvFile(resolve(root, 'apps/web/.env')); } catch { /* Explicit local environment may be injected. */ }
const original = process.env.DATABASE_URL;
assert(original, 'Configure a local DATABASE_URL before this recipe.');
assert(['localhost', '127.0.0.1'].includes(new URL(original).hostname), 'Local database only.');
const database = 'calas_session_management_http_' + randomUUID().replaceAll('-', '');
assert(/^calas_session_management_http_[a-f0-9]{32}$/.test(database));
const base = 'http://localhost:4358', output = resolve(root, 'artifacts/conference-session-management-http');
await new Promise<void>((resolve, reject) => {
  const probe = createPortProbe(); probe.once('error', () => reject(new Error('Port 4358 is already in use; stop its owner before running this recipe.')));
  probe.listen(4358, '127.0.0.1', () => probe.close(() => resolve()));
});
const objects = new Map<string, { bytes: Buffer; type: string }>(), storageRequests: string[] = [];
const s3 = createServer(async (req, res) => {
  if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')) { res.writeHead(403).end(); return; }
  const key = decodeURIComponent(new URL(req.url!, 'http://localhost').pathname.replace(/^\/private-test\//, ''));
  storageRequests.push(req.method || '');
  if (req.method === 'PUT') {
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > 21 * 1024 * 1024) { res.writeHead(413).end(); return; } chunks.push(chunk); }
    objects.set(key, { bytes: Buffer.concat(chunks), type: String(req.headers['content-type']) }); res.writeHead(200, { ETag: '"fixture"' }).end(); return;
  }
  const object = objects.get(key);
  if (req.method === 'GET' && object) { res.writeHead(200, { 'Content-Type': object.type, 'Content-Length': String(object.bytes.length) }).end(object.bytes); return; }
  if (req.method === 'HEAD') { res.writeHead(200).end(); return; }
  res.writeHead(404).end();
});
await new Promise<void>(resolve => s3.listen(0, '127.0.0.1', resolve)); const storageAddress = s3.address(); assert(storageAddress && typeof storageAddress !== 'string');
const userId = randomUUID(), email = `session-management-${randomUUID()}@example.test`, password = randomBytes(32).toString('base64url');
const clients: APIRequestContext[] = [], checks: string[] = [];
let server: ReturnType<typeof spawn> | undefined, databaseCreated = false;
const pass = (value: string) => { checks.push(value); console.log(value); };
const makeClient = async (origin = true) => { const client = await request.newContext({ baseURL: base, ...(origin ? { extraHTTPHeaders: { Origin: base } } : {}) }); clients.push(client); return client; };
const json = async <T>(response: APIResponse): Promise<T> => { assert(response.ok(), `HTTP ${response.status()}: ${new URL(response.url()).pathname}`); assert.match(response.headers()['cache-control'] || '', /no-store/); return response.json(); };
const rejected = async (response: APIResponse, status: number, code?: string) => { assert.equal(response.status(), status); assert.match(response.headers()['cache-control'] || '', /no-store/); if (code) assert.equal((await response.json()).error.code, code); };
try {
  await getPool().query(`CREATE DATABASE "${database}"`); databaseCreated = true; await closeDatabase();
  const local = new URL(original); local.pathname = '/' + database;
  Object.assign(process.env, { DATABASE_URL: local.href, SITE_ENV: 'staging', CONTENT_MODE: 'database', SITE_URL: base, BETTER_AUTH_URL: base, HOST: '127.0.0.1', PORT: '4358',
    BETTER_AUTH_SECRET: randomBytes(32).toString('hex'), AUTH_TEST_PASSWORD_ONLY_USER_ID: userId, AUTH_MAIL_TRANSPORT: 'disabled', ALLOW_REAL_EMAIL: 'false',
    OUTREACH_MAIL_TRANSPORT: 'simulation', OUTREACH_RUNNER_ENABLED: 'false', CONFERENCE_RETENTION_ENABLED: 'false', TRUST_RAILWAY_PROXY: 'false', PUBLIC_SITE_ALIAS: '',
    S3_ENDPOINT: `http://127.0.0.1:${storageAddress.port}`, S3_BUCKET: 'private-test', S3_REGION: 'test', S3_ACCESS_KEY_ID: 'test-access', S3_SECRET_ACCESS_KEY: 'test-secret', S3_FORCE_PATH_STYLE: 'true' });
  for (const key of Object.keys(process.env).filter(key => key.startsWith('SMTP_') || key.startsWith('STATUS_S3_') || key.startsWith('BACKUP_'))) delete process.env[key];
  await migrateDatabase(resolve(root, 'drizzle'));
  const webRequire = createRequire(resolve(root, 'apps/web/package.json'));
  const { hashPassword } = await import(pathToFileURL(webRequire.resolve('better-auth/crypto')).href) as { hashPassword: (value: string) => Promise<string> };
  await getPool().query("INSERT INTO auth_user(id,name,email,email_verified,role,disabled,two_factor_enabled) VALUES($1,'Recette gestion sessions',$2,true,'administrator',false,false)", [userId, email]);
  await getPool().query("INSERT INTO auth_account(id,account_id,provider_id,user_id,password) VALUES($1,$2,'credential',$2,$3)", [randomUUID(), userId, await hashPassword(password)]);
  server = spawn(process.execPath, ['dist/start.mjs'], { cwd: resolve(root, 'apps/web'), env: process.env, stdio: 'ignore', windowsHide: true });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) break;
    try { if ((await fetch(base + '/api/health/')).ok) { ready = true; break; } } catch { /* Local startup only. */ }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert(ready, 'Rebuild standalone before this HTTP recipe.');
  const admin = await makeClient(), anonymous = await makeClient();
  assert.equal((await admin.post('/api/auth/sign-in/email/', { data: { email, password } })).status(), 200);
  const authenticatedNoOrigin = await request.newContext({ baseURL: base, storageState: await admin.storageState() }); clients.push(authenticatedNoOrigin);
  const authRows = (await getPool().query('SELECT mfa_verified FROM auth_session WHERE user_id=$1', [userId])).rows;
  assert.equal(authRows.length, 1); assert.equal(authRows[0].mfa_verified, false, 'A real permitted staging login does not invent TOTP validation.');
  const sessionPath = (id: string) => `/api/admin/conferences/sessions/${id}/`, bulkPath = '/api/admin/conferences/sessions/delete-tests/';
  await rejected(await anonymous.patch(sessionPath(randomUUID()), { data: { title: 'Refus anonyme', version: 0 } }), 401);
  await rejected(await anonymous.post(bulkPath, { data: { items: [{ id: randomUUID(), version: 0 }], confirmed: true } }), 401);

  const pdf = await readFile(resolve(root, 'artifacts/pdf-import/fixtures/texte.pdf'));
  const asset = (await json<{ item: { id: string } }>(await admin.post('/api/admin/conferences/assets/', { multipart: { file: { name: 'support-de-recette.pdf', mimeType: 'application/pdf', buffer: pdf }, idempotencyKey: randomUUID() } }))).item;
  const question = stressConferencePreset().questions[1], questionSlideId = randomUUID();
  const template = await json<ConferenceTemplate>(await admin.post('/api/admin/conferences/templates/', { data: { title: 'Modèle de recette gestion sessions', description: 'Support fictif.', questions: [question], slides: [
    { id: randomUUID(), kind: 'pdf', title: 'Support partagé', assetId: asset.id, page: 1, notes: 'Note privée de recette.' },
    { id: questionSlideId, kind: 'question', title: 'Question', questionId: question.id, notes: '' },
  ] } }));
  const createSession = (title: string, rehearsal: boolean) => admin.post('/api/admin/conferences/sessions/', { data: { title, rehearsal, templateId: template.id, version: template.version } }).then(json<ConferenceSession>);
  const real = await createSession('Session réelle protégée', false), ended = await createSession('Répétition à supprimer', true), expired = await createSession('Répétition expirée à supprimer', true), active = await createSession('Répétition active protégée', true);
  const read = (id: string) => admin.get(sessionPath(id)).then(json<ConferenceDetail>);
  const control = async (id: string, action: string, target?: { slideId: string } | { questionId: string }) => {
    const { session } = await read(id);
    return admin.post(sessionPath(id) + 'control/', { data: { action, version: session.version, ...target } }).then(json<ConferenceDetail>);
  };
  const items = async (...ids: string[]) => Promise.all(ids.map(async id => ({ id, version: (await read(id)).session.version })));
  const remove = (value: unknown) => admin.post(bulkPath, { data: value });
  const vote = async (session: ConferenceSession) => {
    await control(session.id, 'navigate', { slideId: questionSlideId }); await control(session.id, 'open', { questionId: question.id });
    const voter = await makeClient();
    assert.equal((await voter.post(`/api/conferences/${session.code}/join/`, { data: {} })).status(), 200);
    assert.equal((await voter.post(`/api/conferences/${session.code}/vote/`, { data: { questionId: question.id, optionIds: [question.options[0].id] } })).status(), 200);
    return voter;
  };
  const realVoter = await vote(real); await vote(ended);
  const before = await read(real.id), responses = (await getPool().query('SELECT * FROM conference_responses WHERE session_id=$1', [real.id])).rows;
  const rename = { version: before.session.version, title: 'Conférence entreprise renommée' };
  await rejected(await authenticatedNoOrigin.patch(sessionPath(real.id), { data: rename }), 403);
  await rejected(await admin.patch(sessionPath(real.id), { data: rename, headers: { Origin: 'https://outside.example' } }), 403);
  await rejected(await admin.patch(sessionPath(real.id), { data: { ...rename, title: '' } }), 422);
  await rejected(await admin.patch(sessionPath(real.id), { data: { ...rename, rehearsal: true } }), 422);
  await rejected(await admin.patch(sessionPath(real.id), { data: { ...rename, version: rename.version - 1 } }), 409, 'VERSION');
  const renamed = await json<ConferenceSession>(await admin.patch(sessionPath(real.id), { data: rename }));
  assert.equal(renamed.title, rename.title); assert.equal(renamed.version, before.session.version + 1);
  const after = await read(real.id);
  const unchanged = (value: ConferenceSession) => { const { title: _title, version: _version, ...rest } = value; return rest; };
  assert.deepEqual(unchanged(after.session), unchanged(before.session)); assert.deepEqual(after.results, before.results);
  assert.deepEqual((await getPool().query('SELECT * FROM conference_responses WHERE session_id=$1', [real.id])).rows, responses);
  const publicState = await json<{ title: string; selection: string[] }>(await realVoter.get(`/api/conferences/${real.code}/`));
  assert.equal(publicState.title, rename.title); assert.deepEqual(publicState.selection, [question.options[0].id]);
  const racing = await Promise.all(['Titre concurrent A', 'Titre concurrent B'].map(title => admin.patch(sessionPath(real.id), { data: { title, version: renamed.version } })));
  assert.deepEqual(racing.map(response => response.status()).sort(), [200, 409]);
  pass('Renommage authentifié et concurrent : origine, champs/version stricts, lien/code, dates, support, vote et réponse personnelle préservés');

  await control(ended.id, 'end'); await control(real.id, 'end');
  await getPool().query("UPDATE conference_sessions SET expires_at=now()-interval '1 minute' WHERE id=$1", [expired.id]);
  const candidateItems = await items(ended.id, expired.id), validBulk = { items: candidateItems, confirmed: true };
  await rejected(await authenticatedNoOrigin.post(bulkPath, { data: validBulk }), 403);
  await rejected(await admin.post(bulkPath, { data: validBulk, headers: { Origin: 'https://outside.example' } }), 403);
  for (const body of [ { items: [], confirmed: true }, { ...validBulk, confirmed: false }, { items: [candidateItems[0], candidateItems[0]], confirmed: true }, { items: Array.from({ length: 101 }, () => ({ id: randomUUID(), version: 0 })), confirmed: true }, { ...validBulk, extra: true } ]) await rejected(await remove(body), 422);
  const preserved = async () => {
    assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_sessions WHERE id=ANY($1::uuid[])', [[ended.id, expired.id]])).rows[0].count, 2);
    assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_responses WHERE session_id=$1', [ended.id])).rows[0].count, 1);
  };
  await rejected(await remove({ items: await items(ended.id, real.id), confirmed: true }), 409, 'REAL_SESSION'); await preserved();
  await rejected(await remove({ items: await items(ended.id, active.id), confirmed: true }), 409, 'ACTIVE_TEST'); await preserved();
  await rejected(await remove({ items: [candidateItems[0], { ...candidateItems[1], version: candidateItems[1].version + 1 }], confirmed: true }), 409, 'VERSION'); await preserved();
  await rejected(await remove({ items: [candidateItems[0], { id: randomUUID(), version: 0 }], confirmed: true }), 404, 'NOT_FOUND'); await preserved();
  pass('Suppression atomique : confirmation et lot borné, refus réel/actif/version périmée/ID absent sans suppression partielle');

  for (const [column, deniedValue, restoredValue, status] of [['email_verified', false, true, 403], ['disabled', true, false, 401], ['two_factor_enabled', true, false, 403]] as const) {
    await getPool().query(`UPDATE auth_user SET ${column}=$2 WHERE id=$1`, [userId, deniedValue]);
    await rejected(await remove(validBulk), status);
    await getPool().query(`UPDATE auth_user SET ${column}=$2 WHERE id=$1`, [userId, restoredValue]);
  }
  await getPool().query("UPDATE auth_user SET role='editor' WHERE id=$1", [userId]);
  const endedDetail = await read(ended.id);
  const renamedTest = await json<ConferenceSession>(await admin.patch(sessionPath(ended.id), { data: { title: 'Répétition terminée renommée', version: endedDetail.session.version } }));
  assert.equal(renamedTest.title, 'Répétition terminée renommée');
  const deleted = await json<{ deleted: number }>(await remove({ items: await items(ended.id, expired.id), confirmed: true })); assert.equal(deleted.deleted, 2);
  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_responses WHERE session_id=$1', [ended.id])).rows[0].count, 0);
  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_session_assets WHERE session_id=ANY($1::uuid[])', [[ended.id, expired.id]])).rows[0].count, 0);
  for (const session of [ended, expired]) {
    await rejected(await admin.get(sessionPath(session.id)), 404);
    await rejected(await admin.get(sessionPath(session.id) + 'export/'), 404);
    await rejected(await anonymous.get(`/api/conferences/${session.code}/`), 404);
    await rejected(await anonymous.post(`/api/conferences/${session.code}/join/`, { data: {} }), 404);
  }
  assert.equal((await read(real.id)).session.rehearsal, false); assert.equal((await read(active.id)).session.status, 'waiting');
  const list = await json<{ items: ConferenceSession[] }>(await admin.get('/api/admin/conferences/sessions/?rehearsal=true'));
  assert.deepEqual(list.items.map(value => value.id), [active.id]);
  await rejected(await remove({ items: [{ id: ended.id, version: renamedTest.version }], confirmed: true }), 404, 'NOT_FOUND');
  pass('Droits relus par requête ; un éditeur renomme et supprime deux répétitions admissibles, réponses/liens retirés et sessions réelles/actives conservées');

  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_assets WHERE id=$1', [asset.id])).rows[0].count, 1);
  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_template_assets WHERE template_id=$1 AND asset_id=$2', [template.id, asset.id])).rows[0].count, 1);
  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM conference_session_assets WHERE session_id=ANY($1::uuid[]) AND asset_id=$2', [[real.id, active.id], asset.id])).rows[0].count, 2);
  const assetPath = `/api/admin/conferences/assets/${asset.id}/`;
  await rejected(await admin.delete(assetPath), 409, 'ASSET_REFERENCED');
  const stillPrivate = await admin.get(assetPath); assert.equal(stillPrivate.status(), 200); assert.deepEqual(await stillPrivate.body(), pdf);
  await rejected(await anonymous.get(assetPath), 401); assert.equal(objects.size, 1); assert(!storageRequests.includes('DELETE'));
  const audit = (await getPool().query("SELECT action,resource_id FROM audit_logs WHERE action IN ('conference.session.deleted','conference.session.renamed')")).rows;
  assert.deepEqual(audit.filter(value => value.action === 'conference.session.deleted').map(value => value.resource_id).sort(), [ended.id, expired.id].sort());
  assert(audit.some(value => value.action === 'conference.session.renamed' && value.resource_id === real.id));
  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM outreach_deliveries')).rows[0].count, 0);
  assert.equal((await getPool().query('SELECT count(*)::int AS count FROM content_documents')).rows[0].count, 0);
  await admin.post('/api/auth/sign-out/', { data: {} }); await rejected(await admin.patch(sessionPath(real.id), { data: rename }), 401);
  pass('PDF privé et références partagées préservés, audit nominatif, déconnexion effective, aucune publication ni livraison');
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ status: 'passed', at: new Date().toISOString(), checks, database: 'isolated-local', authentication: 'real-better-auth-password-login', smtp: false, production: false, publicContentSeeded: false, privateStorageObjects: objects.size }, null, 2));
} finally {
  await Promise.all(clients.map(client => client.dispose()));
  if (server && server.exitCode === null) { server.kill(); await new Promise<void>(resolve => { server!.once('exit', () => resolve()); setTimeout(resolve, 5000); }); }
  await new Promise<void>(resolve => s3.close(() => resolve()));
  await closeDatabase();
  if (databaseCreated) { process.env.DATABASE_URL = original; await getPool().query(`DROP DATABASE "${database}" WITH (FORCE)`); await closeDatabase(); }
}
