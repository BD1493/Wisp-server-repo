import http from 'node:http';
import os from 'node:os';
import { server as wisp } from '@mercuryworkshop/wisp-js/server';

const PORT = process.env.PORT || 10000;
const PASSWORD = process.env.WISP_PASSWORD || 'change-me-123';

// Live server statistics
const stats = {
  startedAt: Date.now(),
  activeConnections: 0,
  totalConnections: 0,
  rejectedConnections: 0,
  bytesIn: 0,
  bytesOut: 0,
  clients: new Map()
};

function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function formatUptime(ms) {
  const sec = Math.floor(ms / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${d > 0 ? d + 'd ' : ''}${h}h ${m}m ${s}s`;
}

const server = http.createServer((req, res) => {
  // JSON stats endpoint for the live dashboard
  if (req.url === '/api/stats') {
    const mem = process.memoryUsage();
    const load1m = os.loadavg()[0] || 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'Online',
      uptime: formatUptime(Date.now() - stats.startedAt),
      activeConnections: stats.activeConnections,
      totalConnections: stats.totalConnections,
      rejectedConnections: stats.rejectedConnections,
      bytesIn: formatBytes(stats.bytesIn),
      bytesOut: formatBytes(stats.bytesOut),
      ramUsed: formatBytes(mem.rss),
      cpuLoad: load1m.toFixed(2),
      activeClients: Array.from(stats.clients.values())
    }));
    return;
  }

  // Live Dashboard UI
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BD Wisp Server Dashboard</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #0b0d13;
      color: #f3f4f6;
      font-family: system-ui, -apple-system, sans-serif;
      padding: 32px 20px;
      display: flex;
      justify-content: center;
    }
    .container { width: 100%; max-width: 880px; }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid #1f2433;
    }
    h1 { font-size: 22px; font-weight: 700; display: flex; align-items: center; gap: 10px; }
    .badge {
      background: rgba(16, 185, 129, 0.15);
      color: #10b981;
      border: 1px solid rgba(16, 185, 129, 0.35);
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 14px;
      margin-bottom: 24px;
    }
    .card {
      background: #131722;
      border: 1px solid #1f2433;
      border-radius: 12px;
      padding: 18px;
    }
    .label { font-size: 12px; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.05em; }
    .value { font-size: 26px; font-weight: 700; margin-top: 6px; color: #fff; }
    .small-val { font-size: 20px; padding-top: 4px; }
    .panel {
      background: #131722;
      border: 1px solid #1f2433;
      border-radius: 12px;
      padding: 20px;
    }
    .panel h2 { font-size: 15px; margin-bottom: 12px; color: #d1d5db; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #1f2433; }
    th { color: #9ca3af; font-weight: 600; }
    .empty { color: #6b7280; font-size: 13px; padding: 12px 0; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>⚡ BD Private Wisp Relay</h1>
      <span class="badge" id="status">● Online</span>
    </header>

    <div class="grid">
      <div class="card">
        <div class="label">Active VMs / Browsers</div>
        <div class="value" id="active">0</div>
      </div>
      <div class="card">
        <div class="label">Total Sessions</div>
        <div class="value" id="total">0</div>
      </div>
      <div class="card">
        <div class="label">Blocked Attempts</div>
        <div class="value" id="rejected">0</div>
      </div>
      <div class="card">
        <div class="label">Uptime</div>
        <div class="value small-val" id="uptime">0s</div>
      </div>
      <div class="card">
        <div class="label">Traffic Downloaded</div>
        <div class="value small-val" id="bytes-out">0 B</div>
      </div>
      <div class="card">
        <div class="label">Traffic Uploaded</div>
        <div class="value small-val" id="bytes-in">0 B</div>
      </div>
      <div class="card">
        <div class="label">Server RAM</div>
        <div class="value small-val" id="ram">0 MB</div>
      </div>
      <div class="card">
        <div class="label">CPU Load (1m)</div>
        <div class="value small-val" id="cpu">0.00</div>
      </div>
    </div>

    <div class="panel">
      <h2>Connected VMs & Sessions</h2>
      <div id="clients-wrap"><div class="empty">No active VMs or browsers connected right now.</div></div>
    </div>
  </div>

  <script>
    async function refresh() {
      try {
        const res = await fetch('/api/stats');
        const data = await res.json();
        document.getElementById('active').textContent = data.activeConnections;
        document.getElementById('total').textContent = data.totalConnections;
        document.getElementById('rejected').textContent = data.rejectedConnections;
        document.getElementById('uptime').textContent = data.uptime;
        document.getElementById('bytes-out').textContent = data.bytesOut;
        document.getElementById('bytes-in').textContent = data.bytesIn;
        document.getElementById('ram').textContent = data.ramUsed;
        document.getElementById('cpu').textContent = data.cpuLoad;

        const wrap = document.getElementById('clients-wrap');
        if (!data.activeClients.length) {
          wrap.innerHTML = '<div class="empty">No active VMs or browsers connected right now.</div>';
        } else {
          wrap.innerHTML = '<table><thead><tr><th>Session ID</th><th>Connected Since</th><th>Client / Browser</th></tr></thead><tbody>' +
            data.activeClients.map(c => '<tr><td>' + c.id + '</td><td>' + c.connectedAt + '</td><td>' + c.ua + '</td></tr>').join('') +
            '</tbody></table>';
        }
      } catch (e) {}
    }
    refresh();
    setInterval(refresh, 3000);
  </script>
</body>
</html>`);
});

// Authenticate WebSocket connections via URL path: wss://://onrender.com
server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  const expectedPrefix = `/${PASSWORD}`;

  if (pathname !== expectedPrefix && !pathname.startsWith(`${expectedPrefix}/`)) {
    stats.rejectedConnections++;
    socket.write('HTTP/1.1 401 Unauthorized\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nInvalid Wisp password');
    socket.destroy();
    return;
  }

  // Strip the password prefix before handing the stream to wisp-js
  req.url = pathname.slice(expectedPrefix.length) || '/';

  const id = Math.random().toString(36).slice(2, 8).toUpperCase();
  stats.activeConnections++;
  stats.totalConnections++;
  stats.clients.set(id, {
    id,
    connectedAt: new Date().toLocaleTimeString(),
    ua: (req.headers['user-agent'] || 'Unknown').slice(0, 60)
  });

  socket.on('data', (chunk) => { stats.bytesIn += chunk.length; });
  const origWrite = socket.write.bind(socket);
  socket.write = function (chunk, ...args) {
    if (chunk) stats.bytesOut += Buffer.byteLength(chunk);
    return origWrite(chunk, ...args);
  };

  socket.on('close', () => {
    stats.activeConnections = Math.max(0, stats.activeConnections - 1);
    stats.clients.delete(id);
  });

  wisp.routeRequest(req, socket, head);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Password-protected Wisp server listening on ${PORT}`);
});
