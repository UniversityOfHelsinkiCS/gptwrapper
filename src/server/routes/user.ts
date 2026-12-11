import express from 'express'

import type { RequestWithUser } from '../types'
import logger from '../util/logger'
import { ensureSandboxAccess } from '../services/chatInstances/access'
import { User } from '../db/models'
import { getUserStatus, getUsage, getCourseUsages, getUserTokenLimit } from '../services/chatInstances/usage'
import { getLastRestart } from '../util/lastRestart'
import { ApplicationError } from '../util/ApplicationError'
import { UserPreferencesSchema } from '../../shared/user'
import { CourseUsage } from '@shared/types'
import type { UserStatusResponse } from '@shared/usage'
import { getUsageEnforcement } from '@config'
import { getCostUserStatus } from '../services/chatInstances/costBudget'

const userRouter = express.Router()

userRouter.get('/login', async (req, res) => {
  const request = req as RequestWithUser
  const { user } = request
  const { id } = user

  let dbUser: User | null = null

  // When acual user logs in, update the users info.
  if (!request.hijackedBy) {
    user.lastLoggedInAt = new Date()
    ;[dbUser] = await User.upsert(user)
    await ensureSandboxAccess(user)
  } else {
    dbUser = await User.findByPk(id)

    if (!dbUser) {
      // <- this should not happen. Only if hijacking a nonexisting user somehow.
      throw ApplicationError.NotFound('User to hijack not found')
    }
  }

  const lastRestart = await getLastRestart()

  const tokenLimit = await getUserTokenLimit(user)

  res.send({
    ...dbUser.toJSON(),
    ...user,
    usage: dbUser.usage,
    tokenLimit,
    lastRestart,
    serverVersion: process.env.VERSION,
    usageEnforcement: getUsageEnforcement(),
    termsAcceptedAt: dbUser.termsAcceptedAt,
  })
  return
})

userRouter.get('/status', async (req, res) => {
  const request = req as RequestWithUser
  const { user } = request
  const { id } = user

  if (getUsageEnforcement() === 'cost') {
    res.send(await getCostUserStatus(user))
    return
  }

  const usage = await getUsage(id)
  const limit = await getUserTokenLimit(user)

  const status: UserStatusResponse = { mode: 'tokens', usage, limit }
  res.send(status)
  return
})

userRouter.get('/status/all', async (req, res) => {
  const request = req as RequestWithUser
  const { user } = request
  const { id } = user

  const generalUsage = await getUsage(id)
  const limit = await getUserTokenLimit(user)

  const courseUsages = await getCourseUsages(user)

  const generalChat: CourseUsage = {
    courseId: 'general',
    usage: generalUsage,
    limit,
    name: { en: 'General Chat', sv: 'General Chat', fi: 'Yleinen chat' },
    activated: true,
  }

  res.send({ limit, courses: [generalChat, ...courseUsages] })
  return
})

userRouter.get('/status/:courseId', async (req, res) => {
  const { courseId } = req.params
  const request = req as any as RequestWithUser
  const { user } = request

  // The cost budget is the same in every chat, so the course does not matter.
  if (getUsageEnforcement() === 'cost') {
    res.send(await getCostUserStatus(user))
    return
  }

  const { usage, limit } = await getUserStatus(user, courseId)

  const status: UserStatusResponse = { mode: 'tokens', usage, limit }
  res.send(status)
  return
})

userRouter.post('/accept-terms', async (req, res) => {
  const request = req as RequestWithUser
  const { user } = request
  const { id } = user

  // An admin logged in as another user must not accept the terms on their behalf.
  if (request.hijackedBy) {
    res.status(200).send()
    return
  }

  await User.update({ termsAcceptedAt: new Date() }, { where: { id } })

  res.status(200).send()
})

userRouter.put('/preferences', async (req, res) => {
  const request = req as RequestWithUser
  const { user } = request
  const { id } = user

  const preferenceUpdates = req.body

  const dbUser = await User.findByPk(user.id)

  if (!dbUser) {
    throw ApplicationError.InternalServerError('User not found')
  }

  const newPreferences = UserPreferencesSchema.parse({
    ...(dbUser.preferences ?? {}),
    ...preferenceUpdates,
  })

  await User.update({ preferences: newPreferences }, { where: { id } })

  res.status(200).send(newPreferences)
})

userRouter.get('/logout', async (req, res) => {
  const {
    headers: { shib_logout_url: shibLogoutUrl },
  } = req

  logger.info('Logging out user', { ...req.headers })

  res.send({
    url: shibLogoutUrl,
  })
})

export default userRouter
