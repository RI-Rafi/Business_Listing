import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import jwt from 'jsonwebtoken';

test('find people by public work history', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', JWT_SECRET: randomUUID(), DATABASE_URL: 'postgres://localhost:1/test',
  });
  const { pool } = await import('../src/config/database.js');
  const { default: app } = await import('../src/app.js');
  const db = new PGlite();
  t.after(() => db.close());
  for (const name of [
    '001_initial_schema', '003_business_area', '005_service_people', '006_service_booking_acceptance',
    '009_service_person_statistics', '020_service_history', '022_password_recovery',
    '025_service_ratings', '026_public_work_history',
  ]) {
    const sql = await readFile(new URL('../../database/migrations/' + name + '.sql', import.meta.url), 'utf8');
    // PGlite already provides gen_random_uuid().
    await db.exec(sql.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', ''));
  }
  t.mock.method(pool, 'query', async (sql, args) => {
    const result = await db.query(sql, args);
    return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const [buyer, worker, other, disabled] = (await db.query(
    `INSERT INTO users(full_name,email,password_hash,is_active) VALUES
       ('Customer','c@example.com','x',true),('Asha','a@example.com','x',true),
       ('Nila','n@example.com','x',true),('Inactive','i@example.com','x',false) RETURNING id`,
  )).rows.map(row => row.id);
  const [studio, branch, closed] = (await db.query(
    `INSERT INTO businesses(owner_id,name,slug,category,status,city) VALUES
       ($1,'Sun Studio','sun','Salon','active','Dhaka'),
       ($1,'Sun Studio West','west','Salon','active','Khulna'),
       ($1,'Sun Closed','closed','Salon','suspended','Dhaka') RETURNING id`, [buyer],
  )).rows.map(row => row.id);
  async function seat(shop, person, visible = true, accepted = true) {
    const { rows } = await db.query(
      `INSERT INTO business_service_people(business_id,user_id,service_name,history_public,accepted_at)
       VALUES ($1,$2,'Stylist',$3,CASE WHEN $4 THEN NOW() END) RETURNING id`, [shop, person, visible, accepted],
    );
    return rows[0].id;
  }
  async function work(shop, person, start, end, kind = 'service') {
    await db.query(
      `INSERT INTO service_person_work_sessions(business_id,service_person_user_id,service_name,work_type,
         customer_name,started_at,ended_at,worked_minutes,hourly_wage)
       VALUES ($1,$2,'Stylist',$3,'Private buyer',$4,$5,30,800)`, [shop, person, kind, start, end],
    );
  }
  async function api(path, body, user = buyer, status = 200, method = 'POST') {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method, body: JSON.stringify(body), headers: {
        'Content-Type': 'application/json',
        ...(user && { Authorization: 'Bearer ' + jwt.sign({ sub: user }, process.env.JWT_SECRET) }),
      },
    });
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return data;
  }
  const search = (filters = {}, user, status) =>
    api('/users/search', { term: 'sUn', mode: 'business', ...filters }, user, status);
  const first = await seat(studio,worker);
  const second = await seat(branch,worker);
  await seat(studio,other,false);
  await seat(branch,other,true,false);
  await seat(studio,disabled);
  await seat(closed,worker);
  await seat(studio,buyer); // An accepted seat without any work.
  for (const [shop,person] of [[studio,worker],[studio,disabled],[studio,other],[branch,other],[closed,worker]]) {
    await work(shop,person,'2025-03-01 13:00+06','2025-03-01 13:30+06');
  }
  await work(studio,worker,'2025-03-01 17:45Z','2025-03-01 18:15Z','selling');
  await work(branch,worker,'2025-03-02 23:30+06','2025-03-03 00:00+06','store');

  await t.test('requires a session, validates dates and treats wildcards as literal text', async () => {
    await search({},null,401);
    await search({from:'2025-02-29'},buyer,400);
    await search({from:'2025-03-02',to:'2025-03-01'},buyer,400);
    await search({mode:'person',to:'2025-03-01'},buyer,400);
    assert.deepEqual((await search({term:'%%'})).data,[]);
  });

  await t.test('live member matches use names and public ID prefixes while email stays exact', async () => {
    const members = term => api('/users/search',{term});
    for (const term of ['as', worker.slice(0,8).toUpperCase(), 'A@example.com']) {
      const { data } = await members(term);
      assert.equal(data[0].id,worker);
      assert.deepEqual(Object.keys(data[0]).sort(),['id','name','ratings']);
    }
    assert.deepEqual((await members('a@exam')).data,[]);
    assert.deepEqual((await members('Inactive')).data,[]);
    await search({ mode:'person', businessId:studio },buyer,400);
  });

  await t.test('business suggestions distinguish branches without disclosing work outside the filter', async () => {
    const choices = await search({suggestBusinesses:true,from:'2025-03-03'});
    assert.deepEqual(choices.data,[]);
    assert.deepEqual(choices.businesses,[
      {id:studio,name:'Sun Studio',area:null,city:'Dhaka',category:'Salon'},
      {id:branch,name:'Sun Studio West',area:null,city:'Khulna',category:'Salon'},
    ]);
    const selected = await search({term:'Sun Studio',businessId:studio});
    assert.deepEqual(selected.data[0].experience.map(item=>item.id),[first]);
    assert.deepEqual((await search({businessId:branch,to:'2025-03-01'})).data,[]);
    assert.deepEqual((await search({businessId:closed})).data,[]);
  });

  await t.test('groups by member, respects each business privacy decision and excludes unfinished work', async () => {
    assert.deepEqual(await search(), { more:false, data:[{
      id:worker, name:'Asha', ratings:{count:0,average:null}, experience:[
        {id:first,business:'Sun Studio',role:'Stylist',city:'Dhaka',area:null,lastWorked:'2025-03-02',services:1},
        {id:second,business:'Sun Studio West',role:'Stylist',city:'Khulna',area:null,lastWorked:'2025-03-02',services:0},
      ],
    }] });
    assert.deepEqual((await search({term:'West'})).data[0].experience.map(row => row.id),[second]);
    assert.deepEqual((await search({term:'closed'})).data,[]);
    assert.deepEqual((await api('/users/search',{term:'Nila'})).data.map(row => row.id),[other]);
  });

  await t.test('includes both days of overnight work and excludes a midnight finish from the next day', async () => {
    const before = await search({to:'2025-03-01'});
    assert.equal(before.data[0].experience.length,1);
    assert.equal(before.data[0].experience[0].lastWorked,'2025-03-01');
    const day = await search({from:'2025-03-02',to:'2025-03-02'});
    assert.deepEqual(day.data[0].experience.map(row => row.services),[0,0]);
    assert.deepEqual((await search({from:'2025-03-03'})).data,[]);
    assert.deepEqual((await search({to:'2025-02-28'})).data,[]);
  });

  await t.test('past work requires its own opt-in and a new seat cannot inherit it', async () => {
    const visibility = (user,visible,status) =>
      api('/service-people/history/'+studio+'/visibility',{visible},user,status,'PATCH');
    await visibility(worker,true,404);
    await db.query('DELETE FROM business_service_people WHERE id=$1',[first]);
    const march1 = () => search({to:'2025-03-01'});
    assert.deepEqual((await march1()).data,[]);
    await visibility(buyer,true,404);
    const share = await visibility(worker,true);
    const experience = '/service-people/' + share.experience_id + '/experience';
    assert.equal((await march1()).data[0].experience[0].id,share.experience_id);
    assert.equal((await api('/users/'+worker,undefined,null,200,'GET')).experience.length,2);
    assert.equal((await api(experience,undefined,null,200,'GET')).jobs.length,1);
    await visibility(worker,false);
    await api(experience,undefined,null,404,'GET');
    assert.deepEqual((await march1()).data,[]);
    await visibility(worker,true);
    const hired = await seat(studio,worker,false);
    assert.deepEqual((await march1()).data,[]);
    await db.query('DELETE FROM business_service_people WHERE id=$1',[hired]);
    assert.deepEqual((await march1()).data,[]);
  });
});
