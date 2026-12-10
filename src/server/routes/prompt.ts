import express from 'express'
import type { InferAttributes } from 'sequelize'
import { isPromptDraft, PromptCopyParamsSchema, PromptCreationParamsSchema, PromptPublishParamsSchema, PromptUpdateableParamsSchema } from '../../shared/prompt'
import { canCopyPrompt } from '../../shared/promptPermissions'
import { resolveCopyName, shouldKeepRagIndex } from '../util/promptCopy'
import type { User } from '@shared/user'
import { ChatInstance, Prompt, RagIndex, PromptChatInstance } from '../db/models'
import { getAccessLevel } from '../services/chatInstances/access'
import { copyablePromptTools, validatePromptTools } from '../services/agent/tools/promptTools'
import type { RequestWithUser } from '../types'
import { ApplicationError } from '../util/ApplicationError'
import logger from '../util/logger'
import { z } from 'zod/v4'

const promptRouter = express.Router()

promptRouter.get('/my-prompts', async (req, res) => {
  const { user } = req as RequestWithUser

  const myPrompts = await Prompt.findAll({
    where: {
      userId: user.id,
      type: 'PERSONAL',
    },
    order: [['name', 'ASC']],
  })

  res.send(myPrompts)
  return
})

const getPotentialNameConflicts = async (prompt: Pick<InferAttributes<Prompt>, 'type' | 'chatInstanceId' | 'userId'>) => {
  switch (prompt.type) {
    case 'CHAT_INSTANCE': {
      return await Prompt.findAll({
        attributes: ['id', 'name'],
        where: {
          chatInstanceId: prompt.chatInstanceId,
        },
      })
    }
    case 'PERSONAL': {
      return await Prompt.findAll({
        attributes: ['id', 'name'],
        where: {
          userId: prompt.userId,
          type: 'PERSONAL',
        },
      })
    }
    default: {
      return []
    }
  }
}

interface ChatInstancePrompt {
  chatInstanceId: string
}

const hasFullAccessToChatInstance = async (user: User, chatInstanceId: string) => {
  const chatInstance = await ChatInstance.findByPk(chatInstanceId)

  if (!chatInstance) {
    throw ApplicationError.NotFound('Chat instance not found')
  }

  return (await getAccessLevel(user, chatInstance)) === 'FULL'
}

const authorizeChatInstancePromptResponsible = async (user: User, prompt: ChatInstancePrompt) => {
  if (!(await hasFullAccessToChatInstance(user, prompt.chatInstanceId))) {
    throw ApplicationError.Forbidden('Not allowed')
  }
}

const authorizeChatInstancePromptCreator = async (user: User, prompt: Prompt) => {
  const chatInstance = await ChatInstance.findByPk(prompt.chatInstanceId)

  if (!chatInstance) {
    throw ApplicationError.NotFound('Chat instance not found')
  }

  const isCreator = user.id === prompt.userId

  if (!isCreator && !user.isAdmin) {
    throw ApplicationError.Forbidden('Not allowed')
  }
}

const authorizePromptCreation = async (user: User, promptParams: z.output<typeof PromptCreationParamsSchema>) => {
  switch (promptParams.type) {
    case 'CHAT_INSTANCE': {
      await authorizeChatInstancePromptResponsible(user, promptParams)
      break
    }
    case 'PERSONAL': {
      // This is fine. Anyone can create a personal prompt. Lets just limit the number of prompts per user to 200
      const count = await Prompt.count({ where: { userId: user.id, type: 'PERSONAL' } })
      if (count >= 200) {
        throw ApplicationError.Forbidden('Maximum number of prompts reached')
      }
      break
    }
    default: {
      throw ApplicationError.Forbidden('Not allowed')
    }
  }
}

/**
 * A published prompt has no schedule, and a draft scheduled for a time that has already passed is published now,
 * so the stored state stays simple.
 */
