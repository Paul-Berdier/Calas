import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { loadEnvFile } from 'node:process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stressConferencePreset, type ConferenceSession } from '../apps/web/src/lib/conferences';
import type { Actor } from '../apps/web/src/server/auth/permissions';
import { closeDatabase, getDb, getPool } from '../apps/web/src/server/db';
import { sessionDeleteTestsSchema, sessionUpdateSchema } from '../apps/web/src/server/conferences/validation';
import { controlConferenceSession, createConferenceSession, createConferenceTemplate, deleteConferenceTestSessions, getConferenceSession, getConferenceTemplate, getPublicConference, listConferenceSessions, newParticipantToken, recordConferenceVote, updateConferenceSession } from '../apps/web/src/server/conferences/service';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(resolve(root, 'apps/web/package.json'));
const { Pool } = require('pg');
const { migrate } = await import(pathToFileURL(require.resolve('drizzle-orm/node-postgres/migrator')).href);
try { loadEnvFile(resolve(root, 'apps/web/.env')); } catch { /* The runner may supply a local connection. */ }
const actor: Actor = { id: randomUUID(), name: 'Éditrice de recette', email: 'sessions@example.test', role: 'editor' };

test('session management inputs require a bounded name, explicit deletion and distinct normalized identifiers', () => {
  assert.deepEqual(sessionUpdateSchema.parse({ version: 0, title: '  Intervention du matin  ' }), { version: 0, title: 'Intervention du matin' });
  for (const value of [{ title: 'Oui' }, { version: -1, title: 'Oui' }, { version: 0, title: '  ' }, { version: 0, title: 'a'.repeat(181) }, { version: 0, title: 'Oui', rehearsal: true }]) assert(!sessionUpdateSchema.safeParse(value).success);
  const item = { id: randomUUID(), version: 0 };
  assert(sessionDeleteTestsSchema.safeParse({ items: [item], confirmed: true }).success);
  for (const value of [
    { items: [item] }, { items: [item], confirmed: false }, { items: [], confirmed: true },
    { items: [item, { ...item, id: item.id.toUpperCase() }], confirmed: true },
    { items: [{ ...item, version: -1 }], confirmed: true }, { items: [item], confirmed: true, all: true },
    { items: Array.from({ length: 101 }, () => ({ id: randomUUID(), version: 0 })), confirmed: true },
  ]) assert(!sessionDeleteTestsSchema.safeParse(value).success);
});

test('session management service requires editor or administrator before database access', async () => {
  const forbidden = { ...actor, role: 'visitor' } as unknown as Actor;
  await assert.rejects(() => updateConferenceSession(randomUUID(), { version: 0, title: 'Titre valable' }, forbidden), { status: 403 });
  await assert.rejects(() => deleteConferenceTestSessions({ items: [{ id: randomUUID(), version: 0 }], confirmed: true }, forbidden), { status: 403 });
});

