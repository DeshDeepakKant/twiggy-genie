export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type FoodType = 'veg' | 'egg' | 'nonveg';

export interface User {
  id: string;
  email: string | null;
  name: string;
  diet: Diet;
  allergens: string[];
  default_budget: number;
  address: string;
  city: string;
  lat: number;
  lng: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  area: string;
  cuisines: string[];
  rating: number;
  lat: number;
  lng: number;
  is_open: boolean;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  cuisine: string;
  food_type: FoodType;
  jain: boolean;
  spice: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  available: boolean;
}
