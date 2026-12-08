import { createFileRoute } from '@tanstack/react-router';
import { renderLlmsTxt } from '@/services/markdown/dataMarkdown';

export const Route = createFileRoute('/llms.txt')({
  server: {
    handlers: {
      GET: ({ request }) =>
        new Response(renderLlmsTxt(new URL(request.url).origin), {
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
            'Access-Control-Allow-Origin': '*',
          },
        }),
    },
  },
});
