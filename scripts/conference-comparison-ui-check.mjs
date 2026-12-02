// Actual React screens with synthetic API responses. No database or production access.
import {build} from 'esbuild';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,basename} from 'node:path';
import assert from 'node:assert/strict';

const output=resolve('artifacts/conference-comparison-ui');await mkdir(output,{recursive:true});
const bundle=await build({stdin:{contents:`import React from'react';import{createRoot}from'react-dom/client';import{Conferences}from'./Conferences';import'./admin.css';createRoot(document.getElementById('root')).render(<Conferences/>);`,resolveDir:resolve('apps/web/src/admin'),loader:'tsx'},bundle:true,write:false,outfile:'ui.js',format:'esm',platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const assets=Object.fromEntries(bundle.outputFiles.map(file=>['/'+basename(file.path),file.text]));
const server=createServer((req,res)=>{const path=new URL(req.url,'http://localhost').pathname;if(assets[path]){res.setHeader('content-type',path.endsWith('.css')?'text/css':'text/javascript');res.end(assets[path]);return;}res.setHeader('content-type','text/html;charset=utf-8');res.end('<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Comparaison de conférences — recette</title><link rel="stylesheet" href="/ui.css"></head><body style="margin:0"><main class="admin-shell" style="display:block;padding:24px"><div id="root"></div></main><script type="module" src="/ui.js"></script></body></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({headless:true});
const id=value=>`11111111-1111-4111-8111-${String(value).padStart(12,'0')}`;
const titles=['Atelier de Lyon','Rencontre de Bordeaux','Petit groupe de Nantes','Session du Littoral'];
const sessions=Array.from({length:16},(_,index)=>({id:id(index+1),templateId:id(100),title:index<4?titles[index]:index===12?'Bilan ancien retrouvé':index>=14?`Répétition ${index-13}`:`Intervention ${index+1}`,code:'ABCD2345EFGH',rehearsal:index>=14,version:0,status:'ended',activeQuestionId:null,resultsVisible:false,questions:[],createdAt:`2026-11-${String(index+1).padStart(2,'0')}T09:00:00Z`,expiresAt:'2026-12-01T10:00:00Z'}));
let failComparison=false,failList=false,holdNext=false,releaseHeld,heldFinished=false,emptyQuestions=false,latest;
const comparisonRequests=[],listRequests=[],errors=[],external=[],writes=[],checks=[];
const makeComparison=ids=>{
 const chosen=ids.map(value=>sessions.find(item=>item.id===value));assert(chosen.every(Boolean));assert(chosen.every(item=>item.rehearsal===chosen[0].rehearsal));
 const counts=chosen.map(item=>item.id===id(3)?3:item.id===id(1)?20:10);
 const rates=chosen.map(item=>item.id===id(3)?[null,null,null]:[item.id===id(2)?80:50,60,0]);
 const data={sessions:chosen.map(item=>({...item,archived:item.id===id(13)})),referenceSessionId:ids[0],generatedAt:`2026-12-02T10:${String(comparisonRequests.length).padStart(2,'0')}:00Z`,questions:[],excluded:[{key:'absent',title:'Question absente d’un bilan',type:'single',reason:'not_common',message:'Cette question ou ses choix diffèrent entre les sessions.',sessionIds:[ids[0]]},{key:'duplicate',title:'Question présente deux fois',type:'single',reason:'ambiguous',message:'Cette question apparaît plusieurs fois dans une session : rapprochement ambigu.',sessionIds:[ids.at(-1)]}],csv:`\uFEFF"sessions";"instantané"\r\n"${ids.join('|')}";"${comparisonRequests.length}"\r\n`};
 if(!emptyQuestions)data.questions=[{key:'common',title:'Quels signaux reconnaissez-vous dans votre travail ? Une question volontairement longue pour vérifier la lecture sur téléphone.',type:'multiple',options:[{label:'Les émotions et les ressentis au quotidien',exclusive:false},{label:'Les pensées',exclusive:false},{label:'Aucun de ces signaux',exclusive:true}],cells:chosen.map((item,index)=>({sessionId:item.id,questionId:id(200),responses:counts[index],suppressed:item.id===id(3),options:rates[index].map((percentage,optionIndex)=>({count:percentage===null?null:Math.round(percentage*counts[index]/100),percentage,deltaPoints:percentage===null||rates[0][optionIndex]===null?null:percentage-rates[0][optionIndex]}))}))}];
 return data;
};
try{
 for(const width of [1440,390]){
  failComparison=false;failList=false;holdNext=false;emptyQuestions=false;
  const context=await browser.newContext({viewport:{width,height:1000},reducedMotion:'reduce',acceptDownloads:true});const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||url.startsWith('blob:')||url.startsWith('data:'))return route.continue();external.push(url);return route.abort();});
  await page.route('**/api/**',async route=>{
   const req=route.request(),url=new URL(req.url());if(req.method()!=='GET'){writes.push(req.method());return route.fulfill({status:405,body:'{}'});}
   const send=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   if(url.pathname==='/api/admin/conferences/templates/')return send({items:[],total:0,offset:0,limit:12});
   if(url.pathname==='/api/admin/conferences/sessions/'){
    listRequests.push(Object.fromEntries(url.searchParams));
    if(failList&&url.searchParams.has('rehearsal'))return send({error:{message:'Recherche temporairement indisponible (recette).'}},503);
    const q=(url.searchParams.get('q')||'').toLocaleLowerCase('fr-FR'),mode=url.searchParams.get('rehearsal'),offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||12);
    const items=sessions.filter(item=>(mode===null||item.rehearsal===(mode==='true'))&&item.title.toLocaleLowerCase('fr-FR').includes(q));return send({items:items.slice(offset,offset+limit),total:items.length,offset,limit});
   }
   if(url.pathname==='/api/admin/conferences/comparison/'){
    const ids=url.searchParams.get('sessionIds').split(',');assert(ids.length>=2&&ids.length<=4);assert.equal(new Set(ids).size,ids.length);comparisonRequests.push(ids);
    if(failComparison)return send({error:{message:'Comparaison momentanément indisponible (recette).'}},503);
    const data=makeComparison(ids);
    if(holdNext){holdNext=false;heldFinished=false;await new Promise(resolve=>{releaseHeld=resolve;});try{await send(data);}catch{/* The browser cancelled this obsolete response. */}finally{heldFinished=true;}return;}
    latest=data;return send(data);
   }
   return send({error:{message:`Unexpected ${url.pathname}`}},404);
  });
  const visual=async label=>{const result=await new AxeBuilder({page}).analyze();assert.deepEqual(result.violations.map(item=>({id:item.id,nodes:item.nodes.map(node=>node.target)})),[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);await page.screenshot({path:resolve(output,`${label}-${width}.png`),fullPage:true});checks.push(`${label}-${width}`);};
  const checkSession=title=>page.getByRole('checkbox',{name:new RegExp(title)});
  await page.goto(origin);await page.getByRole('button',{name:'Comparer les sessions',exact:true}).click();
  await expect(checkSession(titles[0])).toBeVisible();await expect(page.getByRole('button',{name:'Comparer la sélection',exact:true})).toBeDisabled();await visual('initial');
  const before=comparisonRequests.length;await checkSession(titles[0]).focus();await page.keyboard.press('Space');await checkSession(titles[1]).check();await checkSession(titles[2]).check();await checkSession(titles[3]).check();await expect(checkSession('Intervention 5')).toBeDisabled();assert.equal(comparisonRequests.length,before);
  await page.getByRole('button',{name:`Retirer ${titles[3]} de la comparaison`,exact:true}).click();await page.getByRole('button',{name:'Suivantes',exact:true}).click();await checkSession('Bilan ancien retrouvé').check();await expect(page.getByText('13–14 sur 14',{exact:true})).toBeVisible();
  await page.getByRole('searchbox',{name:'Rechercher une session',exact:true}).fill('Bilan ancien');await expect(page.getByText('1–1 sur 1',{exact:true})).toBeVisible();assert.equal(comparisonRequests.length,before);checks.push(`selection-keyboard-pagination-search-max4-${width}`);
  await page.getByRole('button',{name:'Comparer la sélection',exact:true}).click();await expect(page.getByRole('heading',{name:'Comparaison affichée',exact:true})).toBeVisible();
  const displayed=page.locator('.comparison-table:visible, .comparison-mobile:visible');await expect(displayed.getByText('+30 points',{exact:true}).first()).toBeVisible();await expect(displayed.getByText('Masqué',{exact:true}).first()).toBeVisible();await expect(displayed.getByText('0 %',{exact:true}).first()).toBeVisible();await expect(page.getByRole('heading',{name:'Questions non comparées (2)',exact:true})).toBeVisible();
  assert.equal(await page.locator('.comparison-question').getByText(/null|NaN/).count(),0);await visual('results');
  const exportButton=page.getByRole('button',{name:'Exporter la comparaison CSV',exact:true}),payload=latest.csv,comparisonCount=comparisonRequests.length;
  const download=page.waitForEvent('download');await exportButton.click();assert.equal(await readFile(await(await download).path(),'utf8'),payload);assert.equal(comparisonRequests.length,comparisonCount);checks.push(`csv-is-displayed-snapshot-${width}`);
  await page.getByRole('searchbox',{name:'Rechercher une session',exact:true}).fill('Introuvable');await expect(page.getByRole('heading',{name:'Aucune session trouvée',exact:true})).toBeVisible();await expect(exportButton).toBeEnabled();await visual('empty-search-retains-results');
  await page.getByRole('button',{name:`Utiliser comme référence : ${titles[1]}`,exact:true}).click();await expect(exportButton).toBeDisabled();failComparison=true;
  await page.getByRole('button',{name:'Comparer la sélection',exact:true}).click();await expect(page.getByRole('button',{name:'Réessayer la comparaison',exact:true})).toBeVisible();await expect(page.locator('.comparison-session-summary>div').first()).toContainText(titles[0]);await expect(exportButton).toBeDisabled();await visual('comparison-failure');
  failComparison=false;await page.getByRole('button',{name:'Réessayer la comparaison',exact:true}).click();await expect(page.locator('.comparison-session-summary>div').first()).toContainText(titles[1]);await expect(exportButton).toBeEnabled();checks.push(`reference-explicit-request-error-retry-${width}`);
  holdNext=true;await page.getByRole('button',{name:'Actualiser',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Actualisation en cours'})).toBeVisible();await expect(exportButton).toBeDisabled();await expect.poll(()=>typeof releaseHeld).toBe('function');
  await page.getByRole('button',{name:`Retirer ${titles[1]} de la comparaison`,exact:true}).click();await expect(exportButton).toBeDisabled();const finish=releaseHeld;releaseHeld=undefined;finish();await expect.poll(()=>heldFinished).toBe(true);
  await page.getByRole('button',{name:'Comparer la sélection',exact:true}).click();await expect(page.locator('.comparison-session-summary>div').first()).toContainText(titles[0]);await expect(exportButton).toBeEnabled();checks.push(`pending-export-disabled-stale-response-ignored-${width}`);
  await page.getByRole('radio',{name:'Répétitions',exact:true}).check();await expect(checkSession('Répétition 1')).toBeVisible();await expect(page.getByRole('button',{name:'Comparer la sélection',exact:true})).toBeDisabled();await expect(exportButton).toBeDisabled();await expect(page.getByRole('heading',{name:'Comparaison affichée',exact:true})).toBeVisible();
  await checkSession('Répétition 1').check();await checkSession('Répétition 2').check();await page.getByRole('button',{name:'Comparer la sélection',exact:true}).click();await expect(page.locator('.comparison-session-summary>div').first()).toContainText('Répétition 1');checks.push(`rehearsals-never-mixed-${width}`);
  emptyQuestions=true;await page.getByRole('button',{name:'Actualiser',exact:true}).click();await expect(page.getByRole('heading',{name:'Aucune question commune à comparer',exact:true})).toBeVisible();await visual('no-common-questions');
  failList=true;await page.getByRole('searchbox',{name:'Rechercher une session',exact:true}).fill('Répétition');await expect(page.getByRole('button',{name:'Réessayer la recherche',exact:true})).toBeVisible();failList=false;await page.getByRole('button',{name:'Réessayer la recherche',exact:true}).click();await expect(checkSession('Répétition 1')).toBeVisible();checks.push(`list-error-retry-${width}`);
  await context.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.deepEqual(writes,[]);assert(listRequests.some(item=>Number(item.offset)===12&&item.rehearsal==='false'));assert(listRequests.some(item=>item.rehearsal==='true'));
 await writeFile(resolve(output,'report.json'),JSON.stringify({status:'passed',checkedAt:new Date().toISOString(),checks,comparisonRequests:comparisonRequests.length,pageErrors:errors,externalRequests:external,mutations:writes,productionAccess:false},null,2));
 console.log(JSON.stringify({status:'passed',checks:checks.length,report:resolve(output,'report.json')}));
}finally{releaseHeld?.();await browser.close();await new Promise(resolve=>server.close(resolve));}
