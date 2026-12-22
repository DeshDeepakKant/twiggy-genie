import { requireUser } from '@/lib/auth';
import { route } from '@/lib/http';
import { trackOrder } from '@/lib/orders';

export const maxDuration = 60;
const STREAM_MS = 50_000; // end before the host cuts us off; EventSource reconnects by itself
const CHECK_MS = 2_000;

/** Server-sent events: one message each time the order's status changes. */
export const GET = route(async (request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(request);
  const { id } = await params;
  let order = await trackOrder(user, id);

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = () => controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
      const stopAt = Date.now() + STREAM_MS;
      try {
        send();
        while (!request.signal.aborted && Date.now() < stopAt && order.status !== 'DELIVERED' && order.status !== 'CANCELLED') {
          await new Promise((resolve) => setTimeout(resolve, CHECK_MS));
          const before = order.status;
          order = await trackOrder(user, id);
          if (order.status !== before) send();
        }
        controller.close();
      } catch {
        // The browser closed the connection.
      }
    },
  });
  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform' } });
});
