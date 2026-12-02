import { useEffect, useRef, useState } from 'react';
import { Button, Field } from './ui';
import { previewConferencePdf, uploadConferenceAsset, type ConferenceAsset } from './conference-assets-client';

export function ConferenceAssetImport({kind,remaining,onImported,onCancel,onBusy}:{kind:'image'|'pdf';remaining:number;onImported:(asset:ConferenceAsset,pages:number[])=>void;onCancel:()=>void;onBusy:(busy:boolean)=>void}){
  const [file,setFile]=useState<File>(),[pages,setPages]=useState<Array<{page:number;url:string}>>([]),[selected,setSelected]=useState<number[]>([]);
  const [phase,setPhase]=useState<'choose'|'reading'|'ready'|'uploading'>('choose'),[progress,setProgress]=useState(0),[error,setError]=useState('');
  const controller=useRef<AbortController|undefined>(undefined),urls=useRef<string[]>([]),attempt=useRef(crypto.randomUUID()),uploaded=useRef<ConferenceAsset|undefined>(undefined);
  const generation=useRef(0),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;generation.current++;controller.current?.abort();urls.current.forEach(URL.revokeObjectURL);};},[]);
  useEffect(()=>{onBusy(phase==='reading'||phase==='uploading');return()=>onBusy(false);},[phase,onBusy]);
  async function choose(next?:File){
    if(!next)return;controller.current?.abort();const abort=new AbortController();controller.current=abort;const current=++generation.current;
    urls.current.forEach(URL.revokeObjectURL);urls.current=[];setPages([]);setError('');setFile(next);attempt.current=crypto.randomUUID();uploaded.current=undefined;
    if(next.size>(kind==='pdf'?20:12)*1024*1024){setError(`Le fichier dépasse la limite de ${kind==='pdf'?20:12} Mo.`);setPhase('choose');return;}
    if(kind==='image'){
      if(!['image/jpeg','image/png','image/webp'].includes(next.type)){setError('Choisissez une image JPEG, PNG ou WebP.');setPhase('choose');return;}
      const url=URL.createObjectURL(next);urls.current=[url];setPages([{page:1,url}]);setSelected([1]);setPhase('ready');return;
    }
    setPhase('reading');setProgress(0);
    try{
      const result=await previewConferencePdf(next,abort.signal,setProgress);
      if(current!==generation.current||abort.signal.aborted){result.forEach(page=>URL.revokeObjectURL(page.url));return;}
      urls.current=result.map(page=>page.url);setPages(result);setSelected(result.slice(0,remaining).map(page=>page.page));setPhase('ready');
    }catch(cause){if(current!==generation.current||abort.signal.aborted)return;setError(cause instanceof Error?cause.message:'Le PDF ne peut pas être lu.');setPhase('choose');}
  }
  async function upload(){
    if(!file||!selected.length||phase==='uploading')return;setPhase('uploading');setError('');
    try{uploaded.current??=await uploadConferenceAsset(file,attempt.current);if(mounted.current)onImported(uploaded.current,[...selected].sort((a,b)=>a-b));}
    catch(cause){if(mounted.current){setError((cause as Error).message);setPhase('ready');}}
  }
  return <div className="conference-stack">
    <p>{kind==='pdf'?'Chaque page sélectionnée devient une diapositive fidèle au PDF. Les lettres et les objets de ces pages ne sont pas modifiables ; vous pourrez changer leur ordre, leur titre et vos notes.':'Votre image sera conservée dans les fichiers privés des conférences, accessibles à l’équipe.'}</p>
    {kind==='pdf'&&<p className="admin-hint">Depuis Google Slides ou PowerPoint, exportez votre présentation en PDF puis sélectionnez ce fichier. Les animations et les notes du logiciel ne sont pas importées.</p>}
    <Field label={kind==='pdf'?'Document PDF à importer':'Image à importer'} hint={kind==='pdf'?'20 Mo · 40 pages maximum':'JPEG, PNG ou WebP · 12 Mo maximum'}>{id=><input id={id} type="file" accept={kind==='pdf'?'.pdf,application/pdf':'image/jpeg,image/png,image/webp'} disabled={phase==='reading'||phase==='uploading'||!!uploaded.current} onChange={event=>void choose(event.target.files?.[0])}/>}</Field>
    {phase==='reading'&&<><progress max={100} value={progress} aria-label="Lecture des pages PDF"/><p role="status">Préparation des pages : {progress} %</p><Button variant="secondary" onClick={()=>{generation.current++;controller.current?.abort();setPhase('choose');}}>Annuler la lecture</Button></>}
    {error&&<p role="alert" className="admin-error">{error}</p>}
    {!!pages.length&&<>
      {kind==='pdf'&&<div className="admin-actions"><Button variant="secondary" disabled={phase==='uploading'} onClick={()=>setSelected(pages.slice(0,remaining).map(page=>page.page))}>Sélectionner toutes les pages possibles</Button><Button variant="ghost" disabled={phase==='uploading'} onClick={()=>setSelected([])}>Tout désélectionner</Button><p role="status">{selected.length} page(s) choisie(s) · {remaining} place(s) restante(s)</p></div>}
      <div className="conference-import-pages">{pages.map(page=><label key={page.page} className="conference-import-page"><img src={page.url} alt={kind==='pdf'?`Aperçu de la page ${page.page}`:'Aperçu de l’image choisie'}/>{kind==='pdf'&&<span><input type="checkbox" aria-label={`Page ${page.page}`} checked={selected.includes(page.page)} disabled={phase==='uploading'||(!selected.includes(page.page)&&selected.length>=remaining)} onChange={event=>setSelected(current=>event.target.checked?[...current,page.page]:current.filter(value=>value!==page.page))}/> Page {page.page}</span>}</label>)}</div>
      <p className="admin-hint">Aucun fichier n’est transmis avant votre confirmation. L’import reste privé et ne modifie aucune session existante.</p>
      <Button loading={phase==='uploading'} disabled={!selected.length||selected.length>remaining||phase==='reading'} onClick={()=>void upload()}>{uploaded.current?'Réessayer l’ajout':kind==='pdf'?`Importer ${selected.length} page(s)`:'Importer l’image'}</Button>
    </>}
    <Button variant="ghost" disabled={phase==='uploading'||phase==='reading'} onClick={onCancel}>Annuler l’import</Button>
  </div>;
}
