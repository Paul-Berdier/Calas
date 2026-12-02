import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {loadEnvFile} from 'node:process';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import type {ConferenceQuestion,ConferenceResult} from '../apps/web/src/lib/conferences';
import type {Actor} from '../apps/web/src/server/auth/permissions';
import {closeDatabase,getDb,getPool} from '../apps/web/src/server/db';
import {buildConferenceComparison,conferenceComparisonSchema,conferenceQuestionSignature,getConferenceComparison} from '../apps/web/src/server/conferences/comparison';
import {archiveExpiredConferenceResponses,createConferenceSession,createConferenceTemplate,listConferenceSessions,listConferenceTemplates} from '../apps/web/src/server/conferences/service';

const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(resolve(root,'apps/web/package.json'));
const {Pool}=require('pg');
const {migrate}=await import(pathToFileURL(require.resolve('drizzle-orm/node-postgres/migrator')).href);
try{loadEnvFile(resolve(root,'apps/web/.env'));}catch{/* Explicit runner configuration is sufficient. */}
const generatedAt='2026-12-02T18:00:00.000Z';
function question():ConferenceQuestion{return {id:randomUUID(),title:'Émotion au travail ?',type:'single',options:[{id:randomUUID(),label:'Sérénité'},{id:randomUUID(),label:'Tension',exclusive:true}]};}
function aggregate(q:ConferenceQuestion,responses=5,first=3,suppressed=false):ConferenceResult{return {questionId:q.id,responses,suppressed,options:q.options.map((option,index)=>({id:option.id,label:option.label,count:suppressed?null:index===0?first:responses-first,percentage:null}))};}
function source(q=question(),responses=5,first=3){return {session:{id:randomUUID(),title:'Conférence de recette',createdAt:generatedAt,rehearsal:false,status:'ended' as const,archived:false},questions:[q],results:[aggregate(q,responses,first)]};}

test('comparison validates two to four distinct UUIDs including case aliases, before opening SQL',async()=>{
 const first=randomUUID(),second=randomUUID();
 assert.deepEqual(conferenceComparisonSchema.parse({sessionIds:[first.toUpperCase(),second]}).sessionIds,[first,second]);
 for(const sessionIds of [[],[first],[first,first.toUpperCase()],Array.from({length:5},()=>randomUUID()),[first,'invalid']])assert(!conferenceComparisonSchema.safeParse({sessionIds}).success);
 assert(!conferenceComparisonSchema.safeParse({sessionIds:[first,second],secret:true}).success);
 await assert.rejects(()=>getConferenceComparison({sessionIds:[first,second]},{id:'x',role:'visitor'} as unknown as Actor),{status:403});
 await assert.rejects(()=>getConferenceComparison({sessionIds:[first,first]},{id:'x',name:'Test',email:'test@example.test',role:'editor'}),{status:422});
});

test('equivalence ignores UUID and accepts only NFC/outer spaces, with ordered options and exclusivity',()=>{
 const q=question(),same=question();same.title='  '+q.title.normalize('NFD')+' ';same.options[0].label=q.options[0].label.normalize('NFD')+' ';
 assert.equal(conferenceQuestionSignature(q),conferenceQuestionSignature(same));
 for(const different of [{...q,title:q.title.toLowerCase()},{...q,title:'Émotion  au travail ?'},{...q,type:'multiple' as const},{...q,options:[...q.options].reverse()},{...q,options:q.options.map(option=>({...option,exclusive:false}))},{...q,options:q.options.map((option,index)=>({...option,label:index?'Autre':option.label}))}])assert.notEqual(conferenceQuestionSignature(q),conferenceQuestionSignature(different));
});

test('comparison preserves reference order and derives percentage points, without pooling counts',()=>{
 const a=source(),b=source(question(),10,3);const value=buildConferenceComparison([b,a],generatedAt);
 assert.deepEqual(value.sessions.map(session=>session.id),[b.session.id,a.session.id]);assert.equal(value.referenceSessionId,b.session.id);
 assert.equal(value.questions.length,1);assert.equal(value.excluded.length,0);
 const cells=value.questions[0].cells;assert.deepEqual(cells.map(cell=>cell.responses),[10,5]);
 assert.deepEqual(cells[0].options[0],{count:3,percentage:30,deltaPoints:0});assert.deepEqual(cells[1].options[0],{count:3,percentage:60,deltaPoints:30});
 assert(!JSON.stringify(value).includes('voter_hash'));assert(!JSON.stringify(value).includes('"code"'));
});

