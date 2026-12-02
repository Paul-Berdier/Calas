import {createHash} from 'node:crypto';
import {consumeRateLimit} from '../auth/rate-limit';
import {HttpError} from '../http';

/** A participant cookie is user-controlled, so it must never replace the IP ceiling.
 * 5,000 reads/minute leaves room for 100+ phones polling behind one company router. */
export async function limitConferenceRead(address:string,token?:string,consume:typeof consumeRateLimit=consumeRateLimit):Promise<void>{
 if(!await consume('conference:read-ip:'+address,5000,60))throw new HttpError(429,'RATE_LIMIT','Patientez avant de réessayer.');
 if(token&&!await consume('conference:read-token:'+createHash('sha256').update(token).digest('hex'),90,60))throw new HttpError(429,'RATE_LIMIT','Patientez avant de réessayer.');
}
