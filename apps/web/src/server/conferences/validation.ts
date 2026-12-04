import {z} from 'zod';
import type {ConferenceQuestion} from '../../lib/conferences';
import {HttpError} from '../http';

// PostgreSQL UUID columns are canonical lowercase; the JSON snapshots must match them.
const uuidSchema=z.uuid().transform(value=>value.toLowerCase());
const optionSchema=z.object({id:uuidSchema,label:z.string().trim().min(1).max(240),exclusive:z.boolean().optional()}).strict();
export const questionSchema=z.object({id:uuidSchema,title:z.string().trim().min(3).max(700),type:z.enum(['single','multiple']),options:z.array(optionSchema).min(2).max(12),explanation:z.string().trim().max(4000).optional()}).strict().superRefine((question,ctx)=>{
 if(new Set(question.options.map(option=>option.id)).size!==question.options.length)ctx.addIssue({code:'custom',message:'Chaque choix doit avoir un identifiant distinct.'});
 if(new Set(question.options.map(option=>option.label.toLocaleLowerCase('fr'))).size!==question.options.length)ctx.addIssue({code:'custom',message:'Les libellés des choix doivent être distincts.'});
});
const slideBase={id:uuidSchema,title:z.string().trim().max(180),notes:z.string().trim().max(4000)};
export const slideSchema=z.discriminatedUnion('kind',[
 z.object({...slideBase,kind:z.literal('title'),body:z.string().max(6000)}).strict(),
 z.object({...slideBase,kind:z.literal('text'),body:z.string().max(6000)}).strict(),
 z.object({...slideBase,kind:z.literal('participation'),body:z.string().max(6000)}).strict(),
 z.object({...slideBase,kind:z.literal('image'),assetId:uuidSchema,alt:z.string().trim().max(500)}).strict(),
 z.object({...slideBase,kind:z.literal('pdf'),assetId:uuidSchema,page:z.number().int().min(1).max(40)}).strict(),
 z.object({...slideBase,kind:z.literal('question'),questionId:uuidSchema}).strict(),
]);
const conferenceBaseSchema=z.object({title:z.string().trim().min(3).max(180),description:z.string().trim().max(1200),questions:z.array(questionSchema).max(30),slides:z.array(slideSchema).max(80).optional()}).strict();
function validateDeck(input:z.infer<typeof conferenceBaseSchema>,ctx:z.RefinementCtx,allowOmittedSlides=false){
 if(!input.questions.length&&!input.slides?.length&&!(allowOmittedSlides&&input.slides===undefined))ctx.addIssue({code:'custom',message:'Ajoutez au moins une question ou une diapositive.'});
 const ids=input.questions.flatMap(question=>[question.id,...question.options.map(option=>option.id)]).concat((input.slides??[]).map(slide=>slide.id)).map(id=>id.toLowerCase());
 if(new Set(ids).size!==ids.length)ctx.addIssue({code:'custom',message:'Les identifiants de questions et de choix doivent être distincts.'});
 const linked=(input.slides??[]).filter(slide=>slide.kind==='question');
 if(linked.some(slide=>!input.questions.some(question=>question.id===slide.questionId)))ctx.addIssue({code:'custom',message:'Chaque diapositive de question doit désigner une question de cette conférence.'});
}
export const conferenceInputSchema=conferenceBaseSchema.superRefine((input,ctx)=>validateDeck(input,ctx));
export const conferenceUpdateSchema=conferenceBaseSchema.extend({version:z.number().int().min(0),archived:z.boolean().optional()}).superRefine((input,ctx)=>validateDeck(input,ctx,true));
export const sessionInputSchema=z.object({templateId:uuidSchema,title:z.string().trim().min(3).max(180),rehearsal:z.boolean(),version:z.number().int().min(0)}).strict();
export const sessionUpdateSchema=z.object({version:z.number().int().min(0),title:z.string().trim().min(3).max(180)}).strict();
export const sessionDeleteTestsSchema=z.object({items:z.array(z.object({id:uuidSchema,version:z.number().int().min(0)}).strict()).min(1).max(100)
 .refine(items=>new Set(items.map(item=>item.id)).size===items.length,'Choisissez chaque répétition une seule fois.'),confirmed:z.literal(true)}).strict();
export const controlSchema=z.object({version:z.number().int().min(0),action:z.enum(['open','close','reveal','hide','end','navigate']),questionId:uuidSchema.optional(),slideId:uuidSchema.optional()}).strict().superRefine((input,ctx)=>{
 if((input.action==='open')!==Boolean(input.questionId))ctx.addIssue({code:'custom',message:'Choisissez une question uniquement pour ouvrir son vote.'});
 if((input.action==='navigate')!==Boolean(input.slideId))ctx.addIssue({code:'custom',message:'Choisissez une diapositive uniquement pour la navigation.'});
});
export const voteSchema=z.object({questionId:uuidSchema,optionIds:z.array(uuidSchema).min(1).max(12)}).strict().refine(value=>new Set(value.optionIds).size===value.optionIds.length,'Un choix ne peut pas être répété.');
export const emptySchema=z.object({}).strict();
export const pageSchema=z.object({q:z.string().trim().max(120).optional(),offset:z.coerce.number().int().min(0).max(1_000_000).default(0),limit:z.coerce.number().int().min(1).max(100).default(20),templateId:uuidSchema.optional(),rehearsal:z.union([z.boolean(),z.enum(['true','false']).transform(value=>value==='true')]).optional()}).strict();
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
