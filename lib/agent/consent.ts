import { rows } from '../db';
import type { User } from '../types';

const YES = /^(yes|yep|yeah|yup|ya|sure|ok(ay)?|confirm(ed)?|correct|go ahead|do it|place( it| the order| order)|order (it|now)|book it|sounds good|looks good|perfect|haan?|haan ?ji|ji|theek hai|thik hai|kar do|kardo|done|हाँ|हां|जी|👍)\b/iu;
// "yes but make it two" is an edit, not consent.
const CHANGES_SOMETHING = /\b(but|except|instead|change|swap|replace|remove|add|make it|without|wait|not|don'?t|no|cancel|only if|what|how|which|why|lekin|nahi|mat|badal|hata)\b|\?/iu;

/** A clear, unconditional yes in English or Hinglish. When in doubt this is false, and Genie asks again. */
export function isYes(text: string): boolean {
  const said = text.trim();
  if (said.length > 80 || CHANGES_SOMETHING.test(said)) return false;
  return YES.test(said) || /^(हाँ|हां|जी|👍)/u.test(said);
}

/**
 * The one confirmation id the user has just agreed to, or null. It exists only if their latest
 * message is a yes and an unexpired preview of the current cart was made before that message.
 */
export async function approvedConfirmation(user: User, latestUserText: string): Promise<string | null> {
  if (!isYes(latestUserText)) return null;
  const [row] = await rows<{ id: string }>(
    `SELECT c.id FROM confirmations c JOIN carts ON carts.user_id = c.user_id AND carts.version = c.cart_version
     WHERE c.user_id = $1 AND c.used_at IS NULL AND c.expires_at > now()
     ORDER BY c.created_at DESC LIMIT 1`,
    [user.id],
  );
  return row?.id ?? null;
}
