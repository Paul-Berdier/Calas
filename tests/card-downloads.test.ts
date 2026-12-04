import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {loadEnvFile} from 'node:process';
import {fileURLToPath} from 'node:url';
import type {ContentDownload,Section} from '../apps/web/src/lib/cms/types';
import {demoContent} from '../apps/web/src/lib/cms/demo';
import {ContentError,parseContent,type EditorialActor} from '../apps/web/src/server/content/models';
import {prepareSeedPlan} from '../apps/web/src/server/content/seed-plan';
import {closeDatabase,getPool} from '../apps/web/src/server/db';
import {migrateDatabase} from '../apps/web/src/server/db/migrate';
import {getContent,isMediaPublished,listRevisions,mediaIsReferenced,publishContent,readSiteContent,saveContent,seedDocuments} from '../apps/web/src/server/content/repository';

const entries=prepareSeedPlan(demoContent).entries;
const equipes=entries.find(entry=>entry.kind==='page'&&entry.content.slug==='equipes')!;
const managers=entries.find(entry=>entry.kind==='page'&&entry.content.slug==='managers')!;
function withDownloads(content:Record<string,unknown>,downloads:Array<ContentDownload|undefined>){
 const next=structuredClone(content);
 const section=(next.sections as Section[]).find(value=>value.items?.length)!;
 downloads.forEach((download,index)=>{if(download)section.items![index].download=download;else delete section.items![index].download;});
 return next;
}
const download=(id:string,allowDownload=true):ContentDownload=>({file:{mediaId:id},label:'Télécharger la plaquette',allowDownload});
const card=(content:{sections:Section[]},index=0)=>content.sections.find(section=>section.items?.length)!.items![index];
const code=(expected:string)=>(error:unknown)=>error instanceof ContentError&&error.code===expected;

test('les documents des cartes sont facultatifs, bornés et nécessitent une autorisation explicite',()=>{
 assert.deepEqual(parseContent('page',equipes.content),equipes.content);
 const file=download(randomUUID());
 assert.deepEqual(card(parseContent('page',withDownloads(equipes.content,[file])) as {sections:Section[]}).download,file);
 const invalid=[
  {...file,label:''},{...file,label:' '.repeat(5)},{...file,label:'x'.repeat(121)},
  {...file,allowDownload:undefined},{...file,allowDownload:'true'},
  {...file,file:{mediaId:'https://remote.test/file.pdf'}},{...file,file:{mediaId:randomUUID(),mimeType:'image/png'}},
  {...file,file:{mediaId:randomUUID(),url:'https://remote.test/file.pdf'}},
 ];
 for(const value of invalid)assert.throws(()=>parseContent('page',withDownloads(equipes.content,[value as ContentDownload])),ContentError);
 const home=structuredClone(entries.find(entry=>entry.kind==='home')!.content);
 (home.reasons as Array<Record<string,unknown>>)[0].download=file;
 assert.throws(()=>parseContent('home',home),ContentError,'The field belongs to page section items only');
});

