import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react';
import type { ConferenceQuestion, ConferenceSlide } from '../lib/conferences';
import { Button, ConfirmDialog, Field, Modal } from './ui';
import { ConferenceSlideView } from './ConferenceSlideView';
import { ConferenceAssetImport } from './ConferenceAssetImport';

const kindLabels:Record<ConferenceSlide['kind'],string>={title:'Titre',text:'Texte',participation:'Participation',image:'Image',pdf:'Page PDF',question:'Question'};
export function ConferenceSlideEditor({slides,questions,onChange,onCreateQuestion,onBusy}:{slides:ConferenceSlide[];questions:ConferenceQuestion[];onChange:(slides:ConferenceSlide[])=>void;onCreateQuestion:()=>void;onBusy:(busy:boolean)=>void}){
  const [selectedId,setSelectedId]=useState(slides[0]?.id),[removeId,setRemoveId]=useState<string|null>(null);
  const [importKind,setImportKind]=useState<'pdf'|'image'|null>(null),[replaceId,setReplaceId]=useState<string|null>(null),[importBusy,setImportBusy]=useState(false);
  const index=Math.max(0,slides.findIndex(slide=>slide.id===selectedId)),selected=slides[index];
  const full=slides.length>=80;
  const preview=useRef<HTMLDivElement>(null),[overflow,setOverflow]=useState(false);
  useEffect(()=>{
    const element=preview.current;
    if(!element||!selected||!['title','text','participation'].includes(selected.kind)){setOverflow(false);return;}
    const measure=()=>setOverflow(element.getBoundingClientRect().height>element.getBoundingClientRect().width*9/16+10);
    const observer=new ResizeObserver(measure);observer.observe(element);measure();return()=>observer.disconnect();
  },[selected]);
  const reportBusy=useCallback((value:boolean)=>{setImportBusy(value);onBusy(value);},[onBusy]);
  function patch(values:Record<string,string|number>){if(selected)onChange(slides.map(slide=>slide.id===selected.id?{...slide,...values} as ConferenceSlide:slide));}
  function add(kind:'title'|'text'|'participation'){
    const slide:ConferenceSlide={id:crypto.randomUUID(),kind,title:kind==='title'?'Une nouvelle étape':kind==='participation'?'Participer à la conférence':'Votre message',notes:'',body:kind==='participation'?'Scannez le QR code ou ouvrez le lien partagé dans la conversation. Rejoignez la session, puis répondez lorsque le vote est ouvert.':''};
    onChange([...slides,slide]);setSelectedId(slide.id);
  }
  function move(direction:number){const next=[...slides];[next[index],next[index+direction]]=[next[index+direction],next[index]];onChange(next);}
  function closeImport(){if(importBusy)return;setImportKind(null);setReplaceId(null);}
  return <section className="conference-stack conference-deck-editor" aria-labelledby="conference-slides-heading">
    <div className="conference-row"><div><h2 id="conference-slides-heading">Votre présentation</h2><p className="admin-hint">{slides.length} / 80 diapositives · privées et partagées avec l’équipe</p></div><div className="admin-actions"><Button variant="secondary" disabled={full} onClick={()=>add('title')}><Plus size={16}/>Titre</Button><Button variant="secondary" disabled={full} onClick={()=>add('text')}><Plus size={16}/>Texte</Button><Button variant="secondary" disabled={full} onClick={()=>add('participation')}><Plus size={16}/>Participation</Button><Button variant="secondary" disabled={full} onClick={()=>setImportKind('image')}><Plus size={16}/>Image</Button><Button variant="secondary" disabled={full} onClick={()=>setImportKind('pdf')}>Importer un PDF</Button></div></div>
    {!slides.length?<div className="conference-deck-empty"><h3>Composez votre fil conducteur</h3><p>Ajoutez des titres, du texte, des images ou les pages d’un PDF. Vous pouvez aussi conserver une conférence composée uniquement des questions ci-dessous.</p></div>:<div className="conference-deck-grid">
      <nav className="conference-slide-list" aria-label="Diapositives de la présentation">{slides.map((slide,position)=><button type="button" key={slide.id} aria-pressed={slide.id===selected?.id} onClick={()=>setSelectedId(slide.id)}><span className="conference-slide-number">{position+1}</span><span><strong>{slide.title||kindLabels[slide.kind]}</strong><small>{kindLabels[slide.kind]}{slide.kind==='pdf'?` · page ${slide.page}`:''}</small></span></button>)}</nav>
      <div className="conference-stack conference-slide-workspace">
        <div ref={preview} className="conference-slide-preview"><ConferenceSlideView slide={selected} question={selected.kind==='question'?questions.find(question=>question.id===selected.questionId):undefined} heading="h3"/></div>
        {overflow&&<p className="admin-notice" role="status">Ce contenu dépasse le format 16:9 de cet aperçu. Aucun texte n’est coupé. Raccourcissez-le ou répartissez-le sur plusieurs diapositives, puis vérifiez la projection.</p>}
        <div className="admin-card conference-pad conference-stack">
          <div className="conference-row"><h3>Diapositive {index+1} · {kindLabels[selected.kind]}</h3><div className="admin-actions"><Button variant="ghost" size="icon" aria-label="Monter cette diapositive" disabled={index===0} onClick={()=>move(-1)}><ArrowUp size={16}/></Button><Button variant="ghost" size="icon" aria-label="Descendre cette diapositive" disabled={index===slides.length-1} onClick={()=>move(1)}><ArrowDown size={16}/></Button><Button variant="ghost" size="icon" aria-label="Dupliquer cette diapositive" disabled={full} onClick={()=>{const copy={...selected,id:crypto.randomUUID()};onChange([...slides.slice(0,index+1),copy,...slides.slice(index+1)]);setSelectedId(copy.id);}}><Copy size={16}/></Button><Button variant="ghost" size="icon" aria-label="Retirer cette diapositive" onClick={()=>setRemoveId(selected.id)}><Trash2 size={16}/></Button></div></div>
          <Field label="Titre de la diapositive" hint={selected.kind==='pdf'?'Repère interne et description accessible ; le PDF garde son aspect.':selected.kind==='question'?'Repère interne ; le texte de la question est affiché depuis le questionnaire.':undefined}>{id=><input id={id} className="admin-input" maxLength={180} value={selected.title} onChange={event=>patch({title:event.target.value})}/>}</Field>
          {(selected.kind==='title'||selected.kind==='text'||selected.kind==='participation')&&<Field label="Texte de la diapositive" hint="Conservez un texte court pour rester lisible à l’écran.">{id=><textarea id={id} className="admin-input" maxLength={6000} rows={6} value={selected.body} onChange={event=>patch({body:event.target.value})}/>}</Field>}
          {selected.kind==='participation'&&<p className="conference-note">Le QR code, le lien et le code de participation correspondent automatiquement à la session projetée. Aucun code à recopier dans le texte.</p>}
          {selected.kind==='image'&&<><Field label="Description de l’image" required>{id=><input id={id} className="admin-input" maxLength={500} required value={selected.alt} onChange={event=>patch({alt:event.target.value})}/>}</Field><Button variant="secondary" onClick={()=>{setReplaceId(selected.id);setImportKind('image');}}>Choisir une autre image</Button></>}
          {selected.kind==='pdf'&&<p className="conference-note">Page {selected.page} du PDF original. Son texte et ses objets ne sont pas modifiables. Ajoutez une diapositive Texte pour créer une version modifiable.</p>}
          {selected.kind==='question'&&<Field label="Question liée" required>{id=><select id={id} className="admin-input" required value={selected.questionId} onChange={event=>patch({questionId:event.target.value})}>{questions.map((question,i)=><option key={question.id} value={question.id}>Question {i+1} · {question.title||'À compléter'}</option>)}</select>}</Field>}
          <Field label="Notes pour les animatrices" hint="Visibles dans la régie uniquement, jamais sur la diapositive ni sur les téléphones.">{id=><textarea id={id} className="admin-input" rows={3} maxLength={4000} value={selected.notes} onChange={event=>patch({notes:event.target.value})}/>}</Field>
        </div>
      </div>
    </div>}
    <div className="admin-card conference-pad conference-stack"><h3>Placer une question dans la présentation</h3><p className="admin-hint">Sur cette diapositive, les choix laisseront place aux résultats et à votre explication après révélation.</p><div className="admin-actions">{questions.map((question,i)=><Button key={question.id} variant="secondary" disabled={full} onClick={()=>{const slide:ConferenceSlide={id:crypto.randomUUID(),kind:'question',title:`Question ${i+1}`,notes:'',questionId:question.id};onChange([...slides,slide]);setSelectedId(slide.id);}}>Insérer la question {i+1}</Button>)}<Button variant="secondary" disabled={full||questions.length>=30} onClick={onCreateQuestion}>Créer une nouvelle question avec sa diapositive</Button></div></div>
    <Modal open={!!importKind} onOpenChange={open=>{if(!open)closeImport();}} title={importKind==='pdf'?'Importer des diapositives PDF':'Ajouter une image'} wide>
      {importKind&&<ConferenceAssetImport kind={importKind} remaining={replaceId?1:80-slides.length} onBusy={reportBusy} onCancel={closeImport} onImported={(asset,pages)=>{
        if(replaceId){onChange(slides.map(slide=>slide.id===replaceId&&slide.kind==='image'?{...slide,assetId:asset.id}:slide));}
        else{
          const additions:ConferenceSlide[]=pages.map(page=>importKind==='pdf'?{id:crypto.randomUUID(),kind:'pdf',title:`${asset.originalFilename.replace(/\.pdf$/i,'').slice(0,150)} · page ${page}`,notes:'',assetId:asset.id,page}:{id:crypto.randomUUID(),kind:'image',title:asset.originalFilename.slice(0,180),notes:'',assetId:asset.id,alt:asset.originalFilename.replace(/\.[^.]+$/,'').slice(0,500)});
          onChange([...slides,...additions]);setSelectedId(additions[0]?.id);
        }
        setImportBusy(false);onBusy(false);setImportKind(null);setReplaceId(null);
      }}/>}
    </Modal>
    <ConfirmDialog open={!!removeId} onOpenChange={open=>{if(!open)setRemoveId(null);}} title="Retirer cette diapositive ?" description="Elle sera retirée de cette présentation. La question liée, le fichier privé et les sessions déjà créées seront conservés." confirmLabel="Retirer la diapositive" onConfirm={()=>{onChange(slides.filter(slide=>slide.id!==removeId));setRemoveId(null);}}/>
  </section>;
}
