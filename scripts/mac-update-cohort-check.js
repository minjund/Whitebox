'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { downloadOfficialFile } = require('./official-download');
if (process.platform !== 'darwin') throw new Error('Official Mac cohort checks require macOS');
for (const version of ['1.7.3', '1.8.4', '1.8.5', '1.8.6', '2.0.1', '2.0.6', '2.0.7', '2.0.8', '2.0.9', '2.0.10', '2.0.11', '2.0.12', '2.0.13', '2.0.14', '2.0.15', '2.0.16', '2.0.17', '2.0.18', '2.0.19', '2.0.20', '2.0.21', '2.0.22', '2.0.23', '2.0.24', '2.0.25', '2.0.26', '2.0.27', '2.0.28', '2.0.29', '2.0.30', '2.0.31', '2.0.32', '2.0.33', '2.0.34', '2.0.35', '2.0.36', '2.0.37', '2.0.38', '2.0.39', '2.0.40', '2.0.41', '2.0.42', '2.0.43', '2.0.44', '2.0.45', '2.1.0', '2.1.1', '2.2.0', '2.3.0', '2.4.0', '2.5.0', '2.6.0', '2.7.0', '2.7.1', '2.8.0', '2.9.0', '2.9.1', '2.9.2', '2.9.3', '2.9.4', '2.10.0', '2.11.0', '2.12.0', '2.12.1', '2.13.0', '2.13.1', '2.13.2', '2.13.3', '2.13.4', '2.13.6', '2.13.7', '2.14.0', '2.15.0', '2.16.0', '2.17.0', '2.17.1', '2.18.0', '2.19.0', '2.19.1', '2.20.0', '2.21.0', '2.22.0', '2.23.0', '2.23.1', '2.23.2', '2.24.0', '2.25.0', '2.26.0', '2.27.0', '2.28.0', '2.29.0', '2.29.1', '2.30.0', '2.31.0', '2.32.0', '2.33.0']) {
  const name = `Whitebox-${version}-${process.arch}.dmg`;
  const inputs = fs.mkdtempSync(path.join(os.tmpdir(), 'whitebox-mac-official-'));
  try {
    const sourceDmg = path.join(inputs, name);
    downloadOfficialFile(`https://github.com/minjund/Whitebox/releases/download/v${version}/${name}`, sourceDmg);
    const result = spawnSync(process.execPath, [path.join(__dirname, 'mac-packaged-update-button.js')], {
      env: { ...process.env, WHITEBOX_MAC_SOURCE_VERSION: version, WHITEBOX_MAC_SOURCE_DMG: sourceDmg }, stdio: 'inherit', timeout: 240000,
    });
    if (result.error || result.status !== 0) throw new Error(`Official Mac ${version} cohort failed: ${result.error || result.status}`);
  } finally { fs.rmSync(inputs, { recursive: true, force: true }); }
  console.log(`PASS official Mac ${version} -> candidate on ${process.arch}`);
}
