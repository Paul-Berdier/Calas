import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CONFERENCE_MIN_RESULTS, CONFERENCE_POLL_MS, type ConferenceCommand, type ConferenceDetail, type ConferenceQuestion, type ConferenceResult } from '../lib/conferences';
import { request } from './api';
import { ConferenceSlideView } from './ConferenceSlideView';
import './conferences.css';
import './conference-presenter.css';

/** One request at a time; version/time ordering prevents a late read from reverting a control. */
export function useConferenceDetail(id: string | null) {
  const [data, setData] = useState<ConferenceDetail | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const active = useRef(id); active.current = id;
  const accept = useCallback((value: ConferenceDetail) => {
    if (active.current !== value.session.id) return;
    setData(previous => {
      if (previous?.session.id === value.session.id && (previous.session.version > value.session.version ||
        (previous.session.version === value.session.version && previous.generatedAt > value.generatedAt))) return previous;
      return value;
    });
    setError('');
  }, []);
  useEffect(() => {
    setData(previous => previous?.session.id === id ? previous : null);
    setError('');
    if (!id) return;
    let disposed = false, currentRequest: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>, failures = 0;
    const poll = async () => {
      let ended = false, timedOut = false;
      const controller = new AbortController(); currentRequest = controller;
      const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, 12000);
      try {
        const value = await request<ConferenceDetail>(`/api/admin/conferences/sessions/${id}/`, { signal: controller.signal });
        if (disposed) return;
        if (timedOut) throw new Error('Délai de synchronisation dépassé.');
        accept(value); failures = 0; ended = value.session.status === 'ended' || Date.parse(value.session.expiresAt) <= Date.now();
      } catch (cause) {
        if (disposed) return;
        failures++; setError(timedOut ? 'Le serveur met trop de temps à répondre. Nouvelle tentative automatique…' : (cause as Error).message);
      } finally { clearTimeout(timeout); }
      if (!disposed && !ended) timer = setTimeout(poll, Math.min(15000, CONFERENCE_POLL_MS * 2 ** failures));
    };
    void poll();
    return () => { disposed = true; currentRequest?.abort(); clearTimeout(timer); };
  }, [id, retry, accept]);
  return { data: data?.session.id === id ? data : null, error, accept, refresh: () => setRetry(value => value + 1) };
}

export function ConferenceQr({ code }: { code: string }) {
  const [image, setImage] = useState('');
  const [error, setError] = useState(false);
  useEffect(() => {
    let disposed = false; setImage(''); setError(false);
    void QRCode.toDataURL(`${window.location.origin}/participer/${encodeURIComponent(code)}/`, { width: 280, margin: 3, errorCorrectionLevel: 'M', color: { dark: '#14213a', light: '#ffffff' } })
      .then(value => { if (!disposed) setImage(value); })
      .catch(() => { if (!disposed) setError(true); });
    return () => { disposed = true; };
  }, [code]);
  return <div className="conference-qr">{image ? <img src={image} alt={`QR code pour participer à la session ${code}`} width="280" height="280"/> : <p>{error ? 'QR code indisponible. Utilisez le lien ou le code.' : 'Préparation du QR code…'}</p>}</div>;
}

function ConferenceParticipation({code}:{code:string}){
  return <div className="conference-slide-join"><ConferenceQr code={code}/><div className="conference-slide-join-instructions"><p>Sur votre téléphone, ouvrez</p><a href={`/participer/${encodeURIComponent(code)}/`} target="_blank" rel="noopener noreferrer">{typeof window==='undefined'?'www.calas-conseil.fr':window.location.host}/participer/</a><p>Code de la session</p><p className="conference-code">{code}</p><p className="conference-note">Sans compte ni application. Participation facultative.</p></div></div>;
}

export function ConferenceResults({ question, result, rehearsal = false }: { question: ConferenceQuestion; result?: ConferenceResult; rehearsal?: boolean }) {
  if (!result) return <p>Aucune réponse enregistrée pour cette question.</p>;
  return <div className="conference-results">
    <p className="conference-response-count"><strong>{result.responses}</strong> réponse{result.responses > 1 ? 's' : ''} enregistrée{result.responses > 1 ? 's' : ''}</p>
    {result.suppressed ? <p className="conference-note">Répartition masquée : {rehearsal ? 'une première réponse est nécessaire' : `au moins ${CONFERENCE_MIN_RESULTS} réponses sont nécessaires pour limiter le risque d’identification dans les petits groupes`}.</p> : <ul className="conference-bars" aria-label="Répartition des réponses">{result.options.map(option => <li key={option.id}>
      <div className="conference-bar-label"><span>{option.label}</span><strong>{option.count ?? '—'} <small>({option.percentage === null ? '—' : new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(option.percentage)} %)</small></strong></div>
      <div className="conference-bar-track" aria-hidden="true"><div style={{ width: `${Math.min(100, Math.max(0, option.percentage ?? 0))}%` }}/></div>
    </li>)}</ul>}
    {question.type === 'multiple' && <p className="conference-note">Plusieurs choix possibles : la somme des pourcentages peut dépasser 100 %. Chaque pourcentage porte sur les réponses à cette question.</p>}
  </div>;
}

