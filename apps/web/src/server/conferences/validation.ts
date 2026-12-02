import {z} from 'zod';
import type {ConferenceQuestion} from '../../lib/conferences';
import {HttpError} from '../http';

const optionSchema=z.object({id:z.uuid(),label:z.string().trim().min(1).max(240),exclusive:z.boolean().optional()}).strict();
export const questionSchema=z.object({id:z.uuid(),title:z.string().trim().min(3).max(700),type:z.enum(['single','multiple']),options:z.array(optionSchema).min(2).max(12)}).strict().superRefine((question,ctx)=>{
 if(new Set(question.options.map(option=>option.id)).size!==question.options.length)ctx.addIssue({code:'custom',message:'Chaque choix doit avoir un identifiant distinct.'});
 if(new Set(question.options.map(option=>option.label.toLocaleLowerCase('fr'))).size!==question.options.length)ctx.addIssue({code:'custom',message:'Les libellés des choix doivent être distincts.'});
});
export const conferenceInputSchema=z.object({title:z.string().trim().min(3).max(180),description:z.string().trim().max(1200),questions:z.array(questionSchema).min(1).max(30)}).strict().superRefine((input,ctx)=>{
 const ids=input.questions.flatMap(question=>[question.id,...question.options.map(option=>option.id)]);
 if(new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',message:'Les identifiants de questions et de choix doivent être distincts.'});
});
export const conferenceUpdateSchema=conferenceInputSchema.safeExtend({version:z.number().int().min(0),archived:z.boolean().optional()});
export const sessionInputSchema=z.object({templateId:z.uuid(),title:z.string().trim().min(3).max(180),rehearsal:z.boolean(),version:z.number().int().min(0)}).strict();
export const controlSchema=z.object({version:z.number().int().min(0),action:z.enum(['open','close','reveal','hide','end']),questionId:z.uuid().optional()}).strict().superRefine((input,ctx)=>{
 if((input.action==='open')!==Boolean(input.questionId))ctx.addIssue({code:'custom',message:'Choisissez une question uniquement pour ouvrir son vote.'});
});
export const voteSchema=z.object({questionId:z.uuid(),optionIds:z.array(z.uuid()).min(1).max(12)}).strict().refine(value=>new Set(value.optionIds).size===value.optionIds.length,'Un choix ne peut pas être répété.');
export const emptySchema=z.object({}).strict();
export const pageSchema=z.object({q:z.string().trim().max(120).optional(),offset:z.coerce.number().int().min(0).max(1_000_000).default(0),limit:z.coerce.number().int().min(1).max(100).default(20),templateId:z.uuid().optional(),rehearsal:z.union([z.boolean(),z.enum(['true','false']).transform(value=>value==='true')]).optional()}).strict();
export const codePattern=/^[A-HJ-NP-Z2-9]{12}$/;
export const participantPattern=/^[A-Za-z0-9_-]{43}$/;
export function validated<T>(schema:z.ZodType<T>,value:unknown):T {
 const parsed=schema.safeParse(value);if(!parsed.success)throw new HttpError(422,'VALIDATION',parsed.error.issues.slice(0,3).map(issue=>issue.message).join(' '));return parsed.data;
}
export function validateSelection(question:ConferenceQuestion,ids:string[]):string[]{
 if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!question.options.some(option=>option.id===id))||(question.type==='single'&&ids.length!==1)||ids.length>12)throw new HttpError(422,'CHOICES','Sélectionnez les choix proposés pour cette question.');
 if(ids.length>1&&question.options.some(option=>option.exclusive&&ids.includes(option.id)))throw new HttpError(422,'EXCLUSIVE','Ce choix doit être sélectionné seul.');
 return [...ids].sort();
}
