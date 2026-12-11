import useCurrentUser from './useCurrentUser'

/** The server's `USAGE_ENFORCEMENT`, from the logged-in user. Undefined while loading. */
const useUsageEnforcement = () => useCurrentUser().user?.usageEnforcement

/** Whether token limits are enforced. False while loading, so token-only UI does not flash under cost. */
export const useTokensEnforced = () => useUsageEnforcement() === 'tokens'

export default useUsageEnforcement
