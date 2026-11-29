import http from 'node:http';
import { server as wisp } from '@mercuryworkshop/wisp-js/server';

const PORT = process.env.PORT || 8080;

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Wisp Server Running');
});

server.on('upgrade', (req, socket, head) => {
  wisp.routeRequest(req, socket, head);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Listening on ${PORT}`);
});
