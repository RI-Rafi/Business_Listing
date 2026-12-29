import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { workReport, workThrough } from '../src/modules/service-people/work-report.js';

test('a running shift earns only its portion of each Dhaka month and keeps the reviewed amount after clock-out', () => {
  const through = new Date('2026-12-01T18:30:00Z');
  const assignment = { duty_kind:'store', duty_started_at:'2026-11-30T17:30:00Z', hourly_wage:'120.00' };
  const closed = {
    started_at:assignment.duty_started_at, ended_at:'2026-12-01T19:00:00Z',
    worked_seconds:91800, hourly_wage:'120.00', work_type:'store',
  };
  const totals = rows => workReport(rows, through, true).months.map(m => [m.key, m.seconds, m.pay]);
  const expected = [['2026-12',88200,294000], ['2026-11',1800,6000]];
  assert.deepEqual(totals(workThrough([], assignment, through)), expected);
  assert.deepEqual(totals(workThrough([closed], null, through)), expected);
  assert.deepEqual(totals(workThrough([], assignment, new Date('2026-11-30T17:00:00Z')))[0].slice(1), [0,0]);
});

test('service pay stops at the deadline and a paused sales shift resumes without double counting', () => {
  const person = { status:'busy', service_started_at:'2026-12-03T10:00:00Z',
    status_until:'2026-12-03T10:15:00Z', hourly_wage:120 };
  const pay = (through, duty_kind) => workReport(workThrough([], { ...person, duty_kind }, through), through, true).months[0].pay;
  assert.equal(pay('2026-12-03T10:05:00Z', 'selling'), 1000);
  assert.equal(pay('2026-12-03T10:30:00Z'), 3000);
  assert.equal(pay('2026-12-03T10:30:00Z', 'selling'), 6000);
});

test('Dhaka month boundary, historical rates, daily rounding and privacy', () => {
  const start = '2026-11-30T17:30:00Z';
  const now = '2026-12-01T12:00:00Z';
  const rows = [
    { work_type: 'store', started_at: start, ended_at: '2026-11-30T18:30:00Z', worked_seconds: 3600, hourly_wage: '120.00' },
    { work_type: 'service', started_at: '2026-12-01T05:00:00Z', worked_minutes: 20, hourly_wage: '200.00', customer_name: 'Test' },
    { work_type: 'selling', started_at: '2026-12-01T08:00:00Z', worked_seconds: 1200, hourly_wage: '200.00' },
  ];
  const report = workReport(rows, now, true);
  assert.equal(report.seconds, 6000);
  assert.equal(report.jobs, 1);
  assert.deepEqual(report.months.map(m => [m.key, m.seconds, m.pay]), [['2026-12',4200,19333], ['2026-11',1800,6000]]);
  assert.equal(report.months[0].days[0].pay, 19333);
  const running = workReport([{ ...rows[0], active: true }], now, true);
  assert.deepEqual(running.months.map(m => [m.pay, m.completedPay]), [[6000,0], [6000,0]]);
  assert.doesNotMatch(JSON.stringify(workReport(rows, now)), /"pay"|"customer"|"rate"/);
  assert.deepEqual(workReport([], '2027-01-01').months.map(m => m.key), ['2027-01','2026-12']);
});

test('short shifts keep their original rates and accumulate before daily rounding', () => {
  const now = '2026-12-23T12:00:00Z';
  const sessions = [
    { started_at: '2026-12-23T08:04:31Z', worked_seconds: 10, hourly_wage: '0.06', work_type: 'store' },
    { started_at: '2026-12-23T08:04:42Z', worked_seconds: 6, hourly_wage: '0.06', work_type: 'selling' },
  ];
  const month = () => workReport(sessions, now, true).months[0];
  assert.equal(month().seconds, 16);
  assert.equal(month().completedPay, 0);
  // Each period on its own rounds to zero. Together they earn one poisha.
  sessions.push({ started_at: '2026-12-23T09:00:00Z', worked_seconds: 75, hourly_wage: '0.23', work_type: 'store' });
  assert.equal(month().completedPay, 1);
});

