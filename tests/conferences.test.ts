import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {loadEnvFile} from 'node:process';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {stressConferencePreset} from '../apps/web/src/lib/conferences';
import type {Actor} from '../apps/web/src/server/auth/permissions';
import {closeDatabase,getDb,getPool} from '../apps/web/src/server/db';
import {conferenceInputSchema,conferenceUpdateSchema,controlSchema,validateSelection,voteSchema} from '../apps/web/src/server/conferences/validation';
import {aggregateConferenceResults,archiveExpiredConferenceResponses,conferenceCsv,controlConferenceSession,createConferenceSession,createConferenceTemplate,getConferenceSession,getPublicConference,listConferenceSessions,listConferenceTemplates,newParticipantToken,participantHash,recordConferenceVote,updateConferenceTemplate} from '../apps/web/src/server/conferences/service';
import {limitConferenceRead} from '../apps/web/src/server/conferences/access';

const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(resolve(root,'apps/web/package.json'));
const {Pool}=require('pg');
const {migrate}=await import(pathToFileURL(require.resolve('drizzle-orm/node-postgres/migrator')).href);
try{loadEnvFile(resolve(root,'apps/web/.env'));}catch{/* runner may provide env */}

test('production sessions require configured retention before opening a database connection',async()=>{
 const priorSite=process.env.SITE_ENV,priorRetention=process.env.CONFERENCE_RETENTION_ENABLED;
 try{
  process.env.SITE_ENV='production';delete process.env.CONFERENCE_RETENTION_ENABLED;
  await assert.rejects(createConferenceSession({templateId:randomUUID(),title:'Session protégée',rehearsal:false,version:0},{id:randomUUID(),name:'Éditrice',email:'fixture@example.test',role:'editor'}),{status:503,code:'MAINTENANCE_REQUIRED'});
 }finally{if(priorSite===undefined)delete process.env.SITE_ENV;else process.env.SITE_ENV=priorSite;if(priorRetention===undefined)delete process.env.CONFERENCE_RETENTION_ENABLED;else process.env.CONFERENCE_RETENTION_ENABLED=priorRetention;}
});

