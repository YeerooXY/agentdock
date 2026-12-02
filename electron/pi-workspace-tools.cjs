'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { killTree, redactText } = require('./delegation.cjs');
const { sandboxedCheck, validationEnvironment, workspacePath } = require('./task-permissions.cjs');
const { checkOutcome } = require('./worker-checks.cjs');

const text = value => ({ content: [{ type: 'text', text: value }] });
const fileSchema = { path: { type: 'string', description: 'Workspace-relative path with forward slashes.' } };
const maxFile = 256 * 1024;
function tool(name, description, properties, required, execute) {
  return { name, label: description, description, parameters: { type: 'object', properties, required, additionalProperties: false }, execute };
}

function workspaceTools({ permissions, workFolder, validationExecutable, promptFile }) {
  const tools = [
    tool('list_workspace', 'List a workspace directory. Omit path for the root.', fileSchema, [], async (_id, args) => {
      const directory = args.path === undefined ? fs.realpathSync.native(workFolder) : workspacePath(workFolder, args.path);
      const entries = fs.readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.name !== '.git' && !entry.isSymbolicLink())
        .map(entry => entry.name + (entry.isDirectory() ? '/' : ''));
      return text(entries.join('\n').slice(0, 16000));
    }),
    tool('read_workspace_file', 'Read a UTF-8 file up to 256 KiB.', fileSchema, ['path'], async (_id, args) => {
      const file = workspacePath(workFolder, args.path);
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > maxFile) throw Error('Choose a workspace file up to 256 KiB.');
      return text(fs.readFileSync(file, 'utf8'));
    })
  ];
  if (['editor', 'builder'].includes(permissions.profile)) {
    tools.push(tool('write_workspace_file', 'Write a UTF-8 file up to 256 KiB.',
      { ...fileSchema, content: { type: 'string' } }, ['path', 'content'], async (_id, args) => {
        if (typeof args.content !== 'string' || Buffer.byteLength(args.content) > maxFile) throw Error('Use up to 256 KiB of text.');
        const file = workspacePath(workFolder, args.path, { missing: true });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, args.content);
        return text('File saved.');
      }));
  }
  if (['tester', 'builder'].includes(permissions.profile) && permissions.allowCommands.length && validationExecutable) {
    tools.push(tool('run_validation', 'Run an approved workspace validation command.',
      { command: { type: 'string', enum: permissions.allowCommands } }, ['command'], async (_id, args, signal) => {
        if (!permissions.allowCommands.includes(args.command)) throw Error('Choose an approved validation command.');
        const launch = sandboxedCheck(args.command, validationExecutable);
        const env = validationEnvironment(path.join(path.dirname(promptFile), 'validation-config'), workFolder);
        const result = await new Promise(resolve => {
          const child = execFile(launch.executable, launch.args, { cwd: fs.realpathSync.native(workFolder),
            env, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', stop);
            const output = redactText(String(stdout || '') + String(stderr || ''), process.env).slice(-8000);
            resolve({ code: error ? error.code ?? null : 0, timedOut: stopped, output });
          });
          let stopped = false;
          const stop = () => { stopped = true; killTree(child); };
          const timer = setTimeout(stop, 120000);
          signal?.addEventListener('abort', stop, { once: true });
          if (signal?.aborted) stop();
        });
        const outcome = checkOutcome(result);
        return { ...text(`${outcome.state} (exit ${result.code ?? 'unavailable'})\n${result.output}`), details: outcome };
      }));
  }
  let pending = Promise.resolve();
  for (const tool of tools) {
    const execute = tool.execute;
    tool.execute = (...args) => {
      const current = pending.then(() => execute(...args));
      pending = current.catch(() => {});
      return current;
    };
  }
  return tools;
}

module.exports = { workspaceTools };
