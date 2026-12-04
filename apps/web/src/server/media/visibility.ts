import { sql } from 'drizzle-orm';
import { documents, mediaReferences, revisions } from '../db/schema';
import { media } from './schema';

/** Check the live revision itself so an obsolete reference cannot authorize a download. */
export function publishedMediaFilter(requireDownloadGrant = false) {
  return sql`exists (
    select 1 from ${mediaReferences}
    join ${documents} on ${documents.id} = ${mediaReferences.resourceId}
      and ${documents.publishedRevisionId} = ${mediaReferences.revisionId}
    join ${revisions} on ${revisions.id} = ${mediaReferences.revisionId}
    where ${mediaReferences.mediaId} = ${media.id} and ${mediaReferences.isPublished} = true
      and ${documents.status} = 'published'
      ${requireDownloadGrant ? sql`and ${mediaReferences.downloadAllowed} = true` : sql``}
      and (${media.mimeType} <> 'application/pdf' or (
        ${mediaReferences.downloadAllowed} = true and (
          (${documents.kind} = 'article'
            and ${revisions.content}->'allowPdfDownload' = 'true'::jsonb
            and ${revisions.content}->'sourcePdf'->>'mediaId' = ${media.id}::text)
          or (${documents.kind} = 'page' and exists (
            select 1
            from jsonb_array_elements(case when jsonb_typeof(${revisions.content}->'sections') = 'array'
              then ${revisions.content}->'sections' else '[]'::jsonb end) as pdf_section(value)
            cross join lateral jsonb_array_elements(case when jsonb_typeof(pdf_section.value->'items') = 'array'
              then pdf_section.value->'items' else '[]'::jsonb end) as pdf_item(value)
            where pdf_item.value->'download'->'allowDownload' = 'true'::jsonb
              and pdf_item.value->'download'->'file'->>'mediaId' = ${media.id}::text
          ))
        )
      ))
  )`;
}

/** Library listings, totals and audit records use the same current media access. */
export function visibleMediaFilter(actor: { id: string; role: 'administrator' | 'editor' }) {
  return actor.role === 'administrator' ? undefined : sql`(${media.createdBy} = ${actor.id} or ${publishedMediaFilter()})`;
}
