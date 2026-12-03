// Actual editor with an in-memory home fixture: no login, network writes or publication.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';

const output = resolve('artifacts/home-journey/admin');
await mkdir(output, { recursive: true });
const bundle = await build({
  stdin: {
    contents: `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ContentForm}from'./ContentForm';import{demoContent}from'../lib/cms/demo';import'./admin.css';
      const initial=structuredClone(demoContent.home);delete initial.journey.bridge;
      function App(){const[value,setValue]=useState(initial),[disabled,setDisabled]=useState(false);return <>
        <button onClick={()=>setDisabled(!disabled)}>Basculer lecture seule</button>
        <ContentForm kind="home" value={value} onChange={setValue} people={[]} categories={[]} statistics={[]} onNavigate={()=>{}} disabled={disabled}/>
        <output id="snapshot" hidden>{JSON.stringify(value)}</output></>}
      createRoot(document.getElementById('root')).render(<App/>);`,
    resolveDir: resolve('apps/web/src/admin'), loader: 'tsx',
  },
  bundle: true, write: false, outfile: 'ui.js', format: 'esm', platform: 'browser', jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const assets = Object.fromEntries(bundle.outputFiles.map(file => ['/' + basename(file.path), file.text]));
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (assets[path]) { response.setHeader('content-type', path.endsWith('.css') ? 'text/css' : 'text/javascript'); response.end(assets[path]); return; }
  response.setHeader('content-type', 'text/html;charset=utf-8');
  response.end('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Pont de l’accueil — recette</title><link rel="stylesheet" href="/ui.css"></head><body style="margin:0"><main class="admin-shell" style="display:block;padding:24px"><div id="root"></div></main><script type="module" src="/ui.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
const cases = [];
try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const group = page.locator('details').filter({ has: page.locator('summary', { hasText: '02 · Notre chemin en trois temps' }) });
    await group.locator('summary').click();
    const snapshot = async () => JSON.parse(await page.locator('#snapshot').textContent());
    const original = await snapshot();
    assert.equal(original.journey.bridge, undefined);
    await group.getByRole('button', { name: 'Ajouter le pont', exact: true }).click();
    await expect(group.getByLabel(/^Titre du pont/)).toHaveValue('');
    await group.getByLabel(/^Titre du pont/).fill('Le pont : des rituels d’espaces de parole');
    await group.getByLabel(/^Texte du pont/).fill('Les outils deviennent des habitudes d’équipe.');
    await group.getByLabel('Phrase en italique (facultative)', { exact: true }).fill('On commence par les outils, puis on installe les rituels.');
    const changed = await snapshot();
    assert.deepEqual(changed.journey.cards, original.journey.cards);
    assert.equal(changed.journey.bridge.title, 'Le pont : des rituels d’espaces de parole');
    const fields = await group.locator('[data-editor-field]').evaluateAll(elements => elements.map(element => element.dataset.editorField));
    assert(fields.indexOf('journey.bridge.title') > fields.indexOf('journey.cards.1.cta.href'));
    assert(fields.indexOf('journey.bridge.quote') < fields.indexOf('journey.cards.2.eyebrow'));
    await group.getByLabel('Phrase en italique (facultative)', { exact: true }).fill('');
    assert.equal((await snapshot()).journey.bridge.quote, '');
    await page.getByRole('button', { name: 'Basculer lecture seule', exact: true }).click();
    for (const label of ['Titre du pont', 'Texte du pont', 'Phrase en italique (facultative)']) await expect(group.getByLabel(label)).toBeDisabled();
    await expect(group.getByRole('button', { name: 'Retirer le pont', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Basculer lecture seule', exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await group.screenshot({ path: resolve(output, `bridge-${width}.png`) });
    await group.getByRole('button', { name: 'Retirer le pont', exact: true }).click();
    await expect(group.getByRole('button', { name: 'Ajouter le pont', exact: true })).toBeVisible();
    assert.deepEqual(await snapshot(), original);
    assert.deepEqual(errors, []);
    cases.push({ width, addEditRemove: true, cardsPreserved: true, readonly: true, overflow: false });
    await page.close();
  }
  await writeFile(resolve(output, 'report.json'), JSON.stringify({ cases }, null, 2));
  console.log(JSON.stringify({ cases }, null, 2));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
