import type {APIRoute} from 'astro';
import {requireEditor} from '../../../../server/auth/permissions';
import {consumeRateLimit} from '../../../../server/auth/rate-limit';
import {assertSameOrigin,HttpError,json,jsonError,readJson} from '../../../../server/http';
import {conferenceInputSchema,conferenceUpdateSchema,controlSchema,sessionDeleteTestsSchema,sessionInputSchema,sessionUpdateSchema} from '../../../../server/conferences/validation';
import {conferenceCsv,controlConferenceSession,createConferenceSession,createConferenceTemplate,deleteConferenceTestSessions,getConferenceSession,getConferenceTemplate,listConferenceSessions,listConferenceTemplates,updateConferenceSession,updateConferenceTemplate} from '../../../../server/conferences/service';
import {CONFERENCE_DOCUMENT_MAX_BYTES} from '../../../../lib/conferences';
import {getConferenceComparison} from '../../../../server/conferences/comparison';

export const ALL:APIRoute=async({request,params})=>{try{
 const actor=await requireEditor(request),parts=(params.path||'').split('/').filter(Boolean),[collection,id,action]=parts;
 if(parts.length>3||!['templates','sessions','comparison'].includes(collection))throw new HttpError(404,'NOT_FOUND','Cette page est introuvable.');
 if(!await consumeRateLimit('conference:admin:'+actor.id,240,60))throw new HttpError(429,'RATE_LIMIT','Patientez avant de réessayer.');
 if(request.method==='GET'){
  if(collection==='comparison'){
   if(action||(id&&id!=='export'))throw new HttpError(404,'NOT_FOUND','Cette page est introuvable.');
   const search=new URL(request.url).searchParams;
   if(search.getAll('sessionIds').length!==1||[...search.keys()].some(key=>key!=='sessionIds')||(search.get('sessionIds')?.length??0)>147)throw new HttpError(422,'QUERY','Choisissez entre deux et quatre sessions distinctes.');
   const comparison=await getConferenceComparison({sessionIds:search.get('sessionIds')!.split(',')},actor);
   return id==='export'?new Response(comparison.csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="calas-comparaison-conferences.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}}):json(comparison);
  }
  if(!id){const search=new URL(request.url).searchParams;const keys=['q','offset','limit',...(collection==='sessions'?['templateId','rehearsal']:[])];if([...search.keys()].some(key=>!keys.includes(key)||search.getAll(key).length>1))throw new HttpError(422,'QUERY','Ces filtres sont invalides.');const options=Object.fromEntries(search);return json(collection==='templates'?await listConferenceTemplates(actor,options):await listConferenceSessions(actor,options));}
  if(collection==='sessions'&&!action)return json(await getConferenceSession(id,actor));
  if(collection==='templates'&&!action)return json(await getConferenceTemplate(id,actor));
  if(collection==='sessions'&&action==='export'){const detail=await getConferenceSession(id,actor);return new Response(conferenceCsv(detail),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="calas-conference-'+detail.session.id+'.csv"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
 }
 assertSameOrigin(request);
 if(collection==='templates'&&request.method==='POST'&&!id)return json(await createConferenceTemplate(await readJson(request,conferenceInputSchema,CONFERENCE_DOCUMENT_MAX_BYTES),actor),201);
 if(collection==='templates'&&request.method==='PATCH'&&id&&!action)return json(await updateConferenceTemplate(id,await readJson(request,conferenceUpdateSchema,CONFERENCE_DOCUMENT_MAX_BYTES),actor));
 if(collection==='sessions'&&request.method==='POST'&&!id)return json(await createConferenceSession(await readJson(request,sessionInputSchema,2000),actor),201);
 if(collection==='sessions'&&request.method==='PATCH'&&id&&!action)return json(await updateConferenceSession(id,await readJson(request,sessionUpdateSchema,2000),actor));
 if(collection==='sessions'&&request.method==='POST'&&id==='delete-tests'&&!action)return json(await deleteConferenceTestSessions(await readJson(request,sessionDeleteTestsSchema,16000),actor));
 if(collection==='sessions'&&request.method==='POST'&&id&&action==='control')return json(await controlConferenceSession(id,await readJson(request,controlSchema,1500),actor));
 throw new HttpError(405,'METHOD_NOT_ALLOWED','Cette opération est indisponible.');
}catch(error){return jsonError(error);}};
