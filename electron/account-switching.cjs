'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { readJson } = require('./storage.cjs');
const { settingsAdapter, changesModel } = require('./provider-settings.cjs');
const { copyConversation, findConversation, hasConversation } = require('./account-history.cjs');
const { resolveSelection } = require('./model-selection.cjs');
const { hasClaudeEditorContext, validateDraftText } = require('./draft-policy.cjs');
const { ordinaryConsole } = require('./worker-sessions.cjs');
const { publicSession, plainTerminalText } = require('./session-launch.cjs');
const { screenText, menuOpen } = require('./terminal-screen.cjs');
const { cleanReplay } = require('./switch-replay.cjs');
const { limitReached } = require('./session-runtime.cjs');
const { setupNeeded } = require('./providers/strategies/common.cjs');

// How long the new CLI may take to open a conversation of hundreds of megabytes.
const OPENING_MS = 90000;

// Account and model changes stage a complete replacement before touching the
// current PTY. Every failure path revokes only staged credentials and preserves
// the source console, its launch identity and its unsent draft.
// Why this console cannot change its account or model now, or null when it can.
function switchBlock(item, busy) {
  if (item.state === 'active' || busy) return 'Wait until the current reply is finished.';
  // At a used-up limit the program itself asks for another model.
  return item.state === 'attention' && !limitReached(item) ? 'Answer the question in this console first.' : null;
}

const asks = async session => menuOpen(await screenText(session));

class AccountSwitching {
  constructor(host) { this.host = host; }

  async createSetupConsole({ id, launchId, targetAccountId } = {}) {
    const h = this.host;
    ordinaryConsole(h.items.get(id));
    const source = h.items.get(id);
    if (!source?.alive || source.dismissed || source.purpose !== 'agent' || source.launchId !== launchId || source.switching || h.isBusy(id)) {
      throw new Error('This console changed. Select it again before setting up the account.');
    }
    if (!h.getAccounts() || targetAccountId === source.accountId || !h.getAccounts().choices(source.provider).some(choice => choice.id === targetAccountId && (!choice.profile || !!choice.loginCompletedAt))) {
      throw new Error('Choose a signed-in account for this provider before setting up its folder access.');
    }
    const target = h.getAccounts().getAccount(targetAccountId, source.provider);
    if (target.profile && !target.loginCompletedAt) throw new Error(`Sign in to ${target.label} before setting up its folder access.`);
    if (h.setupAccounts.has(target.id) || h.loginAccounts.has(target.id)) throw new Error(`A sign-in or setup console is already open for ${target.label}.`);
    const reservation = { id, launchId, targetAccountId };
    h.setupAccounts.set(target.id, reservation);
    try {
      const opened = await h.launcher.createOne({
        provider: source.provider, cwd: source.cwd, name: `Set up ${target.label}`, nameMode: 'custom',
        permissions: source.permissions, model: source.launchModel
      }, {
        accountId: target.id, purpose: 'setup',
        cancelCheck: () => h.items.get(id) !== source || !source.alive || source.dismissed || source.launchId !== launchId
      });
      const setup = h.items.get(opened.id);
      if (!setup?.alive || h.setupAccounts.get(target.id) !== reservation) throw new Error('The setup console could not be opened. The original console is still running.');
      h.setupAccounts.set(target.id, setup);
      h.emit('changed');
      return opened;
    } catch (error) {
      if (h.setupAccounts.get(target.id) === reservation) h.setupAccounts.delete(target.id);
      throw error;
    }
  }

