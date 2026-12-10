// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('node-cron', () => ({ default: { schedule: vi.fn() } }))
vi.mock('../db/models', () => ({
  User: { update: vi.fn(), count: vi.fn() },
  UserChatInstanceUsage: { update: vi.fn(), count: vi.fn() },
}))
vi.mock('../updater', () => ({ run: vi.fn() }))
vi.mock('./logger', () => ({ default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() } }))
vi.mock('../services/azurePricing/checkAzurePrices', () => ({ checkAzurePrices: vi.fn() }))

import cron from 'node-cron'
import { User, UserChatInstanceUsage } from '../db/models'
import { checkAzurePrices } from '../services/azurePricing/checkAzurePrices'
import logger from './logger'
import setupCron, { AZURE_PRICE_CHECK_CRON, resetUsage, runAzurePriceCheck } from './cron'

describe('Azure price check', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('is scheduled daily', async () => {
    await setupCron()

    expect(cron.schedule).toHaveBeenCalledWith(AZURE_PRICE_CHECK_CRON, runAzurePriceCheck)
  })

  test('logs a failed check instead of throwing', async () => {
    vi.mocked(checkAzurePrices).mockRejectedValue(new Error('down'))

    await expect(runAzurePriceCheck()).resolves.toBeUndefined()
    expect(logger.error).toHaveBeenCalled()
  })
})

const updatedValues = (update: unknown) => vi.mocked(update as typeof User.update).mock.calls.map(([values]) => values)

describe('resetUsage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  test('empties the weekly usage by model of users and course usage rows, not the totals', async () => {
    await resetUsage()

    expect(updatedValues(User.update)).toContainEqual({ weeklyModelUsage: {} })
    expect(updatedValues(UserChatInstanceUsage.update)).toContainEqual({ weeklyModelUsage: {} })
    for (const values of [...updatedValues(User.update), ...updatedValues(UserChatInstanceUsage.update)]) {
      expect(values).not.toHaveProperty('totalModelUsage')
    }
  })

  test('still resets the token counters as before', async () => {
    await resetUsage()

    expect(updatedValues(User.update)).toContainEqual(expect.objectContaining({ usage: 0 }))
    expect(updatedValues(UserChatInstanceUsage.update)).toContainEqual({ usageCount: 0 })
  })

  test('returns how many users and course usage rows had usage before the reset', async () => {
    vi.mocked(User.count).mockResolvedValue(4 as any)
    vi.mocked(UserChatInstanceUsage.count).mockResolvedValue(9 as any)

    expect(await resetUsage()).toEqual({ users: 4, courseUsages: 9 })
  })
})
