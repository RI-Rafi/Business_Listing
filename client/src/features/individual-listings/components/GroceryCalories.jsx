import { useEffect, useState } from 'react';
import { apiRequest } from '../../../api/http.js';
import { calorieTotal, staples, unitLabel } from '../calories.js';

let catalog;

export default function GroceryCalories({ name, unit, quantity }) {
  const [foods, setFoods] = useState(null);
  useEffect(() => {
    catalog ??= apiRequest('/groceries/nutrition')
      .then(({ data }) => new Map([...staples, ...data]))
      .catch(() => staples);
    catalog.then(setFoods);
  }, []);

  const total = calorieTotal(foods ?? staples, name, unit, quantity);
  if (total === null) return <small className="grocery-calories">{foods ? 'Calories unavailable' : 'Checking calories…'}</small>;
  return (
    <small className="grocery-calories" title="Estimated using USDA FoodData Central via CalorTracker">
      ≈{total.toLocaleString('en-US')} kcal for {quantity} {unitLabel(unit, quantity)}
    </small>
  );
}
