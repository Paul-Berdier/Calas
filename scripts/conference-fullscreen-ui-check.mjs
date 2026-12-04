// Real React components and native Chromium Fullscreen API; synthetic API state only.
// No production, database, SMTP, private credentials, or fullscreen API replacement.
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:http';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { stressConferencePreset } from '../apps/web/src/lib/conferences.ts';

const output = resolve('artifacts/conference-fullscreen-ui');
await mkdir(output, { recursive: true });
const bundle = await build({
  stdin: { contents: `import React from 'react';import{createRoot}from'react-dom/client';import{Conferences}from'./Conferences';import Presentation from'./ConferencePresentation';import{ConferenceParticipant}from'../components/conferences/ConferenceParticipant';import'./admin.css';const view=new URLSearchParams(location.search).get('view');createRoot(document.getElementById('root')).render(view==='regie'?<Conferences/>:view==='mobile'?<ConferenceParticipant code='ABCD2345EFGH'/>:<Presentation sessionId='11111111-1111-4111-8111-111111111111'/>);`, resolveDir: resolve('apps/web/src/admin'), loader: 'tsx' },
  bundle: true, write: false, outfile: 'ui.js', format: 'esm', platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
});
const assets = Object.fromEntries(bundle.outputFiles.map(file => ['/' + basename(file.path), file.text]));
const logo = await readFile(resolve('apps/web/public/brand/wordmark.svg'));
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/brand/wordmark.svg') { res.setHeader('content-type', 'image/svg+xml'); res.end(logo); return; }
  if (assets[url.pathname]) { res.setHeader('content-type', url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript'); res.end(assets[url.pathname]); return; }
  const view = url.searchParams.get('view'), mobile = view === 'mobile';
  res.setHeader('content-type', 'text/html;charset=utf-8');
  res.end(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Recette plein écran — conférence</title><link rel="stylesheet" href="/ui.css"></head><body style="margin:0"${mobile ? ' class="cp-page"' : ''}><div${view === 'regie' ? ' class="admin-shell" style="display:block;padding:24px"' : mobile ? ' class="cp-main"' : ''}><div id="root"></div></div><script type="module" src="/ui.js"></script></body></html>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, screen: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
const checks = [], commands = [], errors = [], externalRequests = [], fullscreenEvents = [];
const preset = stressConferencePreset();
for (const slide of preset.slides) slide.notes = 'NOTE PRIVÉE : ce texte ne doit jamais être projeté.';
const template = { ...preset, id: '22222222-2222-4222-8222-222222222222', version: 1, archived: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
let session = { ...structuredClone(template), id: '11111111-1111-4111-8111-111111111111', templateId: template.id, code: 'ABCD2345EFGH', rehearsal: true, version: 1, status: 'waiting', activeQuestionId: null, activeSlideId: template.slides[0].id, revealedQuestionIds: [], resultsVisible: false, expiresAt: new Date(Date.now() + 86400000).toISOString() };
let readFailure = false, failNextControl = false, holdNextControlResponse = false, heldResponse = null, controlDelay = 0, conflictGate = null;
const joined = new Set(), votes = new Map(), syntheticResults = new Map();
const resultFor = question => {
  if (syntheticResults.has(question.id)) return syntheticResults.get(question.id);
  const selections = [...votes.values()].flatMap(value => value.has(question.id) ? [value.get(question.id)] : []);
  return { questionId: question.id, responses: selections.length, suppressed: selections.length === 0, options: question.options.map(option => ({ id: option.id, label: option.label, count: selections.length ? selections.filter(ids => ids.includes(option.id)).length : null, percentage: selections.length ? 100 * selections.filter(ids => ids.includes(option.id)).length / selections.length : null })) };
};
const detail = () => ({ session: structuredClone(session), generatedAt: new Date().toISOString(), results: session.questions.map(resultFor) });
const publicState = client => {
  const question = session.questions.find(value => value.id === session.activeQuestionId);
  const showResults = joined.has(client) && session.status === 'closed' && session.resultsVisible && session.revealedQuestionIds.includes(question?.id);
  return { title: session.title, rehearsal: true, status: session.status, expiresAt: session.expiresAt, version: session.version, joined: joined.has(client), question: question ? { id: question.id, title: question.title, type: question.type, options: question.options } : null, selection: votes.get(client)?.get(question?.id) ?? null, result: showResults ? resultFor(question) : null, explanation: showResults ? question.explanation ?? null : null };
};
context.on('page', child => child.on('pageerror', error => errors.push(error.message)));
await context.route('**/*', route => {
  if (route.request().url().startsWith(origin + '/') || /^(blob:|data:)/.test(route.request().url())) return route.continue();
  externalRequests.push(route.request().url()); return route.abort();
});
await context.route('**/api/admin/conferences/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname.replace('/api/admin/conferences/', ''), method = req.method();
  const send = (value, status = 200) => route.fulfill({ status, json: value });
  if (method === 'GET') {
    if (path === 'templates/') return send({ items: [template], total: 1, offset: 0, limit: 12 });
    if (path === 'sessions/') return send({ items: [session], total: 1, offset: 0, limit: 12 });
    if (path === `sessions/${session.id}/`) return readFailure ? send({ error: { code: 'UNAVAILABLE', message: 'Connexion interrompue (recette).' } }, 503) : send(detail());
  }
  if (method === 'POST' && path === `sessions/${session.id}/control/`) {
    const body = req.postDataJSON(), entry = { ...body, view: new URL(req.frame().page().url()).searchParams.get('view'), status: null };
    commands.push(entry);
    if (conflictGate) {
      const current = conflictGate; current.arrived++;
      if (current.arrived === 2) { conflictGate = null; current.release(); }
      await current.promise;
    }
    if (controlDelay) await new Promise(resolve => setTimeout(resolve, controlDelay));
    if (failNextControl) { failNextControl = false; entry.status = 503; return send({ error: { code: 'UNAVAILABLE', message: 'Commande non confirmée (recette).' } }, 503); }
    if (body.version !== session.version) { entry.status = 409; return send({ error: { code: 'VERSION_CONFLICT', message: 'La session a changé dans une autre fenêtre. Rechargez avant de réessayer.' } }, 409); }
    if (session.status === 'ended' || Date.parse(session.expiresAt) <= Date.now()) { entry.status = 409; return send({ error: { code: 'SESSION_ENDED', message: 'Cette session est terminée.' } }, 409); }
    if (body.action === 'navigate') {
      const slide = session.slides.find(value => value.id === body.slideId); assert(slide);
      session.activeSlideId = slide.id; session.activeQuestionId = slide.kind === 'question' ? slide.questionId : null;
      session.status = session.activeQuestionId ? 'closed' : 'waiting'; session.resultsVisible = false;
    } else if (body.action === 'open') {
      assert.equal(body.questionId, session.slides.find(value => value.id === session.activeSlideId)?.questionId ?? session.activeQuestionId); assert(!session.revealedQuestionIds.includes(body.questionId));
      session.activeQuestionId = body.questionId; session.status = 'open'; session.resultsVisible = false;
    } else if (body.action === 'close') session.status = 'closed';
    else if (body.action === 'reveal') { assert(session.activeQuestionId); session.status = 'closed'; session.resultsVisible = true; session.revealedQuestionIds = [...new Set([...session.revealedQuestionIds, session.activeQuestionId])]; }
    else if (body.action === 'hide') session.resultsVisible = false;
    else if (body.action === 'end') { session.status = 'ended'; session.resultsVisible = false; }
    else assert.fail('Unexpected control action');
    session.version++; entry.status = 200;
    if (holdNextControlResponse) { holdNextControlResponse = false; heldResponse = route; return; }
    return send(detail());
  }
  return send({ error: { code: 'UNEXPECTED', message: `Unexpected ${method} ${path}` } }, 404);
});
await context.route('**/api/conferences/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname, client = req.frame().page();
  if (req.method() === 'GET') return route.fulfill({ json: publicState(client) });
  if (path.endsWith('/join/')) { joined.add(client); return route.fulfill({ json: publicState(client) }); }
  if (path.endsWith('/vote/')) {
    const body = req.postDataJSON(); assert.equal(session.status, 'open'); assert.equal(body.questionId, session.activeQuestionId);
    const selections = votes.get(client) ?? new Map(); assert(!selections.has(body.questionId)); selections.set(body.questionId, body.optionIds); votes.set(client, selections);
    return route.fulfill({ json: { accepted: true, selection: body.optionIds } });
  }
  assert.fail('Unexpected public mutation');
});

const projection = await context.newPage();
const next = target => target.getByRole('button', { name: 'Diapositive suivante', exact: true });
const previous = target => target.getByRole('button', { name: 'Diapositive précédente', exact: true });
const settle = async target => target.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const bodyFocus = async target => { await target.locator('h1').click(); await expect.poll(() => target.evaluate(() => ['BODY', 'HTML', 'MAIN'].includes(document.activeElement?.tagName))).toBe(true); };
const screen = async (target, index) => {
  await expect(target.getByText(`Diapositive ${index + 1} / ${session.slides.length}`, { exact: true })).toBeVisible({ timeout: 8000 });
  assert.equal(await target.getByText(/NOTE PRIVÉE/).count(), 0);
};
const keyboardNavigate = async (key, index) => { await bodyFocus(projection); await projection.keyboard.press(key); await screen(projection, index); };
const ensureFit = async (target, label, width, height) => {
  await target.setViewportSize({ width, height }); await settle(target);
  assert.equal(await target.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1), false, `${label} fits ${width}×${height}`);
  await target.screenshot({ path: resolve(output, `${label}-${width}-${height}.png`) });
  checks.push(`${label}-${width}x${height}`);
};
try {
  await projection.goto(origin + '/?view=projection'); await screen(projection, 0);
  await expect(previous(projection)).toBeDisabled();
  await projection.evaluate(() => document.addEventListener('fullscreenchange', () => { window.__fullscreenChanges = [...(window.__fullscreenChanges || []), Boolean(document.fullscreenElement)]; }));
  const fullscreenSupported = await projection.evaluate(() => document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function');
  assert(fullscreenSupported, 'Native Fullscreen API unavailable in this Chromium environment; no simulated fullscreen is accepted');
  await projection.getByRole('button', { name: 'Plein écran', exact: true }).click();
  await expect.poll(() => projection.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await expect(projection.locator('main.conference-projection')).toBeFocused();
  await expect(projection.getByRole('button', { name: 'Quitter le plein écran', exact: true })).toBeVisible(); checks.push('native-fullscreen-entered-headless-chromium');

  const firstVersion = session.version, firstCommands = commands.length;
  await bodyFocus(projection); await projection.keyboard.press('ArrowLeft'); await projection.keyboard.press('PageUp'); await settle(projection);
  assert.equal(session.version, firstVersion); assert.equal(commands.length, firstCommands); checks.push('first-slide-limits-no-request');
  for (const key of ['Control+ArrowRight', 'Alt+ArrowRight', 'Meta+ArrowRight', 'Shift+ArrowRight']) { await projection.keyboard.press(key); await settle(projection); }
  assert.equal(commands.length, firstCommands); checks.push('modified-keys-do-not-navigate');
  await next(projection).focus(); await projection.keyboard.press('ArrowRight'); await projection.keyboard.press('PageDown'); await settle(projection);
  assert.equal(commands.length, firstCommands); checks.push('focused-toolbar-control-preserves-keyboard-behavior');
  await keyboardNavigate('ArrowRight', 1);
  await projection.getByRole('link', { name: /\/participer\/$/ }).focus();
  const linkedCommands = commands.length; await projection.keyboard.press('ArrowRight'); await settle(projection); assert.equal(commands.length, linkedCommands); checks.push('focused-participation-link-does-not-navigate');
  await keyboardNavigate('PageDown', 2); await keyboardNavigate('PageUp', 1); await keyboardNavigate('Space', 2); await keyboardNavigate('ArrowLeft', 1);
  checks.push('arrow-page-and-space-shortcuts-control-server-state');

  controlDelay = 250;
  await bodyFocus(projection); const repeatedCommands = commands.length;
  await projection.keyboard.down('ArrowRight'); await projection.keyboard.down('ArrowRight'); await projection.keyboard.up('ArrowRight');
  await screen(projection, 2); assert.equal(commands.length, repeatedCommands + 1); checks.push('held-key-repeat-produces-one-command');
  const doubleCommands = commands.length; await next(projection).dblclick(); await screen(projection, 3); assert.equal(commands.length, doubleCommands + 1); checks.push('double-click-produces-one-command'); controlDelay = 0;
  await expect(projection.locator('main.conference-projection')).toBeFocused(); await projection.keyboard.press('Space'); await screen(projection, 4); await projection.keyboard.press('ArrowLeft'); await screen(projection, 3); checks.push('mouse-next-then-space-without-manual-refocus');
  await projection.getByRole('button', { name: 'Afficher le QR de participation', exact: true }).click();
  await expect(projection.getByRole('heading', { name: 'Participer à la conférence', exact: true })).toBeVisible();
  const qrCommands = commands.length; await projection.getByRole('button', { name: 'Revenir aux diapositives', exact: true }).click(); await screen(projection, 3); assert.equal(commands.length, qrCommands); checks.push('qr-overlay-return-preserves-active-slide');
  await projection.getByRole('button', { name: 'Masquer les commandes de présentation', exact: true }).click();
  await expect(next(projection)).toHaveCount(0); await keyboardNavigate('ArrowRight', 4); await projection.getByRole('button', { name: 'Afficher les commandes de présentation', exact: true }).click(); checks.push('keyboard-navigation-with-toolbar-hidden');
  assert.equal(await projection.evaluate(() => document.fullscreenElement === document.documentElement), true);
  assert.equal(await projection.evaluate(() => document.documentElement.scrollHeight > innerHeight + 1 || document.documentElement.scrollWidth > innerWidth + 1), false);
  assert.deepEqual(await projection.locator('button:visible').evaluateAll(elements => elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.textContent)), []);
  await projection.screenshot({ path: resolve(output, 'native-fullscreen-question.png') }); checks.push('question-and-navigation-fit-in-native-fullscreen');
  await projection.getByRole('button', { name: 'Quitter le plein écran', exact: true }).click();
  await expect.poll(() => projection.evaluate(() => document.fullscreenElement === null)).toBe(true);
  fullscreenEvents.push(...await projection.evaluate(() => window.__fullscreenChanges)); assert.deepEqual(fullscreenEvents, [true, false]); checks.push('native-fullscreen-exit-and-label-synchronized');

  const regie = await context.newPage(); await regie.goto(origin + '/?view=regie');
  await regie.getByRole('button', { name: 'Sessions et bilans', exact: true }).click();
  await regie.getByRole('button', { name: 'Ouvrir la session et son bilan', exact: true }).click();
  const select = regie.getByLabel('Aller à une diapositive', { exact: true }); await expect(select).toHaveValue(session.activeSlideId);
  const syncRegie = async () => {
    const version = session.version;
    await regie.waitForResponse(async response => response.request().method() === 'GET' && new URL(response.url()).pathname === `/api/admin/conferences/sessions/${session.id}/` && response.status() === 200 && (await response.json()).session.version >= version);
    await settle(regie);
  };
  await select.selectOption(session.slides[2].id); await screen(projection, 2); checks.push('separate-control-room-navigation-synchronizes-projection');
  const mobile = await context.newPage(); await mobile.setViewportSize({ width: 390, height: 844 }); await mobile.goto(origin + '/?view=mobile');
  await mobile.getByRole('button', { name: 'Participer', exact: true }).click();
  await projection.getByRole('button', { name: /^(Ouvrir|Rouvrir) le vote$/ }).click();
  await expect(projection.locator('.conference-vote-count')).toHaveText(/0 réponses enregistrées/);
  for (const [width, height] of [[1280, 720], [1920, 1080]]) await ensureFit(projection, 'q1-open-counter-zero', width, height);
  await expect(regie.getByRole('region', { name: 'Question en cours', exact: true }).getByRole('button', { name: 'Fermer le vote', exact: true })).toBeVisible({ timeout: 8000 });
  await expect(mobile.getByRole('checkbox', { name: preset.questions[0].options[0].label, exact: true })).toBeVisible({ timeout: 8000 });
  await mobile.getByRole('checkbox', { name: preset.questions[0].options[0].label, exact: true }).check(); await mobile.getByRole('button', { name: 'Envoyer ma réponse', exact: true }).click();
  await expect(mobile.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
  await expect(projection.locator('.conference-vote-count')).toHaveText(/1 réponse enregistrée/, { timeout: 8000 });
  await expect(projection.getByRole('list', { name: 'Répartition des réponses', exact: true })).toHaveCount(0);
  for (const [width, height] of [[1280, 720], [1920, 1080]]) await ensureFit(projection, 'q1-open-counter-one', width, height);
  checks.push('live-count-zero-to-one-with-no-premature-results');
  await projection.getByRole('button', { name: 'Fermer le vote', exact: true }).click(); await projection.getByRole('button', { name: 'Rouvrir le vote', exact: true }).click();
  assert.equal(votes.get(mobile).size, 1);
  await projection.getByRole('button', { name: 'Révéler les résultats', exact: true }).click();
  await expect(projection.getByRole('list', { name: 'Répartition des réponses', exact: true })).toBeVisible();
  await expect(mobile.getByRole('heading', { name: 'Résultats du groupe', exact: true })).toBeVisible({ timeout: 8000 });
  await expect(regie.getByRole('region', { name: 'Question en cours', exact: true }).getByRole('button', { name: 'Vote terminé', exact: true })).toBeDisabled({ timeout: 8000 });
  assert.equal(session.status, 'closed'); assert(session.revealedQuestionIds.includes(preset.questions[0].id));
  await mobile.screenshot({ path: resolve(output, 'mobile-vote-results-390.png'), fullPage: true });
  await projection.getByRole('button', { name: 'Masquer les résultats', exact: true }).click();
  await expect(mobile.getByRole('heading', { name: 'Résultats du groupe', exact: true })).toHaveCount(0, { timeout: 8000 });
  await projection.getByRole('button', { name: 'Révéler les résultats', exact: true }).click(); checks.push('projection-controls-vote-mobile-results-regie-and-immutable-answer');

  await syncRegie(); await select.selectOption(session.slides[0].id); await screen(projection, 0);
  const secondary = await context.newPage(); await secondary.goto(origin + '/?view=secondary'); await screen(secondary, 0);
  let release; const promise = new Promise(resolve => { release = resolve; }); conflictGate = { arrived: 0, release, promise };
  const conflicting = commands.length;
  await Promise.all([next(projection).click(), next(secondary).click()]);
  await expect.poll(() => commands.slice(conflicting).filter(value => value.status !== null).length).toBe(2);
  assert.deepEqual(commands.slice(conflicting).map(value => value.status).sort(), [200, 409]);
  await screen(projection, 1); await screen(secondary, 1); await expect(select).toHaveValue(session.slides[1].id, { timeout: 8000 });
  assert.equal(session.activeSlideId, session.slides[1].id); checks.push('two-projections-version-conflict-recovers-without-double-navigation'); await secondary.close();

  failNextControl = true; const failedCommands = commands.length;
  await next(projection).click(); await expect.poll(() => commands.length).toBe(failedCommands + 1);
  await expect.poll(() => commands.at(-1).status).toBe(503); await screen(projection, 1);
  await projection.waitForTimeout(600); assert.equal(commands.length, failedCommands + 1); checks.push('failed-command-is-not-replayed-automatically');
  readFailure = true;
  await expect(projection.getByRole('heading', { name: 'Connexion interrompue', exact: true })).toBeVisible({ timeout: 8000 });
  const offlineCommands = commands.length; await projection.locator('h1').click(); await projection.keyboard.press('ArrowRight'); await settle(projection); assert.equal(commands.length, offlineCommands);
  if (await next(projection).count()) await expect(next(projection)).toBeDisabled();
  readFailure = false; await projection.getByRole('button', { name: 'Réessayer maintenant', exact: true }).click(); await screen(projection, 1); checks.push('network-outage-blocks-commands-and-restores-current-state');
  const dismissCommands = commands.length; await projection.getByRole('button', { name: 'Fermer le message', exact: true }).click(); await expect(projection.getByText('Commande non confirmée (recette).', { exact: true })).toHaveCount(0); assert.equal(commands.length, dismissCommands); await expect(projection.locator('main.conference-projection')).toBeFocused(); checks.push('dismiss-warning-after-resync-without-replaying-a-command');
  holdNextControlResponse = true; const timeoutCommands = commands.length;
  await next(projection).click(); await expect.poll(() => session.activeSlideId).toBe(session.slides[2].id);
  await expect(projection.getByText('Le délai de confirmation est dépassé. La commande a peut-être été appliquée.', { exact: true })).toBeVisible({ timeout: 16000 });
  await screen(projection, 2); await expect(projection.getByRole('button', { name: 'Fermer le message', exact: true })).toBeEnabled({ timeout: 8000 });
  assert.equal(commands.length, timeoutCommands + 1);
  if (heldResponse) { try { await heldResponse.fulfill({ json: detail() }); } catch (error) { if (!heldResponse.request().failure()) throw error; } heldResponse = null; }
  await projection.getByRole('button', { name: 'Fermer le message', exact: true }).click(); await previous(projection).click(); await screen(projection, 1); checks.push('applied-command-with-lost-response-times-out-and-resyncs-with-one-post');

  for (let index = 0; index < preset.questions.length; index++) {
    const question = preset.questions[index], slide = session.slides.find(value => value.kind === 'question' && value.questionId === question.id);
    await syncRegie(); await expect(select).toBeEnabled({ timeout: 8000 }); await select.selectOption(slide.id); await screen(projection, index + 2);
    syntheticResults.set(question.id, { questionId: question.id, responses: 8, suppressed: false, options: question.options.map((option, i) => ({ id: option.id, label: option.label, count: i === 0 ? 6 : i === 1 ? 2 : 0, percentage: i === 0 ? 75 : i === 1 ? 25 : 0 })) });
    if (!session.revealedQuestionIds.includes(question.id)) await projection.getByRole('button', { name: /^(Ouvrir|Rouvrir) le vote$/ }).click();
    for (const revealed of [false, true]) {
      if (revealed) await projection.getByRole('button', { name: 'Révéler les résultats', exact: true }).click();
      await expect(projection.getByRole('heading', { name: question.title, exact: true })).toBeVisible();
      await expect(projection.getByRole('list', { name: 'Répartition des réponses', exact: true })).toHaveCount(revealed ? 1 : 0);
      for (const [width, height] of [[1280, 720], [1920, 1080]]) {
        await ensureFit(projection, `q${index + 1}-${revealed ? 'results' : 'vote'}`, width, height);
        const options = projection.locator(revealed ? '.conference-bars li' : '.conference-slide-question>ul>li'); await expect(options).toHaveCount(question.options.length);
        for (const option of await options.all()) { const box = await option.boundingBox(); assert(box && box.y >= 0 && box.y + box.height <= height, 'Every answer remains inside the projected screen'); }
      }
    }
  }
  await projection.setViewportSize({ width: 1280, height: 720 });
  const axe = await new AxeBuilder({ page: projection }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze(); assert.deepEqual(axe.violations.map(value => ({ id: value.id, nodes: value.nodes.map(node => node.target) })), []); checks.push('projection-controls-accessible');
  await next(projection).click(); await screen(projection, session.slides.length - 1); await expect(next(projection)).toBeDisabled();
  const lastCommands = commands.length; await bodyFocus(projection); await projection.keyboard.press('ArrowRight'); await projection.keyboard.press('PageDown'); await projection.keyboard.press('Space'); await settle(projection); assert.equal(commands.length, lastCommands); checks.push('last-slide-limits-no-request');
  await expect(select).toHaveValue(session.activeSlideId, { timeout: 8000 });
  await syncRegie();
  await regie.getByRole('button', { name: 'Terminer la session', exact: true }).click(); await regie.getByRole('button', { name: 'Terminer la session', exact: true }).last().click();
  await expect(projection.getByText('Cette session est terminée.', { exact: true })).toBeVisible({ timeout: 8000 });
  const endedCommands = commands.length; await bodyFocus(projection); await projection.keyboard.press('ArrowLeft'); await projection.keyboard.press('PageUp'); await settle(projection); assert.equal(commands.length, endedCommands);
  if (await next(projection).count()) await expect(next(projection)).toBeDisabled(); if (await previous(projection).count()) await expect(previous(projection)).toBeDisabled(); checks.push('ended-session-disables-buttons-and-shortcuts');
  const firstQuestionSlide = session.slides.find(value => value.kind === 'question' && value.questionId === preset.questions[0].id);
  session = { ...session, version: session.version + 1, slides: [firstQuestionSlide, ...session.slides.filter(value => value.id !== firstQuestionSlide.id)], activeSlideId: firstQuestionSlide.id, activeQuestionId: null, revealedQuestionIds: [], status: 'waiting', resultsVisible: false };
  await projection.reload(); await screen(projection, 0);
  await expect(projection.getByRole('button', { name: 'Révéler les résultats', exact: true })).toBeDisabled();
  await projection.getByRole('button', { name: 'Ouvrir le vote', exact: true }).click(); await expect(projection.getByRole('button', { name: 'Fermer le vote', exact: true })).toBeEnabled();
  assert.equal(session.activeQuestionId, preset.questions[0].id); checks.push('question-as-first-slide-opens-from-waiting-with-no-active-question');
  session = { ...session, version: session.version + 1, expiresAt: new Date(Date.now() - 1000).toISOString() };
  await projection.reload(); await expect(projection.getByText('Cette session est terminée.', { exact: true })).toBeVisible();
  const expiredCommands = commands.length; await bodyFocus(projection); await projection.keyboard.press('ArrowRight'); await settle(projection); assert.equal(commands.length, expiredCommands);
  await expect(next(projection)).toBeDisabled(); checks.push('expired-session-disables-buttons-and-shortcuts');
  assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
  const report = { status: 'passed', at: new Date().toISOString(), browser: { name: 'Chromium', version: browser.version(), headless: true, nativeFullscreen: true, fullscreenEvents }, checks, commands: commands.map(({ action, status, view }) => ({ action, status, view })), pageErrors: errors, externalRequests, database: false, smtp: false, production: false };
  await rm(resolve(output, 'failure.json'), { force: true }); await rm(resolve(output, 'failure.png'), { force: true });
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ status: 'passed', checks: checks.length, report: resolve(output, 'report.json') }));
} catch (error) {
  await projection.screenshot({ path: resolve(output, 'failure.png'), fullPage: true });
  await writeFile(resolve(output, 'failure.json'), JSON.stringify({ message: error.message, pageErrors: errors, commands, session: { version: session.version, activeSlideId: session.activeSlideId, status: session.status } }, null, 2));
  throw error;
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
