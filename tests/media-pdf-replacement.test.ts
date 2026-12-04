import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { getPool, closeDatabase } from '../apps/web/src/server/db';
import { migrateDatabase } from '../apps/web/src/server/db/migrate';
import { demoContent } from '../apps/web/src/lib/cms/demo';
import { prepareSeedPlan, stableContentId } from '../apps/web/src/server/content/seed-plan';
import { createContent, getContent, saveContent, publishContent, isMediaPublished, seedDocuments } from '../apps/web/src/server/content/repository';
import { createBackup, restoreBackup, verifyBackup } from '../apps/web/src/server/content/backup';
import { uploadMedia, replaceMedia, findMedia, listMedia, editMedia, deleteMedia } from '../apps/web/src/server/media/service';
import type { MediaStorage } from '../apps/web/src/server/media/storage';
import { GET as mediaRoute } from '../apps/web/src/pages/media/[id]';

try { loadEnvFile(fileURLToPath(new URL('../apps/web/.env', import.meta.url))); } catch { /* CI provides its environment. */ }
const originalUrl = process.env.DATABASE_URL;

test('PDF partagé : adresse stable, remplacement explicite et publication vérifiée dans PostgreSQL', { skip: !originalUrl, timeout: 120_000 }, async suite => {
  const source = new URL(originalUrl!);
  assert(['localhost', '127.0.0.1', 'postgres'].includes(source.hostname));
  const name = `calas_pdf_replace_${randomUUID().replaceAll('-', '')}`;
  const restoredName = `calas_pdf_restore_${randomUUID().replaceAll('-', '')}`;
  const archive = `backups/pdf-replacement-${randomUUID()}.calas-backup`;
  let restoredCreated = false;
  await getPool().query(`CREATE DATABASE "${name}"`); await closeDatabase();
  source.pathname = '/' + name; process.env.DATABASE_URL = source.href; process.env.SITE_ENV = 'test';
  const objects = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  const storage: MediaStorage = {
    async put(key, bytes, mimeType) { objects.set(key, { bytes: new Uint8Array(bytes), mimeType }); },
    async get(key) { const value = objects.get(key); assert(value); return new Uint8Array(value.bytes); },
    async remove(keys) { keys.forEach(key => objects.delete(key)); },
    async check() {},
    async list() { return [...objects].map(([key, value]) => ({ key, size: value.bytes.byteLength })); },
  };
  // Only the route's S3 transport uses HTTP, exclusively on loopback. The
  // publication/auth checks and byte responses are the real application code.
  const endpoint = createServer((request, response) => {
    const path = new URL(request.url || '/', 'http://localhost').pathname;
    const object = objects.get(decodeURIComponent(path.replace(/^\/test-bucket\//, '')));
    if (request.method !== 'GET' || !object) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': object.mimeType, 'Content-Length': object.bytes.byteLength }); response.end(object.bytes);
  });
  await new Promise<void>(done => endpoint.listen(0, '127.0.0.1', done));
  process.env.S3_ENDPOINT = `http://127.0.0.1:${(endpoint.address() as { port: number }).port}`;
  process.env.S3_REGION = 'us-east-1'; process.env.S3_BUCKET = 'test-bucket'; process.env.S3_FORCE_PATH_STYLE = 'true';
  process.env.S3_ACCESS_KEY_ID = 'local-recipe'; process.env.S3_SECRET_ACCESS_KEY = 'local-recipe';
  const administrator = { id: randomUUID(), name: 'Paul synthétique', role: 'administrator' as const };
  const sara = { id: randomUUID(), name: 'Sara synthétique', role: 'editor' as const };
  const agnes = { id: randomUUID(), name: 'Agnès synthétique', role: 'editor' as const };
  const pdfA = await readFile(new URL('../artifacts/pdf-import/fixtures/texte.pdf', import.meta.url));
  const pdfB = await readFile(new URL('../artifacts/pdf-import/fixtures/mixte.pdf', import.meta.url));
  const pdfC = await readFile(new URL('../artifacts/pdf-import/fixtures/scan.pdf', import.meta.url));
  const image = await sharp({ create: { width: 120, height: 80, channels: 3, background: '#94672f' } }).jpeg().toBuffer();
  const requestMedia = (id: string, inline = false) => {
    const url = new URL(`http://localhost/media/${id}/${inline ? '?inline=1' : ''}`);
    return mediaRoute({ params: { id }, request: new Request(url), url } as never);
  };
  try {
    await migrateDatabase(fileURLToPath(new URL('../drizzle', import.meta.url)));
    for (const actor of [administrator, sara, agnes]) await getPool().query('INSERT INTO auth_user (id,name,email,email_verified,role,two_factor_enabled) VALUES ($1,$2,$3,true,$4,true)', [actor.id, actor.name, actor.id + '@example.test', actor.role]);
    await seedDocuments(prepareSeedPlan(demoContent).entries, { publish: true });
    const document = await uploadMedia(administrator, { bytes: pdfA, filename: 'plaquette-v1.pdf', idempotencyKey: randomUUID() }, storage);
    const privateImage = await uploadMedia(administrator, { bytes: image, filename: 'photo.jpg', idempotencyKey: randomUUID() }, storage);
    let page = await getContent(stableContentId('page', 'equipes'));
    const baseContent = structuredClone(page.content);
    const attach = (allowed: boolean) => ({ ...baseContent, sections: [{ key: 'formats', title: 'Trois formats', items: [{ key: 'conference', title: 'Conférence', text: 'Contenu de recette.', download: { file: { mediaId: document.id, mimeType: 'application/pdf' }, label: 'Télécharger la plaquette', allowDownload: allowed } }] }] });

    await suite.test('un PDF importé reste privé, sans droit de remplacement pour un autre éditeur', async () => {
      assert.equal(document.canReplace, true); assert.equal(document.canEdit, true);
      assert.equal(await isMediaPublished(document.id, { download: true }), false);
      assert.equal((await requestMedia(document.id, true)).status, 404);
      assert.equal((await listMedia(sara, { pdfOnly: true })).items.length, 0);
      await assert.rejects(replaceMedia(sara, document.id, { bytes: pdfB, filename: 'v2.pdf', expectedUpdatedAt: document.updatedAt, confirmReferences: true }, storage), { code: 'MEDIA_PERMISSION' });
      await assert.rejects(replaceMedia(sara, privateImage.id, { bytes: image, filename: 'v2.jpg', expectedUpdatedAt: privateImage.updatedAt, confirmReferences: true }, storage), { code: 'MEDIA_PERMISSION' });
    });
    await suite.test('un brouillon et une publication sans autorisation ne rendent pas le PDF public', async () => {
      page = await saveContent(page.id, attach(true), page.version, administrator);
      assert.equal(await isMediaPublished(document.id, { download: true }), false);
      page = await saveContent(page.id, attach(false), page.version, administrator);
      page = await publishContent(page.id, page.version, administrator);
      assert.equal(await isMediaPublished(document.id, { download: true }), false);
      // A stale/materialized flag cannot bypass the actual current content.
      await getPool().query('UPDATE media_references SET is_published=true,download_allowed=true WHERE media_id=$1', [document.id]);
      assert.equal(await isMediaPublished(document.id, { download: true }), false);
      assert.equal((await requestMedia(document.id)).status, 404);
    });
    await suite.test('publication explicite et téléchargement inline conservent les en-têtes de sécurité', async () => {
      page = await saveContent(page.id, attach(true), page.version, administrator);
      page = await publishContent(page.id, page.version, administrator);
      assert.equal(await isMediaPublished(document.id, { download: true }), true);
      const visible = (await listMedia(sara, { pdfOnly: true })).items.find(item => item.id === document.id); assert(visible);
      assert.equal(visible.canEdit, false); assert.equal(visible.canReplace, true);
      assert.equal(visible.url, document.url); assert(!('storageKey' in visible));
      const download = await requestMedia(document.id);
      assert.equal(download.status, 200); assert.match(download.headers.get('content-disposition')!, /^attachment;/);
      const inline = await requestMedia(document.id, true);
      assert.equal(inline.status, 200); assert.match(inline.headers.get('content-disposition')!, /^inline;/);
      assert.equal(inline.headers.get('content-type'), 'application/pdf');
      assert.equal(inline.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
      assert.equal(inline.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(inline.headers.get('content-security-policy'), "sandbox; default-src 'none'");
      assert.deepEqual(Buffer.from(await inline.arrayBuffer()), pdfA);
    });
    await suite.test('remplacement par Sara : confirmation, version, même URL et anciennes données conservées', async () => {
      const before = (await findMedia(document.id))!;
      const input = { bytes: pdfB, filename: 'plaquette-v2.pdf', expectedUpdatedAt: before.updatedAt.toISOString(), idempotencyKey: randomUUID() };
      const countBefore = objects.size;
      await assert.rejects(replaceMedia(sara, document.id, input, storage), { code: 'MEDIA_REFERENCED' });
      await assert.rejects(replaceMedia(sara, document.id, { ...input, bytes: image, confirmReferences: true }, storage), { code: 'MEDIA_KIND' });
      assert.equal(objects.size, countBefore);
      const replaced = await replaceMedia(sara, document.id, { ...input, confirmReferences: true }, storage);
      assert.equal(replaced.id, document.id); assert.equal(replaced.url, document.url); assert.equal(replaced.canReplace, true); assert.equal(replaced.canEdit, false);
      assert.equal(replaced.pageCount, 2);
      const after = (await findMedia(document.id))!;
      assert(after.metadata.retiredKeys?.includes(before.storageKey)); assert.notEqual(after.storageKey, before.storageKey);
      assert.deepEqual(Buffer.from(await storage.get(before.storageKey)), pdfA);
      assert.deepEqual(Buffer.from(await (await requestMedia(document.id, true)).arrayBuffer()), pdfB);
      const replay = await replaceMedia(sara, document.id, { ...input, confirmReferences: true }, storage);
      assert.deepEqual(replay, replaced); assert.equal(objects.size, countBefore + 1);
      await assert.rejects(replaceMedia(sara, document.id, { ...input, bytes: pdfC, confirmReferences: true }, storage), { code: 'IDEMPOTENCY_CONFLICT' });
      await assert.rejects(replaceMedia(agnes, document.id, { ...input, confirmReferences: true }, storage), { code: 'IDEMPOTENCY_CONFLICT' });
      await assert.rejects(replaceMedia(sara, document.id, { ...input, idempotencyKey: randomUUID(), confirmReferences: true }, storage), { code: 'MEDIA_CONFLICT' });
      await assert.rejects(editMedia(sara, document.id, { altText: 'Non autorisé', expectedUpdatedAt: after.updatedAt.toISOString() }), { code: 'MEDIA_PERMISSION' });
      await assert.rejects(deleteMedia(sara, document.id, after.updatedAt.toISOString(), storage), { code: 'MEDIA_PERMISSION' });
      const audit = await getPool().query('SELECT metadata FROM audit_logs WHERE resource_id=$1 AND action=$2', [document.id, 'media.replace']);
      assert.equal(audit.rows.length, 1); assert.equal(audit.rows[0].metadata.confirmedReferences, true); assert.equal(audit.rows[0].metadata.publishedPdf, true);
    });
    await suite.test('remplacements concurrents : un seul aboutit et la version concurrente reste récupérable', async () => {
      const before = (await findMedia(document.id))!;
      const results = await Promise.allSettled([
        replaceMedia(sara, document.id, { bytes: pdfA, filename: 'v3-a.pdf', expectedUpdatedAt: before.updatedAt.toISOString(), confirmReferences: true, idempotencyKey: randomUUID() }, storage),
        replaceMedia(agnes, document.id, { bytes: pdfC, filename: 'v3-b.pdf', expectedUpdatedAt: before.updatedAt.toISOString(), confirmReferences: true, idempotencyKey: randomUUID() }, storage),
      ]);
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
      assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === 'MEDIA_CONFLICT').length, 1);
      const current = (await findMedia(document.id))!;
      for (const key of [current.storageKey, ...(current.metadata.retiredKeys || [])]) assert(objects.has(key), 'Every key required by backup remains present');
      assert.equal(current.metadata.retiredKeys?.length, 2);
    });
    await suite.test('retirer le document coupe accès et remplacement partagé malgré les références historiques', async () => {
      page = await saveContent(page.id, baseContent, page.version, administrator);
      assert.equal(await isMediaPublished(document.id, { download: true }), true, 'An unpublished removal never revokes the live PDF');
      page = await publishContent(page.id, page.version, administrator);
      await getPool().query('UPDATE media_references SET is_published=true,download_allowed=true WHERE media_id=$1', [document.id]);
      assert.equal(await isMediaPublished(document.id, { download: true }), false, 'History cannot authorize access');
      const denied = await requestMedia(document.id, true); assert.equal(denied.status, 404); assert.equal(denied.headers.get('cache-control'), 'private, no-store');
      assert.equal((await listMedia(agnes, { pdfOnly: true })).items.some(item => item.id === document.id), false);
      const before = (await findMedia(document.id))!;
      await assert.rejects(replaceMedia(agnes, document.id, { bytes: pdfB, filename: 'private-v4.pdf', expectedUpdatedAt: before.updatedAt.toISOString(), confirmReferences: true }, storage), { code: 'MEDIA_PERMISSION' });
      await assert.rejects(deleteMedia(administrator, document.id, before.updatedAt.toISOString(), storage), { code: 'MEDIA_REFERENCED' });
      await replaceMedia(administrator, document.id, { bytes: pdfB, filename: 'private-v4.pdf', expectedUpdatedAt: before.updatedAt.toISOString(), confirmReferences: true, idempotencyKey: randomUUID() }, storage);
      assert.equal(await isMediaPublished(document.id, { download: true }), false, 'Replacing a private PDF never grants download permission');
    });
    await suite.test('le téléchargement historique des articles conserve sa publication explicite', async () => {
      const person = await createContent('person', { name: 'Auteure de recette', role: 'Recette' }, administrator);
      await publishContent(person.id, person.version, administrator);
      const category = await createContent('category', { title: 'Recette', slug: 'recette-pdf' }, administrator);
      await publishContent(category.id, category.version, administrator);
      let article = await createContent('article', { title: 'Article de recette', slug: 'recette-pdf', excerpt: 'Recette', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Contenu de recette.' }] }] }, authorId: person.id, categoryId: category.id, date: '2020-01-01T12:00:00.000Z', sourcePdf: { mediaId: document.id }, allowPdfDownload: false, pdfImport: { pageCount: 2, ocrPages: 0, reviewed: true } }, administrator);
      article = await publishContent(article.id, article.version, administrator);
      assert.equal(await isMediaPublished(document.id, { download: true }), false);
      article = await saveContent(article.id, { ...article.content, allowPdfDownload: true }, article.version, administrator);
      await publishContent(article.id, article.version, administrator);
      assert.equal(await isMediaPublished(document.id, { download: true }), true);
      assert.match((await requestMedia(document.id)).headers.get('content-disposition')!, /^attachment;/);
    });
    await suite.test('sauvegarde chiffrée et restauration réelle préservent remplacement, URL et anciennes versions privées', async () => {
      const expected = (await findMedia(document.id))!;
      assert(expected.metadata.lastReplacement); assert.equal(expected.metadata.retiredKeys?.length, 3);
      const dto = (await listMedia(sara, { pdfOnly: true })).items.find(item => item.id === document.id)!;
      assert(!JSON.stringify(dto).includes(expected.metadata.lastReplacement.key)); assert(!('metadata' in dto));
      process.env.BACKUP_ENCRYPTION_KEY = randomBytes(32).toString('base64');
      if (process.platform === 'win32') { process.env.POSTGRES_BIN = resolve('.cache/conference-postgres17/pgsql/bin'); delete process.env.BACKUP_POSTGRES_CONTAINER; }
      const manifest = await createBackup(archive, storage, { sourceRevision: 'pdf-replacement-recipe' });
      assert.equal(manifest.objectCount, objects.size);
      const verified = await verifyBackup(archive);
      for (const key of [expected.storageKey, ...expected.metadata.retiredKeys!]) assert(verified.objects.some(item => item.key === key));
      const encrypted = await readFile(archive); assert(!encrypted.includes(Buffer.from(expected.metadata.lastReplacement.key)));
      await getPool().query(`CREATE DATABASE "${restoredName}"`); restoredCreated = true; await closeDatabase();
      const destination = new URL(source); destination.pathname = '/' + restoredName; process.env.DATABASE_URL = destination.href;
      const restored = new Map<string, { bytes: Uint8Array; mimeType: string }>();
      const target: MediaStorage = {
        async put(key, bytes, mimeType) { restored.set(key, { bytes: new Uint8Array(bytes), mimeType }); },
        async get(key) { const result = restored.get(key); assert(result); return result.bytes; },
        async remove(keys) { keys.forEach(key => restored.delete(key)); }, async check() {},
        async list() { return [...restored].map(([key, value]) => ({ key, size: value.bytes.byteLength })); },
      };
      await restoreBackup(archive, target);
      assert.deepEqual((await findMedia(document.id))!.metadata, expected.metadata);
      assert.equal((await listMedia(sara, { pdfOnly: true })).items.find(item => item.id === document.id)!.url, document.url);
      assert.equal(await isMediaPublished(document.id, { download: true }), true);
      for (const key of [expected.storageKey, ...expected.metadata.retiredKeys!]) assert.deepEqual(await target.get(key), await storage.get(key));
      await closeDatabase(); process.env.DATABASE_URL = source.href;
    });
  } finally {
    await new Promise<void>((done, fail) => endpoint.close(error => error ? fail(error) : done()));
    await closeDatabase(); process.env.DATABASE_URL = originalUrl;
    if (restoredCreated) await getPool().query(`DROP DATABASE "${restoredName}" WITH (FORCE)`);
    await getPool().query(`DROP DATABASE "${name}" WITH (FORCE)`); await closeDatabase();
    await unlink(archive).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
});
