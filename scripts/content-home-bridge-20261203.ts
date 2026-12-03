/** Explicit operator action only; never imported by install, build or application startup. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { eq, sql } from '../apps/web/node_modules/drizzle-orm/index.js';
import type { Home } from '../apps/web/src/lib/cms/types';
import { closeDatabase, getDb } from '../apps/web/src/server/db';
import { user } from '../apps/web/src/server/db/auth-schema';
import { documents } from '../apps/web/src/server/db/schema';
import { ContentError, parseContent, type EditorialActor } from '../apps/web/src/server/content/models';
import { revisePublishedStructure } from '../apps/web/src/server/content/repository';
import { stableContentId } from '../apps/web/src/server/content/seed-plan';

// Frozen copy approved by Sara for this dated operation, independent of future demo changes.
export const homeBridge20261203 = Object.freeze({
  title: "Le pont : des rituels d'espaces de parole",
  text: "Pour que les outils deviennent des habitudes d'équipe, nous installons avec vous des temps réguliers où l'on peut dire ce qui se vit au travail : un temps d'échange en réunion, une analyse des pratiques, un espace de régulation. Ce qui se dit y est entendu, et ce qui relève de l'organisation remonte à la direction.",
  quote: 'On commence par les outils, puis on installe les rituels.',
});

export function planHomeBridge20261203(input: Record<string, unknown>) {
  parseContent('home', input);
  const content = structuredClone(input);
  const journey = content.journey as Home['journey'];
  if (!journey || journey.cards.length !== 3) throw new Error('L’accueil doit déjà contenir son chemin en trois étapes.');
  if (journey.bridge !== undefined && !isDeepStrictEqual(journey.bridge, homeBridge20261203)) {
    throw new Error('Un pont différent existe déjà : conserver cette modification éditoriale et relire le contenu avant toute action.');
  }
  const changed = journey.bridge === undefined;
  content.journey = { ...journey, bridge: { ...homeBridge20261203 } };
  parseContent('home', content);
  return { content, changed };
}

export interface HomeBridgeOperationOptions {
  apply: boolean;
  expectedDatabase: string;
  operatorEmail: string;
  expectedVersion: number;
}

export async function updateHomeBridge(options: HomeBridgeOperationOptions) {
  if (!options.expectedDatabase?.trim() || options.operatorEmail?.trim().toLowerCase() !== 'paul.berdo@hotmail.com' || !Number.isSafeInteger(options.expectedVersion) || options.expectedVersion < 0 || typeof options.apply !== 'boolean') {
    throw new Error('Indiquer la base attendue, l’e-mail de Paul, la version relue de l’accueil et le mode explicite.');
  }
  return getDb().transaction(async tx => {
    const database = await tx.execute(sql`select current_database() as database`);
    if (database.rows[0]?.database !== options.expectedDatabase) throw new Error('La base connectée diffère de la destination indiquée.');
    const [operator] = await tx.select().from(user).where(eq(user.email, options.operatorEmail.trim().toLowerCase())).for('share');
    if (!operator || operator.email.toLowerCase() !== 'paul.berdo@hotmail.com' || operator.role !== 'administrator' || operator.disabled || !operator.emailVerified) {
      throw new Error('Le compte personnel de Paul doit être administrateur, actif et vérifié.');
    }
    const id = stableContentId('home', 'home');
    const [home] = await tx.select().from(documents).where(eq(documents.id, id)).for('update');
    if (!home || home.kind !== 'home') throw new Error('L’accueil attendu est introuvable.');
    if (home.version !== options.expectedVersion) throw new ContentError(409, 'VERSION_CONFLICT', 'L’accueil a changé depuis sa relecture. Refaire le plan avant toute écriture.');
    const actor: EditorialActor = { id: operator.id, name: operator.name, role: 'administrator' };
    // Both revisions are transformed separately, keeping private edits and all three cards.
    return revisePublishedStructure(tx, {
      id, kind: 'home', actor, apply: options.apply,
      edit: current => planHomeBridge20261203(current).content,
    });
  });
}

async function main() {
  const flags = process.argv.slice(2);
  if (flags.length !== 1 || !['--dry-run', '--apply'].includes(flags[0]!)) throw new Error('Indiquer uniquement --dry-run ou --apply.');
  const version = process.env.CALAS_EXPECTED_HOME_VERSION;
  const result = await updateHomeBridge({
    apply: flags[0] === '--apply',
    expectedDatabase: process.env.CALAS_TARGET_DATABASE ?? '',
    operatorEmail: process.env.CALAS_OPERATOR_EMAIL ?? '',
    expectedVersion: version && /^\d+$/.test(version) ? Number(version) : Number.NaN,
  });
  console.log(JSON.stringify({ operation: 'home-bridge-20261203', mode: flags[0], result }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error && !('code' in error || 'query' in error || 'parameters' in error) ? error.message : 'Opération interrompue ; aucune modification de cette transaction n’a été conservée.');
    process.exitCode = 1;
  }).finally(closeDatabase);
}
