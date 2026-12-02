import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Download, RefreshCw, X } from 'lucide-react';
import type { ConferenceComparison as Comparison, ConferenceComparisonQuestion, ConferenceList, ConferenceSession } from '../lib/conferences';
import { request } from './api';
import { Badge, Button, EmptyState, Field, Loading } from './ui';
import './conference-comparison.css';

const base = '/api/admin/conferences/';
const limit = 12;
const date = (value: string) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
const number = (value: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value);
const status: Record<ConferenceSession['status'], string> = { waiting: 'En attente', open: 'Vote ouvert', closed: 'Vote fermé', ended: 'Terminée' };
const keyOf = (items: Array<{ id: string }>) => items.map(item => item.id).join(',');

function ResultValue({ question, sessionIndex, optionIndex, reference, rehearsal }: {
  question: ConferenceComparisonQuestion; sessionIndex: number; optionIndex: number; reference: boolean; rehearsal: boolean;
}) {
  const cell = question.cells[sessionIndex], value = cell.options[optionIndex];
  if (value.count === null || value.percentage === null)
    return <div className="comparison-value comparison-masked"><strong>Masqué</strong><small>{rehearsal ? 'Aucune réponse enregistrée' : 'Moins de cinq réponses'}</small><small>Écart indisponible</small></div>;
  return <div className="comparison-value"><strong>{number(value.percentage)} %</strong><span>Effectif : {number(value.count)}</span><small>{reference ? 'Référence' : value.deltaPoints === null ? 'Écart indisponible' : `${value.deltaPoints > 0 ? '+' : ''}${number(value.deltaPoints)} point${Math.abs(value.deltaPoints) === 1 ? '' : 's'}`}</small></div>;
}

function Results({ data }: { data: Comparison }) {
  return <div className="conference-stack">
    <div className="comparison-session-summary">{data.sessions.map((session, index) => <div key={session.id}><span className="comparison-position">{index + 1}</span><div><h3>{session.title}</h3><p>Créée le {date(session.createdAt)}</p><p>{index === 0 ? 'Référence · ' : ''}{session.rehearsal ? 'Répétition' : 'Session réelle'} · {status[session.status]}{session.archived ? ' · Bilan archivé' : ''}</p></div></div>)}</div>
    <div className="comparison-explanation"><p>Les effectifs comptent des réponses par question, pas des personnes uniques. Les écarts sont exprimés en points de pourcentage par rapport à la première session.</p><p>Pour les choix multiples, chaque pourcentage utilise le nombre de réponses à la question : leur somme peut dépasser 100 %. Aucun résultat individuel ni score de santé n’est calculé.</p></div>
    {data.questions.length === 0 && <EmptyState title="Aucune question commune à comparer" description="Les questions et leurs choix doivent être compatibles entre les sessions. Consultez les motifs ci-dessous ou choisissez d’autres sessions."/>}
    {data.questions.map((question, questionIndex) => <article className="admin-card comparison-question" key={question.key} aria-labelledby={`comparison-question-${questionIndex}`}>
      <header><span className="conference-kicker">Question {questionIndex + 1}</span><h3 id={`comparison-question-${questionIndex}`}>{question.title}</h3><Badge>{question.type === 'multiple' ? 'Plusieurs choix possibles' : 'Un seul choix'}</Badge></header>
      <dl className="comparison-counts">{question.cells.map((cell, index) => <div key={cell.sessionId}><dt>{data.sessions[index].title}</dt><dd><strong>{number(cell.responses)}</strong> réponse{cell.responses === 1 ? '' : 's'} enregistrée{cell.responses === 1 ? '' : 's'}{cell.suppressed && <span>Répartition masquée</span>}</dd></div>)}</dl>
      <table className="comparison-table"><caption className="comparison-sr-only">Répartition pour « {question.title} »</caption><thead><tr><th scope="col">Choix proposé</th>{data.sessions.map((session, index) => <th scope="col" key={session.id}>{session.title}{index === 0 && <span>Référence</span>}</th>)}</tr></thead><tbody>{question.options.map((option, optionIndex) => <tr key={optionIndex}><th scope="row">{option.label}{option.exclusive && <small>Exclut les autres choix</small>}</th>{data.sessions.map((session, sessionIndex) => <td key={session.id}><ResultValue question={question} sessionIndex={sessionIndex} optionIndex={optionIndex} reference={session.id === data.referenceSessionId} rehearsal={session.rehearsal}/></td>)}</tr>)}</tbody></table>
      <div className="comparison-mobile">{question.options.map((option, optionIndex) => <section key={optionIndex}><h4>{option.label}</h4>{option.exclusive && <p className="admin-hint">Exclut les autres choix</p>}<dl>{data.sessions.map((session, sessionIndex) => <div key={session.id}><dt>{session.title}{sessionIndex === 0 && <span>Référence</span>}</dt><dd><ResultValue question={question} sessionIndex={sessionIndex} optionIndex={optionIndex} reference={session.id === data.referenceSessionId} rehearsal={session.rehearsal}/></dd></div>)}</dl></section>)}</div>
      {question.cells.some(cell => cell.suppressed) && <p className="comparison-threshold">{data.sessions[0].rehearsal ? 'Les répétitions affichent une répartition à partir d’une réponse.' : 'En session réelle, une répartition reste masquée sous cinq réponses.'} Une valeur masquée ne vaut pas zéro. Un écart exige deux répartitions disponibles.</p>}
    </article>)}
    {data.excluded.length > 0 && <section className="admin-card comparison-excluded"><h3>Questions non comparées ({data.excluded.length})</h3><p>Ces questions sont conservées dans les bilans de chaque session.</p><ul>{data.excluded.map((question, index) => <li key={`${question.key}-${index}`}><h4>{question.title}</h4><p>{question.message}</p><small>{question.sessionIds.map(id => data.sessions.find(session => session.id === id)?.title).filter(Boolean).join(' · ')}</small></li>)}</ul></section>}
  </div>;
}

