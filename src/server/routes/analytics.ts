import express from 'express'
import { FeatureEventSchema } from '../../shared/featureEvents'
import { recordFeatureEvent } from '../services/featureEvents'
import { RequestWithUser } from '../types'

const analyticsRouter = express.Router()

// Feature events are anonymous, but a boolean of isAdmin, isEmployee and isStudent are recorded
analyticsRouter.post('/events', (req, res) => {
  const { user } = req as RequestWithUser
  const event = FeatureEventSchema.parse(req.body)
  recordFeatureEvent(event, user)
  res.status(204).end()
})

export default analyticsRouter
