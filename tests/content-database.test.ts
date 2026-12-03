import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { demoContent } from '../apps/web/src/lib/cms/demo';
import { closeDatabase, getDb, getPool } from '../apps/web/src/server/db';
import { migrateDatabase } from '../apps/web/src/server/db/migrate';
import { ContentError, type EditorialActor } from '../apps/web/src/server/content/models';
import { prepareSeedPlan } from '../apps/web/src/server/content/seed-plan';
import { changePublication, createContent, dashboard, getContent, isMediaPublished, listContent, listHistory, listRevisions, mediaIsReferenced, publishContent, readSiteContent, restoreContent, revisePublishedStructure, saveContent, seedDocuments } from '../apps/web/src/server/content/repository';
import { homeBridge20261203, updateHomeBridge } from '../scripts/content-home-bridge-20261203';

try { loadEnvFile(fileURLToPath(new URL('../apps/web/.env', import.meta.url))); } catch { /* CI supplies its own environment. */ }
const originalUrl = process.env.DATABASE_URL;
const admin: EditorialActor = { id: 'cms-test-admin', name: 'Administrateur de recette', role: 'administrator' };
const editor: EditorialActor = { id: 'cms-test-editor', name: 'Éditeur de recette', role: 'editor' };
const errorCode = (code: string) => (error: unknown) => error instanceof ContentError && error.code === code;

