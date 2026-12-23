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
  /** Short form, e.g. "contains peanut". */
  reason: string;
  message: string;
}

/** Why this person must not be served this dish. An empty list means it is safe. */
export function violations(
  limits: Limits,
  dish: Pick<Dish, 'name' | 'veg_type' | 'jain_friendly' | 'allergens'>,
): Violation[] {
  const found: Violation[] = [];
  const hits = dish.allergens.filter((allergen) => limits.allergens.includes(allergen));
  if (hits.length) found.push({ code: 'ALLERGEN', reason: `contains ${hits.join(', ')}`, message: `${dish.name} contains ${hits.join(', ')}` });

  const allowed = {
    nonveg: true,
    eggetarian: dish.veg_type !== 'nonveg',
    veg: dish.veg_type === 'veg',
    jain: dish.veg_type === 'veg' && dish.jain_friendly,
  }[limits.diet];
  if (!allowed) found.push({ code: 'DIET', reason: `not ${limits.diet}`, message: `${dish.name} does not fit a ${limits.diet} diet` });
  return found;
}

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** A request can tighten the profile ("I'm vegetarian today") but never loosen it. */
export function tighten(base: Limits, extra: { diet?: Diet | null; allergens?: string[] }): Limits {
  const diet = extra.diet && STRICTNESS[extra.diet] > STRICTNESS[base.diet] ? extra.diet : base.diet;
  return { diet, allergens: normaliseAllergens([...base.allergens, ...(extra.allergens ?? [])]) };
}

/** What restaurants tell us about. "fish" is not in their labels: the importer adds it from dish names. */
export const TRACKED_ALLERGENS = ['dairy', 'egg', 'fish', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'];

/** Allergens we cannot check. Saying so is safer than quietly showing every dish as fine. */
export const untracked = (allergens: string[]) => allergens.filter((a) => !TRACKED_ALLERGENS.includes(a));

/** Above ₹2,000 one "yes" is not enough. */
export const needsSecondYes = (total: number) => total > HIGH_VALUE_LIMIT;

/** Facts the user must see before saying yes. */
export function orderWarnings(total: number, defaultBudget: number, allergens: string[]): string[] {
  const warnings: string[] = [];
  if (needsSecondYes(total)) warnings.push(`The total ₹${total} is above ₹${HIGH_VALUE_LIMIT}, so you will be asked twice`);
  if (total > defaultBudget) warnings.push(`The total ₹${total} is above your usual budget of ₹${defaultBudget}`);
  const unknown = untracked(allergens);
  if (unknown.length) warnings.push(`Restaurants do not report ${unknown.join(', ')}, so we cannot check for it`);
  return warnings;
}
