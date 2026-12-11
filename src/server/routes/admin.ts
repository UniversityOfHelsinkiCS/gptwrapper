import express from 'express'
import { Op, WhereOptions } from 'sequelize'

import { ApiKey, ChatInstance, UserChatInstanceUsage, User, Enrolment, Responsibility } from '../db/models'
import { acknowledgePriceAlert, checkAzurePrices } from '../services/azurePricing/checkAzurePrices'
import { getAzurePrices, getOpenPriceAlerts } from '../services/azurePricing/azurePricesResponse'
import { sequelize } from '../db/connection'
import { run as runUpdater } from '../updater'
import { ApplicationError } from '../util/ApplicationError'
import { adminMiddleware } from '../middleware/adminMiddleware'
import { generateTerms, getTermsOf } from '../util/util'
import { LANGUAGES } from '../../shared/lang'
import { BudgetBonusPercentSchema } from '../../shared/course'
import { resetUsage } from '../util/cron'
import { getUsageComparison } from '../services/chatInstances/usageComparison'
import logger from '../util/logger'
import { expireChangelogCache } from './changelog'
import type { RequestWithUser } from '../types'
import { budgetOfCourses, getActiveCourseMembershipsByUser } from '../services/chatInstances/usage'
import { USAGE_COMPARISON_SORT_KEYS, usageCost, type UsageComparisonResponse, type UsageComparisonSortKey } from '../../shared/usage'
import type { ApiUser, ChatInstanceSearchResponse, ChatInstanceSearchResult, CourseParticipant, CourseParticipantsResponse } from '../../shared/types'

const adminRouter = express.Router()

adminRouter.use(adminMiddleware)

adminRouter.delete('/chatinstances/usage/:id', async (req, res) => {
  const { id } = req.params

  const chatInstanceUsage = await UserChatInstanceUsage.findByPk(id)

  if (!chatInstanceUsage) {
    throw ApplicationError.NotFound('Invalid chat instance id')
  }

  await chatInstanceUsage.destroy()

  res.status(204).send()
})

adminRouter.get('/users/:search', async (req, res) => {
  const { search } = req.params
  let where = {} as WhereOptions<User>

  if (search.split(' ').length > 1) {
    const firstNames = search.split(' ')[0]
    const lastName = search.split(' ')[1]

    where = {
      firstNames: {
        [Op.iLike]: `%${firstNames}%`,
      },
      lastName: {
        [Op.iLike]: `%${lastName}%`,
      },
    }
  } else {
    where = {
      [Op.or]: [
        {
          username: {
            [Op.iLike]: `%${search}%`,
          },
        },
        {
          studentNumber: {
            [Op.iLike]: `%${search}%`,
          },
        },
        {
          primaryEmail: {
            [Op.iLike]: `%${search}%`,
          },
        },
      ],
    }
  }

  const matches = await User.findAll({
    where,
    limit: 20,
  })

  res.send(matches)
})

// This week's usage of each user under the old token system and the cost system, for tuning the budget before the switch.
adminRouter.get('/usage-comparison', async (req, res) => {
  const DEFAULT_LIMIT = 50
  const MAX_LIMIT = 100

  const orderByParam = String(req.query.orderBy ?? '')
  const orderBy = (USAGE_COMPARISON_SORT_KEYS as readonly string[]).includes(orderByParam) ? (orderByParam as UsageComparisonSortKey) : 'costPercent'
  const order = req.query.order === 'asc' ? 'asc' : 'desc'

  const parsedLimit = parseInt(String(req.query.limit ?? ''), 10)
  const limit = Number.isNaN(parsedLimit) ? DEFAULT_LIMIT : Math.min(Math.max(parsedLimit, 1), MAX_LIMIT)
  const parsedOffset = parseInt(String(req.query.offset ?? ''), 10)
  const offset = Number.isNaN(parsedOffset) ? 0 : Math.max(parsedOffset, 0)

  const comparison: UsageComparisonResponse = await getUsageComparison({ orderBy, order, limit, offset })

  res.send(comparison)
})

// Runs the weekly reset (the Monday cron) for all users now.
adminRouter.delete('/usage', async (req, res) => {
  const { user, hijackedBy } = req as RequestWithUser
  logger.info('Admin resets the weekly usage of all users', {
    adminId: user.id,
    adminUsername: user.username,
    loggedInAsBy: hijackedBy?.username,
  })

  const result = await resetUsage()

  res.send(result)
})

adminRouter.delete('/usage/:userId', async (req, res) => {
  const { userId } = req.params

  const user = await User.findByPk(userId)

  if (!user) {
    throw ApplicationError.NotFound('Invalid user id')
  }

  user.usage = 0
  user.weeklyModelUsage = {}

  await user.save()

  res.status(204).send()
})

