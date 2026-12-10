import z from 'zod/v4'
import { MessageContentArraySchema } from './chat'
import { PromptToolsSchema } from './promptTools'

export const PROMPT_TEXT_MAX_LENGTH = 20_000

export const isPromptTextTooLong = (text: string) => text.length > PROMPT_TEXT_MAX_LENGTH

export const PromptMessagesSchema = z.array(
  z.object({
    role: z.enum(['system', 'assistant', 'user']),
    content: z.union([z.string().min(0).max(1_200_000), MessageContentArraySchema]),
  }),
)

export const PromptUpdateableParamsSchema = z.object({
  name: z.string().min(1).max(255),
  userInstructions: z.string().max(PROMPT_TEXT_MAX_LENGTH),
  systemMessage: z.string().max(PROMPT_TEXT_MAX_LENGTH),
  messages: PromptMessagesSchema.optional().default([]),
  hidden: z.boolean().default(false),
  ragHidden: z.boolean().default(false),
  published: z.boolean().optional(),
  publishAt: z.coerce.date().nullable().optional(),
  ragIndexId: z.number().min(1).optional().nullable(),
  /** Left out, the tools of an edited prompt stay as they are. */
  tools: PromptToolsSchema.optional(),
})

export const PromptCreationParamsSchema = z.intersection(
  PromptUpdateableParamsSchema.extend({
    userId: z.string().min(1),
    messages: PromptMessagesSchema.optional().default([]),
  }),
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('CHAT_INSTANCE'),
      chatInstanceId: z.string().min(1),
    }),
    z.object({
      type: z.literal('PERSONAL'),
    }),
  ]),
)

export const PromptPublishParamsSchema = z.object({
  published: z.boolean(),
})

type PromptPublishState = { type: string; published?: boolean | null; publishAt?: Date | string | null }

const hasPublishTimePassed = (publishAt: Date | string | null | undefined, now: Date) =>
  publishAt !== null && publishAt !== undefined && new Date(publishAt).getTime() <= now.getTime()

/**
 * A course prompt is a draft while `published` is false and its scheduled publish time, if any, has not come.
 * The database keeps `published = false` after the scheduled time has passed, so always check drafts with this.
 */
export const isPromptDraft = (prompt: PromptPublishState, now = new Date()) =>
  prompt.type === 'CHAT_INSTANCE' && prompt.published === false && !hasPublishTimePassed(prompt.publishAt, now)

/** A draft that will be published automatically at `publishAt`. */
export const isPromptScheduled = (prompt: PromptPublishState, now = new Date()) =>
  isPromptDraft(prompt, now) && prompt.publishAt !== null && prompt.publishAt !== undefined

export const PromptCopyParamsSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  target: z.discriminatedUnion('type', [
    z.object({
      type: z.literal('PERSONAL'),
    }),
    z.object({
      type: z.literal('CHAT_INSTANCE'),
      chatInstanceId: z.string().min(1),
    }),
  ]),
})

/**
 * university prompts carry no source material and no userId/type,
 * the route sets those
 */
export const UniversityPromptCreationParamsSchema = z.object({
  name: z.string().min(1).max(255),
  userInstructions: z.string().max(PROMPT_TEXT_MAX_LENGTH).optional().default(''),
  systemMessage: z.string().max(PROMPT_TEXT_MAX_LENGTH),
  messages: PromptMessagesSchema.optional().default([]),
})

export const UniversityPromptTypeSchema = z.enum(['UNIVERSITY', 'TEMPLATE'])

export const UniversityPromptBodySchema = z
  .object({
    type: UniversityPromptTypeSchema,
    published: z.boolean().optional(),
    fi: UniversityPromptCreationParamsSchema.optional(),
    en: UniversityPromptCreationParamsSchema.optional(),
    sv: UniversityPromptCreationParamsSchema.optional(),
  })
  .refine((body) => Boolean(body.fi || body.en || body.sv), {
    message: 'At least one language (fi, en or sv) is required',
  })

export type PromptCreationParams = z.input<typeof PromptCreationParamsSchema>
export type PromptEditableParams = z.input<typeof PromptUpdateableParamsSchema>
export type PromptCopyParams = z.input<typeof PromptCopyParamsSchema>
export type UniversityPromptCreationParams = z.input<typeof UniversityPromptCreationParamsSchema>
export type UniversityPromptBody = z.input<typeof UniversityPromptBodySchema>
export type UniversityPromptType = z.infer<typeof UniversityPromptTypeSchema>
