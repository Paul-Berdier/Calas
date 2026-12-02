// Isolated participant recipe: all conference endpoints are mocked, with no email or production access.
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:http';
import { basename, resolve } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const output = resolve('artifacts/conferences-participant-ui');
await mkdir(output, { recursive: true });
const bundle = await build({
  stdin: { contents: "import React from 'react';import{createRoot}from'react-dom/client';import{ConferenceParticipant}from'./ConferenceParticipant';createRoot(document.getElementById('root')).render(<ConferenceParticipant code='ABCD2345EFGH'/>);", resolveDir: resolve('apps/web/src/components/conferences'), loader: 'tsx' },
  bundle: true, write: false, outfile: 'ui.js', format: 'esm', platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' },
});
const assets = Object.fromEntries(bundle.outputFiles.map(file => ['/' + basename(file.path), file.text]));
const logo = await readFile(resolve('apps/web/public/brand/wordmark.svg'));
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path === '/brand/wordmark.svg') { res.setHeader('content-type', 'image/svg+xml'); res.end(logo); return; }
  if (assets[path]) { res.setHeader('content-type', path.endsWith('css') ? 'text/css' : 'text/javascript'); res.end(assets[path]); return; }
  res.setHeader('content-type', 'text/html;charset=utf-8');
  res.end('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Recette participation</title><link rel="stylesheet" href="/ui.css"></head><body class="cp-page"><header class="cp-brand"><img src="/brand/wordmark.svg" alt="Calas Conseil"></header><main class="cp-main"><div id="root"></div></main><script type="module" src="/ui.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true });
const errors = [], checks = [], externalRequests = [];
let accessibilityAudits = 0;
const multiple = { id: 'question-multiple', title: 'Quels signaux reconnaissez-vous ?', type: 'multiple', options: [{ id: 'body', label: 'Le corps' }, { id: 'emotion', label: 'Les émotions' }, { id: 'none', label: 'Aucun', exclusive: true }] };
const single = { id: 'question-single', title: 'Identifiez-vous votre émotion ?', type: 'single', options: [{ id: 'yes', label: 'Oui, facilement' }, { id: 'no', label: 'Pas vraiment' }] };
const initial = () => ({ title: 'Stress et émotions au travail', rehearsal: false, status: 'waiting', expiresAt: '2031-12-03T18:00:00Z', version: 0, question: null, selection: null, joined: false, result: null, explanation: null });
const aggregate = (question, responses, counts, suppressed = false) => ({ questionId: question.id, responses, suppressed, options: question.options.map((option, i) => ({ id: option.id, label: option.label, count: suppressed ? null : counts[i], percentage: suppressed ? null : Math.round(counts[i] / responses * 1000) / 10 })) });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    let state = initial(), failVote = false, missing = false, readFailure = false, readOverride = null, reads = 0;
    const writes = [];
    page.on('request', request => { if (!request.url().startsWith(base + '/')) externalRequests.push(request.url()); });
    const change = patch => { state = { ...state, ...patch, version: state.version + 1 }; };
    const refresh = async () => {
      const response = page.waitForResponse(response => response.url().includes('/api/conferences/') && response.request().method() === 'GET');
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await response;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const accessible = async () => { const result = await new AxeBuilder({ page }).analyze(); assert.deepEqual(result.violations.map(item => ({ id: item.id, nodes: item.nodes.map(node => node.target) })), []); accessibilityAudits += 1; };
    await page.route('**/api/conferences/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === 'GET') {
        reads += 1;
        if (missing) return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Session indisponible.' } } });
        if (readFailure) return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Indisponible' } } });
        return route.fulfill({ json: readOverride ?? state });
      }
      const payload = request.postDataJSON(); writes.push({ path, payload });
      if (path.endsWith('/join/')) { state = { ...state, joined: true }; return route.fulfill({ json: state }); }
      if (path.endsWith('/vote/')) {
        if (failVote) { failVote = false; return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Indisponible' } } }); }
        state = { ...state, selection: payload.optionIds };
        return route.fulfill({ json: { accepted: true, selection: payload.optionIds } });
      }
      throw new Error('Unexpected public mutation');
    });
    await page.goto(base);
    await expect(page.getByRole('button', { name: 'Participer', exact: true })).toBeVisible();
    assert.equal(writes.length, 0);
    await accessible();
    checks.push({ width, check: 'guest notice, no automatic join and accessible welcome' });
    change({ status: 'closed', question: multiple, result: aggregate(multiple, 5, [3, 3, 0]), explanation: 'Explication réservée aux participants.' });
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await expect(page.getByText('Explication réservée aux participants.')).toHaveCount(0);
    checks.push({ width, check: 'unjoined state never displays injected aggregate or explanation' });
    change({ status: 'waiting', question: null, result: null, explanation: null });
    await refresh();
    await page.getByRole('button', { name: 'Participer', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tout est prêt.' })).toBeVisible();
    change({ status: 'open', question: multiple });
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).toBeVisible({ timeout: 8000 });
    await page.getByRole('checkbox', { name: 'Le corps', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Les émotions', exact: true }).check();
    await page.getByRole('checkbox', { name: /Aucun/ }).check();
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).not.toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Les émotions', exact: true })).not.toBeChecked();
    await page.getByRole('checkbox', { name: 'Le corps', exact: true }).check();
    await expect(page.getByRole('checkbox', { name: /Aucun/ })).not.toBeChecked();
    const before = reads;
    await expect.poll(() => reads, { timeout: 8000 }).toBeGreaterThan(before);
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).toBeChecked();
    await accessible();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: resolve(output, `question-${width}.png`), fullPage: true });
    checks.push({ width, check: 'exclusive choice and draft preserved by polling, accessible without overflow' });
    failVote = true;
    await page.getByRole('button', { name: 'Envoyer ma réponse' }).click();
    await expect(page.getByText(/La confirmation n’est pas arrivée/)).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).toBeChecked();
    await page.getByRole('button', { name: 'Envoyer ma réponse' }).click();
    await expect(page.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    const votes = writes.filter(write => write.path.endsWith('/vote/'));
    assert.equal(votes.length, 2); assert.deepEqual(votes[0].payload, votes[1].payload);
    await page.reload();
    await expect(page.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).toBeDisabled();
    checks.push({ width, check: 'failed confirmation retried with same payload, restored immutable answer after reload' });

    const explanation = 'Les réactions au stress peuvent prendre plusieurs formes.\nReconnaître ces signaux est un premier pas pour en parler.';
    change({ status: 'closed', result: aggregate(multiple, 5, [3, 3, 0]), explanation });
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toBeVisible();
    await expect(page.getByText('Le vote est fermé. 5 réponses enregistrées.', { exact: true })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Répartition des réponses' }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByText('3 réponses', { exact: true })).toHaveCount(2);
    await expect(page.getByText('60 %', { exact: false }).filter({ has: page.locator('.cp-result-count') })).toHaveCount(2);
    await expect(page.getByText('Votre réponse est enregistrée', { exact: true })).toBeVisible();
    await expect(page.locator('.cp-confirmation').getByText('Le corps', { exact: true })).toBeVisible();
    await expect(page.getByText(/La somme des pourcentages peut dépasser 100/)).toBeVisible();
    await expect(page.locator('.cp-explanation p')).toHaveText(explanation);
    assert.equal(await page.locator('.cp-explanation p').evaluate(element => getComputedStyle(element).whiteSpace), 'pre-wrap');
    await expect(page.getByRole('button', { name: 'Envoyer ma réponse' })).toHaveCount(0);
    assert.equal(writes.filter(write => write.path.endsWith('/vote/')).length, 2);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await accessible();
    await page.screenshot({ path: resolve(output, `results-${width}.png`), fullPage: true });
    checks.push({ width, check: 'revealed collective counts and percentages, multi-choice denominator, explanation and unchanged own answer, accessible without overflow' });

    const oldReveal = structuredClone(state);
    change({ result: null, explanation: null });
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Éclairage de l’animatrice' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).toBeChecked();
    readOverride = oldReveal;
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await expect(page.getByText('Réponse enregistrée', { exact: true })).toBeVisible();
    readOverride = null;
    checks.push({ width, check: 'hide removes aggregate and explanation, older server version cannot restore revealed data or alter own vote' });

    change({ status: 'open', result: oldReveal.result, explanation: 'Ne doit pas apparaître pendant le vote.' });
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await expect(page.getByText('Ne doit pas apparaître pendant le vote.')).toHaveCount(0);
    change({ status: 'closed', result: { ...oldReveal.result, questionId: single.id }, explanation: 'Ne doit pas apparaître pour une autre question.' });
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await expect(page.getByText('Ne doit pas apparaître pour une autre question.')).toHaveCount(0);
    checks.push({ width, check: 'invalid open or mismatched-question state never exposes results or explanation' });

    const escapedExplanation = '<script>window.__unexpected = true</script>\n<img src="https://example.invalid/track"> Une explication, pas une bonne réponse de quiz.';
    change({ result: aggregate(multiple, 4, [3, 1, 0], true), explanation: escapedExplanation });
    await refresh();
    await expect(page.getByText(/La répartition reste masquée : au moins 5 réponses/)).toBeVisible();
    await expect(page.getByRole('list', { name: 'Répartition des réponses' })).toHaveCount(0);
    await expect(page.locator('.cp-explanation p')).toHaveText(escapedExplanation);
    await expect(page.locator('.cp-explanation script, .cp-explanation img')).toHaveCount(0);
    assert.equal(await page.evaluate(() => window.__unexpected), undefined);
    await accessible();
    await page.screenshot({ path: resolve(output, `protected-results-${width}.png`), fullPage: true });
    change({ result: aggregate(multiple, 4, [3, 1, 0], false) });
    await refresh();
    await expect(page.getByRole('list', { name: 'Répartition des réponses' })).toHaveCount(0);
    change({ result: aggregate(multiple, 0, [0, 0, 0], true), explanation });
    await refresh();
    await expect(page.getByText('Le vote est fermé. 0 réponse enregistrée.', { exact: true })).toBeVisible();
    await expect(page.locator('.cp-explanation p')).toHaveText(explanation);
    checks.push({ width, check: '0–4 real answers keep distributions hidden even for malformed suppression flag, optional explanation safely escaped with line breaks' });

    change({ rehearsal: true, result: aggregate(multiple, 1, [1, 0, 0]), explanation: null });
    await refresh();
    await expect(page.getByRole('list', { name: 'Répartition des réponses' })).toBeVisible();
    await expect(page.getByText('100 %', { exact: false }).filter({ has: page.locator('.cp-result-count') })).toHaveCount(1);
    await expect(page.getByRole('heading', { name: 'Éclairage de l’animatrice' })).toHaveCount(0);
    checks.push({ width, check: 'rehearsal distribution available at one answer and explanation is optional' });

    change({ rehearsal: false, result: oldReveal.result, explanation });
    await refresh();
    readFailure = true;
    await refresh();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Éclairage de l’animatrice' })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Le corps', exact: true })).toBeChecked();
    readFailure = false;
    await page.getByRole('button', { name: 'Réessayer la connexion' }).click();
    await expect(page.getByRole('alert')).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    await refresh();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toBeVisible();
    checks.push({ width, check: 'read/network loss hides stale aggregate and explanation, keeps own answer and restores only after fresh state' });

    change({ status: 'open', question: single, selection: null, result: null, explanation: null });
    await expect(page.getByRole('radio', { name: 'Oui, facilement' })).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('button', { name: 'Envoyer ma réponse' })).toBeDisabled();
    await page.getByRole('radio', { name: 'Oui, facilement' }).check();
    await page.getByRole('radio', { name: 'Pas vraiment' }).check();
    await expect(page.getByRole('radio', { name: 'Oui, facilement' })).not.toBeChecked();
    await expect(page.getByRole('heading', { name: 'Résultats du groupe' })).toHaveCount(0);
    change({ status: 'closed' });
    await expect(page.getByText('Le vote est fermé.', { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('radio', { name: 'Pas vraiment' })).toBeDisabled();
    checks.push({ width, check: 'new question resets choices, single choice enforced, closure prevents submission' });
    change({ result: aggregate(single, 5, [2, 3]), explanation: null });
    await refresh();
    await expect(page.getByText('Vous n’avez pas répondu à cette question. Vous pouvez consulter les résultats du groupe.', { exact: true })).toBeVisible();
    await expect(page.getByText('Votre réponse est enregistrée', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/La somme des pourcentages peut dépasser 100/)).toHaveCount(0);
    checks.push({ width, check: 'a non-voter can read revealed single-choice results without a fabricated answer or quiz verdict' });
    change({ status: 'ended', result: null, explanation: null });
    await expect(page.getByRole('heading', { name: 'Merci pour votre participation.' })).toBeVisible({ timeout: 8000 });
    await accessible();
    checks.push({ width, check: 'network recovery and ended session accessible' });
    missing = true; await page.reload();
    await expect(page.getByRole('heading', { name: 'Cette session n’est plus accessible.' })).toBeVisible();
    await accessible();
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    checks.push({ width, check: 'invalid or expired link, no browser storage of answers' });
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(externalRequests, []);
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ status: 'passed', checkedAt: new Date().toISOString(), checks, accessibilityAudits, pageErrors: errors, externalRequests, realEmails: 0, productionRequests: 0 }, null, 2) + '\n');
  console.log(JSON.stringify({ status: 'passed', checks: checks.length, accessibilityAudits, report: resolve(output, 'report.json') }));
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
