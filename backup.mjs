import { constants, readFileSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, mkdtemp, realpath, rename, rm, stat } from 'node:fs/promises';
import { DatabaseSync, backup } from 'node:sqlite';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const configFile = 'backup-settings.local.json';
const unique = () => randomUUID();
const stamp = () => new Date().toISOString().replaceAll(':', '-');
const folderKey = p => process.platform === 'win32' ? p.toLowerCase() : p;

export function configuredFolder() {
  if (process.env.INVENTORY_BACKUP_DIR) return process.env.INVENTORY_BACKUP_DIR;
  try {
    const setting = JSON.parse(readFileSync(configFile, 'utf8'));
    if (typeof setting.directory !== 'string' || !setting.directory.trim()) {
      throw new Error('Backup settings must specify a destination folder.');
    }
    return setting.directory;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function checkedFolder(dbPath, folder) {
  const dest = await realpath(resolve(folder));
  if (!(await stat(dest)).isDirectory()) throw new Error('Choose an existing backup folder.');
  const liveFolder = await realpath(dirname(resolve(dbPath)));
  if (folderKey(liveFolder) === folderKey(dest)) {
    throw new Error('Use a separate folder, not the folder that holds the live SQLite file.');
  }
  return dest;
}

export async function snapshotInventory(dbPath, folder, name = 'inventory-' + stamp() + '-' + unique() + '.sqlite') {
  if (basename(name) !== name || !/^inventory-[a-z0-9.-]+\.sqlite$/i.test(name)) {
    throw new Error('Invalid backup filename.');
  }
  const dest = await checkedFolder(dbPath, folder);
  const sourcePath = await realpath(resolve(dbPath));
  const target = join(dest, name);
  if (folderKey(target) === folderKey(sourcePath)) throw new Error('Cannot overwrite the active database.');

  const source = new DatabaseSync(sourcePath, {readOnly: true, timeout: 5000});
  let workDir, partial;
  try {
    const count = source.prepare('SELECT count(*) AS count FROM inventory_events').get().count;
    if (!count) return {status: 'empty'};
    workDir = await mkdtemp(join(tmpdir(), 'cwm-inventory-backup-'));
    const localFile = join(workDir, 'snapshot.sqlite');
    await backup(source, localFile);
    const check = new DatabaseSync(localFile, {timeout: 5000});
    let snapshotCount;
    try {
      check.exec('PRAGMA journal_mode=DELETE');
      const result = check.prepare('PRAGMA quick_check').all();
      if (result.length !== 1 || result[0].quick_check !== 'ok') {
        throw new Error('SQLite backup did not pass its integrity check.');
      }
      snapshotCount = check.prepare('SELECT count(*) AS count FROM inventory_events').get().count;
      if (!snapshotCount) throw new Error('SQLite backup contains no inventory history.');
    } finally {
      check.close();
    }
    partial = join(dest, '.' + name + '.' + unique() + '.partial');
    await copyFile(localFile, partial, constants.COPYFILE_EXCL);
    await chmod(partial, 0o600);
    await rename(partial, target);
    return {status: 'saved', path: target, count: snapshotCount};
  } finally {
    source.close();
    if (partial) await rm(partial, {force: true}).catch(() => {});
    if (workDir) await rm(workDir, {recursive: true, force: true}).catch(() => {});
  }
}

export function watchBackups({dbPath, folder, delay = 10000, retryDelay = 60000, log = console}) {
  let timer, running, pending = false, stopping = false;
  const session = unique();
  function arm(wait) {
    if (stopping || timer || running || !pending) return;
    timer = setTimeout(() => {
      timer = undefined;
      void write();
    }, wait);
    timer.unref();
  }
  function write() {
    if (running) return running;
    if (!pending) return Promise.resolve(true);
    pending = false;
    const name = 'inventory-' + new Date().toISOString().slice(0, 10) + '-' + session + '.sqlite';
    running = (async () => {
      let ok = false;
      try {
        const result = await snapshotInventory(dbPath, folder, name);
        if (result.status === 'saved') log.info('[Inventory backup] Local sync copy saved: ' + result.path);
        ok = true;
        return true;
      } catch (error) {
        log.error('[Inventory backup] Copy not saved. Inventory is still saved locally. ' + error.message);
        pending = true;
        return false;
      } finally {
        running = undefined;
        arm(ok ? delay : retryDelay);
      }
    })();
    return running;
  }
  return {
    queue() {
      pending = true;
      arm(delay);
    },
    async stop() {
      stopping = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (running && !(await running)) return false;
      return await write();
    }
  };
}

async function cli() {
  const dbPath = process.env.INVENTORY_DB || 'inventory.sqlite';
  const [command, folder] = process.argv.slice(2);
  if (command === 'setup') {
    if (!folder) throw new Error('Usage: npm run backup:setup -- "existing backup folder"');
    const destination = await checkedFolder(dbPath, folder);
    const marker = join(destination, '.cwm-backup-setup-' + unique() + '.partial');
    try {
      writeFileSync(marker, '', {flag: 'wx', mode: 0o600});
    } finally {
      await rm(marker, {force: true}).catch(() => {});
    }
    writeFileSync(configFile, JSON.stringify({directory: destination}, null, 2) + '\n', {mode: 0o600});
    console.info('Backup folder configured: ' + destination + '\nRestart the inventory server to enable automatic backup.');
    return;
  }
  if (command) throw new Error('Unknown backup command.');
  const destination = configuredFolder();
  if (!destination) throw new Error('Configure a backup folder first with npm run backup:setup.');
  const result = await snapshotInventory(dbPath, destination);
  if (result.status === 'empty') console.info('Inventory is empty. No backup file was created.');
  else console.info('Local sync copy saved: ' + result.path + '\nCheck Drive for desktop to confirm upload.');
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  cli().catch(error => {
    console.error('[Inventory backup] ' + error.message);
    process.exitCode = 1;
  });
}