  async waitForOutputIdle(session, { afterSequence = -1, timeout = 15000, quietMs = this.host.getDraftQuietMs() } = {}) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (!session.alive) throw new Error('The CLI process ended before the composer could be checked. Keep the original console open.');
      if (session.sequence > afterSequence && session.lastOutputAt && Date.now() - session.lastOutputAt >= quietMs) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('The CLI composer did not reach a stable prompt. Keep the original console open and try again.');
  }

  // The CLI can ask before it resumes a large conversation. Choosing its default
  // Resume is what the owner already confirmed when applying the change.
  async answerResumePrompt(session, strategy) {
    const answer = session.resumeAnswered ? null : strategy.resumePromptAnswer(await screenText(session));
    if (!answer) return;
    session.resumeAnswered = true;
    const sequence = session.sequence;
    session.terminal.write(answer);
    await this.waitForOutputIdle(session, { afterSequence: sequence });
  }

  async nativeDraft(session, mode, text) {
    const pending = this.host.getDraftBridge().request(session.id, session.launchId, mode, text);
    session.terminal.write('\x07');
    return pending;
  }

  validateSwitchDraft(text, provider) { return validateDraftText(text, provider); }

  async removeNativeDraftMarker(session, marker, { timeout = 15000 } = {}) {
    const deadline = Date.now() + timeout, shows = text => text.replace(/\s/g, '').includes(marker);
    let looked = -1;
    const displayed = async () => {
      if (shows(plainTerminalText(session.buffer))) return true;
      if (session.sequence === looked) return false;
      looked = session.sequence;
      return shows(await screenText(session));
    };
    while (!await displayed()) {
      if (!session.alive) throw new Error('The CLI closed while Paddock checked the draft. Keep this console open.');
      if (Date.now() >= deadline) throw new Error('The CLI did not display the draft verification marker. Keep the original console open.');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    await this.waitForOutputIdle(session);
    const deleteSequence = session.sequence;
    session.terminal.write('\x7f'.repeat(marker.length));
    await this.waitForOutputIdle(session, { afterSequence: deleteSequence });
  }

  async captureNativeDraft(session, { dismissCodexStatusPopup = false } = {}) {
    if (!session.draftSupported || !this.host.getDraftBridge()) throw new Error('Paddock could not verify the CLI composer draft. Keep the current console open.');
    const captureOnce = async () => {
      await this.waitForOutputIdle(session);
      const marker = `PDK${crypto.randomUUID().replaceAll('-', '')}`;
      const text = await this.nativeDraft(session, 'capture', marker);
      this.validateSwitchDraft(text, session.provider);
      await this.removeNativeDraftMarker(session, marker);
      if (dismissCodexStatusPopup && text === '/status') {
        const popupSequence = session.sequence;
        session.terminal.write('\x1b');
        await this.waitForOutputIdle(session, { afterSequence: popupSequence });
      }
      return text;
    };
    const first = await captureOnce();
    this.validateSwitchDraft(first, session.provider);
    const second = await captureOnce();
    this.validateSwitchDraft(second, session.provider);
    if (second !== first) throw new Error('The draft changed while Paddock checked it. Keep the current console open.');
    return second;
  }

  // The draft in the new console, or null while the program asks something there. The person answers it, not Paddock.
  async captureStagedDraft(session) {
    if (await asks(session)) return null;
    try { return await this.captureNativeDraft(session); }
    catch (error) {
      if (error.code === 'message-box' && await asks(session)) return null;
      throw error;
    }
  }

  // The new program gets the size of its console, and the drawings of the checks go. Output that cannot be tidied stays.
  async tidyStage(session, before, size) {
    const checked = session.buffer, stage = { cols: session.cols, rows: session.rows }, sequence = session.sequence;
    const quietMs = Math.min(300, this.host.getDraftQuietMs());
    session.buffer = '';
    if (stage.cols !== size.cols || stage.rows !== size.rows) {
      Object.assign(session, size); session.terminal.resize?.(size.cols, size.rows);
      try { await this.waitForOutputIdle(session, { afterSequence: sequence, timeout: 5 * quietMs, quietMs }); }
      catch (error) { if (!session.alive) throw error; }
    }
    const resized = session.buffer, tidy = await cleanReplay({ before, checked, resized, stage, size }).catch(() => null);
    // Output that arrived while the copy was drawn follows it.
    session.buffer = (tidy ?? checked + resized) + session.buffer.slice(resized.length);
  }

  // Late-bound so a strategy always reaches this instance's current methods.
  resumeDependencies() {
    return {
      awaitEventIdentity: (...args) => this.awaitEventIdentity(...args),
      waitForOutputIdle: (...args) => this.waitForOutputIdle(...args),
      captureNativeDraft: (...args) => this.captureNativeDraft(...args),
      screenText
    };
  }

  async awaitResumeIdentity(session, expectedId, timeout = 20000) {
    return settingsAdapter(session.provider).confirmResumeIdentity(this.resumeDependencies(), session, expectedId, timeout);
  }

  async awaitEventIdentity(session, expectedId, timeout = 20000) {
    const h = this.host;
    const stateFile = path.join(h.root, 'events', `${session.id}.${session.launchId}.state.json`);
    const usageFile = path.join(h.root, 'events', `${session.id}.${session.launchId}.usage.json`);
    const deadline = Date.now() + timeout, strategy = settingsAdapter(session.provider);
    let looked = -1;
    while (Date.now() < deadline) {
      if (!session.alive) throw new Error('The selected conversation could not be reopened. Keep the original console open.');
      const state = readJson(stateFile, {}), usage = readJson(usageFile, {});
      for (const event of [state, usage]) if (event.session === session.id && event.launchId === session.launchId && event.accountId === session.accountId && event.providerSessionId) {
        if (event.providerSessionId !== expectedId) throw new Error('The CLI opened a different conversation. Keep the original console open.');
        session.providerSessionId = event.providerSessionId;
        if (event.model) { session.model = event.model; session.modelId = event.modelId || event.model; }
        return;
      }
      if (session.sequence !== looked) {
        looked = session.sequence;
        // A long conversation can ask only after it has loaded. Any other question is the user's.
        await this.answerResumePrompt(session, strategy);
        const failure = strategy.stageFailure({ screen: await screenText(session), targetLabel: session.accountLabel });
        if (failure) throw new Error(failure);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error('The CLI did not confirm the selected conversation. Keep the original console open.');
  }

  async confirmCodexResumeIdentity(session, expectedId) {
    return settingsAdapter('codex').confirmResumeIdentity(this.resumeDependencies(), session, expectedId);
  }

  async switchSettings({ id, launchId, model, effort, confirmConversationReload } = {}) {
    if (confirmConversationReload !== true) throw new Error('Confirm reloading the saved conversation before applying these settings.');
    const source = this.host.items.get(id);
    if (source?.remote || source?.taskId || !changesModel(source?.provider)) throw new Error('Model switching is unavailable for this console.');
    return this.switchAccount({ id, launchId, targetAccountId: source.accountId }, { model, effort });
  }

  async switchAccount({ id, launchId, targetAccountId } = {}, settingsSelection = null) {
    const h = this.host;
    ordinaryConsole(h.items.get(id));
    const source = h.items.get(id);
    if (!source?.alive || source.dismissed || source.purpose !== 'agent' || source.launchId !== launchId) throw new Error('This console has changed. Select it again before switching.');
    if (!(settingsSelection ? changesModel(source.provider) : settingsAdapter(source.provider).switchMethod === 'resume') || !h.getAccounts()) throw new Error('Account switching is unavailable for this console.');
    if (h.switchOperations.has(id)) throw new Error('An account switch is already in progress.');
    const blocked = switchBlock(source, h.isBusy(id));
    if (blocked) throw new Error(blocked);
    if (source.switching || settingsSelection && !['open', 'ready', 'idle', 'error'].includes(source.state) && !limitReached(source)) throw new Error('This console is not ready yet. Try again in a moment.');
    const target = h.getAccounts().getAccount(targetAccountId, source.provider);
    if (!settingsSelection && target.id === source.accountId) throw new Error('Choose a different account for this console.');
    if (target.profile && !target.loginCompletedAt) throw new Error(`Sign in to ${target.label} before switching to it.`);
    const strategy = settingsAdapter(source.provider);
    const operation = (async () => {
      let staged = null, stageLaunchId = null, committed = false;
      const startedAt = Date.now();
      // Both screens name the step instead of showing the draft check in the terminal.
      const step = text => { source.switchStep = text; h.emit('changed'); };
      source.switching = true; source.switchTitle = settingsSelection ? 'Changing the model settings' : `Switching to ${target.label}`; step('Waiting for running tools');
      try {
        await h.getHub()?.waitForLaunchCalls?.(id, launchId);
        if (settingsSelection) step('Reading the model list');
        if (h.items.get(id) !== source || !source.alive || source.dismissed || !source.switching || switchBlock(source, h.isBusy(id))) throw new Error(settingsSelection ? 'Finish the current task before applying settings. The original console is still running.' : 'Finish the current task before switching accounts. The original console is still running.');
        const selection = settingsSelection ? resolveSelection(await h.getModels(source.provider, source.accountId), settingsSelection, source) : null;
        if (h.items.get(id) !== source || !source.alive || source.dismissed || source.launchId !== launchId) throw new Error('This console changed. Reopen the model choices.');
        step('Checking your draft');
        // The program offers other models in a menu of its own once a limit is used up. This change is the answer to it.
        if (settingsSelection && strategy.limitMenu(await screenText(source))) {
          const sequence = source.sequence;
          source.terminal.write('\x1b');
          await this.waitForOutputIdle(source, { afterSequence: sequence });
        }
        // The keys that read a draft would land in an open question or menu.
        if (await asks(source)) throw new Error('Answer the question or close the menu in this console first.');
        const draft = await this.captureNativeDraft(source);
        strategy.checkDraft(draft, 'source', { hasClaudeEditorContext });
        step(settingsSelection ? 'Finding the conversation' : 'Copying the conversation');
        const currentSource = h.items.get(id);
        if (currentSource !== source || !source.alive || source.dismissed || !source.switching || source.launchId !== launchId || switchBlock(source, h.isBusy(id))) throw new Error('The console changed while Paddock was checking it. The original console is still running.');
        const liveTarget = h.getAccounts().getAccount(target.id, source.provider);
        if (liveTarget.id !== target.id || liveTarget.provider !== source.provider || (liveTarget.profile && !liveTarget.loginCompletedAt)) throw new Error('The selected account changed or needs sign-in. The original console is still running.');
        // Nothing was said yet, so there is nothing to take along. The console starts again with the new choice.
        const unused = !source.said && (!source.providerSessionId || !!strategy.namesUnused && !await hasConversation(source.accountConfigDir, source.provider, source.providerSessionId));
        const history = unused ? null : strategy.findHistory ? strategy.findHistory({ home: h.agentHome, sessionId: source.providerSessionId }) : selection ? await findConversation(source.accountConfigDir, source.provider, source.providerSessionId) : await copyConversation({
          sourceConfig: source.accountConfigDir, targetConfig: liveTarget.configDir, provider: source.provider, sessionId: source.providerSessionId,
          isTargetInUse: () => [...h.items.values()].some(item => item !== source && item.alive && item.provider === source.provider && item.accountId === target.id && item.providerSessionId === source.providerSessionId)
        });
        if (h.items.get(id) !== source || !source.alive || source.dismissed || !source.switching || source.launchId !== launchId) throw new Error('The original console was closed while Paddock checked its conversation.');
        const resumeModel = selection ? selection.model : unused ? source.modelId || source.launchModel : await strategy.resumeModel({ targetAccountId: target.id, source, getThreadModel: (...args) => h.getThreadModel(...args) });
        if (!resumeModel && !unused) throw new Error(`${strategy.label} has not confirmed the current conversation model. Keep the current console open.`);
        if (h.items.get(id) !== source || !source.alive || source.dismissed || !source.switching || source.launchId !== launchId) throw new Error('The original console was closed while Paddock checked its model.');
        const resumePath = unused ? null : strategy.resumePath({ target: liveTarget, history, selection });
        const raw = { provider: source.provider, cwd: source.cwd, name: source.name, nameMode: source.nameMode, title: source.title, projectId: source.projectId, slot: source.slot, width: source.width, height: source.height, consoleKey: source.consoleKey, permissions: source.permissions, model: source.launchModel,
          ...(selection ? {} : { effort: source.launchEffort ?? null }), worktree: source.worktree, ...(source.handoff ? { handoff: source.handoff } : {}) };
        stageLaunchId = crypto.randomUUID();
        step(unused ? 'Opening the console' : 'Opening the conversation');
        staged = await h.launcher.createOne(raw, {
          resumeId: source.providerSessionId || null, fresh: unused, resumePath, accountId: target.id, sessionId: source.id, launchId: stageLaunchId, stage: true, size: strategy.stageSize(source), resumeModel, resumeEffort: selection?.effort ?? null,
          cancelCheck: () => h.items.get(id) !== source || !source.alive || source.dismissed || !source.switching || source.launchId !== launchId
        });
        const stageSession = h.pendingStages.get(stageLaunchId);
        if (!stageSession) throw new Error('The selected account console could not be started. Keep the original console open.');
        await this.waitForOutputIdle(stageSession, { timeout: OPENING_MS });
        await this.answerResumePrompt(stageSession, strategy);
        // An unused Codex console has no ID yet. The checks below show that the new one works.
        const opened = source.providerSessionId ? await this.awaitResumeIdentity(stageSession, source.providerSessionId, OPENING_MS) : null;
        await this.answerResumePrompt(stageSession, strategy);
        if (selection) {
          delete stageSession.model; delete stageSession.modelId; delete stageSession.effort; delete stageSession.settingsAt;
          stageSession.requestedSettings = { ...selection, at: Date.now(), status: 'awaiting-provider' };
          stageSession.launchEffort = selection.effort;
        }
        step('Checking the new console');
        let unchecked = null;
        if (opened?.draft == null) { await this.waitForOutputIdle(stageSession); unchecked = stageSession.buffer; }
        const targetDraft = opened?.draft ?? await this.captureStagedDraft(stageSession);
        if (targetDraft === null) {
          // The console opens with the question, unless a draft has to go into the message box behind it.
          const screen = await screenText(stageSession);
          if (draft !== '' || strategy.stageFailure({ screen, targetLabel: target.label })) {
            throw new Error(settingsSelection || strategy.asksPerChat(screen) ? `${settingsSelection ? strategy.label : target.label} asks a question first. Send or clear your draft, then try again.` : setupNeeded(target.label, 'asks a question first'));
          }
        } else {
          strategy.checkDraft(targetDraft, 'target', { hasClaudeEditorContext });
          if (targetDraft !== '') throw new Error('The selected account opened with a draft already present. Keep the original console open.');
        }
        // The new composer was just read twice and is empty, like the draft.
        if (draft !== '') {
          const marker = `PDK${crypto.randomUUID().replaceAll('-', '')}`;
          step('Restoring your draft');
          await this.nativeDraft(stageSession, 'restore', draft + marker);
          await this.removeNativeDraftMarker(stageSession, marker);
          const restored = await this.captureNativeDraft(stageSession);
          if (restored !== draft) throw new Error('The selected account could not confirm the exact unsent draft. Keep the original console open.');
        }
        if (unchecked !== null) await this.tidyStage(stageSession, unchecked, { cols: source.cols || 110, rows: source.rows || 30 });
        if (h.items.get(id) !== source || !source.alive || source.dismissed || !source.switching || source.launchId !== launchId || switchBlock(source, h.isBusy(id))) throw new Error(`The console changed while Paddock was ${settingsSelection ? 'applying settings' : 'switching accounts'}. The original console is still running.`);
        const finalTarget = h.getAccounts().getAccount(target.id, source.provider);
        if (finalTarget.id !== liveTarget.id || finalTarget.provider !== source.provider || (finalTarget.profile && !finalTarget.loginCompletedAt)) throw new Error('The selected account changed. The original console is still running.');
        const resized = stageSession.cols !== (source.cols || 110) || stageSession.rows !== (source.rows || 30);
        Object.assign(stageSession, {
          name: source.name, nameMode: source.nameMode, title: source.title, projectId: source.projectId,
          slot: source.slot, width: source.width || 1, height: source.height || 1,
          cols: source.cols || 110, rows: source.rows || 30, accountLabel: finalTarget.label
        });
        h.refreshContextFile(source);
        if (resized) stageSession.terminal.resize?.(stageSession.cols, stageSession.rows);
        h.getHub()?.revoke(id, source.launchId);
        h.getDraftBridge()?.unregister(id, source.launchId);
        stageSession.switching = false; delete stageSession.resumeAnswered;
        h.items.set(id, stageSession); h.pendingStages.delete(stageLaunchId); committed = true;
        h.emit('changed');
        h.emit('output', { id, launchId: stageSession.launchId, data: stageSession.buffer, sequence: stageSession.sequence, reset: true });
        try { source.terminal.kill(); } catch {}
        // The console opened with a question, so the chat goes on only after its answer.
        staged = { ...publicSession(stageSession), ...(targetDraft === null ? { asks: true } : {}) };
      } catch (error) {
        const stageSession = stageLaunchId && h.pendingStages.get(stageLaunchId);
        // Nobody can close a menu or answer a question in the hidden new console.
        const failure = stageSession ? strategy.stageFailure({ screen: await screenText(stageSession), targetLabel: target.label })
          || (error.code === 'message-box' ? settingsSelection ? 'The restarted console did not open its message box. Try again.' : setupNeeded(target.label, 'did not open its message box') : null) : null;
        if (failure && h.items.get(id) === source && source.alive && !source.dismissed) {
          error = new Error(failure);
          h.emit('changed');
        }
        if (stageSession) {
          h.pendingStages.delete(stageLaunchId);
          h.getHub()?.revoke(stageSession.id, stageSession.launchId); h.getDraftBridge()?.unregister(stageSession.id, stageSession.launchId);
          try { stageSession.terminal.kill(); } catch {}
        }
        // The step and time go to the log, so a failed change can be traced without a screenshot.
        h.emit('switch-failed', { provider: source.provider, settings: !!settingsSelection, step: source.switchStep, seconds: Math.round((Date.now() - startedAt) / 1000), message: error.message });
        throw error;
      } finally {
        if (!committed && h.items.get(id) === source) { source.switching = false; delete source.switchTitle; delete source.switchStep; h.emit('changed'); }
        h.switchOperations.delete(id);
      }
      return staged;
    })();
    h.switchOperations.set(id, operation);
    return operation;
  }
}

module.exports = { AccountSwitching, switchBlock };
