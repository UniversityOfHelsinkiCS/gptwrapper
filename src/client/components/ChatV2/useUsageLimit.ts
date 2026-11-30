import { useEffect } from 'react'
import { FREE_MODEL, isFreeModel, type ValidModelName } from '../../../config'
import type { UserStatus } from '../../types'

/**
 * What the user's weekly usage allows in the chat. Under token enforcement, a user at the limit is moved to the free
 * model (`tokenLimitExceeded`), also when they open a conversation saved with another model. Under cost enforcement no
 * model is free: at the budget limit sending is blocked until `budgetResetsAt` (ISO time), and the model is left as it is.
 */
export const useUsageLimit = (userStatus: UserStatus | undefined, model: ValidModelName, setModel: (model: ValidModelName) => void) => {
  const limitReached = !!userStatus && userStatus.usage >= userStatus.limit
  const tokenLimitExceeded = limitReached && userStatus.mode !== 'cost'
  const budgetResetsAt = limitReached && userStatus.mode === 'cost' ? userStatus.resetsAt : null

  useEffect(() => {
    if (tokenLimitExceeded && !isFreeModel(model)) setModel(FREE_MODEL)
  }, [tokenLimitExceeded, model])

  return { tokenLimitExceeded, budgetResetsAt }
}