test('service invitations, shifts, bookings, owner pay and public experience', {
  skip: process.env.SERVICE_HISTORY_TEST_DB !== '1',
}, async t => {
  process.env.JWT_SECRET = randomUUID();
  process.env.SSLCOMMERZ_STORE_ID = 'test';
  process.env.SSLCOMMERZ_STORE_PASSWORD = 'test-password';
  process.env.SSLCOMMERZ_IS_SANDBOX = 'true';
  process.env.SERVER_PUBLIC_URL = 'https://api.example.com';
  const { pool } = await import('../src/config/database.js');
  const app = (await import('../src/app.js')).default;
  const db = await pool.connect();
  t.after(async () => {
    try { await db.query('ROLLBACK'); }
    finally { db.release(true); await pool.end(); }
  });
  await db.query('BEGIN; SET LOCAL search_path=pg_temp');
  // Session validation reads this table even for users who never reset a password.
  await db.query('CREATE TEMP TABLE account_password_security (user_id uuid PRIMARY KEY, session_version integer DEFAULT 0)');
  for (const table of ['businesses','business_subscriptions','business_service_people','advance_service_bookings','service_booking_cooldowns','service_person_work_sessions','users','notifications','user_activities']) {
    // Let 020 install its named partial index just once. LIKE INCLUDING ALL
    // otherwise copies the live index under a new, generated name.
    if (table === 'business_service_people') {
      await db.query(`CREATE TEMP TABLE business_service_people (
        LIKE public.business_service_people INCLUDING ALL EXCLUDING INDEXES,
        PRIMARY KEY (id), UNIQUE (business_id,user_id), UNIQUE (business_id,seat_number))`);
    } else await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  const migration = await readFile(new URL('../../database/migrations/020_service_history.sql', import.meta.url), 'utf8');
  await db.query(migration.replace('BEGIN;', '').replace('COMMIT;', '')
    .replaceAll('record_completed_service_person_work()', 'pg_temp.record_completed_service_person_work()'));
  const salaries = await readFile(new URL('../../database/migrations/021_salary_payments.sql', import.meta.url), 'utf8');
  await db.query(salaries.replace('BEGIN;', '').replace('COMMIT;', '').replace('CREATE TABLE', 'CREATE TEMP TABLE'));
  const demos = await readFile(new URL('../../database/migrations/022_salary_demos.sql', import.meta.url), 'utf8');
  await db.query(demos.replace('BEGIN;', '').replace('COMMIT;', '').replace('CREATE TABLE', 'CREATE TEMP TABLE'));
  const sandbox = await readFile(new URL('../../database/migrations/023_salary_sandbox.sql', import.meta.url), 'utf8');
  await db.query(sandbox.replace('BEGIN;', '').replace('COMMIT;', ''));
  const balances = await readFile(new URL('../../database/migrations/024_salary_test_balances.sql', import.meta.url), 'utf8');
  await db.query(balances.replace('CREATE TABLE', 'CREATE TEMP TABLE'));
  const ratings = await readFile(new URL('../../database/migrations/025_service_ratings.sql', import.meta.url), 'utf8');
  await db.query(ratings.replace('BEGIN;', '').replace('COMMIT;', ''));
  const shares = await readFile(new URL('../../database/migrations/026_public_work_history.sql', import.meta.url), 'utf8');
  await db.query(shares.replace('BEGIN;', '').replace('COMMIT;', '')
    .replace('CREATE TABLE', 'CREATE TEMP TABLE').replace('CREATE OR REPLACE VIEW', 'CREATE TEMP VIEW')
    .replaceAll('clear_former_history_share()', 'pg_temp.clear_former_history_share()'));
  t.mock.method(pool, 'query', (sql, args) => db.query(sql, args));
  const tx = { BEGIN: 'SAVEPOINT action', COMMIT: 'RELEASE SAVEPOINT action', ROLLBACK: 'ROLLBACK TO SAVEPOINT action' };
  t.mock.method(pool, 'connect', async () => ({
    query: (sql, args) => db.query(tx[sql] || sql, args), release() {},
  }));

  const [owner, worker, customer] = (await db.query(
    `INSERT INTO users(full_name,email,password_hash) VALUES
      ('Owner','owner@example.com','x'),('Staff','staff@example.com','x'),('Buyer','buyer@example.com','x') RETURNING id`
  )).rows.map(r => r.id);
  const [shop, second] = (await db.query(
    `INSERT INTO businesses(owner_id,name,slug,category,status,service_seat_count) VALUES
      ($1,'Salon','salon','Salon','active',0),($2,'Books','books','Books','active',2) RETURNING id`,
    [owner,customer])).rows.map(r => r.id);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const http = globalThis.fetch;
  async function api(user, path, method='GET', body, expected=200) {
    const response = await http(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(user && { Authorization: 'Bearer ' + jwt.sign({sub:user}, process.env.JWT_SECRET) }) },
      body: JSON.stringify(body),
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(result));
    return result;
  }
  const assignment = { serviceName:'Stylist',email:'staff@example.com',seatNumber:1,hourlyWage:120 };
  const path = '/businesses/' + shop;
  const staff = path + '/service-people';
  const self = await api(owner, staff, 'POST', { ...assignment, email: 'OWNER@example.com' }, 400);
  assert.match(self.message, /another account/);
  assert.match((await api(owner, staff, 'POST', assignment, 400)).message, /seat limit/);
  assert.equal((await db.query('SELECT * FROM notifications')).rowCount, 0);
  await api(owner, staff + '/config', 'PUT', { required: false, seatCount: 2 });
  assert.equal((await api(owner, staff)).settings.seatCount, 2);
  await api(owner, staff, 'POST', assignment, 201);
  const id = (await api(owner, staff)).data[0].id;
  const invitations = await db.query("SELECT user_id, data FROM notifications WHERE type='service_person_invitation'");
  assert.equal(invitations.rowCount, 1);
  assert.equal(invitations.rows[0].user_id, worker);
  assert.equal(invitations.rows[0].data.servicePersonId, id);
  assert.equal((await api(worker, '/service-people/mine')).data[0].status, 'pending');
  const me = '/service-people/' + id;
  const employees = path + '/employees';
  const duty = (value, expected) => api(worker, me+'/duty','PATCH',{duty:value},expected);
  const history = () => api(worker,'/service-people/history');
  assert.equal((await api(owner, employees)).data.length, 0);
  await duty('store',409);
  await api(worker, me+'/accept','POST');
  assert.equal((await api(customer,staff)).data[0].status,'unavailable');
  await api(customer,me+'/book','POST',undefined,409);
  await duty('selling',400);
  await api(owner, staff, 'POST', assignment,409);
  await api(worker, employees,'GET',undefined,404);
  await api(customer, employees,'GET',undefined,404);
  await api(null, employees,'GET',undefined,401);
  await api(worker, staff+'/'+id+'/wage','PATCH',{hourlyWage:999},404);
  await api(null, me+'/experience','GET',undefined,404);
  await api(owner, me+'/visibility','PATCH',{visible:true},404);
  await duty('store');
  await duty('store',409);
  await api(owner,staff+'/'+id+'/wage','PATCH',{hourlyWage:400},409);
  await api(owner,staff+'/'+id,'DELETE',undefined,409);
  const other = (await db.query(`INSERT INTO business_service_people(business_id,user_id,service_name,accepted_at,status)
    VALUES ($1,$2,'Clerk',NOW(),'available') RETURNING id`,[second,worker])).rows[0];
  await db.query('SAVEPOINT overlap');
  await api(worker,'/service-people/'+other.id+'/duty','PATCH',{duty:'store'},409);
  await db.query('ROLLBACK TO SAVEPOINT overlap');
  const booking = async () => (await api(worker,staff)).data[0].booking_id;
  await t.test('scheduled reservations also respect clock-out and the current response time', async () => {
    await db.query('SAVEPOINT scheduled');
    try {
      const { processNextBooking } = await import('../src/modules/subscriptions/booking-worker.js');
      async function schedule() {
        await db.query(`INSERT INTO business_subscriptions (business_id,customer_id,booking_at,booking_items)
          VALUES ($1,$2,now(),$3) ON CONFLICT (business_id,customer_id)
          DO UPDATE SET booking_at=now(),booking_items=EXCLUDED.booking_items`,
          [shop,customer,JSON.stringify([{kind:'service',name:'Stylist',id,quantity:1}])]);
        assert.equal(await processNextBooking(),true);
      }
      await duty(null);
      await schedule();
      assert.equal((await api(customer,staff)).data[0].status,'unavailable');
      await duty('store');
      await schedule();
      assert.equal((await api(customer,staff)).data[0].status,'booked');
      const notices = await db.query("SELECT message FROM notifications WHERE type='subscription_booking'");
      assert.ok(notices.rows.some(row => row.message.includes('1 minute')));
    } finally { await db.query('ROLLBACK TO SAVEPOINT scheduled'); }
  });
  await t.test('owner windows, provider decisions, stale requests and per-customer cooldowns', async () => {
    await db.query('SAVEPOINT decisions');
    try {
      const config = seconds => ({ required: true, seatCount: 2, responseSeconds: seconds });
      assert.equal((await api(customer,staff)).settings.responseSeconds,60);
      assert.equal((await api(customer,staff)).data[0].status,'available');
      await api(owner,staff+'/config','PUT',config(90),400);
      await api(worker,staff+'/config','PUT',config(30),404);
      const decide = (decision,bookingId,status=200) => api(worker,me+'/booking/'+decision,'POST',{bookingId},status);
      for (const seconds of [30,120,60]) {
        await api(owner,staff+'/config','PUT',config(seconds));
        await api(customer,me+'/book','POST');
        const {data:[p],serverTime}=await api(worker,staff);
        assert.equal(p.customer_name,'Buyer');
        assert.equal((await api(null,staff)).data[0].customer_name,null);
        assert.ok(Math.abs(Date.parse(p.booking_expires_at)-serverTime-seconds*1000)<5000);
        await duty(null,409);
        await db.query("UPDATE business_service_people SET booking_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[id]);
        await decide('reject',p.booking_id,410);
        assert.equal((await api(customer,staff)).data[0].blocked_until,null);
      }
      for (const minutes of [2,5,10,15,20,25,30,30]) {
        await api(customer,me+'/book','POST');
        const current = await booking();
        await api(customer,me+'/booking/reject','POST',{bookingId:current},410);
        await decide('reject',current);
        const {data:[person],serverTime}=await api(customer,staff);
        assert.ok(Math.abs(Date.parse(person.blocked_until)-serverTime-minutes*60000)<5000);
        assert.equal(person.status,'available');
        assert.equal((await api(null,staff)).data[0].blocked_until,null);
        await api(customer,me+'/book','POST',undefined,409);
        if (minutes===2) {
          await api(owner,me+'/book','POST');
          await decide('reject',current,410);
          await decide('accept',current,410);
          await decide('reject',await booking());
        }
        await db.query('UPDATE service_booking_cooldowns SET blocked_until=NOW() WHERE customer_id=$1',[customer]);
      }
      await api(customer,me+'/book','POST');
      const current=await booking();
      await decide('accept',current);
      await decide('reject',current,410);
      assert.equal((await db.query('SELECT customer_id FROM service_booking_cooldowns')).rows[0].customer_id,owner);
      assert.equal((await db.query('SELECT * FROM service_booking_cooldowns WHERE customer_id=$1',[customer])).rowCount,0);
    } finally { await db.query('ROLLBACK TO SAVEPOINT decisions'); }
  });
  await db.query("UPDATE business_service_people SET duty_started_at=clock_timestamp()-interval '10 minutes' WHERE id=$1",[id]);
  await duty(null);
  await api(customer,me+'/book','POST',undefined,409);
  await duty('store');
  await api(customer,me+'/book','POST');
  await api(worker,me+'/booking/accept','POST',{bookingId:await booking()});
  await api(worker,me+'/status','PATCH',{status:'present',minutes:10});
  const running = (await db.query('SELECT * FROM business_service_people WHERE id=$1',[id])).rows[0];
  assert.equal(running.duty_started_at,null);
  assert.equal(running.duty_kind,'store');
  const received = '/service-people/received';
  assert.deepEqual((await api(customer,received)).data, []);
  await duty(null,409);
  await db.query("UPDATE business_service_people SET service_started_at=statement_timestamp()-interval '7 minutes', status_until=statement_timestamp()-interval '2 minutes' WHERE id=$1",[id]);
  const services = (await api(customer, received)).data;
  assert.equal(services.length, 1);
  assert.equal(services[0].rating, null);
  const result = await api(owner,employees);
  const employee = result.data[0];
  assert.equal(employee.email,'staff@example.com');
  assert.equal(employee.jobs,1);
  assert.ok(employee.seconds>=1020 && employee.seconds<1050, 'Timed seconds ' + employee.seconds);
  assert.ok(employee.months[0].pay>0);
  await duty(null);
  const completed = await db.query('SELECT * FROM service_person_work_sessions WHERE business_id=$1 ORDER BY created_at',[shop]);
  assert.equal(completed.rowCount,4);
  const job = completed.rows.find(r => r.work_type==='service');
  assert.equal(job.worked_seconds,300);
  assert.equal(job.customer_name,'Buyer');
  assert.equal(job.service_name,'Stylist');
  assert.ok(job.booking_accepted_at);
  await t.test('only the original customer can rate a completed service, once', async () => {
    const rate = (who, rating, status, session=job.id) =>
      api(who, '/service-people/sessions/'+session+'/rating', 'POST', { rating }, status);
    assert.deepEqual((await api(worker,received)).data, []);
    assert.equal(services[0].id,job.id);
    assert.equal((await api(customer,staff)).data[0].unrated.id,job.id);
    assert.equal((await api(null,staff)).data[0].unrated,null);
    await rate(null,4,401);
    await rate(worker,5,409);
    await rate(owner,1,409);
    await rate(customer,5,409,completed.rows.find(r=>r.work_type==='store').id);
    for (const bad of [0, 6, 3.5, '5']) await rate(customer,bad,400);
    assert.equal((await rate(customer,4)).rating,4);
    await rate(customer,1,409);
    assert.equal((await api(customer,received)).data[0].rating,4);
    assert.equal((await api(customer,staff)).data[0].unrated,null);
    assert.deepEqual((await api(null,staff)).data[0].ratings,{count:1,average:4});
    await api(null,me+'/experience','GET',undefined,404);
  });
  await t.test('member search excludes disabled accounts and returns no contact details or private work', async () => {
    const search = (term, user=owner, status=200) => api(user,'/users/search','POST',{term},status);
    await search('staff',null,401);
    await search('  ',owner,400);
    await db.query("INSERT INTO users(full_name,email,password_hash,is_active) VALUES ('Staff Two','hidden@example.com','x',false)");
    for (const term of ['TaF','STAFF@example.com',worker.toUpperCase()]) {
      assert.deepEqual((await search(term)).data,[{id:worker,name:'Staff',ratings:{count:1,average:4}}]);
    }
    assert.deepEqual((await search('@example.com')).data,[]);
    assert.deepEqual((await search('%%')).data,[]);
    assert.equal((await search('buyer', worker)).data[0].id,customer);
    assert.deepEqual(await api(null,'/users/'+worker), {
      id:worker, name:'Staff', ratings:{count:1,average:4,stars:[0,1,0,0,0]}, experience:[],
    });
  });
  await t.test('manual completion is rateable and a private second business affects only the overall score', async () => {
    await db.query('SAVEPOINT second_rating');
    try {
      const seat = '/service-people/' + other.id;
      await api(worker,seat+'/duty','PATCH',{duty:'store'});
      await api(owner,seat+'/book','POST');
      const bookingId=(await api(worker,'/service-people/mine')).data.find(row=>row.id===other.id).booking_id;
      await api(worker,seat+'/booking/accept','POST',{bookingId});
      await api(worker,seat+'/status','PATCH',{status:'present',minutes:10});
      assert.deepEqual((await api(owner,received)).data,[]);
      await api(worker,seat+'/status','PATCH',{status:'available'});
      const [service] = (await api(owner,received)).data;
      assert.equal(service.business,'Books');
      assert.equal(service.rating,null);
      await api(owner,'/service-people/sessions/'+service.id+'/rating','POST',{rating:5});
      const profile = await api(null,'/users/'+worker);
      assert.deepEqual(profile.ratings,{count:2,average:4.5,stars:[1,1,0,0,0]});
      assert.deepEqual(profile.experience,[]);
      assert.deepEqual((await api(null,staff)).data[0].ratings,{count:1,average:4});
      assert.deepEqual((await api(null,'/businesses/'+second+'/service-people')).data[0].ratings,{count:1,average:5});
    } finally {
      await db.query('ROLLBACK TO SAVEPOINT second_rating');
    }
  });
  const before = (await api(owner, employees)).data[0].months[0].pay;
  await api(owner,staff+'/'+id+'/wage','PATCH',{hourlyWage:240});
  const after = (await api(owner,employees)).data[0];
  assert.equal(after.months[0].pay,before);
  assert.equal(Number(after.hourly_wage),240);
  assert.equal((await api(owner,staff+'/'+id+'/statistics')).monthlyWage,before/100);
  assert.equal((await api(customer,'/businesses/'+second+'/employees')).data[0].seconds,0);
  const mine = await history();
  assert.doesNotMatch(JSON.stringify(mine), /"pay"|"customer"|"rate"|hourly_wage|Buyer/);
  assert.equal(mine.data.find(r=>r.id===id).jobs,1);
  await api(worker,me+'/visibility','PATCH',{visible:true});
  const experience = await api(null,me+'/experience');
  assert.deepEqual(experience.ratings,{count:1,average:4});
  assert.deepEqual(mine.data.find(r=>r.id===id).ratings,experience.ratings);
  assert.deepEqual((await api(null,'/users/'+worker)).experience,[{id,business:'Salon',role:'Stylist'}]);
  assert.equal(experience.jobs.length,1);
  assert.equal(experience.seconds,after.seconds);
  assert.doesNotMatch(JSON.stringify(experience), /"pay"|email|customer|hourly_wage|Buyer|started_at/);
  await t.test('owners can pay during a shift, then pay only the time earned since that review', async () => {
    await db.query('SAVEPOINT active_salary');
    const route = '/payments/salary';
    const monthly = async () => (await api(customer,'/businesses/'+second+'/employees')).data[0].months[0];
    const target = { businessId:second, workerId:worker, month:(await monthly()).key };
    const preview = () => api(customer,route+'/quote','POST',target);
    const cash = (review,patch={},status=201) => api(customer,route,'POST',{
      ...target, method:'cash', confirmed:true, through:review.through,
      expectedEarned:review.earned, expectedAmount:review.due, ...patch,
    },status);
    await api(worker,route+'/quote','POST',target,404);
    await api(owner,route+'/quote','POST',target,404);
    await api(customer,route+'/quote','POST',target,409);
    await db.query("UPDATE business_service_people SET hourly_wage=3600, duty_kind='selling' WHERE id=$1",[other.id]);
    await db.query("UPDATE business_service_people SET duty_started_at=statement_timestamp()-interval '2 minutes' WHERE id=$1",[other.id]);
    const first = await preview();
    assert.ok(first.seconds > 0);
    assert.equal(first.earned,first.seconds*100);
    assert.equal(first.due,first.earned);
    assert.equal(first.paid,0);
    const active = await monthly();
    assert.equal(active.salary.due,active.pay);
    assert.equal(active.completedPay,0);
    const stats = await api(customer,'/businesses/'+second+'/service-people/'+other.id+'/statistics');
    assert.ok(stats.monthlyWage >= active.pay/100);
    assert.equal(stats.monthlyWage,Math.round(stats.totalMinutes*60));
    await cash(first,{ through:'2999-01-01T00:00:00.000Z' },400);
    await cash(first,{ expectedAmount:first.earned+1 },409);
    await cash(first);
    await cash(first,{},409);
    assert.equal((await db.query('SELECT duty_kind FROM business_service_people WHERE id=$1',[other.id])).rows[0].duty_kind,'selling');
    await db.query('SELECT pg_sleep(1.1)');
    const next = await preview();
    assert.equal(next.paid, first.due);
    assert.equal(next.due,(next.seconds-first.seconds)*100);
    assert.ok(next.due > 0);
    await db.query('UPDATE business_service_people SET duty_kind=NULL WHERE id=$1',[other.id]);
    await cash(next);
    const settled = await monthly();
    assert.equal(settled.salary.paid,next.earned);
    assert.equal(settled.salary.due,settled.pay-next.earned);
    assert.equal(settled.payments.length,2);
    assert.equal((await db.query("SELECT id FROM notifications WHERE user_id=$1 AND type='salary_payment'",[worker])).rowCount,2);
    await db.query('ROLLBACK TO SAVEPOINT active_salary');
  });
  await t.test('salary payments use completed work, stay private and verify the sandbox once', async () => {
    const month = '2025-09';
    const worked = () => db.query(
      `INSERT INTO service_person_work_sessions
        (business_id,service_person_user_id,customer_name,started_at,ended_at,worked_minutes,worked_seconds,hourly_wage,work_type)
       VALUES ($1,$2,'','2025-09-10 13:00+06','2025-09-10 13:30+06',30,1800,120,'store')`, [shop, worker]);
    await worked();
    const url = '/payments/salary';
    const record = async () => (await api(owner, employees)).data[0].months.find(m => m.key === month);
    const salary = { businessId: shop, workerId: worker, month, expectedEarned: 6000, expectedAmount: 6000 };
    const cash = { ...salary, method: 'cash', confirmed: true, total: '0.01' };
    const pay = (body, status=201, user=owner) => api(user, url, 'POST', body, status);
    assert.equal((await record()).salary.due, 6000);
    await pay(cash, 401, null);
    await pay(cash, 404, worker);
    await pay(cash, 404, customer);
    await pay({ ...cash, workerId: customer }, 409);
    await pay({ ...cash, expectedAmount: 1 }, 409);
    await pay({ ...cash, confirmed: false }, 400);
    await pay({ ...cash, method: 'cod' }, 400);
    const demo = outcome => ({ ...salary, method: 'demo', demo: { channel: 'Nagad', outcome } });
    const example = { businessId:shop, workerId:worker, month:'2025-08' };
    const setBalance = (amount, status=204, user=owner, patch={}) =>
      api(user, url+'/test-balance', 'PUT', { ...example, amount, ...patch }, status);
    const review = (target=example, status=200) => api(owner, url+'/quote','POST',target,status);
    const payTest = (quote, patch={}, status=201) => pay({
      ...example, testId:quote.testId, expectedEarned:quote.earned, expectedAmount:quote.due,
      through:quote.through, method:'cash', confirmed:true, ...patch,
    },status);
    await pay(demo('simulated'), 409);
    const billing = { phone:'01700000000', address:'Road 10', city:'Dhaka', postcode:'1212' };
    const gateway = { ...salary, method: 'sslcommerz', billing };
    let init, validation;
    t.mock.method(globalThis, 'fetch', async (address, options) => {
      const endpoint = new URL(address);
      assert.equal(endpoint.origin, 'https://sandbox.sslcommerz.com');
      if (endpoint.pathname === '/gwprocess/v4/api.php') {
        init = Object.fromEntries(options.body);
        return Response.json({ status:'SUCCESS', GatewayPageURL:endpoint.origin + '/pay' });
      }
      if (endpoint.pathname === '/validator/api/merchantTransIDvalidationAPI.php') {
        assert.equal(endpoint.searchParams.get('tran_id'), init.tran_id);
        return Response.json({ APIConnect:'DONE', element:[validation] });
      }
      assert.equal(endpoint.pathname, '/validator/api/validationserverAPI.php');
      return Response.json(validation);
    });
    const first = await pay(gateway);
    assert.equal(init.shipping_method,'NO');
    assert.equal(init.total_amount,'60.00');
    assert.equal(init.cus_email,'owner@example.com');
    assert.equal(init.success_url,'https://api.example.com/api/payments/salary/success');
    // Abandoning a gateway never blocks checkout. Only the latest attempt can succeed.
    assert.equal((await review(salary)).due,6000);
    await pay(gateway);
    assert.equal((await record()).payments.find(p=>p.id === first.id).status,'cancelled');
    const callback = async (action, expected, attempt) => {
      const response = await http('http://127.0.0.1:'+server.address().port+'/api'+url+'/'+action, {
        method:'POST', redirect:'manual', body:new URLSearchParams({tran_id:init.tran_id,val_id:'test-val'}),
      });
      assert.equal(response.status,expected);
      if (expected === 303) {
        const location = new URL(response.headers.get('location'));
        assert.equal(location.pathname, employees);
        assert.equal(location.searchParams.get('person'), worker);
        assert.equal(location.searchParams.get('month'), month);
        assert.equal(location.searchParams.get('paymentId'), attempt.id);
        assert.equal(location.hash, '#salary');
      }
    };
    for (const [action, status] of [['fail','FAILED'], ['cancel','CANCELLED']]) {
      const attempt = await pay(gateway);
      validation = { status, tran_id:init.tran_id };
      await callback(action,303,attempt);
      const monthRecord = await record();
      assert.equal(monthRecord.payments.find(p=>p.id===attempt.id).status, status.toLowerCase());
      assert.equal(monthRecord.salary.onlineDue,6000);
      assert.equal(monthRecord.salary.due,6000);
    }
    const earnedAttempt = await pay(gateway);
    validation = { status:'VALID', amount:'59.00', currency:'BDT', val_id:'test-val', tran_id:init.tran_id };
    await callback('ipn',400);
    assert.equal((await record()).payments[0].status,'pending');
    assert.equal((await record()).payments[0].paid_at,null);
    validation.amount = '60.00';
    await callback('ipn',200);
    await callback('success',303,earnedAttempt);
    await callback('cancel',303,earnedAttempt);
    assert.equal((await record()).salary.onlineDue,0);
    assert.equal((await record()).salary.due,6000);
    const notifications = async () => (await db.query("SELECT * FROM notifications WHERE type='salary_payment'")).rows;
    assert.deepEqual((await notifications()).map(n=>n.user_id),[worker]);
    assert.equal((await notifications())[0].title,'Salary paid in sandbox');
    assert.match((await notifications())[0].message,/No wages were transferred/);
    const sandboxTime = (await record()).payments.find(p=>p.id===earnedAttempt.id).paid_at;
    assert.ok(Date.parse(sandboxTime));
    assert.equal((await notifications())[0].data.paidAt,sandboxTime);
    assert.equal((await notifications())[0].data.testPayment,true);
    await pay(cash);
    await pay(cash,409);
    assert.equal((await record()).salary.due,0);
    await worked();
    await pay(cash,409); // A stale form has the same amount but an older earned total.
    const { env } = await import('../src/config/env.js');
    env.NODE_ENV = 'development';
    env.SSLCOMMERZ_STORE_ID = '';
    env.SSLCOMMERZ_STORE_PASSWORD = '';
    env.SSLCOMMERZ_USE_TESTBOX = 'false';
    salary.expectedEarned = 12000;
    await pay(demo('paid'),400);
    for (const outcome of ['failed','cancelled','simulated']) {
      assert.equal((await pay(demo(outcome))).status,outcome);
    }
    await pay(demo('simulated'),409);
    assert.equal((await record()).salary.due,6000);
    await pay({ ...cash, expectedEarned:12000 });
    const paid = await record();
    assert.equal(paid.salary.paid,12000);
    assert.equal(paid.salary.due,0);
    assert.equal((await notifications()).length,4);
    const personal = (await history()).data.find(p => p.business_id === shop).months.find(m => m.key === month);
    assert.equal(personal.payments.length,4);
    assert.doesNotMatch(JSON.stringify(personal), /"earned"|"salary"|"rate"|"pay"|"failed"|"cancelled"/);
    await setBalance(50025,401,null);
    await setBalance(50025,404,worker);
    await setBalance(50025,404,customer);
    await setBalance(50025,404,owner,{ workerId:customer });
    for (const amount of [0, -1, 0.5, 50000001]) await setBalance(amount,400);
    env.NODE_ENV = 'production';
    await setBalance(50025,403);
    env.NODE_ENV = 'development';
    const actualCount = async () => (await db.query('SELECT id FROM salary_payments')).rowCount;
    const beforeDemo = await actualCount();
    const testMonth = async () => (await api(owner, employees)).data[0].months.find(m=>m.key===example.month);
    const lastInit = init;
    await setBalance(50025);
    const draft = await review();
    assert.equal(draft.employee,'Staff');
    assert.equal(draft.business,'Salon');
    assert.equal(draft.due,50025);
    assert.equal((await testMonth()).salary.test.paid,false);
    assert.equal((await testMonth()).payments.length,0);
    assert.equal((await notifications()).length,4);
    assert.equal(init,lastInit);
    assert.doesNotMatch(JSON.stringify(await history()),/testId|50025/);
    await setBalance(50025);
    await payTest(draft,{},409);
    const fresh = await review();
    await payTest(fresh,{testId:undefined},409);
    await payTest(fresh,{expectedAmount:1},409);
    await payTest(fresh,{confirmed:false},400);
    for (const outcome of ['failed','cancelled']) {
      await payTest(fresh,{method:'demo',demo:{channel:'Visa',outcome}});
      assert.equal((await testMonth()).salary.test.paid,false);
    }
    const custom = await payTest(fresh,{method:'demo',demo:{channel:'bKash',outcome:'simulated'}});
    assert.equal(custom.status,'simulated');
    await setBalance(50025);
    const cashTest = await review();
    assert.equal((await payTest(cashTest)).status,'simulated');
    await payTest(cashTest,{},409);
    await review(example,409);
    assert.equal(await actualCount(),beforeDemo);
    const empty = await testMonth();
    assert.equal(empty.salary.test.paid,true);
    assert.equal(empty.payments.length,4);
    assert.ok(empty.payments.every(p => p.custom_demo && p.total === '500.25'));
    assert.deepEqual([empty.seconds, empty.completedPay, empty.salary.paid, empty.salary.due],[0,0,0,0]);
    const demoReceipts = (await history()).data.find(p=>p.business_id===shop).months.find(m=>m.key===example.month);
    assert.equal(demoReceipts.payments.length,2);
    assert.ok(demoReceipts.payments.every(p=>p.status==='simulated' && p.custom_demo));
    assert.equal((await notifications()).length,6);
    await setBalance(null);
    await pay({ ...cash, month:example.month, expectedEarned:50025, expectedAmount:50025 },409);
    const current = (await api(owner, employees)).data[0].months[0];
    await setBalance(50025,204,owner,{month:current.key});
    const currentQuote = await review({...example,month:current.key});
    await payTest(currentQuote,{month:current.key});
    await setBalance(null,204,owner,{month:current.key});
    assert.deepEqual((await api(owner, employees)).data[0].months[0].salary, current.salary);
    env.SSLCOMMERZ_USE_TESTBOX = 'true';
    env.CLIENT_URL = 'http://localhost:5173';
    env.SERVER_PUBLIC_URL = '';
    const hosted = { method:'sslcommerz' };
    await setBalance(999);
    await payTest(await review(),hosted,409);
    await setBalance(50025);
    const hostedQuote = await review();
    await payTest(hostedQuote,hosted);
    assert.equal((await testMonth()).salary.test.paid,false);
    const trial = await payTest(hostedQuote,hosted);
    assert.equal(trial.gatewayUrl,'https://sandbox.sslcommerz.com/pay');
    assert.equal(init.total_amount,'500.25');
    assert.equal(init.currency,'BDT');
    assert.equal(init.cus_email,'sandbox@example.com');
    assert.equal(init.ipn_url,undefined);
    const check = url+'/'+trial.id+'/check';
    await api(worker,check,'POST',undefined,404);
    validation = { status:'VALID', amount:'500.25', currency:'BDT', val_id:'demo-val', tran_id:init.tran_id };
    assert.equal((await api(owner,check,'POST')).status,'simulated');
    assert.equal((await api(owner,check,'POST')).status,'simulated');
    assert.equal((await notifications()).length,8);
    assert.equal(await actualCount(),beforeDemo);
    const tested = (await api(owner, employees)).data[0].months.find(m => m.key === example.month);
    assert.equal(tested.salary.due,0);
    assert.equal(tested.salary.test.paid,true);
    await payTest(hostedQuote,hosted,409);
    assert.equal(tested.payments.find(p=>p.id === trial.id).method,'sslcommerz');
    assert.doesNotMatch(JSON.stringify(await api(null,me+'/experience')), /payments|salary|earned|rate|paid/);
  });
  await api(worker,me+'/visibility','PATCH',{visible:false});
  await api(null,me+'/experience','GET',undefined,404);
  await api(owner,staff+'/'+id,'DELETE');
  assert.equal((await api(null,'/users/'+worker)).ratings.average,4);
  assert.equal((await api(owner,employees)).data[0].jobs,1);
  await t.test('former workers can publish their completed work without becoming bookable again', async () => {
    const former = async () => (await history()).data.find(r => r.business_id===shop);
    const visibility = '/service-people/history/'+shop+'/visibility';
    const find = () => api(customer,'/users/search','POST',{mode:'business',term:'Salon'});
    const hidden = await former();
    assert.equal(hidden.jobs,1);
    assert.equal(hidden.history_public,false);
    assert.deepEqual((await find()).data,[]);
    const published = await api(worker,visibility,'PATCH',{visible:true});
    const shared = await former();
    assert.equal(shared.id,null);
    assert.equal(shared.experience_id,published.experience_id);
    assert.equal(shared.history_public,true);
    const match = (await find()).data[0];
    assert.equal(match.id,worker);
    assert.equal(match.experience[0].id,shared.experience_id);
    assert.doesNotMatch(JSON.stringify(match),/salary|payments|hourly_wage|Buyer|customer|email|started_at/);
    assert.deepEqual((await api(null,staff)).data,[]);
    await api(worker,visibility,'PATCH',{visible:false});
    assert.deepEqual((await find()).data,[]);
  });
  const salariesPath = '/payments/salary/mine';
  await api(null, salariesPath, 'GET', undefined, 401);
  assert.deepEqual((await api(owner, salariesPath+'?workerId='+worker)).data, []);
  const receipts = (await api(worker, salariesPath)).data;
  assert.equal(receipts.length, 8);
  const notices = (await db.query("SELECT data FROM notifications WHERE type='salary_payment'")).rows;
  assert.ok(receipts.every(p => Date.parse(p.paid_at) && p.paid_at === p.updated_at));
  for (const receipt of receipts) {
    assert.ok(notices.some(n => n.data.paidAt === receipt.paid_at && n.data.testPayment === (receipt.status==='simulated')));
  }
  assert.ok(receipts.every(p => p.business === 'Salon' && p.name === 'Staff' && p.worker_id === worker));
  assert.equal(receipts.filter(p => p.status === 'paid').length, 2);
  assert.equal(receipts.filter(p => p.status === 'simulated').length, 6);
  assert.ok(receipts.every((p, i) => i === 0 || p.updated_at <= receipts[i - 1].updated_at));
  assert.doesNotMatch(JSON.stringify(receipts), /"earned"|hourly_wage|gateway_|"failed"|"cancelled"/);
});