export default function ConferencePresentation({ sessionId }: { sessionId: string }) {
  const { data, error, accept, refresh } = useConferenceDetail(sessionId);
  const [fullscreenError, setFullscreenError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showJoin,setShowJoin]=useState(false);
  const [showControls,setShowControls]=useState(true);
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState('');
  const [resyncing, setResyncing] = useState(false), [receivedAt, setReceivedAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const mainRef = useRef<HTMLElement>(null), busyRef = useRef(false), mounted = useRef(true);
  const commandRequest = useRef<AbortController | null>(null);
  const failedSnapshot = useRef<ConferenceDetail | null>(null);
  const session = data?.session;
  const slides=session?.slides??[],slideIndex=slides.findIndex(value=>value.id===session?.activeSlideId),slide=slides[slideIndex];
  const question = session?.questions.find(value => value.id === (slide?.kind==='question'?slide.questionId:session.activeQuestionId));
  const result = data?.results.find(value => value.questionId === question?.id);
  const expired = session ? Date.parse(session.expiresAt) <= now : false;
  const stale = !!data && (!receivedAt || now - receivedAt > 15000);
  const unavailable = !session || busy || !!error || stale || resyncing || expired || session.status === 'ended';
  const activeQuestion = !!question && question.id === session?.activeQuestionId;
  const revealed = !!question && (session?.revealedQuestionIds ?? []).includes(question.id);
  useEffect(() => {
    mounted.current = true;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { mounted.current = false; clearInterval(timer); commandRequest.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!data) return;
    setReceivedAt(Date.now());
    if (failedSnapshot.current && data !== failedSnapshot.current) {
      failedSnapshot.current = null; setResyncing(false);
    }
  }, [data]);
  useEffect(() => {
    const update = () => setIsFullscreen(!!document.fullscreenElement);
    update(); document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  useEffect(() => { if (actionError || error || stale) setShowControls(true); }, [actionError, error, stale]);
  // The invitation must never cover a slide selected from the separate control room.
  useEffect(()=>{setShowJoin(false);},[session?.id,session?.activeSlideId,session?.activeQuestionId]);
  const command = useCallback(async (action: Exclude<ConferenceCommand, 'end'>, targetId?: string) => {
    // The ref closes the gap before React renders disabled buttons after the first click.
    if (!session || busyRef.current || error || resyncing || !receivedAt || Date.now() - receivedAt > 15000 ||
      Date.parse(session.expiresAt) <= Date.now() || session.status === 'ended') return;
    if (action === 'navigate' && (!targetId || targetId === session.activeSlideId || !session.slides.some(item => item.id === targetId))) return;
    if (action === 'open' && (!question || targetId !== question.id || revealed || (activeQuestion && session.status === 'open'))) return;
    if (action === 'close' && (!activeQuestion || session.status !== 'open')) return;
    if ((action === 'reveal' || action === 'hide') && (!activeQuestion || session.resultsVisible === (action === 'reveal'))) return;
    busyRef.current = true; setBusy(true); setActionError('');
    const controller = new AbortController(); commandRequest.current = controller;
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const value = await request<ConferenceDetail>(`/api/admin/conferences/sessions/${sessionId}/control/`, {
        method: 'POST', signal: controller.signal,
        body: JSON.stringify({ version: session.version, action, ...(targetId ? action === 'navigate' ? { slideId: targetId } : { questionId: targetId } : {}) }),
      });
      if (mounted.current) accept(value);
    } catch (cause) {
      if (!mounted.current) return;
      failedSnapshot.current = data; setResyncing(true); setShowControls(true);
      setActionError(controller.signal.aborted ? 'Le délai de confirmation est dépassé. La commande a peut-être été appliquée.' : (cause as Error).message);
      // Only a read is retried: an unconfirmed mutation must never be replayed automatically.
      refresh();
    } finally {
      clearTimeout(timer); commandRequest.current = null; busyRef.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [session, sessionId, data, error, resyncing, receivedAt, activeQuestion, question?.id, revealed, accept, refresh]);
  useEffect(() => {
    const navigate = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input, textarea, select, button, a, summary, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="textbox"], [role="combobox"], [role="slider"], [role="menuitem"]')) return;
      const direction = ['ArrowLeft', 'PageUp'].includes(event.key) ? -1 : ['ArrowRight', 'PageDown', ' '].includes(event.key) ? 1 : 0;
      if (!direction || !slides.length) return;
      event.preventDefault();
      const next = slideIndex + direction;
      if (!unavailable && next >= 0 && next < slides.length) void command('navigate', slides[next].id);
    };
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, [slides, slideIndex, unavailable, command]);
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen();
      setFullscreenError(''); mainRef.current?.focus({ preventScroll: true });
    }
    catch { setFullscreenError('Le plein écran est indisponible dans ce navigateur. Vous pouvez agrandir cette fenêtre.'); }
  }
  const voteControls = question && <div id="conference-presenter-vote" className="conference-presenter-vote" role="group" aria-label="Piloter le vote" hidden={!showControls} aria-busy={busy}>
    {activeQuestion && session?.status === 'open' ? <button type="button" disabled={unavailable} onClick={event => { if (event.detail) mainRef.current?.focus({ preventScroll: true }); void command('close'); }}>Fermer le vote</button> : <button type="button" disabled={unavailable || revealed} onClick={event => { if (event.detail) mainRef.current?.focus({ preventScroll: true }); void command('open', question.id); }}>{revealed ? 'Vote terminé' : activeQuestion && session?.status === 'closed' ? 'Rouvrir le vote' : 'Ouvrir le vote'}</button>}
    <button type="button" disabled={unavailable || !activeQuestion} title="Révéler les résultats ferme définitivement le vote de cette question." onClick={event => { if (event.detail) mainRef.current?.focus({ preventScroll: true }); void command(session?.resultsVisible ? 'hide' : 'reveal'); }}>{session?.resultsVisible ? 'Masquer les résultats' : 'Révéler les résultats'}</button>
  </div>;
  const responseCounter = <span className="conference-vote-count" role="status"> · {result?.responses ?? 0} réponse{result?.responses === 1 ? '' : 's'} enregistrée{result?.responses === 1 ? '' : 's'}</span>;
  return <main ref={mainRef} tabIndex={-1} className="conference-projection conference-presenter">
    <header className="conference-projection-header conference-presenter-header"><img src="/brand/wordmark.svg" alt="Calas Conseil" width="240" height="50"/>
      {!!slides.length && <nav id="conference-presenter-navigation" className="conference-presenter-navigation" aria-label="Piloter les diapositives" aria-busy={busy} hidden={!showControls}>
        <button type="button" aria-label="Diapositive précédente" title="Flèche gauche ou Page précédente" disabled={unavailable || slideIndex <= 0} onClick={event => { if (event.detail) mainRef.current?.focus({ preventScroll: true }); void command('navigate', slides[slideIndex - 1]?.id); }}>← Précédent</button>
        <button type="button" aria-label="Diapositive suivante" title={session?.status === 'open' ? 'Fermer le vote et avancer · Flèche droite, Page suivante ou Espace' : 'Flèche droite, Page suivante ou Espace'} disabled={unavailable || slideIndex >= slides.length - 1} onClick={event => { if (event.detail) mainRef.current?.focus({ preventScroll: true }); void command('navigate', slides[Math.max(0, slideIndex + 1)]?.id); }}>Suivant →</button>
      </nav>}
      <div className="conference-screen-toolbar"><div id="conference-screen-actions" className="conference-screen-actions" hidden={!showControls}>{!!slides.length&&slide?.kind!=='participation'&&session?.status!=='ended'&&!expired&&!error&&<button type="button" className="conference-screen-button" aria-pressed={showJoin} onClick={event=>{setShowJoin(value=>!value);if(event.detail)mainRef.current?.focus({preventScroll:true});}}>{showJoin?'Revenir aux diapositives':'Afficher le QR de participation'}</button>}<button type="button" className="conference-screen-button" aria-pressed={isFullscreen} onClick={fullscreen}>{isFullscreen ? 'Quitter le plein écran' : 'Plein écran'}</button></div><button type="button" className="conference-screen-button conference-controls-toggle" aria-expanded={showControls} aria-controls={`conference-screen-actions${slides.length?' conference-presenter-navigation':''}`} aria-label={showControls?'Masquer les commandes de présentation':'Afficher les commandes de présentation'} onClick={event=>{setShowControls(value=>!value);if(showControls||event.detail)mainRef.current?.focus({preventScroll:true});}}>{showControls?'Masquer les commandes':'Commandes'}</button></div></header>
    {fullscreenError && <p role="status">{fullscreenError}</p>}
    {actionError && <div className="conference-presenter-error" role="alert"><p>{actionError}</p><p>{resyncing ? 'L’état est en cours de vérification. Aucune commande ne sera répétée automatiquement.' : 'Vérifiez l’état affiché avant de choisir une nouvelle action.'}</p><button type="button" onClick={refresh}>Actualiser l’état</button>{!resyncing && !error && !stale && <button type="button" onClick={() => { setActionError(''); mainRef.current?.focus({ preventScroll: true }); }}>Fermer le message</button>}</div>}
    {(error || stale || resyncing) && session?.status !== 'ended' && !expired ? <section className="conference-projection-wait" role="alert"><h1>{error ? 'Connexion interrompue' : 'Synchronisation nécessaire'}</h1><p>La synchronisation reprend automatiquement. Les résultats et les commandes restent suspendus en attendant.</p><button type="button" onClick={refresh}>Réessayer maintenant</button></section> : !session ? <section className="conference-projection-wait" role="status"><h1>Préparation de la session…</h1></section> : <>
      <div className="conference-projection-meta"><p>{session.title}</p>{session.rehearsal && <strong className="conference-rehearsal">Répétition · réponses de test</strong>}</div>
      {session.status === 'ended' || expired ? <section className="conference-projection-wait"><h1>Merci pour votre participation</h1><p>Cette session est terminée.</p></section> : slides.length&&showJoin?<section className="conference-projection-wait conference-slide-invitation"><h1>Participer à la conférence</h1><ConferenceQr code={session.code}/><p>Ouvrez {typeof window==='undefined'?'www.calas-conseil.fr':window.location.host}/participer/</p><p className="conference-code">{session.code}</p><p>Sans compte ni application. Participation facultative.</p></section>:slides.length?<div className="conference-deck-projection">
        <div className="conference-deck-projection-meta"><span>Diapositive {slideIndex+1} / {slides.length}</span>{slide?.kind==='question'&&<>{voteControls}<span>{session.status==='open'?'Vote ouvert':'Vote fermé'} · Participer : {typeof window==='undefined'?'www.calas-conseil.fr':window.location.host}/participer/ · {session.code}</span></>}</div>
        {slide?<ConferenceSlideView slide={slide} question={question} heading="h1">{slide.kind==='participation'?<ConferenceParticipation code={session.code}/>:slide.kind==='question'&&question?<>{session.resultsVisible?<><ConferenceResults question={question} result={result} rehearsal={session.rehearsal}/>{question.explanation&&<section className="conference-question-explanation"><h2>Pour comprendre</h2><p>{question.explanation}</p></section>}</>:<><p className="conference-vote-prompt">{session.status==='open'?<>À vous de répondre sur votre téléphone.{responseCounter}</>:'Le vote n’est pas ouvert. Les résultats seront révélés par l’animatrice.'}</p><ul>{question.options.map(option=><li key={option.id}>{option.label}</li>)}</ul><p className="conference-note">{question.type==='multiple'?'Plusieurs choix possibles.':'Une seule réponse.'}</p></>}</>:undefined}</ConferenceSlideView>:<p role="status">La diapositive est en cours de synchronisation.</p>}
      </div>:<div className="conference-projection-grid">
        <section className="conference-projection-question">
          {voteControls}
          {question ? <><p className="conference-kicker">Question {session.questions.findIndex(value => value.id === question.id) + 1} sur {session.questions.length} · {session.status === 'open' ? 'Vote ouvert' : 'Vote fermé'}</p><h1>{question.title}</h1>
            {session.resultsVisible ? <><ConferenceResults question={question} result={result} rehearsal={session.rehearsal}/>{question.explanation&&<section className="conference-question-explanation"><h2>Pour comprendre</h2><p>{question.explanation}</p></section>}</> : <><p className="conference-vote-prompt">{session.status === 'open' ? <>À vous de répondre sur votre téléphone.{responseCounter}</> : 'Les réponses sont enregistrées. Les résultats seront affichés par l’animatrice.'}</p><ul className="conference-projection-options">{question.options.map(option => <li key={option.id}>{option.label}</li>)}</ul><p className="conference-note">{question.type === 'multiple' ? 'Plusieurs réponses possibles.' : 'Une seule réponse.'}</p></>}
          </> : <><p className="conference-kicker">Bienvenue</p><h1>Votre regard compte.</h1><p className="conference-vote-prompt">Scannez le QR code pour participer. La première question apparaîtra sur votre téléphone.</p><p className="conference-note">Sans compte. Sans application à installer. Participation facultative.</p></>}
        </section>
        <aside className="conference-projection-join" aria-label="Rejoindre la conférence"><ConferenceQr code={session.code}/><p>Scannez pour participer</p><p>Ou ouvrez <strong>{typeof window === 'undefined' ? 'www.calas-conseil.fr' : window.location.host}/participer/</strong></p><p className="conference-code">{session.code}</p></aside>
      </div>}
      <footer className="conference-projection-footer"><span>La voie de la qualité relationnelle.</span><span>Résultats collectifs · aucune identité demandée</span></footer>
    </>}
  </main>;
}
