import { expect, it } from 'vitest';
import { normaliseAllergens, TRACKED_ALLERGENS } from '@/lib/guardrails';
import { loadDataset } from '@/lib/dataset';
import { CUISINES } from '@/lib/mcp/schemas';

const { restaurants, dishes } = await loadDataset();

it('has the size the brief promises', () => expect([restaurants.length, dishes.length]).toEqual([120, 3000]));

it('has veg labels that agree with names and allergens', () => {
  const meat = /chicken|mutton|prawn|crab|fish|egg|rogan josh/i;
  expect(dishes.filter((d) => d.veg_type === 'veg' && (meat.test(d.name) || d.allergens.some((a) => ['egg', 'fish', 'shellfish'].includes(a))))).toEqual([]);
  expect(dishes.filter((d) => d.jain_friendly && d.veg_type !== 'veg')).toEqual([]);
});

it('uses only allergens and cuisines the code knows', () => {
  const allergens = [...new Set(dishes.flatMap((d) => d.allergens))].sort();
  expect(allergens).toEqual(TRACKED_ALLERGENS);
  expect(normaliseAllergens(allergens)).toEqual(TRACKED_ALLERGENS);
  expect([...new Set(restaurants.map((r) => r.cuisine))].sort()).toEqual([...CUISINES].sort());
});

it('fills in the missing fish allergen', () => {
  const fish = dishes.filter((d) => /fish/i.test(d.name));
  expect(fish).toHaveLength(93);
  expect(fish.every((d) => d.allergens.includes('fish'))).toBe(true);
});