const resolvePublishState = (published: boolean, publishAt: Date | null) => {
  if (published || (publishAt && publishAt.getTime() <= Date.now())) {
    return { published: true, publishAt: null }
  }
  return { published: false, publishAt }
}

promptRouter.post('/', async (req, res) => {
  const { user } = req as RequestWithUser
  const input = req.body
  input.userId = user.id
  const promptParams = PromptCreationParamsSchema.parse(input)

  await authorizePromptCreation(user, promptParams)

  const potentialConflicts = await getPotentialNameConflicts(promptParams)
  if (potentialConflicts.some((p) => p.name === promptParams.name)) {
    throw ApplicationError.Conflict('Prompt name already exists')
  }

  const tools = validatePromptTools(user, promptParams.tools ?? [])

  const publishState =
    promptParams.type === 'CHAT_INSTANCE'
      ? resolvePublishState(promptParams.published ?? false, promptParams.publishAt ?? null)
      : { published: null, publishAt: null }

  const newPrompt = await Prompt.create({
    ...promptParams,
    tools,
    ...publishState,
  })

  const chatInstanceID = input.chatInstanceId

  if (chatInstanceID) {
    await PromptChatInstance.create({
      promptId: newPrompt.id,
      chatInstanceId: chatInstanceID,
    })
  }

  res.status(201).send(newPrompt)
})

promptRouter.post('/:id/copy', async (req, res) => {
  const { user } = req as unknown as RequestWithUser
  const { id } = req.params
  const { target, name } = PromptCopyParamsSchema.parse(req.body)

  const source = await Prompt.findByPk(id, {
    include: [
      {
        model: RagIndex,
        as: 'ragIndex',
        required: false,
      },
    ],
  })

  if (!source) {
    throw ApplicationError.NotFound('Prompt not found')
  }

  if (source.type === 'UNIVERSITY') {
    throw ApplicationError.Forbidden('University prompts cannot be copied')
  }

  const isResponsibleForSource =
    source.type === 'CHAT_INSTANCE' && source.chatInstanceId ? await hasFullAccessToChatInstance(user, source.chatInstanceId) : false

  if (
    !canCopyPrompt({
      isAdmin: user.isAdmin,
      isOwner: source.userId === user.id,
      isResponsible: isResponsibleForSource,
      isUniversityTemplate: source.type === 'TEMPLATE',
    })
  ) {
    throw ApplicationError.Forbidden('Not allowed')
  }

  const keepRagIndex = shouldKeepRagIndex(source.ragIndex?.userId, user.id)

  const base = {
    userId: user.id,
    name: name ?? source.name,
    userInstructions: source.userInstructions ?? '',
    systemMessage: source.systemMessage,
    // The rag system messages are meaningless without the index they instruct.
    messages: keepRagIndex ? source.messages : [],
    hidden: source.hidden,
    ragHidden: source.ragHidden,
    ragIndexId: keepRagIndex ? source.ragIndexId ?? null : null,
    // Copying must not get round the save-time check: only tools the user could add themselves are copied.
    tools: copyablePromptTools(user, source.tools),
  }

  const copyParams =
    target.type === 'CHAT_INSTANCE'
      ? { ...base, type: 'CHAT_INSTANCE' as const, chatInstanceId: target.chatInstanceId, published: false, publishAt: null }
      : { ...base, type: 'PERSONAL' as const }

  await authorizePromptCreation(user, copyParams)

  const potentialConflicts = await getPotentialNameConflicts(copyParams)

  const newPrompt = await Prompt.create({
    ...copyParams,
    name: resolveCopyName(
      potentialConflicts.map((p) => p.name),
      copyParams.name,
    ),
  })

  if (target.type === 'CHAT_INSTANCE') {
    await PromptChatInstance.create({
      promptId: newPrompt.id,
      chatInstanceId: target.chatInstanceId,
    })
  }

  logger.info('PromptCopy', {
    sourcePromptId: source.id,
    sourceType: source.type,
    targetType: copyParams.type,
    language: source.language ?? null,
    userId: user.id,
  })

  res.status(201).send(newPrompt)
})

