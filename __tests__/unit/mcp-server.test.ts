/** @jest-environment node */
import { handleMcpMessage } from '@/lib/mcp/server';
import { MCP_TOOLS } from '@/lib/mcp/tools';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const call = (method: string, params?: unknown, id: number | null = 1) =>
  handleMcpMessage({ jsonrpc: '2.0', id, method, params }) as Promise<any>;

describe('MCP server protocol', () => {
  it('answers initialize with a version the client asked for, or its newest', async () => {
    expect((await call('initialize', { protocolVersion: '2025-06-18' })).result.protocolVersion).toBe('2025-06-18');
    expect((await call('initialize', { protocolVersion: '2099-01-01' })).result.protocolVersion).toBe('2025-11-25');
  });

  it('sends no reply to notifications', async () => {
    expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
  });

  it('lists three read-only tools with names every client accepts', async () => {
    const { tools } = (await call('tools/list')).result;
    expect(tools.map((t: any) => t.name)).toEqual(['status_get_summary', 'incidents_search', 'incidents_get']);
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_-]{1,30}$/);
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.inputSchema.type).toBe('object');
    }
  });

  it('rejects unknown tools, unknown methods and bad arguments without throwing', async () => {
    expect((await call('tools/call', { name: 'nope' })).error.code).toBe(-32602);
    expect((await call('does/not-exist')).error.code).toBe(-32601);
    const bad = (await call('tools/call', { name: 'incidents_get', arguments: { incident_id: 'x' } })).result;
    expect(bad.isError).toBe(true);
  });

  it('registers the same tool names in the browser (WebMCP)', () => {
    const script = readFileSync(join(process.cwd(), 'public', 'webmcp.js'), 'utf8');
    const names = [...script.matchAll(/^\s+name: '([^']+)',$/gm)].map((m) => m[1]);
    expect(names).toEqual(MCP_TOOLS.map((t) => t.name));
  });
});
