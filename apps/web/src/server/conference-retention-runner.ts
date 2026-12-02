import { closeDatabase } from './db';
import { archiveExpiredConferenceResponses } from './conferences/service';

type Timer = ReturnType<typeof setTimeout>;
/** Explicit maintenance switch; no DB access, migration or deletion on import/startup. */
export function createConferenceRetentionRunner(options: {
  enabled: boolean; run: () => Promise<unknown>; close: () => Promise<void>;
  schedule?: (callback: () => void, delay: number) => Timer;
  clear?: (timer: Timer) => void; failure?: () => void;
}) {
  const schedule = options.schedule ?? ((callback, delay) => { const timer = setTimeout(callback, delay); timer.unref(); return timer; });
  let stopped = false, timer: Timer | undefined, active: Promise<void> | undefined, closing: Promise<void> | undefined;
  const next = (delay: number) => { if (!stopped) timer = schedule(tick, delay); };
  function tick() {
    timer = undefined;
    if (stopped || active) return;
    active = (async () => {
      await Promise.resolve();
      try { await options.run(); } catch { options.failure?.(); }
      finally { active = undefined; next(3_600_000); }
    })();
  }
  if (options.enabled) next(60_000);
  return { enabled: options.enabled, stop() {
    if (closing) return closing;
    stopped = true;
    if (timer) { (options.clear ?? clearTimeout)(timer); timer = undefined; }
    closing = (async () => { await active; if (options.enabled) await options.close(); })();
    return closing;
  } };
}

export function startConferenceRetentionRunner() {
  return createConferenceRetentionRunner({
    enabled: process.env.CONFERENCE_RETENTION_ENABLED === 'true',
    run: archiveExpiredConferenceResponses, close: closeDatabase,
    failure: () => console.error('Calas : la maintenance des réponses de conférence est momentanément indisponible. Nouvelle tentative au prochain passage.'),
  });
}
