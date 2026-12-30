import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../config/database.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';

const router = Router();

const date = z.iso.date().refine(value => !value.startsWith('0000'));
// Directory filters come from client/src/features/people/PeoplePage.jsx. Require valid, ordered dates for business searches.
const search = z.object({
  mode: z.enum(['person', 'business']).default('person'),
  term: z.string().trim().min(2).max(254),
  businessId: z.guid().optional(),
  suggestBusinesses: z.boolean().optional(),
  from: date.optional(),
  to: date.optional(),
  offset: z.number().int().min(0).default(0),
}).refine(({ mode, from, to, businessId, suggestBusinesses }) =>
  mode === 'business' ? !from || !to || from <= to : !from && !to && !businessId && !suggestBusinesses);

// The directory shows a worker's overall average across businesses, including scores from private histories.
const ratings = `(SELECT json_build_object('count', COUNT(*), 'average', ROUND(AVG(rating),1))
                    FROM service_person_work_sessions
                   WHERE service_person_user_id=u.id AND rating IS NOT NULL) AS ratings`;

// Keep email queries out of URLs and logs. Only an exact email can match,
// and contact details are never returned to the directory or public profile.
// Match a name anywhere or a public ID from the start (at least four characters). POSITION treats % and _ literally.
function byPerson({ term, offset }) {
  return query(
    `SELECT u.id, u.full_name AS name, ${ratings}
       FROM users u
      WHERE u.is_active AND (LOWER(u.email)=LOWER($1) OR u.id::text=LOWER($1)
            OR (LENGTH($1)>=4 AND POSITION(LOWER($1) IN u.id::text)=1)
            OR POSITION(LOWER($1) IN LOWER(u.full_name))>0)
      ORDER BY (LOWER(u.email)=LOWER($1) OR u.id::text=LOWER($1)) DESC,
               LOWER(u.full_name)=LOWER($1) DESC, POSITION(LOWER($1) IN LOWER(u.full_name))=1 DESC,
               LOWER(u.full_name), u.id
      LIMIT 21 OFFSET $2`, [term, offset],
  );
}

// Suggest public listings even if nobody has shared work for the selected dates.
async function businessSuggestions(term) {
  const { rows } = await query(
    `SELECT id, name, area, city, category FROM businesses
      WHERE status='active' AND POSITION(LOWER($1) IN LOWER(name))>0
      ORDER BY LOWER(name)=LOWER($1) DESC, POSITION(LOWER($1) IN LOWER(name))=1 DESC,
               LOWER(name), city, area, id
      LIMIT 5`, [term],
  );
  return rows;
}

// A finished shift counts on every Dhaka day it overlaps. The exclusive end
// keeps a midnight clock-out off the next day. Only return calendar dates.
// The view in database/migrations/026_public_work_history.sql restricts results to shared histories.
// A selected branch adds its ID as $5. Group by member so a person with several matching jobs appears once.
function byBusiness({ term, offset, from, to, businessId }) {
  return query(
    `WITH bounds AS (
       SELECT $3::date::timestamp AT TIME ZONE 'Asia/Dhaka' AS since,
              ($4::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka' AS until
     ), matches AS (
       SELECT h.user_id, h.id, h.service_name, b.name AS business, b.area, b.city,
              (MAX(LEAST(w.ended_at, bounds.until) - INTERVAL '1 microsecond')
                AT TIME ZONE 'Asia/Dhaka')::date AS last_day,
              COUNT(*) FILTER (WHERE w.work_type='service') AS services
         FROM public_service_histories h
         JOIN businesses b ON b.id=h.business_id
         JOIN service_person_work_sessions w
           ON w.business_id=h.business_id AND w.service_person_user_id=h.user_id
         CROSS JOIN bounds
        WHERE b.status='active' AND POSITION(LOWER($1) IN LOWER(b.name))>0
          AND ($5::uuid IS NULL OR b.id=$5)
          AND w.ended_at<=statement_timestamp()
          AND (bounds.since IS NULL OR w.ended_at>bounds.since)
          AND (bounds.until IS NULL OR w.started_at<bounds.until)
        GROUP BY h.user_id, h.id, h.service_name, b.id
     )
     SELECT u.id, u.full_name AS name, ${ratings},
            json_agg(json_build_object(
              'id', m.id, 'business', m.business, 'role', m.service_name,
              'area', m.area, 'city', m.city, 'lastWorked', m.last_day, 'services', m.services
            ) ORDER BY LOWER(m.business)=LOWER($1) DESC, m.last_day DESC, m.business, m.id) AS experience
       FROM matches m JOIN users u ON u.id=m.user_id
      WHERE u.is_active
      GROUP BY u.id
      ORDER BY BOOL_OR(LOWER(m.business)=LOWER($1)) DESC, MAX(m.last_day) DESC, LOWER(u.full_name), u.id
      LIMIT 21 OFFSET $2`, [term, offset, from ?? null, to ?? null, businessId ?? null],
  );
}

router.post('/search', requireAuth, validate(z.object({ body: search })), async (req, res) => {
  const filters = req.validated.body;
  // Run the member query and any requested business suggestions together. Suggestions can exist without shared work.
  const [{ rows }, businesses] = await Promise.all([
    filters.mode === 'business' ? byBusiness(filters) : byPerson(filters),
    filters.suggestBusinesses ? businessSuggestions(filters.term) : undefined,
  ]);
  // Both searches request 21 rows. Return 20 and use the extra row to decide whether to offer Show more.
  res.set('Cache-Control', 'private, no-store').json({ data: rows.slice(0, 20), more: rows.length > 20, businesses });
});

// Public profile for /people/:id and the experience card QR code. The star counts run from five down to one.
router.get('/:id', validate(z.object({ params: z.object({ id: z.guid() }) })), async (req, res) => {
  // Ratings survive a seat change or a private history. Only explicitly public
  // histories can supply role, business and experience links here.
  const { rows: [profile] } = await query(
    `SELECT u.id, u.full_name AS name,
            (SELECT json_build_object('count', COUNT(*), 'average', ROUND(AVG(rating),1),
                    'stars', ARRAY[COUNT(*) FILTER (WHERE rating=5), COUNT(*) FILTER (WHERE rating=4),
                                   COUNT(*) FILTER (WHERE rating=3), COUNT(*) FILTER (WHERE rating=2),
                                   COUNT(*) FILTER (WHERE rating=1)])
               FROM service_person_work_sessions
              WHERE service_person_user_id=u.id AND rating IS NOT NULL) AS ratings,
            ARRAY(SELECT json_build_object('id', sp.id, 'business', b.name, 'role', sp.service_name)
                    FROM public_service_histories sp JOIN businesses b ON b.id=sp.business_id
                   WHERE sp.user_id=u.id AND b.status='active' ORDER BY b.name) AS experience
       FROM users u WHERE u.id=$1 AND u.is_active`, [req.params.id],
  );
  if (!profile) return res.status(404).json({ message: 'This profile is unavailable.' });
  res.set('Cache-Control', 'no-store').json(profile);
});

export default router;
