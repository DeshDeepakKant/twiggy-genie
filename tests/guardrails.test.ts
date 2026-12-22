import { describe, expect, it } from 'vitest';
import { normaliseAllergens, reconfirmReasons, tighten, violations } from '@/lib/guardrails';

const dish = (over = {}) => ({ name: 'Dal', food_type: 'veg' as const, jain: true, allergens: [] as string[], ...over });

describe('allergens', () => {
  it('maps different spellings to one name', () => {
    expect(normaliseAllergens(['Peanuts', 'groundnut', ' Milk '])).toEqual(['dairy', 'peanut']);
    expect(normaliseAllergens(['nuts'])).toEqual(['peanut', 'tree_nut']);
  });
  it('keeps allergens it does not know', () => expect(normaliseAllergens(['Celery'])).toEqual(['celery']));
  it('blocks a dish with the allergen', () => {
    expect(violations({ diet: 'nonveg', allergens: ['peanut'] }, dish({ allergens: ['peanut'] }))[0].code).toBe('ALLERGEN');
  });
});

describe('diet', () => {
  const blocked = (diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg', over: object) =>
    violations({ diet, allergens: [] }, dish(over)).length > 0;

  it('follows the label', () => {
    expect(blocked('veg', { food_type: 'egg' })).toBe(true);
    expect(blocked('eggetarian', { food_type: 'egg' })).toBe(false);
    expect(blocked('eggetarian', { food_type: 'nonveg' })).toBe(true);
    expect(blocked('jain', { jain: false })).toBe(true);
    expect(blocked('nonveg', { food_type: 'nonveg' })).toBe(false);
  });
  it('does not trust a veg label on a meat, egg or fish dish', () => {
    expect(blocked('veg', { name: 'Chicken Roll' })).toBe(true);
    expect(blocked('veg', { name: 'Egg Bhurji' })).toBe(true);
    expect(blocked('veg', { name: 'House Curry', allergens: ['fish'] })).toBe(true);
  });
  it('still allows mock meat and eggless dishes', () => {
    expect(blocked('veg', { name: 'Veg Keema Pav' })).toBe(false);
    expect(blocked('veg', { name: 'Eggless Brownie' })).toBe(false);
  });
});

describe('request limits', () => {
  it('can tighten a profile but not loosen it', () => {
    expect(tighten({ diet: 'nonveg', allergens: [] }, { diet: 'veg' }).diet).toBe('veg');
    expect(tighten({ diet: 'jain', allergens: ['egg'] }, { diet: 'nonveg', allergens: ['peanuts'] }))
      .toEqual({ diet: 'jain', allergens: ['egg', 'peanut'] });
  });
  it('asks again above ₹2,000 and above the budget', () => {
    expect(reconfirmReasons(2000, 5000)).toHaveLength(0);
    expect(reconfirmReasons(2001, 5000)).toHaveLength(1);
    expect(reconfirmReasons(600, 500)).toHaveLength(1);
  });
});
