// Adds a fixed delay each way on a TCP connection, to imitate the trip between the app server and the database.
// node tests/load/latency-proxy.mjs <listen-port> <postgres-port> <one-way-ms>
import net from 'node:net';
const [,, listen, target, oneWayMs] = process.argv;
const d = Number(oneWayMs);
const delayPipe = (from, to) => from.on('data', (b) => setTimeout(() => to.write(b), d));
net.createServer((c) => {
  const s = net.connect(Number(target), '127.0.0.1');
  delayPipe(c, s); delayPipe(s, c);
  const end = () => { c.destroy(); s.destroy(); };
  c.on('error', end); s.on('error', end); c.on('close', end); s.on('close', end);
}).listen(Number(listen), () => console.log('proxy', listen, '->', target, d, 'ms each way'));
