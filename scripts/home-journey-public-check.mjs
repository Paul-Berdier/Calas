// Read-only public checks. No forms, email, analytics writes or CMS mutations.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {resolve} from 'node:path';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const local=process.argv.includes('--local');
const base=local?'http://127.0.0.1:4349':process.argv[2];
assert(base==='https://www.calas-conseil.fr'||base==='http://127.0.0.1:4349');
const output=resolve('artifacts/home-journey',local?'public-local':'public-production');
await mkdir(output,{recursive:true});
const report={base,at:new Date().toISOString(),checks:[],errors:[],status:'running'};
let server,browser;
try{
 if(local){
  assert.equal(await fetch(base+'/api/health/',{signal:AbortSignal.timeout(700)}).then(()=>true,()=>false),false,'Port must be free');
  server=spawn(process.execPath,['dist/server/entry.mjs'],{cwd:resolve('apps/web'),env:{...process.env,HOST:'127.0.0.1',PORT:'4349',CONTENT_MODE:'demo',SITE_ENV:'test',SITE_URL:base,BETTER_AUTH_URL:base,ALLOW_REAL_EMAIL:'false'},windowsHide:true,stdio:'ignore'});
  let ready=false;
  for(let i=0;i<80;i++){
   if(server.exitCode!==null)throw new Error('Standalone stopped');
   ready=await fetch(base+'/api/health/',{signal:AbortSignal.timeout(700)}).then(response=>response.ok,()=>false);
   if(ready)break;await new Promise(done=>setTimeout(done,250));
  }
  assert(ready,'Standalone ready');
 }
 browser=await chromium.launch({headless:true});
 for(const [name,js,motion,widths] of [['no-js',false,'reduce',[1440,1280,1199,1024,768,390,320]],['reduced',true,'reduce',[1440,390]],['motion',true,'no-preference',[1440,390]]]){
  const context=await browser.newContext({javaScriptEnabled:js,reducedMotion:motion,serviceWorkers:'block'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===base&&['GET','HEAD'].includes(route.request().method())?route.continue():route.abort());
  const page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',error=>report.errors.push(error.message));
  for(const width of widths){
   await page.setViewportSize({width,height:960});
   assert.equal((await page.goto(base+'/',{waitUntil:'networkidle'})).status(),200);
   await page.evaluate(()=>document.fonts.ready);
   const section=page.locator('#chemin'),bridge=section.locator('.journey-bridge'),cards=section.locator('.journey-card');
   await expect(cards).toHaveCount(3);
   await expect(bridge).toHaveCount(1);
   await expect(bridge.getByRole('heading')).toHaveText("Le pont : des rituels d'espaces de parole");
   await expect(bridge.locator('em')).toHaveText('On commence par les outils, puis on installe les rituels.');
   await expect(bridge.locator('a,button')).toHaveCount(0);
   assert.deepEqual(await section.locator('.journey-cards').evaluate(el=>Array.from(el.children).map(child=>child.tagName)),['A','A','ASIDE','A']);
   await expect(cards.nth(1).locator('h3')).toHaveText('Outiller et réguler');
   await expect(cards.nth(2).locator('h3')).toHaveText('Transformer et pérenniser');
   await bridge.scrollIntoViewIfNeeded();
   await expect(bridge).toBeVisible();
   if(js)await expect(bridge).toHaveCSS('opacity','1');
   const geometry=await section.evaluate(el=>{
    const nodes=[...el.querySelector('.journey-cards').children];
    return {overflow:document.documentElement.scrollWidth>innerWidth+1,boxes:nodes.map(n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,overflow:[...n.querySelectorAll('h3,p,.journey-link')].some(child=>child.scrollWidth>child.clientWidth+1)};}),arrowHidden:el.querySelector('.journey-bridge-arrow').getAttribute('aria-hidden')};
   });
   assert(!geometry.overflow,'No page overflow');assert(geometry.boxes.every(b=>!b.overflow),'No card/bridge overflow');assert.equal(geometry.arrowHidden,'true');
   const [a,b,c,d]=geometry.boxes;
   if(width>=1200){assert(a.x<b.x&&b.x<c.x&&c.x<d.x,'Bridge between cards2 and3');assert(Math.abs(a.y-b.y)<1,'Aligned cards within a subpixel');}
   else assert(a.y+a.height<=b.y+1&&b.y+b.height<=c.y+1&&c.y+c.height<=d.y+1,'Vertical reading order');
   if(name==='reduced'){
    const axe=await new AxeBuilder({page}).include('#chemin').analyze();assert.deepEqual(axe.violations.map(v=>({id:v.id,impact:v.impact})),[]);
   }
   if(name==='no-js'&&[1440,1024,390].includes(width))await section.screenshot({path:resolve(output,`journey-${width}.png`)});
   report.checks.push({name,width,threeCards:true,bridgePosition:true,noOverflow:true,quote:true});
  }
  await context.close();
 }
 assert.deepEqual(report.errors,[]);report.status='passed';console.log(JSON.stringify({status:report.status,checks:report.checks.length,base}));
}catch(error){report.status='failed';report.errors.push(error.message);throw error;}
finally{await browser?.close();server?.kill();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');}
