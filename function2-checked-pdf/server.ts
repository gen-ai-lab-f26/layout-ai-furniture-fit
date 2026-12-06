import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createManualHandler} from './manual/handler.ts';

export function createLocalServer() {
  const handler = createManualHandler({
    html: readFileSync(new URL('./manual/screen.html', import.meta.url), 'utf8'),
    script: readFileSync(new URL('./manual/screen.js', import.meta.url), 'utf8'),
  });
  return createServer((req, res) => {
    void handler(req, res, () => { res.writeHead(404); res.end('Open /function2/manual'); });
  });
}

if (import.meta.main) {
  const server = createLocalServer();
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (address && typeof address !== 'string') {
      console.log(`Open http://127.0.0.1:${address.port}/function2/manual`);
    }
  });
}
