import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { availableAgentTools, callAgentTool } from '../apps/web/src/server/agent/tools';
import { agentScopes, createAgentToken, createAgentTokenSchema, requireAgentAccess, revokeAgentToken, type AgentAccess, type AgentScope } from '../apps/web/src/server/agent/access';
import { beginOAuthAuthorization, decideOAuthRequest, decisionSchema, exchangeOAuthToken, mcpResource, oauthMetadata, readOAuthRequest, registerOAuthClient, requireOAuthAccess, resourceMetadata, revokeOAuthConnection } from '../apps/web/src/server/agent/oauth';
import { permissions } from '../apps/web/src/admin/integration-permissions';
import type { Actor } from '../apps/web/src/server/auth/permissions';
import type { ConferenceComparison, ConferenceDetail, ConferenceInput, ConferenceList, ConferenceSession, ConferenceTemplate } from '../apps/web/src/lib/conferences';
import { closeDatabase, getDb, getPool } from '../apps/web/src/server/db';
import { newParticipantToken, recordConferenceVote } from '../apps/web/src/server/conferences/service';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(resolve(root, 'apps/web/package.json'));
const { Pool } = require('pg');
const { migrate } = await import(pathToFileURL(require.resolve('drizzle-orm/node-postgres/migrator')).href);
try { loadEnvFile(resolve(root, 'apps/web/.env')); } catch { /* The runner may supply a local environment. */ }
const editor: Actor = { id: randomUUID(), name: 'Éditrice MCP de recette', email: 'conference-editor@example.test', role: 'editor' };
const admin: Actor = { id: randomUUID(), name: 'Admin MCP de recette', email: 'conference-admin@example.test', role: 'administrator' };
const readNames = ['calas_conference_templates', 'calas_get_conference_template', 'calas_conference_sessions', 'calas_get_conference_session', 'calas_compare_conference_sessions'];
const writeNames = ['calas_create_conference_template', 'calas_update_conference_template', 'calas_create_conference_session', 'calas_control_conference_session', 'calas_rename_conference_session', 'calas_delete_conference_tests'];
const legacyScopes = agentScopes.filter(scope => scope !== 'conferences');
const read: AgentAccess = { actor: editor, tokenId: randomUUID(), scopes: ['read'] };
const edit: AgentAccess = { ...read, scopes: ['read', 'conferences'] };
const fixture = (): ConferenceInput => ({ title: 'Conférence technique MCP', description: 'Données fictives, aucune invitation ni aucun envoi.', questions: [{ id: randomUUID(), title: 'Quel repère préférez-vous ?', type: 'single', options: [{ id: randomUUID(), label: 'Le cercle' }, { id: randomUUID(), label: 'Le carré' }] }] });

test('conference MCP descriptors require a new explicit scope on both transports; legacy permissions never gain mutations', async () => {
  let executed = 0;
  for (const actor of [editor, admin]) for (const transport of [undefined, 'oauth'] as const) {
    const old: AgentAccess = { actor, transport, tokenId: randomUUID(), scopes: legacyScopes.filter(scope => scope !== 'users' || actor.role === 'administrator') };
    const current: AgentAccess = { ...old, scopes: [...old.scopes, 'conferences'] };
    const oldTools = availableAgentTools(old), currentTools = availableAgentTools(current);
    for (const name of readNames) {
      const tool = oldTools.find(value => value.name === name); assert(tool);
      assert.equal(tool.annotations.readOnlyHint, true); assert.equal(tool.annotations.openWorldHint, false);
      assert.deepEqual(tool._meta.securitySchemes, [{ type: 'oauth2', scopes: ['read'] }]);
    }
    for (const name of writeNames) {
      assert(!oldTools.some(value => value.name === name));
      await assert.rejects(() => callAgentTool(old, name, {}, async () => { executed++; }), { status: 403, code: 'AGENT_SCOPE' });
      const tool = currentTools.find(value => value.name === name); assert(tool); assert.equal(tool.annotations.readOnlyHint, false);
      assert.deepEqual(tool._meta.securitySchemes, [{ type: 'oauth2', scopes: ['read', 'conferences'] }]);
    }
    for (const name of ['calas_create_conference_session', 'calas_control_conference_session']) assert.equal(currentTools.find(value => value.name === name)?.annotations.openWorldHint, true);
    assert(!currentTools.some(value => /conference.*(?:vote|join)/.test(value.name)));
    assert(currentTools.length <= 50, 'The local bridge has a bounded catalogue.');
    assert.doesNotThrow(() => JSON.stringify(currentTools));
  }
  assert.equal(executed, 0);
});