test('renaming and old rehearsal deletion preserve real data and shared private files on isolated PostgreSQL', { skip: process.env.RUN_CONFERENCE_INTEGRATION !== '1' }, async t => {
  const source = new URL(process.env.DATABASE_URL!);
  assert(['127.0.0.1', 'localhost', 'postgres'].includes(source.hostname));
  const name = 'calas_session_management_test_' + randomUUID().replaceAll('-', '');
  const control = new Pool({ connectionString: source.href, max: 1 });
  await control.query(`CREATE DATABASE "${name}"`);
  const isolated = new URL(source); isolated.pathname = '/' + name;
  const operator = new Pool({ connectionString: isolated.href, max: 1 });
  const before = { DATABASE_URL: process.env.DATABASE_URL, BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET, SITE_ENV: process.env.SITE_ENV };
  Object.assign(process.env, { DATABASE_URL: isolated.href, BETTER_AUTH_SECRET: 'session-management-fixture-'.repeat(3), SITE_ENV: 'test' });
  let restrictedRole: string | undefined;
  try {
    await migrate(getDb(), { migrationsFolder: resolve(root, 'drizzle') });
    await getPool().query('INSERT INTO auth_user(id,name,email,email_verified,role) VALUES($1,$2,$3,true,$4)', [actor.id, actor.name, actor.email, actor.role]);
    const assetId = randomUUID();
    await getPool().query("INSERT INTO conference_assets(id,storage_key,mime_type,byte_size,pages,sha256,original_filename,created_by,idempotency_key) VALUES($1,$2,'application/pdf',100,1,$3,'Support privé.pdf',$4,$5)", [assetId, `fixtures/${assetId}/private.pdf`, '0'.repeat(64), actor.id, randomUUID()]);
    const input = stressConferencePreset();
    input.slides!.push({ id: randomUUID(), kind: 'pdf', title: 'Support privé', notes: 'Note privée', assetId, page: 1 });
    const template = await createConferenceTemplate(input, actor);
    const create = (title: string, rehearsal = true) => createConferenceSession({ templateId: template.id, version: template.version, title, rehearsal }, actor);
    const end = async (session: ConferenceSession) => (await controlConferenceSession(session.id, { version: session.version, action: 'end' }, actor)).session;
    const selection = (sessions: ConferenceSession[]) => ({ items: sessions.map(({ id, version }) => ({ id, version })), confirmed: true });
    const countSessions = async (sessions: ConferenceSession[]) => Number((await operator.query('SELECT count(*) FROM conference_sessions WHERE id=ANY($1::uuid[])', [sessions.map(session => session.id)])).rows[0].count);
    const withVote = async (session: ConferenceSession) => {
      const question = session.questions[0], slide = session.slides.find(slide => slide.kind === 'question' && slide.questionId === question.id)!;
      const navigated = await controlConferenceSession(session.id, { version: session.version, action: 'navigate', slideId: slide.id }, actor);
      const opened = await controlConferenceSession(session.id, { version: navigated.session.version, action: 'open', questionId: question.id }, actor);
      await recordConferenceVote(session.code, newParticipantToken(), { questionId: question.id, optionIds: [question.options[0].id] });
      return opened.session;
    };
    let real = await withVote(await create('Session réelle conservée', false));
    await t.test('rename is versioned, public and independent of the model, code, frozen deck and responses', async () => {
      const prior = await getConferenceSession(real.id, actor);
      const renamed = await updateConferenceSession(real.id, { version: real.version, title: '  Entreprise A — intervention du matin  ' }, actor);
      const { title: _title, version: _version, ...priorState } = prior.session;
      const { title, version, ...nextState } = renamed;
      assert.equal(title, 'Entreprise A — intervention du matin'); assert.equal(version, real.version + 1);
      assert.deepEqual(nextState, priorState);
      assert.deepEqual((await getConferenceSession(real.id, actor)).results, prior.results);
      assert.equal((await getPublicConference(real.code)).title, title);
      assert.equal((await getConferenceTemplate(template.id, actor)).title, input.title);
      assert.equal((await listConferenceSessions(actor, { q: 'Entreprise A' })).total, 1);
      await assert.rejects(() => updateConferenceSession(real.id, { version: real.version, title: 'Écrasement périmé' }, actor), { status: 409, code: 'VERSION' });
      real = renamed;
    });
    const ended = await end(await withVote(await create('Répétition terminée')));
    const expired = await withVote(await create('Répétition expirée'));
    await operator.query("UPDATE conference_sessions SET expires_at=now()-interval '1 second' WHERE id=$1", [expired.id]);
    const active = await create('Répétition en préparation');
    await t.test('mixed real, active, missing or stale batches fail atomically without deletion audits', async () => {
      const auditBefore = Number((await operator.query("SELECT count(*) FROM audit_logs WHERE action='conference.session.deleted'")).rows[0].count);
      await assert.rejects(() => deleteConferenceTestSessions(selection([ended, real]), actor), { status: 409, code: 'REAL_SESSION' });
      await assert.rejects(() => deleteConferenceTestSessions(selection([ended, active]), actor), { status: 409, code: 'ACTIVE_TEST' });
      await assert.rejects(() => deleteConferenceTestSessions(selection([ended, { ...expired, version: expired.version + 1 }]), actor), { status: 409, code: 'VERSION' });
      await assert.rejects(() => deleteConferenceTestSessions(selection([ended, { ...expired, id: randomUUID() }]), actor), { status: 404 });
      await assert.rejects(() => deleteConferenceTestSessions({ ...selection([ended]), confirmed: false }, actor), { status: 422 });
      assert.equal(await countSessions([ended, expired, real, active]), 4);
      assert.equal(Number((await operator.query("SELECT count(*) FROM audit_logs WHERE action='conference.session.deleted'")).rows[0].count), auditBefore);
    });
    await t.test('confirmed batch removes only old rehearsals and their responses, retaining the shared PDF, model and audit', async () => {
      const beforeAudit = Number((await operator.query('SELECT count(*) FROM audit_logs WHERE resource_id=ANY($1::text[])', [[ended.id, expired.id]])).rows[0].count);
      assert.deepEqual(await deleteConferenceTestSessions(selection([expired, ended]), actor), { deleted: 2 });
      assert.equal(await countSessions([ended, expired]), 0); assert.equal(await countSessions([real, active]), 2);
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_responses WHERE session_id=ANY($1::uuid[])', [[ended.id, expired.id]])).rows[0].count), 0);
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_session_assets WHERE session_id=ANY($1::uuid[])', [[ended.id, expired.id]])).rows[0].count), 0);
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_assets WHERE id=$1', [assetId])).rows[0].count), 1);
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_template_assets WHERE template_id=$1 AND asset_id=$2', [template.id, assetId])).rows[0].count), 1);
      assert.equal(Number((await operator.query('SELECT count(*) FROM audit_logs WHERE resource_id=ANY($1::text[])', [[ended.id, expired.id]])).rows[0].count), beforeAudit + 2);
      assert.equal((await getConferenceSession(real.id, actor)).results[0].responses, 1);
      await assert.rejects(() => getConferenceSession(ended.id, actor), { status: 404 });
      await assert.rejects(() => getPublicConference(ended.code), { status: 404 });
    });
    await t.test('two concurrent removals produce one deletion and one preserved audit', async () => {
      const session = await end(await create('Concurrence de suppression'));
      const attempts = await Promise.allSettled([deleteConferenceTestSessions(selection([session]), actor), deleteConferenceTestSessions(selection([session]), actor)]);
      assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
      assert.equal(attempts.filter(result => result.status === 'rejected' && result.reason.status === 404).length, 1);
      assert.equal(Number((await operator.query("SELECT count(*) FROM audit_logs WHERE resource_id=$1 AND action='conference.session.deleted'", [session.id])).rows[0].count), 1);
    });
    await t.test('DELETE on sessions is necessary and sufficient for cascades under a restricted application role', async () => {
      const session = await end(await withVote(await create('Droits applicatifs')));
      restrictedRole = 'calas_session_app_' + randomUUID().replaceAll('-', '');
      await operator.query(`CREATE ROLE "${restrictedRole}" NOLOGIN`);
      await operator.query(`GRANT USAGE ON SCHEMA public TO "${restrictedRole}"`);
      await operator.query(`GRANT SELECT,UPDATE ON conference_sessions TO "${restrictedRole}"`);
      await operator.query(`GRANT INSERT ON audit_logs TO "${restrictedRole}"`);
      await closeDatabase(); const restrictedUrl = new URL(isolated); restrictedUrl.searchParams.set('options', `-c role=${restrictedRole}`); process.env.DATABASE_URL = restrictedUrl.href;
      assert.equal((await getPool().query('SELECT current_user')).rows[0].current_user, restrictedRole);
      await assert.rejects(() => deleteConferenceTestSessions(selection([session]), actor), { code: '42501' });
      assert.equal(await countSessions([session]), 1);
      assert.equal(Number((await operator.query("SELECT count(*) FROM audit_logs WHERE resource_id=$1 AND action='conference.session.deleted'", [session.id])).rows[0].count), 0);
      await operator.query(`GRANT DELETE ON conference_sessions TO "${restrictedRole}"`);
      const privileges = (await operator.query("SELECT has_table_privilege($1,'conference_responses','DELETE') AS responses,has_table_privilege($1,'conference_session_assets','DELETE') AS assets", [restrictedRole])).rows[0];
      assert.equal(privileges.responses, false); assert.equal(privileges.assets, false);
      assert.deepEqual(await deleteConferenceTestSessions(selection([session]), actor), { deleted: 1 });
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_responses WHERE session_id=$1', [session.id])).rows[0].count), 0);
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_session_assets WHERE session_id=$1', [session.id])).rows[0].count), 0);
      assert.equal(Number((await operator.query('SELECT count(*) FROM conference_assets WHERE id=$1', [assetId])).rows[0].count), 1);
      await closeDatabase(); process.env.DATABASE_URL = isolated.href;
    });
  } finally {
    await closeDatabase();
    if (restrictedRole) { await operator.query(`DROP OWNED BY "${restrictedRole}"`); await operator.query(`DROP ROLE "${restrictedRole}"`); }
    await operator.end();
    for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await control.query(`DROP DATABASE "${name}" WITH (FORCE)`); await control.end();
  }
});