export function ConferenceComparison() {
  const [rehearsal, setRehearsal] = useState(false), [query, setQuery] = useState(''), [offset, setOffset] = useState(0), [revision, setRevision] = useState(0);
  const [page, setPage] = useState<ConferenceList<ConferenceSession> | null>(null), [listError, setListError] = useState(''), [listLoading, setListLoading] = useState(true);
  const [selected, setSelected] = useState<ConferenceSession[]>([]);
  const [snapshot, setSnapshot] = useState<Comparison | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [exportError, setExportError] = useState('');
  const operation = useRef(0), controller = useRef<AbortController | null>(null);
  const currentKey = keyOf(selected), snapshotKey = snapshot ? keyOf(snapshot.sessions) : '';
  const changed = !!snapshot && currentKey !== snapshotKey;
  const exportable = !!snapshot && !changed && !busy && !error;

  useEffect(() => {
    const abort = new AbortController(); setListLoading(true); setListError(''); setPage(null);
    const timer = setTimeout(() => {
      void request<ConferenceList<ConferenceSession>>(`${base}sessions/?q=${encodeURIComponent(query)}&rehearsal=${rehearsal}&offset=${offset}&limit=${limit}`, { signal: abort.signal })
        .then(value => { if (!abort.signal.aborted) setPage(value); })
        .catch(cause => { if (!abort.signal.aborted) setListError((cause as Error).message); })
        .finally(() => { if (!abort.signal.aborted) setListLoading(false); });
    }, 180);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query, rehearsal, offset, revision]);
  useEffect(() => () => { operation.current++; controller.current?.abort(); }, []);
  function choose(items: ConferenceSession[]) {
    operation.current++; controller.current?.abort(); setBusy(false); setError(''); setExportError(''); setSelected(items);
  }
  function mode(value: boolean) { if (value === rehearsal) return; choose([]); setRehearsal(value); setQuery(''); setOffset(0); }
  async function compare() {
    if (selected.length < 2 || selected.length > 4 || busy) return;
    const ids = keyOf(selected), sequence = ++operation.current;
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    setBusy(true); setError(''); setExportError('');
    const timeout = setTimeout(() => abort.abort(), 15000);
    try {
      const result = await request<Comparison>(`${base}comparison/?sessionIds=${encodeURIComponent(ids)}`, { signal: abort.signal });
      if (sequence !== operation.current) return;
      if (keyOf(result.sessions) !== ids || result.referenceSessionId !== selected[0].id) throw new Error('La réponse ne correspond pas aux sessions choisies. Relancez la comparaison.');
      setSnapshot(result);
    } catch (cause) {
      if (sequence === operation.current) setError(abort.signal.aborted ? 'La comparaison prend trop de temps. Réessayez.' : (cause as Error).message);
    } finally { clearTimeout(timeout); if (sequence === operation.current) setBusy(false); }
  }
  function download() {
    if (!exportable || !snapshot) return;
    setExportError('');
    try {
      const url = URL.createObjectURL(new Blob([snapshot.csv], { type: 'text/csv;charset=utf-8' })), link = document.createElement('a');
      link.href = url; link.download = `calas-comparaison-sessions-${snapshot.generatedAt.slice(0, 10)}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setExportError('Le téléchargement n’a pas pu démarrer. Réessayez avec le bouton d’export.'); }
  }
  return <section className="conference-stack conference-comparison" aria-labelledby="comparison-title">
    <div className="comparison-heading"><div><p className="conference-kicker">Mettre les interventions en regard</p><h2 id="comparison-title">Comparer les sessions</h2><p>Choisissez deux à quatre sessions. La première sert de référence pour les écarts ; seules leurs questions compatibles sont comparées.</p></div><Badge>Résultats collectifs</Badge></div>
    <div className="comparison-picker admin-card">
      <div className="comparison-search">
        <fieldset className="comparison-modes"><legend>Type de sessions</legend><label><input type="radio" name="comparison-mode" checked={!rehearsal} onChange={() => mode(false)}/>Réelles</label><label><input type="radio" name="comparison-mode" checked={rehearsal} onChange={() => mode(true)}/>Répétitions</label></fieldset>
        <p className="admin-hint">Les répétitions restent séparées des sessions réelles. Changer de type vide la sélection.</p>
        <Field label="Rechercher une session" hint="Recherche dans toutes les sessions de ce type, y compris les anciens bilans.">{id => <input id={id} type="search" className="admin-input" value={query} maxLength={100} onChange={event => { setQuery(event.target.value); setOffset(0); }}/>}</Field>
        {listError ? <div role="alert" className="admin-error"><p>{listError}</p><Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Réessayer la recherche</Button></div> : listLoading ? <Loading label="Recherche des sessions…"/> : !page?.items.length ? <EmptyState title="Aucune session trouvée" description={query ? 'Essayez un autre nom ou effacez votre recherche.' : `Aucune ${rehearsal ? 'répétition' : 'session réelle'} n’est disponible pour le moment.`}/> : <fieldset className="comparison-options"><legend className="comparison-sr-only">Sessions disponibles</legend>{page.items.map(session => {
          const checked = selected.some(item => item.id === session.id);
          return <label key={session.id} className="comparison-option" data-selected={checked || undefined}><input type="checkbox" checked={checked} disabled={!checked && selected.length === 4} onChange={() => choose(checked ? selected.filter(item => item.id !== session.id) : [...selected, session])}/><span><strong>{session.title}</strong><small>Créée le {date(session.createdAt)} · {status[session.status]}</small></span></label>;
        })}</fieldset>}
        <nav className="conference-pagination" aria-label="Pagination des sessions à comparer"><span>{page ? page.total ? `${offset + 1}–${Math.min(offset + limit, page.total)} sur ${page.total}` : 'Aucun résultat' : listError ? 'Recherche indisponible' : 'Chargement…'}</span><div className="admin-actions"><Button variant="secondary" size="sm" disabled={listLoading || offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>Précédentes</Button><Button variant="secondary" size="sm" disabled={listLoading || !page || offset + limit >= page.total} onClick={() => setOffset(offset + limit)}>Suivantes</Button></div></nav>
      </div>
      <div className="comparison-selection"><h3>Votre sélection <span>{selected.length}/4</span></h3><p>La session en position 1 définit la référence.</p>{selected.length === 0 ? <p className="comparison-selection-empty">Cochez les sessions dans la liste pour commencer.</p> : <ol>{selected.map((session, index) => <li key={session.id}><div className="comparison-selected-title"><span className="comparison-position">{index + 1}</span><div><strong>{session.title}</strong><small>{index === 0 ? 'Référence · ' : ''}{date(session.createdAt)}</small></div><Button variant="ghost" size="icon" aria-label={`Retirer ${session.title} de la comparaison`} onClick={() => choose(selected.filter(item => item.id !== session.id))}><X size={16} aria-hidden/></Button></div>{index > 0 && <Button variant="ghost" size="sm" onClick={() => choose([session, ...selected.filter(item => item.id !== session.id)])} aria-label={`Utiliser comme référence : ${session.title}`}><ArrowUp size={14} aria-hidden/>Utiliser comme référence</Button>}</li>)}</ol>}
        <Button onClick={compare} loading={busy} disabled={selected.length < 2}>{busy ? 'Comparaison en cours…' : 'Comparer la sélection'}</Button><p className="admin-hint">{selected.length < 2 ? 'Sélectionnez au moins deux sessions.' : 'Le calcul commence uniquement quand vous cliquez sur Comparer.'}</p>
      </div>
    </div>
    {busy && <p className="comparison-update" role="status">Actualisation en cours. {snapshot ? 'La comparaison précédente reste affichée ; son export est suspendu.' : 'Les résultats apparaîtront ici.'}</p>}
    {error && <div role="alert" className="admin-error comparison-error"><p>{error} {snapshot && 'La comparaison précédente est conservée. Son export est suspendu.'}</p><Button variant="secondary" onClick={compare} disabled={selected.length < 2 || busy}>Réessayer la comparaison</Button></div>}
    {snapshot ? <section className="conference-stack" aria-labelledby="comparison-results-title"><div className="comparison-result-heading"><div><h2 id="comparison-results-title">Comparaison affichée</h2><p>Calculée le {date(snapshot.generatedAt)} (Paris) · {snapshot.sessions[0].rehearsal ? 'Répétitions' : 'Sessions réelles'}</p></div><div className="admin-actions"><Button variant="secondary" disabled={busy || selected.length < 2} onClick={compare}><RefreshCw size={16} aria-hidden/>Actualiser</Button><Button variant="secondary" disabled={!exportable} onClick={download}><Download size={16} aria-hidden/>Exporter la comparaison CSV</Button></div></div>{changed && <p className="comparison-update" role="status">Votre sélection a changé. Les résultats ci-dessous concernent encore les sessions nommées dans la comparaison affichée. Cliquez sur Comparer pour les remplacer.</p>}{exportError && <p role="alert" className="admin-error">{exportError}</p>}<Results data={snapshot}/><p className="admin-hint">L’export reprend exactement les chiffres et les valeurs masquées de cette comparaison. Actualisez pour inclure d’éventuelles nouvelles réponses.</p></section> : !busy && !error && <div className="comparison-initial"><h3>Une comparaison, quand vous êtes prête</h3><p>Les questions communes, les effectifs et les écarts apparaîtront ici après votre sélection.</p></div>}
  </section>;
}
