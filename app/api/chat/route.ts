import { APICallError, createUIMessageStreamResponse, toUIMessageStream, validateUIMessages } from 'ai';
import { z } from 'zod';
import { genieModel } from '@/lib/agent/model';
import { runGenie } from '@/lib/agent/genie';
import { requireUser } from '@/lib/auth';
import { rows } from '@/lib/db';
import { AppError } from '@/lib/errors';
import { jsonBody, route } from '@/lib/http';

export const maxDuration = 60;
const TURNS_PER_HOUR = 60;

export const POST = route(async (request) => {
  const user = await requireUser(request);
  const body = z.object({ messages: z.array(z.unknown()).min(1).max(200) }).parse(await jsonBody(request));
  const messages = await validateUIMessages({ messages: body.messages });

  const [{ count }] = await rows<{ count: number }>(
    `WITH turn AS (INSERT INTO chat_turns (user_id) VALUES ($1))
     SELECT count(*)::int AS count FROM chat_turns WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
    [user.id],
  );
  if (count >= TURNS_PER_HOUR) throw new AppError('SLOW_DOWN', 'That is a lot of messages. Please try again in a while.', 429);

  const { model } = genieModel({ freeFallback: true });
  const result = await runGenie({ user, messages, model, abortSignal: request.signal });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      originalMessages: messages,
      messageMetadata: ({ part }) => (part.type === 'finish' ? { tokens: part.totalUsage.totalTokens } : undefined),
      onError: (error) => APICallError.isInstance(error) && error.statusCode === 402
        ? 'Genie has no AI credit left right now, so the chat is paused. Your cart is safe. Please come back later.'
        : 'Genie could not answer just now. Please try again.',
    }),
  });
});
