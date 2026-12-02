import type { APIRoute } from 'astro';
import { requireEditor } from '../../../../../server/auth/permissions';
import { consumeRateLimit } from '../../../../../server/auth/rate-limit';
import { assertSameOrigin, HttpError, json, jsonError } from '../../../../../server/http';
import { mediaForm } from '../../../../../server/media/http';
import { MediaError } from '../../../../../server/media/validation';
import { deleteConferenceAsset, readConferenceAsset, uploadConferenceAsset } from '../../../../../server/conferences/assets';

export const ALL: APIRoute = async ({ request, params }) => {
  try {
    const actor = await requireEditor(request), parts = (params.path || '').split('/').filter(Boolean);
    if (parts.length > 1) throw new HttpError(404, 'NOT_FOUND', 'Ce support est introuvable.');
    const id = parts[0];
    if (request.method === 'GET' && id) {
      if (!await consumeRateLimit('conference:asset:read:' + actor.id, 240, 60)) throw new HttpError(429, 'RATE_LIMIT', 'Patientez avant de réessayer.');
      const { asset, bytes } = await readConferenceAsset(id, actor);
      return new Response(bytes as BodyInit, { headers: {
        'Content-Type': asset.mimeType, 'Content-Length': String(bytes.length),
        'Content-Disposition': `inline; filename="conference-${asset.id}.${asset.mimeType === 'application/pdf' ? 'pdf' : asset.mimeType === 'image/png' ? 'png' : 'jpg'}"`,
        'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'self'",
      } });
    }
    assertSameOrigin(request);
    if (!await consumeRateLimit('conference:asset:write:' + actor.id, 30, 60)) throw new HttpError(429, 'RATE_LIMIT', 'Patientez avant de réessayer.');
    if (request.method === 'POST' && !id) {
      const { form, file } = await mediaForm(request);
      if ([...form.keys()].some(key => !['file', 'idempotencyKey'].includes(key)) || form.getAll('idempotencyKey').length !== 1 || typeof form.get('idempotencyKey') !== 'string') throw new HttpError(422, 'UPLOAD_FIELDS', 'Sélectionnez un fichier à importer.');
      const item = await uploadConferenceAsset(actor, { bytes: new Uint8Array(await file.arrayBuffer()), filename: file.name, idempotencyKey: String(form.get('idempotencyKey')) });
      return json({ item }, 201);
    }
    if (request.method === 'DELETE' && id) return json(await deleteConferenceAsset(id, actor));
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', 'Cette opération est indisponible.');
  } catch (error) {
    return jsonError(error instanceof MediaError ? new HttpError(error.status, error.code, error.message) : error);
  }
};
