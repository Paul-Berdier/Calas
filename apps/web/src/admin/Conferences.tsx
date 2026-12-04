import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Copy, ExternalLink, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { stressConferencePreset, type ConferenceCommand, type ConferenceDetail, type ConferenceInput, type ConferenceList, type ConferenceQuestion, type ConferenceSession, type ConferenceTemplate } from '../lib/conferences';
import { request } from './api';
import { Badge, Button, ConfirmDialog, EmptyState, Field, Loading, Modal, SectionHeading } from './ui';
import { ConferenceQr, ConferenceResults, useConferenceDetail } from './ConferencePresentation';
import { ConferenceComparison } from './ConferenceComparison';
import { ConferenceSlideEditor } from './ConferenceSlideEditor';
import { ConferenceSlideView } from './ConferenceSlideView';
import './conferences.css';
import './conference-regie.css';

const base = '/api/admin/conferences/';
const limit = 12;
const statusLabels: Record<ConferenceSession['status'], string> = { waiting: 'En attente', open: 'Vote ouvert', closed: 'Vote fermé', ended: 'Terminée' };
const expiredSession = (value: ConferenceSession) => Date.parse(value.expiresAt) <= Date.now();
const deletableTest = (value: ConferenceSession) => value.rehearsal && (value.status === 'ended' || expiredSession(value));
const date = (value: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const newOption = () => ({ id: crypto.randomUUID(), label: '' });
const newQuestion = (): ConferenceQuestion => ({ id: crypto.randomUUID(), title: '', type: 'single', options: [newOption(), newOption()] });
const blank = (): ConferenceInput => ({ title: '', description: '', questions: [], slides:[{id:crypto.randomUUID(),kind:'title',title:'Bienvenue',body:'',notes:''}] });
export const duplicateConference = (value: ConferenceInput): ConferenceInput => {
  const ids=new Map(value.questions.map(question=>[question.id,crypto.randomUUID()]));
  return {title:`${value.title} — copie`.slice(0,180),description:value.description,questions:value.questions.map(question=>({...question,id:ids.get(question.id)!,options:question.options.map(option=>({...option,id:crypto.randomUUID()}))})),slides:(value.slides??[]).map(slide=>({...slide,id:crypto.randomUUID(),...(slide.kind==='question'?{questionId:ids.get(slide.questionId)!}:{})}))};
};
function unplacedQuestions(value: ConferenceInput) {
  if (!value.slides?.length) return [];
  const placed = new Set(value.slides.filter(slide => slide.kind === 'question').map(slide => slide.questionId));
  return value.questions.filter(question => !placed.has(question.id));
}
function UnplacedQuestionNotice({ value }: { value: ConferenceInput }) {
  const questions = unplacedQuestions(value);
  if (!questions.length) return null;
  return <div className="admin-notice" role="status" aria-label="Questions non placées">
    <strong>{questions.length} question{questions.length > 1 ? 's' : ''} sans diapositive</strong>
    <p>{questions.length > 1 ? 'Ces questions ne seront pas posées' : 'Cette question ne sera pas posée'} dans cette présentation. Vous pouvez les conserver comme réserve. Pour les poser, utilisez « Insérer la question » dans Votre présentation avant de créer une nouvelle session.</p>
    <ul>{questions.map(question => <li key={question.id}>Question {value.questions.findIndex(item => item.id === question.id) + 1} · {question.title || 'À compléter'}</li>)}</ul>
  </div>;
}

function usePage<T>(path: string, revision: number) {
  const [data, setData] = useState<ConferenceList<T> | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController(); setData(null); setError(''); setLoading(true);
    const timer = setTimeout(() => {
      void request<ConferenceList<T>>(path, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setData(value); }).catch(cause => { if (!controller.signal.aborted) setError((cause as Error).message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [path, revision]);
  return { data, error, loading };
}
function Pagination({ page, offset, setOffset, loading, label }: { page: ConferenceList<unknown> | null; offset: number; setOffset: (value: number) => void; loading: boolean; label: string }) {
  return <nav className="conference-pagination" aria-label={label}><span>{page ? page.total ? `${offset + 1}–${Math.min(offset + limit, page.total)} sur ${page.total}` : 'Aucun résultat' : 'Chargement…'}</span><div className="admin-actions"><Button variant="secondary" size="sm" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>Précédents</Button><Button variant="secondary" size="sm" disabled={loading || !page || offset + limit >= page.total} onClick={() => setOffset(offset + limit)}>Suivants</Button></div></nav>;
}

function TemplateEditor({ initial, onSave, onCancel, onDirtyChange }: { initial: ConferenceInput | ConferenceTemplate; onSave: (value: ConferenceTemplate) => void; onCancel: () => void; onDirtyChange: (value: boolean) => void }) {
  const [input, setInput] = useState<ConferenceInput>({ title: initial.title, description: initial.description, questions: structuredClone(initial.questions),slides:structuredClone(initial.slides??[]) });
  const [assetBusy,setAssetBusy]=useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [discard, setDiscard] = useState(false);
  const [dirty, setDirty] = useState(!('id' in initial));
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onDirtyChange(dirty); return () => onDirtyChange(false); }, [dirty, onDirtyChange]);
  function change(value: ConferenceInput) { setInput(value); setDirty(true); }
  function question(id: string, patch: Partial<ConferenceQuestion>) { change({ ...input, questions: input.questions.map(item => item.id === id ? { ...item, ...patch } : item) }); }
  function move(index: number, direction: number) { const values = [...input.questions], target = index + direction; [values[index], values[target]] = [values[target], values[index]]; change({ ...input, questions: values }); }
  function moveOption(item: ConferenceQuestion, index: number, direction: number) { const values = [...item.options], target = index + direction; [values[index], values[target]] = [values[target], values[index]]; question(item.id, { options: values }); }
  function addQuestion(withSlide = !!input.slides?.length) {
    if (input.questions.length >= 30 || (withSlide && (input.slides?.length ?? 0) >= 80)) return;
    const added = newQuestion();
    change({ ...input, questions: [...input.questions, added], slides: [...(input.slides ?? []), ...(withSlide ? [{ id: crypto.randomUUID(), kind: 'question' as const, title: `Question ${input.questions.length + 1}`, notes: '', questionId: added.id }] : [])] });
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy||assetBusy) return; setBusy(true); setError('');
    try {
      const saved = await request<ConferenceTemplate>(base + 'templates/' + ('id' in initial ? `${initial.id}/` : ''), { method: 'id' in initial ? 'PATCH' : 'POST', body: JSON.stringify({ ...input, ...('id' in initial ? { version: initial.version, archived: initial.archived } : {}) }) });
      if (mounted.current) { setDirty(false); onDirtyChange(false); onSave(saved); }
    } catch (cause) { if (mounted.current) setError((cause as Error).message); }
    finally { if (mounted.current) setBusy(false); }
  }
  return <section className="conference-stack">
    <SectionHeading eyebrow="Préparer" title={'id' in initial ? 'Modifier la conférence' : 'Nouvelle conférence'} description="Composez votre présentation et placez les questions au fil de votre intervention." actions={<Button variant="secondary" disabled={busy||assetBusy} onClick={() => dirty ? setDiscard(true) : onCancel()}><ArrowLeft size={16}/>Retour</Button>}/>
    <form className="conference-stack" onSubmit={save}>
      <fieldset disabled={busy} className="conference-fieldset conference-stack">
        <div className="admin-card conference-pad conference-stack"><Field label="Titre de la conférence" required>{id => <input id={id} className="admin-input" value={input.title} required minLength={3} maxLength={180} onChange={event => change({ ...input, title: event.target.value })}/>}</Field><Field label="Description interne" hint="Cette note aide l’équipe à retrouver le bon questionnaire.">{id => <textarea id={id} className="admin-input" value={input.description} maxLength={1200} rows={3} onChange={event => change({ ...input, description: event.target.value })}/>}</Field></div>
        <UnplacedQuestionNotice value={input}/>
        <ConferenceSlideEditor slides={input.slides??[]} questions={input.questions} onChange={slides=>change({...input,slides})} onBusy={setAssetBusy} onCreateQuestion={()=>addQuestion(true)}/>
        <h2>Questions et explications</h2>
        {input.questions.map((item, index) => <fieldset className="admin-card conference-question-editor" key={item.id}>
          <legend>Question {index + 1}</legend><div className="conference-question-tools"><span>{item.type === 'single' ? 'Un seul choix' : 'Plusieurs choix'}</span><div className="admin-actions"><Button variant="ghost" size="icon" aria-label={`Monter la question ${index + 1}`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16}/></Button><Button variant="ghost" size="icon" aria-label={`Descendre la question ${index + 1}`} disabled={index === input.questions.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16}/></Button><Button variant="ghost" size="icon" aria-label={`Retirer la question ${index + 1}`} disabled={(input.questions.length === 1&&!input.slides?.length)||input.slides?.some(slide=>slide.kind==='question'&&slide.questionId===item.id)} onClick={() => change({ ...input, questions: input.questions.filter(value => value.id !== item.id) })}><Trash2 size={16}/></Button></div></div>
          {input.slides?.some(slide=>slide.kind==='question'&&slide.questionId===item.id)&&<p className="admin-hint">Cette question est liée à une diapositive. Retirez ou changez d’abord cette liaison pour supprimer la question.</p>}
          <Field label={`Texte de la question ${index + 1}`} required>{id => <textarea id={id} className="admin-input" value={item.title} required minLength={3} maxLength={700} rows={2} onChange={event => question(item.id, { title: event.target.value })}/>}</Field>
          <Field label={`Type de réponse à la question ${index + 1}`}>{id => <select id={id} className="admin-input" value={item.type} onChange={event => question(item.id, { type: event.target.value as ConferenceQuestion['type'] })}><option value="single">Un seul choix</option><option value="multiple">Plusieurs choix</option></select>}</Field>
          <div className="conference-stack">{item.options.map((option, optionIndex) => <div key={option.id} className="conference-option-editor"><div className="conference-option-value"><Field label={`Réponse ${optionIndex + 1} · question ${index + 1}`} required>{id => <input id={id} className="admin-input" value={option.label} required maxLength={240} onChange={event => question(item.id, { options: item.options.map(value => value.id === option.id ? { ...value, label: event.target.value } : value) })}/>}</Field>{item.type === 'multiple' && <label className="conference-checkbox"><input type="checkbox" checked={!!option.exclusive} onChange={event => question(item.id, { options: item.options.map(value => value.id === option.id ? { ...value, exclusive: event.target.checked } : value) })}/><span>Ce choix exclut les autres (ex. « Aucun »)</span></label>}</div><div className="conference-option-tools"><Button variant="ghost" size="icon" aria-label={`Monter la réponse ${optionIndex + 1} de la question ${index + 1}`} disabled={optionIndex === 0} onClick={() => moveOption(item, optionIndex, -1)}><ArrowUp size={16}/></Button><Button variant="ghost" size="icon" aria-label={`Descendre la réponse ${optionIndex + 1} de la question ${index + 1}`} disabled={optionIndex === item.options.length - 1} onClick={() => moveOption(item, optionIndex, 1)}><ArrowDown size={16}/></Button><Button variant="ghost" size="icon" aria-label={`Retirer la réponse ${optionIndex + 1} de la question ${index + 1}`} disabled={item.options.length <= 2} onClick={() => question(item.id, { options: item.options.filter(value => value.id !== option.id) })}><Trash2 size={16}/></Button></div></div>)}</div>
          <Button variant="secondary" disabled={item.options.length >= 12} onClick={() => question(item.id, { options: [...item.options, newOption()] })}><Plus size={16}/>Ajouter une réponse</Button>
          <Field label={`Explication après les résultats · question ${index+1}`} hint="Facultatif. Ce texte apparaît après la révélation des résultats, sur la projection et la page de participation.">{id=><textarea id={id} className="admin-input" rows={4} maxLength={4000} value={item.explanation??''} onChange={event=>question(item.id,{explanation:event.target.value})}/>}</Field>
        </fieldset>)}
        <Button variant="secondary" disabled={input.questions.length >= 30 || (input.slides?.length ?? 0) >= 80} onClick={() => addQuestion()}><Plus size={16}/>Ajouter une question</Button>
        {!!input.slides?.length&&<p className="admin-hint">La nouvelle question ajoute aussi sa diapositive à la fin de la présentation. Vous pourrez ensuite la déplacer.{input.slides.length>=80?' La limite de 80 diapositives est atteinte ; retirez une diapositive avant d’ajouter une question.':''}</p>}
      </fieldset>
      {error && <div role="alert" className="admin-error">{error}</div>}
      <div className="conference-save"><p>Les sessions déjà créées gardent leur présentation, leurs questions et leurs résultats.</p><Button type="submit" loading={busy} disabled={assetBusy||(!input.questions.length&&!input.slides?.length)}>Enregistrer la conférence</Button></div>
    </form>
    <ConfirmDialog open={discard} onOpenChange={setDiscard} title="Quitter sans enregistrer ?" description="Les modifications de ce formulaire seront perdues. Vos sessions existantes restent conservées." confirmLabel="Quitter le formulaire" onConfirm={() => { onDirtyChange(false); onCancel(); }}/>
  </section>;
}

function SessionControl({ id, onBack }: { id: string; onBack: () => void }) {
  const { data, error, accept, refresh } = useConferenceDetail(id);
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState(''), [endConfirm, setEndConfirm] = useState(false), [copied, setCopied] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [projectionAttempted, setProjectionAttempted] = useState(false);
  const session = data?.session;
  const expired = session ? Date.parse(session.expiresAt) <= Date.now() : false;
  const unavailable = busy || !!error || expired || session?.status === 'ended';
  const slides=session?.slides??[],slideIndex=slides.findIndex(slide=>slide.id===session?.activeSlideId),slide=slides[slideIndex];
  const currentQuestion = slide?.kind === 'question' ? session?.questions.find(question => question.id === slide.questionId) : undefined;
  const currentResult = data?.results.find(result => result.questionId === currentQuestion?.id);
  const currentActive = !!currentQuestion && session?.activeQuestionId === currentQuestion.id;
  const currentRevealed = !!currentQuestion && session?.revealedQuestionIds?.includes(currentQuestion.id);
  function openProjection(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // noopener/noreferrer deliberately returns no usable handle, even on success.
    // Offer a normal link instead of opening a second tab when that handle is null.
    window.open(event.currentTarget.href, '_blank', 'popup,width=1280,height=720,noopener,noreferrer');
    setProjectionAttempted(true);
  }
  async function command(action: ConferenceCommand, targetId?: string) {
    if (!session || unavailable) return; setBusy(true); setActionError('');
    try { accept(await request<ConferenceDetail>(`${base}sessions/${id}/control/`, { method: 'POST', body: JSON.stringify({ version: session.version, action, ...(targetId ? action==='navigate'?{slideId:targetId}:{questionId:targetId} : {}) }) })); setEndConfirm(false); }
    catch (cause) { setActionError((cause as Error).message); refresh(); }
    finally { setBusy(false); }
  }
  async function copy() {
    if (!session) return;
    try { await navigator.clipboard.writeText(`${window.location.origin}/participer/${session.code}/`); setCopied(true); setTimeout(() => setCopied(false), 3500); }
    catch { setActionError('La copie automatique est indisponible. Sélectionnez le lien affiché pour le copier.'); }
  }
  async function download() {
    setDownloadBusy(true); setActionError('');
    try {
      const response = await fetch(`${base}sessions/${id}/export/`, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('L’export ne peut pas être téléchargé. Vérifiez votre connexion puis réessayez.');
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
      link.href = url; link.download = `calas-conference-${session?.code ?? id}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { setActionError((cause as Error).message); }
    finally { setDownloadBusy(false); }
  }
  return <section className="conference-stack">
    <SectionHeading eyebrow="Piloter une session" title={session?.title ?? 'Session de conférence'} description="Avancez dans votre présentation et ouvrez les votes à votre rythme." actions={<Button variant="secondary" onClick={onBack} disabled={busy}><ArrowLeft size={16}/>Toutes les sessions</Button>}/>
    {error && <div role="alert" className="admin-error"><p>{error} La synchronisation reprendra automatiquement ; les commandes sont suspendues.</p><Button variant="secondary" onClick={refresh}>Réessayer maintenant</Button></div>}
    {actionError && <p className="admin-error" role="alert">{actionError}</p>}
    {!data ? !error && <Loading label="Chargement de la session…"/> : <>
      <div className="admin-card conference-pad conference-stack"><div className="conference-row"><div className="admin-actions"><Badge>{statusLabels[data.session.status]}</Badge>{data.session.rehearsal && <Badge>Répétition · réponses de test</Badge>}</div><Button variant="ghost" size="icon" aria-label="Actualiser la session" onClick={refresh}><RefreshCw size={17}/></Button></div><p>Créée le {date(data.session.createdAt)} · Lien valable jusqu’au {date(data.session.expiresAt)} (Paris).</p>{expired && <p className="conference-note">Le lien a expiré. Créez une nouvelle session pour une autre intervention.</p>}
        <div className="admin-actions"><a className="admin-button conference-presentation-link" href={`/admin/conferences/${id}/present/`} target="_blank" rel="noopener noreferrer" onClick={openProjection}>{slides.length?'Ouvrir la présentation':'Ouvrir l’écran des résultats'} <ExternalLink size={16}/></a><Button variant="secondary" onClick={download} loading={downloadBusy}>Exporter le bilan CSV</Button><Button variant="danger" disabled={unavailable} onClick={() => setEndConfirm(true)}>Terminer la session</Button></div><p className="admin-hint">Dans Zoom ou Teams, partagez la fenêtre de présentation. Gardez cette régie ouverte à côté pour avancer, piloter les votes et lire vos notes privées. Copiez le lien de participation dans la conversation pour les personnes sur ordinateur.</p>{projectionAttempted&&<p className="admin-hint" role="status">Si aucune fenêtre ne s’ouvre, <a href={`/admin/conferences/${id}/present/`} target="_blank" rel="noopener noreferrer">ouvrir la présentation dans un onglet</a>.</p>}
      </div>
      {!!slides.length&&<section className="admin-card conference-pad conference-stack" aria-label="Piloter les diapositives"><div className="conference-slide-controls"><Button variant="secondary" disabled={unavailable||slideIndex<=0} onClick={()=>void command('navigate',slides[slideIndex-1].id)}>Diapositive précédente</Button><strong>Diapositive {slideIndex+1} sur {slides.length}</strong><Button disabled={unavailable||slideIndex>=slides.length-1} onClick={()=>void command('navigate',slides[Math.max(0,slideIndex+1)].id)}>{session?.status==='open'?'Fermer le vote et avancer':'Diapositive suivante'}</Button></div>
        {currentQuestion&&<section className="conference-current-question" aria-label="Question en cours">
          <div className="conference-row"><div><p className="conference-kicker">Question {session!.questions.findIndex(question=>question.id===currentQuestion.id)+1} · {currentQuestion.type==='multiple'?'Plusieurs choix possibles':'Un seul choix'}</p><h2>{currentQuestion.title}</h2></div><p className="conference-current-count" aria-live="polite"><strong>{error?'—':currentResult?.responses??0}</strong> réponse{currentResult?.responses===1?'':'s'} enregistrée{currentResult?.responses===1?'':'s'}</p></div>
          <p className="admin-hint">{currentRevealed?'Vote terminé pour cette question.':currentActive&&session?.status==='open'?'Vote ouvert : le public peut répondre.':'Vote fermé.'} {session?.resultsVisible?'Les résultats et l’explication sont visibles.':'Les résultats sont masqués.'}</p>
          <div className="admin-actions"><Button disabled={unavailable||currentRevealed||(currentActive&&session?.status==='open')} onClick={()=>command('open',currentQuestion.id)}>{currentRevealed?'Vote terminé':currentActive&&session?.status==='closed'?'Rouvrir le vote':'Ouvrir le vote'}</Button><Button variant="secondary" disabled={unavailable||!currentActive||session?.status!=='open'} onClick={()=>command('close')}>Fermer le vote</Button><Button variant="secondary" disabled={unavailable||!currentActive} onClick={()=>command(session?.resultsVisible?'hide':'reveal')}>{session?.resultsVisible?'Masquer les résultats à l’écran':'Révéler les résultats à l’écran'}</Button></div>
          <p className="admin-hint">Révéler les résultats ferme définitivement le vote de cette question.</p>
        </section>}
        <Field label="Aller à une diapositive" hint="Changer de diapositive ferme le vote en cours et masque les résultats.">{fieldId=><select id={fieldId} className="admin-input" disabled={unavailable} value={session?.activeSlideId??''} onChange={event=>void command('navigate',event.target.value)}>{slides.map((item,index)=><option key={item.id} value={item.id}>{index+1} · {item.title||item.kind}</option>)}</select>}</Field>{slide&&<><div className="conference-slide-preview"><ConferenceSlideView slide={slide} question={currentQuestion}/></div><aside className="conference-speaker-notes" aria-label="Notes privées des animatrices"><strong>Vos notes · jamais projetées</strong><p>{slide.notes||'Aucune note pour cette diapositive.'}</p></aside>{slides[slideIndex+1]&&<p className="admin-hint">Ensuite : {slides[slideIndex+1].title||'Diapositive suivante'}</p>}</>}</section>}
      {data.session.status !== 'ended' && !expired && <div className="admin-card conference-invitation"><ConferenceQr code={data.session.code}/><div className="conference-stack"><h2>Inviter le public</h2><p>Un téléphone suffit, sans compte ni application.</p><p className="conference-code">{data.session.code}</p><label className="conference-link-label" htmlFor="conference-participation-link">Lien de participation</label><input id="conference-participation-link" className="admin-input" readOnly value={`${window.location.origin}/participer/${data.session.code}/`} onFocus={event => event.target.select()}/><Button variant="secondary" onClick={copy}>{copied ? <Check size={16}/> : <Copy size={16}/>}<span role="status">{copied ? 'Lien copié' : 'Copier le lien'}</span></Button><p className="admin-hint">Ne transmettez que ce lien au public. Le lien de la régie reste privé.</p></div></div>}
      <nav className="conference-question-nav" aria-label="Accès rapide aux questions"><span>Aller à la question</span><div>{data.session.questions.map((question, index) => <a key={question.id} href={`#conference-question-${question.id}`} aria-label={`Aller à la question ${index + 1}`} data-active={question.id === data.session.activeQuestionId || undefined} onClick={event => { event.preventDefault(); const target = document.getElementById(`conference-question-${question.id}`); target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'start', behavior: 'instant' }); }}>{index + 1}</a>)}</div></nav>
      <div className="conference-session-questions">{data.session.questions.map((question, index) => {
        const active = question.id === data.session.activeQuestionId;
        const result = data.results.find(value => value.questionId === question.id);
        const revealed=data.session.revealedQuestionIds?.includes(question.id)??false;
        const currentSlide=!slides.length||(slide?.kind==='question'&&slide.questionId===question.id);
        return <article className="admin-card conference-pad conference-stack" key={question.id} id={`conference-question-${question.id}`} tabIndex={-1} aria-labelledby={`conference-question-title-${question.id}`} data-active={active || undefined}>
          <div className="conference-row"><p className="conference-kicker">Question {index + 1} · {question.type === 'single' ? 'Un seul choix' : 'Plusieurs choix'}</p>{active && <Badge>{data.session.status === 'open' ? 'En cours' : 'Dernière question'}</Badge>}</div><h2 id={`conference-question-title-${question.id}`}>{question.title}</h2>
          {!slides.length&&<div className="admin-actions"><Button disabled={unavailable||!currentSlide||revealed||(active&&data.session.status==='open')} onClick={()=>command('open',question.id)}>{revealed?'Vote terminé':active&&data.session.status==='closed'?'Rouvrir le vote':'Ouvrir le vote'}</Button>{active&&<><Button variant="secondary" disabled={unavailable||data.session.status!=='open'} onClick={()=>command('close')}>Fermer le vote</Button><Button variant="secondary" disabled={unavailable} onClick={()=>command(data.session.resultsVisible?'hide':'reveal')}>{data.session.resultsVisible?'Masquer les résultats à l’écran':'Révéler les résultats à l’écran'}</Button></>}</div>}
          {currentSlide&&<p className="conference-note">Révéler les résultats ferme définitivement le vote de cette question. Vous pourrez ensuite consulter son bilan, sans recueillir de nouvelles réponses.</p>}
          {active && <p className="conference-note">{data.session.resultsVisible ? 'Les résultats sont visibles dans la fenêtre de présentation.' : 'Les résultats sont masqués dans la fenêtre de présentation.'}</p>}
          {error?<p role="status">Résultats indisponibles pendant la reconnexion.</p>:<ConferenceResults question={question} result={result} rehearsal={data.session.rehearsal}/>}
        </article>;
      })}</div><p className="admin-hint">Une réponse par navigateur et par question ; ce compteur n’établit pas le nombre de personnes physiques présentes. Les résultats des différentes questions ne constituent pas des profils individuels. {data.session.rehearsal ? 'Cette répétition reste distincte des sessions réelles.' : 'Les répartitions restent masquées tant que la question compte moins de cinq réponses.'}</p>
    </>}
    <ConfirmDialog open={endConfirm} onOpenChange={value => !busy && setEndConfirm(value)} title="Terminer cette session ?" description="Les participants ne pourront plus voter. Le bilan restera accessible. Pour une nouvelle intervention, créez une autre session." confirmLabel="Terminer la session" onConfirm={() => command('end')} busy={busy}/>
  </section>;
}

export function Conferences({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) {
  const [tab, setTab] = useState<'templates' | 'sessions' | 'comparison'>('templates');
  const [editor, setEditor] = useState<ConferenceInput | ConferenceTemplate | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [creating, setCreating] = useState<ConferenceTemplate | null>(null), [sessionTitle, setSessionTitle] = useState(''), [rehearsal, setRehearsal] = useState(true);
  const [revision, setRevision] = useState(0), [offset, setOffset] = useState(0), [sessionOffset, setSessionOffset] = useState(0), [query, setQuery] = useState('');
  const [sessionQuery, setSessionQuery] = useState(''), [sessionMode, setSessionMode] = useState<'all' | 'real' | 'rehearsal'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]), [deleting, setDeleting] = useState<ConferenceSession[]>([]);
  const [renaming, setRenaming] = useState<ConferenceSession | null>(null), [renamedTitle, setRenamedTitle] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const mutationLock = useRef(false);
  const [archive, setArchive] = useState<ConferenceTemplate | null>(null);
  const templates = usePage<ConferenceTemplate>(`${base}templates/?q=${encodeURIComponent(query)}&offset=${offset}&limit=${limit}`, revision);
  const sessions = usePage<ConferenceSession>(`${base}sessions/?q=${encodeURIComponent(sessionQuery)}${sessionMode === 'all' ? '' : `&rehearsal=${sessionMode === 'rehearsal'}`}&offset=${sessionOffset}&limit=${limit}`, revision);
  const eligibleTests = sessions.data?.items.filter(deletableTest) ?? [];
  const selectedTests = eligibleTests.filter(value => selectedIds.includes(value.id));
  useEffect(() => {
    setSelectedIds([]);
    if (sessions.data && sessionOffset > 0 && sessionOffset >= sessions.data.total) {
      setSessionOffset(Math.max(0, Math.ceil(sessions.data.total / limit) - 1) * limit);
    }
  }, [sessions.data, sessionOffset]);
  const dirty = useCallback((value: boolean) => { onDirtyChange?.(value); }, [onDirtyChange]);
  function prepare(value: ConferenceTemplate) { setCreating(value); setSessionTitle(''); setRehearsal(true); setError(''); }
  function beginMutation() {
    if (mutationLock.current) return false;
    mutationLock.current = true; setBusy(true); setError(''); setNotice(''); return true;
  }
  function finishMutation() { mutationLock.current = false; setBusy(false); }
  function refreshSessions() { setSelectedIds([]); setRevision(value => value + 1); }
  function prepareRename(value: ConferenceSession) { setRenaming(value); setRenamedTitle(value.title); setError(''); }
  async function renameSession(event: FormEvent) {
    event.preventDefault(); if (!renaming || !beginMutation()) return;
    try {
      await request<ConferenceSession>(`${base}sessions/${renaming.id}/`, { method: 'PATCH', body: JSON.stringify({ version: renaming.version, title: renamedTitle.trim() }) });
      setNotice('Le nom de la session est mis à jour. Son lien, ses questions et ses réponses sont conservés.');
    } catch (cause) { setError((cause as Error).message); }
    finally { setRenaming(null); refreshSessions(); finishMutation(); }
  }
  async function deleteTests() {
    if (!deleting.length || !beginMutation()) return;
    try {
      const result = await request<{ deleted: number }>(`${base}sessions/delete-tests/`, { method: 'POST', body: JSON.stringify({ items: deleting.map(value => ({ id: value.id, version: value.version })), confirmed: true }) });
      setNotice(`${result.deleted} répétition${result.deleted > 1 ? 's' : ''} de test supprimée${result.deleted > 1 ? 's' : ''}.`);
    } catch (cause) { setError((cause as Error).message); }
    finally { setDeleting([]); refreshSessions(); finishMutation(); }
  }
  async function createSession(event: FormEvent) {
    event.preventDefault(); if (!creating || !beginMutation()) return;
    try { const result = await request<ConferenceSession>(base + 'sessions/', { method: 'POST', body: JSON.stringify({ templateId: creating.id, version: creating.version, title: sessionTitle.trim(), rehearsal }) }); setCreating(null); setSessionId(result.id); setRevision(value => value + 1); }
    catch (cause) { setError((cause as Error).message); }
    finally { finishMutation(); }
  }
  async function archiveTemplate() {
    if (!archive || !beginMutation()) return;
    try { await request<ConferenceTemplate>(`${base}templates/${archive.id}/`, { method: 'PATCH', body: JSON.stringify({ title: archive.title, description: archive.description, questions: archive.questions, slides:archive.slides??[],version: archive.version, archived: !archive.archived }) }); setArchive(null); setRevision(value => value + 1); setNotice('Le statut de la conférence est mis à jour.'); }
    catch (cause) { setError((cause as Error).message); setArchive(null); }
    finally { finishMutation(); }
  }
  if (editor) return <TemplateEditor key={'id' in editor ? editor.id : 'new'} initial={editor} onDirtyChange={dirty} onCancel={() => { setEditor(null); dirty(false); }} onSave={() => { setEditor(null); setRevision(value => value + 1); setNotice('Conférence enregistrée. Vous pouvez maintenant créer une session.'); }}/>
  if (sessionId) return <SessionControl key={sessionId} id={sessionId} onBack={() => { setSessionId(null); setTab('sessions'); setRevision(value => value + 1); }}/>
  return <section className="conference-stack">
    <SectionHeading eyebrow="Échanger en direct" title="Conférences" description="Préparez vos questions, faites participer le public et retrouvez le bilan de chaque intervention." actions={<Button onClick={() => { setNotice(''); setEditor(blank()); }}><Plus size={16}/>Nouvelle conférence</Button>}/>
    {notice && <p className="conference-notice" role="status">{notice}</p>}{error && !creating && <p className="admin-error" role="alert">{error}</p>}
    <div className="conference-intro"><div><h2>Votre présentation, vos échanges</h2><p>Créez des diapositives modifiables ou importez un PDF. Intégrez vos questions et révélez les résultats au bon moment.</p></div><Button variant="secondary" onClick={() => setEditor(stressConferencePreset())}>Préparer « Stress et émotions »</Button></div>
    <div className="conference-tabs" role="group" aria-label="Choisir la liste"><Button variant={tab === 'templates' ? 'primary' : 'secondary'} aria-pressed={tab === 'templates'} onClick={() => setTab('templates')}>Conférences préparées</Button><Button variant={tab === 'sessions' ? 'primary' : 'secondary'} aria-pressed={tab === 'sessions'} onClick={() => setTab('sessions')}>Sessions et bilans</Button><Button variant={tab === 'comparison' ? 'primary' : 'secondary'} aria-pressed={tab === 'comparison'} onClick={() => setTab('comparison')}>Comparer les sessions</Button></div>
    {tab === 'comparison' ? <ConferenceComparison/> : tab === 'templates' ? <div className="admin-card conference-pad conference-stack"><div className="conference-row"><Field label="Rechercher une conférence">{id => <input id={id} type="search" className="admin-input" value={query} maxLength={100} onChange={event => { setQuery(event.target.value); setOffset(0); }}/>}</Field><Button variant="ghost" size="icon" aria-label="Actualiser les conférences" onClick={() => setRevision(value => value + 1)}><RefreshCw size={17}/></Button></div>
      {templates.error ? <div className="admin-error" role="alert"><p>{templates.error}</p><Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Réessayer les conférences</Button></div> : templates.loading ? <Loading/> : templates.data?.items.length ? <div className="conference-cards">{templates.data.items.map(value => <article key={value.id} className="conference-list-card"><div className="conference-row"><h2>{value.title}</h2>{value.archived && <Badge status="archived"/>}</div><p>{value.description || 'Questionnaire prêt à personnaliser.'}</p><p className="conference-note">{value.slides?.length??0} diapositive(s) · {value.questions.length} question{value.questions.length > 1 ? 's' : ''} · Modifiée le {date(value.updatedAt)}</p><div className="admin-actions"><Button disabled={value.archived || busy} onClick={() => prepare(value)}>Créer une session</Button><Button variant="secondary" disabled={busy} onClick={() => setEditor(value)}>Modifier</Button><Button variant="secondary" disabled={busy} onClick={() => setEditor(duplicateConference(value))}>Dupliquer</Button><Button variant="ghost" disabled={busy} onClick={() => setArchive(value)}>{value.archived ? 'Restaurer' : 'Archiver'}</Button></div></article>)}</div> : <EmptyState title="Votre première conférence" description="Préparez vos propres questions ou utilisez les cinq questions fournies pour Stress et émotions au travail."/>}
      <Pagination page={templates.data} offset={offset} setOffset={setOffset} loading={templates.loading} label="Pagination des conférences"/>
    </div> : <div className="admin-card conference-pad conference-stack"><div className="conference-row"><div><h2>Chaque intervention, son bilan</h2><p>Retrouvez les interventions par leur nom et distinguez les répétitions des sessions réelles.</p></div><Button variant="ghost" size="icon" aria-label="Actualiser les sessions" disabled={busy} onClick={refreshSessions}><RefreshCw size={17}/></Button></div>
      <div className="conference-row">
        <Field label="Rechercher une session">{id => <input id={id} type="search" className="admin-input" maxLength={120} value={sessionQuery} disabled={busy} placeholder="Nom de l’intervention, entreprise, date…" onChange={event => { setSessionQuery(event.target.value); setSessionOffset(0); setSelectedIds([]); }}/>}</Field>
        <Field label="Type de sessions">{id => <select id={id} className="admin-input" value={sessionMode} disabled={busy} onChange={event => { setSessionMode(event.target.value as typeof sessionMode); setSessionOffset(0); setSelectedIds([]); }}><option value="all">Toutes les sessions</option><option value="real">Sessions réelles</option><option value="rehearsal">Répétitions de test</option></select>}</Field>
      </div>
      <p className="admin-hint">Seules les répétitions terminées ou dont le lien a expiré peuvent être supprimées. Les sessions réelles et les tests encore actifs sont conservés. Pour recommencer un test, créez une nouvelle répétition depuis la conférence préparée.</p>
      {sessions.error ? <div className="admin-error" role="alert"><p>{sessions.error}</p><Button variant="secondary" disabled={busy} onClick={refreshSessions}>Réessayer les sessions</Button></div> : sessions.loading ? <Loading/> : sessions.data?.items.length ? <>
        {eligibleTests.length > 0 && <div className="conference-row"><label className="conference-checkbox"><input type="checkbox" disabled={busy} checked={selectedTests.length === eligibleTests.length} onChange={event => setSelectedIds(event.target.checked ? eligibleTests.map(value => value.id) : [])}/><span>Sélectionner les tests supprimables de cette page ({eligibleTests.length})</span></label><Button variant="danger" disabled={busy || !selectedTests.length} onClick={() => { setDeleting(selectedTests); setError(''); }}>Supprimer les tests sélectionnés ({selectedTests.length})</Button></div>}
        <div className="conference-cards">{sessions.data.items.map(value => <article key={value.id} className="conference-list-card" aria-labelledby={`session-title-${value.id}`}>
          <div className="conference-row"><h2 id={`session-title-${value.id}`}>{value.title}</h2><Badge>{value.rehearsal ? 'Répétition' : 'Session réelle'}</Badge></div>
          <p>{value.status === 'ended' ? statusLabels.ended : expiredSession(value) ? 'Expirée' : statusLabels[value.status]} · Créée le {date(value.createdAt)}</p><p className="conference-note">{value.questions.length} questions · Code {value.code}</p>
          {deletableTest(value) && <label className="conference-checkbox"><input type="checkbox" disabled={busy} aria-label={`Sélectionner le test ${value.title} · ${value.code}`} checked={selectedIds.includes(value.id)} onChange={event => setSelectedIds(ids => event.target.checked ? [...ids, value.id] : ids.filter(id => id !== value.id))}/><span>Sélectionner ce test pour suppression</span></label>}
          <div className="admin-actions"><Button variant="secondary" disabled={busy} onClick={() => setSessionId(value.id)}>Ouvrir la session et son bilan</Button><Button variant="secondary" disabled={busy} onClick={() => prepareRename(value)}>Renommer</Button>{deletableTest(value) && <Button variant="ghost" disabled={busy} onClick={() => { setDeleting([value]); setError(''); }}><Trash2 size={16}/>Supprimer ce test</Button>}</div>
        </article>)}</div>
      </> : <EmptyState title={sessionQuery || sessionMode !== 'all' ? 'Aucune session ne correspond' : 'Aucune session pour le moment'} description={sessionQuery || sessionMode !== 'all' ? 'Modifiez la recherche ou le type de sessions pour retrouver vos interventions.' : 'Depuis une conférence préparée, créez une répétition ou une session réelle. Chaque session possède son propre lien.'}/>}
      <Pagination page={sessions.data} offset={sessionOffset} setOffset={value => { setSessionOffset(value); setSelectedIds([]); }} loading={sessions.loading || busy} label="Pagination des sessions"/>
    </div>}
    <Modal open={!!creating} onOpenChange={value => { if (!value && !busy) setCreating(null); }} title="Créer une session" description="Une session conserve ses propres questions et réponses. Modifier la conférence ensuite ne change pas cette session."><form className="conference-stack" onSubmit={createSession}><fieldset disabled={busy} className="conference-fieldset conference-stack">{creating&&<><p className="admin-hint">Support utilisé : <strong>{creating.title}</strong></p><UnplacedQuestionNotice value={creating}/>{unplacedQuestions(creating).length>0&&<Button variant="secondary" onClick={()=>{setEditor(creating);setCreating(null);}}>Placer les questions dans la présentation</Button>}</>}<Field label="Nom de la session" required hint="Choisissez un nom différent pour chaque intervention, par exemple « Entreprise X — 12 décembre » ou « Répétition du 5 décembre ». Ce nom apparaît sur les téléphones et la projection ; évitez les informations personnelles.">{id => <input id={id} className="admin-input" required minLength={3} maxLength={180} placeholder="Ex. Entreprise X — 12 décembre" aria-describedby={`${id}-hint`} value={sessionTitle} onChange={event => setSessionTitle(event.target.value)}/>}</Field><fieldset className="conference-mode"><legend>Type de session</legend><label className="conference-checkbox"><input type="radio" name="conference-mode" checked={rehearsal} onChange={() => setRehearsal(true)}/><span><strong>Répétition</strong><br/>Testez avec vos téléphones. Résultats visibles dès une réponse. Lien valable 24 heures.</span></label><label className="conference-checkbox"><input type="radio" name="conference-mode" checked={!rehearsal} onChange={() => setRehearsal(false)}/><span><strong>Session réelle</strong><br/>Répartition visible à partir de cinq réponses. Lien valable sept jours.</span></label></fieldset></fieldset>{error && <p className="admin-error" role="alert">{error}</p>}<Button type="submit" loading={busy}>{rehearsal ? 'Créer la répétition' : 'Créer la session réelle'}</Button></form></Modal>
    <Modal open={!!renaming} onOpenChange={value => { if (!value && !busy) setRenaming(null); }} title="Renommer la session" description="Le lien de participation, les questions et les réponses restent inchangés.">
      <form className="conference-stack" onSubmit={renameSession}><Field label="Nouveau nom de la session" required hint="Ce nom apparaît aussi sur les téléphones et la projection. Évitez les informations personnelles.">{id => <input id={id} className="admin-input" required minLength={3} maxLength={180} aria-describedby={`${id}-hint`} value={renamedTitle} disabled={busy} onChange={event => setRenamedTitle(event.target.value)}/>}</Field><div className="admin-actions"><Button variant="secondary" disabled={busy} onClick={() => setRenaming(null)}>Annuler</Button><Button type="submit" loading={busy}>Enregistrer le nom</Button></div></form>
    </Modal>
    <Modal open={deleting.length > 0} onOpenChange={value => { if (!value && !busy) setDeleting([]); }} title={`Supprimer ${deleting.length} répétition${deleting.length > 1 ? 's' : ''} de test ?`} description="Cette suppression est irréversible. Les liens ne fonctionneront plus et les réponses et bilans de ces tests seront supprimés. Les conférences préparées et les autres sessions restent conservées.">
      <div className="conference-stack"><ul>{deleting.map(value => <li key={value.id}><strong>{value.title}</strong> · {value.code} · {date(value.createdAt)}</li>)}</ul><div className="admin-actions"><Button variant="secondary" disabled={busy} onClick={() => setDeleting([])}>Annuler</Button><Button variant="danger" loading={busy} onClick={() => void deleteTests()}>Supprimer définitivement {deleting.length} test{deleting.length > 1 ? 's' : ''}</Button></div></div>
    </Modal>
    <ConfirmDialog open={!!archive} onOpenChange={value => !value && !busy && setArchive(null)} title={archive?.archived ? 'Restaurer cette conférence ?' : 'Archiver cette conférence ?'} description="Les sessions et leurs résultats resteront conservés. Une conférence archivée ne permet plus de créer de nouvelles sessions." confirmLabel={archive?.archived ? 'Restaurer' : 'Archiver'} onConfirm={archiveTemplate} busy={busy}/>
  </section>;
}
