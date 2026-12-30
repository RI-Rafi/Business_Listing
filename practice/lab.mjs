// Local viva practice. Run from the project root with node practice/lab.mjs.
// Discard all rows on exit. No server startup scripts, real accounts or gateway calls.
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createInterface } from 'node:readline/promises';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { calculateTotals } from '../server/src/modules/payments/constants.js';

const [mode = 'baseline', ...query] = process.argv.slice(2);
const modes = ['baseline', 'sql', 'map', 'photo', 'upload', 'payment', 'people'];
if (!modes.includes(mode)) {
  console.log('Choose one of', modes.join(', '));
  process.exit(2);
}

Object.assign(process.env, {
  NODE_ENV: 'test', JWT_SECRET: randomUUID(), DATABASE_URL: 'postgres://localhost:1/test',
  SSLCOMMERZ_IS_SANDBOX: 'false',
});

function fees(freeDelivery) {
  for (const [price, qty, charge, fee] of [
    ['50.00', 2, 2, 60], ['999.99', 1, 20, 60], ['500.00', 2, 20, 0], ['1001.00', 1, 20.02, 0],
  ]) {
    const result = calculateTotals([{ unit_price: price, quantity: qty }]);
    const subtotal = Number(price) * qty;
    const delivery = freeDelivery ? fee : 60;
    assert.equal(result.delivery_fee, delivery.toFixed(2), 'Delivery for subtotal ' + subtotal);
    assert.equal(result.service_charge, charge.toFixed(2), 'Charge for subtotal ' + subtotal);
    assert.equal(result.total, (subtotal + charge + delivery).toFixed(2), 'Total for subtotal ' + subtotal);
  }
  console.log('PASS  Payment arithmetic and delivery threshold');
}

async function seed(db) {
  // Apply only the project migrations needed by this lab.
  for (const file of [
    '001_initial_schema', '003_business_area', '004_trending_analytics', '005_service_people', '006_service_booking_acceptance',
    '006_product_photos', '007_product_photo_ids', '008_listing_thumbnails', '009_service_person_statistics',
    '010_business_subscriptions', '014_business_logo_previews', '018_transactions', '019_cart_delivery',
    '020_service_history', '022_password_recovery', '025_service_ratings', '026_public_work_history',
  ]) {
    const sql = await readFile(new URL('../database/migrations/' + file + '.sql', import.meta.url), 'utf8');
    await db.exec(sql.replace('CREATE EXTENSION IF NOT EXISTS pgcrypto;', ''));
  }
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows.map(row => row.id);
  const [buyer, asha, arif, owner] = await rows(`INSERT INTO users(full_name,email,password_hash) VALUES
    ('Customer','c@example.test','x'),('Asha Khan','a@example.test','x'),
    ('Arif Khan','r@example.test','x'),('Owner','o@example.test','x') RETURNING id`);
  const [east, west] = await rows(`INSERT INTO businesses
    (owner_id,name,slug,category,status,city,area,latitude,longitude,is_verified) VALUES
    ($1,'Lotus East','east','Salon','active','Dhaka','Banani',23.79,90.40,true),
    ($1,'Lotus West','west','Salon','active','Dhaka','Dhanmondi',23.74,90.37,false),
    ($1,'Lotus Old','old','Salon','suspended','Dhaka','Banani',23.79,90.41,true) RETURNING id`, [owner]);
  const [product] = await rows(`INSERT INTO products(business_id,name,slug,price,stock_quantity) VALUES
    ($1,'Comb','comb',50,6),($1,'Brush','brush',250,3) RETURNING id`, [east]);
  const png = await sharp({create:{width:960,height:600,channels:3,background:'#166950'}}).png().toBuffer();
  const [photo] = await rows(`INSERT INTO product_photos(product_id,position,content_type,image_data,is_thumbnail)
    VALUES ($1,1,'image/png',$2,true),($1,3,'image/png',$2,false) RETURNING id`, [product, png]);
  await db.query(`INSERT INTO business_service_people(business_id,user_id,service_name,history_public,accepted_at)
    VALUES ($1,$3,'Stylist',true,NOW()),($2,$3,'Stylist',false,NOW()),($1,$4,'Stylist',true,NOW())`,
    [east, west, asha, arif]);
  const [,,session] = await rows(`INSERT INTO service_person_work_sessions
    (business_id,service_person_user_id,customer_user_id,service_name,work_type,customer_name,
     started_at,ended_at,worked_minutes,hourly_wage,rating) VALUES
    ($1,$3,$5,'Stylist','service','Customer','2025-03-01 23:45+06','2025-03-02 00:15+06',30,120,5),
    ($2,$3,$5,'Stylist','service','Customer','2025-03-02 12:00+06','2025-03-02 12:30+06',30,120,3),
    ($1,$4,$5,'Stylist','service','Customer','2025-03-02 23:30+06','2025-03-03 00:00+06',30,120,NULL)
    RETURNING id`, [east, west, asha, arif, buyer]);
  const [order] = await rows(`INSERT INTO orders(customer_id,business_id,subtotal,delivery_fee,total,payment_method,payment_status)
    VALUES ($1,$2,100,60,162,'cod','pending') RETURNING id`, [buyer, east]);
  await db.query(`INSERT INTO order_items(order_id,product_id,quantity,unit_price,product_name)
    VALUES ($1,$2,2,50,'Comb')`, [order, product]);
  await db.query(`INSERT INTO transactions(order_id,customer_id,business_id,subtotal,service_charge,delivery_fee,total,
    method,product_name,business_name,customer_name,delivery_phone)
    VALUES ($1,$2,$3,100,2,60,162,'cod','Comb','Lotus East','Customer','test')`, [order,buyer,east]);
  return {buyer, asha, east, product, photo, png, session};
}

