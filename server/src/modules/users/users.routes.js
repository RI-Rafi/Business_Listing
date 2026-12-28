import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';

const router = Router();

// Keep email queries out of URLs and logs. Only an exact email can match,
// and contact details are never returned to the directory or public profile.
router.post('/search', requireAuth, validate(z.object({
  body: z.object({ term: z.string().trim().min(2).max(254), offset: z.number().int().nonnegative().default(0) }),
})), async (req, res) => {
  const { term, offset } = req.validated.body;
  const { rows } = await query(
    `SELECT u.id, u.full_name AS name,
            (SELECT json_build_object('count', COUNT(*), 'average', ROUND(AVG(rating),1))
               FROM service_person_work_sessions
              WHERE service_person_user_id=u.id AND rating IS NOT NULL) AS ratings
       FROM users u
      WHERE u.is_active AND (LOWER(u.email)=LOWER($1) OR u.id::text=LOWER($1)
            OR POSITION(LOWER($1) IN LOWER(u.full_name))>0)
      ORDER BY (LOWER(u.email)=LOWER($1) OR u.id::text=LOWER($1)) DESC, LOWER(u.full_name), u.id
      LIMIT 21 OFFSET $2`, [term, offset],
  );
  res.set('Cache-Control', 'private, no-store').json({ data: rows.slice(0, 20), more: rows.length > 20 });
});

router.get('/:id', validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res) => {
  // Ratings survive a seat change or a private history. Only explicitly public
  // assignments can supply role, business and experience links here.
  const { rows: [profile] } = await query(
    `SELECT u.id, u.full_name AS name,
            (SELECT json_build_object('count', COUNT(*), 'average', ROUND(AVG(rating),1),
                    'stars', ARRAY[COUNT(*) FILTER (WHERE rating=5), COUNT(*) FILTER (WHERE rating=4),
                                   COUNT(*) FILTER (WHERE rating=3), COUNT(*) FILTER (WHERE rating=2),
                                   COUNT(*) FILTER (WHERE rating=1)])
               FROM service_person_work_sessions
              WHERE service_person_user_id=u.id AND rating IS NOT NULL) AS ratings,
            ARRAY(SELECT json_build_object('id', sp.id, 'business', b.name, 'role', sp.service_name)
                    FROM business_service_people sp JOIN businesses b ON b.id=sp.business_id
                   WHERE sp.user_id=u.id AND sp.history_public AND sp.accepted_at IS NOT NULL
                     AND b.status='active' ORDER BY b.name) AS experience
       FROM users u WHERE u.id=$1 AND u.is_active`, [req.params.id],
  );
  if (!profile) return res.status(404).json({ message: 'This profile is unavailable.' });
  res.set('Cache-Control', 'no-store').json(profile);
});

export default router;
