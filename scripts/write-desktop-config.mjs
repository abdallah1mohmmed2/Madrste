import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const clientId = String(process.env.GOOGLE_DESKTOP_CLIENT_ID || '').trim();
if (!/^[0-9]+-[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) {
  console.error('Missing or invalid GOOGLE_DESKTOP_CLIENT_ID. Create a Google OAuth client of type Desktop app and add its client ID as a GitHub Actions repository variable.');
  process.exit(1);
}
const output = resolve(root, 'electron/config.json');
mkdirSync(dirname(output), {recursive: true});
writeFileSync(output, JSON.stringify({googleDesktopClientId: clientId}, null, 2) + '\n', {encoding:'utf8'});
console.log('Windows desktop OAuth configuration generated.');
