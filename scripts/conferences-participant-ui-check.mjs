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
const errors = [], checks = [];
const multiple = { id: 'question-multiple', title: 'Quels signaux reconnaissez-vous ?', type: 'multiple', options: [{ id: 'body', label: 'Le corps' }, { id: 'emotion', label: 'Les émotions' }, { id: 'none', label: 'Aucun', exclusive: true }] };
const single = { id: 'question-single', title: 'Identifiez-vous votre émotion ?', type: 'single', options: [{ id: 'yes', label: 'Oui, facilement' }, { id: 'no', label: 'Pas vraiment' }] };
const initial = () => ({ title: 'Stress et émotions au travail', rehearsal: false, status: 'waiting', expiresAt: '2031-12-03T18:00:00Z', question: null, selection: null, joined: false });
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    let state = initial(), failVote = false, missing = false, readFailure = false, reads = 0;
    const writes = [];
    await page.route('**/api/conferences/**', async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if (request.method() === 'GET') {
        reads += 1;
        if (missing) return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'Session indisponible.' } } });
        if (readFailure) return route.fulfill({ status: 503, json: { error: { code: 'UNAVAILABLE', message: 'Indisponible' } } });
        return route.fulfill({ json: state });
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
    assert.equal((await new AxeBuilder({ page }).analyze()).violations.length, 0);
    checks.push({ width, check: 'guest notice, no automatic join and accessible welcome' });
    await page.getByRole('button', { name: 'Participer', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tout est prêt.' })).toBeVisible();
    state = { ...state, status: 'open', question: multiple };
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
    assert.equal((await new AxeBuilder({ page }).analyze()).violations.length, 0);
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
    state = { ...state, question: single, selection: null };
    await expect(page.getByRole('radio', { name: 'Oui, facilement' })).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('button', { name: 'Envoyer ma réponse' })).toBeDisabled();
    await page.getByRole('radio', { name: 'Oui, facilement' }).check();
    await page.getByRole('radio', { name: 'Pas vraiment' }).check();
    await expect(page.getByRole('radio', { name: 'Oui, facilement' })).not.toBeChecked();
    state = { ...state, status: 'closed' };
    await expect(page.getByText('Le vote est fermé.', { exact: true })).toBeVisible({ timeout: 8000 });
    await expect(page.getByRole('radio', { name: 'Pas vraiment' })).toBeDisabled();
    checks.push({ width, check: 'new question resets choices, single choice enforced, closure prevents submission' });
    readFailure = true;
    await expect(page.getByRole('alert')).toBeVisible({ timeout: 8000 });
    readFailure = false;
    await page.getByRole('button', { name: 'Réessayer la connexion' }).click();
    await expect(page.getByRole('alert')).not.toBeVisible();
    state = { ...state, status: 'ended' };
    await expect(page.getByRole('heading', { name: 'Merci pour votre participation.' })).toBeVisible({ timeout: 8000 });
    assert.equal((await new AxeBuilder({ page }).analyze()).violations.length, 0);
    checks.push({ width, check: 'network recovery and ended session accessible' });
    missing = true; await page.reload();
    await expect(page.getByRole('heading', { name: 'Cette session n’est plus accessible.' })).toBeVisible();
    assert.equal((await new AxeBuilder({ page }).analyze()).violations.length, 0);
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    checks.push({ width, check: 'invalid or expired link, no browser storage of answers' });
    await context.close();
  }
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ status: 'passed', checkedAt: new Date().toISOString(), checks, pageErrors: errors, realEmails: 0, productionRequests: 0 }, null, 2) + '\n');
  console.log(JSON.stringify({ status: 'passed', checks: checks.length, report: resolve(output, 'report.json') }));
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