adminRouter.put('/users/:userId/budget-bonus', async (req, res) => {
  const { userId } = req.params
  const budgetBonusPercent = BudgetBonusPercentSchema.parse(req.body?.budgetBonusPercent)

  const target = await User.findByPk(userId)
  if (!target) {
    throw ApplicationError.NotFound('Invalid user id')
  }

  const { user, hijackedBy } = req as unknown as RequestWithUser
  logger.info('Admin sets the budget bonus of a user', {
    adminId: user.id,
    adminUsername: user.username,
    loggedInAsBy: hijackedBy?.username,
    userId,
    budgetBonusPercent,
  })

  target.budgetBonusPercent = budgetBonusPercent
  await target.save()

  res.send({ id: target.id, budgetBonusPercent })
})

adminRouter.get('/user-search', async (req, res) => {
  const user = req.query.user as string

  const params = {} as any
  const where = {} as any

  const isSisuId = !Number.isNaN(Number(user[user.length - 1]))
  const isUsername = !isSisuId

  if (isSisuId) {
    where.id = {
      [Op.iLike]: `${user}%`,
    }
    params.id = user
  } else if (isUsername) {
    where.username = {
      [Op.iLike]: `%${user}%`,
    }
    params.username = user
  }

  const { rows: persons, count } = await User.findAndCountAll({
    where,
    limit: 20,
  })

  res.send({
    params,
    persons: persons.map((person) => ({
      ...person.dataValues,
    })),
    count,
  })
})

adminRouter.get('/chatinstance-search', async (req, res) => {
  const CHAT_INSTANCE_SEARCH_MIN_LENGTH = 3
  const DEFAULT_LIMIT = 25
  const MAX_LIMIT = 100

  const search = String(req.query.search ?? '').trim()
  const languageParam = String(req.query.language ?? '')
  const language = (LANGUAGES as readonly string[]).includes(languageParam) ? languageParam : 'en'

  const parsedLimit = parseInt(String(req.query.limit ?? ''), 10)
  const limit = Number.isNaN(parsedLimit) ? DEFAULT_LIMIT : Math.min(Math.max(parsedLimit, 1), MAX_LIMIT)
  const parsedOffset = parseInt(String(req.query.offset ?? ''), 10)
  const offset = Number.isNaN(parsedOffset) ? 0 : Math.max(parsedOffset, 0)

  if (search.length < CHAT_INSTANCE_SEARCH_MIN_LENGTH) {
    res.send({ results: [], count: 0 })
    return
  }

  const like = sequelize.escape(`%${search}%`)

  const { rows: chatInstances, count } = await ChatInstance.findAndCountAll({
    attributes: ['courseId', 'name', 'courseUnits', 'courseActivityPeriod', 'saveDiscussions'],
    where: {
      courseId: { [Op.ne]: null },
      [Op.or]: [
        sequelize.literal(`EXISTS (SELECT 1 FROM unnest("ChatInstance"."course_units") AS course_unit WHERE course_unit->>'code' ILIKE ${like})`),
        { [`name.${language}`]: { [Op.iLike]: `%${search}%` } },
        sequelize.literal(`EXISTS (
          SELECT 1 FROM responsibilities r
          JOIN users u ON u.id = r.user_id
          WHERE r.chat_instance_id = "ChatInstance"."id"
            AND ${search
              .split(/\s+/)
              .map((word) => {
                const wordLike = sequelize.escape(`%${word}%`)
                return `(u.first_names ILIKE ${wordLike} OR u.last_name ILIKE ${wordLike} OR u.username ILIKE ${wordLike})`
              })
              .join(' AND ')}
        )`),
      ],
    },
    order: [
      [sequelize.literal(`"ChatInstance"."activity_period"->>'startDate'`), 'DESC NULLS LAST'],
      ['courseId', 'DESC'],
    ],
    limit,
    offset,
  })

  const terms = generateTerms()

  const results: ChatInstanceSearchResult[] = chatInstances.map((chatInstance) => ({
    id: chatInstance.courseId as string,
    name: chatInstance.name,
    codes: [...new Set((chatInstance.courseUnits ?? []).map((unit) => unit.code))],
    terms: getTermsOf(chatInstance.courseActivityPeriod, terms),
    saveDiscussions: chatInstance.saveDiscussions ?? false,
  }))

  const response: ChatInstanceSearchResponse = { results, count }

  res.send(response)
})

const findCourse = async (courseId: string) => {
  const chatInstance = await ChatInstance.findOne({
    where: { courseId },
    attributes: ['id', 'courseId', 'name', 'usageLimit'],
  })

  if (!chatInstance) {
    throw ApplicationError.NotFound('Chat instance not found')
  }

  return chatInstance
}

const getApiKeyNamesByUser = async (userIds?: string[]) => {
  const apiKeys = await ApiKey.findAll({
    ...(userIds && { where: { userId: userIds } }),
    attributes: ['userId', 'name'],
    order: [['createdAt', 'ASC']],
  })

  const namesByUser = new Map<string, string[]>()
  apiKeys.forEach((apiKey) => namesByUser.set(apiKey.userId, [...(namesByUser.get(apiKey.userId) ?? []), apiKey.name]))

  return namesByUser
}

