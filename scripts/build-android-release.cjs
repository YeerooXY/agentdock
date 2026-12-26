'use strict';
// Builds the three Android files of a release and puts them into release/. Flutter writes the path of its
// folder into the app, so the phone project is copied to a folder without a personal name first.
// Usage: node scripts/build-android-release.cjs <path of flutter>. JAVA_HOME and ANDROID_HOME must be set.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync, execSync } = require('node:child_process');
const { version } = require('../package.json');
const root = path.resolve(__dirname, '..'), flutter = process.argv[2];
if (!flutter || !fs.existsSync(flutter)) throw new Error('Name the Flutter program: node scripts/build-android-release.cjs <path of flutter>');
if (!fs.readFileSync(path.join(root, 'mobile', 'pubspec.yaml'), 'utf8').includes(`version: ${version}+`)) throw new Error(`mobile/pubspec.yaml does not have version ${version}.`);

const work = fs.mkdtempSync(path.join(process.env.PUBLIC || '/tmp', 'paddock-build-')), project = path.join(work, 'mobile');
const run = command => execSync(`"${flutter}" ${command}`, { cwd: project, stdio: 'inherit' });
try {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'mobile'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const file of files) fs.cpSync(path.join(root, file), path.join(work, file));
  run('pub get');
  run('build apk --release --split-per-abi --no-pub');
  fs.mkdirSync(path.join(root, 'release'), { recursive: true });
  for (const [abi, name] of [['arm64-v8a', 'arm64'], ['armeabi-v7a', 'armv7'], ['x86_64', 'x64']]) {
    const file = `Paddock-${version}-Android-${name}.apk`, app = fs.readFileSync(path.join(project, `build/app/outputs/flutter-apk/app-${abi}-release.apk`));
    if (app.includes(os.homedir().replaceAll('\\', '/'))) throw new Error(`${file} contains the path of your home folder.`);
    fs.writeFileSync(path.join(root, 'release', file), app);
    console.log(`Built release/${file}`);
  }
} finally { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }); }
