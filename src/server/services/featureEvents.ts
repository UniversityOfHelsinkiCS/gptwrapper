import type { User } from '@shared/user'
import type { FeatureEvent } from '../../shared/featureEvents'
import logger from '../util/logger'

/** Writes one `FeatureEvent` log line (see `FeatureEventSchema`). Never add the user or the course here. */
export const recordFeatureEvent = (event: FeatureEvent, user: User | undefined = undefined) => {
  if (user) {
    logger.info('FeatureEvent', { ...event, isAdmin: Boolean(user?.isAdmin), isEmployee: Boolean(user?.isEmployee), isStudent: Boolean(user?.iamGroups.find((a) => a.match(/hy-\w*-students/gm))) })
  }
  // replicate old so tests don't break
  else {
    logger.info('FeatureEvent', event)
  }
}
