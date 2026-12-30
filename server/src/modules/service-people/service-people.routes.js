import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, optionalAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { rateService, receivedServices } from './service-ratings.js';
import { changeDuty, employeeRecords, myHistory, publicExperience, setFormerVisibility, setVisibility } from './work-history.js';
import { getServicePeople, configureServicePeople, assignServicePerson, acceptServicePerson, respondToBooking, bookServicePerson, updateServicePersonStatus, listMyServicePeople, removeServicePerson, getServicePersonStatistics, updateServicePersonWage } from './service-people.controller.js';

const router = Router();
const person = z.object({ id: z.guid() });
router.get('/service-people/received', requireAuth, receivedServices);
// The URL identifies the session. requireAuth supplies the customer ID and Zod checks the score before rateService runs.
router.post('/service-people/sessions/:id/rating', requireAuth, validate(z.object({
  params: person, body: z.object({ rating: z.number().int().min(1).max(5) }),
})), rateService);
router.get('/service-people/history', requireAuth, myHistory);
router.patch('/service-people/history/:businessId/visibility', requireAuth, validate(z.object({
  params: z.object({ businessId: z.guid() }), body: z.object({ visible: z.boolean() }),
})), setFormerVisibility);
// Public visitors can read shared work. publicExperience in work-history.js checks the published histories view.
router.get('/service-people/:id/experience', validate(z.object({ params: person })), publicExperience);
router.patch('/service-people/:id/visibility', requireAuth, validate(z.object({
  params: person, body: z.object({ visible: z.boolean() }),
})), setVisibility);
router.patch('/service-people/:id/duty', requireAuth, validate(z.object({
  params: person, body: z.object({ duty: z.literal('store').nullable() }),
})), changeDuty);
router.get('/businesses/:businessId/employees', requireAuth, validate(z.object({
  params: z.object({ businessId: z.guid() }),
})), employeeRecords);
router.get('/service-people/mine', requireAuth, listMyServicePeople);
router.get('/businesses/:businessId/service-people', optionalAuth, getServicePeople);
router.put('/businesses/:businessId/service-people/config', requireAuth, configureServicePeople);
router.post('/businesses/:businessId/service-people', requireAuth, assignServicePerson);
router.delete('/businesses/:businessId/service-people/:id', requireAuth, removeServicePerson);
router.get('/businesses/:businessId/service-people/:id/statistics', requireAuth, getServicePersonStatistics);
router.patch('/businesses/:businessId/service-people/:id/wage', requireAuth, updateServicePersonWage);
router.post('/service-people/:id/accept', requireAuth, acceptServicePerson);
router.post('/service-people/:id/booking/:decision', requireAuth, validate(z.object({
  params: person.extend({ decision: z.enum(['accept','reject']) }),
  body: z.object({ bookingId: z.guid() }),
})), respondToBooking);
router.post('/service-people/:id/book', requireAuth, bookServicePerson);
router.patch('/service-people/:id/status', requireAuth, updateServicePersonStatus);
router.use((error, req, res, next) => {
  if (error.constraint === 'one_active_service_clock') {
    return res.status(409).json({ message: 'Finish your work at the other shop before starting here.' });
  }
  next(error);
});
export default router;
