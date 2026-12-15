import { existsSync, readFileSync, mkdirSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openStore } from '../server/store.mjs';
import { loadCheckinTournament, issueCheckinSignatures } from '../server/checkin.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const database = path.resolve(root, process.env.DATABASE_PATH || '.data/ftap.sqlite');
const privateFile = path.join(path.dirname(database), 'checkin-signatures.csv');
const store = openStore(database);
try {
  const issued = issueCheckinSignatures(store, loadCheckinTournament(root), rows => {
    mkdirSync(path.dirname(privateFile), { recursive: true });
    const previous = existsSync(privateFile) ? readFileSync(privateFile, 'utf8') : 'Team,Player,Role,Player key,Unique signature\n';
    const csv = previous + rows.map(row => [row.team, row.player, row.role, row.key, row.signature]
      .map(value => '"' + value.replace(/"/g, '""') + '"').join(',') + '\n').join('');
    const temporary = privateFile + '.tmp';
    try {
      writeFileSync(temporary, csv, { mode: 0o600, flag: 'wx' });
      renameSync(temporary, privateFile);
    } catch (error) {
      if (existsSync(temporary)) unlinkSync(temporary);
      throw error;
    }
  });
  console.log(issued.length ? 'Generated ' + issued.length + ' unique player signatures.' : 'All players already have signatures; existing codes and confirmations were preserved.');
  console.log('Private organizer masterlist: ' + privateFile);
  console.log('Send each player only their own signature. Keep this CSV and its database together, outside the public website.');
} finally { store.close(); }
