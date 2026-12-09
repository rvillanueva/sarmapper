import { handleChatRequest } from "../../../server/chatAgent";

export const runtime = "nodejs";
// Allow long agent turns (Vercel function limit).
export const maxDuration = 300;

export function POST(request: Request) {
  return handleChatRequest(request);
}