async function sqlPractice(db) {
  async function run(sql) {
    for (const result of await db.exec(sql)) {
      if (result.fields.length) console.table(result.rows);
      else console.log(result.affectedRows, 'affected');
    }
  }
  if (query.length) return run(query.join(' '));
  console.log('In-memory PostgreSQL. End a query with ; on its last line. Type .exit to discard changes.');
  console.log('Try SELECT name, area, is_verified FROM businesses;');
  const lines = createInterface({input: process.stdin, output: process.stdout, prompt:'sql> '});
  let sql = '';
  lines.prompt();
  for await (const line of lines) {
    if (line.trim() === '.exit') break;
    sql += line + '\n';
    if (line.trimEnd().endsWith(';')) {
      try { await run(sql); } catch (error) { console.error(error.message); }
      sql = '';
    }
    lines.prompt();
  }
  lines.close();
}

async function check(api, data) {
  const {buyer, asha, east, product, photo, png, session} = data;
  async function request(path, body, status = 200, user = buyer) {
    const response = await fetch(api + path, {
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      headers: body ? {'Content-Type':'application/json', Authorization:'Bearer ' +
        jwt.sign({sub:user}, process.env.JWT_SECRET)} : {},
    });
    assert.equal(response.status, status, path + ' HTTP status');
    return response;
  }
  if (mode === 'map' || mode === 'baseline') {
    const shops = async params => (await (await request('/businesses?' + params)).json()).data.map(x => x.name);
    assert.deepEqual(await shops('search=Lotus'), ['Lotus East','Lotus West']);
    assert.deepEqual(await shops('minPrice=100&maxPrice=200'), []);
    if (mode === 'map') {
      assert.deepEqual(await shops('verifiedOnly=true'), ['Lotus East']);
      assert.deepEqual(await shops('verifiedOnly=true&area=Dhanmondi'), []);
      assert.deepEqual(await shops('verifiedOnly=false'), ['Lotus East','Lotus West']);
      await request('/businesses?verifiedOnly=maybe', null, 400);
    }
    console.log('PASS  Map listing and filters');
  }
  if (mode === 'photo' || mode === 'baseline') {
    const path = '/businesses/' + east + '/products/' + product + '/photos';
    assert.deepEqual((await (await request(path)).json()).positions, [1,3]);
    const url = path + '/1?id=' + photo;
    const image = await request(url + '&size=thumbnail');
    const {width,height,format} = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
    assert.deepEqual([width,height,format], mode === 'photo' ? [240,150,'webp'] : [480,300,'webp']);
    const file = await request(url + '&download=1');
    assert.match(file.headers.get('content-disposition'), /^attachment/);
    assert.ok(png.equals(Buffer.from(await file.arrayBuffer())), 'Download must preserve original bytes');
    await request(path + '/1?id=' + randomUUID(), null, 404);
    console.log('PASS  Photo metadata, preview, original download and stale ID');
  }
  if (mode === 'people' || mode === 'baseline') {
    const people = async filters => (await (await request('/users/search', {term:'Khan', ...filters})).json()).data;
    const names = results => results.map(x => x.name).sort();
    assert.deepEqual(names(await people({})), ['Arif Khan','Asha Khan']);
    assert.deepEqual(await people({term:'a@exam'}), []);
    assert.deepEqual(names(await people({term:'a@example.test'})), ['Asha Khan']);
    const profile = await (await request('/users/' + asha)).json();
    assert.equal(Number(profile.ratings.average), 4);
    assert.deepEqual(profile.experience.map(x => x.business), ['Lotus East']);
    if (mode === 'people') {
      assert.deepEqual(names(await people({minRating:4})), ['Asha Khan']);
      assert.deepEqual(await people({minRating:5}), []);
      for (const minRating of [0,6,2.5]) await request('/users/search',{term:'Khan',minRating},400);
      await request('/users/search',{term:'Lotus',mode:'business',minRating:4},400);
    }
    const path = '/service-people/sessions/' + session + '/rating';
    await request(path,{rating:6},400);
    await request(path,{rating:4},409,asha);
    await request(path,{rating:4});
    await request(path,{rating:5},409);
    console.log('PASS  People, private history, overall ratings and single submission');
  }
}