test('persistance PostgreSQL réelle, publication et isolation des révisions', { skip: !originalUrl, timeout: 120_000 }, async suite => {
  const databaseName = `calas_test_${randomUUID().replaceAll('-', '')}`;
  assert.match(databaseName, /^calas_test_[a-f0-9]{32}$/);
  await getPool().query(`CREATE DATABASE "${databaseName}"`);
  await closeDatabase();
  const isolated = new URL(originalUrl!);
  isolated.pathname = `/${databaseName}`;
  process.env.DATABASE_URL = isolated.toString();
  process.env.SITE_ENV = 'test';
  try {
    await migrateDatabase(fileURLToPath(new URL('../drizzle', import.meta.url)));
    for (const actor of [admin, editor]) await getPool().query('INSERT INTO auth_user (id,name,email,email_verified,role,two_factor_enabled) VALUES ($1,$2,$3,true,$4,true)', [actor.id, actor.name, `${actor.id}@example.test`, actor.role]);
    const plan = prepareSeedPlan(demoContent);
    await suite.test('initialisation idempotente sans remplacement des contenus', async () => {
      const first = await seedDocuments(plan.entries, { publish: true });
      assert.equal(first.filter(entry => entry.result === 'created').length, 29);
      const second = await seedDocuments(plan.entries, { publish: true });
      assert.equal(second.filter(entry => entry.result === 'skipped').length, 29);
      const publicContent = await readSiteContent();
      assert.equal(publicContent.pages.length, 10);
      assert.equal(publicContent.home.statistics.length, 9);
      assert.equal(publicContent.articles.length, 5);
      assert(publicContent.articles.every(article => article.externalUrl?.startsWith('https://www.linkedin.com/pulse/')));
      assert(publicContent.articles.every(article => article.body.content.length === 0));
      assert.equal(publicContent.home.title, demoContent.home.title);
    });
    await suite.test('le numéro IPRP déclaré reste pending et exige une titulaire publiée', async () => {
      const qualification = (await readSiteContent()).settings.qualification;
      assert.equal(qualification.status, 'pending');
      assert.equal(qualification.registration, '2026.16.004');
      assert(qualification.personId);
      assert.equal(qualification.label, undefined);
      const settings = plan.entries.find(entry => entry.kind === 'settings')!;
      const original = await getContent(settings.id);
      const saved = await saveContent(settings.id, { ...original.content, qualification: { status: 'pending', registration: '2026.16.004' } }, original.version, admin);
      const published = await publishContent(settings.id, saved.version, admin);
      assert.deepEqual((await readSiteContent()).settings.qualification, { status: 'pending' });
      const restored = await saveContent(settings.id, original.content, published.version, admin);
      await publishContent(settings.id, restored.version, admin);
      assert.equal((await readSiteContent()).settings.qualification.registration, '2026.16.004');
    });
    const home = plan.entries.find(entry => entry.kind === 'home')!;
    await suite.test('le pont conserve sa révision publiée pendant son édition et peut être retiré', async () => {
      const before = await getContent(home.id);
      const originalJourney = (await readSiteContent()).home.journey!;
      const bridge = { title: 'Pont de recette', text: 'Les habitudes se construisent dans la durée.', quote: 'Des outils aux rituels.' };
      const saved = await saveContent(home.id, { ...before.content, journey: { ...originalJourney, bridge } }, before.version, editor);
      assert.deepEqual((await readSiteContent()).home.journey, originalJourney);
      assert.deepEqual((await readSiteContent({ preview: true })).home.journey?.bridge, bridge);
      const published = await publishContent(home.id, saved.version, editor);
      assert.deepEqual((await readSiteContent()).home.journey?.bridge, bridge);
      assert.deepEqual((await readSiteContent()).home.journey?.cards, originalJourney.cards);
      const withoutBridge = { ...originalJourney };
      delete withoutBridge.bridge;
      const removed = await saveContent(home.id, { ...before.content, journey: withoutBridge }, published.version, editor);
      assert.deepEqual((await readSiteContent()).home.journey?.bridge, bridge);
      assert.equal((await readSiteContent({ preview: true })).home.journey?.bridge, undefined);
      const removalPublished = await publishContent(home.id, removed.version, editor);
      assert.equal((await readSiteContent()).home.journey?.bridge, undefined);
      const history = await listRevisions(home.id);
      assert.deepEqual((history.find(revision => revision.id === saved.draftRevisionId)?.content.journey as typeof originalJourney).bridge, bridge);
      const restored = await saveContent(home.id, before.content, removalPublished.version, editor);
      await publishContent(home.id, restored.version, editor);
      assert.deepEqual((await readSiteContent()).home.journey, originalJourney);
    });
    await suite.test('l’ajout ciblé du pont préserve les cartes publiées et le brouillon privé distinct', async () => {
      const original = await getContent(home.id);
      const publishedJourney = (await readSiteContent()).home.journey!;
      const privateJourney = structuredClone(publishedJourney);
      privateJourney.cards[1].text += ' Phrase provisoire réservée au brouillon.';
      const draft = await saveContent(home.id, { ...original.content, title: 'Titre privé à conserver', journey: privateJourney }, original.version, editor);
      const historyBefore = await listRevisions(home.id);
      const bridge = { title: 'Pont ajouté à la demande de Sara', text: 'Des espaces réguliers pour installer les habitudes.', quote: 'Une étape de passage.' };
      const patch = (apply: boolean) => getDb().transaction(tx => revisePublishedStructure(tx, {
        id: home.id, kind: 'home', actor: admin, apply,
        edit: content => ({ ...content, journey: { ...(content.journey as typeof publishedJourney), bridge } }),
      }));
      const dryRun = await patch(false);
      assert.equal(dryRun.versionAfter, draft.version);
      assert.deepEqual((await readSiteContent()).home.journey, publishedJourney);
      assert.deepEqual((await getContent(home.id)).content, draft.content);
      const applied = await patch(true);
      assert.equal(applied.versionAfter, draft.version + 2);
      const publicHome = (await readSiteContent()).home;
      assert.equal(publicHome.title, original.content.title);
      assert.deepEqual(publicHome.journey, { ...publishedJourney, bridge });
      const retainedDraft = await getContent(home.id);
      assert.equal(retainedDraft.content.title, 'Titre privé à conserver');
      assert.deepEqual(retainedDraft.content.journey, { ...privateJourney, bridge });
      assert.equal(retainedDraft.hasUnpublishedChanges, true);
      assert.notEqual(retainedDraft.publishedRevisionId, retainedDraft.draftRevisionId);
      const historyAfter = await listRevisions(home.id);
      assert.equal(historyAfter.length, historyBefore.length + 2);
      assert.deepEqual(historyAfter.filter(revision => historyBefore.some(old => old.id === revision.id)), historyBefore);
      assert.equal(historyAfter.find(revision => revision.id === retainedDraft.publishedRevisionId)?.action, 'published');
      assert.equal(historyAfter.find(revision => revision.id === retainedDraft.draftRevisionId)?.action, 'saved');
      assert.equal((await patch(true)).versionAfter, retainedDraft.version);
      const restored = await saveContent(home.id, original.content, retainedDraft.version, admin);
      await publishContent(home.id, restored.version, admin);
    });
    await suite.test('l’opération datée vérifie la destination, Paul et la version avant un ajout ciblé', async () => {
      const original = await getContent(home.id);
      const journey = structuredClone((await readSiteContent()).home.journey!);
      delete journey.bridge;
      const baseline = await saveContent(home.id, { ...original.content, journey }, original.version, admin);
      const published = await publishContent(home.id, baseline.version, admin);
      const privateJourney = structuredClone(journey);
      privateJourney.cards[1].text += ' Phrase provisoire privée.';
      const draft = await saveContent(home.id, { ...original.content, journey: privateJourney }, published.version, editor);
      const options = { apply: true, expectedVersion: draft.version, expectedDatabase: databaseName, operatorEmail: 'paul.berdo@hotmail.com' };
      const unchanged = async () => {
        assert.deepEqual((await getContent(home.id)).content, draft.content);
        assert.equal((await getContent(home.id)).version, draft.version);
        assert.deepEqual((await readSiteContent()).home.journey, journey);
      };
      await assert.rejects(updateHomeBridge({ ...options, expectedDatabase: 'autre_base' }), /base connectée diffère/);
      await assert.rejects(updateHomeBridge(options), /compte personnel de Paul/);
      const paulId = 'cms-bridge-test-paul';
      await getPool().query('INSERT INTO auth_user (id,name,email,email_verified,role,disabled) VALUES ($1,$2,$3,true,$4,true)', [paulId, 'Paul de recette', options.operatorEmail, 'administrator']);
      await assert.rejects(updateHomeBridge(options), /compte personnel de Paul/);
      await getPool().query('UPDATE auth_user SET disabled=false,email_verified=false WHERE id=$1', [paulId]);
      await assert.rejects(updateHomeBridge(options), /compte personnel de Paul/);
      await getPool().query('UPDATE auth_user SET email_verified=true,role=$2 WHERE id=$1', [paulId, 'editor']);
      await assert.rejects(updateHomeBridge(options), /compte personnel de Paul/);
      await getPool().query('UPDATE auth_user SET role=$2 WHERE id=$1', [paulId, 'administrator']);
      await assert.rejects(updateHomeBridge({ ...options, expectedVersion: draft.version - 1 }), errorCode('VERSION_CONFLICT'));
      await unchanged();
      const plan = await updateHomeBridge({ ...options, apply: false });
      assert.equal(plan.publish, true);
      assert.equal(plan.draftDiffers, true);
      await unchanged();
      const applied = await updateHomeBridge(options);
      assert.equal(applied.versionAfter, draft.version + 2);
      assert.deepEqual((await readSiteContent()).home.journey, { ...journey, bridge: homeBridge20261203 });
      const current = await getContent(home.id);
      assert.deepEqual(current.content.journey, { ...privateJourney, bridge: homeBridge20261203 });
      assert.equal(current.hasUnpublishedChanges, true);
      await assert.rejects(updateHomeBridge(options), errorCode('VERSION_CONFLICT'));
      assert.equal((await updateHomeBridge({ ...options, expectedVersion: current.version })).versionAfter, current.version);
      const conflicting = await saveContent(home.id, { ...current.content, journey: { ...privateJourney, bridge: { ...homeBridge20261203, title: 'Un titre modifié dans le brouillon' } } }, current.version, editor);
      await assert.rejects(updateHomeBridge({ ...options, expectedVersion: conflicting.version }), /pont différent/);
      assert.equal((await getContent(home.id)).version, conflicting.version);
      assert.deepEqual((await readSiteContent()).home.journey?.bridge, homeBridge20261203);
      const restored = await saveContent(home.id, original.content, conflicting.version, admin);
      await publishContent(home.id, restored.version, admin);
    });
    await suite.test('enregistrer ne modifie pas le public et la publication est atomique', async () => {
      const before = await getContent(home.id);
      const originalTitle = (await readSiteContent()).home.title;
      const saved = await saveContent(home.id, { ...before.content, title: 'Titre de recette édité' }, before.version, admin);
      assert.equal((await readSiteContent()).home.title, originalTitle);
      assert.equal((await readSiteContent({ preview: true })).home.title, 'Titre de recette édité');
      await publishContent(home.id, saved.version, admin);
      assert.equal((await readSiteContent()).home.title, 'Titre de recette édité');
    });
    await suite.test('une version périmée ne peut écraser un brouillon', async () => {
      const before = await getContent(home.id);
      const results = await Promise.allSettled([
        saveContent(home.id, { ...before.content, title: 'Concurrent A' }, before.version, admin),
        saveContent(home.id, { ...before.content, title: 'Concurrent B' }, before.version, admin),
      ]);
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
      const rejected = results.find(result => result.status === 'rejected') as PromiseRejectedResult;
      assert.equal((rejected.reason as ContentError).code, 'VERSION_CONFLICT');
    });
    await suite.test('restaurer crée une révision et conserve le public', async () => {
      const before = await getContent(home.id);
      const history = await listRevisions(home.id);
      const restored = await restoreContent(home.id, history.at(-1)!.id, before.version, admin);
      assert.equal(restored.content.title, demoContent.home.title);
      assert.equal((await readSiteContent()).home.title, 'Titre de recette édité');
      assert.equal((await listRevisions(home.id)).length, history.length + 1);
      await publishContent(home.id, restored.version, admin);
    });
    await suite.test('les instantanés sont immuables dans PostgreSQL', async () => {
      const detail = await getContent(home.id);
      await assert.rejects(getPool().query('UPDATE content_revisions SET content = $1 WHERE id = $2', [{ title: 'altération' }, detail.draftRevisionId]), (error: unknown) => (error as { code: string }).code === '23514');
      await assert.rejects(getPool().query('DELETE FROM content_revisions WHERE id = $1', [detail.draftRevisionId]), (error: unknown) => (error as { code: string }).code === '23514');
    });
    await suite.test('les paramètres refusent le rôle éditeur au niveau du service', async () => {
      const settings = plan.entries.find(entry => entry.kind === 'settings')!;
      const detail = await getContent(settings.id);
      await assert.rejects(saveContent(detail.id, { ...detail.content, phone: '0102030405' }, detail.version, editor), errorCode('ADMINISTRATOR_REQUIRED'));
    });
    await suite.test('une correction publiée conserve un brouillon privé et reste idempotente', async () => {
      const entry = plan.entries.find(item => item.content.slug === 'mentions-legales')!;
      const original = await getContent(entry.id);
      const draft = await saveContent(entry.id, { ...original.content, title: 'Titre privé en cours de rédaction' }, original.version, admin);
      const edit = () => getDb().transaction(tx => revisePublishedStructure(tx, {
        id: entry.id, actor: admin, kind: 'page', apply: true,
        edit: content => ({ ...content, intro: 'Introduction publique corrigée.' }),
      }));
      const change = await edit();
      assert.equal(change.versionAfter, draft.version + 2);
      const live = (await readSiteContent()).pages.find(item => item.slug === 'mentions-legales')!;
      assert.equal(live.title, original.content.title);
      assert.equal(live.intro, 'Introduction publique corrigée.');
      const current = await getContent(entry.id);
      assert.equal(current.content.title, 'Titre privé en cours de rédaction');
      assert.equal(current.content.intro, live.intro);
      assert(current.hasUnpublishedChanges);
      assert.equal((await edit()).versionAfter, current.version);
    });
    await suite.test('une restauration ne peut emprunter la révision d’une autre ressource', async () => {
      const detail = await getContent(home.id);
      const settings = await getContent(plan.entries.find(entry => entry.kind === 'settings')!.id);
      await assert.rejects(restoreContent(detail.id, settings.draftRevisionId!, detail.version, admin), errorCode('REVISION_NOT_FOUND'));
    });
    await suite.test('les pointeurs SQL ne peuvent désigner la révision d’un autre document', async () => {
      const other = await getContent(plan.entries.find(entry => entry.kind === 'settings')!.id);
      await assert.rejects(getPool().query('UPDATE content_documents SET draft_revision_id = $1 WHERE id = $2', [other.draftRevisionId, home.id]), (error: unknown) => (error as { code: string }).code === '23503');
    });
    await suite.test('la relance du seed conserve les modifications éditoriales', async () => {
      const before = await getContent(home.id);
      await saveContent(home.id, { ...before.content, title: 'Texte de Sara conservé' }, before.version, admin);
      await seedDocuments(plan.entries, { publish: true });
      assert.equal((await getContent(home.id)).content.title, 'Texte de Sara conservé');
    });
    const author = plan.entries.find(entry => entry.kind === 'person')!;
    let category = await createContent('category', { title: 'Catégorie de recette', slug: 'categorie-recette' }, admin);
    category = await publishContent(category.id, category.version, admin);
    const pdfId = randomUUID();
    await getPool().query('INSERT INTO media (id,storage_key,upload_key,original_filename,mime_type,size_bytes,metadata,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [pdfId, `tests/${pdfId}.pdf`, `test:${pdfId}`, 'recette.pdf', 'application/pdf', 1000, { checksum: 'test-only' }, admin.id]);
    await getPool().query('INSERT INTO audit_logs (actor_id,actor_name,action,resource_type,resource_id,title) VALUES ($1,$2,$3,$4,$5,$6)', [admin.id,admin.name,'media.upload','media',pdfId,'recette.pdf']);
    const articleInput = { title: 'Article de recette', slug: 'article-recette', excerpt: 'Extrait de recette', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte de recette.' }] }] }, authorId: author.id, categoryId: category.id, date: '2020-01-01T00:00:00.000Z', sourcePdf: { mediaId: pdfId }, allowPdfDownload: true, pdfImport: { pageCount: 1, ocrPages: 0, reviewed: false } };
    let article = await createContent('article', articleInput, admin, { id: randomUUID() });
    await suite.test('répéter la création avec le même identifiant reste idempotent', async () => {
      const same = await createContent('article', articleInput, admin, { id: article.id });
      assert.equal(same.id, article.id);
      await assert.rejects(createContent('article', { ...articleInput, title: 'Autre' }, admin, { id: article.id }), errorCode('IDEMPOTENCY_CONFLICT'));
      assert.equal((await listContent('articles')).length, 6);
    });
    await suite.test('le PDF et l’article brouillons sont privés et la relecture bloque la publication', async () => {
      assert.equal((await readSiteContent()).articles.length, 5);
      assert.equal((await readSiteContent()).articles.some(item => item.id === article.id), false);
      assert.equal(await isMediaPublished(pdfId, { download: true }), false);
      assert.equal(await mediaIsReferenced(pdfId), true);
      await assert.rejects(publishContent(article.id, article.version, admin), errorCode('PUBLICATION_INCOMPLETE'));
      const unchanged = await getContent(article.id);
      assert.equal(unchanged.version, article.version);
      const work = await dashboard(editor);
      assert.equal(work.counts.articlesDraft, 1);
      assert.equal(work.pending.find(item => item.id === article.id)?.review, 'pdf');
      assert.equal(work.counts.media, 0);
      assert(!work.recent.some(event => event.resourceId === pdfId));
      assert(!(await listHistory(editor)).some(event => event.resourceId === pdfId));
      assert((await listHistory(admin)).some(event => event.resourceId === pdfId));
    });
    await suite.test('publication du PDF autorisé, édition isolée et révocation à la dépublication', async () => {
      article = await saveContent(article.id, { ...article.content, pdfImport: { pageCount: 1, ocrPages: 0, reviewed: true } }, article.version, admin);
      article = await publishContent(article.id, article.version, admin);
      assert.equal((await readSiteContent()).articles.find(item => item.id === article.id)!.title, 'Article de recette');
      assert.equal(await isMediaPublished(pdfId, { download: true }), true);
      assert.equal((await dashboard(editor)).counts.media, 1);
      assert((await listHistory(editor)).some(event => event.resourceId === pdfId));
      article = await saveContent(article.id, { ...article.content, title: 'Article modifié non publié' }, article.version, admin);
      assert.equal((await readSiteContent()).articles.find(item => item.id === article.id)!.title, 'Article de recette');
      const work = await dashboard(editor);
      assert.equal(work.counts.articlesPublished, 6);
      assert.equal(work.counts.articlesDraft, 1);
      assert.equal(work.pending.find(item => item.id === article.id)?.status, 'published');
      article = await changePublication(article.id, article.version, admin, 'unpublish');
      assert.equal((await readSiteContent()).articles.length, 5);
      assert.equal((await readSiteContent()).articles.some(item => item.id === article.id), false);
      assert.equal(await isMediaPublished(pdfId, { download: true }), false);
      assert(!(await listHistory(editor)).some(event => event.resourceId === pdfId));
    });
    await suite.test('un PDF non autorisé reste privé même après publication de l’article', async () => {
      article = await saveContent(article.id, { ...article.content, allowPdfDownload: false }, article.version, admin);
      article = await publishContent(article.id, article.version, admin);
      assert.equal(await isMediaPublished(pdfId), false);
      assert.equal((await readSiteContent()).articles.find(item => item.id === article.id)!.sourcePdf, undefined);
    });
    await suite.test('une pièce jointe PDF ne peut obtenir une autorisation en étant aussi référencée comme image', async () => {
      const cover = { mediaId: pdfId, alt: 'Illustration de recette' };
      await assert.rejects(saveContent(article.id, { ...article.content, image: cover }, article.version, admin), errorCode('INVALID_IMAGE'));
      const body = { type: 'doc', content: [{ type: 'image', attrs: cover }] };
      await assert.rejects(saveContent(article.id, { ...article.content, body }, article.version, admin), errorCode('INVALID_IMAGE'));
      assert.equal((await getContent(article.id)).version, article.version);
    });
    await suite.test('la permission enregistrée dans la version publique prime sur un ancien drapeau média incohérent', async () => {
      const setLegacyGrant = (flag: boolean) => getPool().query('UPDATE media_references SET is_published=$1, download_allowed=$1 WHERE revision_id=$2 AND media_id=$3', [flag, article.publishedRevisionId, pdfId]);
      await setLegacyGrant(true);
      try {
        assert.equal(await isMediaPublished(pdfId, { download: true }), false);
        assert.equal((await dashboard(editor)).counts.media, 0);
        assert(!(await listHistory(editor)).some(event => event.resourceId === pdfId));
        await assert.rejects(createContent('article', { ...articleInput, slug: 'rattachement-interdit' }, editor), errorCode('PRIVATE_MEDIA'));
      } finally { await setLegacyGrant(false); }
    });
    await suite.test('les liens utilisés, slugs uniques et médias historiques sont protégés', async () => {
      const person = await getContent(author.id);
      await assert.rejects(changePublication(person.id, person.version, admin, 'archive'), errorCode('CONTENT_IN_USE'));
      await assert.rejects(createContent('article', articleInput, admin), errorCode('DUPLICATE_SLUG'));
      await assert.rejects(getPool().query('DELETE FROM media WHERE id = $1', [pdfId]), (error: unknown) => (error as { code: string }).code === '23503');
    });
    await suite.test('les références inexistantes et les médias privés d’autrui sont refusés', async () => {
      await assert.rejects(createContent('article', { ...articleInput, slug: 'mauvais-auteur', authorId: randomUUID() }, admin), errorCode('MISSING_REFERENCE'));
      await assert.rejects(createContent('article', { ...articleInput, slug: 'media-prive' }, editor), errorCode('PRIVATE_MEDIA'));
    });
    await suite.test('les métriques du tableau de bord correspondent aux contenus persistés', async () => {
      const result = await dashboard(admin);
      assert.equal(result.counts.pages, 11);
      assert.equal(result.counts.articlesPublished, 6);
      assert.equal(result.counts.media, 1);
      assert(result.recent.length > 0);
      assert(result.recentPublications.length > 0);
      assert.equal(result.shortcuts.home, home.id);
      assert(!result.pending.some(item => item.id === article.id));
    });
    await suite.test('le travail à reprendre respecte le rôle et écarte les archives et les révisions identiques', async () => {
      const settings = await getContent(plan.entries.find(entry => entry.kind === 'settings')!.id);
      await saveContent(settings.id, { ...settings.content, contactText: 'Informations à relire' }, settings.version, admin);
      const adminDashboard = await dashboard(admin);
      assert(adminDashboard.pending.some(item => item.id === settings.id));
      assert(adminDashboard.recent.some(event => event.resourceType === 'settings'));
      const editorDashboard = await dashboard(editor);
      assert(!editorDashboard.pending.some(item => item.id === settings.id));
      assert(!editorDashboard.recent.some(event => event.resourceType === 'settings'));
      assert(!(await listHistory(editor)).some(event => event.resourceType === 'settings'));
      assert((await listHistory(admin)).some(event => event.resourceType === 'settings'));
      article = await saveContent(article.id, article.content, article.version, admin);
      assert(!(await dashboard(editor)).pending.some(item => item.id === article.id));
      const abandoned = await createContent('statistic', { ...plan.entries.find(entry => entry.kind === 'statistic')!.content, verified: false }, admin);
      assert.equal((await dashboard(editor)).pending.find(item => item.id === abandoned.id)?.review, 'source');
      await changePublication(abandoned.id, abandoned.version, admin, 'archive');
      assert(!(await dashboard(editor)).pending.some(item => item.id === abandoned.id));
      const oldPdf = await createContent('article', { ...articleInput, slug: 'ancien-pdf', pdfImport: undefined }, admin);
      assert.equal((await dashboard(editor)).pending.find(item => item.id === oldPdf.id)?.review, 'pdf');
    });
  } finally {
    await closeDatabase();
    process.env.DATABASE_URL = originalUrl;
    await getPool().query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
    await closeDatabase();
  }
});
