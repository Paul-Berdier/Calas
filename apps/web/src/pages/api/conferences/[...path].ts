import type {APIRoute} from 'astro';
import {createHash} from 'node:crypto';
import {clientAddress} from '../../../server/client-address';
import {consumeRateLimit} from '../../../server/auth/rate-limit';
import {assertSameOrigin,HttpError,json,jsonError,readJson} from '../../../server/http';
import {getPublicConference,newParticipantToken,recordConferenceVote} from '../../../server/conferences/service';
import {codePattern,emptySchema,participantPattern,voteSchema} from '../../../server/conferences/validation';
import {limitConferenceRead} from '../../../server/conferences/access';

export const ALL:APIRoute=async({request,params,cookies,clientAddress:adapterAddress})=>{
 const address=clientAddress(request,adapterAddress);
 try{
  const parts=(params.path||'').split('/').filter(Boolean),[code,action]=parts;
  if(parts.length>2||!codePattern.test(code||''))throw new HttpError(404,'NOT_FOUND','Cette session est introuvable ou son lien a expiré.');
  const cookieName='calas_vote_'+code,raw=cookies.get(cookieName)?.value,token=raw&&participantPattern.test(raw)?raw:undefined;
  if(request.method==='GET'&&!action){
   await limitConferenceRead(address,token);
   return json(await getPublicConference(code,token));
  }
  assertSameOrigin(request);
  if(request.method!=='POST'||!['join','vote'].includes(action))throw new HttpError(405,'METHOD_NOT_ALLOWED','Cette opération est indisponible.');
  if(!await consumeRateLimit('conference:write-ip:'+address,3000,60))throw new HttpError(429,'RATE_LIMIT','Patientez avant de réessayer.');
  if(action==='join'){
   await readJson(request,emptySchema,256);
   const next=token??newParticipantToken(),state=await getPublicConference(code,next);
   if(state.status==='ended')throw new HttpError(409,'ENDED','Cette session est terminée.');
   cookies.set(cookieName,next,{httpOnly:true,secure:new URL(request.url).protocol==='https:',sameSite:'lax',path:'/api/conferences/'+code+'/',maxAge:Math.max(1,Math.floor((new Date(state.expiresAt).getTime()-Date.now())/1000))});
   return json(state);
  }
  if(!token)throw new HttpError(401,'JOIN_REQUIRED','Rejoignez la session avant de répondre.');
  if(!await consumeRateLimit('conference:vote:'+createHash('sha256').update(token).digest('hex'),30,60))throw new HttpError(429,'RATE_LIMIT','Patientez avant de réessayer.');
  return json(await recordConferenceVote(code,token,await readJson(request,voteSchema,2000)));
 }catch(error){
  if(error instanceof HttpError&&error.status===404){try{if(!await consumeRateLimit('conference:unknown:'+address,60,60))return jsonError(new HttpError(429,'RATE_LIMIT','Patientez avant de réessayer.'));}catch{return jsonError(new Error('Rate limiter unavailable'));}}
  return jsonError(error);
 }
};
