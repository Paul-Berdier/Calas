import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ConferenceQuestion, ConferenceSlide } from '../lib/conferences';
import { conferenceAssetUrl, renderConferencePdf } from './conference-assets-client';
import './conference-slides.css';

function PdfPage({assetId,page,title}:{assetId:string;page:number;title:string}){
  const canvas=useRef<HTMLCanvasElement>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();setError('');setLoading(true);
    if(canvas.current)void renderConferencePdf(assetId,page,canvas.current,controller.signal).catch(()=>{if(!controller.signal.aborted)setError('Cette page ne peut pas être affichée. Vérifiez votre connexion puis réessayez.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[assetId,page,retry]);
  return <div className="conference-pdf-page" aria-busy={loading}>
    {loading&&<p role="status">Chargement de la page {page}…</p>}
    {error&&<div role="alert"><p>{error}</p><button type="button" className="admin-button admin-button-secondary" onClick={()=>setRetry(value=>value+1)}>Réessayer la page</button></div>}
    <canvas ref={canvas} hidden={loading||!!error} role="img" aria-label={`${title||'Document'} — page ${page}`}/>
  </div>;
}
/** Notes are intentionally never rendered by the shared slide view. */
export function ConferenceSlideView({slide,question,children,heading='h2'}:{slide:ConferenceSlide;question?:ConferenceQuestion;children?:ReactNode;heading?:'h1'|'h2'|'h3'}){
  const Heading=heading;
  const title=slide.kind==='question'?question?.title||slide.title:slide.title;
  return <section className={`conference-slide conference-slide-${slide.kind}`} aria-label="Diapositive affichée">
    {slide.kind==='pdf'?<><Heading className="conference-visually-hidden">{slide.title||`Page ${slide.page} du document`}</Heading><PdfPage assetId={slide.assetId} page={slide.page} title={slide.title}/></>:<>
      <Heading className={!title?'conference-visually-hidden':undefined}>{title||'Diapositive'}</Heading>
      {(slide.kind==='title'||slide.kind==='text'||slide.kind==='participation')&&<div className="conference-slide-copy">{slide.body}</div>}
      {slide.kind==='participation'&&(children??<p className="conference-note conference-participation-placeholder">Le QR code et le code de participation seront ajoutés pour chaque session.</p>)}
      {slide.kind==='image'&&<img src={conferenceAssetUrl(slide.assetId)} alt={slide.alt}/>}
      {slide.kind==='question'&&(children??<><ul>{question?.options.map(option=><li key={option.id}>{option.label}</li>)}</ul><p className="conference-note">{question?.type==='multiple'?'Plusieurs choix possibles.':'Un seul choix.'}</p></>)}
    </>}
  </section>;
}
