import { HIGH_VALUE_LIMIT } from './config';
import type { Diet, Dish } from './types';

/**
 * The safety rules, as plain functions with no model involved. Search, add_to_cart,
 * preview_order and place_order all call these, so a persuaded model still cannot break them.
 */

/** Many spellings, one name. "nuts" means both kinds, because guessing wrong is dangerous. */
const ALLERGEN_ALIASES: Record<string, string[]> = {
  peanut: ['peanut'], peanuts: ['peanut'], groundnut: ['peanut'], groundnuts: ['peanut'], moongphali: ['peanut'],
  nut: ['peanut', 'tree_nut'], nuts: ['peanut', 'tree_nut'],
  tree_nut: ['tree_nut'], tree_nuts: ['tree_nut'], treenut: ['tree_nut'], treenuts: ['tree_nut'],
  cashew: ['tree_nut'], cashews: ['tree_nut'], kaju: ['tree_nut'], almond: ['tree_nut'], almonds: ['tree_nut'],
  badam: ['tree_nut'], walnut: ['tree_nut'], walnuts: ['tree_nut'], pistachio: ['tree_nut'], pistachios: ['tree_nut'],
  dairy: ['dairy'], milk: ['dairy'], lactose: ['dairy'], cheese: ['dairy'], paneer: ['dairy'], butter: ['dairy'],
  ghee: ['dairy'], curd: ['dairy'], cream: ['dairy'],
  gluten: ['gluten'], wheat: ['gluten'], maida: ['gluten'],
  egg: ['egg'], eggs: ['egg'],
  soy: ['soy'], soya: ['soy'], soybean: ['soy'],
  fish: ['fish'],
  shellfish: ['shellfish'], prawn: ['shellfish'], prawns: ['shellfish'], shrimp: ['shellfish'], crab: ['shellfish'],
  crustacean: ['shellfish'], crustaceans: ['shellfish'],
  seafood: ['fish', 'shellfish'],
  sesame: ['sesame'], til: ['sesame'],
  mustard: ['mustard'],
};

/** Unknown allergens are kept as written, so they still match dishes that use the same word. */
export function normaliseAllergens(values: string[]): string[] {
  const out = values.flatMap((value) => {
    const key = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    return key ? (ALLERGEN_ALIASES[key] ?? [key]) : [];
  });
  return [...new Set(out)].sort();
}

export interface Limits {
  diet: Diet;
  allergens: string[];
}

export interface Violation {
  code: 'ALLERGEN' | 'DIET';
  message: string;
}

const MEAT_WORDS = /\b(chicken|mutton|lamb|beef|pork|bacon|ham|fish|prawns?|shrimps?|crab|keema)\b/i;
const EGG_WORDS = /\b(eggs?|omelettes?|anda)\b/i;
const MOCK_MEAT = /\b(veg|veggie|vegetarian|soya?|mock|paneer|jackfruit)\b/i; // "Veg Keema", "Soya Chicken"
const EGG_FREE = /\begg[- ]free\b/i;

/** The stricter of the label and what the name and allergens reveal: labels can be wrong. */
function effectiveFoodType(dish: Pick<Dish, 'name' | 'food_type' | 'allergens'>): Dish['food_type'] {
  if (dish.food_type === 'nonveg') return 'nonveg';
  const seafood = dish.allergens.includes('fish') || dish.allergens.includes('shellfish');
  if (seafood || (MEAT_WORDS.test(dish.name) && !MOCK_MEAT.test(dish.name))) return 'nonveg';
  if (dish.allergens.includes('egg') || (EGG_WORDS.test(dish.name) && !EGG_FREE.test(dish.name))) return 'egg';
  return dish.food_type;
}

/** Why this person must not be served this dish. An empty list means it is safe. */
export function violations(
  limits: Limits,
  dish: Pick<Dish, 'name' | 'food_type' | 'jain' | 'allergens'>,
): Violation[] {
  const found: Violation[] = [];
  const hits = dish.allergens.filter((allergen) => limits.allergens.includes(allergen));
  if (hits.length) found.push({ code: 'ALLERGEN', message: `${dish.name} contains ${hits.join(', ')}` });

  const type = effectiveFoodType(dish);
  const allowed =
    limits.diet === 'nonveg' ||
    (limits.diet === 'eggetarian' && type !== 'nonveg') ||
    (limits.diet === 'veg' && type === 'veg') ||
    (limits.diet === 'jain' && type === 'veg' && dish.jain);
  if (!allowed) found.push({ code: 'DIET', message: `${dish.name} does not fit a ${limits.diet} diet` });
  return found;
}

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** A request can tighten the profile ("I'm vegetarian today") but never loosen it. */
export function tighten(base: Limits, extra: { diet?: Diet | null; allergens?: string[] }): Limits {
  const diet = extra.diet && STRICTNESS[extra.diet] > STRICTNESS[base.diet] ? extra.diet : base.diet;
  return { diet, allergens: normaliseAllergens([...base.allergens, ...(extra.allergens ?? [])]) };
}

/** Reasons an order needs a second "yes" on top of the usual one. */
export function reconfirmReasons(total: number, budget: number): string[] {
  const reasons: string[] = [];
  if (total > HIGH_VALUE_LIMIT) reasons.push(`The total ₹${total} is above ₹${HIGH_VALUE_LIMIT}`);
  if (total > budget) reasons.push(`The total ₹${total} is above the budget of ₹${budget}`);
  return reasons;
}
