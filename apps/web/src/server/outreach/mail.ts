import nodemailer from 'nodemailer';
import {HttpError} from '../http';

export type MailOutcome='accepted'|'simulated'|'failed'|'uncertain'|'retry';
export interface OutreachMail {id:string;email:string;subject:string;body:string;campaignLink:string;unsubscribeLink:string;source:string;transport:'simulation'|'local'|'smtp'}
export function classifyMailError(error:unknown):MailOutcome{
 const e=error as {command?:string;responseCode?:number;code?:string};
 // An explicit SMTP rejection is known not accepted. A broken connection during DATA is not.
 if(e.responseCode&&e.responseCode>=500)return 'failed';
 if(e.responseCode&&e.responseCode>=400)return 'retry';
 if(e.command&&/^(CONN|AUTH|EHLO|HELO|STARTTLS|MAIL FROM|RCPT TO)$/i.test(e.command))return e.command==='AUTH'?'failed':'retry';
 return 'uncertain';
}
export function siteOrigin(){const url=new URL(process.env.SITE_URL||'http://localhost:4321');if(url.username||url.password||!['http:','https:'].includes(url.protocol))throw new HttpError(503,'OUTREACH_CONFIGURATION','L’adresse du site est incorrecte.');if(process.env.SITE_ENV==='production'&&url.protocol!=='https:')throw new HttpError(503,'OUTREACH_CONFIGURATION','Une adresse HTTPS est nécessaire.');return url.origin;}
export function mailContent(input:OutreachMail){const origin=siteOrigin();return `${input.body}\n\nDécouvrir Calas Conseil : ${origin}${input.campaignLink}\n\nCalas Conseil — La voie de la qualité relationnelle\nContact : contact@calas-conseil.fr\nCe message concerne votre activité professionnelle. Provenance de l’adresse : ${input.source}.\nInformations et droits sur vos données : ${origin}/confidentialite/\nNe plus recevoir de messages de prospection : ${origin}${input.unsubscribeLink}`;}
const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]!));
const htmlLines=(value:string)=>escapeHtml(value).replace(/\r\n|\r|\n/g,'<br>\n');
function localMailUrl(origin:string,path:string):string{
 if(!path.startsWith('/')||path.startsWith('//')||/[\\\u0000-\u0020\u007f]/.test(path))throw new HttpError(503,'OUTREACH_CONFIGURATION','Un lien du message est incorrect.');
 const href=origin+path,url=new URL(href);
 if(url.origin!==origin||url.username||url.password)throw new HttpError(503,'OUTREACH_CONFIGURATION','Un lien du message est incorrect.');
 // Preserve the exact existing campaign/opposition destinations; escaping happens only in HTML.
 return href;
}
/** Escaped text only: no author HTML, image, tracking pixel or remote stylesheet. */
export function mailHtmlContent(input:OutreachMail,options:{preview?:boolean}={}):string{
 const origin=siteOrigin();
 const campaign=localMailUrl(origin,input.campaignLink);
 const privacy=localMailUrl(origin,'/confidentialite/');
 const unsubscribe=localMailUrl(origin,input.unsubscribeLink);
 const link=(href:string,label:string,bold=false)=>`<a ${options.preview?'aria-disabled="true"':`href="${escapeHtml(href)}"`} style="color:#183744;text-decoration:underline;${bold?'font-weight:bold;':''}">${escapeHtml(label)}</a>`;
 const previewPolicy=options.preview?'<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;; img-src &#39;none&#39;; form-action &#39;none&#39;; base-uri &#39;none&#39;">':'';
 return `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${previewPolicy}<title>Calas Conseil</title></head>
<body style="margin:0;padding:0;background-color:#ffffff;color:#192b35;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;color:#192b35;">
<tr><td style="padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
<div style="margin:0;font-size:16px;line-height:24px;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">${htmlLines(input.body)}</div>
<p style="margin:24px 0;font-size:16px;line-height:24px;">${link(campaign,'Découvrir Calas Conseil',true)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border-top:1px solid #ded8cb;">
<tr><td style="padding-top:20px;font-family:Arial,Helvetica,sans-serif;color:#192b35;font-size:14px;line-height:21px;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;">
<p style="margin:0 0 16px;"><strong>Calas Conseil</strong> — La voie de la qualité relationnelle<br>Contact : contact@calas-conseil.fr</p>
<p style="margin:0 0 16px;">Ce message concerne votre activité professionnelle. Provenance de l’adresse : ${htmlLines(input.source)}.</p>
<p style="margin:0 0 12px;">${link(privacy,'Informations et droits sur vos données')}</p>
<p style="margin:0;">${link(unsubscribe,'Ne plus recevoir de messages de prospection')}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}
export async function deliverOutreachMail(input:OutreachMail):Promise<MailOutcome>{
 if(input.transport==='simulation')return 'simulated';
 const local=input.transport==='local';
 const host=local?(process.env.AUTH_SMTP_HOST||'127.0.0.1'):(process.env.SMTP_HOST||'');
 if(local&&(process.env.SITE_ENV==='production'||!['127.0.0.1','localhost','mail'].includes(host)))return 'failed';
 if(!local&&(process.env.OUTREACH_MAIL_TRANSPORT!=='smtp'||process.env.ALLOW_REAL_EMAIL!=='true'||!host||!process.env.SMTP_USER||!process.env.SMTP_PASS||!process.env.SMTP_FROM))return 'failed';
 const port=Number(local?(process.env.AUTH_SMTP_PORT||11025):(process.env.SMTP_PORT||587));
 if(!Number.isInteger(port)||port<1||port>65535)return 'failed';
 const mailer=nodemailer.createTransport({host,port,secure:!local&&process.env.SMTP_SECURE==='true',requireTLS:!local&&process.env.SMTP_SECURE!=='true',auth:local?undefined:{user:process.env.SMTP_USER!,pass:process.env.SMTP_PASS!},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,logger:false,debug:false});
 try{const origin=siteOrigin();const result=await mailer.sendMail({from:local?'Calas Conseil <contact@example.test>':process.env.SMTP_FROM!,to:input.email,subject:input.subject,text:mailContent(input),html:mailHtmlContent(input),messageId:`<calas-outreach-${input.id}@${new URL(origin).hostname}>`,headers:{'List-Unsubscribe':`<${origin}${input.unsubscribeLink}>`},disableFileAccess:true,disableUrlAccess:true});return result.accepted?.length?'accepted':'failed';}catch(error){return classifyMailError(error);}finally{mailer.close();}
}
