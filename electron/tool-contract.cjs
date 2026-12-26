'use strict';
const DOCK_TOOLS = [
  { name: 'dock_context', description: 'Read project context when needed. Retain sinceContextRevision to omit unchanged instructions.', inputSchema: { type: 'object', properties: { detail: { enum: ['project', 'shared', 'study', 'chat'] }, part: { type: 'integer', minimum: 1 }, includeProject: { type: 'boolean' }, sinceContextRevision: { type: 'object', properties: { instructions: { type: 'string', pattern: '^[a-f0-9]{64}$' }, project: { anyOf: [{ type: 'string', pattern: '^[a-f0-9]{64}$' }, { type: 'null' }] } }, required: ['instructions', 'project'], additionalProperties: false }, sinceReflectionRevision: { type: 'string', pattern: '^[a-f0-9]{64}$' } }, additionalProperties: false } },
  { name: 'dock_tools', description: 'Show enabled integrations and tool counts, fetching server metadata when uncached. Counts stay null on connection failure. Select a connection and optional query for 20 tool names per page; pass nextOffset as offset for more. Select a full tool name for its schema. Use dock/setup_status for setup.', inputSchema: { type: 'object', properties: { connection: { type: 'string' }, query: { type: 'string', maxLength: 200 }, offset: { type: 'integer', minimum: 0 }, tool: { type: 'string' } }, additionalProperties: false } },
  { name: 'dock_call', description: 'Call a shared tool with the name and arguments from dock_tools. Credentials are supplied by Paddock.', inputSchema: { type: 'object', properties: { tool: { type: 'string' }, arguments: { type: 'object', additionalProperties: true } }, required: ['tool', 'arguments'], additionalProperties: false } }
];
// These two only read, so an agent need not ask the person before it uses them. dock_call can reach tools that change something.
const READ_ONLY = ['dock_context', 'dock_tools'];
// Agents pick tools by name and description. Naming the connected tools and
// what they do lets a search for "3D model" or "upscale" find dock_call.
function describedTools(connections = []) {
  const list = connections.slice(0, 30).map(x => `${x.id} (${String(x.description || x.name || '').replace(/\s+/g, ' ').slice(0, 140)})`).join('; ');
  if (!list) return DOCK_TOOLS;
  const extra = { dock_tools: ` Connected now: ${list}.`, dock_call: ` Use a connected tool whenever the task fits, without waiting to be asked: ${list}.` };
  return DOCK_TOOLS.map(tool => extra[tool.name] ? { ...tool, description: tool.description + extra[tool.name] } : tool);
}
const textResult = (text, isError = false) => ({ content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) });
module.exports = { DOCK_TOOLS, READ_ONLY, describedTools, textResult };
