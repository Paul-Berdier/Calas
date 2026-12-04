// Isolated browser checks: actual React screens, mocked APIs, no database or external messages.
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { stressConferencePreset } from '../apps/web/src/lib/conferences.ts';

const output = resolve('artifacts/conferences-admin-ui'); await mkdir(output, { recursive: true });
const bundle = await build({ stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{Conferences}from'./Conferences';import Presentation from'./ConferencePresentation';import'./admin.css';const params=new URLSearchParams(location.search);createRoot(document.getElementById('root')).render(params.has('presentation')?<Presentation sessionId="11111111-1111-4111-8111-111111111111"/>:<Conferences onDirtyChange={value=>{window.__dirty=value;}}/>);`, resolveDir: resolve('apps/web/src/admin'), loader: 'tsx' }, bundle: true, write: false, outfile: 'ui.js', format: 'esm', platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' } });
const assets = Object.fromEntries(bundle.outputFiles.map(file => ['/' + basename(file.path), file.text]));
const brand = await readFile(resolve('apps/web/public/brand/wordmark.svg'));
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/brand/wordmark.svg') { res.setHeader('content-type', 'image/svg+xml'); res.end(brand); return; }
  if (assets[url.pathname]) { res.setHeader('content-type', url.pathname.endsWith('css') ? 'text/css' : 'text/javascript'); res.end(assets[url.pathname]); return; }
  res.setHeader('content-type', 'text/html;charset=utf-8');
  const wrapper = url.searchParams.has('presentation') ? 'div' : 'main';
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Conférences — recette isolée</title><link rel="stylesheet" href="/ui.css"></head><body style="margin:0"><${wrapper} ${url.searchParams.has('presentation') ? '' : 'class="admin-shell" style="display:block;padding:24px"'}><div id="root"></div></${wrapper}><script type="module" src="/ui.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ reducedMotion: 'reduce' }), page = await context.newPage();
const errors = [], checks = [], commands = [], writes = [];
page.on('pageerror', error => errors.push(error.message));
const preset = stressConferencePreset(), now = new Date().toISOString();
let template = { ...preset, id: '22222222-2222-4222-8222-222222222222', version: 0, archived: false, createdAt: now, updatedAt: now };
let session = { id: '11111111-1111-4111-8111-111111111111', templateId: template.id, title: 'Répétition de recette', code: 'ABCD2345EFGH', rehearsal: true, version: 0, status: 'waiting', activeQuestionId: null, resultsVisible: false, questions: preset.questions, createdAt: now, expiresAt: new Date(Date.now() + 86400000).toISOString() };
let sessions = [], connectionFailure = false, responseCount = 8, delayNextDetail = false, rejectNextSessionMutation = false, delayNextMutation = false;
const sessionReads = [];
const detail = () => ({ session, generatedAt: new Date().toISOString(), results: session.questions.map(question => ({ questionId: question.id, responses: responseCount, suppressed: !session.rehearsal && responseCount < 5, options: question.options.map((option, index) => ({ id: option.id, label: option.label, count: !session.rehearsal && responseCount < 5 ? null : index === 0 ? responseCount : 0, percentage: !session.rehearsal && responseCount < 5 ? null : index === 0 ? 100 : 0 })) })) });
await context.route('**/api/admin/conferences/**', async route => {
  const req = route.request(), url = new URL(req.url()), path = url.pathname.replace('/api/admin/conferences/', ''), method = req.method();
  const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (method === 'GET' && path === 'templates/') return send({ items: [template], total: 1, offset: 0, limit: 12 });
  if (method === 'GET' && path === 'sessions/') {
    sessionReads.push(url.search);
    const q=(url.searchParams.get('q')??'').toLocaleLowerCase('fr-FR'), mode=url.searchParams.get('rehearsal'), offset=Number(url.searchParams.get('offset')??0);
    const filtered=sessions.filter(value=>value.title.toLocaleLowerCase('fr-FR').includes(q)&&(mode===null||value.rehearsal===(mode==='true')));
    return send({items:filtered.slice(offset,offset+12),total:filtered.length,offset,limit:12});
  }
  if (method === 'GET' && path === `sessions/${session.id}/`) {
    if (delayNextDetail) { delayNextDetail = false; const previous = detail(); await new Promise(resolve => setTimeout(resolve, 13000)); return send(previous).catch(() => {}); }
    return connectionFailure ? send({ error: { message: 'Connexion de recette interrompue.' } }, 503) : send(detail());
  }
  if (method === 'GET' && path.endsWith('/export/')) return route.fulfill({ status: 200, contentType: 'text/csv', body: 'question,reponses\nrecette,8\n' });
  const body = req.postDataJSON(); writes.push({ path, method, body });
  if ((method === 'PATCH' && path.startsWith('sessions/')) || path === 'sessions/delete-tests/') {
    if(delayNextMutation){delayNextMutation=false;await new Promise(resolve=>setTimeout(resolve,300));}
    if(rejectNextSessionMutation){rejectNextSessionMutation=false;return send({error:{message:'Une autre personne a modifié la session. Actualisez la liste.'}},409);}
    if(method==='PATCH'){
      const current=sessions.find(value=>path===`sessions/${value.id}/`);
      if(!current||current.version!==body.version)return send({error:{message:'Version périmée.'}},409);
      const renamed={...current,title:body.title,version:current.version+1};sessions=sessions.map(value=>value.id===current.id?renamed:value);if(session.id===current.id)session=renamed;
      return send(renamed);
    }
    assert.equal(body.confirmed,true);
    for(const item of body.items){const current=sessions.find(value=>value.id===item.id);assert(current);assert.equal(current.version,item.version);assert(current.rehearsal&&(current.status==='ended'||Date.parse(current.expiresAt)<=Date.now()));}
    sessions=sessions.filter(value=>!body.items.some(item=>item.id===value.id));return send({deleted:body.items.length});
  }
  if (method === 'POST' && path === 'templates/') { template = { ...template, ...body, version: 0 }; return send(template, 201); }
  if (method === 'PATCH' && path.startsWith('templates/')) { template = { ...template, ...body, version: template.version + 1 }; return send(template); }
  if (method === 'POST' && path === 'sessions/') { session = { ...session, title: body.title, rehearsal: body.rehearsal, questions: template.questions }; sessions = [session]; return send(session, 201); }
  if (method === 'POST' && path.endsWith('/control/')) {
    commands.push(body);
    if (body.version !== session.version) return send({ error: { message: 'Une autre personne a modifié la session.' } }, 409);
    session = { ...session, version: session.version + 1 };
    if (body.action === 'open') session = { ...session, activeQuestionId: body.questionId, status: 'open', resultsVisible: false };
    if (body.action === 'close') session.status = 'closed';
    if (body.action === 'reveal') { session.resultsVisible = true; session.status = 'closed'; session.revealedQuestionIds = [...new Set([...(session.revealedQuestionIds??[]),session.activeQuestionId])]; }
    if (body.action === 'hide') session.resultsVisible = false;
    if (body.action === 'navigate') {const slide=session.slides.find(value=>value.id===body.slideId);session.activeSlideId=slide.id;session.activeQuestionId=slide.kind==='question'?slide.questionId:null;session.status='waiting';session.resultsVisible=false;}
    if (body.action === 'end') { session.status = 'ended'; session.resultsVisible = false; }
    return send(detail());
  }
  return send({ error: { message: `Unexpected request ${method} ${path}` } }, 404);
});
async function visual(label, target = page) {
  const violations = (await new AxeBuilder({ page: target }).analyze()).violations;
  assert.equal(violations.length, 0, JSON.stringify(violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => node.target) }))));
  assert.equal(await target.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'Horizontal overflow');
  await target.screenshot({ path: resolve(output, `${label}.png`), fullPage: true }); checks.push(label);
}
try {
  // The familiar questionnaire action must not strand a new question outside an existing deck.
  const originalTemplate=structuredClone(template);
  await page.setViewportSize({width:1280,height:900});await page.goto(origin);
  await page.getByRole('button',{name:'Nouvelle conférence',exact:true}).click();
  await page.getByRole('textbox',{name:'Titre de la conférence',exact:true}).fill('Nouvelle présentation de recette');
  await page.getByRole('button',{name:'Ajouter une question',exact:true}).click();
  await page.getByRole('textbox',{name:'Texte de la question 1',exact:true}).fill('Quelle proposition choisissez-vous ?');
  await page.getByRole('textbox',{name:'Réponse 1 · question 1',exact:true}).fill('Première proposition');
  await page.getByRole('textbox',{name:'Réponse 2 · question 1',exact:true}).fill('Deuxième proposition');
  await expect(page.getByRole('navigation',{name:'Diapositives de la présentation'}).getByRole('button')).toHaveCount(2);
  await page.getByRole('button',{name:'Enregistrer la conférence',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Conférence enregistrée'})).toBeVisible();
  assert.equal(template.slides.length,2);assert.equal(template.slides[1].kind,'question');assert.equal(template.slides[1].questionId,template.questions[0].id);
  checks.push('adding-question-to-existing-deck-also-inserts-its-slide');
  // Old question-only sessions retain their existing flow without implicit slides.
  template={...structuredClone(originalTemplate),slides:[],questions:[structuredClone(preset.questions[0])]};
  await page.goto(origin);await page.getByRole('button',{name:'Modifier',exact:true}).click();
  await page.getByRole('button',{name:'Ajouter une question',exact:true}).click();
  await page.getByRole('textbox',{name:'Texte de la question 2',exact:true}).fill('Un autre choix sans présentation ?');
  await page.getByRole('textbox',{name:'Réponse 1 · question 2',exact:true}).fill('Oui');await page.getByRole('textbox',{name:'Réponse 2 · question 2',exact:true}).fill('Non');
  await expect(page.getByRole('navigation',{name:'Diapositives de la présentation'})).toHaveCount(0);
  await expect(page.getByRole('status',{name:'Questions non placées'})).toHaveCount(0);
  await page.getByRole('button',{name:'Enregistrer la conférence',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Conférence enregistrée'})).toBeVisible();
  assert.equal(template.questions.length,2);assert.deepEqual(template.slides,[]);checks.push('adding-question-preserves-legacy-question-only-mode');
  const bankQuestions=structuredClone(preset.questions.slice(0,2));
  const bankSlides=[{id:'33333333-3333-4333-8333-333333333333',kind:'title',title:'Introduction',body:'Bienvenue',notes:''},{id:'44444444-4444-4444-8444-444444444444',kind:'question',title:'Question 1',notes:'',questionId:bankQuestions[0].id}];
  for(const width of [1280,390]){
    template={...structuredClone(originalTemplate),questions:structuredClone(bankQuestions),slides:structuredClone(bankSlides)};
    await page.setViewportSize({width,height:900});await page.goto(origin);await page.getByRole('button',{name:'Créer une session',exact:true}).click();
    const dialog=page.getByRole('dialog'),notice=dialog.getByRole('status',{name:'Questions non placées'});
    await expect(notice).toBeVisible();await expect(notice).toContainText(bankQuestions[1].title);await expect(notice).toContainText('ne sera pas posée');
    await expect(dialog.getByRole('button',{name:'Créer la répétition',exact:true})).toBeEnabled();await visual(`unplaced-question-before-session-${width}`);
    await dialog.getByRole('button',{name:'Placer les questions dans la présentation',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('status',{name:'Questions non placées'})).toBeVisible();
    await page.getByRole('button',{name:'Insérer la question 2',exact:true}).click();await expect(page.getByRole('status',{name:'Questions non placées'})).toHaveCount(0);
    await page.getByRole('button',{name:'Enregistrer la conférence',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Conférence enregistrée'})).toBeVisible();
    assert.deepEqual(template.questions,bankQuestions);assert.equal(template.slides.length,3);assert.equal(template.slides[2].questionId,bankQuestions[1].id);
    checks.push(`existing-question-bank-warned-and-placed-without-data-loss-${width}`);
  }
  template={...structuredClone(originalTemplate),questions:[structuredClone(preset.questions[0])],slides:[...structuredClone(bankSlides),...Array.from({length:78},(_,index)=>({id:crypto.randomUUID(),kind:'text',title:`Repère ${index+1}`,body:'Contenu court',notes:''}))]};
  await page.goto(origin);await page.getByRole('button',{name:'Modifier',exact:true}).click();
  await expect(page.getByRole('button',{name:'Ajouter une question',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Créer une nouvelle question avec sa diapositive',exact:true})).toBeDisabled();
  await expect(page.getByText('La limite de 80 diapositives est atteinte',{exact:false})).toBeVisible();checks.push('question-auto-insertion-respects-eighty-slide-limit');
  template=structuredClone(originalTemplate);
  // A freshly created session can start with a question slide before it has an active vote.
  const originalSession=structuredClone(session),openingSlide={id:crypto.randomUUID(),kind:'question',title:'Question initiale',notes:'',questionId:session.questions[0].id};
  session={...session,slides:[openingSlide],activeSlideId:openingSlide.id,activeQuestionId:null,status:'waiting',revealedQuestionIds:[]};sessions=[session];
  await page.goto(origin);await page.getByRole('button',{name:'Sessions et bilans',exact:true}).click();await page.getByRole('button',{name:'Ouvrir la session et son bilan',exact:true}).click();
  const openingPanel=page.getByRole('region',{name:'Question en cours',exact:true});
  await expect(openingPanel.getByRole('button',{name:'Révéler les résultats à l’écran',exact:true})).toBeDisabled();
  await expect(openingPanel.getByRole('button',{name:'Fermer le vote',exact:true})).toBeDisabled();
  await openingPanel.getByRole('button',{name:'Ouvrir le vote',exact:true}).click();
  await expect(openingPanel.getByRole('button',{name:'Révéler les résultats à l’écran',exact:true})).toBeEnabled();
  assert.equal(session.activeQuestionId,openingSlide.questionId);checks.push('initial-question-slide-opens-before-reveal-is-available');
  session=originalSession;sessions=[];
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await page.goto(origin);
    await expect(page.getByRole('heading', { name: preset.title, exact: true })).toBeVisible(); await visual(`templates-${width}`);
    await page.getByRole('button', { name: 'Préparer « Stress et émotions »', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Texte de la question 5', exact: true })).toBeVisible();
    assert.equal(await page.getByRole('textbox', { name: 'Texte de la question 1', exact: true }).inputValue(), preset.questions[0].title);
    assert.equal(await page.getByText('Ce choix exclut les autres (ex. « Aucun »)').count(), 10);
    await visual(`editor-${width}`);
    await page.getByRole('button', { name: 'Enregistrer la conférence', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Conférence enregistrée' })).toBeVisible();
    await page.getByRole('button', { name: 'Créer une session', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('textbox',{name:'Nom de la session',exact:true})).toHaveValue('');
    const createWrites=writes.filter(value=>value.method==='POST'&&value.path==='sessions/').length;
    await page.getByRole('button',{name:'Créer la répétition',exact:true}).click();
    assert.equal(writes.filter(value=>value.method==='POST'&&value.path==='sessions/').length,createWrites,'Empty session name must not create a session');
    await page.getByRole('textbox',{name:'Nom de la session',exact:true}).fill(`Répétition avec nom explicite ${width}`);
    await visual(`create-session-${width}`);
    await page.getByRole('button', { name: 'Créer la répétition', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Inviter le public' })).toBeVisible();
    assert.equal(session.title,`Répétition avec nom explicite ${width}`);checks.push(`session-requires-explicit-name-${width}`);
    await expect(page.getByAltText(`QR code pour participer à la session ${session.code}`)).toBeVisible();
    const projectionLink = page.getByRole('link', { name: 'Ouvrir l’écran des résultats' });
    assert.equal(await projectionLink.evaluate(element => getComputedStyle(element).color), 'rgb(255, 255, 255)');
    assert.equal(await projectionLink.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(20, 33, 58)');
    await page.getByRole('link', { name: 'Aller à la question 5', exact: true }).click();
    await expect(page.locator(`#conference-question-${session.questions[4].id}`)).toBeFocused();
    await page.getByRole('link', { name: 'Aller à la question 1', exact: true }).click();
    await expect(page.locator(`#conference-question-${session.questions[0].id}`)).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, 0));
    checks.push(`projection-link-readable-and-question-shortcuts-${width}`);
    await visual(`control-${width}`);
    await page.getByRole('button', { name: 'Ouvrir le vote', exact: true }).first().click();
    await page.getByRole('button', { name: 'Révéler les résultats à l’écran', exact: true }).click();
    await expect(page.getByText('Les résultats sont visibles dans la fenêtre de présentation.', { exact: true })).toBeVisible();
    await page.goto(origin + '?presentation=1');
    await expect(page.getByRole('heading', { name: session.questions[0].title })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible(); await visual(`projection-${width}`);
    if (width === 1440) {
      await page.setViewportSize({ width: 1280, height: 720 });
      await visual('projection-1280-720');
      assert.equal(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1), false, 'Projection must fit a 720px-high presentation screen');
      await page.setViewportSize({ width, height: 1000 });
      delayNextDetail = true;
      await expect(page.getByRole('heading', { name: 'Connexion interrompue' })).toBeVisible({ timeout: 18000 });
      assert.equal(await page.locator('.conference-bar-track').count(), 0);
      await page.getByRole('button', { name: 'Réessayer maintenant' }).click();
      await expect(page.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible();
      checks.push('timeout-hides-stale-results-and-recovers');
    }
    session = { ...session, resultsVisible: false, version: session.version + 1 };
    await expect(page.getByRole('list', { name: 'Répartition des réponses' })).toHaveCount(0, { timeout: 6000 });
    assert.equal(await page.locator('.conference-bar-track').count(), 0);
    checks.push(`hidden-results-absent-from-dom-${width}`);
    session = { ...session, resultsVisible: true, rehearsal: false, version: session.version + 1 }; responseCount = 3;
    await expect(page.getByText(/Répartition masquée/)).toBeVisible({ timeout: 6000 }); await visual(`suppressed-projection-${width}`);
    assert.equal(await page.locator('.conference-bar-track').count(), 0);
    connectionFailure = true;
    await expect(page.getByRole('heading', { name: 'Connexion interrompue' })).toBeVisible({ timeout: 7000 });
    await expect(page.getByText(/réponse enregistrée/)).toHaveCount(0); await visual(`disconnected-projection-${width}`);
    connectionFailure = false; await page.getByRole('button', { name: 'Réessayer maintenant' }).click();
    await expect(page.getByRole('heading', { name: session.questions[0].title })).toBeVisible();
    responseCount = 8; session = { ...session, rehearsal: true, status: 'waiting', activeQuestionId: null, resultsVisible: false, revealedQuestionIds:[], version: session.version + 1 };
  }
  // Slide sessions keep the voting controls next to the active slide, not in every historical result card.
  const controlSlides=[{id:'33333333-3333-4333-8333-333333333333',kind:'title',title:'Accueil',body:'Bienvenue',notes:'NOTE PRIVÉE'}, {id:'44444444-4444-4444-8444-444444444444',kind:'question',title:'Question',questionId:session.questions[0].id,notes:'NOTE PRIVÉE'}, {id:'55555555-5555-4555-8555-555555555555',kind:'text',title:'Échange',body:'Échange collectif',notes:''}];
  for(const width of [1280,390]){
    session={...session,slides:controlSlides,activeSlideId:controlSlides[0].id,activeQuestionId:null,status:'waiting',resultsVisible:false,revealedQuestionIds:[],expiresAt:new Date(Date.now()+86400000).toISOString(),version:session.version+1};sessions=[session];
    await page.setViewportSize({width,height:720});await page.goto(origin);await page.getByRole('button',{name:'Sessions et bilans',exact:true}).click();await page.getByRole('button',{name:'Ouvrir la session et son bilan',exact:true}).click();
    const panel=page.getByRole('region',{name:'Question en cours',exact:true});await expect(panel).toHaveCount(0);
    await page.getByRole('button',{name:'Diapositive suivante',exact:true}).click();await expect(panel).toBeVisible();
    assert(await panel.evaluate(element=>!!(element.compareDocumentPosition(document.querySelector('.conference-slide-preview'))&Node.DOCUMENT_POSITION_FOLLOWING)));
    await expect(page.getByRole('button',{name:'Ouvrir le vote',exact:true})).toHaveCount(1);
    await panel.getByRole('button',{name:'Ouvrir le vote',exact:true}).click();await expect(panel.getByText('Vote ouvert : le public peut répondre.',{exact:false})).toBeVisible();
    await expect(page.getByRole('button',{name:'Fermer le vote et avancer',exact:true})).toBeEnabled();
    await panel.getByRole('button',{name:'Fermer le vote',exact:true}).click();await expect(panel.getByRole('button',{name:'Rouvrir le vote',exact:true})).toBeEnabled();
    await panel.getByRole('button',{name:'Révéler les résultats à l’écran',exact:true}).click();await expect(panel.getByRole('button',{name:'Vote terminé',exact:true})).toBeDisabled();
    await panel.getByRole('button',{name:'Masquer les résultats à l’écran',exact:true}).click();await expect(panel.getByRole('button',{name:'Vote terminé',exact:true})).toBeDisabled();
    await panel.scrollIntoViewIfNeeded();await visual(`current-question-${width}`);
    connectionFailure=true;await page.getByRole('button',{name:'Actualiser la session',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'Connexion de recette interrompue'})).toBeVisible();await expect(panel.getByRole('button',{name:'Révéler les résultats à l’écran',exact:true})).toBeDisabled();await expect(panel.locator('.conference-current-count strong')).toHaveText('—');
    connectionFailure=false;await page.getByRole('button',{name:'Réessayer maintenant',exact:true}).click();await expect(panel.getByRole('button',{name:'Révéler les résultats à l’écran',exact:true})).toBeEnabled();
    session={...session,version:session.version+1};const unchangedStatus=session.status;
    await panel.getByRole('button',{name:'Révéler les résultats à l’écran',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'Une autre personne a modifié la session'})).toBeVisible();assert.equal(session.status,unchangedStatus);assert.equal(session.resultsVisible,false);
    await page.getByRole('button',{name:'Diapositive suivante',exact:true}).click();await expect(panel).toHaveCount(0);
    checks.push(`compact-vote-guards-conflict-and-recovery-${width}`);
  }
  // A click opens exactly one separate presentation window; blocked popups offer an ordinary link.
  await context.route('**/admin/conferences/*/present/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="fr"><title>Projection de recette</title><body>Projection</body></html>'}));
  await page.setViewportSize({width:1280,height:720});
  const popupPromise=context.waitForEvent('page');await page.getByRole('link',{name:'Ouvrir la présentation',exact:true}).click();const popup=await popupPromise;await popup.waitForLoadState();assert.equal(await popup.evaluate(()=>window.opener),null);assert.equal(context.pages().length,2);assert.equal(await popup.evaluate(()=>document.referrer),'');await popup.close();
  await page.evaluate(()=>{window.__openCalls=0;window.__originalOpen=window.open;window.open=()=>{window.__openCalls++;return null;};});
  await page.getByRole('link',{name:'Ouvrir la présentation',exact:true}).click();assert.equal(context.pages().length,1);assert.equal(await page.evaluate(()=>window.__openCalls),1);
  const fallback=page.getByRole('link',{name:'ouvrir la présentation dans un onglet',exact:true});await expect(fallback).toBeVisible();await expect(fallback).toHaveAttribute('rel','noopener noreferrer');
  const fallbackPromise=context.waitForEvent('page');await fallback.click();const fallbackPage=await fallbackPromise;await fallbackPage.waitForLoadState();assert.equal(await fallbackPage.evaluate(()=>window.opener),null);await fallbackPage.close();await page.evaluate(()=>{window.open=window.__originalOpen;});checks.push('separate-window-noopener-noreferrer-and-blocked-popup-fallback');
  const makeListedSession=(title,patch={})=>({...structuredClone(session),id:crypto.randomUUID(),title,code:crypto.randomUUID().slice(0,12).toUpperCase(),version:7,status:'ended',rehearsal:true,...patch});
  const goToSessions=async()=>{await page.goto(origin);await page.getByRole('button',{name:'Sessions et bilans',exact:true}).click();};
  const sessionCard=title=>page.getByRole('article',{name:title,exact:true});
  for(const width of [1280,390]){
    const ended=makeListedSession('Test terminé — équipe A'),expired=makeListedSession('Test expiré — équipe B',{status:'waiting',expiresAt:new Date(Date.now()-60000).toISOString()}),real=makeListedSession('Intervention réelle — équipe C',{rehearsal:false}),active=makeListedSession('Test actif — équipe D',{status:'waiting',expiresAt:new Date(Date.now()+86400000).toISOString()}),renameTarget=makeListedSession('Test à renommer — équipe E');
    sessions=[ended,expired,real,active,renameTarget];await page.setViewportSize({width,height:900});await goToSessions();
    await expect(sessionCard(expired.title)).toContainText('Expirée');
    for(const protectedSession of [real,active]){
      await expect(sessionCard(protectedSession.title).getByRole('checkbox')).toHaveCount(0);
      await expect(sessionCard(protectedSession.title).getByRole('button',{name:'Supprimer ce test',exact:true})).toHaveCount(0);
    }
    await visual(`session-management-${width}`);
    // Renaming is the only mutable metadata; a title remains visible to participants.
    await sessionCard(renameTarget.title).getByRole('button',{name:'Renommer',exact:true}).click();
    await expect(page.getByRole('dialog')).toContainText('téléphones');
    const newTitle=`Test renommé — équipe E — ${width}`;
    await page.getByRole('textbox',{name:'Nouveau nom de la session',exact:true}).fill(newTitle);await visual(`rename-session-${width}`);
    const beforeRename=structuredClone(renameTarget);await page.getByRole('button',{name:'Enregistrer le nom',exact:true}).click();
    await expect(sessionCard(newTitle)).toBeVisible();const saved=sessions.find(value=>value.id===renameTarget.id);
    assert.deepEqual(saved,{...beforeRename,title:newTitle,version:beforeRename.version+1});
    assert.deepEqual(writes.at(-1),{path:`sessions/${renameTarget.id}/`,method:'PATCH',body:{version:beforeRename.version,title:newTitle}});
    // A stale version refreshes the list and never retries the mutation.
    await sessionCard(newTitle).getByRole('button',{name:'Renommer',exact:true}).click();await page.getByRole('textbox',{name:'Nouveau nom de la session',exact:true}).fill('Nom refusé pour conflit');
    rejectNextSessionMutation=true;const renameCount=writes.length;
    await page.getByRole('button',{name:'Enregistrer le nom',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Une autre personne');await expect(sessionCard(newTitle)).toBeVisible();assert.equal(writes.length,renameCount+1);assert.equal(sessions.find(value=>value.id===renameTarget.id).title,newTitle);
    checks.push(`rename-preserves-session-and-conflict-refreshes-without-retry-${width}`);
    await sessionCard(ended.title).getByRole('checkbox').check();await sessionCard(expired.title).getByRole('checkbox').check();
    await page.getByRole('button',{name:'Supprimer les tests sélectionnés (2)',exact:true}).click();
    const deleteDialog=page.getByRole('dialog');await expect(deleteDialog).toContainText('irréversible');await expect(deleteDialog).toContainText(ended.title);await expect(deleteDialog).toContainText(expired.title);await expect(deleteDialog).not.toContainText(real.title);
    await visual(`delete-tests-confirmation-${width}`);
    const deleteCount=writes.filter(value=>value.path==='sessions/delete-tests/').length;
    await deleteDialog.getByRole('button',{name:'Annuler',exact:true}).click();assert.equal(writes.filter(value=>value.path==='sessions/delete-tests/').length,deleteCount);assert.equal(sessions.length,5);
    await page.getByRole('button',{name:'Supprimer les tests sélectionnés (2)',exact:true}).click();delayNextMutation=true;
    await page.getByRole('button',{name:'Supprimer définitivement 2 tests',exact:true}).evaluate(button=>{button.click();button.click();});
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('status').filter({hasText:'2 répétitions de test supprimées'})).toBeVisible();
    assert.equal(writes.filter(value=>value.path==='sessions/delete-tests/').length,deleteCount+1);assert.deepEqual(writes.at(-1).body,{items:[{id:ended.id,version:ended.version},{id:expired.id,version:expired.version}],confirmed:true});
    assert.deepEqual(sessions.map(value=>value.id),[real.id,active.id,renameTarget.id]);
    await expect(sessionCard(ended.title)).toHaveCount(0);await expect(sessionCard(real.title)).toBeVisible();
    checks.push(`delete-only-ended-or-expired-rehearsals-explicit-confirmation-single-request-${width}`);
    // Per-card deletion uses the same confirmation, and stale selections are discarded.
    await sessionCard(newTitle).getByRole('checkbox').check();await sessionCard(newTitle).getByRole('button',{name:'Supprimer ce test',exact:true}).click();
    rejectNextSessionMutation=true;const conflictDeletes=writes.length;await page.getByRole('button',{name:'Supprimer définitivement 1 test',exact:true}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('alert')).toContainText('Une autre personne');await expect(sessionCard(newTitle).getByRole('checkbox')).not.toBeChecked();assert.equal(writes.length,conflictDeletes+1);assert.equal(sessions.length,3);
    checks.push(`single-test-delete-conflict-clears-selection-and-refreshes-${width}`);
    // Search and mode are server parameters, and survive a visit to the control room.
    session=active;
    await page.getByRole('combobox',{name:'Type de sessions',exact:true}).selectOption('real');await expect(page.getByRole('article')).toHaveCount(1);await expect(sessionCard(real.title)).toBeVisible();
    await page.getByRole('combobox',{name:'Type de sessions',exact:true}).selectOption('rehearsal');await page.getByRole('searchbox',{name:'Rechercher une session',exact:true}).fill('équipe D');
    await expect(page.getByRole('article')).toHaveCount(1);await sessionCard(active.title).getByRole('button',{name:'Ouvrir la session et son bilan',exact:true}).click();
    await expect(page.getByRole('heading',{name:active.title,exact:true})).toBeVisible();await page.getByRole('button',{name:'Toutes les sessions',exact:true}).click();
    await expect(page.getByRole('searchbox',{name:'Rechercher une session',exact:true})).toHaveValue('équipe D');await expect(page.getByRole('combobox',{name:'Type de sessions',exact:true})).toHaveValue('rehearsal');await expect(sessionCard(active.title)).toBeVisible();await expect(page.getByRole('article')).toHaveCount(1);
    assert(sessionReads.some(value=>value.includes('q=%C3%A9quipe%20D')&&value.includes('rehearsal=true')));assert(sessionReads.some(value=>value.includes('rehearsal=false')));
    checks.push(`session-search-mode-filter-retained-after-control-room-${width}`);
  }
  // Selection is page-local; removing the last page returns to the preceding valid page.
  sessions=Array.from({length:18},(_,index)=>makeListedSession(`Répétition paginée ${String(index+1).padStart(2,'0')}`));
  await page.setViewportSize({width:1280,height:900});await goToSessions();await expect(page.getByRole('article')).toHaveCount(12);
  await sessionCard('Répétition paginée 01').getByRole('checkbox').check();
  const pagination=page.getByRole('navigation',{name:'Pagination des sessions',exact:true});await pagination.getByRole('button',{name:'Suivants',exact:true}).click();await expect(page.getByRole('article')).toHaveCount(6);
  await expect(page.getByRole('button',{name:'Supprimer les tests sélectionnés (0)',exact:true})).toBeDisabled();await expect(pagination).toContainText('13–18 sur 18');
  await page.getByRole('searchbox',{name:'Rechercher une session',exact:true}).fill('paginée 18');await expect(page.getByRole('article')).toHaveCount(1);await expect(sessionCard('Répétition paginée 18')).toBeVisible();await expect(pagination).toContainText('1–1 sur 1');
  await page.getByRole('searchbox',{name:'Rechercher une session',exact:true}).fill('');await expect(page.getByRole('article')).toHaveCount(12);await pagination.getByRole('button',{name:'Suivants',exact:true}).click();await expect(page.getByRole('article')).toHaveCount(6);
  await page.getByRole('checkbox',{name:'Sélectionner les tests supprimables de cette page (6)',exact:true}).check();await page.getByRole('button',{name:'Supprimer les tests sélectionnés (6)',exact:true}).click();
  await expect(page.getByRole('dialog').getByRole('listitem')).toHaveCount(6);await page.getByRole('button',{name:'Supprimer définitivement 6 tests',exact:true}).click();
  await expect(page.getByRole('article')).toHaveCount(12);await expect(pagination).toContainText('1–12 sur 12');await expect(pagination.getByRole('button',{name:'Précédents',exact:true})).toBeDisabled();assert.equal(sessions.length,12);
  await expect(page.getByRole('button',{name:'Supprimer les tests sélectionnés (0)',exact:true})).toBeDisabled();
  checks.push('server-pagination-search-beyond-first-page-selection-scoping-and-last-page-correction');
  assert.equal(errors.length, 0, errors.join('\n'));
  assert(writes.every(value => !value.path.includes('outreach')));
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ status: 'passed', checkedAt: new Date().toISOString(), checks, commandCount: commands.length, pageErrors: errors, realEmailSent: false, productionWrites: false }, null, 2));
  process.stdout.write(JSON.stringify({ status: 'passed', checks: checks.length, report: resolve(output, 'report.json') }) + '\n');
} catch (error) { process.stderr.write(JSON.stringify({ pageErrors: errors }) + '\n'); throw error; } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
