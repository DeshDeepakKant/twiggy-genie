/** Above this total an order needs a second, separate "yes". */
export const HIGH_VALUE_LIMIT = 2000;
export const CONFIRMATION_TTL_MINUTES = 10;
export const MAX_QUANTITY = 20;

export const SESSION_COOKIE = 'twiggy_session';
export const TOKEN_TTL_HOURS = { session: 24 * 7, mcp: 24 * 60, eval: 24 } as const;

/** Average rider speed and how much longer roads are than a straight line. */
export const RIDER_KMPH = 20;
export const ROAD_FACTOR = 1.3;

/** Cooking and riding run this many times faster than real life. */
export const simSpeed = () => Math.max(Number(process.env.SIM_SPEED) || 10, 0.1);
/** These two stay in real seconds, so there is always time to cancel. */
export const ACCEPT_AFTER_S = 15;
export const PREPARE_AFTER_S = 60;