const authorizePromptUpdate = async (user: User, prompt: Prompt) => {
  switch (prompt.type) {
    case 'CHAT_INSTANCE': {
      await authorizeChatInstancePromptCreator(user, prompt)
      break
    }
    case 'PERSONAL': {
      if (user.id !== prompt.userId) {
        throw ApplicationError.Forbidden('Not allowed')
      }
      break
    }
    default: {
      throw ApplicationError.Forbidden('Not allowed')
    }
  }
}

promptRouter.delete('/:id', async (req, res) => {
  const { user } = req as unknown as RequestWithUser
  const { id } = req.params

  const prompt = await Prompt.findByPk(id)

  if (!prompt) {
    throw ApplicationError.NotFound('Prompt not found')
  }

  await authorizePromptUpdate(user, prompt)

  await prompt.destroy()

  await PromptChatInstance.destroy({ where: { promptId: prompt.id } })

  res.status(204).send()
})

promptRouter.put('/:id', async (req, res) => {
  const { id } = req.params
  const { user } = req as unknown as RequestWithUser
  const updates = PromptUpdateableParamsSchema.parse(req.body)

  const prompt = await Prompt.findByPk(id)

  if (!prompt) {
    throw ApplicationError.NotFound('Prompt not found')
  }

  await authorizePromptUpdate(user, prompt)

  const potentialConflicts = await getPotentialNameConflicts(prompt)
  if (potentialConflicts.some((p) => p.name === updates.name && p.id !== prompt.id)) {
    throw ApplicationError.Conflict('Prompt name already exists')
  }

  const { published, publishAt, tools, ...rest } = updates

  Object.assign(prompt, rest)

  if (tools !== undefined) {
    prompt.tools = validatePromptTools(user, tools, prompt.tools ?? [])
  }

  if (prompt.type === 'CHAT_INSTANCE') {
    if (published !== undefined) {
      // Left out, the schedule of a draft stays as it is.
      Object.assign(prompt, resolvePublishState(published, publishAt !== undefined ? publishAt : prompt.publishAt ?? null))
    } else if (publishAt !== undefined && prompt.published === false) {
      Object.assign(prompt, resolvePublishState(false, publishAt))
    }
  }

  await prompt.save()

  res.send(prompt)
})

promptRouter.patch('/:id/published', async (req, res) => {
  const { id } = req.params
  const { user } = req as unknown as RequestWithUser
  const { published } = PromptPublishParamsSchema.parse(req.body)

  const prompt = await Prompt.findByPk(id)

  if (!prompt) {
    throw ApplicationError.NotFound('Prompt not found')
  }

  if (prompt.type !== 'CHAT_INSTANCE') {
    throw ApplicationError.BadRequest('Only course prompts can be published')
  }

  await authorizePromptUpdate(user, prompt)

  // Publishing or unpublishing by hand replaces any schedule.
  prompt.published = published
  prompt.publishAt = null

  await prompt.save()

  res.send(prompt)
})

promptRouter.get('/:id', async (req, res) => {
  const { id } = req.params
  const { user } = req as unknown as RequestWithUser

  // Note: we dont have any authorization checks here. Consider?
  const prompt = await Prompt.findByPk(id, {
    include: [
      {
        model: RagIndex,
        as: 'ragIndex',
      },
    ],
  })

  if (!prompt) {
    // We dont throw error here, since this is expected behaviour when the prompt has been deleted but someone still has it in their local storage.
    res.status(404).send('Prompt not found')
    return
  }

  if (isPromptDraft(prompt) && !(prompt.chatInstanceId && (await hasFullAccessToChatInstance(user, prompt.chatInstanceId)))) {
    res.status(404).send('Prompt not found')
    return
  }

  res.send(prompt)
})

export default promptRouter
