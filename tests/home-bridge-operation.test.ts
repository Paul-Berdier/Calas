import assert from 'node:assert/strict';
import test from 'node:test';
import { demoContent } from '../apps/web/src/lib/cms/demo';
import { homeSchema } from '../apps/web/src/server/content/models';
import { prepareSeedPlan } from '../apps/web/src/server/content/seed-plan';
import { homeBridge20261203, planHomeBridge20261203, updateHomeBridge } from '../scripts/content-home-bridge-20261203';

function fixture() {
  const home = homeSchema.parse(prepareSeedPlan(demoContent).entries.find(entry => entry.kind === 'home')!.content);
  delete home.journey!.bridge;
  return home;
}

test('le plan daté ne modifie que le pont et conserve la phrase provisoire de la carte 2', () => {
  const home = fixture();
  home.title = 'Un titre édité par Sara';
  home.journey!.cards[1]!.text += ' Une phrase provisoire sur les rituels.';
  const snapshot = structuredClone(home);
  const result = planHomeBridge20261203(home);
  assert.equal(result.changed, true);
  assert.deepEqual(result.content, { ...snapshot, journey: { ...snapshot.journey, bridge: homeBridge20261203 } });
  assert.deepEqual(home, snapshot);
  const repeat = planHomeBridge20261203(result.content);
  assert.equal(repeat.changed, false);
  assert.deepEqual(repeat.content, result.content);
});

test('le plan refuse un pont déjà édité ou un accueil sans trois étapes', () => {
  const home = fixture();
  home.journey!.bridge = { ...homeBridge20261203, title: 'Un autre choix de Sara' };
  const snapshot = structuredClone(home);
  assert.throws(() => planHomeBridge20261203(home), /pont différent/);
  assert.deepEqual(home, snapshot);
  const historical = fixture();
  delete historical.journey;
  assert.throws(() => planHomeBridge20261203(historical), /trois étapes/);
});

test('les paramètres opérateur manquants sont refusés avant tout accès à la base', async () => {
  const complete = { apply: false, expectedDatabase: 'recette', operatorEmail: 'paul.berdo@hotmail.com', expectedVersion: 17 };
  for (const options of [
    { ...complete, expectedDatabase: '' },
    { ...complete, operatorEmail: '' },
    { ...complete, operatorEmail: 'autre@example.test' },
    { ...complete, expectedVersion: Number.NaN },
    { ...complete, expectedVersion: -1 },
    { ...complete, expectedVersion: 1.5 },
  ]) await assert.rejects(updateHomeBridge(options), /Indiquer la base/);
});
