import {createHash} from 'node:crypto';
import {z} from 'zod';
import {CONFERENCE_MIN_RESULTS, type ConferenceComparison, type ConferenceComparisonCell, type ConferenceComparisonSession, type ConferenceQuestion, type ConferenceResult} from '../../lib/conferences';
import type {Actor} from '../auth/permissions';
import {getPool} from '../db';
import {HttpError} from '../http';
import {validated} from './validation';

export const conferenceComparisonSchema=z.object({sessionIds:z.array(z.uuid().transform(value=>value.toLowerCase())).min(2).max(4)
 .refine(ids=>new Set(ids).size===ids.length,'Choisissez des sessions distinctes.')}).strict();
interface ComparisonSource {session:ConferenceComparisonSession;questions:ConferenceQuestion[];results:ConferenceResult[]}
interface ComparisonRow {id:string;title:string;created_at:Date;rehearsal:boolean;status:ConferenceComparisonSession['status'];questions:ConferenceQuestion[];archived_results:ConferenceResult[]|null}
interface CountRow {session_id:string;question_id:string;option_id:string;count:number;responses:number}
const normalize=(value:string)=>value.normalize('NFC').trim();

/** Deliberately preserves case, punctuation, internal spaces and option order. */
export function conferenceQuestionSignature(question:ConferenceQuestion):string {
 return JSON.stringify({title:normalize(question.title),type:question.type,options:question.options.map(option=>({label:normalize(option.label),exclusive:option.exclusive===true}))});
}
const signatureKey=(signature:string)=>createHash('sha256').update(signature).digest('hex');

function cell(source:ComparisonSource,question:ConferenceQuestion):ConferenceComparisonCell {
 const result=source.results.find(result=>result.questionId===question.id),responses=result?.responses??0;
 const suppressed=!result||result.suppressed||responses<(source.session.rehearsal?1:CONFERENCE_MIN_RESULTS);
 return {sessionId:source.session.id,questionId:question.id,responses,suppressed,options:question.options.map(option=>{
  const count=result?.options.find(value=>value.id===option.id)?.count??null;
  const visible=!suppressed&&count!==null;
  return {count:visible?count:null,percentage:visible?Math.round(count/responses*1000)/10:null,deltaPoints:null};
 })};
}

/** Only aggregate snapshots enter this function; no individual response or participant hash. */
export function buildConferenceComparison(sources:ComparisonSource[],generatedAt:string):ConferenceComparison {
 if(sources.length<2||sources.length>4||new Set(sources.map(source=>source.session.id)).size!==sources.length)throw new HttpError(422,'COMPARISON_SELECTION','Choisissez entre deux et quatre sessions distinctes.');
 if(sources.some(source=>source.session.rehearsal!==sources[0].session.rehearsal))throw new HttpError(422,'COMPARISON_MODE','Les sessions réelles et les répétitions doivent être comparées séparément.');
 const maps=sources.map(source=>{
  const map=new Map<string,ConferenceQuestion[]>();
  for(const question of source.questions){const signature=conferenceQuestionSignature(question);map.set(signature,[...(map.get(signature)??[]),question]);}
  return map;
 });
 const comparison:ConferenceComparison={sessions:sources.map(source=>({...source.session})),referenceSessionId:sources[0].session.id,generatedAt,questions:[],excluded:[],csv:''};
 const signatures=new Set(maps.flatMap(map=>[...map.keys()]));
 for(const signature of signatures){
  const matches=maps.map(map=>map.get(signature)??[]),first=matches.find(questions=>questions.length)![0],key=signatureKey(signature);
  const ambiguous=matches.some(questions=>questions.length>1),common=matches.every(questions=>questions.length===1);
  if(ambiguous||!common){comparison.excluded.push({key,title:normalize(first.title),type:first.type,reason:ambiguous?'ambiguous':'not_common',
   message:ambiguous?'Cette question est répétée à l’identique dans une session ; son rapprochement serait ambigu.':'Le libellé, le type ou les choix ordonnés (y compris les choix exclusifs) ne sont pas identiques dans toutes les sessions, ou la question est absente.',
   sessionIds:sources.filter((_,index)=>matches[index].length>0).map(source=>source.session.id)});continue;}
  const cells=sources.map((source,index)=>cell(source,matches[index][0]));
  for(const value of cells)for(let index=0;index<value.options.length;index++){
   const current=value.options[index],reference=cells[0].options[index];
   // Never derive a delta from a concealed cell and never pool small groups.
   if(current.percentage!==null&&reference.percentage!==null)current.deltaPoints=Math.round((current.percentage-reference.percentage)*10)/10;
  }
  comparison.questions.push({key,title:normalize(first.title),type:first.type,options:first.options.map(option=>({label:normalize(option.label),exclusive:option.exclusive===true})),cells});
 }
 comparison.csv=conferenceComparisonCsv(comparison);
 return comparison;
}

