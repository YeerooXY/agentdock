'use strict';
// A tool server whose tools describe their answers: one keeps to it, one does not, and one describes nonsense.
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const server = new Server({ name: 'answers', version: '1.0.0' }, { capabilities: { tools: {} } });
const number = { type: 'object', properties: { value: { type: 'number' } }, required: ['value'] };
const tools = [['right', number], ['wrong', number], ['nonsense', { type: 'object', properties: { value: { type: 'no such type' } } }]];
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.map(([name, outputSchema]) => ({ name, description: name, inputSchema: { type: 'object' }, outputSchema })) }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => ({ content: [{ type: 'text', text: 'done' }], structuredContent: { value: params.name === 'wrong' ? 'seven' : 7 } }));
server.connect(new StdioServerTransport());
