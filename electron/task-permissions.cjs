'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { programLaunch, powershell } = require('./platform.cjs');
const { checkLaunch, workerCheckCommand } = require('./worker-checks.cjs');

const profiles = ['reviewer', 'editor', 'tester', 'builder'];
const policyFile = '.paddock/permissions.json';
const validationProfile = 'paddock-validation';

function commands(value) {
  if (!Array.isArray(value) || value.length > 20 || value.some(command =>
    typeof command !== 'string' || command.length > 300 || workerCheckCommand(command) !== command ||
    !/^[a-zA-Z0-9]/.test(command) || /(?:^|[ /])\.\.(?:[ /]|$)|(?:^| )[/\\]|\b[A-Za-z]:[\\/]/.test(command))) {
    throw Error('List up to 20 literal workspace commands. Use a project script for compound commands.');
  }
  return [...new Set(value)];
}

async function taskPermissions(git, repo, revision, args) {
  const entry = await git(repo, ['ls-tree', revision, '--', policyFile]);
  let defaults = {};
  if (entry) {
    if (!/^100(?:644|755) blob /.test(entry)) throw Error('Use a regular file for ' + policyFile + '.');
    try { defaults = JSON.parse(await git(repo, ['show', revision + ':' + policyFile])); }
    catch { throw Error('Read valid JSON from ' + policyFile + ' in the base commit.'); }
    if (!defaults || typeof defaults !== 'object' || Array.isArray(defaults) ||
      Object.keys(defaults).some(key => !['profile', 'allowCommands'].includes(key))) throw Error('Use profile and allowCommands in ' + policyFile + '.');
  }
  if (!entry && args.profile === undefined && args.allowCommands === undefined) return null;
  const profile = args.profile ?? defaults.profile ?? 'builder';
  if (!profiles.includes(profile)) throw Error('Choose reviewer, editor, tester or builder permissions.');
  const allowed = commands(defaults.allowCommands ?? []);
  const requested = args.allowCommands === undefined
    ? (['tester', 'builder'].includes(profile) ? allowed : [])
    : commands(args.allowCommands);
  if (requested.some(command => !allowed.includes(command))) throw Error('Each requested command needs authorization in ' + policyFile + ' at the base commit.');
  if (requested.length && ['reviewer', 'editor'].includes(profile)) throw Error('Choose tester or builder to run commands.');
  return { profile, allowCommands: requested, checkAllowed: allowed.includes(args.checks) };
}

function permissionRoute(policy, provider) {
  if (!policy) return;
  if (provider !== 'pi') throw Error('This provider cannot enforce the selected workspace permission profile. Choose Pi.');
}

function sandboxedCheck(command, executable, platform = process.platform) {
  commands([command]);
  // Windows restricted tokens put PowerShell in ConstrainedLanguage mode.
  const script = "$ErrorActionPreference = 'Stop'\n& " + command.split(' ').map(word => "'" + word + "'").join(' ') +
    '\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }';
  const check = platform === 'win32'
    ? { executable: powershell(), args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')] }
    : checkLaunch(command, platform);
  const sandbox = platform === 'win32' ? ['-c', 'windows.sandbox="elevated"'] : [platform === 'darwin' ? 'macos' : 'linux'];
  // The sandbox subcommand accepts config overrides but launches no model.
  return programLaunch(executable, ['sandbox', ...sandbox, '-P', validationProfile,
    '-c', 'approval_policy="never"', '--', check.executable, ...check.args]);
}

function validationEnvironment(home, folder) {
  const root = fs.realpathSync.native(folder).replaceAll('\\', '/');
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, 'config.toml'), [
    `[permissions.${validationProfile}.filesystem]`,
    '":minimal" = "read"',
    `${JSON.stringify(root)} = "write"`,
    `${JSON.stringify(root + '/.git')} = "deny"`,
    `[permissions.${validationProfile}.network]`,
    'enabled = false',
    ''
  ].join('\n'), { mode: 0o600 });
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TERM|LANG)$/i.test(key)));
  return { ...env, CODEX_HOME: home };
}

function workspacePath(folder, relative, { missing = false } = {}) {
  if (typeof relative !== 'string' || relative.length > 500 || /[\\:\x00-\x1f]/.test(relative) ||
    relative.split('/').some(part => !part || /^\.{1,2}$|[. ]$|^\.git$|^(?:con|nul|prn|aux|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))) {
    throw Error('Use a regular workspace-relative path.');
  }
  const root = fs.realpathSync.native(folder);
  let current = root;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!stat && missing) continue;
    if (!stat || stat.isSymbolicLink() || fs.realpathSync.native(current) !== current || (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))) {
      throw Error('Use a regular file or directory within the workspace.');
    }
  }
  return current;
}

module.exports = { profiles, taskPermissions, permissionRoute, sandboxedCheck, validationEnvironment, workspacePath };
