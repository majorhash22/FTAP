import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadCheckinTournament } from '../server/checkin.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tournament = loadCheckinTournament(root);
writeFileSync(path.join(root, 'checkin-data.js'), '// Public roster only. Never add private signatures to this file.\nwindow.FTAP_CHECKIN = ' + JSON.stringify(tournament, null, 2) + ';\n');
console.log('Updated the public check-in roster: ' + tournament.teams.flatMap(team => team.players).length + ' players.');
