/** Local acceptance: real auth/HTTP/SSR, isolated PostgreSQL and private S3 protocol fixture. No external email. */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {createServer as createProbe} from 'node:net';
import {spawn} from 'node:child_process';
import {loadEnvFile} from 'node:process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium,request,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {closeDatabase,getPool} from '../apps/web/src/server/db';
import {migrateDatabase} from '../apps/web/src/server/db/migrate';
import {seedDocuments} from '../apps/web/src/server/content/repository';
import {prepareSeedPlan} from '../apps/web/src/server/content/seed-plan';
import {demoContent} from '../apps/web/src/lib/cms/demo';
import type {ContentDetail} from '../apps/web/src/server/content/models';
import type {MediaDto} from '../apps/web/src/server/media/service';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
try{loadEnvFile(resolve('apps/web/.env'));}catch{/* Explicit CI environment. */}
const source=process.env.DATABASE_URL!;assert(['localhost','127.0.0.1'].includes(new URL(source).hostname));
const name='calas_downloads_http_'+randomUUID().replaceAll('-',''),userId=randomUUID(),otherId=randomUUID(),password=randomBytes(32).toString('base64url'),email='downloads-'+randomUUID()+'@example.test';
const base='http://localhost:4358',objects=new Map<string,{bytes:Buffer;type:string}>();
await new Promise<void>((done,fail)=>{const probe=createProbe();probe.once('error',()=>fail(new Error('Port4358 must be free')));probe.listen(4358,'127.0.0.1',()=>probe.close(()=>done()));});
const report={status:'running',checks:[] as string[],errors:[] as string[],externalRequests:0,externalEmails:0};
const output=resolve('artifacts/page-downloads-http');await mkdir(output,{recursive:true});
const s3=createServer(async(req,res)=>{
 if(!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 ')){res.writeHead(403);res.end();return;}
 const key=decodeURIComponent(new URL(req.url!,'http://localhost').pathname.replace(/^\/private-test\//,''));
 if(req.method==='PUT'){const chunks:Buffer[]=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>21*1024*1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}objects.set(key,{bytes:Buffer.concat(chunks),type:String(req.headers['content-type'])});res.writeHead(200,{ETag:'"fixture"'});res.end();return;}
 const item=objects.get(key);if(req.method==='GET'&&item){res.writeHead(200,{'Content-Type':item.type,'Content-Length':String(item.bytes.length)});res.end(item.bytes);return;}
 if(req.method==='HEAD'){res.writeHead(200);res.end();return;}res.writeHead(404);res.end();
});
await new Promise<void>(done=>s3.listen(0,'127.0.0.1',done));const address=s3.address();assert(address&&typeof address!=='string');
const clients:Awaited<ReturnType<typeof request.newContext>>[]=[];
let server:ReturnType<typeof spawn>|undefined,browser:Awaited<ReturnType<typeof chromium.launch>>|undefined,created=false;
const pass=(text:string)=>{report.checks.push(text);console.log(text);};
try{
 await getPool().query(`CREATE DATABASE "${name}"`);created=true;await closeDatabase();const local=new URL(source);local.pathname='/'+name;
 Object.assign(process.env,{DATABASE_URL:local.href,SITE_ENV:'staging',CONTENT_MODE:'database',SITE_URL:base,BETTER_AUTH_URL:base,HOST:'127.0.0.1',PORT:'4358',BETTER_AUTH_SECRET:randomBytes(32).toString('hex'),AUTH_TEST_PASSWORD_ONLY_USER_ID:userId,AUTH_MAIL_TRANSPORT:'disabled',ALLOW_REAL_EMAIL:'false',OUTREACH_MAIL_TRANSPORT:'simulation',OUTREACH_RUNNER_ENABLED:'false',CONFERENCE_RETENTION_ENABLED:'false',TRUST_RAILWAY_PROXY:'false',PUBLIC_SITE_ALIAS:'',S3_ENDPOINT:`http://127.0.0.1:${address.port}`,S3_BUCKET:'private-test',S3_REGION:'test',S3_ACCESS_KEY_ID:'fixture',S3_SECRET_ACCESS_KEY:'fixture-secret',S3_FORCE_PATH_STYLE:'true'});
 for(const key of Object.keys(process.env).filter(key=>key.startsWith('SMTP_')||key.startsWith('STATUS_S3_')))delete process.env[key];
 await migrateDatabase(resolve('drizzle'));await seedDocuments(prepareSeedPlan(demoContent).entries,{publish:true});
 const requireWeb=createRequire(resolve('apps/web/package.json'));const {hashPassword}=await import(pathToFileURL(requireWeb.resolve('better-auth/crypto')).href);
 await getPool().query("INSERT INTO auth_user(id,name,email,email_verified,role,disabled,two_factor_enabled) VALUES($1,'Recette PDF',$2,true,'administrator',false,false),($3,'Autre propriétaire','other-pdf@example.test',true,'administrator',false,true)",[userId,email,otherId]);
 await getPool().query("INSERT INTO auth_account(id,account_id,provider_id,user_id,password) VALUES($1,$2,'credential',$2,$3)",[randomUUID(),userId,await hashPassword(password)]);
 server=spawn(process.execPath,['dist/start.mjs'],{cwd:resolve('apps/web'),env:process.env,stdio:'ignore',windowsHide:true});
 let ready=false;for(let i=0;i<100;i++){if(server.exitCode!==null)break;ready=await fetch(base+'/api/health/').then(r=>r.ok,()=>false);if(ready)break;await new Promise(done=>setTimeout(done,200));}assert(ready,'Build standalone before running');
 const admin=await request.newContext({baseURL:base,extraHTTPHeaders:{Origin:base}}),anon=await request.newContext({baseURL:base});clients.push(admin,anon);
 assert.equal((await admin.post('/api/auth/sign-in/email/',{data:{email,password}})).status(),200);
 const json=async<T>(r:Awaited<ReturnType<typeof admin.get>>):Promise<T>=>{assert(r.ok(),'HTTP '+r.status());assert.match(r.headers()['cache-control']??'',/no-store/);return r.json();};
 const pdf=await readFile(resolve('artifacts/pdf-import/fixtures/texte.pdf')),pdf2=Buffer.concat([pdf,Buffer.from('\n% Replacement fixture\n')]);
 const multipart={file:{name:'plaquette.pdf',mimeType:'application/pdf',buffer:pdf},idempotencyKey:randomUUID()};
 assert.equal((await anon.post('/api/admin/media/',{multipart})).status(),401);
 assert.equal((await admin.post('/api/admin/media/',{multipart,headers:{Origin:'https://outside.example'}})).status(),403);
 const media=await json<MediaDto>(await admin.post('/api/admin/media/',{multipart}));
 assert.equal((await json<MediaDto>(await admin.post('/api/admin/media/',{multipart}))).id,media.id);
 assert.equal((await anon.get(media.url+'?inline=1')).status(),404);assert.equal(objects.size,1);
 const list=await json<{items:ContentDetail[]}>(await admin.get('/api/admin/content/pages/'));const selected=list.items.find(p=>p.slug==='equipes')!;assert(selected);
 const path=`/api/admin/content/pages/${selected.id}/`;
 let detail=await json<ContentDetail>(await admin.get(path));
 const content=structuredClone(detail.content) as any;const formats=content.sections.find((s:any)=>s.key==='formats');assert(formats?.items.length===3);
 formats.items[0].download={file:{mediaId:media.id},label:'Télécharger la plaquette',allowDownload:false};
 const save=async()=>{detail=await json<ContentDetail>(await admin.put(path,{data:{content,expectedVersion:detail.version}}));};
 const publish=async()=>{detail=await json<ContentDetail>(await admin.post(path+'publish/',{data:{expectedVersion:detail.version}}));};
 await save();await publish();assert.equal((await anon.get(media.url)).status(),404);assert(!(await(await anon.get('/equipes/')).text()).includes(media.id));
 formats.items[0].download.allowDownload=true;await save();assert.equal((await anon.get(media.url)).status(),404);
 await publish();const publicPdf=await anon.get(media.url+'?inline=1');assert.equal(publicPdf.status(),200);assert.deepEqual(await publicPdf.body(),pdf);assert.match(publicPdf.headers()['content-disposition'],/^inline;/);assert.match(publicPdf.headers()['content-security-policy'],/sandbox/);assert.match((await anon.get(media.url)).headers()['content-disposition'],/^attachment;/);
 pass('Auth/origin, idempotent private import, separate consent and publication, inline PDF bytes');
 // Full Chromium uses its PDF viewer; the headless-shell build downloads PDFs.
 browser=await chromium.launch({channel:'chromium',headless:true});
 for(const [width,js] of [[1440,true],[390,true],[390,false]] as const){
  const context=await browser.newContext({viewport:{width,height:960},javaScriptEnabled:js,reducedMotion:'reduce'});
  await context.route('**/*',route=>{if(new URL(route.request().url()).origin!==base){report.externalRequests++;return route.abort();}return route.continue();});
  const page=await context.newPage();page.on('pageerror',error=>report.errors.push(error.message));await page.goto(base+'/equipes/');
  const section=page.locator('#section-formats'),link=section.getByRole('link',{name:/Télécharger la plaquette/});await expect(link).toHaveCount(1);await expect(link).toHaveAttribute('target','_blank');await expect(link).toHaveAttribute('href',media.url+'?inline=1');await expect(link).toHaveAttribute('rel',/noopener/);await link.scrollIntoViewIfNeeded();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(js){assert.deepEqual((await new AxeBuilder({page}).include('#section-formats').analyze()).violations.map(v=>v.id),[]);const popupPromise=page.waitForEvent('popup');await link.click();const popup=await popupPromise;await expect(popup).toHaveURL(base+media.url+'?inline=1');await popup.close();}
  await section.screenshot({path:resolve(output,`formats-${width}-${js?'js':'no-js'}.png`)});await context.close();
 }
 pass('SSR card button desktop/mobile/no-JS, accessible new tab, same-origin PDF, no overflow');
 await getPool().query('UPDATE media SET created_by=$1 WHERE id=$2',[otherId,media.id]);await getPool().query("UPDATE auth_user SET role='editor' WHERE id=$1",[userId]);
 const shared=await json<MediaDto>(await admin.get('/api/admin/media/'+media.id+'/'));assert.equal(shared.canEdit,false);assert.equal(shared.canReplace,true);
 const replacement={file:{name:'plaquette-v2.pdf',mimeType:'application/pdf',buffer:pdf2},expectedUpdatedAt:shared.updatedAt,idempotencyKey:randomUUID()};
 assert.equal((await admin.post(`/api/admin/media/${media.id}/replace/`,{multipart:replacement})).status(),409);
 const replaced=await json<MediaDto>(await admin.post(`/api/admin/media/${media.id}/replace/`,{multipart:{...replacement,confirmReferences:'true'}}));assert.equal(replaced.id,media.id);assert.equal(replaced.url,media.url);assert.deepEqual(await(await anon.get(media.url+'?inline=1')).body(),pdf2);assert.equal(objects.size,2);
 assert.equal((await admin.post(`/api/admin/media/${media.id}/replace/`,{multipart:{...replacement,idempotencyKey:randomUUID(),confirmReferences:'true'}})).status(),409);
 assert.equal((await json<MediaDto>(await admin.post(`/api/admin/media/${media.id}/replace/`,{multipart:{...replacement,confirmReferences:'true'}}))).updatedAt,replaced.updatedAt);
 pass('Editor replaces a published shared PDF after confirmation, same URL, replay and stale version protection');
 delete formats.items[0].download;detail=await json<ContentDetail>(await admin.get(path));await save();assert.equal((await anon.get(media.url)).status(),200);await publish();assert.equal((await anon.get(media.url+'?inline=1')).status(),404);assert.equal((await admin.get('/api/admin/media/'+media.id+'/')).status(),404);
 await getPool().query("UPDATE auth_user SET role='administrator' WHERE id=$1",[userId]);assert.equal((await admin.delete('/api/admin/media/'+media.id+'/',{data:{expectedUpdatedAt:replaced.updatedAt}})).status(),409);
 pass('Removing the published download revokes anonymous access and historical references prevent deletion');
 assert.deepEqual(report.errors,[]);assert.equal(report.externalRequests,0);report.status='passed';await admin.post('/api/auth/sign-out/',{data:{}});
}catch(error){report.errors.push((error as Error).message);throw error;}
finally{
 await browser?.close();await Promise.all(clients.map(c=>c.dispose()));
 if(server&&server.exitCode===null){server.kill();await new Promise(done=>{server!.once('exit',done);setTimeout(done,3000);});}
 await new Promise<void>(done=>s3.close(()=>done()));await closeDatabase();process.env.DATABASE_URL=source;
 if(created)await getPool().query(`DROP DATABASE "${name}" WITH (FORCE)`);await closeDatabase();
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');
}
