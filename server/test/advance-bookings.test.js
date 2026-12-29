import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import jwt from 'jsonwebtoken';

test('advance service appointments, reminders and completion', {
  skip: process.env.SERVICE_HISTORY_TEST_DB !== '1',
}, async t => {
  process.env.JWT_SECRET = randomUUID();
  const { pool } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const { processAppointmentAlerts } = await import('../src/modules/service-people/advance-bookings.js');
  const db = await pool.connect();
  t.after(async () => { await db.query('ROLLBACK'); db.release(true); await pool.end(); });
  await db.query('BEGIN; SET LOCAL search_path=pg_temp');
  for (const table of ['users','account_password_security','businesses','business_service_people','advance_service_bookings',
    'service_person_work_sessions','service_booking_cooldowns','notifications','user_activities']) {
    await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
  }
  for (const [file,fn] of [['020_service_history','record_completed_service_person_work'],['029_advance_service_bookings','complete_advance_service']]) {
    const sql = await readFile(new URL('../../database/migrations/'+file+'.sql',import.meta.url),'utf8');
    await db.query(sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION'),sql.indexOf('COMMIT;')).replaceAll(fn+'()', 'pg_temp.'+fn+'()'));
  }
  t.mock.method(pool,'query',(q,p)=>db.query(q,p));
  const tx = {BEGIN:'SAVEPOINT action',COMMIT:'RELEASE SAVEPOINT action',ROLLBACK:'ROLLBACK TO SAVEPOINT action'};
  t.mock.method(pool,'connect',async()=>({query:(q,p)=>db.query(tx[q]||q,p),release(){}}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const [owner,worker,buyer,other]=(await db.query(`INSERT INTO users (full_name,email,password_hash)
    SELECT n,n||'@example.com','x' FROM unnest(ARRAY['Owner','Worker','Buyer','Other']) n RETURNING id`)).rows.map(x=>x.id);
  const shop=(await db.query("INSERT INTO businesses(owner_id,name,slug,category,status) VALUES ($1,'Shop','shop','Spa','active') RETURNING id",[owner])).rows[0].id;
  const seat=(await db.query(`INSERT INTO business_service_people(business_id,user_id,service_name,accepted_at,status,service_duration_minutes)
    VALUES ($1,$2,'Therapist',now(),'available',30) RETURNING id`,[shop,worker])).rows[0].id;
  async function call(user,path,method='GET',data,status=200) {
    const r=await fetch('http://127.0.0.1:'+server.address().port+'/api'+path,{
      method,headers:{'Content-Type':'application/json',Authorization:'Bearer '+jwt.sign({sub:user},process.env.JWT_SECRET)},
      body:JSON.stringify(data),
    });
    const result=await r.json();
    assert.equal(r.status,status,path+' '+JSON.stringify(result).slice(0,170));
    return result;
  }
  const base='/advance-bookings';
  const live='/service-people/'+seat;
  const request=(who,minutes,status=201)=>call(who,base,'POST',{personId:seat,
    startsAt:new Date((Math.floor(Date.now()/60000)+minutes)*60000).toISOString()},status);
  const act=(id,action,user=worker,status=200)=>call(user,base+'/'+id+'/'+action,'PATCH',{},status);
  const mine=async who=>(await call(who,base+'/mine')).data;
  const statusOf=async id=>(await db.query('SELECT status FROM advance_service_bookings WHERE id=$1',[id])).rows[0].status;
  const move=(id,mins)=>db.query(`UPDATE advance_service_bookings SET starts_at=clock_timestamp()+$2*interval '1 minute',
    ends_at=clock_timestamp()+($2+30)*interval '1 minute' WHERE id=$1`,[id,mins]);
  const count=async title=>(await db.query("SELECT count(*)::int n FROM notifications WHERE title LIKE $1",[title+'%'])).rows[0].n;
  await request(buyer,5,409);
  await request(buyer,4400,409);
  await request(worker,90,409);
  const first=await request(buyer,90);
  await request(buyer,120,409);
  const rival=await request(other,95);
  await act(first.id,'accept',other,404);
  await act(first.id,'accept');
  await act(rival.id,'accept',worker,409);
  await act(rival.id,'cancel',other);
  await request(other,90,409);
  assert.equal((await mine(worker))[0].isProvider,true);
  assert.equal((await mine(buyer))[0].isProvider,false);
  assert.deepEqual(await mine(other),[]);
  assert.equal(await count('Appointment confirmed'),2);
  const calendar=await call(other,base+'/availability/'+seat);
  assert.deepEqual(Object.keys(calendar.reserved[0]).sort(),['end','start']);
  const adjacent=await request(other,120);
  await act(adjacent.id,'reject');
  await request(other,120,409);
  const cancelled=await request(buyer,160);
  await act(cancelled.id,'accept');
  await act(cancelled.id,'cancel',buyer);
  assert.equal(await statusOf(cancelled.id),'cancelled');
  const expired=await request(buyer,180);
  await db.query("UPDATE advance_service_bookings SET expires_at=now()-interval '1 minute' WHERE id=$1",[expired.id]);
  await move(first.id,12);
  await processAppointmentAlerts();
  await processAppointmentAlerts();
  assert.equal(await statusOf(expired.id),'expired');
  assert.equal(await count('Appointment reminder'),2);
  await act(first.id,'start',worker,409);
  await move(first.id,-1);
  await processAppointmentAlerts();
  await processAppointmentAlerts();
  assert.equal(await count('Your appointment starts now'),2);
  await act(first.id,'start',worker,409);
  await call(worker,live+'/duty','PATCH',{duty:'store'});
  await call(buyer,live+'/book','POST',undefined,409);
  await act(first.id,'start');
  assert.equal(await statusOf(first.id),'in_progress');
  await call(worker,live+'/status','PATCH',{status:'available'});
  assert.equal(await statusOf(first.id),'completed');
  assert.equal((await db.query("SELECT customer_user_id FROM service_person_work_sessions WHERE work_type='service'")).rows[0].customer_user_id,buyer);
  const missed=await request(buyer,90);
  await act(missed.id,'accept');
  await move(missed.id,-11);
  await processAppointmentAlerts();
  assert.equal(await statusOf(missed.id),'no_show');
  await db.query('DELETE FROM service_booking_cooldowns WHERE customer_id=$1',[other]);
  const appointment=await request(buyer,120);
  await act(appointment.id,'accept');
  await call(other,live+'/book','POST');
  await move(appointment.id,-1);
  await act(appointment.id,'start');
  assert.equal(await count('Walk-in booking cancelled'),1);
  await db.query("UPDATE business_service_people SET status_until=statement_timestamp() WHERE id=$1",[seat]);
  await processAppointmentAlerts();
  assert.equal(await statusOf(appointment.id),'completed');
});
