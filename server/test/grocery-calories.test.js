import test from 'node:test';
import assert from 'node:assert/strict';
import { calorieTotal, isGroceryShop, staples } from '../../client/src/features/individual-listings/calories.js';
import { groceryNutrition } from '../src/modules/businesses/grocery-nutrition.js';

const foods = new Map([
  ['eggs', { kcal: 143, portions: [{ label: '1 medium', grams: 44 }, { label: '1 large', grams: 50 }] }],
  ['banana', { kcal: 89, portions: [{ label: '1 cup, sliced', grams: 150 }, { label: '1 medium', grams: 118 }] }],
  ['white-rice-raw', { kcal: 365, portions: [{ label: '1 cup', grams: 185 }] }],
  ['whole-milk', { kcal: 61, portions: [{ label: '1 cup', grams: 244 }] }],
]);

test('individual groceries use the matching piece size and scale with quantity', () => {
  assert.equal(calorieTotal(foods, 'Egg', 'Per Item', 1), 72);
  assert.equal(calorieTotal(foods, ' Fresh EGGS ', 'Per Item', 10), 720);
  assert.equal(calorieTotal(foods, 'Medium eggs', 'Per Item', 1), 63);
  assert.equal(calorieTotal(foods, 'Eggs', 'Dozen', 2), 1728);
  assert.equal(calorieTotal(foods, 'Bananas', 'Per Item', 3), 315);
  assert.equal(calorieTotal(foods, 'Eggs', 'Per Item', 0), 0);
});

test('weights use per-100 g energy and package sizes apply once per item', () => {
  assert.equal(calorieTotal(foods, 'Eggs', 'KG', 1), 1430);
  assert.equal(calorieTotal(foods, 'Rice', 'KG', 2), 7300);
  assert.equal(calorieTotal(foods, 'Rice 5kg', 'Per Item', 2), 36500);
  assert.equal(calorieTotal(foods, 'Rice 500 g', 'Per Item', 2), 3650);
  assert.equal(calorieTotal(foods, 'Milk 1L', 'Per Item', 1), 620);
});

test('unknown foods, missing package sizes and invalid quantities have no estimate', () => {
  assert.equal(calorieTotal(foods, 'Egg tray', 'Per Item', 10), null);
  assert.equal(calorieTotal(foods, 'Rice', 'Per Item', 2), null);
  assert.equal(calorieTotal(foods, 'Eggs', 'Per Item', -1), null);
  assert.equal(calorieTotal(foods, 'Eggs', 'Box', 10), null);
  assert.ok(isGroceryShop(' Groceries ') && isGroceryShop('Grocery') && isGroceryShop('Market'));
  assert.equal(isGroceryShop('Electronics'), false);
});

test('the catalog retries after a failure and shares the next download across shops', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json([
    { slug: 'carrot', per100g: { energyKcal: 41 }, portions: [{ label: '1 medium', grams: 61 }] },
  ]));
  fetch.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  async function lookup() {
    let result;
    await groceryNutrition({}, { json: ({ data }) => { result = new Map(data); } });
    return result;
  }
  assert.equal((await lookup()).size, 0);
  const [first, second] = await Promise.all([lookup(), lookup()]);
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(first, second);
  assert.equal(calorieTotal(first, 'Carrots', 'Per Item', 2), 50);
});

test('offline lookup keeps common foods available without inventing values', () => {
  assert.equal(calorieTotal(staples, 'Eggs', 'Per Item', 10), 720);
  assert.equal(calorieTotal(staples, 'Unknown', 'Per Item', 10), null);
});
