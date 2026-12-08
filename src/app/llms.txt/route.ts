import { renderLlmsTxt } from '@/services/markdown/dataMarkdown';

export function GET(request: Request) {
  return new Response(renderLlmsTxt(new URL(request.url).origin), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
