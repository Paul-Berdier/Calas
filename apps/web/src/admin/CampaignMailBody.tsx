import { useId, useState } from 'react';
import { Button } from './ui';
import './campaign-mail-preview.css';

/** The server uses the SMTP formatter with inactive links and a restrictive CSP. */
export function CampaignMailBody({html,text}: {html:string;text:string}) {
  const [format,setFormat]=useState<'html'|'text'>('html');
  const panelId=useId();
  return <section className="outreach-stack" aria-label="Contenu final du courriel">
    <div className="admin-actions" role="group" aria-label="Format de l’aperçu">
      <Button variant={format==='html'?'primary':'secondary'} aria-pressed={format==='html'} aria-controls={panelId} onClick={()=>setFormat('html')}>Rendu du mail</Button>
      <Button variant={format==='text'?'primary':'secondary'} aria-pressed={format==='text'} aria-controls={panelId} onClick={()=>setFormat('text')}>Version texte</Button>
    </div>
    <p className="admin-hint">Les liens sont désactivés dans cet aperçu. La version texte accompagne aussi chaque envoi.</p>
    <div id={panelId}>
      {format==='html'?<iframe
        className="outreach-mail-frame"
        title="Aperçu HTML du courriel — liens désactivés"
        srcDoc={html}
        sandbox=""
        referrerPolicy="no-referrer"
      />:<div className="outreach-message outreach-final-message" aria-label="Version texte du courriel">{text}</div>}
    </div>
  </section>;
}
