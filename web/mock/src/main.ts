import { STAGE } from './handle';
import { createMockServer, portFrom } from './listener';

const host = '127.0.0.1';
const port = portFrom(process.env);

const server = createMockServer();
server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(JSON.stringify({ event: 'mock.listen_failed', host, port, code: err.code ?? err.name, stage: STAGE }));
  process.exit(1);
});
server.listen(port, host, () => {
  console.log(JSON.stringify({ event: 'mock.listening', host, port, stage: STAGE }));
});
