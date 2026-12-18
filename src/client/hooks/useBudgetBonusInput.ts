import { useState } from 'react'

import { BudgetBonusPercentSchema, MAX_BUDGET_BONUS_PERCENT } from '@shared/course'

/** A budget bonus percent field: digits only, capped at the maximum, and an empty field means no bonus (null). */
export const useBudgetBonusInput = (initial: number | null) => {
  const [percent, setPercent] = useState<number | null>(initial)

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const digits = event.target.value.replace(/\D/g, '')
    const next = digits ? Number(digits) : null
    if (next !== null && next > MAX_BUDGET_BONUS_PERCENT) return
    setPercent(next)
  }

  return { percent, value: percent === null ? '' : String(percent), parsed: BudgetBonusPercentSchema.safeParse(percent), handleChange, setPercent }
}
