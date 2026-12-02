import type { PDFDocumentProxy, PDFDocumentLoadingTask, PDFWorker, RenderTask } from 'pdfjs-dist';
import { ApiError } from './api';
import type { ConferenceAsset } from '../lib/conference-assets';
export type { ConferenceAsset } from '../lib/conference-assets';
export const conferenceAssetUrl=(id:string)=>`/api/admin/conferences/assets/${encodeURIComponent(id)}/`;
export async function uploadConferenceAsset(file:File,idempotencyKey:string) {
  const form=new FormData();form.set('file',file);form.set('idempotencyKey',idempotencyKey);
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);
  try{
    const response=await fetch('/api/admin/conferences/assets/',{method:'POST',body:form,credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});
    const payload=await response.json().catch(()=>null);
    if(!response.ok||!payload?.item)throw new ApiError(typeof payload?.error==='string'?payload.error:payload?.error?.message||'L’import n’a pas été confirmé. Réessayez le même fichier.',response.status);
    return payload.item as ConferenceAsset;
  }catch(error){if(controller.signal.aborted)throw new Error('L’import prend trop de temps. Réessayez : la même tentative sera reprise sans doubler le fichier.');throw error;}finally{clearTimeout(timeout);}
}
const cancelled=()=>new DOMException('Lecture annulée.','AbortError');
function active(signal:AbortSignal){if(signal.aborted)throw cancelled();}
async function bounded<T>(promise:Promise<T>,signal:AbortSignal):Promise<T>{
  active(signal);
  return new Promise((resolve,reject)=>{
    const abort=()=>finish(()=>reject(cancelled()));
    const timeout=setTimeout(()=>finish(()=>reject(new Error('Le document met trop de temps à répondre. Réessayez.'))),30000);
    const finish=(callback:()=>void)=>{clearTimeout(timeout);signal.removeEventListener('abort',abort);callback();};
    signal.addEventListener('abort',abort,{once:true});
    promise.then(value=>finish(()=>resolve(value)),error=>finish(()=>reject(error)));
  });
}
async function openPdf(source:File|string,signal:AbortSignal){
  let worker:PDFWorker|undefined,task:PDFDocumentLoadingTask|undefined,closed=false;
  const close=()=>{if(closed)return;closed=true;const timer=setTimeout(()=>worker?.destroy(),1000);void task?.destroy().catch(()=>{}).finally(()=>{clearTimeout(timer);worker?.destroy();});};
  signal.addEventListener('abort',close,{once:true});
  try{
    let bytes:ArrayBuffer;
    if(typeof source==='string'){
      const transfer=new AbortController(),abort=()=>transfer.abort(),timeout=setTimeout(abort,30000);
      signal.addEventListener('abort',abort,{once:true});
      try{
        active(signal);const response=await fetch(source,{credentials:'same-origin',cache:'no-store',signal:transfer.signal});
        if(!response.ok)throw new Error('Ce PDF privé est indisponible. Vérifiez votre connexion.');
        bytes=await bounded(response.arrayBuffer(),signal);
      }finally{clearTimeout(timeout);signal.removeEventListener('abort',abort);transfer.abort();}
    }else{
      if(source.size>20*1024*1024)throw new Error('Le PDF dépasse la limite de 20 Mo.');
      bytes=await bounded(source.arrayBuffer(),signal);
    }
    active(signal);
    if(!new TextDecoder('ascii').decode(new Uint8Array(bytes).subarray(0,1024)).includes('%PDF-'))throw new Error('Choisissez un document PDF valide.');
    const pdfjs=await bounded(import('pdfjs-dist'),signal);active(signal);
    pdfjs.GlobalWorkerOptions.workerSrc='/ocr/pdf.worker.min.mjs';worker=new pdfjs.PDFWorker();
    task=pdfjs.getDocument({data:new Uint8Array(bytes),worker,stopAtErrors:true,enableXfa:false,cMapUrl:'/ocr/cmaps/',cMapPacked:true,standardFontDataUrl:'/ocr/standard_fonts/',wasmUrl:'/ocr/pdf-wasm/',canvasMaxAreaInBytes:16_000_000});
    const pdf=await bounded(task.promise,signal);
    if(pdf.numPages<1||pdf.numPages>40)throw new Error('Le PDF doit contenir entre 1 et 40 pages.');
    return {pdf,close:()=>{signal.removeEventListener('abort',close);close();}};
  }catch(error){signal.removeEventListener('abort',close);close();if(signal.aborted)throw cancelled();throw error;}
}
async function paint(pdf:PDFDocumentProxy,pageNumber:number,canvas:HTMLCanvasElement,side:number,signal:AbortSignal){
  const page=await bounded(pdf.getPage(pageNumber),signal);let render:RenderTask|undefined;
  const abort=()=>render?.cancel();signal.addEventListener('abort',abort,{once:true});
  try{
    active(signal);const initial=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(3,side/Math.max(initial.width,initial.height))});
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    render=page.render({canvas,viewport,background:'#ffffff'});await bounded(render.promise,signal);active(signal);
  }finally{signal.removeEventListener('abort',abort);page.cleanup();}
}
export async function previewConferencePdf(file:File,signal:AbortSignal,onProgress:(value:number)=>void){
  const document=await openPdf(file,signal),pages:Array<{page:number;url:string}>=[];
  try{
    for(let page=1;page<=document.pdf.numPages;page++){
      const canvas=window.document.createElement('canvas');await paint(document.pdf,page,canvas,360,signal);
      const blob=await bounded(new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Cette page ne peut pas être affichée.')),'image/webp',.8)),signal);
      canvas.width=1;canvas.height=1;pages.push({page,url:URL.createObjectURL(blob)});onProgress(Math.round(page/document.pdf.numPages*100));
    }
    return pages;
  }catch(error){pages.forEach(page=>URL.revokeObjectURL(page.url));throw error;}finally{document.close();}
}
export async function renderConferencePdf(id:string,page:number,canvas:HTMLCanvasElement,signal:AbortSignal){
  const document=await openPdf(conferenceAssetUrl(id),signal);
  try{await paint(document.pdf,page,canvas,1920,signal);}finally{document.close();}
}
