import { z } from 'zod';
import { AppError } from './errors';

/** Wraps a route so every failure becomes the same JSON shape and nothing internal leaks. */
export function route<Args extends unknown[]>(handler: (request: Request, ...args: Args) => Promise<Response>) {
  return async (request: Request, ...args: Args): Promise<Response> => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      if (error instanceof AppError) {
        return Response.json({ error: { code: error.code, message: error.message, ...error.details } }, { status: error.status });
      }
      if (error instanceof z.ZodError) {
        return Response.json({ error: { code: 'BAD_REQUEST', message: z.prettifyError(error) } }, { status: 400 });
      }
      console.error(error);
      return Response.json({ error: { code: 'INTERNAL', message: 'Something went wrong' } }, { status: 500 });
    }
  };
}

export async function jsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError('BAD_REQUEST', 'Send a JSON body');
  }
}
