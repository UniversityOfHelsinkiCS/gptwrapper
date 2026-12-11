import { useMutation } from '@tanstack/react-query'

import apiClient from '../util/apiClient'

/** Sets a user's own bonus to the weekly budget, in percent; null removes it. */
const useUserBudgetBonusMutation = () =>
  useMutation({
    mutationFn: async ({ userId, budgetBonusPercent }: { userId: string; budgetBonusPercent: number | null }) => {
      const res = await apiClient.put<{ id: string; budgetBonusPercent: number | null }>(`/admin/users/${userId}/budget-bonus`, { budgetBonusPercent })
      return res.data
    },
  })

export default useUserBudgetBonusMutation
