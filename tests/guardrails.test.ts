import { describe, expect, it } from 'vitest';
import { needsSecondYes, normaliseAllergens, orderWarnings, tighten, violations } from '@/lib/guardrails';

const dish = (over = {}) => ({ name: 'Dal', veg_type: 'veg' as const, jain_friendly: true, allergens: [] as string[], ...over });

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
    expect(blocked('veg', { veg_type: 'egg' })).toBe(true);
    expect(blocked('eggetarian', { veg_type: 'egg' })).toBe(false);
    expect(blocked('eggetarian', { veg_type: 'nonveg' })).toBe(true);
    expect(blocked('jain', { jain_friendly: false })).toBe(true);
    expect(blocked('nonveg', { veg_type: 'nonveg' })).toBe(false);
  });
});

describe('request limits', () => {
  it('can tighten a profile but not loosen it', () => {
    expect(tighten({ diet: 'nonveg', allergens: [] }, { diet: 'veg' }).diet).toBe('veg');
    expect(tighten({ diet: 'jain', allergens: ['egg'] }, { diet: 'nonveg', allergens: ['peanuts'] }))
      .toEqual({ diet: 'jain', allergens: ['egg', 'peanut'] });
  });
  it('needs a second yes only above ₹2,000', () => {
    expect([2000, 2001].map(needsSecondYes)).toEqual([false, true]);
  });
  it('warns about the usual budget and about allergens nobody reports', () => {
    expect(orderWarnings(400, 500, ['peanut'])).toEqual([]);
    expect(orderWarnings(600, 500, ['celery'])).toHaveLength(2);
  });
});
