import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const live = process.env.LAYOUTAI_CLASS_DEEPSEEK_LIVE === '1';
const hasKey = () => /^[!-~]+$/.test(process.env.LAYOUTAI_CLASS_DEEPSEEK_KEY?.trim() ?? '');
if (live && !hasKey()) throw Error('Set a server-side class DeepSeek key before enabling live mode.');
const port = Number(process.env.LAYOUTAI_CLASS_PORT ?? 5298);
if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 5300) {
  throw Error('Choose a class port between 1024 and 65535 other than 5300.');
}
const root = fileURLToPath(new URL('.', import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  envDir: false,
  server: {host: '127.0.0.1', port, strictPort:true, cors:false, fs:{allow:[root]}},
  plugins: [{
    name: 'class-function2-workspace',
    async configureServer(server) {
      const {createProviderWorkspace} = await server.ssrLoadModule('/manual/workspace.ts');
      const {authoredProposal} = await server.ssrLoadModule('/manual/fictional-proposal.ts');
      server.middlewares.use(createProviderWorkspace({
        enabled:live,
        hasKey,
        thinking:false,
        repeatFictionalSessions:!live,
        transport:live ? undefined : async () => ({
          choices:[{finish_reason:'stop',message:{content:authoredProposal()}}],
        }),
      }));
    },
  }],
});
await server.listen();
server.printUrls();
