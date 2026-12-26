'use strict';
const path = require('node:path');
const { execFile } = require('node:child_process');
const { isTailscale } = require('./mobile-address.cjs');

function runHelper(script, action, config, { program = process.execPath, timeout = 30000 } = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Automatic firewall setup is available on Windows.'));
  if (!isTailscale(config.host)) return Promise.reject(new Error('Choose this PC’s Tailscale address.'));
  if (!/^[a-f0-9-]{36}$/.test(config.mappingId || '') || !Number.isInteger(config.port) || config.port < 1024 || config.port > 65535) return Promise.reject(new Error('Invalid phone connection settings.'));
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', action, '-LocalAddress', config.host,
    '-Port', String(config.port), '-Owner', config.mappingId, '-Program', program];
  return new Promise((resolve, reject) => execFile('powershell.exe', args, { windowsHide: true, timeout, maxBuffer: 32768 }, (error, stdout) => {
    try { const result = JSON.parse(stdout.trim()); if (!result.ok) throw Error(result.error); resolve(result); }
    catch (failure) { reject(new Error(error?.killed ? 'Windows took too long to answer. Try again.' : failure instanceof SyntaxError ? 'The firewall check could not finish. Try again.' : failure.message)); }
  }));
}
// Watches the one firewall rule that lets a phone reach Paddock over Tailscale.
class MobileNetwork {
  constructor({ script = path.join(__dirname, 'mobile-network.ps1'), program, testMode = false, platform = process.platform, helper = runHelper, changed = () => {} } = {}) {
    Object.assign(this, { script, program, testMode, platform, helper, changed });
    this.state = { firewall: 'unknown', firewallError: '', firewallCheckedAt: 0, firewallRulePresent: false };
    this.firewallGeneration = 0; this.firewallCheck = null; this.firewallMutation = null;
  }
  snapshot() { return { ...this.state }; }
  guard() { if (this.testMode) throw new Error('Firewall changes are disabled during tests.'); }
  async start(config) {
    // Only reads the existing rule. A saved connection that starts again never
    // asks for administrator approval.
    await this.checkFirewall(config);
  }
  stop() { this.resetFirewall(); this.changed(); }
  resetFirewall() {
    ++this.firewallGeneration; this.firewallCheck = null;
    Object.assign(this.state, { firewall: 'unknown', firewallError: '', firewallCheckedAt: 0, firewallRulePresent: false });
  }
  firewallResult(result, generation) {
    if (generation !== this.firewallGeneration) return;
    const valid = ['allowed', 'missing', 'outdated'].includes(result?.firewall);
    Object.assign(this.state, { firewall: valid ? result.firewall : 'unknown', firewallRulePresent: result?.firewallRulePresent === true, firewallCheckedAt: Date.now(), firewallError: valid ? '' : result?.firewallError || 'Windows could not confirm the firewall rule. Try checking again.' });
    this.changed();
  }
  checkFirewall(config) {
    if (this.testMode || this.platform !== 'win32' || !config.host || config.host.startsWith('127.')) return Promise.resolve(this.snapshot());
    const captured = { ...config };
    const key = JSON.stringify([captured.mappingId, captured.host, captured.port, this.program]);
    if (this.firewallMutation) return this.firewallMutation;
    if (this.firewallCheck?.key === key) return this.firewallCheck.promise;
    const generation = ++this.firewallGeneration;
    Object.assign(this.state, { firewall: 'checking', firewallError: '', firewallCheckedAt: 0, firewallRulePresent: false }); this.changed();
    const promise = Promise.resolve().then(async () => {
      try { this.firewallResult(await this.helper(this.script, 'firewall-status', captured, { program: this.program, timeout: 15000 }), generation); }
      catch (error) { this.firewallResult({ firewallError: error.message }, generation); }
      finally { if (this.firewallCheck?.generation === generation) this.firewallCheck = null; }
      return this.snapshot();
    });
    this.firewallCheck = { key, generation, promise }; return promise;
  }
  async firewall(config, remove = false) {
    this.guard();
    if (this.firewallMutation) throw new Error('Wait for the current firewall change to finish.');
    const captured = { ...config };
    const check = this.checkFirewall(captured), checkedGeneration = this.firewallGeneration;
    const status = await check;
    if (checkedGeneration !== this.firewallGeneration) throw new Error('The connection changed during the firewall check. Check the current connection again.');
    if (!remove && status.firewall === 'allowed' || remove && status.firewall === 'missing') return status;
    if (this.firewallMutation) throw new Error('Wait for the current firewall change to finish.');
    const generation = ++this.firewallGeneration;
    Object.assign(this.state, { firewall: 'checking', firewallError: '' }); this.changed();
    const mutation = Promise.resolve().then(async () => {
      try {
        const result = await this.helper(this.script, remove ? 'firewall-remove' : 'firewall', captured, { program: this.program, timeout: 120000 });
        this.firewallResult(result, generation);
      } catch (error) { this.firewallResult({ firewallError: error.message }, generation); throw error; }
      return this.snapshot();
    });
    this.firewallMutation = mutation;
    try { return await mutation; } finally { this.firewallMutation = null; }
  }
}
module.exports = { MobileNetwork, runHelper };
