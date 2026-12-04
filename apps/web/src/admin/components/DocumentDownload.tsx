import {useEffect,useState} from 'react';
import {FileText,FolderOpen,Trash2} from 'lucide-react';
import {Button,Field,Modal} from '../ui';
import {MediaLibrary} from './MediaLibrary';
import {fileFromMedia,mediaRequest,type MediaDto} from './media-client';
import type {ContentDownload} from '../../lib/cms/types';

/** A brochure attachment is separate from extracting a PDF into an article. */
export function DocumentDownload({value,onChange,disabled=false,fieldPath}:{
  value?:ContentDownload;onChange:(value:ContentDownload|undefined)=>void;disabled?:boolean;fieldPath:string;
}){
  const [open,setOpen]=useState(false),[filename,setFilename]=useState<string>();
  useEffect(()=>{
    setFilename(undefined);
    if(!value?.file.mediaId)return;
    const controller=new AbortController();
    void mediaRequest<MediaDto>(`/api/admin/media/${encodeURIComponent(value.file.mediaId)}/`,{signal:controller.signal})
      .then(media=>{if(!controller.signal.aborted)setFilename(media.originalFilename);}).catch(()=>{});
    return()=>controller.abort();
  },[value?.file.mediaId]);
  return <div className="admin-document-picker">
    <p className="admin-field-label">Document à télécharger <span className="admin-hint">(facultatif)</span></p>
    <p className="admin-hint">Ajoutez une plaquette PDF à cette carte. Le bouton s’ouvrira dans un nouvel onglet après autorisation et publication de la page.</p>
    {value&&<>
      <p className="admin-document-selected"><FileText size={22} aria-hidden/><strong>{filename||value.file.originalFilename||'Document PDF sélectionné'}</strong></p>
      <Field label="Libellé du bouton" required>{id=><input id={id} className="admin-input" data-editor-field={`${fieldPath}.label`} maxLength={120} value={value.label} disabled={disabled} onChange={event=>onChange({...value,label:event.target.value})}/>}</Field>
      <label className="admin-checkbox-line"><input type="checkbox" data-editor-field={`${fieldPath}.allowDownload`} checked={value.allowDownload} disabled={disabled} onChange={event=>onChange({...value,allowDownload:event.target.checked})}/><span>J’autorise la mise à disposition de ce PDF sur le site public.<small className="admin-hint">Le document doit être destiné aux visiteurs. Enregistrez puis publiez la page pour afficher le bouton.</small></span></label>
      <p className="admin-hint">Pour mettre à jour ce même document en conservant son lien, utilisez <strong>Médiathèque → Détails → Remplacer le fichier</strong>.</p>
    </>}
    <div className="admin-actions">
      <Button variant="secondary" size="sm" disabled={disabled} data-editor-field={`${fieldPath}.file`} onClick={()=>setOpen(true)}><FolderOpen size={16} aria-hidden/>{value?'Choisir un autre PDF':'Choisir un PDF'}</Button>
      {value&&<><a className="admin-text-link" href={`/media/${encodeURIComponent(value.file.mediaId)}/?inline=1`} target="_blank" rel="noopener noreferrer">Voir le PDF <span className="sr-only">(nouvel onglet)</span></a><Button variant="ghost" size="sm" disabled={disabled} onClick={()=>onChange(undefined)}><Trash2 size={16} aria-hidden/>Retirer le document</Button></>}
    </div>
    <Modal open={open&&!disabled} onOpenChange={setOpen} title="Choisir le document à télécharger" description="Sélectionnez une plaquette existante ou importez directement un PDF. Aucun article ne sera créé." wide>
      <MediaLibrary pdfOnly onSelect={media=>{
        if(disabled||media.mimeType!=='application/pdf')return;
        onChange({file:fileFromMedia(media),label:value?.label||'Télécharger la plaquette',allowDownload:Boolean(media.id===value?.file.mediaId&&value?.allowDownload)});
        setOpen(false);
      }}/>
    </Modal>
  </div>;
}
