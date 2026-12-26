'use strict';
// Links a permission question to the call it asks about. The hook keeps digests instead of calls, and the reader of
// the conversation record finds the open call with the same one.
const crypto = require('node:crypto'), path = require('node:path');
const sorted = value => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
const requestDigest = (name, input) => crypto.createHash('sha256').update(JSON.stringify([name, sorted(input)])).digest('hex').slice(0, 24);

// Calls of one answer ask together, and other agents of the console ask as well. Every hook adds a line of its own:
// the conversation, the agent when it is not the main one, and the digest.
const requestsFile = (root, session, launch) => path.join(root, 'events', `${session}.${launch}.requests.txt`);
const requestLine = input => `${input.session_id} ${input.agent_id || '-'} ${requestDigest(input.tool_name, input.tool_input)}\n`;
/** The last requests of a conversation, oldest first. More than these are not open together. */
const readRequests = (text, conversation) => [...text.matchAll(/^(\S+) ([\w-]{1,80}) ([a-f0-9]{24})$/gm)].filter(line => line[1] === conversation)
  .slice(-20).map(([, , agent, digest]) => ({ agent: agent === '-' ? null : agent, digest }));
module.exports = { requestDigest, requestsFile, requestLine, readRequests };