test('missing, changed or repeated questions are excluded explicitly and never paired by position',()=>{
 const a=source(),b=source();b.questions.push({...question(),title:'Autre question ?'});
 let value=buildConferenceComparison([a,b],generatedAt);assert.equal(value.questions.length,1);assert.equal(value.excluded[0].reason,'not_common');
 a.questions.push(question());value=buildConferenceComparison([a,b],generatedAt);assert.equal(value.questions.length,0);assert(value.excluded.some(excluded=>excluded.reason==='ambiguous'));
 for(const mutate of [(q:ConferenceQuestion)=>{q.options.reverse();},(q:ConferenceQuestion)=>{q.type='multiple';},(q:ConferenceQuestion)=>{q.options[1].exclusive=false;},(q:ConferenceQuestion)=>{q.title+='!';}]){const one=source(),two=source();mutate(two.questions[0]);const result=buildConferenceComparison([one,two],generatedAt);assert.equal(result.questions.length,0);assert.equal(result.excluded.length,2);assert(result.excluded.every(item=>item.reason==='not_common'));}
});

test('small and archived suppressed groups stay concealed, including all derived deltas',()=>{
 const small=source(question(),4,3),large=source(question(),10,7);small.session.archived=true;
 let result=buildConferenceComparison([small,large],generatedAt);const [hidden,visible]=result.questions[0].cells;
 assert(hidden.suppressed);assert(hidden.options.every(option=>option.count===null&&option.percentage===null&&option.deltaPoints===null));
 assert(visible.options.every(option=>option.deltaPoints===null));assert.equal(visible.options[0].count,7);
 const anotherSmall=source(question(),4,2);result=buildConferenceComparison([small,anotherSmall],generatedAt);assert(result.questions[0].cells.every(cell=>cell.suppressed));
 large.results[0].suppressed=true;result=buildConferenceComparison([source(),large],generatedAt);assert(result.questions[0].cells[1].options.every(option=>option.count===null));
});

test('real and rehearsal modes cannot mix, while a rehearsal is visible from one answer',()=>{
 const a=source(question(),1,1),b=source(question(),1,0);a.session.rehearsal=true;
 assert.throws(()=>buildConferenceComparison([a,b],generatedAt),{status:422,code:'COMPARISON_MODE'});
 b.session.rehearsal=true;const result=buildConferenceComparison([a,b],generatedAt);assert(result.questions[0].cells.every(cell=>!cell.suppressed));assert.equal(result.questions[0].cells[1].options[0].deltaPoints,-100);
});

test('CSV belongs to the exact snapshot and neutralizes spreadsheet formulas in every text column',()=>{
 const a=source(),b=source();a.session.title=' =HYPERLINK("bad")';a.questions[0].title='@question';b.questions[0].title='@question';a.questions[0].options[0].label='-cmd';b.questions[0].options[0].label='-cmd';
 b.questions.push({...question(),title:'+excluded'});
 const result=buildConferenceComparison([a,b],generatedAt),csv=result.csv;
 assert(csv.startsWith('\uFEFF'));assert(csv.includes("' =HYPERLINK"));assert(csv.includes("'@question"));assert(csv.includes("'-cmd"));assert(csv.includes("'+excluded"));assert(csv.includes(generatedAt));assert(csv.includes('Question exclue'));
 a.session.title='changed';a.results[0].responses=100;assert.equal(result.csv,csv);assert(!csv.includes('voter'));assert(!csv.includes('access'));
});

