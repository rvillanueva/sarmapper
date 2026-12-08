import { createFileRoute } from '@tanstack/react-router';
import {
  MARKDOWN_HEADERS,
  parseDataQuery,
  renderDataIndex,
  renderLookup,
} from '@/services/markdown/dataMarkdown';

export const Route = createFileRoute('/data.md')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const url = new URL(request.url);
        const query = parseDataQuery(url.searchParams);
        if (!query.profile) {
          return new Response(renderDataIndex(url.origin), { headers: MARKDOWN_HEADERS });
        }
        const { status, body } = renderLookup(url.origin, query);
        return new Response(body, { status, headers: MARKDOWN_HEADERS });
      },
    },
  },
});
