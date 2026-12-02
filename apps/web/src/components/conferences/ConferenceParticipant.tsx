import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { CONFERENCE_POLL_MS, type ConferencePublicState } from '../../lib/conferences';
import './conference-participant.css';

class ParticipantError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

async function conferenceRequest<T>(url: string, signal: AbortSignal, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', cache: 'no-store', signal,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  let data: unknown;
  try { data = await response.json(); } catch { throw new ParticipantError(response.status, 'UNAVAILABLE', 'La connexion est interrompue. Réessayez dans un instant.'); }
  if (!response.ok) {
    const error = data as { error?: { code?: string; message?: string } };
    throw new ParticipantError(response.status, error.error?.code || 'UNAVAILABLE', error.error?.message || 'La demande n’a pas abouti. Réessayez dans un instant.');
  }
  return data as T;
}

/** One question at a time; no participant identity, results or next question is requested. */
export function ConferenceParticipant({ code }: { code: string }) {
  const [snapshot, setSnapshot] = useState<ConferencePublicState | null>(null);
  const [choices, setChoices] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const current = useRef<ConferencePublicState | null>(null);
  const alive = useRef(false), terminal = useRef(false), busy = useRef(false), epoch = useRef(0), failures = useRef(0);
  const readController = useRef<AbortController | null>(null), writeController = useRef<AbortController | null>(null);
  const base = `/api/conferences/${encodeURIComponent(code)}/`;

  const applyState = useCallback((next: ConferencePublicState) => {
    if (!alive.current) return;
    const changed = current.current?.question?.id !== next.question?.id;
    if (changed) { setChoices(next.selection ?? []); setNotice(''); }
    else if (next.selection) setChoices(next.selection);
    current.current = next;
    terminal.current = next.status === 'ended';
    setSnapshot(next);
    setUnavailable(false);
  }, []);

  const load = useCallback(async () => {
    if (!alive.current || busy.current || readController.current || terminal.current) return;
    const controller = new AbortController(); readController.current = controller;
    const ticket = epoch.current;
    const timeout = setTimeout(() => controller.abort(), 12_000);
    setRefreshing(true);
    try {
      const state = await conferenceRequest<ConferencePublicState>(base, controller.signal);
      if (!alive.current || ticket !== epoch.current) return;
      applyState(state); failures.current = 0; setError('');
    } catch (reason) {
      if (!alive.current || ticket !== epoch.current) return;
      failures.current += 1;
      if (reason instanceof ParticipantError && [404, 410].includes(reason.status)) {
        terminal.current = true; setUnavailable(true); setError('');
      } else setError('Connexion interrompue. Vos choix restent affichés ; la reconnexion est automatique.');
    } finally {
      clearTimeout(timeout);
      if (readController.current === controller) readController.current = null;
      if (alive.current) setRefreshing(false);
    }
  }, [applyState, base]);

  useEffect(() => {
    alive.current = true; terminal.current = false; failures.current = 0;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (!document.hidden) await load();
      if (alive.current && !terminal.current) timer = setTimeout(() => { void poll(); }, Math.min(CONFERENCE_POLL_MS * 2 ** failures.current, 20_000));
    };
    const onVisible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onVisible);
    void poll();
    return () => {
      alive.current = false; epoch.current += 1; clearTimeout(timer);
      readController.current?.abort(); writeController.current?.abort();
      readController.current = null; writeController.current = null;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [load]);

  async function mutate(action: 'join' | 'vote', selection?: string[]) {
    if (busy.current || terminal.current) return;
    const questionId = current.current?.question?.id;
    if (action === 'vote' && (!questionId || !selection?.length)) return;
    busy.current = true; setMutating(true); setNotice(''); setError('');
    epoch.current += 1; readController.current?.abort();
    const controller = new AbortController(); writeController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      if (action === 'join') {
        const joined = await conferenceRequest<ConferencePublicState>(`${base}join/`, controller.signal, {});
        applyState(joined);
      } else {
        const result = await conferenceRequest<{ accepted: boolean; selection: string[] }>(`${base}vote/`, controller.signal, { questionId, optionIds: selection });
        const latest = current.current;
        if (alive.current && latest && latest.question?.id === questionId && result.accepted) {
          applyState({ ...latest, selection: result.selection });
          setNotice('Votre réponse est enregistrée. Merci !');
        }
      }
      failures.current = 0;
    } catch (reason) {
      if (!alive.current) return;
      if (reason instanceof ParticipantError && [404, 410].includes(reason.status)) {
        terminal.current = true; setUnavailable(true);
      } else if (reason instanceof ParticipantError && reason.status < 500) {
        setNotice(reason.message);
      } else {
        setNotice(action === 'vote' ? 'La confirmation n’est pas arrivée. Vos choix sont conservés. Réessayez : une même réponse ne sera pas comptée deux fois.' : 'La connexion n’a pas abouti. Réessayez pour rejoindre la session.');
      }
    } finally {
      clearTimeout(timeout);
      if (writeController.current === controller) writeController.current = null;
      busy.current = false;
      if (alive.current) { setMutating(false); void load(); }
    }
  }

  function choose(id: string) {
    const question = snapshot?.question;
    if (!question || snapshot?.selection || mutating) return;
    const option = question.options.find(item => item.id === id);
    if (!option) return;
    setChoices(previous => {
      if (question.type === 'single') return [id];
      if (previous.includes(id)) return previous.filter(value => value !== id);
      if (option.exclusive) return [id];
      return [...previous.filter(value => !question.options.find(item => item.id === value)?.exclusive), id];
    });
    setNotice('');
  }

  function submit(event: FormEvent) { event.preventDefault(); void mutate('vote', choices); }
  const question = snapshot?.question;
  const voted = snapshot?.selection !== null && snapshot?.selection !== undefined;

  return <section className="conference-participant" aria-label="Participation à la conférence">
    <div className="cp-session-strip"><span>Session <strong>{code}</strong></span><span className={error ? 'cp-connection cp-offline' : 'cp-connection'}>{error ? 'Reconnexion…' : refreshing && !snapshot ? 'Connexion…' : 'Actualisation automatique'}</span></div>
    {snapshot?.rehearsal && <p className="cp-rehearsal">Répétition · Ces réponses sont séparées des sessions réelles.</p>}
    {error && <div className="cp-alert" role="alert"><p>{error}</p><button className="cp-text-button" onClick={() => { void load(); }} disabled={refreshing || mutating}>Réessayer la connexion</button></div>}
    {unavailable ? <div className="cp-card cp-waiting"><span className="cp-kicker">Lien indisponible</span><h1>Cette session n’est plus accessible.</h1><p>Le code est incorrect ou le lien a expiré. Demandez le lien en cours à l’animatrice.</p><a className="cp-button" href="/participer/">Saisir un autre code</a></div>
      : !snapshot ? <div className="cp-card cp-waiting" aria-busy="true"><span className="cp-kicker">Un instant</span><h1>Connexion à la conférence</h1><p role="status">Nous recherchons la session…</p></div>
      : snapshot.status === 'ended' ? <div className="cp-card cp-waiting"><span className="cp-kicker">Session terminée</span><h1>Merci pour votre participation.</h1><p>Les réponses enregistrées sont conservées dans le bilan collectif de cette session.</p><a className="cp-text-button" href="/">Découvrir Calas Conseil</a></div>
      : !snapshot.joined ? <div className="cp-card"><span className="cp-kicker">Bienvenue</span><h1>{snapshot.title}</h1><p>Répondez aux questions au rythme de la conférence. Aucun compte n’est nécessaire.</p><div className="cp-privacy"><h2>Votre participation</h2><p>Aucun nom ni e-mail n’est demandé. Les résultats sont présentés collectivement par l’animatrice, sans fiche individuelle et sans utilisation pour la prospection.</p><p>Un identifiant technique temporaire dans ce navigateur évite de compter deux fois une réponse. Il ne prouve pas l’identité d’une personne. Vous pouvez choisir de ne pas répondre.</p></div><button className="cp-button" onClick={() => { void mutate('join'); }} disabled={mutating} aria-busy={mutating}>{mutating ? 'Connexion en cours…' : 'Participer'}</button><p className="cp-small">Gardez cette page ouverte. La question suivante apparaîtra automatiquement.</p></div>
      : !question || snapshot.status === 'waiting' ? <div className="cp-card cp-waiting"><span className="cp-kicker">{snapshot.title}</span><div className="cp-wait-symbol" aria-hidden="true">○</div><h1>Tout est prêt.</h1><p>L’animatrice va lancer une question. Elle apparaîtra ici automatiquement.</p><p className="cp-small">Vous pouvez garder votre téléphone à portée de main.</p></div>
      : <div className="cp-card"><span className="cp-kicker">{snapshot.title}</span><h1 aria-live="polite">{question.title}</h1><p className="cp-instruction">{question.type === 'multiple' ? 'Plusieurs réponses possibles.' : 'Choisissez une seule réponse.'}</p>
        <form onSubmit={submit}>
          <fieldset className="cp-options" disabled={mutating || voted || snapshot.status !== 'open'}><legend className="cp-sr-only">{question.title}</legend>{question.options.map(option => <label key={option.id} className={`cp-option${choices.includes(option.id) ? ' cp-option-selected' : ''}`}><input type={question.type === 'single' ? 'radio' : 'checkbox'} name="conference-answer" value={option.id} checked={choices.includes(option.id)} onChange={() => choose(option.id)} /><span>{option.label}{question.type === 'multiple' && option.exclusive && <small>Ce choix exclut les autres réponses.</small>}</span></label>)}</fieldset>
          {voted ? <div className="cp-confirmation" role="status"><strong>Réponse enregistrée</strong><p>Merci ! Vous pouvez suivre la conférence. La prochaine question apparaîtra ici.</p></div>
            : snapshot.status === 'closed' ? <div className="cp-closed" role="status"><strong>Le vote est fermé.</strong><p>L’animatrice poursuit la conférence. Attendez la prochaine question.</p></div>
            : <><button className="cp-button" type="submit" disabled={mutating || choices.length === 0} aria-busy={mutating}>{mutating ? 'Enregistrement…' : 'Envoyer ma réponse'}</button><p className="cp-small">Une fois enregistrée, votre réponse ne pourra plus être modifiée.</p></>}
        </form>
      </div>}
    {notice && <p className="cp-notice" role="status">{notice}</p>}
    <p className="cp-footer-note">Les résultats collectifs sont affichés par l’animatrice. Aucun résultat individuel n’est publié. <a href="/participer/confidentialite/" target="_blank" rel="noopener noreferrer">Vos réponses et leur utilisation</a></p>
  </section>;
}
