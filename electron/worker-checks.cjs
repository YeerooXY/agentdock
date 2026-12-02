'use strict';
const { powershell, userShell } = require('./platform.cjs');

// Permission patterns must stay literal. Compound/quoted commands still run in
// Paddock's existing verification phase, outside the model's tool permissions.
function workerCheckCommand(command, { review = false, textOnly = false } = {}) {
  if (review || textOnly || typeof command !== 'string') return '';
  const value = command.trim();
  return value.length <= 4000 && /^[a-zA-Z0-9_./:@=+-]+(?: [a-zA-Z0-9_./:@=+-]+)*$/.test(value) ? value : '';
}

function checkLaunch(command, platform = process.platform) {
  const wrapper = `& {\n${command}\n}\n$paddockChecksOK = $?\nif ($null -ne $LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; if (-not $paddockChecksOK) { exit 1 }\nexit 0`;
  return platform === 'win32'
    ? { executable: powershell(), args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(wrapper, 'utf16le').toString('base64')] }
    : { executable: userShell(), args: ['-c', command] };
}

function checkOutcome({ code, timedOut, output = '' }) {
  if (code === 0 && !timedOut) return { state: 'passed', outcome: 'passed' };
  if (timedOut || code == null || ['ENOENT', 'EACCES', 'EPERM', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', 126, 127].includes(code) ||
      /CommandNotFoundException|Paddock validation sandbox unavailable|(?:^|\n)(?:Error: )?(?:windows sandbox failed:|error: unexpected argument|failed to load configuration)|^Use one Windows check command|^Windows checks require/m.test(output)) {
    return { state: 'blocked', outcome: 'blocked', failureClass: 'infrastructure' };
  }
  return { state: 'failed', outcome: 'failed', failureClass: 'checks' };
}

module.exports = { workerCheckCommand, checkLaunch, checkOutcome };
