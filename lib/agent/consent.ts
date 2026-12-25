import { isToolUIPart, type UIMessage } from 'ai';
import { rows } from '../db';
import type { User } from '../types';

export const textOf = (message?: UIMessage) =>
  message?.parts.map((part) => (part.type === 'text' ? part.text : '')).join(' ').trim() ?? '';

const YES = /^(yes|yep|yeah|yup|ya|sure|ok(ay)?|confirm(ed)?|correct|go ahead|do it|place( it| the order| order)|order (it|now)|book it|sounds good|looks good|perfect|haan?|haan ?ji|ji|theek hai|thik hai|kar do|kardo|done|हाँ|हां|जी|👍)\b/iu;
// "yes but make it two" is an edit, not consent.
const CHANGES_SOMETHING = /\b(but|except|instead|change|swap|replace|remove|add|make it|without|wait|not|don'?t|no|cancel|only if|what|how|which|why|lekin|nahi|mat|badal|hata)\b|\?/iu;

/** A clear, unconditional yes in English or Hinglish. When in doubt this is false, and Genie asks again. */
export function isYes(text: string): boolean {
  const said = text.trim();
  if (said.length > 80 || CHANGES_SOMETHING.test(said)) return false;
  return YES.test(said) || /^(हाँ|हां|जी|👍)/u.test(said);
}

/** The confirmation id in Genie's last message, which is the one preview the user is looking at. */
function previewOnScreen(messages: UIMessage[]): string | null {
  const parts = messages.findLast((m) => m.role === 'assistant')?.parts ?? [];
  const ids = parts.map((part) => isToolUIPart(part) && part.state === 'output-available'
    ? (part.output as { structuredContent?: { confirmation_id?: string } }).structuredContent?.confirmation_id : undefined);
  return ids.findLast(Boolean) ?? null;
}

/**
 * What the user's latest message agrees to. approvedId is the preview they can see, if they said
 * yes to it. A yes to some other question approves nothing. "outdated" means they said yes, but the
 * cart changed or ten minutes passed since that preview. A used id is not outdated: something was
 * ordered with it, so place_order gets it and gives the exact reason for saying no.
 */
export async function readAnswer(user: User, messages: UIMessage[]): Promise<{ approvedId: string | null; outdated: boolean }> {
  const shown = previewOnScreen(messages);
  if (!shown || !isYes(textOf(messages.findLast((m) => m.role === 'user')))) return { approvedId: null, outdated: false };
  const usable = await rows(
    `SELECT 1 FROM confirmations c JOIN carts ON carts.user_id = c.user_id
     WHERE c.id = $1 AND c.user_id = $2 AND (c.used_at IS NOT NULL OR (carts.version = c.cart_version AND c.expires_at > now()))`,
    [shown, user.id],
  );
  return usable.length ? { approvedId: shown, outdated: false } : { approvedId: null, outdated: true };
}
