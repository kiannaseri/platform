const fs = require('node:fs');
const path = require('node:path');
const backend = path.resolve(__dirname, '../../backend');
const {config} = require(path.join(backend, 'dist/config.js'));
const {restoreStorageBackup} = require(path.join(backend, 'dist/scripts/restoreStorageBackup.js'));
if (!process.argv.includes('--confirm-service-stopped')) throw Error('Stop Teashop before initial restoration and pass --confirm-service-stopped.');
if (!process.env.STORAGE_ROOT || !path.isAbsolute(process.env.STORAGE_ROOT)) throw Error('Set an absolute STORAGE_ROOT in the production configuration.');
const output = path.join(config.etlOutputDir, 'management.db');
if (fs.existsSync(output)) throw Error('The active database already exists. This helper is for a fresh installation.');
const backup = path.resolve(__dirname, '../../data-backup');
const result = restoreStorageBackup('initial', backup, {
  sources: config.dataDir, output: config.etlOutputDir, app: config.appDataDir,
});
console.log(JSON.stringify(result));
