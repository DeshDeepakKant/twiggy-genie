import { getToolName, isToolUIPart, type UIMessage } from 'ai';

// "under 300", "below ₹1,500", "300 ke andar". Not "under 30 minutes", and not "under ₹200 each".
const AMOUNT = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?![\d,]*\s*(?:min|hour|km|each|per\b|star))`;
const LIMIT = new RegExp(
  String.raw`(?:under|below|within|less than|at most|max(?:imum)?|up ?to|budget(?: is| of)?)\s*${AMOUNT}|${AMOUNT}\s*(?:rupees|rupaye|rs)?\s*(?:ke andar|se kam|max|or less)`, 'gi');

const placedOrder = (message: UIMessage) =>
  message.parts.some((part) => isToolUIPart(part) && getToolName(part) === 'place_order' && part.state === 'output-available' &&
    (part.output as { structuredContent?: { status?: string } }).structuredContent?.status === 'placed');

/** Everything the user has said since their last order. */
function userWords(messages: UIMessage[]): string {
  const current = messages.slice(messages.findLastIndex(placedOrder) + 1);
  return current.flatMap((m) => (m.role === 'user' ? m.parts.flatMap((p) => (p.type === 'text' ? p.text : [])) : [])).join('\n');
}

/**
 * The newest price limit in the user's own words since their last order, or null. Read by code
 * because a model can forget it a few messages later. A new number from the user replaces it.
 */
export function statedLimit(messages: UIMessage[]): number | null {
  const last = [...userWords(messages).matchAll(LIMIT)].at(-1);
  return last ? Number((last[1] ?? last[2]).replaceAll(',', '')) || null : null;
}

/**
 * The limit to send with add_to_cart. The user's words win over the model's number. Models also like
 * to pass the usual budget from the profile, which is only meant for a warning and would block
 * "make it two". That one counts only if the user brought it up.
 */
export function limitToUse(messages: UIMessage[], usualBudget: number, fromModel?: number): number | undefined {
  const broughtUp = new RegExp(`\\bbudget\\b|\\b${usualBudget}\\b`, 'i').test(userWords(messages).replaceAll(',', ''));
  return statedLimit(messages) ?? (fromModel === usualBudget && !broughtUp ? undefined : fromModel);
}