test('conference templates validate bounded unique questions and meaningful options',()=>{
 const input=stressConferencePreset();assert(conferenceInputSchema.safeParse(input).success);assert(conferenceUpdateSchema.safeParse({...input,version:0,archived:true}).success);
 for(const invalid of [{...input,title:''},{...input,questions:[]},{...input,questions:[input.questions[0],input.questions[0]]},{...input,questions:[{...input.questions[0],options:[input.questions[0].options[0],input.questions[0].options[0]]}]},{...input,questions:[{...input.questions[0],options:[input.questions[0].options[0]]}]},{...input,questions:[{...input.questions[0],title:'x'.repeat(701)}]},{...input,secret:'not-allowed'}])assert(!conferenceInputSchema.safeParse(invalid).success);
 assert(!controlSchema.safeParse({version:0,action:'open'}).success);assert(!controlSchema.safeParse({version:0,action:'end',questionId:randomUUID()}).success);
});
test('the starter deck preserves the supplied questions and binds independent question slides',()=>{
 const first=stressConferencePreset(),second=stressConferencePreset();
 assert.deepEqual(first.questions.map(question=>[question.title,question.type,question.options.map(option=>[option.label,option.exclusive===true])]),[
  ['Lesquels de ces signaux de stress reconnaissez-vous chez vous ces derniers mois ?','multiple',[['Le corps',false],['Les émotions',false],['Les pensées',false],['Les comportements',false],['Aucun',true]]],
  ['Quel besoin est le plus touché dans votre travail en ce moment ?','single',[['Exister (être reconnu, bien faire mon travail)',false],['Appartenir (ma place, le soutien, l’équité, la sécurité)',false],['Grandir (marges de manœuvre, apprendre, le sens)',false],['Aucun en ce moment',false]]],
  ['Derrière votre stress, sauriez-vous dire quelle émotion il y avait ?','single',[['Oui, facilement',false],['À peu près',false],['Pas vraiment',false]]],
  ['Dans votre équipe, quand quelque chose coince, où peut-on en parler ?','multiple',[['En réunion d’équipe',false],['Avec mon manager',false],['Avec un collègue',false],['Avec un représentant du personnel',false],['Nulle part',true]]],
  ['Avec ce que vous savez maintenant, votre stress au travail est…','single',[['Ponctuel, il retombe',false],['En train de s’installer',false],['Installé depuis plusieurs mois',false],['Je ne me sens pas stressé',false]]],
 ]);
 assert.equal(first.slides?.length,8);assert.equal(first.slides?.[0].kind,'title');assert.equal(first.slides?.[1].kind,'participation');assert.equal(first.slides?.[7].kind,'text');
 assert.deepEqual(first.slides?.filter(slide=>slide.kind==='question').map(slide=>slide.questionId),first.questions.map(question=>question.id));
 assert(first.questions.every(question=>question.explanation===undefined));assert(first.slides?.every(slide=>slide.notes===''));
 const identifiers=(value:typeof first)=>[...value.questions.flatMap(question=>[question.id,...question.options.map(option=>option.id)]),...value.slides!.map(slide=>slide.id)];
 const ids=identifiers(first),next=identifiers(second);assert.equal(new Set([...ids,...next]).size,ids.length+next.length);
 assert(ids.every(id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)));assert(conferenceInputSchema.safeParse(first).success);assert(conferenceInputSchema.safeParse(second).success);
});
test('single choice, exclusive choices and duplicate selections are enforced server-side',()=>{
 const questions=stressConferencePreset().questions,multiple=questions[0],single=questions[1];
 assert.equal(validateSelection(multiple,multiple.options.slice(0,2).map(option=>option.id)).length,2);
 assert.throws(()=>validateSelection(multiple,[multiple.options[0].id,multiple.options[4].id]),{status:422});
 assert.throws(()=>validateSelection(single,single.options.slice(0,2).map(option=>option.id)),{status:422});
 assert.throws(()=>validateSelection(single,[randomUUID()]),{status:422});
 assert(!voteSchema.safeParse({questionId:multiple.id,optionIds:[multiple.options[0].id,multiple.options[0].id]}).success);
});
test('aggregation conceals small real groups but preserves counts and honest multiple-choice percentages',()=>{
 const q=stressConferencePreset().questions[0],reply={question_id:q.id,option_ids:q.options.slice(0,2).map(option=>option.id)};
 const four=aggregateConferenceResults([q],false,Array(4).fill(reply))[0];assert.equal(four.responses,4);assert(four.suppressed);assert(four.options.every(option=>option.count===null&&option.percentage===null));
 const five=aggregateConferenceResults([q],false,Array(5).fill(reply))[0];assert(!five.suppressed);assert.equal(five.options[0].percentage,100);assert.equal(five.options[1].percentage,100);assert.equal(five.options[2].percentage,0);
 assert(!aggregateConferenceResults([q],true,[reply])[0].suppressed);
 assert(aggregateConferenceResults([q],true,[])[0].options.every(option=>option.percentage===null));
});
test('deduplication identifiers cannot be linked across questions or sessions',()=>{
 const before=process.env.BETTER_AUTH_SECRET;process.env.BETTER_AUTH_SECRET='conference-isolated-secret-'.repeat(3);try{
 const token=newParticipantToken();assert.equal(token.length,43);assert.equal(participantHash(token,'session','q1'),participantHash(token,'session','q1'));assert.notEqual(participantHash(token,'session','q1'),participantHash(token,'session','q2'));assert.notEqual(participantHash(token,'session','q1'),participantHash(token,'other','q1'));assert.throws(()=>participantHash('invalid','session','q'),{status:401});
 }finally{if(before===undefined)delete process.env.BETTER_AUTH_SECRET;else process.env.BETTER_AUTH_SECRET=before;}
});
test('changing participant cookies cannot bypass the common public read ceiling',async()=>{
 let ipRequests=0,tokenRequests=0;
 const consume=async(key:string,maximum:number)=>{if(key.startsWith('conference:read-ip:')){assert.equal(maximum,5000);return ++ipRequests<=2;}assert.equal(maximum,90);tokenRequests++;return true;};
 await limitConferenceRead('127.0.0.1',newParticipantToken(),consume);
 await limitConferenceRead('127.0.0.1',newParticipantToken(),consume);
 await assert.rejects(()=>limitConferenceRead('127.0.0.1',newParticipantToken(),consume),{status:429});
 assert.equal(ipRequests,3);assert.equal(tokenRequests,2);
});

