import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {loadEnvFile} from 'node:process';
import {basename,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import type {Actor} from '../apps/web/src/server/auth/permissions';
import type {ConferenceInput,ConferenceSlide,ConferenceTemplate} from '../apps/web/src/lib/conferences';
import {CONFERENCE_DOCUMENT_MAX_BYTES,stressConferencePreset} from '../apps/web/src/lib/conferences';
import {closeDatabase,getDb,getPool} from '../apps/web/src/server/db';
import {conferenceInputSchema,conferenceUpdateSchema,controlSchema} from '../apps/web/src/server/conferences/validation';
import {controlConferenceSession,createConferenceSession,createConferenceTemplate,getConferenceSession,getConferenceTemplate,getPublicConference,newParticipantToken,recordConferenceVote,updateConferenceTemplate} from '../apps/web/src/server/conferences/service';
import {callAgentTool} from '../apps/web/src/server/agent/tools';
import {readJson} from '../apps/web/src/server/http';

const root=fileURLToPath(new URL('../',import.meta.url)),require=createRequire(resolve(root,'apps/web/package.json'));
const {Pool}=require('pg');
const {migrate}=await import(pathToFileURL(require.resolve('drizzle-orm/node-postgres/migrator')).href);
try{loadEnvFile(resolve(root,'apps/web/.env'));}catch{/* Explicit runner configuration is sufficient. */}
const titleSlide=():ConferenceSlide=>({id:randomUUID(),kind:'title',title:'Introduction',body:'Présentation privée',notes:'Note strictement privée'});
function input():ConferenceInput{
 const question=stressConferencePreset().questions[0];question.explanation='Une explication à révéler après le vote.';
 return {title:'Présentation de recette',description:'Données fictives.',questions:[question],slides:[titleSlide(),{id:randomUUID(),kind:'question',title:'Question au public',notes:'Ne pas montrer cette note.',questionId:question.id},{id:randomUUID(),kind:'text',title:'Conclusion',body:'Merci.',notes:''}]};
}

test('presentation validation permits slides-only documents and rejects empty, ambiguous or unsafe shapes',()=>{
 assert(conferenceInputSchema.safeParse({title:'Support sans vote',description:'',questions:[],slides:[titleSlide()]}).success);
 const participation={id:randomUUID(),kind:'participation',title:'Participer à la conférence',body:'Rejoignez la session.',notes:'Consigne privée'};
 assert(conferenceInputSchema.safeParse({title:'Accès à la conférence',description:'',questions:[],slides:[participation]}).success);
 for(const change of [{code:'ABCD2345EFGH'},{url:'https://outside.example/'},{body:'x'.repeat(6001)},{notes:'x'.repeat(4001)}])assert(!conferenceInputSchema.safeParse({title:'Accès à la conférence',description:'',questions:[],slides:[{...participation,...change}]}).success);
 assert(conferenceInputSchema.safeParse(input()).success);
 assert(conferenceUpdateSchema.safeParse({title:'Ancien client',description:'',questions:[],version:0}).success,'The service validates omitted slides against the stored deck.');
 const value=input();
 for(const invalid of [
  {...value,questions:[],slides:[]},{...value,questions:[],slides:undefined},
  {...value,slides:[value.slides![0],value.slides![0]]},
  {...value,slides:[{...titleSlide(),id:value.questions[0].id}]},
  {...value,slides:[{id:randomUUID(),kind:'question',title:'',notes:'',questionId:randomUUID()}]},
  {...value,slides:[{...titleSlide(),html:'<script>unsafe</script>'}]},
  {...value,slides:[{id:randomUUID(),kind:'pdf',title:'PDF',notes:'',assetId:randomUUID(),page:0}]},
  {...value,slides:[{...titleSlide(),notes:'x'.repeat(4001)}]},
  {...value,slides:Array.from({length:81},titleSlide)},
  {...value,questions:[{...value.questions[0],explanation:'x'.repeat(4001)}]},
 ])assert(!conferenceInputSchema.safeParse(invalid).success);
 assert(!controlSchema.safeParse({version:0,action:'navigate'}).success);
 assert(controlSchema.safeParse({version:0,action:'navigate',slideId:randomUUID()}).success);
 assert(!controlSchema.safeParse({version:0,action:'navigate',slideId:randomUUID(),questionId:randomUUID()}).success);
});

test('the private JSON boundary accepts the full deck and question capacity even with escaped Unicode text',async()=>{
 const text=(length:number)=>'\u0001'.repeat(length);
 const value:ConferenceInput={title:text(180),description:text(1200),questions:Array.from({length:30},()=>({id:randomUUID(),title:text(700),type:'multiple',explanation:text(4000),options:Array.from({length:12},(_,i)=>({id:randomUUID(),label:text(238)+String(i).padStart(2,'0')}))})),slides:Array.from({length:80},()=>({id:randomUUID(),kind:'text',title:text(180),notes:text(4000),body:text(6000)}))};
 const json=JSON.stringify(value);assert(Buffer.byteLength(json)>6_000_000);assert(Buffer.byteLength(json)<CONFERENCE_DOCUMENT_MAX_BYTES);
 const request=new Request('http://localhost/api/admin/conferences/templates/',{method:'POST',headers:{'Content-Type':'application/json'},body:json});
 const parsed=await readJson(request,conferenceInputSchema,CONFERENCE_DOCUMENT_MAX_BYTES);assert.equal(parsed.slides?.length,80);assert.equal(parsed.questions.length,30);
 const tooLarge=new Request('http://localhost/api/admin/conferences/templates/',{method:'POST',headers:{'Content-Type':'application/json','Content-Length':String(CONFERENCE_DOCUMENT_MAX_BYTES+1)},body:'{}'});
 await assert.rejects(()=>readJson(tooLarge,conferenceInputSchema,CONFERENCE_DOCUMENT_MAX_BYTES),{status:413});
});

test('presentations, private assets, reveal races and safe migration on isolated PostgreSQL',{skip:process.env.RUN_CONFERENCE_INTEGRATION!=='1'},async t=>{
 const source=new URL(process.env.DATABASE_URL!);assert(['127.0.0.1','localhost','postgres'].includes(source.hostname));
 const name='calas_presentations_test_'+randomUUID().replaceAll('-',''),control=new Pool({connectionString:source.href,max:1});
 await control.query(`CREATE DATABASE "${name}"`);const isolated=new URL(source);isolated.pathname='/'+name;
 const before={DATABASE_URL:process.env.DATABASE_URL,SITE_ENV:process.env.SITE_ENV,BETTER_AUTH_SECRET:process.env.BETTER_AUTH_SECRET};
 Object.assign(process.env,{DATABASE_URL:isolated.href,SITE_ENV:'test',BETTER_AUTH_SECRET:'presentation-isolated-secret-'.repeat(3)});
 const actor:Actor={id:randomUUID(),name:'Éditrice de recette',email:'presentation@example.test',role:'editor'};
 let baseline:string|undefined;
 try{
  await mkdir(resolve(root,'.cache'),{recursive:true});baseline=await mkdtemp(resolve(root,'.cache/presentation-migrations-'));await mkdir(resolve(baseline,'meta'));
  const journal=JSON.parse(await readFile(resolve(root,'drizzle/meta/_journal.json'),'utf8')),entries=journal.entries.filter((entry:{idx:number})=>entry.idx<10);
  for(const entry of entries)await copyFile(resolve(root,`drizzle/${entry.tag}.sql`),resolve(baseline,`${entry.tag}.sql`));
  await writeFile(resolve(baseline,'meta/_journal.json'),JSON.stringify({...journal,entries}));await migrate(getDb(),{migrationsFolder:baseline});
  await getPool().query('INSERT INTO auth_user(id,name,email,email_verified,role) VALUES($1,$2,$3,true,$4)',[actor.id,actor.name,actor.email,actor.role]);
  const historical=input(),templateId=randomUUID(),visibleId=randomUUID(),hiddenId=randomUUID();
  await getPool().query('INSERT INTO conference_templates(id,title,description,questions,created_by) VALUES($1,$2,$3,$4,$5)',[templateId,'Historique','',JSON.stringify(historical.questions),actor.id]);
  for(const [id,visible] of [[visibleId,true],[hiddenId,false]] as const)await getPool().query("INSERT INTO conference_sessions(id,template_id,title,code,rehearsal,status,active_question_id,results_visible,questions,created_by,expires_at) VALUES($1,$2,'Historique',$3,false,'open',$4,$5,$6,$7,now()+interval '1 day')",[id,templateId,randomUUID().replaceAll('-','').slice(0,12).toUpperCase(),historical.questions[0].id,visible,JSON.stringify(historical.questions),actor.id]);
  await migrate(getDb(),{migrationsFolder:resolve(root,'drizzle')});
  await t.test('migration backfills only an observable revelation and closes its existing vote',async()=>{
   const visible=(await getConferenceSession(visibleId,actor)).session,hidden=(await getConferenceSession(hiddenId,actor)).session;
   assert.equal(visible.status,'closed');assert.equal(visible.version,1);assert.deepEqual(visible.revealedQuestionIds,[historical.questions[0].id]);assert.deepEqual(visible.slides,[]);
   assert.equal(hidden.status,'open');assert.equal(hidden.version,0);assert.deepEqual(hidden.revealedQuestionIds,[]);
   await assert.rejects(()=>controlConferenceSession(visibleId,{version:1,action:'open',questionId:historical.questions[0].id},actor),{status:409,code:'RESULTS_REVEALED'});
  });
  await t.test('UUID case cannot desynchronize JSON questions and slides from PostgreSQL state',async()=>{
   const original=input(),mixed=JSON.parse(JSON.stringify(original).replace(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/g,id=>id.toUpperCase()));
   const created=await createConferenceTemplate(mixed,actor);assert.deepEqual(created.questions,original.questions);assert.deepEqual(created.slides,original.slides);
   const current=await createConferenceSession({templateId:created.id.toUpperCase(),title:'UUID en majuscules',rehearsal:true,version:0},actor),q=current.questions[0],slide=current.slides.find(slide=>slide.kind==='question')!;
   await controlConferenceSession(current.id,{version:0,action:'navigate',slideId:slide.id.toUpperCase()},actor);
   await controlConferenceSession(current.id,{version:1,action:'open',questionId:q.id.toUpperCase()},actor);
   const token=newParticipantToken();await recordConferenceVote(current.code,token,{questionId:q.id.toUpperCase(),optionIds:[q.options[0].id.toUpperCase()]});
   await controlConferenceSession(current.id,{version:2,action:'reveal'},actor);const state=await getPublicConference(current.code,token);
   assert.equal(state.question?.id,q.id);assert.equal(state.result?.options[0].count,1);assert.deepEqual(state.selection,[q.options[0].id]);
  });
  const imageId=randomUUID(),pdfId=randomUUID();
  for(const [id,mime,width,height,pages] of [[imageId,'image/png',100,80,null],[pdfId,'application/pdf',null,null,2]] as const)await getPool().query('INSERT INTO conference_assets(id,storage_key,mime_type,byte_size,width,height,pages,sha256,original_filename,created_by,idempotency_key) VALUES($1,$2,$3,100,$4,$5,$6,$7,$8,$9,$10)',[id,'media/'+id+'/original',mime,width,height,pages,'a'.repeat(64),'Fichier privé',actor.id,randomUUID()]);
  const prepared=input();prepared.slides!.push({id:randomUUID(),kind:'image',title:'Image',notes:'',assetId:imageId,alt:'Illustration privée'},{id:randomUUID(),kind:'pdf',title:'Document',notes:'',assetId:pdfId,page:2});
  let template=await createConferenceTemplate(prepared,actor);
  const session=await createConferenceSession({templateId:template.id,title:'Session avec slides',rehearsal:false,version:template.version},actor);
  await t.test('asset shape, page bounds and foreign keys protect the presentation snapshot',async()=>{
   const malformed=async(mime:string)=>getPool().query('INSERT INTO conference_assets(storage_key,mime_type,byte_size,sha256,original_filename,idempotency_key) VALUES($1,$2,100,$3,$4,$5)',[randomUUID(),mime,'a'.repeat(64),'Invalide',randomUUID()]);
   await assert.rejects(()=>malformed('image/png'),{code:'23514'});await assert.rejects(()=>malformed('application/pdf'),{code:'23514'});
   for(const slide of [{id:randomUUID(),kind:'image',title:'',notes:'',assetId:randomUUID(),alt:''},{id:randomUUID(),kind:'image',title:'',notes:'',assetId:pdfId,alt:''},{id:randomUUID(),kind:'pdf',title:'',notes:'',assetId:pdfId,page:3}])await assert.rejects(()=>createConferenceTemplate({...prepared,slides:[slide]},actor),{status:422});
   assert.equal((await getPool().query('SELECT count(*)::int count FROM conference_session_assets WHERE session_id=$1',[session.id])).rows[0].count,2);
   await assert.rejects(()=>getPool().query('DELETE FROM conference_assets WHERE id=$1',[imageId]),{code:'23503'});
   const oldSlideId=session.slides[0].id;
   const withoutSlides={title:prepared.title,description:'Modification ancien client',questions:prepared.questions,version:template.version};
   template=await updateConferenceTemplate(template.id,withoutSlides,actor);assert.deepEqual(template.slides,prepared.slides);
   await assert.rejects(()=>updateConferenceTemplate(template.id,{...withoutSlides,questions:[],version:template.version},actor),{status:422});
   template=await updateConferenceTemplate(template.id,{...prepared,slides:[titleSlide()],version:template.version},actor);
   assert.equal((await getConferenceSession(session.id,actor)).session.slides[0].id,oldSlideId);
   assert.equal((await getPool().query('SELECT count(*)::int count FROM conference_template_assets WHERE template_id=$1',[template.id])).rows[0].count,0);
   await assert.rejects(()=>getPool().query('DELETE FROM conference_assets WHERE id=$1',[pdfId]),{code:'23503'});
  });
  const q=session.questions[0],questionSlide=session.slides.find(slide=>slide.kind==='question')!,token=newParticipantToken();
  const command=async(action:string,extra:Record<string,string>={})=>{const current=(await getConferenceSession(session.id,actor)).session;return controlConferenceSession(session.id,{version:current.version,action,...extra},actor);};
  await t.test('navigation closes voting, selects only the current slide question and preserves replies',async()=>{
   assert.equal(session.activeSlideId,session.slides[0].id);assert.equal(session.status,'waiting');assert.equal(session.activeQuestionId,null);
   await assert.rejects(()=>command('open',{questionId:q.id}),{status:409,code:'SLIDE_QUESTION'});
   await assert.rejects(()=>command('navigate',{slideId:randomUUID()}),{status:422});
   await command('navigate',{slideId:questionSlide.id});let state=await getPublicConference(session.code,token);assert.equal(state.status,'closed');assert.equal(state.result,null);assert.equal(state.explanation,null);assert(!('explanation' in state.question!));
   await command('open',{questionId:q.id});await recordConferenceVote(session.code,token,{questionId:q.id,optionIds:[q.options[0].id]});
   await command('navigate',{slideId:session.slides[0].id});state=await getPublicConference(session.code,token);assert.equal(state.question,null);assert.equal(state.result,null);
   await assert.rejects(()=>recordConferenceVote(session.code,newParticipantToken(),{questionId:q.id,optionIds:[q.options[0].id]}),{status:409});
   await command('navigate',{slideId:questionSlide.id});await command('open',{questionId:q.id});assert.deepEqual((await getPublicConference(session.code,token)).selection,[q.options[0].id]);
  });
  await t.test('revealing is atomic with vote closure; hidden or unjoined participants never see results or explanations',async()=>{
   const before=await getPublicConference(session.code,token);assert.equal(before.result,null);assert.equal(before.explanation,null);
   await command('reveal');const revealed=await getPublicConference(session.code,token);assert.equal(revealed.status,'closed');assert(revealed.version>before.version);assert.equal(revealed.result?.questionId,q.id);assert.equal(revealed.result?.responses,1);assert.equal(revealed.result?.suppressed,true);assert(revealed.result!.options.every(option=>option.count===null&&option.percentage===null));assert.equal(revealed.explanation,q.explanation);
   const publicJson=JSON.stringify(revealed);for(const privateValue of [session.slides[0].notes,imageId,pdfId,session.slides[0].id])assert(!publicJson.includes(privateValue));assert(!('explanation' in revealed.question!));
   const notJoined=await getPublicConference(session.code);assert.equal(notJoined.result,null);assert.equal(notJoined.explanation,null);
   await command('hide');assert.equal((await getPublicConference(session.code,token)).result,null);assert.equal((await getPublicConference(session.code,token)).explanation,null);
   await assert.rejects(()=>command('open',{questionId:q.id}),{status:409,code:'RESULTS_REVEALED'});
   await command('navigate',{slideId:session.slides[0].id});await command('navigate',{slideId:questionSlide.id});await command('reveal');assert.equal((await getPublicConference(session.code,token)).result?.responses,1);
   await assert.rejects(()=>command('open',{questionId:q.id}),{status:409,code:'RESULTS_REVEALED'});
   assert.deepEqual((await getConferenceSession(session.id,actor)).session.revealedQuestionIds,[q.id]);
  });
  await t.test('empty, real-threshold and rehearsal revelations expose only their active question aggregate',async()=>{
   const base=await createConferenceTemplate(input(),actor);
   for(const [count,rehearsal] of [[0,false],[5,false],[1,true]] as const){
    const current=await createConferenceSession({templateId:base.id,title:'Groupe de recette',rehearsal,version:0},actor),question=current.questions[0],slide=current.slides.find(slide=>slide.kind==='question')!;
    await controlConferenceSession(current.id,{version:0,action:'navigate',slideId:slide.id},actor);
    await controlConferenceSession(current.id,{version:1,action:'open',questionId:question.id},actor);
    for(let i=0;i<count;i++)await recordConferenceVote(current.code,newParticipantToken(),{questionId:question.id,optionIds:[question.options[0].id]});
    await controlConferenceSession(current.id,{version:2,action:'reveal'},actor);
    const result=await getPublicConference(current.code,newParticipantToken());assert.equal(result.result?.responses,count);assert.equal(result.result?.suppressed,count===0);assert.equal(result.result?.options[0].count,count===0?null:count);assert.equal(result.explanation,question.explanation);assert(!('results' in result));
   }
  });
  await t.test('a reveal racing against votes yields a final stable total and never permits later answers',async()=>{
   const base=await createConferenceTemplate({...stressConferencePreset(),slides:[]},actor),current=await createConferenceSession({templateId:base.id,title:'Course de recette',rehearsal:false,version:0},actor),q=current.questions[0];
   await controlConferenceSession(current.id,{version:0,action:'open',questionId:q.id},actor);
   const votes=Array.from({length:20},()=>recordConferenceVote(current.code,newParticipantToken(),{questionId:q.id,optionIds:[q.options[0].id]})),reveal=controlConferenceSession(current.id,{version:1,action:'reveal'},actor);
   const outcomes=await Promise.allSettled(votes);await reveal;const accepted=outcomes.filter(value=>value.status==='fulfilled').length;
   const result=await getPublicConference(current.code,newParticipantToken());assert.equal(result.status,'closed');assert.equal(result.result?.responses,accepted);assert(outcomes.every(value=>value.status==='fulfilled'||value.reason.code==='VOTE_CLOSED'));
   await assert.rejects(()=>recordConferenceVote(current.code,newParticipantToken(),{questionId:q.id,optionIds:[q.options[0].id]}),{status:409});
  });
  await t.test('slides-only presentations work and MCP can read, edit and navigate under explicit permissions',async()=>{
   const access={actor,tokenId:randomUUID(),scopes:['read','conferences'] as Array<'read'|'conferences'>},slides=[titleSlide()];
   const created=await callAgentTool(access,'calas_create_conference_template',{title:'Support sans vote',description:'',questions:[],slides}) as ConferenceTemplate;
   assert.deepEqual((await getConferenceTemplate(created.id,actor)).slides,slides);
   const updated=await callAgentTool(access,'calas_update_conference_template',{id:created.id,changes:{title:created.title,description:'Ancien client',questions:[],version:0}}) as ConferenceTemplate;assert.deepEqual(updated.slides,slides);
   const current=await createConferenceSession({templateId:created.id,title:'Présentation seule',rehearsal:true,version:1},actor);
   await assert.rejects(()=>callAgentTool({...access,scopes:['read']},'calas_control_conference_session',{id:current.id,version:0,action:'navigate',slideId:slides[0].id,confirmation:true}),{status:403});
   await callAgentTool(access,'calas_control_conference_session',{id:current.id,version:0,action:'navigate',slideId:slides[0].id,confirmation:true});assert.equal((await getPublicConference(current.code,newParticipantToken())).question,null);
   await controlConferenceSession(current.id,{version:1,action:'end'},actor);assert.equal((await getConferenceSession(current.id,actor)).session.status,'ended');
  });
  await t.test('MCP refuses an oversized full document before mutations and never truncates its contents',async()=>{
   const access={actor,tokenId:randomUUID(),scopes:['read','conferences'] as Array<'read'|'conferences'>};
   const created=await createConferenceTemplate({title:'Support volumineux de recette',description:'',questions:[],slides:Array.from({length:80},()=>({...titleSlide(),notes:'界'.repeat(4000),body:'界'.repeat(6000)}))},actor);
   const current=await createConferenceSession({templateId:created.id,title:'Grande présentation',rehearsal:true,version:0},actor);
   for(const [name,args] of [
    ['calas_get_conference_template',{id:created.id}],
    ['calas_get_conference_session',{id:current.id}],
    ['calas_update_conference_template',{id:created.id,changes:{title:created.title,description:'Modifié',questions:[],version:0}}],
    ['calas_create_conference_session',{templateId:created.id,title:'Session refusée',rehearsal:true,version:0,confirmation:true}],
    ['calas_control_conference_session',{id:current.id,version:0,action:'end',confirmation:true}],
   ] as const)await assert.rejects(()=>callAgentTool(access,name,args),error=>error instanceof Error&&'code' in error&&error.code==='CONFERENCE_TOO_LARGE'&&error.message.includes('Administration → Conférences'));
   assert.equal((await getConferenceTemplate(created.id,actor)).version,0);assert.equal((await getConferenceSession(current.id,actor)).session.status,'waiting');
   assert.equal(Number((await getPool().query('SELECT count(*) FROM conference_sessions WHERE template_id=$1',[created.id])).rows[0].count),1);
  });
 }finally{
  await closeDatabase();for(const [key,value]of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);await control.end();
  if(baseline){assert.equal(dirname(resolve(baseline)),resolve(root,'.cache'));assert(basename(baseline).startsWith('presentation-migrations-'));await rm(baseline,{recursive:true,force:true});}
 }
});