try{loadEnvFile(fileURLToPath(new URL('../apps/web/.env',import.meta.url)));}catch{/* CI supplies its environment. */}
const originalUrl=process.env.DATABASE_URL,originalEnvironment=process.env.SITE_ENV;
test('PDF des cartes : révisions, grants et références réels en base isolée',{skip:!originalUrl,timeout:120_000},async suite=>{
 const origin=new URL(originalUrl!);assert(['127.0.0.1','localhost','postgres'].includes(origin.hostname));
 const databaseName=`calas_card_pdf_${randomUUID().replaceAll('-','')}`;
 assert.match(databaseName,/^calas_card_pdf_[a-f0-9]{32}$/);
 await getPool().query(`CREATE DATABASE "${databaseName}"`);await closeDatabase();
 const isolated=new URL(originalUrl!);isolated.pathname='/'+databaseName;process.env.DATABASE_URL=isolated.toString();process.env.SITE_ENV='test';
 const admin:EditorialActor={id:'card-admin',name:'Administrateur de recette',role:'administrator'};
 const editor:EditorialActor={id:'card-editor',name:'Éditrice de recette',role:'editor'};
 const colleague:EditorialActor={id:'card-colleague',name:'Autre éditrice',role:'editor'};
 const privatePdf=randomUUID(),pdf=randomUUID(),secondPdf=randomUUID(),image=randomUUID();
 try{
  await migrateDatabase(fileURLToPath(new URL('../drizzle',import.meta.url)));
  for(const actor of [admin,editor,colleague])await getPool().query('INSERT INTO auth_user (id,name,email,email_verified,role,two_factor_enabled) VALUES ($1,$2,$3,true,$4,true)',[actor.id,actor.name,actor.id+'@example.test',actor.role]);
  await seedDocuments(entries,{publish:true});
  for(const [id,mime,owner] of [[privatePdf,'application/pdf',admin.id],[pdf,'application/pdf',editor.id],[secondPdf,'application/pdf',editor.id],[image,'image/jpeg',editor.id]]){
   await getPool().query('INSERT INTO media (id,storage_key,upload_key,original_filename,mime_type,size_bytes,metadata,created_by) VALUES ($1,$2,$3,$4,$5,1000,$6,$7)',[id,'tests/'+id,'test:'+id,id+'.pdf',mime,{checksum:'test-only'},owner]);
  }
  const original=await getContent(equipes.id);
  await suite.test('un PDF privé d’autrui, une image et un fichier absent sont refusés',async()=>{
   await assert.rejects(saveContent(equipes.id,withDownloads(original.content,[download(privatePdf)]),original.version,editor),code('PRIVATE_MEDIA'));
   await assert.rejects(saveContent(equipes.id,withDownloads(original.content,[download(image)]),original.version,editor),code('INVALID_PDF'));
   await assert.rejects(saveContent(equipes.id,withDownloads(original.content,[download(randomUUID())]),original.version,editor),code('MISSING_MEDIA'));
   await assert.rejects(saveContent(equipes.id,{...withDownloads(original.content,[download(pdf)]),image:{mediaId:pdf,alt:'Un PDF ne sert pas d’image'}},original.version,editor),code('INVALID_IMAGE'));
   assert.equal((await getContent(equipes.id)).version,original.version);
  });
  await suite.test('un brouillon reste privé et un document publié sans autorisation est masqué',async()=>{
   const draft=await saveContent(equipes.id,withDownloads(original.content,[download(pdf)]),original.version,editor);
   assert.equal(await isMediaPublished(pdf,{download:true}),false);
   assert.equal(await mediaIsReferenced(pdf),true);
   assert.equal(card((await readSiteContent()).pages.find(page=>page.slug==='equipes')!).download,undefined);
   const preview=card((await readSiteContent({preview:true})).pages.find(page=>page.slug==='equipes')!).download!;
   assert.equal(preview.file.mediaId,pdf);assert.equal(preview.file.mimeType,'application/pdf');
   const disabled=await saveContent(equipes.id,withDownloads(original.content,[download(pdf,false)]),draft.version,editor);
   await publishContent(equipes.id,disabled.version,editor);
   assert.equal(await isMediaPublished(pdf,{download:true}),false);
   assert.equal(card((await readSiteContent()).pages.find(page=>page.slug==='equipes')!).download,undefined);
   assert.equal(card((await readSiteContent({preview:true})).pages.find(page=>page.slug==='equipes')!).download?.allowDownload,false);
  });
  await suite.test('la publication autorisée ouvre le PDF et conserve les métadonnées réelles',async()=>{
   const before=await getContent(equipes.id);
   const saved=await saveContent(equipes.id,withDownloads(original.content,[download(pdf),download(pdf,false)]),before.version,editor);
   await publishContent(equipes.id,saved.version,editor);
   assert.equal(await isMediaPublished(pdf,{download:true}),true);
   const page=(await readSiteContent()).pages.find(page=>page.slug==='equipes')!;
   assert.equal(card(page).download?.file.originalFilename,pdf+'.pdf');
   assert.equal(card(page).download?.file.size,1000);
   assert.equal(card(page,1).download,undefined,'An authorized occurrence does not expose a disabled card');
   const manager=await getContent(managers.id);
   const reused=await saveContent(managers.id,withDownloads(manager.content,[download(pdf)]),manager.version,colleague);
   await publishContent(managers.id,reused.version,colleague);
  });
  await suite.test('changer le PDF en brouillon préserve l’ancien jusqu’à publication, puis les autres utilisations',async()=>{
   const before=await getContent(equipes.id);
   const changed=await saveContent(equipes.id,withDownloads(original.content,[download(secondPdf),undefined]),before.version,editor);
   assert.equal(await isMediaPublished(pdf,{download:true}),true);assert.equal(await isMediaPublished(secondPdf,{download:true}),false);
   await publishContent(equipes.id,changed.version,editor);
   assert.equal(await isMediaPublished(secondPdf,{download:true}),true);assert.equal(await isMediaPublished(pdf,{download:true}),true,'Another published page still uses the first PDF');
   const manager=await getContent(managers.id);
   const removed=await saveContent(managers.id,withDownloads(manager.content,[undefined]),manager.version,colleague);
   await publishContent(managers.id,removed.version,colleague);
   assert.equal(await isMediaPublished(pdf,{download:true}),false);assert.equal(await mediaIsReferenced(pdf),true);
  });
  await suite.test('la révocation résiste aux anciens grants et conserve l’historique',async()=>{
   const before=await getContent(equipes.id),history=await listRevisions(equipes.id);
   const revoked=await saveContent(equipes.id,withDownloads(original.content,[download(secondPdf,false)]),before.version,editor);
   await publishContent(equipes.id,revoked.version,editor);
   assert.equal(await isMediaPublished(secondPdf,{download:true}),false);
   await getPool().query('UPDATE media_references SET is_published=true,download_allowed=true WHERE media_id=ANY($1::uuid[])',[[pdf,secondPdf]]);
   assert.equal(await isMediaPublished(secondPdf,{download:true}),false,'A grant cannot override the current revision authorization');
   assert.equal(await isMediaPublished(pdf,{download:true}),false,'Historical references cannot grant access');
   const after=await listRevisions(equipes.id);
   assert.deepEqual(after.filter(revision=>history.some(old=>old.id===revision.id)),history);
   assert.equal(card((await readSiteContent()).pages.find(page=>page.slug==='equipes')!).download,undefined);
   const manager=await getContent(managers.id);
   await assert.rejects(saveContent(managers.id,withDownloads(manager.content,[download(secondPdf)]),manager.version,colleague),code('PRIVATE_MEDIA'));
  });
 }finally{
  await closeDatabase();process.env.DATABASE_URL=originalUrl;
  if(originalEnvironment===undefined)delete process.env.SITE_ENV;else process.env.SITE_ENV=originalEnvironment;
  await getPool().query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);await closeDatabase();
 }
});
