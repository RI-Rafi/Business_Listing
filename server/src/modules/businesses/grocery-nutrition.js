// USDA FoodData Central via CalorTracker (CC0). Share one download across shops.
const source = 'https://cdn.jsdelivr.net/gh/DavidArthur2/food-nutrition-dataset@v2026-11-18/foods.json';
let catalog;

async function downloadFoods() {
  const response = await fetch(source, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Nutrition data unavailable');
  const rows = await response.json();
  return rows.map(({ slug, per100g, portions }) => [slug, { kcal: per100g.energyKcal, portions }]);
}

export async function groceryNutrition(req, res) {
  catalog ??= downloadFoods().catch(() => {
    catalog = null; // Allow another visit to retry after a connection failure.
    return [];
  });
  res.json({ data: await catalog });
}