test('comparison SQL snapshot, retained aggregates, strict filters and permissions on isolated PostgreSQL',{skip:process.env.RUN_CONFERENCE_INTEGRATION!=='1'},async t=>{
 const initial=new URL(process.env.DATABASE_URL!);assert(['127.0.0.1','localhost','postgres'].includes(initial.hostname));
 const name='calas_comparison_test_'+randomUUID().replaceAll('-',''),control=new Pool({connectionString:initial.href,max:1});
 await control.query(`CREATE DATABASE "${name}"`);const isolated=new URL(initial);isolated.pathname='/'+name;
 const before={DATABASE_URL:process.env.DATABASE_URL,SITE_ENV:process.env.SITE_ENV};process.env.DATABASE_URL=isolated.href;process.env.SITE_ENV='test';
 const actor:Actor={id:randomUUID(),name:'Éditrice de recette',email:'comparison@example.test',role:'editor'};
 const external=new Pool({connectionString:isolated.href,max:1});
 try{
  await migrate(getDb(),{migrationsFolder:resolve(root,'drizzle')});await getPool().query('INSERT INTO auth_user(id,name,email,email_verified,role) VALUES($1,$2,$3,true,$4)',[actor.id,actor.name,actor.email,actor.role]);
  const create=async(title:string,rehearsal=false)=>{const template=await createConferenceTemplate({title:'Modèle '+title,description:'',questions:[question()]},actor);return createConferenceSession({templateId:template.id,title,rehearsal,version:0},actor);};
  const a=await create('Session A'),b=await create('Session B'),small=await create('Petit groupe'),rehearsal=await create('Répétition',true);
  const insert=async(session:typeof a,count:number,choice=0)=>{for(let index=0;index<count;index++)await external.query('INSERT INTO conference_responses(session_id,question_id,voter_hash,option_ids) VALUES($1,$2,$3,$4)',[session.id,session.questions[0].id,randomUUID(),JSON.stringify([session.questions[0].options[choice].id])]);};
  await insert(a,5);await insert(b,5,1);await insert(small,3);
  await t.test('actor, missing sessions and mixed modes are rejected; order follows request',async()=>{
   await assert.rejects(()=>getConferenceComparison({sessionIds:[a.id,b.id]},{...actor,role:'visitor'} as unknown as Actor),{status:403});
   await assert.rejects(()=>getConferenceComparison({sessionIds:[a.id,randomUUID()]},actor),{status:404});
   await assert.rejects(()=>getConferenceComparison({sessionIds:[a.id,rehearsal.id]},actor),{status:422,code:'COMPARISON_MODE'});
   const result=await getConferenceComparison({sessionIds:[b.id,a.id]},actor);assert.deepEqual(result.sessions.map(session=>session.id),[b.id,a.id]);assert.equal(result.questions[0].cells[1].options[0].deltaPoints,100);assert(!JSON.stringify(result).includes(a.code));
  });
  await t.test('mode filtering is strict and applies to the paginated total and search',async()=>{
   const real=await listConferenceSessions(actor,{rehearsal:'false',limit:1,offset:1});assert.equal(real.total,3);assert.equal(real.items.length,1);assert(real.items.every(item=>!item.rehearsal));
   const practice=await listConferenceSessions(actor,{rehearsal:true,q:'Répétition',limit:1});assert.equal(practice.total,1);assert.equal(practice.items[0].id,rehearsal.id);
   assert.equal((await listConferenceSessions(actor,{rehearsal:false,offset:99})).total,3);
   for(const invalid of ['0','yes','',0])await assert.rejects(()=>listConferenceSessions(actor,{rehearsal:invalid}),{status:422});
   await assert.rejects(()=>listConferenceTemplates(actor,{rehearsal:false}),{status:422});
  });
  await t.test('all selects share a read-only repeatable snapshot despite a concurrent response',async()=>{
   const pool=getPool(),connect=pool.connect.bind(pool),commands:string[]=[];let changed=false;
   const mock=t.mock.method(pool,'connect',async()=>{
    const client=await connect(),query=client.query.bind(client);
    client.query=(async(text:string,...args:unknown[])=>{
     commands.push(text);const value=await (query as (...args:unknown[])=>Promise<unknown>)(text,...args);
     if(text.startsWith('SELECT id,title,created_at')&&!changed){changed=true;await insert(a,1,1);}
     return value;
    }) as typeof client.query;
    const release=client.release.bind(client);client.release=(...args:Parameters<typeof client.release>)=>{client.query=query;release(...args);};
    return client;
   });
   try{const result=await getConferenceComparison({sessionIds:[a.id,b.id]},actor);assert.equal(result.questions[0].cells[0].responses,5);assert(commands.includes('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'));assert(commands.includes('COMMIT'));}
   finally{mock.mock.restore();}
   assert.equal((await getConferenceComparison({sessionIds:[a.id,b.id]},actor)).questions[0].cells[0].responses,6);
  });
  await t.test('archiving removes individual rows without changing comparison counts or disclosure',async()=>{
   const before=await getConferenceComparison({sessionIds:[a.id,b.id,small.id]},actor);
   await external.query("UPDATE conference_sessions SET expires_at=now()-interval '31 days' WHERE id=ANY($1::uuid[])",[[a.id,b.id,small.id]]);
   const archived=await archiveExpiredConferenceResponses();assert.equal(archived.sessions,3);assert.equal(archived.responses,14);
   const after=await getConferenceComparison({sessionIds:[a.id,b.id,small.id]},actor);assert.deepEqual(after.questions,before.questions);assert(after.sessions.every(session=>session.archived));assert(after.questions[0].cells[2].options.every(option=>option.count===null&&option.deltaPoints===null));
   assert.equal((await external.query('SELECT count(*)::int count FROM conference_responses')).rows[0].count,0);assert(after.csv.includes('Agrégats conservés'));
  });
 }finally{await external.end();await closeDatabase();for(const [key,value]of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}await control.query(`DROP DATABASE "${name}" WITH (FORCE)`);await control.end();}
});
