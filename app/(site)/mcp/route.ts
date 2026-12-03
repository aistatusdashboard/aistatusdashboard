import { NextRequest, NextResponse } from 'next/server';
import { handleMcpMessage } from '@/lib/mcp/server';

export const dynamic = 'force-dynamic';

// MCP endpoint (Streamable HTTP, stateless): POST one JSON-RPC message, get one
// JSON response. Public and read-only, so any origin may call it.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID',
  'Access-Control-Max-Age': '86400',
};
const MAX_BODY_BYTES = 64 * 1024;

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { ...CORS, 'Cache-Control': 'no-store' } });

export async function POST(request: NextRequest) {
  let payload: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Request too large' } }, 413);
    }
    payload = JSON.parse(raw);
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  // Older protocol versions allowed a batch; answer one if sent.
  if (Array.isArray(payload)) {
    if (!payload.length || payload.length > 20) {
      return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, 400);
    }
    const replies = (await Promise.all(payload.map(handleMcpMessage))).filter(Boolean);
    return replies.length ? json(replies) : new NextResponse(null, { status: 202, headers: CORS });
  }

  const reply = await handleMcpMessage(payload);
  // Notifications and client responses get 202 with no body.
  if (!reply) return new NextResponse(null, { status: 202, headers: CORS });
  return json(reply);
}

// This server offers no server-to-client stream, so GET is not supported (the
// spec's answer for that is 405). A person opening the URL gets a pointer.
export async function GET() {
  return NextResponse.json(
    {
      name: 'AI Status MCP server',
      transport: 'Streamable HTTP: POST JSON-RPC 2.0 to this URL',
      endpoint: 'https://aistatusdashboard.com/mcp',
      tools: ['status_get_summary', 'incidents_search', 'incidents_get'],
      about: 'https://aistatusdashboard.com/how-it-works',
    },
    { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } }
  );
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { ...CORS, Allow: 'POST, OPTIONS' } });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