function csvCell(value:unknown):string {
 let text=value===null||value===undefined?'':String(value);
 if(/^\s*[=+\-@]/.test(text)||/^[\t\r\n]/.test(text))text="'"+text;
 return '"'+text.replaceAll('"','""')+'"';
}
export function conferenceComparisonCsv(comparison:ConferenceComparison):string {
 const rows:unknown[][]=[['Ligne','Question','Type de question','Session','Date de session','Mode','Source des résultats','Réponses','Choix','Nombre','Pourcentage','Écart en points','Session de référence','Répartition masquée','Motif','Instantané']];
 const reference=comparison.sessions.find(session=>session.id===comparison.referenceSessionId)!;
 for(const question of comparison.questions)for(const value of question.cells){
  const session=comparison.sessions.find(session=>session.id===value.sessionId)!;
  for(let index=0;index<question.options.length;index++){const option=value.options[index];rows.push(['Résultat',question.title,question.type,session.title,session.createdAt,session.rehearsal?'Répétition':'Réelle',session.archived?'Agrégats conservés':'Résultats courants',value.responses,question.options[index].label,option.count,option.percentage,option.deltaPoints,reference.title,value.suppressed?'Oui':'Non','',comparison.generatedAt]);}
 }
 for(const excluded of comparison.excluded)rows.push(['Question exclue',excluded.title,excluded.type,excluded.sessionIds.map(id=>comparison.sessions.find(session=>session.id===id)!.title).join(' | '),'','','','','','','','',reference.title,'',excluded.message,comparison.generatedAt]);
 return '\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
}

export async function getConferenceComparison(input:unknown,actor:Actor):Promise<ConferenceComparison> {
 if(!actor?.id||!['administrator','editor'].includes(actor.role))throw new HttpError(403,'FORBIDDEN','Cet accès est réservé à l’équipe Calas Conseil.');
 const {sessionIds}=validated(conferenceComparisonSchema,input),client=await getPool().connect();
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const generatedAt=(await client.query<{generated_at:Date}>('SELECT transaction_timestamp() AS generated_at')).rows[0].generated_at.toISOString();
  // Select explicitly: access codes and creator identities are not needed for statistics.
  const rows=(await client.query<ComparisonRow>('SELECT id,title,created_at,rehearsal,status,questions,archived_results FROM conference_sessions WHERE id=ANY($1::uuid[])',[sessionIds])).rows;
  if(rows.length!==sessionIds.length)throw new HttpError(404,'NOT_FOUND','Une des sessions sélectionnées est introuvable.');
  const ordered=sessionIds.map(id=>rows.find(row=>row.id===id)!);
  if(ordered.some(row=>row.rehearsal!==ordered[0].rehearsal))throw new HttpError(422,'COMPARISON_MODE','Les sessions réelles et les répétitions doivent être comparées séparément.');
  const currentIds=ordered.filter(row=>row.archived_results===null).map(row=>row.id);
  const counts=currentIds.length?(await client.query<CountRow>(`WITH totals AS (
   SELECT session_id,question_id,count(*)::int responses FROM conference_responses WHERE session_id=ANY($1::uuid[]) GROUP BY session_id,question_id
  ), choices AS (
   SELECT session_id,question_id,jsonb_array_elements_text(option_ids) option_id FROM conference_responses WHERE session_id=ANY($1::uuid[])
  ) SELECT c.session_id,c.question_id,c.option_id,count(*)::int count,t.responses FROM choices c JOIN totals t USING(session_id,question_id) GROUP BY c.session_id,c.question_id,c.option_id,t.responses`,[currentIds])).rows:[];
  const sources:ComparisonSource[]=ordered.map(row=>({session:{id:row.id,title:row.title,createdAt:row.created_at.toISOString(),rehearsal:row.rehearsal,status:row.status,archived:row.archived_results!==null},questions:row.questions,
   results:row.archived_results??row.questions.map(question=>{const values=counts.filter(value=>value.session_id===row.id&&value.question_id===question.id),responses=values[0]?.responses??0,suppressed=responses<(row.rehearsal?1:CONFERENCE_MIN_RESULTS);return {questionId:question.id,responses,suppressed,options:question.options.map(option=>({id:option.id,label:option.label,count:suppressed?null:values.find(value=>value.option_id===option.id)?.count??0,percentage:null}))};})}));
  const result=buildConferenceComparison(sources,generatedAt);
  await client.query('COMMIT');return result;
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
