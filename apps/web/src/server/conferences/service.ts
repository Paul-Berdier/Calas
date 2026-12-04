import {createHmac, randomBytes, randomInt} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {Actor} from '../auth/permissions';
import {getPool} from '../db';
import {HttpError} from '../http';
import {CONFERENCE_MIN_RESULTS, type ConferenceDetail, type ConferenceInput, type ConferenceList, type ConferencePublicState, type ConferenceQuestion, type ConferenceResult, type ConferenceSession, type ConferenceSlide, type ConferenceTemplate} from '../../lib/conferences';
import {codePattern, conferenceInputSchema, conferenceUpdateSchema, controlSchema, pageSchema, participantPattern, sessionDeleteTestsSchema, sessionInputSchema, sessionUpdateSchema, validated, validateSelection, voteSchema} from './validation';

interface TemplateRow {id:string;version:number;title:string;description:string;questions:ConferenceQuestion[];slides:ConferenceSlide[];archived:boolean;created_at:Date;updated_at:Date}
interface SessionRow {id:string;template_id:string;title:string;code:string;rehearsal:boolean;version:number;status:ConferenceSession['status'];active_question_id:string|null;results_visible:boolean;questions:ConferenceQuestion[];slides:ConferenceSlide[];active_slide_id:string|null;revealed_question_ids:string[];archived_results:ConferenceResult[]|null;created_at:Date;expires_at:Date}
const templateDto=(row:TemplateRow):ConferenceTemplate=>({id:row.id,version:row.version,title:row.title,description:row.description,questions:row.questions,slides:row.slides,archived:row.archived,createdAt:row.created_at.toISOString(),updatedAt:row.updated_at.toISOString()});
const sessionDto=(row:SessionRow):ConferenceSession=>({id:row.id,templateId:row.template_id,title:row.title,code:row.code,rehearsal:row.rehearsal,version:row.version,status:row.status,activeQuestionId:row.active_question_id,resultsVisible:row.results_visible,questions:row.questions,slides:row.slides,activeSlideId:row.active_slide_id,revealedQuestionIds:row.revealed_question_ids,createdAt:row.created_at.toISOString(),expiresAt:row.expires_at.toISOString()});
const notFound=()=>new HttpError(404,'NOT_FOUND','Cette session est introuvable ou son lien a expiré.');
function authorize(actor:Actor){if(!actor?.id||!['administrator','editor'].includes(actor.role))throw new HttpError(403,'FORBIDDEN','Cet accès est réservé à l’équipe Calas Conseil.');}
function uuid(value:string){if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value))throw notFound();}
function checkVersion(actual:number,expected:number){if(actual!==expected)throw new HttpError(409,'VERSION','Une autre personne a modifié cet élément. Actualisez avant de continuer.');}
async function transaction<T>(work:(client:PoolClient)=>Promise<T>,readOnly=false):Promise<T>{
 const client=await getPool().connect();try{await client.query(readOnly?'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY':'BEGIN');const value=await work(client);await client.query('COMMIT');return value;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
async function audit(client:PoolClient,actor:Actor,action:string,id:string,title:string){await client.query('INSERT INTO audit_logs(action,actor_id,actor_name,resource_type,resource_id,title) VALUES($1,$2,$3,$4,$5,$6)',[action,actor.id,actor.name,'conference',id,title]);}
function like(value:string){return '%'+value.replace(/[\\%_]/g,'\\$&')+'%';}
async function validateAssets(client:PoolClient,slides:ConferenceSlide[]):Promise<string[]>{
 const linked=slides.filter(slide=>slide.kind==='image'||slide.kind==='pdf'),ids=[...new Set(linked.map(slide=>slide.assetId.toLowerCase()))].sort();
 if(!ids.length)return [];
 // Deletion must wait until the reference rows are committed; asset bytes are immutable.
 const rows=(await client.query<{id:string;mime_type:string;pages:number|null}>('SELECT id,mime_type,pages FROM conference_assets WHERE id=ANY($1::uuid[]) ORDER BY id FOR KEY SHARE',[ids])).rows;
 if(rows.length!==ids.length)throw new HttpError(422,'ASSET_MISSING','Un fichier de cette présentation est introuvable. Importez-le à nouveau.');
 for(const slide of linked){const asset=rows.find(row=>row.id===slide.assetId.toLowerCase())!;
  if(slide.kind==='pdf'?(asset.mime_type!=='application/pdf'||!asset.pages||slide.page>asset.pages):!['image/jpeg','image/png'].includes(asset.mime_type))throw new HttpError(422,'ASSET_KIND','Le fichier ou la page ne correspond pas à cette diapositive.');}
 return ids;
}
async function syncAssetReferences(client:PoolClient,kind:'template'|'session',id:string,assetIds:string[]){
 const table=kind==='template'?'conference_template_assets':'conference_session_assets',column=kind==='template'?'template_id':'session_id';
 if(kind==='template')await client.query(`DELETE FROM ${table} WHERE ${column}=$1`,[id]);
 if(assetIds.length)await client.query(`INSERT INTO ${table}(${column},asset_id) SELECT $1,asset_id FROM unnest($2::uuid[]) AS asset_id`,[id,assetIds]);
}
export async function listConferenceTemplates(actor:Actor,query:unknown={}):Promise<ConferenceList<ConferenceTemplate>>{
 authorize(actor);const options=validated(pageSchema,query);if(options.templateId||options.rehearsal!==undefined)throw new HttpError(422,'QUERY','Ce filtre ne concerne que les sessions.');
 return transaction(async client=>{const values=[like(options.q||'')];const total=Number((await client.query('SELECT count(*) FROM conference_templates WHERE title ILIKE $1',values)).rows[0].count);const rows=await client.query<TemplateRow>('SELECT * FROM conference_templates WHERE title ILIKE $1 ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3',[...values,options.limit,options.offset]);return {items:rows.rows.map(templateDto),total,offset:options.offset,limit:options.limit};},true);
}
export async function getConferenceTemplate(id:string,actor:Actor):Promise<ConferenceTemplate>{
 authorize(actor);uuid(id);return transaction(async client=>{const row=(await client.query<TemplateRow>('SELECT * FROM conference_templates WHERE id=$1',[id])).rows[0];if(!row)throw notFound();return templateDto(row);},true);
}
export async function createConferenceTemplate(input:unknown,actor:Actor):Promise<ConferenceTemplate>{
 authorize(actor);const value=validated(conferenceInputSchema,input),slides=value.slides??[];return transaction(async client=>{const assets=await validateAssets(client,slides);const row=(await client.query<TemplateRow>('INSERT INTO conference_templates(title,description,questions,slides,created_by) VALUES($1,$2,$3,$4,$5) RETURNING *',[value.title,value.description,JSON.stringify(value.questions),JSON.stringify(slides),actor.id])).rows[0];await syncAssetReferences(client,'template',row.id,assets);await audit(client,actor,'conference.template.created',row.id,row.title);return templateDto(row);});
}
export async function updateConferenceTemplate(id:string,input:unknown,actor:Actor):Promise<ConferenceTemplate>{
 authorize(actor);uuid(id);const value=validated(conferenceUpdateSchema,input);return transaction(async client=>{const row=(await client.query<TemplateRow>('SELECT * FROM conference_templates WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!row)throw notFound();checkVersion(row.version,value.version);
  const content=validated(conferenceInputSchema,{title:value.title,description:value.description,questions:value.questions,slides:value.slides??row.slides}),slides=content.slides!;
  const assets=await validateAssets(client,slides);const updated=(await client.query<TemplateRow>('UPDATE conference_templates SET title=$2,description=$3,questions=$4,archived=$5,slides=$6,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id,content.title,content.description,JSON.stringify(content.questions),value.archived??row.archived,JSON.stringify(slides)])).rows[0];await syncAssetReferences(client,'template',id,assets);await audit(client,actor,'conference.template.updated',id,updated.title);return templateDto(updated);});
}
export async function listConferenceSessions(actor:Actor,query:unknown={}):Promise<ConferenceList<ConferenceSession>>{
 authorize(actor);const options=validated(pageSchema,query);return transaction(async client=>{const values=[options.templateId??null,like(options.q||''),options.rehearsal??null];const where='WHERE ($1::uuid IS NULL OR template_id=$1) AND title ILIKE $2 AND ($3::boolean IS NULL OR rehearsal=$3)';const total=Number((await client.query('SELECT count(*) FROM conference_sessions '+where,values)).rows[0].count);const rows=await client.query<SessionRow>('SELECT * FROM conference_sessions '+where+' ORDER BY created_at DESC,id DESC LIMIT $4 OFFSET $5',[...values,options.limit,options.offset]);return {items:rows.rows.map(sessionDto),total,offset:options.offset,limit:options.limit};},true);
}
function newCode(){const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';return Array.from({length:12},()=>alphabet[randomInt(alphabet.length)]).join('');}
export async function createConferenceSession(input:unknown,actor:Actor):Promise<ConferenceSession>{
 authorize(actor);const value=validated(sessionInputSchema,input);
 if(process.env.SITE_ENV==='production'&&process.env.CONFERENCE_RETENTION_ENABLED!=='true')throw new HttpError(503,'MAINTENANCE_REQUIRED','La maintenance des réponses doit être activée par l’administrateur technique avant de créer une session.');
 return transaction(async client=>{const template=(await client.query<TemplateRow>('SELECT * FROM conference_templates WHERE id=$1 FOR SHARE',[value.templateId])).rows[0];if(!template)throw notFound();checkVersion(template.version,value.version);if(template.archived)throw new HttpError(409,'ARCHIVED','Restaurez cette conférence avant de créer une session.');
 const assets=await validateAssets(client,template.slides);
 const row=(await client.query<SessionRow>("INSERT INTO conference_sessions(template_id,title,code,rehearsal,questions,slides,active_slide_id,created_by,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+($9::int*interval '1 day')) RETURNING *",[template.id,value.title,newCode(),value.rehearsal,JSON.stringify(template.questions),JSON.stringify(template.slides),template.slides[0]?.id??null,actor.id,value.rehearsal?1:7])).rows[0];await syncAssetReferences(client,'session',row.id,assets);await audit(client,actor,'conference.session.created',row.id,row.title);return sessionDto(row);});
}
/** A session name is independent of its frozen presentation and recorded responses. */
export async function updateConferenceSession(id:string,input:unknown,actor:Actor):Promise<ConferenceSession>{
 authorize(actor);uuid(id);const value=validated(sessionUpdateSchema,input);
 return transaction(async client=>{const row=await sessionById(client,id,true);checkVersion(row.version,value.version);
  const updated=(await client.query<SessionRow>('UPDATE conference_sessions SET title=$2,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id,value.title])).rows[0];
  await audit(client,actor,'conference.session.renamed',id,updated.title);return sessionDto(updated);
 });
}
/** Delete only explicitly selected old rehearsals; a mixed or stale batch never partially succeeds. */
export async function deleteConferenceTestSessions(input:unknown,actor:Actor):Promise<{deleted:number}>{
 authorize(actor);const value=validated(sessionDeleteTestsSchema,input),items=[...value.items].sort((a,b)=>a.id.localeCompare(b.id));
 return transaction(async client=>{
  const ids=items.map(item=>item.id);
  // The same ordered locks serialize deletion with votes, controls, renames and retention.
  const rows=(await client.query<SessionRow&{expired:boolean}>('SELECT *,expires_at<=now() AS expired FROM conference_sessions WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids])).rows;
  if(rows.length!==items.length)throw notFound();
  for(const row of rows){
   checkVersion(row.version,items.find(item=>item.id===row.id)!.version);
   if(!row.rehearsal)throw new HttpError(409,'REAL_SESSION','Les sessions réelles et leurs bilans ne peuvent pas être supprimés. Aucune répétition n’a été supprimée.');
   if(row.status!=='ended'&&!row.expired)throw new HttpError(409,'ACTIVE_TEST','Terminez cette répétition avant de la supprimer, ou attendez l’expiration de son lien. Aucune répétition n’a été supprimée.');
  }
  for(const row of rows)await audit(client,actor,'conference.session.deleted',row.id,row.title);
  // FK cascades remove response rows and session asset references, never the private files or templates.
  const deleted=(await client.query('DELETE FROM conference_sessions WHERE id=ANY($1::uuid[])',[ids])).rowCount??0;
  return {deleted};
 });
}
async function sessionById(client:PoolClient,id:string,lock=false){uuid(id);const row=(await client.query<SessionRow>('SELECT * FROM conference_sessions WHERE id=$1'+(lock?' FOR UPDATE':''),[id])).rows[0];if(!row)throw notFound();return row;}
async function sessionByCode(client:PoolClient,code:string,lock=false){if(!codePattern.test(code))throw notFound();const row=(await client.query<SessionRow>('SELECT * FROM conference_sessions WHERE code=$1 AND expires_at>now()'+(lock?' FOR SHARE':''),[code])).rows[0];if(!row)throw notFound();return row;}
export function aggregateConferenceResults(questions:ConferenceQuestion[],rehearsal:boolean,rows:Array<{question_id:string;option_ids:string[]}>):ConferenceResult[]{
 return questions.map(question=>{const replies=rows.filter(row=>row.question_id===question.id),responses=replies.length,suppressed=responses<(rehearsal?1:CONFERENCE_MIN_RESULTS);return {questionId:question.id,responses,suppressed,options:question.options.map(option=>{const count=replies.filter(row=>row.option_ids.includes(option.id)).length;return {id:option.id,label:option.label,count:suppressed?null:count,percentage:suppressed?null:Math.round(count/responses*1000)/10};})};});
}
async function results(client:PoolClient,row:SessionRow,questionId?:string):Promise<ConferenceResult[]>{
 if(row.archived_results)return questionId?row.archived_results.filter(result=>result.questionId===questionId):row.archived_results;
 // Aggregate in SQL: only counts leave the database, never voter identifiers or reply rows.
 const counts=(await client.query<{question_id:string;option_id:string;count:number;responses:number}>(`WITH totals AS (SELECT question_id,count(*)::int responses FROM conference_responses WHERE session_id=$1 AND ($2::uuid IS NULL OR question_id=$2) GROUP BY question_id), choices AS (SELECT question_id,jsonb_array_elements_text(option_ids) option_id FROM conference_responses WHERE session_id=$1 AND ($2::uuid IS NULL OR question_id=$2)) SELECT c.question_id,c.option_id,count(*)::int count,t.responses FROM choices c JOIN totals t USING(question_id) GROUP BY c.question_id,c.option_id,t.responses`,[row.id,questionId??null])).rows;
 return row.questions.filter(question=>!questionId||question.id===questionId).map(question=>{const matching=counts.filter(count=>count.question_id===question.id),responses=matching[0]?.responses??0,suppressed=responses<(row.rehearsal?1:CONFERENCE_MIN_RESULTS);return {questionId:question.id,responses,suppressed,options:question.options.map(option=>{const count=matching.find(value=>value.option_id===option.id)?.count??0;return {id:option.id,label:option.label,count:suppressed?null:count,percentage:suppressed?null:Math.round(count/responses*1000)/10};})};});
}
async function detail(client:PoolClient,row:SessionRow):Promise<ConferenceDetail>{return {session:sessionDto(row),results:await results(client,row),generatedAt:new Date().toISOString()};}
export async function getConferenceSession(id:string,actor:Actor):Promise<ConferenceDetail>{authorize(actor);return transaction(async client=>detail(client,await sessionById(client,id)),true);}
export async function controlConferenceSession(id:string,input:unknown,actor:Actor):Promise<ConferenceDetail>{
 authorize(actor);const value=validated(controlSchema,input);return transaction(async client=>{const row=await sessionById(client,id,true);checkVersion(row.version,value.version);if(row.status==='ended'||row.expires_at.getTime()<=Date.now())throw new HttpError(409,'ENDED','Cette session est terminée ou expirée. Créez une nouvelle session.');
 let status:ConferenceSession['status']=row.status,active=row.active_question_id,visible=row.results_visible,activeSlide=row.active_slide_id;
 const revealed=[...row.revealed_question_ids];
 if(value.action==='navigate'){
  const slide=row.slides.find(slide=>slide.id===value.slideId);if(!slide)throw new HttpError(422,'SLIDE','Cette diapositive ne fait pas partie de la session.');
  activeSlide=slide.id;active=slide.kind==='question'?slide.questionId:null;status=active?'closed':'waiting';visible=false;
 }
 else if(value.action==='open'){
  if(!row.questions.some(question=>question.id===value.questionId))throw new HttpError(422,'QUESTION','Cette question ne fait pas partie de la session.');
  const slide=row.slides.find(slide=>slide.id===activeSlide);
  if(row.slides.length&&(slide?.kind!=='question'||slide.questionId!==value.questionId))throw new HttpError(409,'SLIDE_QUESTION','Affichez la diapositive de cette question avant d’ouvrir son vote.');
  if(revealed.includes(value.questionId!))throw new HttpError(409,'RESULTS_REVEALED','Les résultats de cette question ont été révélés. Le vote ne peut plus être rouvert. Créez une nouvelle session pour un nouveau vote.');
  status='open';active=value.questionId!;visible=false;
 }
 else if(value.action==='close'){if(row.status!=='open')throw new HttpError(409,'STATE','Aucun vote n’est ouvert.');status='closed';}
 else if(value.action==='end'){status='ended';visible=false;}
 else {if(!active)throw new HttpError(409,'STATE','Affichez une question avant d’afficher ses résultats.');visible=value.action==='reveal';if(visible){status='closed';if(!revealed.includes(active))revealed.push(active);}}
 const updated=(await client.query<SessionRow>('UPDATE conference_sessions SET status=$2,active_question_id=$3,results_visible=$4,active_slide_id=$5,revealed_question_ids=$6,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id,status,active,visible,activeSlide,JSON.stringify(revealed)])).rows[0];await audit(client,actor,'conference.session.'+value.action,id,row.title);return detail(client,updated);});
}
export function newParticipantToken(){return randomBytes(32).toString('base64url');}
export function participantHash(token:string,sessionId:string,questionId:string){
 if(!participantPattern.test(token))throw new HttpError(401,'JOIN_REQUIRED','Rejoignez la session avant de répondre.');
 const secret=process.env.BETTER_AUTH_SECRET;if(!secret||secret.length<32)throw new Error('Conference secret unavailable');
 return createHmac('sha256',secret).update('calas-conference-v1\0'+sessionId+'\0'+questionId+'\0'+token).digest('hex');
}
export async function getPublicConference(code:string,token?:string):Promise<ConferencePublicState>{
 return transaction(async client=>{
  const row=await sessionByCode(client,code),question=row.status==='ended'?null:row.questions.find(question=>question.id===row.active_question_id)??null;
  const joined=Boolean(token&&participantPattern.test(token));let selection:string[]|null=null,result:ConferenceResult|null=null,explanation:string|null=null;
  if(question&&joined){
   selection=(await client.query<{option_ids:string[]}>('SELECT option_ids FROM conference_responses WHERE session_id=$1 AND question_id=$2 AND voter_hash=$3',[row.id,question.id,participantHash(token!,row.id,question.id)])).rows[0]?.option_ids??null;
   if(row.status==='closed'&&row.results_visible&&row.revealed_question_ids.includes(question.id)){
    result=(await results(client,row,question.id))[0];explanation=question.explanation??null;
   }
  }
  return {title:row.title,rehearsal:row.rehearsal,status:row.status,expiresAt:row.expires_at.toISOString(),version:row.version,
   question:question?{id:question.id,title:question.title,type:question.type,options:question.options}:null,selection,joined,result,explanation};
 },true);
}
export async function recordConferenceVote(code:string,token:string,input:unknown):Promise<{accepted:true;selection:string[]}>{
 const value=validated(voteSchema,input);return transaction(async client=>{const row=await sessionByCode(client,code,true);const question=row.questions.find(question=>question.id===value.questionId);if(!question)throw new HttpError(422,'QUESTION','Cette question ne fait pas partie de la session.');const selection=validateSelection(question,value.optionIds),hash=participantHash(token,row.id,question.id);
 const previous=(await client.query<{option_ids:string[]}>('SELECT option_ids FROM conference_responses WHERE session_id=$1 AND question_id=$2 AND voter_hash=$3',[row.id,question.id,hash])).rows[0];
 if(previous){if(JSON.stringify(previous.option_ids)!==JSON.stringify(selection))throw new HttpError(409,'ALREADY_VOTED','Votre réponse est déjà enregistrée. Elle ne peut pas être remplacée.');return {accepted:true,selection};}
 if(row.status!=='open'||row.active_question_id!==question.id||row.revealed_question_ids.includes(question.id))throw new HttpError(409,'VOTE_CLOSED','Le vote de cette question est fermé.');
 const inserted=await client.query('INSERT INTO conference_responses(session_id,question_id,voter_hash,option_ids) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING question_id',[row.id,question.id,hash,JSON.stringify(selection)]);
 if(!inserted.rowCount){const winner=(await client.query<{option_ids:string[]}>('SELECT option_ids FROM conference_responses WHERE session_id=$1 AND question_id=$2 AND voter_hash=$3',[row.id,question.id,hash])).rows[0];if(JSON.stringify(winner?.option_ids)!==JSON.stringify(selection))throw new HttpError(409,'ALREADY_VOTED','Votre réponse est déjà enregistrée. Elle ne peut pas être remplacée.');}
 return {accepted:true,selection};});
}
const csvCell=(value:unknown)=>'"'+String(value??'').replace(/^[\s]*[=+@-]/,"'$&").replaceAll('"','""')+'"';
export function conferenceCsv(value:ConferenceDetail):string{
 const lines:unknown[][]=[['Session','Mode','Date','Question','Réponses enregistrées','Choix','Nombre','Pourcentage des répondants','Résultat protégé']];
 for(const question of value.session.questions){const result=value.results.find(result=>result.questionId===question.id)!;for(const option of result.options)lines.push([value.session.title,value.session.rehearsal?'Répétition':'Réelle',value.session.createdAt,question.title,result.responses,option.label,option.count,option.percentage,result.suppressed?'Oui':'Non']);}
 return '\uFEFF'+lines.map(line=>line.map(csvCell).join(';')).join('\r\n')+'\r\n';
}
/** Explicit maintenance only, never invoked from GET, build or application startup.
 * Retain aggregate results; discard all question-scoped deduplication identifiers.
 * The suppressed breakdowns stay suppressed after archival. */
export async function archiveExpiredConferenceResponses():Promise<{sessions:number;responses:number}>{
 return transaction(async client=>{const rows=(await client.query<SessionRow>("SELECT * FROM conference_sessions WHERE expires_at < now()-interval '30 days' AND archived_results IS NULL ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED")).rows;let responses=0;for(const row of rows){const aggregates=await results(client,row);await client.query("UPDATE conference_sessions SET archived_results=$2,status='ended',results_visible=false,version=version+1,updated_at=now() WHERE id=$1",[row.id,JSON.stringify(aggregates)]);responses+=(await client.query('DELETE FROM conference_responses WHERE session_id=$1',[row.id])).rowCount??0;}return {sessions:rows.length,responses};});
}

// Kept exported for scripts that construct explicit, reviewed conference inputs.
export type {ConferenceInput};
