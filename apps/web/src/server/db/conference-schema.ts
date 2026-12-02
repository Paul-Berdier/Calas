import {sql} from 'drizzle-orm';
import {boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid} from 'drizzle-orm/pg-core';
import {user} from './auth-schema';
import type {ConferenceQuestion, ConferenceResult, ConferenceSlide} from '../../lib/conferences';

const time = (name:string) => timestamp(name,{withTimezone:true,mode:'date'}).notNull().defaultNow();
export const conferenceTemplates = pgTable('conference_templates', {
 id:uuid('id').primaryKey().defaultRandom(), version:integer('version').notNull().default(0),
 title:text('title').notNull(), description:text('description').notNull(), questions:jsonb('questions').$type<ConferenceQuestion[]>().notNull(), slides:jsonb('slides').$type<ConferenceSlide[]>().notNull().default([]),
 archived:boolean('archived').notNull().default(false), createdBy:text('created_by').references(()=>user.id,{onDelete:'set null'}),
 createdAt:time('created_at'), updatedAt:time('updated_at'),
},t=>[check('conference_templates_version',sql`${t.version} >= 0`),check('conference_templates_questions',sql`jsonb_typeof(${t.questions}) = 'array' AND jsonb_array_length(${t.questions}) BETWEEN 0 AND 30`),check('conference_templates_slides',sql`jsonb_typeof(${t.slides}) = 'array' AND jsonb_array_length(${t.slides}) <= 80 AND (jsonb_array_length(${t.slides}) > 0 OR jsonb_array_length(${t.questions}) > 0)`),index('conference_templates_created').on(t.createdAt,t.id)]);
export const conferenceSessions = pgTable('conference_sessions', {
 id:uuid('id').primaryKey().defaultRandom(), templateId:uuid('template_id').notNull().references(()=>conferenceTemplates.id,{onDelete:'restrict'}),
 title:text('title').notNull(), code:text('code').notNull().unique(), rehearsal:boolean('rehearsal').notNull(), version:integer('version').notNull().default(0),
 status:text('status').notNull().default('waiting'), activeQuestionId:uuid('active_question_id'), resultsVisible:boolean('results_visible').notNull().default(false),
 questions:jsonb('questions').$type<ConferenceQuestion[]>().notNull(), slides:jsonb('slides').$type<ConferenceSlide[]>().notNull().default([]), activeSlideId:uuid('active_slide_id'), revealedQuestionIds:jsonb('revealed_question_ids').$type<string[]>().notNull().default([]), archivedResults:jsonb('archived_results').$type<ConferenceResult[]>(), createdBy:text('created_by').references(()=>user.id,{onDelete:'set null'}),
 createdAt:time('created_at'), updatedAt:time('updated_at'), expiresAt:timestamp('expires_at',{withTimezone:true,mode:'date'}).notNull(),
},t=>[check('conference_sessions_version',sql`${t.version} >= 0`),check('conference_sessions_status',sql`${t.status} IN ('waiting','open','closed','ended')`),check('conference_sessions_active',sql`${t.status} NOT IN ('open','closed') OR ${t.activeQuestionId} IS NOT NULL`),check('conference_sessions_questions',sql`jsonb_typeof(${t.questions}) = 'array' AND jsonb_array_length(${t.questions}) BETWEEN 0 AND 30`),check('conference_sessions_slides',sql`jsonb_typeof(${t.slides}) = 'array' AND jsonb_array_length(${t.slides}) <= 80 AND (jsonb_array_length(${t.slides}) > 0 OR jsonb_array_length(${t.questions}) > 0)`),check('conference_sessions_revealed',sql`jsonb_typeof(${t.revealedQuestionIds}) = 'array' AND jsonb_array_length(${t.revealedQuestionIds}) <= 30`),index('conference_sessions_created').on(t.createdAt,t.id),index('conference_sessions_template').on(t.templateId,t.createdAt),index('conference_sessions_expiry').on(t.expiresAt)]);
/** Hashes are scoped to a question: never join replies into a participant profile. */
export const conferenceResponses = pgTable('conference_responses', {
 sessionId:uuid('session_id').notNull().references(()=>conferenceSessions.id,{onDelete:'cascade'}), questionId:uuid('question_id').notNull(),
 voterHash:text('voter_hash').notNull(), optionIds:jsonb('option_ids').$type<string[]>().notNull(),
},t=>[primaryKey({columns:[t.sessionId,t.questionId,t.voterHash]}),check('conference_responses_options',sql`jsonb_typeof(${t.optionIds}) = 'array' AND jsonb_array_length(${t.optionIds}) BETWEEN 1 AND 12`)]);

/** Immutable private files, never exposed by the editorial /media publication path. */
export const conferenceAssets=pgTable('conference_assets',{
 id:uuid('id').primaryKey().defaultRandom(),storageKey:text('storage_key').notNull().unique(),mimeType:text('mime_type').notNull(),byteSize:integer('byte_size').notNull(),
 width:integer('width'),height:integer('height'),pages:integer('pages'),sha256:text('sha256').notNull(),originalFilename:text('original_filename').notNull(),
 createdBy:text('created_by').references(()=>user.id,{onDelete:'set null'}),createdAt:time('created_at'),idempotencyKey:uuid('idempotency_key').notNull(),
},t=>[index('conference_assets_created').on(t.createdAt,t.id),uniqueIndex('conference_assets_actor_idempotency').on(t.createdBy,t.idempotencyKey),
 check('conference_assets_size',sql`${t.byteSize} > 0 AND ${t.byteSize} <= 20971520`),check('conference_assets_mime',sql`${t.mimeType} IN ('image/jpeg','image/png','application/pdf')`),check('conference_assets_sha256',sql`${t.sha256} ~ '^[a-f0-9]{64}$'`),
 check('conference_assets_dimensions',sql`(${t.mimeType} = 'application/pdf' AND ${t.pages} IS NOT NULL AND ${t.pages} BETWEEN 1 AND 40 AND ${t.width} IS NULL AND ${t.height} IS NULL) OR (${t.mimeType} IN ('image/jpeg','image/png') AND ${t.width} IS NOT NULL AND ${t.height} IS NOT NULL AND ${t.width} > 0 AND ${t.height} > 0 AND ${t.pages} IS NULL)`)]);
export const conferenceTemplateAssets=pgTable('conference_template_assets',{
 templateId:uuid('template_id').notNull().references(()=>conferenceTemplates.id,{onDelete:'cascade'}),assetId:uuid('asset_id').notNull().references(()=>conferenceAssets.id,{onDelete:'restrict'}),
},t=>[primaryKey({columns:[t.templateId,t.assetId]}),index('conference_template_assets_asset').on(t.assetId)]);
export const conferenceSessionAssets=pgTable('conference_session_assets',{
 sessionId:uuid('session_id').notNull().references(()=>conferenceSessions.id,{onDelete:'cascade'}),assetId:uuid('asset_id').notNull().references(()=>conferenceAssets.id,{onDelete:'restrict'}),
},t=>[primaryKey({columns:[t.sessionId,t.assetId]}),index('conference_session_assets_asset').on(t.assetId)]);