// Send real multipart requests through the project's upload middleware only.
// No product controller, database writes, account or shop required.
async function checkUploads(limit) {
  assert.ok([2, 8].includes(limit), 'Use upload 8 for the original or upload 2 for the exercise');
  const { default: express } = await import('express');
  const { readProductPhotos } = await import('../server/src/modules/businesses/product-photos.js');
  const app = express();
  app.post('/check', readProductPhotos, (req, res) => res.json({ count: req.files.length }));
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: 'teal' } }).png().toBuffer();
  // Keep the same small image and vary only the byte count for boundary cases.
  const padded = bytes => Buffer.concat([png, Buffer.alloc(bytes - png.length)]);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    async function send(label, files) {
      const data = new FormData();
      for (const file of files) data.append('photos', new Blob([file], {type: 'image/png'}), 'sample.png');
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/check', {method: 'POST', body: data});
      const result = await response.json();
      console.log(label, response.status, result.message ?? ('Accepted ' + result.count));
      if (response.ok) assert.equal(result.count, files.length);
      return response.status;
    }
    const bytes = limit * 1024 * 1024;
    assert.equal(await send('Three PNGs', [png, png, png]), 200);
    assert.equal(await send('Four PNGs', [png, png, png, png]), 400);
    assert.equal(await send('Unreadable PNG', [Buffer.from('invalid')]), 400);
    assert.equal(await send('One byte below', [padded(bytes - 1)]), 200);
    const edge = await send('Exactly ' + limit + ' MiB', [padded(bytes)]);
    assert.equal(await send('One byte above', [padded(bytes + 1)]), 413);
    if (limit === 2) assert.equal(edge, 200, 'Exactly 2 MiB should pass the new rule');
  } finally { server.close(); }
}

async function main() {
  if (mode === 'upload') return checkUploads(Number(query[0] ?? 8));
  if (mode === 'payment' || mode === 'baseline') fees(mode === 'payment');
  if (mode === 'payment') return;
  const db = new PGlite();
  try {
    const data = await seed(db);
    if (mode === 'sql') return await sqlPractice(db);
    const {pool} = await import('../server/src/config/database.js');
    pool.query = async (sql, args) => {
      const result = await db.query(sql, args);
      return {rows:result.rows, rowCount:result.affectedRows || result.rows.length};
    };
    pool.connect = async () => { throw new Error('Live connections are disabled in the lab'); };
    const {default:app} = await import('../server/src/app.js');
    const server = app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      await check('http://127.0.0.1:' + server.address().port + '/api', data);
    } finally {
      server.close();
      await pool.end();
    }
  } finally { await db.close(); }
}

try { await main(); } catch (error) {
  console.error(error);
  process.exitCode = 1;
}
