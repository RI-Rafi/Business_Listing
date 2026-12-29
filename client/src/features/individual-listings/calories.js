export function isGroceryShop(category) {
  return ['market', 'grocery', 'groceries'].includes(category?.trim().toLowerCase());
}

export function unitLabel(unit, quantity = 1) {
  if (unit === 'Per Item') return quantity === 1 ? 'item' : 'items';
  return unit?.toLowerCase();
}

// A few USDA portions remain usable while the online catalog loads or is offline.
export const staples = new Map([
  ['eggs', { kcal: 143, portions: [{ label: '1 large', grams: 50 }] }],
  ['apple', { kcal: 52, portions: [{ label: '1 medium', grams: 182 }] }],
  ['banana', { kcal: 89, portions: [{ label: '1 medium', grams: 118 }] }],
  ['potato', { kcal: 77, portions: [{ label: '1 medium', grams: 213 }] }],
  ['tomato', { kcal: 18, portions: [{ label: '1 medium', grams: 123 }] }],
  ['white-rice-raw', { kcal: 365, portions: [] }],
  ['whole-milk', { kcal: 61, portions: [{ label: '1 cup', grams: 244 }] }],
]);

const aliases = new Map([
  ['egg', 'eggs'], ['chicken-egg', 'eggs'], ['chicken-eggs', 'eggs'],
  ['rice', 'white-rice-raw'], ['white-rice', 'white-rice-raw'], ['brown-rice', 'brown-rice-raw'],
  ['lentils', 'dry-lentils'], ['milk', 'whole-milk'], ['cooking-oil', 'vegetable-oil'],
  ['flour', 'all-purpose-flour'], ['bread', 'white-bread'], ['yogurt', 'plain-yogurt'],
  ['boiled-egg', 'hard-boiled-egg'], ['boiled-eggs', 'hard-boiled-egg'],
]);

function pieceWeight(portions, slug, size) {
  // Default to large eggs and medium produce. Never count a cup as one piece.
  const preferred = size || (slug === 'eggs' || slug.endsWith('-egg') ? 'large' : 'medium');
  const pattern = new RegExp('^1 (?:(?:potato|head|ear|stalk|spear),? )?' + preferred + '\\b', 'i');
  const sized = portions.find(({ label }) => pattern.test(label));
  if (sized || size) return sized?.grams;

  const whole = portions.find(({ label }) => /^1 (fruit(?! yields)|piece|head|melon|bunch|fillet)\b/i.test(label));
  if (whole) return whole.grams;
  // Some portions use the name itself, e.g. "1 cucumber" or "10 grapes".
  for (const { label, grams } of portions) {
    const match = label.match(/^(\d+) ([a-z]+)\b/i);
    if (match && (slug === match[2] || slug === match[2] + 's')) return grams / Number(match[1]);
  }
  return portions.find(({ label }) => label === '1 large')?.grams;
}

export function calorieTotal(foods, name, unit, quantity) {
  if (!Number.isInteger(quantity) || quantity < 0) return null;
  let key = name.trim().toLowerCase().replace(/^(?:(?:fresh|local|organic|farm)\s+)+/, '');
  const pack = key.match(/\s+(\d+(?:\.\d+)?)\s*(kg|g|ml|l)$/);
  if (pack) key = key.slice(0, pack.index);
  const size = key.match(/^(small|medium|large)\s+/);
  if (size) key = key.slice(size[0].length);
  key = key.replace(/\s+/g, '-');
  const singular = key.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/s$/, '');
  const slug = aliases.get(key) ?? [key, singular, key + 's'].find(candidate => foods.has(candidate));
  const food = foods.get(slug);
  if (!Number.isFinite(food?.kcal) || !Array.isArray(food.portions)) return null;

  if (unit === 'KG') return Math.round(food.kcal * 10 * quantity);
  if (unit !== 'Per Item' && unit !== 'Dozen') return null;
  const count = quantity * (unit === 'Dozen' ? 12 : 1);
  if (pack) {
    const amount = Number(pack[1]) * (['kg', 'l'].includes(pack[2]) ? 1000 : 1);
    const cup = food.portions.find(portion => portion.label === '1 cup');
    const grams = pack[2].endsWith('l') ? amount * cup?.grams / 240 : amount;
    return Number.isFinite(grams) && grams > 0 ? Math.round(food.kcal * grams * count / 100) : null;
  }
  const grams = pieceWeight(food.portions, slug, size?.[1]);
  if (!Number.isFinite(grams) || grams <= 0) return null;
  // Keep the same rounded kcal per piece as the quantity changes.
  return Math.round(food.kcal * grams / 100) * count;
}