test('conference snapshots, voting races, boundaries and retention on isolated PostgreSQL',{skip:process.env.RUN_CONFERENCE_INTEGRATION!=='1'},async t=>{
 const source=new URL(process.env.DATABASE_URL!);assert(['127.0.0.1','localhost','postgres'].includes(source.hostname));
 const name='calas_conference_test_'+randomUUID().replaceAll('-',''),control=new Pool({connectionString:source.href,max:1});
 await control.query(`CREATE DATABASE "${name}"`);const isolated=new URL(source);isolated.pathname='/'+name;
 const before={DATABASE_URL:process.env.DATABASE_URL,BETTER_AUTH_SECRET:process.env.BETTER_AUTH_SECRET};process.env.DATABASE_URL=isolated.href;process.env.BETTER_AUTH_SECRET='conference-isolated-secret-'.repeat(3);
 const actor:Actor={id:randomUUID(),name:'Éditrice de recette',email:'conference@example.test',role:'editor'};
 try{
  await migrate(getDb(),{migrationsFolder:resolve(root,'drizzle')});await getPool().query('INSERT INTO auth_user(id,name,email,email_verified,role) VALUES($1,$2,$3,true,$4)',[actor.id,actor.name,actor.email,actor.role]);
  await t.test('deployed readiness query accepts the migrated schema with SELECT-only rights',async()=>{
   const source=readFileSync(resolve(root,'apps/web/src/server/config.ts'),'utf8');
   const query=source.match(/getPool\(\)\.query\('(SELECT [^']+ LIMIT 0)'\)/)?.[1];assert(query,'Readiness SQL should be exercised verbatim');
   const client=await getPool().connect(),role='conference_readiness_'+randomUUID().replaceAll('-','');
   try{await client.query('BEGIN');await client.query(`CREATE ROLE "${role}" NOLOGIN`);await client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);await client.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO "${role}"`);await client.query(`SET LOCAL ROLE "${role}"`);assert.equal((await client.query(query)).rows.length,0);}
   finally{await client.query('ROLLBACK');client.release();}
  });
  const input={...stressConferencePreset(),slides:[]},template=await createConferenceTemplate(input,actor);
  const session=await createConferenceSession({templateId:template.id,title:'Session réelle de recette',version:template.version,rehearsal:false},actor);
  const q=session.questions[0],selection=[q.options[0].id],token=newParticipantToken();
  await t.test('snapshot and role boundaries, archived templates and pagination',async()=>{
   const forbidden={...actor,role:'visitor'} as unknown as Actor;await assert.rejects(()=>listConferenceTemplates(forbidden),{status:403});await assert.rejects(()=>getConferenceSession(session.id,forbidden),{status:403});
   await updateConferenceTemplate(template.id,{...input,title:'Modèle 100% modifié',version:0,archived:true},actor);await assert.rejects(()=>createConferenceSession({templateId:template.id,title:'Titre recette',version:1,rehearsal:false},actor),{status:409});
   await assert.rejects(()=>updateConferenceTemplate(template.id,{...input,version:0},actor),{status:409});assert.equal((await getConferenceSession(session.id,actor)).session.questions[0].title,input.questions[0].title);
   assert.equal((await listConferenceTemplates(actor,{q:'100%'})).total,1);assert.equal((await listConferenceTemplates(actor,{q:'100_'})).total,0);assert.equal((await listConferenceTemplates(actor,{offset:20})).total,1);assert.equal((await listConferenceSessions(actor,{templateId:template.id})).total,1);assert.equal((await listConferenceSessions(actor,{offset:20})).items.length,0);
   await updateConferenceTemplate(template.id,{...input,version:1,archived:false},actor);
  });
  await t.test('public state is minimal and future questions or responses are never disclosed',async()=>{
   const publicState=await getPublicConference(session.code);assert.equal(publicState.question,null);assert.equal(publicState.joined,false);assert.equal(publicState.result,null);assert.equal(publicState.explanation,null);assert.deepEqual(Object.keys(publicState).sort(),['expiresAt','explanation','joined','question','rehearsal','result','selection','status','title','version']);
   await assert.rejects(()=>recordConferenceVote(session.code,token,{questionId:q.id,optionIds:selection}),{status:409});await assert.rejects(()=>getPublicConference('UNKNOWN'),{status:404});
  });
  await t.test('concurrent presenters require the current session version',async()=>{
   const attempt=()=>controlConferenceSession(session.id,{version:0,action:'open',questionId:q.id},actor),attempts=await Promise.allSettled([attempt(),attempt()]);assert.equal(attempts.filter(result=>result.status==='fulfilled').length,1);assert.equal(attempts.filter(result=>result.status==='rejected'&&result.reason.status===409).length,1);
   const state=await getPublicConference(session.code,token);assert.equal(state.question?.id,q.id);assert.equal(state.selection,null);assert.equal(state.joined,true);
  });
  await t.test('replayed votes are atomic and immutable, with cross-question choices rejected',async()=>{
   const attempts=await Promise.all(Array.from({length:12},()=>recordConferenceVote(session.code,token,{questionId:q.id,optionIds:selection})));assert(attempts.every(result=>result.accepted));
   assert.equal((await getConferenceSession(session.id,actor)).results[0].responses,1);assert.deepEqual((await getPublicConference(session.code,token)).selection,selection);
   await assert.rejects(()=>recordConferenceVote(session.code,token,{questionId:q.id,optionIds:[q.options[1].id]}),{status:409});await assert.rejects(()=>recordConferenceVote(session.code,newParticipantToken(),{questionId:q.id,optionIds:[session.questions[1].options[0].id]}),{status:422});await assert.rejects(()=>recordConferenceVote(session.code,newParticipantToken(),{questionId:q.id,optionIds:[q.options[0].id,q.options[4].id]}),{status:422});
   await controlConferenceSession(session.id,{version:1,action:'close'},actor);assert((await recordConferenceVote(session.code,token,{questionId:q.id,optionIds:selection})).accepted);await assert.rejects(()=>recordConferenceVote(session.code,newParticipantToken(),{questionId:q.id,optionIds:selection}),{status:409});
  });
  await t.test('reopening preserves replies and simultaneous independent votes are counted exactly once',async()=>{
   await controlConferenceSession(session.id,{version:2,action:'open',questionId:q.id},actor);
   const tokens=Array.from({length:100},()=>newParticipantToken());await Promise.all(tokens.map(token=>recordConferenceVote(session.code,token,{questionId:q.id,optionIds:selection})));
   const detail=await getConferenceSession(session.id,actor);assert.equal(detail.results[0].responses,101);assert.equal(detail.results[0].options[0].count,101);assert.equal(detail.results[0].options[0].percentage,100);
   const voting=Array.from({length:30},()=>recordConferenceVote(session.code,newParticipantToken(),{questionId:q.id,optionIds:selection}));const closing=controlConferenceSession(session.id,{version:3,action:'close'},actor);const outcomes=await Promise.allSettled(voting);await closing;const accepted=outcomes.filter(result=>result.status==='fulfilled').length;assert.equal((await getConferenceSession(session.id,actor)).results[0].responses,101+accepted);assert(outcomes.every(result=>result.status==='fulfilled'||result.reason.status===409));
  });
  await t.test('sessions stay separate, shared editor controls are versioned, CSV contains aggregates only',async()=>{
   const another=await createConferenceSession({templateId:template.id,title:'=SUM(A1)',version:2,rehearsal:true},actor);await controlConferenceSession(another.id,{version:0,action:'open',questionId:q.id},actor);await recordConferenceVote(another.code,token,{questionId:q.id,optionIds:selection});const detail=await getConferenceSession(another.id,actor);assert.equal(detail.results[0].responses,1);assert.equal(detail.results[0].suppressed,false);
   const csv=conferenceCsv(detail);assert(csv.includes("'=SUM(A1)"));assert(!csv.includes(token));assert(!csv.includes('voter'));assert(!csv.includes(actor.email));
   const before=await getConferenceSession(session.id,actor);await controlConferenceSession(session.id,{version:before.session.version,action:'reveal'},actor);const revealed=await getConferenceSession(session.id,actor);assert.equal(revealed.session.resultsVisible,true);await controlConferenceSession(session.id,{version:revealed.session.version,action:'end'},actor);assert.equal((await getPublicConference(session.code,token)).question,null);await assert.rejects(()=>controlConferenceSession(session.id,{version:revealed.session.version+1,action:'open',questionId:q.id},actor),{status:409});
  });
  await t.test('expired links deny public state, retention preserves protected aggregates and removes hashes',async()=>{
   const small=await createConferenceSession({templateId:template.id,title:'Petit groupe',version:2,rehearsal:false},actor);await controlConferenceSession(small.id,{version:0,action:'open',questionId:q.id},actor);await recordConferenceVote(small.code,newParticipantToken(),{questionId:q.id,optionIds:selection});
   const bigBefore=(await getConferenceSession(session.id,actor)).results,smallBefore=(await getConferenceSession(small.id,actor)).results;
   await getPool().query("UPDATE conference_sessions SET expires_at=now()-interval '31 days' WHERE id=ANY($1::uuid[])",[[session.id,small.id]]);await assert.rejects(()=>getPublicConference(small.code),{status:404});await assert.rejects(()=>recordConferenceVote(small.code,token,{questionId:q.id,optionIds:selection}),{status:404});
   const archived=await archiveExpiredConferenceResponses();assert.equal(archived.sessions,2);assert(archived.responses>=102);assert.deepEqual((await getConferenceSession(session.id,actor)).results,bigBefore);assert.deepEqual((await getConferenceSession(small.id,actor)).results,smallBefore);assert.equal((await getPool().query('SELECT count(*)::int count FROM conference_responses WHERE session_id=ANY($1::uuid[])',[[session.id,small.id]])).rows[0].count,0);assert.deepEqual(await archiveExpiredConferenceResponses(),{sessions:0,responses:0});
   const audit=(await getPool().query("SELECT metadata FROM audit_logs WHERE resource_type='conference'")).rows;assert(audit.every((row:{metadata:unknown})=>JSON.stringify(row.metadata)==='{}'));
  });
  await t.test('starter slides and questions are frozen in a session and require navigation before opening',async()=>{
   const prepared=stressConferencePreset(),model=await createConferenceTemplate(prepared,actor),run=await createConferenceSession({templateId:model.id,title:'Support de départ',rehearsal:true,version:0},actor),question=run.questions[0];
   assert.deepEqual(run.slides,prepared.slides);assert.equal(run.activeSlideId,prepared.slides![0].id);assert.deepEqual(run.questions,prepared.questions);
   await assert.rejects(()=>controlConferenceSession(run.id,{version:0,action:'open',questionId:question.id},actor),{status:409,code:'SLIDE_QUESTION'});
   const participation=run.slides.find(slide=>slide.kind==='participation')!;assert(participation);
   const invite=await controlConferenceSession(run.id,{version:0,action:'navigate',slideId:participation.id},actor);assert.equal(invite.session.activeSlideId,participation.id);assert.equal(invite.session.activeQuestionId,null);assert.equal(invite.session.status,'waiting');
   await assert.rejects(()=>controlConferenceSession(run.id,{version:1,action:'open',questionId:question.id},actor),{status:409,code:'SLIDE_QUESTION'});
   const changed=structuredClone(prepared);changed.slides![0].title='Accueil révisé';changed.questions[0].title='Question révisée dans le modèle uniquement';
   await updateConferenceTemplate(model.id,{...changed,version:model.version},actor);
   const snapshot=(await getConferenceSession(run.id,actor)).session;assert.deepEqual(snapshot.slides,prepared.slides);assert.deepEqual(snapshot.questions,prepared.questions);
   const slide=run.slides.find(slide=>slide.kind==='question'&&slide.questionId===question.id)!;
   await controlConferenceSession(run.id,{version:1,action:'navigate',slideId:slide.id},actor);await controlConferenceSession(run.id,{version:2,action:'open',questionId:question.id},actor);
   const participant=newParticipantToken();await recordConferenceVote(run.code,participant,{questionId:question.id,optionIds:[question.options[0].id]});await controlConferenceSession(run.id,{version:3,action:'reveal'},actor);
   const publicState=await getPublicConference(run.code,participant);assert.equal(publicState.question?.title,prepared.questions[0].title);assert.equal(publicState.result?.responses,1);assert.equal(publicState.explanation,null);assert(!('slides' in publicState));
  });
 }finally{await closeDatabase();for(const [key,value]of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);await control.end();}
});