test('conference consent and personal token schemas expose seven bounded scopes without widening stored grants', () => {
  assert.equal(agentScopes.length, 7);
  assert.deepEqual(permissions.map(item => item.scope).sort(), [...agentScopes].sort());
  assert.deepEqual(oauthMetadata().scopes_supported, agentScopes); assert.deepEqual(resourceMetadata().scopes_supported, agentScopes);
  assert(createAgentTokenSchema.safeParse({ name: 'Gestion explicite', scopes: [...agentScopes] }).success);
  assert(decisionSchema.safeParse({ approve: true, scopes: [...agentScopes] }).success);
  assert.deepEqual(createAgentTokenSchema.parse({ name: 'Ancien accès', scopes: ['read', 'draft', 'publish'] }).scopes, ['read', 'draft', 'publish']);
  for (const scopes of [[], ['conferences'], [...agentScopes, 'read'], ['read', 'unknown'], ['read', 'conferences', 'conferences']]) assert(!createAgentTokenSchema.safeParse({ name: 'Invalide', scopes }).success);
});

test('conference tools validate confirmations, versions, bounded payloads and controls before execution', async () => {
  const input = fixture(), id = randomUUID(), questionId = input.questions[0].id;
  const oversized = { ...input, slides: Array.from({length:80},()=>({id:randomUUID(),kind:'text',title:'Texte',notes:'界'.repeat(4000),body:'界'.repeat(6000)})) };
  let executions = 0;
  const rejected: Array<[string, unknown]> = [
    ['calas_create_conference_session', { templateId: id, title: 'Répétition', rehearsal: true, version: 0 }],
    ['calas_create_conference_session', { templateId: id, title: 'Répétition', rehearsal: true, version: 0, confirmation: false }],
    ['calas_create_conference_session', { templateId: id, title: 'Mode absent', version: 0, confirmation: true }],
    ['calas_create_conference_session', { templateId: id, title: 'Version absente', rehearsal: false, confirmation: true }],
    ['calas_update_conference_template', { id, changes: { ...input, version: 0, archived: true } }],
    ['calas_update_conference_template', { id, changes: { ...input, version: 0, archived: false } }],
    ['calas_update_conference_template', { id, changes: { ...input, version: 0, archived: true }, confirmation: false }],
    ['calas_control_conference_session', { id, version: 0, action: 'open', questionId }],
    ['calas_control_conference_session', { id, version: 0, action: 'open', confirmation: true }],
    ['calas_control_conference_session', { id, version: 0, action: 'close', questionId, confirmation: true }],
    ['calas_control_conference_session', { id, version: 0, action: 'end', confirmation: true, optionIds: [randomUUID()] }],
    ['calas_control_conference_session', { id, action: 'reveal', confirmation: true }],
    ['calas_control_conference_session', { id, version:0, action: 'navigate', confirmation: true }],
    ['calas_control_conference_session', { id, version:0, action: 'open', questionId, slideId:randomUUID(), confirmation: true }],
    ['calas_create_conference_template', { ...input, questions: [input.questions[0], input.questions[0]] }],
    ['calas_create_conference_template', { ...input, title: 'x'.repeat(181) }],
    ['calas_create_conference_template', oversized],
    ['calas_update_conference_template', { id, changes: { ...oversized, version: 0 } }],
    ['calas_conference_templates', { limit: 11 }],
    ['calas_conference_sessions', { rehearsal: 'false' }],
    ['calas_rename_conference_session', { id, version: 0, title: 'Nom sans confirmation' }],
    ['calas_rename_conference_session', { id, version: 0, title: '  ', confirmation: true }],
    ['calas_delete_conference_tests', { items: [{ id, version: 0 }] }],
    ['calas_delete_conference_tests', { items: [], confirmation: true }],
    ['calas_delete_conference_tests', { items: [{ id, version: 0 }, { id: id.toUpperCase(), version: 0 }], confirmation: true }],
    ['calas_delete_conference_tests', { items: [{ id, version: 0 }], confirmation: true, rehearsal: false }],
    ['calas_compare_conference_sessions', { sessionIds: [id] }],
    ['calas_compare_conference_sessions', { sessionIds: [id, id] }],
    ['calas_compare_conference_sessions', { sessionIds: [id, id.toUpperCase()] }],
    ['calas_compare_conference_sessions', { sessionIds: Array.from({ length: 5 }, () => randomUUID()) }],
  ];
  for (const [name, args] of rejected) await assert.rejects(() => callAgentTool(edit, name, args, async () => { executions++; }), { status: 422 });
  await assert.rejects(()=>callAgentTool(edit,'calas_create_conference_template',oversized),error=>error instanceof Error&&error.message.includes('Administration → Conférences'));
  assert.equal(executions, 0);
  const valid: Array<[string, unknown]> = [
    ['calas_create_conference_template', input],
    ['calas_rename_conference_session', { id, version: 0, title: 'Répétition Sara — décembre', confirmation: true }],
    ['calas_delete_conference_tests', { items: [{ id, version: 0 }], confirmation: true }],
    ['calas_create_conference_template', {...input,slides:[{id:randomUUID(),kind:'participation',title:'Participer à la conférence',body:'Rejoignez la session.',notes:'Consigne privée'}]}],
    ['calas_update_conference_template', { id, changes: { ...input, version: 0 } }],
    ['calas_update_conference_template', { id, changes: { ...input, version: 1, archived: true }, confirmation: true }],
    ['calas_create_conference_session', { templateId: id, title: 'Répétition', rehearsal: true, version: 0, confirmation: true }],
    ['calas_create_conference_session', { templateId: id, title: 'Session réelle', rehearsal: false, version: 0, confirmation: true }],
    ['calas_control_conference_session', { id, version: 0, action: 'open', questionId, confirmation: true }],
    ...['close', 'reveal', 'hide', 'end'].map(action => ['calas_control_conference_session', { id, version: 1, action, confirmation: true }] as [string, unknown]),
    ['calas_compare_conference_sessions', { sessionIds: [id, randomUUID()] }],
  ];
  const stop = new Error('Pre-execution journal unavailable, no database access.');
  for (const [name, args] of valid) await assert.rejects(() => callAgentTool(edit, name, args, async () => { executions++; throw stop; }), error => error === stop);
  assert.equal(executions, valid.length);
});

