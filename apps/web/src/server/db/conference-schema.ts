import {sql} from 'drizzle-orm';
import {boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid} from 'drizzle-orm/pg-core';
import {user} from './auth-schema';
import type {ConferenceQuestion, ConferenceResult} from '../../lib/conferences';

const time = (name:string) => timestamp(name,{withTimezone:true,mode:'date'}).notNull().defaultNow();
export const conferenceTemplates = pgTable('conference_templates', {
 id:uuid('id').primaryKey().defaultRandom(), version:integer('version').notNull().default(0),
 title:text('title').notNull(), description:text('description').notNull(), questions:jsonb('questions').$type<ConferenceQuestion[]>().notNull(),
 archived:boolean('archived').notNull().default(false), createdBy:text('created_by').references(()=>user.id,{onDelete:'set null'}),
 createdAt:time('created_at'), updatedAt:time('updated_at'),
},t=>[check('conference_templates_version',sql`${t.version} >= 0`),check('conference_templates_questions',sql`jsonb_typeof(${t.questions}) = 'array' AND jsonb_array_length(${t.questions}) BETWEEN 1 AND 30`),index('conference_templates_created').on(t.createdAt,t.id)]);
export const conferenceSessions = pgTable('conference_sessions', {
 id:uuid('id').primaryKey().defaultRandom(), templateId:uuid('template_id').notNull().references(()=>conferenceTemplates.id,{onDelete:'restrict'}),
 title:text('title').notNull(), code:text('code').notNull().unique(), rehearsal:boolean('rehearsal').notNull(), version:integer('version').notNull().default(0),
 status:text('status').notNull().default('waiting'), activeQuestionId:uuid('active_question_id'), resultsVisible:boolean('results_visible').notNull().default(false),
 questions:jsonb('questions').$type<ConferenceQuestion[]>().notNull(), archivedResults:jsonb('archived_results').$type<ConferenceResult[]>(), createdBy:text('created_by').references(()=>user.id,{onDelete:'set null'}),
 createdAt:time('created_at'), updatedAt:time('updated_at'), expiresAt:timestamp('expires_at',{withTimezone:true,mode:'date'}).notNull(),
},t=>[check('conference_sessions_version',sql`${t.version} >= 0`),check('conference_sessions_status',sql`${t.status} IN ('waiting','open','closed','ended')`),check('conference_sessions_active',sql`${t.status} NOT IN ('open','closed') OR ${t.activeQuestionId} IS NOT NULL`),check('conference_sessions_questions',sql`jsonb_typeof(${t.questions}) = 'array' AND jsonb_array_length(${t.questions}) BETWEEN 1 AND 30`),index('conference_sessions_created').on(t.createdAt,t.id),index('conference_sessions_template').on(t.templateId,t.createdAt),index('conference_sessions_expiry').on(t.expiresAt)]);
/** Hashes are scoped to a question: never join replies into a participant profile. */
export const conferenceResponses = pgTable('conference_responses', {
 sessionId:uuid('session_id').notNull().references(()=>conferenceSessions.id,{onDelete:'cascade'}), questionId:uuid('question_id').notNull(),
 voterHash:text('voter_hash').notNull(), optionIds:jsonb('option_ids').$type<string[]>().notNull(),
},t=>[primaryKey({columns:[t.sessionId,t.questionId,t.voterHash]}),check('conference_responses_options',sql`jsonb_typeof(${t.optionIds}) = 'array' AND jsonb_array_length(${t.optionIds}) BETWEEN 1 AND 12`)]);