adminRouter.get('/courses/:courseId/participants', async (req, res) => {
  const chatInstance = await findCourse(req.params.courseId)
  const where = { chatInstanceId: chatInstance.id }

  const [responsibilities, enrolments, usages] = await Promise.all([
    Responsibility.findAll({ where, attributes: ['userId'] }),
    Enrolment.findAll({ where, attributes: ['userId'] }),
    UserChatInstanceUsage.findAll({ where, attributes: ['id', 'userId', 'usageCount', 'totalUsageCount'] }),
  ])

  // teacher role wins if the user is both responsible and enrolled
  const roles = new Map<string, CourseParticipant['role']>()
  enrolments.forEach((enrolment) => roles.set(enrolment.userId, 'student'))
  responsibilities.forEach((responsibility) => roles.set(responsibility.userId, 'teacher'))

  const userIds = [...roles.keys()]

  const [users, apiKeyNamesByUser] = await Promise.all([
    User.findAll({
      where: { id: userIds },
      attributes: ['id', 'username', 'firstNames', 'lastName', 'studentNumber', 'usage'],
    }),
    getApiKeyNamesByUser(userIds),
  ])

  const usageByUser = new Map(usages.map((usage) => [usage.userId, usage]))

  const participants: CourseParticipant[] = users
    .map((user) => {
      const usage = usageByUser.get(user.id)

      return {
        id: user.id,
        username: user.username,
        firstNames: user.firstNames,
        lastName: user.lastName,
        studentNumber: user.studentNumber ?? null,
        role: roles.get(user.id) as CourseParticipant['role'],
        courseUsageId: usage?.id ?? null,
        courseUsage: usage?.usageCount ?? 0,
        courseTotalUsage: usage?.totalUsageCount ?? 0,
        usage: user.usage ?? 0,
        apiKeyNames: apiKeyNamesByUser.get(user.id) ?? [],
      }
    })
    // users with API keys first, then teachers, then by course usage
    .sort((a, b) => {
      const hasKeys = Number(b.apiKeyNames.length > 0) - Number(a.apiKeyNames.length > 0)
      if (hasKeys !== 0) return hasKeys
      return a.role === b.role ? b.courseUsage - a.courseUsage : a.role === 'teacher' ? -1 : 1
    })

  const response: CourseParticipantsResponse = {
    course: {
      courseId: chatInstance.courseId as string,
      name: chatInstance.name,
      usageLimit: chatInstance.usageLimit,
    },
    participants,
  }

  res.send(response)
})

adminRouter.get('/api-users', async (_req, res) => {
  const apiKeyNamesByUser = await getApiKeyNamesByUser()

  const users = await User.findAll({
    where: { id: [...apiKeyNamesByUser.keys()] },
    attributes: ['id', 'username', 'firstNames', 'lastName', 'studentNumber', 'usage', 'weeklyModelUsage', 'budgetBonusPercent'],
  })

  const coursesByUser = await getActiveCourseMembershipsByUser(users.map((user) => user.id))

  const apiUsers: ApiUser[] = users
    .map((user) => ({
      id: user.id,
      username: user.username,
      firstNames: user.firstNames,
      lastName: user.lastName,
      studentNumber: user.studentNumber ?? null,
      usage: user.usage ?? 0,
      cost: usageCost(user.weeklyModelUsage ?? {}),
      budget: budgetOfCourses(coursesByUser.get(user.id) ?? [], user.budgetBonusPercent ?? null),
      apiKeyNames: apiKeyNamesByUser.get(user.id) ?? [],
    }))
    .sort((a, b) => b.apiKeyNames.length - a.apiKeyNames.length || b.usage - a.usage)

  res.send(apiUsers)
})

adminRouter.delete('/courses/:courseId/usage', async (req, res) => {
  const chatInstance = await findCourse(req.params.courseId)

  await UserChatInstanceUsage.update({ usageCount: 0, weeklyModelUsage: {} }, { where: { chatInstanceId: chatInstance.id } })

  res.status(204).send()
})

adminRouter.get('/azure-prices', async (_req, res) => {
  res.send(await getAzurePrices())
})

adminRouter.post('/azure-prices/refresh', async (_req, res) => {
  await checkAzurePrices()
  res.status(204).send()
})

adminRouter.get('/azure-price-alerts', async (_req, res) => {
  res.send(await getOpenPriceAlerts())
})

adminRouter.post('/azure-price-alerts/:id/acknowledge', async (req, res) => {
  const { user } = req as RequestWithUser<{ id: string }>
  await acknowledgePriceAlert(req.params.id, user.id)
  res.status(204).send()
})

adminRouter.post('/run-updater', async (_req, res) => {
  runUpdater()
  res.send('Updater started')
})

adminRouter.post('/changelog/clear-cache', (_req, res) => {
  expireChangelogCache()
  res.status(204).send()
})

export default adminRouter
