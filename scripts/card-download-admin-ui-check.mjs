// Actual React editor and media library with a local API fixture. No production or SMTP.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,writeFile} from 'node:fs/promises';
import {basename,resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const output=resolve('artifacts/card-downloads/admin');await mkdir(output,{recursive:true});
const bundle=await build({stdin:{contents:`import React,{useState}from'react';import{createRoot}from'react-dom/client';import{ContentForm}from'./ContentForm';import{MediaLibrary}from'./components/MediaLibrary';import'./admin.css';
const initial={id:'page-equipes',slug:'equipes',title:'Compétences relationnelles',intro:'Présentation',sections:[{key:'formats',title:'Trois formats pour apprendre et agir',kind:'list',items:[{key:'conference',title:'La conférence Stress et émotions au travail',text:'Un temps pour comprendre.'},{key:'boussole',title:'La Boussole émotionnelle',text:'Un temps pour agir.'},{key:'atelier',title:'Ateliers',text:'Un temps pour pratiquer.'}]}]};
function App(){const[value,setValue]=useState(initial),[disabled,setDisabled]=useState(false),[mode,setMode]=useState('page');return <><div className="admin-actions"><button onClick={()=>setDisabled(!disabled)}>Basculer lecture seule</button><button onClick={()=>setMode('library')}>Médiathèque générale</button><button onClick={()=>setMode('page')}>Éditer la page</button></div>{mode==='library'?<MediaLibrary/>:<ContentForm kind="page" value={value} onChange={setValue} people={[]} categories={[]} statistics={[]} onNavigate={()=>{}} disabled={disabled}/>}<output id="snapshot" hidden>{JSON.stringify(value)}</output></>};createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:resolve('apps/web/src/admin'),loader:'tsx'},bundle:true,write:false,outfile:'ui.js',format:'esm',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const assets=Object.fromEntries(bundle.outputFiles.map(file=>['/'+basename(file.path),file.text]));
const server=createServer((request,response)=>{
 const path=new URL(request.url,'http://localhost').pathname;
 if(assets[path]){response.setHeader('content-type',path.endsWith('.css')?'text/css':'text/javascript');response.end(assets[path]);return;}
 response.setHeader('content-type','text/html;charset=utf-8');response.end('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Plaquettes — recette</title><link rel="stylesheet" href="/ui.css"></head><body style="margin:0"><main class="admin-shell" style="display:block;padding:24px"><h1>Recette des documents</h1><div id="root"></div></main><script type="module" src="/ui.js"></script></body></html>');
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true}),cases=[];
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const first={id:'11111111-1111-4111-8111-111111111111',originalFilename:'Plaquette-conférence.pdf',mimeType:'application/pdf',size:1024,altText:'',url:'/media/11111111-1111-4111-8111-111111111111/',createdAt:'2026-12-03T10:00:00.000Z',updatedAt:'2026-12-03T10:00:00.000Z',canEdit:false,canReplace:true,pageCount:2};
  const second={...first,id:'22222222-2222-4222-8222-222222222222',originalFilename:'Boussole.pdf',url:'/media/22222222-2222-4222-8222-222222222222/',canEdit:true};
  const image={...first,id:'33333333-3333-4333-8333-333333333333',originalFilename:'Portrait.jpg',mimeType:'image/jpeg',url:'/media/33333333-3333-4333-8333-333333333333/',canEdit:true};
  let rows=[first,second,image],replacementAttempts=0,replacementKey,uploadCount=0;
  await context.route('**/api/admin/**',async route=>{
   const request=route.request(),url=new URL(request.url());
   assert(url.pathname.startsWith('/api/admin/media/'),'No article or page created by the library fixture');
   const reply=value=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(value)});
   if(request.method()==='GET'){
    const id=url.pathname.split('/')[4];
    if(id)return reply(rows.find(row=>row.id===id));
    const kind=url.searchParams.get('kind');return reply({items:rows.filter(row=>kind==='pdf'?row.mimeType==='application/pdf':kind==='image'?row.mimeType.startsWith('image/'):true),hasMore:false});
   }
   assert.equal(request.method(),'POST');const body=request.postDataBuffer().toString('utf8');
   if(url.pathname.endsWith('/replace/')){
    replacementAttempts++;assert.match(body,/name="confirmReferences"\r?\n\r?\ntrue/);
    const key=body.match(/name="idempotencyKey"\r?\n\r?\n([^\r\n]+)/)?.[1];assert.match(key,/^[a-f0-9-]{36}$/);
    if(replacementAttempts===1){replacementKey=key;rows[0]={...first,originalFilename:'Plaquette-conférence-v2.pdf',updatedAt:'2026-12-04T10:00:00.000Z'};return route.abort('failed');}
    assert.equal(key,replacementKey,'Retry keeps its original key');return reply(rows[0]);
   }
   uploadCount++;assert.match(body,/filename="Boussole-nouvelle.pdf"/);assert.match(body,/name="idempotencyKey"/);
   const uploaded={...second,id:'44444444-4444-4444-8444-444444444444',url:'/media/44444444-4444-4444-8444-444444444444/',originalFilename:'Boussole-nouvelle.pdf'};rows.push(uploaded);return reply(uploaded);
  });
  await page.goto(origin);
  const group=page.locator('details').filter({has:page.locator('summary',{hasText:'Trois formats pour apprendre et agir'})});await group.locator('summary').click();
  const cards=group.locator('.admin-repeat-item'),snapshot=async()=>JSON.parse(await page.locator('#snapshot').textContent());
  const original=await snapshot();await expect(cards).toHaveCount(3);
  const card=cards.nth(0);await card.getByRole('button',{name:'Choisir un PDF',exact:true}).click();
  let picker=page.getByRole('dialog',{name:'Choisir le document à télécharger'});
  await expect(picker.getByLabel('Fichiers PDF à importer')).toHaveAttribute('accept','.pdf,application/pdf');
  await expect(picker.getByRole('button',{name:'Sélectionner Portrait.jpg',exact:true})).toHaveCount(0);
  await picker.getByRole('button',{name:'Sélectionner Plaquette-conférence.pdf',exact:true}).click();
  assert.equal((await snapshot()).sections[0].items[0].download.allowDownload,false);
  await expect(card.getByLabel(/^Libellé du bouton/)).toHaveValue('Télécharger la plaquette');
  await card.getByLabel(/^Libellé du bouton/).fill('Découvrir la conférence');
  await card.getByRole('checkbox').check();
  await expect(card.getByRole('link',{name:/Voir le PDF/})).toHaveAttribute('href',first.url+'?inline=1');
  await expect(card.getByRole('link',{name:/Voir le PDF/})).toHaveAttribute('target','_blank');
  await card.getByRole('button',{name:'Choisir un autre PDF',exact:true}).click();
  picker=page.getByRole('dialog',{name:'Choisir le document à télécharger'});await picker.getByRole('button',{name:'Sélectionner Boussole.pdf',exact:true}).click();
  assert.equal((await snapshot()).sections[0].items[0].download.allowDownload,false,'Another file requires fresh consent');
  await expect(card.getByLabel(/^Libellé du bouton/)).toHaveValue('Découvrir la conférence');
  await card.getByRole('checkbox').check();
  await page.getByRole('button',{name:'Basculer lecture seule',exact:true}).click();
  await expect(card.getByLabel(/^Libellé du bouton/)).toBeDisabled();await expect(card.getByRole('checkbox')).toBeDisabled();await expect(card.getByRole('button',{name:'Retirer le document',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:'Basculer lecture seule',exact:true}).click();
  const axe=await new AxeBuilder({page}).include('.admin-document-picker').analyze();assert.deepEqual(axe.violations.map(v=>v.id),[]);
  await card.locator('.admin-document-picker').screenshot({path:resolve(output,`card-${width}.png`)});
  await card.getByRole('button',{name:'Retirer le document',exact:true}).click();assert.deepEqual(await snapshot(),original);
  await page.getByRole('button',{name:'Médiathèque générale',exact:true}).click();
  await page.getByRole('combobox',{name:'Type de fichier',exact:true}).selectOption('pdf');
  await expect(page.getByRole('button',{name:'Ouvrir Portrait.jpg',exact:true})).toHaveCount(0);
  await page.getByLabel('Fichiers PDF à importer').setInputFiles({name:'Boussole-nouvelle.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 fixture')});
  await page.getByRole('button',{name:'Importer les fichiers',exact:true}).click();
  await expect(page.getByRole('button',{name:'Ouvrir Boussole-nouvelle.pdf',exact:true})).toBeVisible();assert.equal(uploadCount,1);
  await page.getByRole('button',{name:'Ouvrir Plaquette-conférence.pdf',exact:true}).click();
  const detail=page.getByRole('dialog',{name:'Détails du média',exact:true});
  await expect(detail.getByLabel('Texte alternatif',{exact:true})).toHaveCount(0);await expect(detail.getByRole('button',{name:'Supprimer si inutilisé',exact:true})).toHaveCount(0);
  await detail.getByLabel('Remplacer le fichier',{exact:true}).setInputFiles({name:'Plaquette-conférence-v2.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 newer fixture')});
  await expect(detail.getByRole('button',{name:'Vérifier le remplacement',exact:true})).toBeDisabled();
  await detail.getByRole('checkbox').check();await detail.getByRole('button',{name:'Vérifier le remplacement',exact:true}).click();
  let confirm=page.getByRole('alertdialog',{name:'Remplacer ce fichier ?',exact:true});await expect(confirm).toContainText('immédiatement');await confirm.getByRole('button',{name:'Confirmer le remplacement',exact:true}).click();
  await expect(detail.getByRole('alert')).toContainText('connexion');
  await detail.getByRole('button',{name:'Vérifier le remplacement',exact:true}).click();
  confirm=page.getByRole('alertdialog',{name:'Remplacer ce fichier ?',exact:true});await confirm.getByRole('button',{name:'Confirmer le remplacement',exact:true}).click();
  await expect(detail).toContainText('Son lien reste identique');
  await expect(detail.getByRole('link',{name:/Ouvrir le fichier/})).toHaveAttribute('href',first.url+'?inline=1');
  await expect(detail.getByRole('heading',{name:'Plaquette-conférence-v2.pdf',exact:true})).toBeVisible();
  assert.equal(replacementAttempts,2);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await detail.screenshot({path:resolve(output,`replacement-${width}.png`)});
  assert.deepEqual(errors,[]);cases.push({width,addChooseRemove:true,freshConsent:true,readonly:true,pdfUploadWithoutArticle:true,sharedPdfReplacement:true,retrySameKey:true,stableLink:true,axeViolations:0,overflow:false});
  await context.close();
 }
 await writeFile(resolve(output,'report.json'),JSON.stringify({cases},null,2)+'\n');console.log(JSON.stringify({status:'passed',cases}));
}finally{await browser.close();await new Promise(done=>server.close(done));}
