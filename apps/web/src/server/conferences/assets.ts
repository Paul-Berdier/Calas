import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ConferenceAsset } from '../../lib/conference-assets';
import type { Actor } from '../auth/permissions';
import { getPool } from '../db';
import { HttpError } from '../http';
import { cleanupMediaObjects } from '../media/service';
import { getMediaStorage, type MediaStorage } from '../media/storage';
import { prepareMedia, safeFilename } from '../media/validation';

interface AssetRow {
  id: string; storage_key: string; mime_type: ConferenceAsset['mimeType']; byte_size: number;
  width: number | null; height: number | null; pages: number | null; sha256: string;
  original_filename: string; created_by: string | null; created_at: Date;
}
const dto = (row: AssetRow): ConferenceAsset => ({ id: row.id, mimeType: row.mime_type, byteSize: row.byte_size, width: row.width, height: row.height, pages: row.pages, originalFilename: row.original_filename, createdAt: row.created_at.toISOString() });
function authorize(actor: Actor) {
  if (!actor?.id || !['administrator', 'editor'].includes(actor.role)) throw new HttpError(403, 'FORBIDDEN', 'Cet accès est réservé à l’équipe Calas Conseil.');
}
function uuid(value: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) throw new HttpError(422, 'ASSET_ID', 'Identifiant de fichier invalide.');
}
async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try { await client.query('BEGIN'); const result = await work(client); await client.query('COMMIT'); return result; }
  catch (error) { await client.query('ROLLBACK').catch(() => undefined); throw error; }
  finally { client.release(); }
}
async function audit(client: PoolClient, actor: Actor, action: string, id: string) {
  await client.query('INSERT INTO audit_logs(action,actor_id,actor_name,resource_type,resource_id,title) VALUES($1,$2,$3,$4,$5,$6)', [action, actor.id, actor.name, 'conference_asset', id, 'Support privé de conférence']);
}

/** A new upload creates immutable bytes. Shared editor access is limited to this private conference store. */
export async function uploadConferenceAsset(actor: Actor, input: { bytes: Uint8Array; filename: string; idempotencyKey: string }, storage: MediaStorage = getMediaStorage()): Promise<ConferenceAsset> {
  authorize(actor); uuid(input.idempotencyKey);
  const idempotencyKey = input.idempotencyKey.toLowerCase();
  const prepared = await prepareMedia(input.bytes);
  const sha256 = createHash('sha256').update(prepared.body).digest('hex');
  return transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['conference-asset:' + actor.id + ':' + idempotencyKey]);
    const previous = (await client.query<AssetRow>('SELECT * FROM conference_assets WHERE created_by=$1 AND idempotency_key=$2', [actor.id, idempotencyKey])).rows[0];
    if (previous) {
      if (previous.sha256 !== sha256) throw new HttpError(409, 'IDEMPOTENCY_CONFLICT', 'Cette tentative correspond à un autre fichier. Sélectionnez à nouveau le document.');
      return dto(previous);
    }
    const id = randomUUID(), key = `media/${id}/${randomUUID()}/original.${prepared.extension}`;
    await storage.put(key, prepared.body, prepared.mimeType);
    const row = (await client.query<AssetRow>(`INSERT INTO conference_assets
      (id,storage_key,mime_type,byte_size,width,height,pages,sha256,original_filename,created_by,idempotency_key)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [id, key, prepared.mimeType, prepared.body.length, prepared.width ?? null, prepared.height ?? null, prepared.pageCount ?? null, sha256, safeFilename(input.filename), actor.id, idempotencyKey])).rows[0];
    await audit(client, actor, 'conference.asset.uploaded', id);
    return dto(row);
  });
  // An uncertain COMMIT must not delete bytes potentially referenced by a successful transaction.
  // Stable-key retries resolve committed uploads. Uncommitted orphan objects are retained;
  // removing them requires an operator inventory, not the referenced-file deletion API.
}

export async function readConferenceAsset(id: string, actor: Actor, storage: MediaStorage = getMediaStorage()): Promise<{ asset: ConferenceAsset; bytes: Uint8Array }> {
  authorize(actor); uuid(id);
  return transaction(async client => {
    const row = (await client.query<AssetRow>('SELECT * FROM conference_assets WHERE id=$1 FOR SHARE', [id])).rows[0];
    if (!row) throw new HttpError(404, 'ASSET_MISSING', 'Ce support n’est plus disponible.');
    const bytes = await storage.get(row.storage_key);
    if (bytes.length !== row.byte_size || createHash('sha256').update(bytes).digest('hex') !== row.sha256) throw new HttpError(503, 'ASSET_INTEGRITY', 'Le support ne peut pas être vérifié. Réessayez ou contactez votre administrateur.');
    return { asset: dto(row), bytes };
  });
}

export async function deleteConferenceAsset(id: string, actor: Actor, storage: MediaStorage = getMediaStorage()): Promise<{ cleanupPending: boolean }> {
  authorize(actor); uuid(id); const cleanupId = randomUUID();
  await transaction(async client => {
    const row = (await client.query<AssetRow>('SELECT * FROM conference_assets WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!row) throw new HttpError(404, 'ASSET_MISSING', 'Ce support n’est plus disponible.');
    if (actor.role !== 'administrator' && row.created_by !== actor.id) throw new HttpError(403, 'ASSET_OWNER', 'Seule la personne ayant importé le support ou un administrateur peut le supprimer.');
    const used = (await client.query<{ used: boolean }>('SELECT EXISTS(SELECT 1 FROM conference_template_assets WHERE asset_id=$1 UNION ALL SELECT 1 FROM conference_session_assets WHERE asset_id=$1) AS used', [id])).rows[0].used;
    if (used) throw new HttpError(409, 'ASSET_REFERENCED', 'Ce support est conservé dans une présentation ou une session. Il ne peut pas être supprimé.');
    await client.query('INSERT INTO media_deletions(id,keys) VALUES($1,$2)', [cleanupId, JSON.stringify([row.storage_key])]);
    await client.query('DELETE FROM conference_assets WHERE id=$1', [id]);
    await audit(client, actor, 'conference.asset.deleted', id);
  });
  const cleanup = await cleanupMediaObjects(storage, cleanupId);
  return { cleanupPending: cleanup.pending > 0 };
}
