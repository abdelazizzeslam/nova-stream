import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProxyApp } from './app.js';
import { getLanIpv4Addresses } from './network.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 7860);

// Resolve client/dist whether running from src/ via tsx or dist/src/ via node
const candidateDist = [
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(__dirname, '../../../client/dist'),
];
const clientDistPath = candidateDist.find((p) => fs.existsSync(p));

const app = createProxyApp({ clientDistPath, port });

app.listen(port, '0.0.0.0', () => {
  const lanIps = getLanIpv4Addresses();
  console.log(`[NOVA STREAM Proxy] Listening on http://0.0.0.0:${port}`);
  if (lanIps.length > 0) {
    console.log(`[NOVA STREAM Proxy] LAN URL: http://${lanIps[0]}:${port}`);
  }
});
