/** Shared contract for private presentations and public conference participation. */
export interface ConferenceOption { id: string; label: string; exclusive?: boolean }
export interface ConferenceQuestion { id: string; title: string; type: 'single' | 'multiple'; options: ConferenceOption[]; explanation?: string }
interface ConferenceSlideBase { id: string; title: string; notes: string }
export type ConferenceSlide = ConferenceSlideBase & (
  | {kind:'title'|'text'|'participation';body:string}
  | {kind:'image';assetId:string;alt:string}
  | {kind:'pdf';assetId:string;page:number}
  | {kind:'question';questionId:string}
);
export interface ConferenceInput { title: string; description: string; questions: ConferenceQuestion[]; slides?: ConferenceSlide[] }
export interface ConferenceTemplate extends ConferenceInput { slides: ConferenceSlide[]; id: string; version: number; archived: boolean; createdAt: string; updatedAt: string }
export type ConferenceStatus = 'waiting' | 'open' | 'closed' | 'ended';
export interface ConferenceSession {
  id: string; templateId: string; title: string; code: string; rehearsal: boolean;
  version: number; status: ConferenceStatus; activeQuestionId: string | null;
  resultsVisible: boolean; questions: ConferenceQuestion[]; slides: ConferenceSlide[];
  activeSlideId: string | null; revealedQuestionIds: string[]; createdAt: string; expiresAt: string;
}
export interface ConferenceResult {
  questionId: string; responses: number; suppressed: boolean;
  options: Array<{ id: string; label: string; count: number | null; percentage: number | null }>;
}
export interface ConferenceDetail { session: ConferenceSession; results: ConferenceResult[]; generatedAt: string }
export interface ConferenceComparisonSession {
  id: string; title: string; createdAt: string; rehearsal: boolean; status: ConferenceStatus;
  archived: boolean;
}
export interface ConferenceComparisonCell {
  sessionId: string; questionId: string; responses: number; suppressed: boolean;
  options: Array<{ count: number | null; percentage: number | null; deltaPoints: number | null }>;
}
export interface ConferenceComparisonQuestion {
  key: string; title: string; type: ConferenceQuestion['type'];
  options: Array<{ label: string; exclusive: boolean }>;
  cells: ConferenceComparisonCell[];
}
export interface ConferenceComparisonExcluded {
  key: string; title: string; type: ConferenceQuestion['type'];
  reason: 'ambiguous' | 'not_common'; message: string; sessionIds: string[];
}
export interface ConferenceComparison {
  sessions: ConferenceComparisonSession[]; referenceSessionId: string; generatedAt: string;
  questions: ConferenceComparisonQuestion[]; excluded: ConferenceComparisonExcluded[];
  /** CSV of this exact snapshot, so a browser export cannot silently refresh live results. */
  csv: string;
}
export interface ConferenceList<T> { items: T[]; total: number; offset: number; limit: number }
export interface ConferencePublicState {
  title: string; rehearsal: boolean; status: ConferenceStatus; expiresAt: string; version: number;
  question: Omit<ConferenceQuestion,'explanation'> | null; selection: string[] | null; joined: boolean;
  result: ConferenceResult | null; explanation: string | null;
}
export type ConferenceCommand = 'open' | 'close' | 'reveal' | 'hide' | 'end' | 'navigate';
export const CONFERENCE_POLL_MS = 2500;
export const CONFERENCE_MIN_RESULTS = 5;
// Covers all 80 slides and 30 questions at their text limits, including JSON escapes.
export const CONFERENCE_DOCUMENT_MAX_BYTES = 8_000_000;

/** Explicitly selected by an editor; never seeded or published during installation. */
export function stressConferencePreset(): ConferenceInput {
  const q = (title: string, type: ConferenceQuestion['type'], labels: string[], exclusive?: number): ConferenceQuestion => ({
    id: crypto.randomUUID(), title, type,
    options: labels.map((label, index) => ({ id: crypto.randomUUID(), label, ...(index === exclusive ? { exclusive: true } : {}) })),
  });
  const title = 'Stress et émotions au travail';
  const questions = [
      q('Lesquels de ces signaux de stress reconnaissez-vous chez vous ces derniers mois ?', 'multiple', ['Le corps', 'Les émotions', 'Les pensées', 'Les comportements', 'Aucun'], 4),
      q('Quel besoin est le plus touché dans votre travail en ce moment ?', 'single', ['Exister (être reconnu, bien faire mon travail)', 'Appartenir (ma place, le soutien, l’équité, la sécurité)', 'Grandir (marges de manœuvre, apprendre, le sens)', 'Aucun en ce moment']),
      q('Derrière votre stress, sauriez-vous dire quelle émotion il y avait ?', 'single', ['Oui, facilement', 'À peu près', 'Pas vraiment']),
      q('Dans votre équipe, quand quelque chose coince, où peut-on en parler ?', 'multiple', ['En réunion d’équipe', 'Avec mon manager', 'Avec un collègue', 'Avec un représentant du personnel', 'Nulle part'], 4),
      q('Avec ce que vous savez maintenant, votre stress au travail est…', 'single', ['Ponctuel, il retombe', 'En train de s’installer', 'Installé depuis plusieurs mois', 'Je ne me sens pas stressé']),
  ];
  return {
    title, description: 'Support de départ avec cinq questions pour échanger sur le stress et les émotions au travail.',
    questions,
    slides: [
      {id:crypto.randomUUID(),kind:'title',title,body:'Conférence interactive',notes:''},
      {id:crypto.randomUUID(),kind:'participation',title:'Participer à la conférence',body:'Scannez le QR code affiché à l’écran ou ouvrez le lien partagé dans la conversation.\n\nRejoignez la session, puis répondez lorsque le vote est ouvert. Aucun compte n’est nécessaire.\n\nLes résultats s’affichent lorsque les intervenantes les révèlent.',notes:''},
      ...questions.map((question,index):ConferenceSlide=>({id:crypto.randomUUID(),kind:'question',title:`Question ${index+1}`,questionId:question.id,notes:''})),
      {id:crypto.randomUUID(),kind:'text',title:'Merci pour votre participation',body:'Prenons un temps pour échanger sur vos questions et vos retours.',notes:''},
    ],
  };
}
