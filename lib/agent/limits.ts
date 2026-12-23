import { getToolName, isToolUIPart, type UIMessage } from 'ai';

// "under 300", "below ₹1,500", "300 ke andar". Not "under 30 minutes", and not "under ₹200 each".
const AMOUNT = String.raw`(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?![\d,]*\s*(?:min|hour|km|each|per\b|star))`;
const LIMIT = new RegExp(
  String.raw`(?:under|below|within|less than|at most|max(?:imum)?|up ?to|budget(?: is| of)?)\s*${AMOUNT}|${AMOUNT}\s*(?:rupees|rupaye|rs)?\s*(?:ke andar|se kam|max|or less)`, 'gi');

const placedOrder = (message: UIMessage) =>
  message.parts.some((part) => isToolUIPart(part) && getToolName(part) === 'place_order' && part.state === 'output-available' &&
    (part.output as { structuredContent?: { status?: string } }).structuredContent?.status === 'placed');

/**
 * The newest price limit in the user's own words since their last order, or null. Read by code
 * because a model can forget it a few messages later. A new number from the user replaces it.
 */
export function statedLimit(messages: UIMessage[]): number | null {
  const current = messages.slice(messages.findLastIndex(placedOrder) + 1);
  const words = current.flatMap((m) => (m.role === 'user' ? m.parts.flatMap((p) => (p.type === 'text' ? p.text : [])) : [])).join('\n');
  const last = [...words.matchAll(LIMIT)].at(-1);
  return last ? Number((last[1] ?? last[2]).replaceAll(',', '')) || null : null;
}
