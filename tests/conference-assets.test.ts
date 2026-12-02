import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { loadEnvFile } from 'node:process';
import { readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { Actor } from '../apps/web/src/server/auth/permissions';
import type { MediaStorage } from '../apps/web/src/server/media/storage';
import { cleanupMediaObjects } from '../apps/web/src/server/media/service';
import { closeDatabase, getPool } from '../apps/web/src/server/db';
import { migrateDatabase } from '../apps/web/src/server/db/migrate';
import { uploadConferenceAsset, readConferenceAsset, deleteConferenceAsset } from '../apps/web/src/server/conferences/assets';
import { createBackup, restoreBackup, verifyBackup } from '../apps/web/src/server/content/backup';

const root = fileURLToPath(new URL('../', import.meta.url));
try { loadEnvFile(resolve(root, 'apps/web/.env')); } catch { /* Explicit local environment or CI. */ }
const requireWeb = createRequire(resolve(root, 'apps/web/package.json'));
const { Pool } = requireWeb('pg');
class MemoryStorage implements MediaStorage {
  objects = new Map<string, Uint8Array>(); writes = 0; failDeletion = false;
  async put(key: string, body: Uint8Array) { this.objects.set(key, Uint8Array.from(body)); this.writes++; }
  async get(key: string) { const bytes = this.objects.get(key); assert(bytes, 'Fixture object exists'); return Uint8Array.from(bytes); }
  async remove(keys: string[]) { if (this.failDeletion) throw new Error('Simulated storage outage'); for (const key of keys) this.objects.delete(key); }
  async check() {}
  async list() { return [...this.objects].map(([key, bytes]) => ({ key, size: bytes.length })); }
}

test('private presentation assets are immutable, shared with editors and retained through snapshots and backup', { skip: process.env.RUN_CONFERENCE_INTEGRATION !== '1' }, async t => {
  const source = new URL(process.env.DATABASE_URL!); assert(['127.0.0.1', 'localhost'].includes(source.hostname));
  const database = 'calas_assets_test_' + randomUUID().replaceAll('-', '');
  const restoredDatabase = 'calas_assets_restore_' + randomUUID().replaceAll('-', '');
  const control = new Pool({ connectionString: source.href, max: 1 });
  const before = Object.fromEntries(['DATABASE_URL', 'SITE_ENV', 'CONTENT_BACKUP_KEY', 'BACKUP_ENCRYPTION_KEY', 'POSTGRES_BIN', 'BACKUP_POSTGRES_CONTAINER'].map(key => [key, process.env[key]]));
  const storage = new MemoryStorage(), restoredStorage = new MemoryStorage();
  const actor: Actor = { id: randomUUID(), name: 'Éditrice A', email: 'slides-a@example.test', role: 'editor' };
  const colleague: Actor = { id: randomUUID(), name: 'Éditrice B', email: 'slides-b@example.test', role: 'editor' };
  const administrator: Actor = { id: randomUUID(), name: 'Administrateur', email: 'slides-admin@example.test', role: 'administrator' };
  const archive = 'backups/conference-assets-test-' + randomUUID() + '.calas-backup';
  let restoredCreated = false;
  await control.query(`CREATE DATABASE "${database}"`);
  const isolated = new URL(source); isolated.pathname = '/' + database;
  Object.assign(process.env, { DATABASE_URL: isolated.href, SITE_ENV: 'test', BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64') });
  try {
    await migrateDatabase(resolve(root, 'drizzle'));
    for (const person of [actor, colleague, administrator]) await getPool().query('INSERT INTO auth_user(id,name,email,email_verified,role) VALUES($1,$2,$3,true,$4)', [person.id, person.name, person.email, person.role]);
    const bytes = await sharp({ create: { width: 800, height: 450, channels: 3, background: '#e8e0cc' } }).jpeg().toBuffer();
    let assetId = '', storageKey = '', pdfId = '';
    await t.test('concurrent retries store one immutable sanitized image and allow another editor to read', async () => {
      const input = { bytes, filename: '../projection.jpg', idempotencyKey: randomUUID() };
      const pair = await Promise.all([uploadConferenceAsset(actor, input, storage), uploadConferenceAsset(actor, { ...input, idempotencyKey: input.idempotencyKey.toUpperCase() }, storage)]);
      assert.equal(pair[0].id, pair[1].id); assert.equal(storage.writes, 1); assetId = pair[0].id;
      assert.equal(pair[0].originalFilename.includes('/'), false); assert(!('storageKey' in pair[0]));
      const read = await readConferenceAsset(assetId, colleague, storage); assert.equal(read.asset.id, assetId); assert(read.bytes.length > 0);
      const different = await sharp({ create: { width: 400, height: 225, channels: 3, background: '#123456' } }).png().toBuffer();
      await assert.rejects(uploadConferenceAsset(actor, { ...input, bytes: different }, storage), { status: 409, code: 'IDEMPOTENCY_CONFLICT' });
      await assert.rejects(readConferenceAsset(assetId, { ...actor, role: 'visitor' } as unknown as Actor, storage), { status: 403 });
      await assert.rejects(deleteConferenceAsset(assetId, colleague, storage), { status: 403 });
      storageKey = (await getPool().query('SELECT storage_key FROM conference_assets WHERE id=$1', [assetId])).rows[0].storage_key;
      assert.equal((await getPool().query('SELECT count(*)::int AS count FROM media')).rows[0].count, 0, 'Conference files are not CMS publication media');
    });
    await t.test('invalid files, IDs and corrupted stored bytes are refused', async () => {
      await assert.rejects(uploadConferenceAsset(actor, { bytes: Buffer.from('<svg onload="alert(1)"></svg>'), filename: 'bad.svg', idempotencyKey: randomUUID() }, storage), { status: 415 });
      await assert.rejects(readConferenceAsset('../arbitrary', actor, storage), { status: 422 });
      const valid = storage.objects.get(storageKey)!;
      storage.objects.set(storageKey, Buffer.from('broken'));
      await assert.rejects(readConferenceAsset(assetId, actor, storage), { status: 503, code: 'ASSET_INTEGRITY' });
      storage.objects.set(storageKey, valid);
    });
    await t.test('PDF pages are inspected privately and retries do not duplicate the original file', async () => {
      const pdf = await readFile(resolve(root, 'artifacts/pdf-import/fixtures/texte.pdf'));
      const input = { bytes: pdf, filename: 'conférence.pdf', idempotencyKey: randomUUID() };
      const imported = await uploadConferenceAsset(actor, input, storage); pdfId = imported.id;
      assert.equal(imported.mimeType, 'application/pdf'); assert.equal(imported.pages, 1);
      assert.equal((await uploadConferenceAsset(actor, input, storage)).id, pdfId);
      assert.deepEqual(Buffer.from((await readConferenceAsset(pdfId, colleague, storage)).bytes), pdf);
      await assert.rejects(uploadConferenceAsset(actor, { ...input, bytes: Buffer.from('%PDF-1.7\ninvalid'), idempotencyKey: randomUUID() }, storage), { status: 422 });
    });
    await t.test('model and session references prevent deletion even after removal from the edited model', async () => {
      const slide = { id: randomUUID(), kind: 'image', title: 'Image privée', notes: 'Note privée', assetId, alt: 'Image de recette' };
      const slides = [slide, { id: randomUUID(), kind: 'pdf', title: 'Page privée', notes: '', assetId: pdfId, page: 1 }];
      const template = (await getPool().query("INSERT INTO conference_templates(title,description,questions,slides,created_by) VALUES('Support de recette','', '[]',$1,$2) RETURNING id", [JSON.stringify(slides), actor.id])).rows[0];
      for (const id of [assetId, pdfId]) await getPool().query('INSERT INTO conference_template_assets(template_id,asset_id) VALUES($1,$2)', [template.id, id]);
      await assert.rejects(deleteConferenceAsset(assetId, administrator, storage), { status: 409, code: 'ASSET_REFERENCED' });
      const session = (await getPool().query("INSERT INTO conference_sessions(template_id,title,code,rehearsal,questions,slides,created_by,expires_at) VALUES($1,'Session figée','ABCDEFGHJKLM',true,'[]',$2,$3,now()+interval '1 day') RETURNING id", [template.id, JSON.stringify(slides), actor.id])).rows[0];
      for (const id of [assetId, pdfId]) await getPool().query('INSERT INTO conference_session_assets(session_id,asset_id) VALUES($1,$2)', [session.id, id]);
      await getPool().query('DELETE FROM conference_template_assets WHERE template_id=$1', [template.id]);
      await assert.rejects(deleteConferenceAsset(assetId, actor, storage), { status: 409, code: 'ASSET_REFERENCED' });
      await assert.rejects(deleteConferenceAsset(pdfId, actor, storage), { status: 409, code: 'ASSET_REFERENCED' });
      assert.equal((await readConferenceAsset(assetId, colleague, storage)).asset.id, assetId);
    });
    await t.test('unused file deletion uses a retryable outbox without affecting used files', async () => {
      const temporary = await uploadConferenceAsset(actor, { bytes, filename: 'temporary.jpg', idempotencyKey: randomUUID() }, storage);
      storage.failDeletion = true;
      assert.deepEqual(await deleteConferenceAsset(temporary.id, actor, storage), { cleanupPending: true });
      await assert.rejects(readConferenceAsset(temporary.id, actor, storage), { status: 404 });
      storage.failDeletion = false; assert.equal((await cleanupMediaObjects(storage)).pending, 0);
      assert.equal(storage.objects.size, 2);
    });
    await t.test('real dump, encrypted backup and isolated restore retain the private file and slide snapshot', async () => {
      if (process.platform === 'win32') {
        process.env.POSTGRES_BIN = resolve(root, '.cache/conference-postgres17/pgsql/bin');
        delete process.env.BACKUP_POSTGRES_CONTAINER;
      }
      const manifest = await createBackup(archive, storage, { sourceRevision: 'conference-assets-local-test' });
      assert.equal(manifest.objectCount, 2); assert((await verifyBackup(archive)).objects.some(item => item.key === storageKey));
      await closeDatabase(); await control.query(`CREATE DATABASE "${restoredDatabase}"`); restoredCreated = true;
      const restoreUrl = new URL(source); restoreUrl.pathname = '/' + restoredDatabase; process.env.DATABASE_URL = restoreUrl.href;
      await restoreBackup(archive, restoredStorage);
      assert.equal((await readConferenceAsset(assetId, colleague, restoredStorage)).asset.id, assetId);
      assert.equal((await readConferenceAsset(pdfId, colleague, restoredStorage)).asset.pages, 1);
      assert.equal((await getPool().query('SELECT slides FROM conference_sessions')).rows[0].slides[0].assetId, assetId);
      await assert.rejects(deleteConferenceAsset(assetId, administrator, restoredStorage), { status: 409 });
      await closeDatabase(); process.env.DATABASE_URL = isolated.href;
    });
  } finally {
    await closeDatabase();
    for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    if (restoredCreated) await control.query(`DROP DATABASE "${restoredDatabase}" WITH (FORCE)`);
    await control.query(`DROP DATABASE "${database}" WITH (FORCE)`); await control.end();
    await unlink(resolve(root, archive)).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
});
