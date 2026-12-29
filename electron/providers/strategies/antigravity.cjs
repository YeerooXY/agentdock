'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { cliAdapter } = require('./cli.cjs');
const { limitGroup, limitThatStopped, limitMenu } = require('./antigravity-limits.cjs');

// The line below the message box ends with "Gemini Neon · high", or with "Orchestrator" alone.
function shownModel(screen) {
  const last = String(screen || '').split('\n').map(line => line.trim()).filter(Boolean).at(-1) || '';
  const match = /(?:^|\s·\s)([^·]+?)(?:\s·\s(none|low|medium|high|xhigh|max))?$/.exec(last.replace(/^\? for shortcuts\s+/, ''));
  return match ? { name: match[1].trim(), effort: match[2] || null } : null;
}

// Antigravity reports the conversation only with its next message. Its screen says when it did not find the
// conversation or does not know the model; then it goes on with others.
async function confirmResumeIdentity({ waitForOutputIdle, screenText }, session, expectedId) {
  await waitForOutputIdle(session);
  const screen = (await screenText(session)).replace(/\s+/g, ' ');
  if (/conversation "[^"]*" not found/i.test(screen)) throw new Error('Antigravity did not find this conversation. Keep the original console open.');
  if (/is not recognized as a known model/i.test(screen)) throw new Error('Antigravity does not offer this model any more. Refresh the choices.');
  session.providerSessionId = expectedId;
}

function antigravityAdapter(settings) {
  const cli = cliAdapter(settings);
  return {
    ...cli,
    // One account is signed in at a time, so only the model changes in a running chat.
    switchMethod: 'model', label: 'Antigravity',
    // Ctrl+G hands the draft over in a file of the temporary folder.
    prepareEditor({ purpose, node, draftBridge }) {
      if (purpose !== 'agent' || !node || !draftBridge) return { editorRoots: [], tempRoot: null };
      // Windows can name that folder in a short form such as RUNNER~1. The file arrives in either form.
      try { return { editorRoots: [...new Set([fs.realpathSync(os.tmpdir()), fs.realpathSync.native(os.tmpdir())])], tempRoot: null }; }
      catch { return { editorRoots: [], tempRoot: null }; }
    },
    findHistory({ home = os.homedir(), sessionId }) {
      const file = path.join(home, '.gemini/antigravity-cli/conversations', `${sessionId}.db`);
      let info; try { info = fs.lstatSync(file); } catch { /* It is said below. */ }
      if (!/^[a-f0-9-]{36}$/i.test(sessionId || '') || !info?.isFile()) throw new Error('The selected conversation history was not found. Keep the current console open.');
      return { file };
    },
    confirmResumeIdentity,
    // Its list belongs to a sign-in that only the person should use, so it is not read before they open it.
    effort: { command: level => `/effort ${level}`, idle: true, shown: screen => shownModel(screen)?.effort || null },
    currentModel(screen, models) {
      const shown = shownModel(screen), found = shown && models.find(model => model.name === shown.name);
      return found ? { model: found.id, effort: found.efforts.includes(shown.effort) ? shown.effort : null } : null;
    },
    // The person can also change the model in the program itself. Its screen names the one in use. Before the first look at
    // it, the limit that stopped a turn tells which models the console uses.
    limitGroup: session => limitGroup(session.shownModel) || limitGroup(session.modelId || session.model || session.launchModel) || session.stoppedBy?.group || null,
    async afterTurn({ home = os.homedir(), session, readScreen, since }) {
      const screen = await readScreen(), name = shownModel(screen)?.name, model = limitGroup(name) ? name : null;
      return { model, limit: await limitThatStopped({ home, session, screen, since, model: model || session.shownModel || session.modelId || session.launchModel }) };
    },
    limitMenu,
    launchArgs(ctx) {
      // A conversation that is only reopened keeps its own model.
      const model = ctx.resumeModel || (ctx.resumeId ? null : ctx.model);
      return cli.launchArgs({ ...ctx, model: null, firstArgs: [
        ...(model ? ['--model', model] : []), ...(model && ctx.resumeEffort ? ['--effort', ctx.resumeEffort] : []), ...(ctx.firstArgs || [])] });
    }
  };
}

module.exports = { antigravityAdapter, shownModel };
