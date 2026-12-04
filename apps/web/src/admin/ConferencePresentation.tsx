import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CONFERENCE_MIN_RESULTS, CONFERENCE_POLL_MS, type ConferenceDetail, type ConferenceQuestion, type ConferenceResult } from '../lib/conferences';
import { request } from './api';
import { ConferenceSlideView } from './ConferenceSlideView';
import './conferences.css';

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
  const { data, error, refresh } = useConferenceDetail(sessionId);
  const [fullscreenError, setFullscreenError] = useState('');
  const [showJoin,setShowJoin]=useState(false);
  const [showControls,setShowControls]=useState(true);
  const session = data?.session;
  const slides=session?.slides??[],slide=slides.find(value=>value.id===session?.activeSlideId);
  const question = session?.questions.find(value => value.id === (slide?.kind==='question'?slide.questionId:session.activeQuestionId));
  const result = data?.results.find(value => value.questionId === question?.id);
  const expired = session ? Date.parse(session.expiresAt) <= Date.now() : false;
  // The invitation must never cover a slide selected from the separate control room.
  useEffect(()=>{setShowJoin(false);},[session?.id,session?.activeSlideId,session?.activeQuestionId]);
  async function fullscreen() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); setFullscreenError(''); }
    catch { setFullscreenError('Le plein écran est indisponible dans ce navigateur. Vous pouvez agrandir cette fenêtre.'); }
  }
  return <main className="conference-projection">
    <header className="conference-projection-header"><img src="/brand/wordmark.svg" alt="Calas Conseil" width="240" height="50"/><div className="conference-screen-toolbar"><div id="conference-screen-actions" className="conference-screen-actions" hidden={!showControls}>{!!slides.length&&slide?.kind!=='participation'&&session?.status!=='ended'&&!expired&&!error&&<button type="button" className="conference-screen-button" aria-pressed={showJoin} onClick={()=>setShowJoin(value=>!value)}>{showJoin?'Revenir aux diapositives':'Afficher le QR de participation'}</button>}<button type="button" className="conference-screen-button" onClick={fullscreen}>Plein écran</button></div><button type="button" className="conference-screen-button conference-controls-toggle" aria-expanded={showControls} aria-controls="conference-screen-actions" aria-label={showControls?'Masquer les commandes de présentation':'Afficher les commandes de présentation'} onClick={()=>setShowControls(value=>!value)}>{showControls?'Masquer les commandes':'Commandes'}</button></div></header>
    {fullscreenError && <p role="status">{fullscreenError}</p>}
    {error ? <section className="conference-projection-wait" role="alert"><h1>Connexion interrompue</h1><p>La synchronisation reprend automatiquement. Les résultats restent masqués en attendant.</p><button type="button" onClick={refresh}>Réessayer maintenant</button></section> : !session ? <section className="conference-projection-wait" role="status"><h1>Préparation de la session…</h1></section> : <>
      <div className="conference-projection-meta"><p>{session.title}</p>{session.rehearsal && <strong className="conference-rehearsal">Répétition · réponses de test</strong>}</div>
      {session.status === 'ended' || expired ? <section className="conference-projection-wait"><h1>Merci pour votre participation</h1><p>Cette session est terminée.</p></section> : slides.length&&showJoin?<section className="conference-projection-wait conference-slide-invitation"><h1>Participer à la conférence</h1><ConferenceQr code={session.code}/><p>Ouvrez {typeof window==='undefined'?'www.calas-conseil.fr':window.location.host}/participer/</p><p className="conference-code">{session.code}</p><p>Sans compte ni application. Participation facultative.</p></section>:slides.length?<div className="conference-deck-projection">
        <div className="conference-deck-projection-meta"><span>Diapositive {slides.findIndex(value=>value.id===slide?.id)+1} / {slides.length}</span>{slide?.kind==='question'&&<span>{session.status==='open'?'Vote ouvert':'Vote fermé'} · Participer : {typeof window==='undefined'?'www.calas-conseil.fr':window.location.host}/participer/ · {session.code}</span>}</div>
        {slide?<ConferenceSlideView slide={slide} question={question} heading="h1">{slide.kind==='participation'?<ConferenceParticipation code={session.code}/>:slide.kind==='question'&&question?<>{session.resultsVisible?<><ConferenceResults question={question} result={result} rehearsal={session.rehearsal}/>{question.explanation&&<section className="conference-question-explanation"><h2>Pour comprendre</h2><p>{question.explanation}</p></section>}</>:<><p className="conference-vote-prompt">{session.status==='open'?'À vous de répondre sur votre téléphone.':'Le vote n’est pas ouvert. Les résultats seront révélés par l’animatrice.'}</p><ul>{question.options.map(option=><li key={option.id}>{option.label}</li>)}</ul><p className="conference-note">{question.type==='multiple'?'Plusieurs choix possibles.':'Une seule réponse.'}</p></>}</>:undefined}</ConferenceSlideView>:<p role="status">La diapositive est en cours de synchronisation.</p>}
      </div>:<div className="conference-projection-grid">
        <section className="conference-projection-question">
          {question ? <><p className="conference-kicker">Question {session.questions.findIndex(value => value.id === question.id) + 1} sur {session.questions.length} · {session.status === 'open' ? 'Vote ouvert' : 'Vote fermé'}</p><h1>{question.title}</h1>
            {session.resultsVisible ? <><ConferenceResults question={question} result={result} rehearsal={session.rehearsal}/>{question.explanation&&<section className="conference-question-explanation"><h2>Pour comprendre</h2><p>{question.explanation}</p></section>}</> : <><p className="conference-vote-prompt">{session.status === 'open' ? 'À vous de répondre sur votre téléphone.' : 'Les réponses sont enregistrées. Les résultats seront affichés par l’animatrice.'}</p><ul className="conference-projection-options">{question.options.map(option => <li key={option.id}>{option.label}</li>)}</ul><p className="conference-note">{question.type === 'multiple' ? 'Plusieurs réponses possibles.' : 'Une seule réponse.'}</p></>}
          </> : <><p className="conference-kicker">Bienvenue</p><h1>Votre regard compte.</h1><p className="conference-vote-prompt">Scannez le QR code pour participer. La première question apparaîtra sur votre téléphone.</p><p className="conference-note">Sans compte. Sans application à installer. Participation facultative.</p></>}
        </section>
        <aside className="conference-projection-join" aria-label="Rejoindre la conférence"><ConferenceQr code={session.code}/><p>Scannez pour participer</p><p>Ou ouvrez <strong>{typeof window === 'undefined' ? 'www.calas-conseil.fr' : window.location.host}/participer/</strong></p><p className="conference-code">{session.code}</p></aside>
      </div>}
      <footer className="conference-projection-footer"><span>La voie de la qualité relationnelle.</span><span>Résultats collectifs · aucune identité demandée</span></footer>
    </>}
  </main>;
}