test('conference MCP uses local PostgreSQL, actual personal/OAuth grants and the same versioned services without SMTP', { skip: process.env.RUN_CONFERENCE_INTEGRATION !== '1', timeout: 120_000 }, async suite => {
  const source = new URL(process.env.DATABASE_URL!); assert(['127.0.0.1', 'localhost', 'postgres'].includes(source.hostname));
  const name = 'calas_conference_mcp_' + randomUUID().replaceAll('-', '');
  const control = new Pool({ connectionString: source.href, max: 1 }); await control.query(`CREATE DATABASE "${name}"`);
  const isolated = new URL(source); isolated.pathname = '/' + name;
  const keys = ['DATABASE_URL', 'SITE_ENV', 'SITE_URL', 'BETTER_AUTH_SECRET', 'CONFERENCE_RETENTION_ENABLED', 'OUTREACH_MAIL_TRANSPORT'];
  const before = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  let baselineFolder: string | undefined;
  Object.assign(process.env, { DATABASE_URL: isolated.href, SITE_ENV: 'test', SITE_URL: 'http://localhost:4321', BETTER_AUTH_SECRET: 'conference-mcp-isolated-secret-'.repeat(3), CONFERENCE_RETENTION_ENABLED: 'true', OUTREACH_MAIL_TRANSPORT: 'simulation' });
  try {
    // Reconstruct the previously deployed migration set; no historical SQL is edited.
    await mkdir(resolve(root, '.cache'), { recursive: true });
    baselineFolder = await mkdtemp(resolve(root, '.cache/conference-mcp-migrations-'));
    await mkdir(resolve(baselineFolder, 'meta'));
    const journal = JSON.parse(await readFile(resolve(root, 'drizzle/meta/_journal.json'), 'utf8'));
    const baselineEntries = journal.entries.filter((entry: { idx: number }) => entry.idx <= 8);
    for (const entry of baselineEntries) await copyFile(resolve(root, `drizzle/${entry.tag}.sql`), resolve(baselineFolder, `${entry.tag}.sql`));
    await writeFile(resolve(baselineFolder, 'meta/_journal.json'), JSON.stringify({ ...journal, entries: baselineEntries }));
    await migrate(getDb(), { migrationsFolder: baselineFolder });
    for (const actor of [editor, admin]) {
      await getPool().query('INSERT INTO auth_user(id,name,email,email_verified,role,two_factor_enabled) VALUES($1,$2,$3,true,$4,true)', [actor.id, actor.name, actor.email, actor.role]);
      await getPool().query("INSERT INTO auth_session(id,user_id,token,expires_at,mfa_verified) VALUES($1,$2,$1,now()+interval '8 hours',true)", ['session-' + actor.id, actor.id]);
    }
    const client = await registerOAuthClient({ client_name: 'Conférences MCP isolées', redirect_uris: ['https://client.example/callback'] });
    async function issue(actor: Actor, transport: 'local' | 'oauth', scopes: AgentScope[]) {
      const sessionId = 'session-' + actor.id;
      if (transport === 'local') {
        const issued = await createAgentToken(actor, sessionId, { name: 'Recette conférences', scopes });
        return { access: () => requireAgentAccess(new Request('http://localhost:4321/api/agent/tools/', { headers: { authorization: 'Bearer ' + issued.token } })), revoke: () => revokeAgentToken(actor, issued.item.id), refresh: async () => scopes.join(' ') };
      }
      const verifier = randomBytes(32).toString('base64url'), challenge = createHash('sha256').update(verifier).digest('base64url');
      const pending = await beginOAuthAuthorization(new URLSearchParams({ client_id: client.client_id, redirect_uri: client.redirect_uris[0], response_type: 'code', code_challenge_method: 'S256', code_challenge: challenge, state: randomUUID(), resource: mcpResource(), scope: scopes.join(' ') }));
      const consent = await readOAuthRequest(pending.requestId, actor, sessionId); assert.deepEqual(consent.allowedScopes, scopes);
      const redirect = new URL((await decideOAuthRequest(pending.requestId, actor, sessionId, decisionSchema.parse({ approve: true, scopes }))).redirectUrl);
      let tokens = await exchangeOAuthToken(new URLSearchParams({ grant_type: 'authorization_code', client_id: client.client_id, redirect_uri: client.redirect_uris[0], code: redirect.searchParams.get('code')!, code_verifier: verifier, resource: mcpResource() }));
      const access = () => requireOAuthAccess(new Request(mcpResource(), { headers: { authorization: 'Bearer ' + tokens.access_token } }));
      const grantId = (await access()).tokenId;
      return { access, revoke: () => revokeOAuthConnection(actor, grantId), refresh: async () => { tokens = await exchangeOAuthToken(new URLSearchParams({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: tokens.refresh_token, resource: mcpResource() })); return tokens.scope; } };
    }
    await suite.test('migration 0009 preserves existing tokens/grants byte-for-byte; refresh never adds conference management', async () => {
      const oldGrants = await Promise.all((['local', 'oauth'] as const).map(transport => issue(editor, transport, ['read', 'draft', 'publish'])));
      const beforeTokens = (await getPool().query('SELECT * FROM agent_tokens ORDER BY id')).rows;
      const beforeGrants = (await getPool().query('SELECT * FROM oauth_grants ORDER BY id')).rows;
      assert.equal(beforeTokens.length, 1); assert.equal(beforeGrants.length, 1);
      await assert.rejects(() => createAgentToken(editor, 'session-' + editor.id, { name: 'Scope pas encore migré', scopes: ['read', 'conferences'] }), (error: unknown) => (error as { cause?: { constraint?: string } }).cause?.constraint === 'agent_tokens_scopes');
      await migrate(getDb(), { migrationsFolder: resolve(root, 'drizzle') });
      assert.deepEqual((await getPool().query('SELECT * FROM agent_tokens ORDER BY id')).rows, beforeTokens);
      assert.deepEqual((await getPool().query('SELECT * FROM oauth_grants ORDER BY id')).rows, beforeGrants);
      for (const table of ['agent_tokens', 'oauth_grants']) {
        await assert.rejects(() => getPool().query(`UPDATE ${table} SET scopes=ARRAY['read','invented_scope']`), { code: '23514' });
        await assert.rejects(() => getPool().query(`UPDATE ${table} SET scopes=ARRAY['conferences']`), { code: '23514' });
      }
      for (const old of oldGrants) {
        const access = await old.access(); assert.deepEqual(access.scopes, ['read', 'draft', 'publish']);
        for (const tool of writeNames) await assert.rejects(() => callAgentTool(access, tool, {}), { status: 403 });
        assert.equal(await old.refresh(), 'read draft publish'); assert(!(await old.access()).scopes.includes('conferences'));
        await old.revoke(); await assert.rejects(() => old.access(), { status: 401 });
      }
    });
    for (const actor of [editor, admin]) for (const transport of ['local', 'oauth'] as const) await suite.test(`${actor.role} / ${transport}: prepare, pilot, compare, archive, revoke`, async () => {
      const scopes = actor.role === 'administrator' ? [...agentScopes] : agentScopes.filter(scope => scope !== 'users');
      const grant = await issue(actor, transport, scopes);
      const call = async (name: string, args: unknown) => callAgentTool(await grant.access(), name, args);
      const input = fixture();
      const template = await call('calas_create_conference_template', input) as ConferenceTemplate;
      const page = await call('calas_conference_templates', { q: input.title, limit: 10 }) as ConferenceList<{id:string;questionCount:number;slideCount:number}>;
      const summary=page.items.find(value=>value.id===template.id)!;assert.equal(summary.questionCount,input.questions.length);assert.equal(summary.slideCount,0);assert(!('questions' in summary));assert(!('slides' in summary));
      const complete=await call('calas_get_conference_template',{id:template.id}) as ConferenceTemplate;assert.deepEqual(complete.questions,input.questions);assert.deepEqual(complete.slides,[]);
      const changed = { ...input, description: 'Description corrigée, questions inchangées.' };
      const updated = await call('calas_update_conference_template', { id: template.id, changes: { ...changed, version: template.version } }) as ConferenceTemplate;
      assert.equal(updated.version, 1);
      await assert.rejects(() => call('calas_update_conference_template', { id: template.id, changes: { ...changed, version: 0 } }), { status: 409 });
      await assert.rejects(() => call('calas_create_conference_session', { templateId: template.id, title: 'Version obsolète', rehearsal: true, version: 0, confirmation: true }), { status: 409 });
      const sessions: ConferenceSession[] = [];
      for (const rehearsal of [true, true, false]) {
        const session = await call('calas_create_conference_session', { templateId: template.id, title: rehearsal ? 'Répétition technique' : 'Session réelle de recette isolée', rehearsal, version: 1, confirmation: true }) as ConferenceSession & { modeLabel: string; links: Record<string, string> };
        sessions.push(session); assert.equal(session.rehearsal, rehearsal); assert.equal(session.status, 'waiting');
        assert.equal(session.modeLabel, rehearsal ? 'Répétition' : 'Session réelle');
        assert.equal(session.links.participation, '/participer/' + session.code + '/');
        assert(!JSON.stringify(session).includes('password'));
        const question = session.questions[0];
        await call('calas_control_conference_session', { id: session.id, version: 0, action: 'open', questionId: question.id, confirmation: true });
        await assert.rejects(() => call('calas_control_conference_session', { id: session.id, version: 0, action: 'close', confirmation: true }), { status: 409 });
        // Fixture vote is written directly by the test. No MCP operation can join or vote.
        await recordConferenceVote(session.code, newParticipantToken(), { questionId: question.id, optionIds: [question.options[0].id] });
        for (const [version, action] of [[1, 'close'], [2, 'reveal'], [3, 'hide']] as const) await call('calas_control_conference_session', { id: session.id, version, action, confirmation: true });
        const detail = await call('calas_get_conference_session', { id: session.id }) as ConferenceDetail;
        assert.equal(detail.results[0].responses, 1); assert.equal(detail.results[0].suppressed, !rehearsal);
        if (!rehearsal) assert(detail.results[0].options.every(value => value.count === null && value.percentage === null));
        assert(!JSON.stringify(detail).includes('voter_hash'));
      }
      const filtered = await call('calas_conference_sessions', { templateId: template.id, rehearsal: true }) as ConferenceList<Omit<ConferenceSession, 'questions'>>;
      assert.equal(filtered.total, 2); assert(filtered.items.every(value => value.rehearsal && !('questions' in value)));
      const responseCount = (await getPool().query('SELECT count(*)::int count FROM conference_responses')).rows[0].count;
      const compared = await call('calas_compare_conference_sessions', { sessionIds: sessions.slice(0, 2).map(value => value.id) }) as ConferenceComparison;
      assert.equal(compared.sessions.length, 2); assert.equal(compared.referenceSessionId, sessions[0].id);
      assert(!('csv' in compared), 'The duplicated CSV is reserved for the UI, keeping MCP responses bounded.');
      assert(!JSON.stringify(compared).includes(sessions[0].code)); assert(!JSON.stringify(compared).includes('voter_hash'));
      assert.equal((await getPool().query('SELECT count(*)::int count FROM conference_responses')).rows[0].count, responseCount);
      await assert.rejects(() => call('calas_compare_conference_sessions', { sessionIds: [sessions[0].id, sessions[2].id] }), { status: 422, code: 'COMPARISON_MODE' });
      for (const session of sessions) {
        await call('calas_control_conference_session', { id: session.id, version: 4, action: 'end', confirmation: true });
        await assert.rejects(() => call('calas_control_conference_session', { id: session.id, version: 5, action: 'open', questionId: session.questions[0].id, confirmation: true }), { status: 409 });
      }
      const beforeRename = await call('calas_get_conference_session', { id: sessions[0].id }) as ConferenceDetail;
      const renamed = await call('calas_rename_conference_session', { id: sessions[0].id, version: 5, title: 'Répétition nommée — équipe A', confirmation: true }) as ConferenceSession;
      assert.equal(renamed.title, 'Répétition nommée — équipe A'); assert.equal(renamed.version, 6);
      const afterRename = await call('calas_get_conference_session', { id: sessions[0].id }) as ConferenceDetail;
      assert.deepEqual(afterRename.results, beforeRename.results); assert.equal(afterRename.session.code, beforeRename.session.code);
      await assert.rejects(() => call('calas_delete_conference_tests', { items: [{ id: sessions[0].id, version: 6 }, { id: sessions[2].id, version: 5 }], confirmation: true }), { status: 409, code: 'REAL_SESSION' });
      await call('calas_get_conference_session', { id: sessions[0].id });
      assert.deepEqual(await call('calas_delete_conference_tests', { items: [{ id: sessions[0].id, version: 6 }, { id: sessions[1].id, version: 5 }], confirmation: true }), { deleted: 2 });
      await assert.rejects(() => call('calas_get_conference_session', { id: sessions[0].id }), { status: 404 });
      const realAfter = await call('calas_get_conference_session', { id: sessions[2].id }) as ConferenceDetail;
      assert.equal(realAfter.results[0].responses, 1);
      await assert.rejects(() => call('calas_update_conference_template', { id: template.id, changes: { ...changed, version: 1, archived: true } }), { status: 422 });
      const archived = await call('calas_update_conference_template', { id: template.id, changes: { ...changed, version: 1, archived: true }, confirmation: true }) as ConferenceTemplate;
      assert.equal(archived.archived, true); assert.equal(archived.version, 2);
      await assert.rejects(() => call('calas_create_conference_session', { templateId: template.id, title: 'Modèle archivé', rehearsal: true, version: 2, confirmation: true }), { status: 409 });
      const restored = await call('calas_update_conference_template', { id: template.id, changes: { ...changed, version: 2, archived: false }, confirmation: true }) as ConferenceTemplate;
      assert.equal(restored.archived, false);
      await grant.revoke(); await assert.rejects(() => grant.access(), { status: 401 });
      assert.equal((await getPool().query('SELECT count(*)::int count FROM outreach_deliveries')).rows[0].count, 0);
    });
  } finally {
    await closeDatabase();
    for (const [key, value] of Object.entries(before)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await control.query(`DROP DATABASE "${name}" WITH (FORCE)`); await control.end();
    if (baselineFolder) {
      assert.equal(dirname(resolve(baselineFolder)), resolve(root, '.cache'));
      assert(basename(baselineFolder).startsWith('conference-mcp-migrations-'));
      await rm(baselineFolder, { recursive: true, force: true });
    }
  }
});
