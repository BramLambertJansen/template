import { createServer, type Server, type Socket } from 'node:net';

// A mail server for the TLS tests (spec create-server, AC-15; spec accountbeheer, AC-45): it offers no STARTTLS,
// accepts a login and a mail in plaintext and logs every command. It answers every line, so that no client waits.

export interface FakeSmtp {
  readonly port: number;
  // The command lines as received; the lines of a mail body are not commands.
  readonly commands: readonly string[];
  // The mail bodies that arrived after DATA.
  readonly messages: readonly string[];
  readonly close: () => Promise<void>;
}

interface Log {
  readonly commands: string[];
  readonly messages: string[];
}

const REPLIES: Readonly<Record<string, string>> = {
  EHLO: '250-fake.invalid\r\n250 AUTH PLAIN',
  HELO: '250 fake.invalid',
  AUTH: '235 ok',
  MAIL: '250 ok',
  RCPT: '250 ok',
  DATA: '354 go ahead',
  RSET: '250 ok',
  QUIT: '221 bye',
};

function converse(socket: Socket, log: Log): void {
  let buffer = '';
  let body: string[] | undefined;

  const receive = (line: string): void => {
    if (body !== undefined) {
      if (line !== '.') {
        body.push(line);
        return;
      }
      log.messages.push(body.join('\n'));
      body = undefined;
      socket.write('250 queued\r\n');
      return;
    }
    log.commands.push(line);
    const verb = line.split(' ')[0]?.toUpperCase() ?? '';
    if (verb === 'DATA') body = [];
    socket.write(`${REPLIES[verb] ?? '502 not supported'}\r\n`);
  };

  socket.setEncoding('utf8');
  socket.on('error', () => socket.destroy());
  socket.on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split('\r\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) receive(line);
  });
  socket.write('220 fake.invalid ESMTP\r\n');
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    // Without a host: every interface, so that the machine's own host name reaches it too.
    server.listen(0, () => {
      const address = server.address();
      if (address === null || typeof address === 'string') reject(new Error('fake SMTP: no port'));
      else resolve(address.port);
    });
  });
}

export async function startFakeSmtp(): Promise<FakeSmtp> {
  const log: Log = { commands: [], messages: [] };
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    converse(socket, log);
  });
  const port = await listen(server);
  const close = (): Promise<void> => {
    for (const socket of sockets) socket.destroy();
    return new Promise((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  };
  return { port, commands: log.commands, messages: log.messages, close };
}
