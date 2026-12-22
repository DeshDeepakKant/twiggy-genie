import { RIDER_KMPH, ROAD_FACTOR } from './config';

interface Point { lat: number; lng: number }

/** Straight-line distance between two points on the globe (haversine). */
export function distanceKm(a: Point, b: Point): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function travelMinutes(from: Point, to: Point): number {
  return Math.ceil(((distanceKm(from, to) * ROAD_FACTOR) / RIDER_KMPH) * 60);
}

/** Dishes cook in parallel, so the slowest one decides. */
export function etaMinutes(prepMinutes: number[], travel: number): number {
  return Math.max(0, ...prepMinutes) + travel;
}
