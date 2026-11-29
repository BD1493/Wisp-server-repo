import http from 'node:http';
import os from 'node:os';
import { server as wisp } from '@mercuryworkshop/wisp-js/server';

const PORT = process.env.PORT || 10000;
const PASSWORD = (process.env.WISP_PASSWORD || 'change-me-123').trim();

const stats = {
  startedAt: Date.now(),
  activeConnections: 0,
  totalConnections: 0,
  rejectedConnections: 0,
  clients: new Map()
};

function formatBytes(bytes) {
  if (!bytes) return '0 B';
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
  if (req.url === '/api/stats') {
    const mem = process.memoryUsage();
    const loads = os.loadavg();
    const load1m = Array.isArray(loads) && loads.length > 0 ? loads[0] : 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'Online',
      uptime: formatUptime(Date.now() - stats.startedAt),
      activeConnections: stats.activeConnections,
      totalConnections: stats.totalConnections,
      rejectedConnections: stats.rejectedConnections,
      ramUsed: formatBytes(mem.rss),
      cpuLoad: load1m.toFixed(2),
      activeClients: Array.from(stats.clients.values())
    }));
    return;
  }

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
      background: radial-gradient(circle at top, #131826 0%, #090b10 75%);
      color: #f3f4f6;
      font-family: system-ui, -apple-system, sans-serif;
      padding: 32px 20px;
      display: flex;
      justify-content: center;
      line-height: 1.5;
    }
    .container { width: 100%; max-width: 900px; }
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      margin-bottom: 24px;
      padding-bottom: 16px;
      border-bottom: 1px solid #1f2433;
    }
    h1 { font-size: 22px; font-weight: 700; display: flex; align-items: center; gap: 10px; }
    .header-actions { display: flex; align-items: center; gap: 10px; }
    .badge {
      background: rgba(16, 185, 129, 0.15);
      color: #10b981;
      border: 1px solid rgba(16, 185, 129, 0.35);
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
    }
    .gh-btn {
      background: #1f2433;
      color: #f3f4f6;
      text-decoration: none;
      border: 1px solid #2f374d;
      padding: 5px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      transition: background 0.15s ease;
    }
    .gh-btn:hover { background: #ff6b35; border-color: #ff6b35; color: #fff; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 14px;
      margin-bottom: 24px;
    }
    .card {
      background: rgba(19, 23, 34, 0.9);
      border: 1px solid #1f2433;
      border-radius: 12px;
      padding: 18px;
    }
    .label { font-size: 12px; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.05em; }
    .value { font-size: 26px; font-weight: 700; margin-top: 6px; color: #fff; }
    .small-val { font-size: 20px; padding-top: 4px; }
    .panel {
      background: rgba(19, 23, 34, 0.9);
      border: 1px solid #1f2433;
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 20px;
    }
    .panel h2 { font-size: 16px; margin-bottom: 12px; color: #fff; }
    .panel p { font-size: 13px; color: #9ca3af; margin-bottom: 12px; }
    .code-box {
      background: #090b10;
      border: 1px solid #262d40;
      border-radius: 8px;
      padding: 10px 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      color: #ff8c5a;
      overflow-x: auto;
      margin-bottom: 14px;
    }
    .steps { padding-left: 18px; font-size: 13px; color: #d1d5db; }
    .steps li { margin-bottom: 8px; }
    .steps code {
      background: #090b10;
      border: 1px solid #262d40;
      padding: 2px 6px;
      border-radius: 5px;
      color: #93c5fd;
      font-size: 12px;
    }
    .steps a { color: #ff6b35; text-decoration: none; font-weight: 600; }
    .steps a:hover { text-decoration: underline; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #1f2433; }
    th { color: #9ca3af; font-weight: 600; }
    .empty { color: #6b7280; font-size: 13px; padding: 8px 0; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>⚡ BD Private Wisp Relay</h1>
      <div class="header-actions">
        <a class="gh-btn" href="https://github.com/BD1493/Wisp-server-repo" target="_blank" rel="noreferrer">⭐ GitHub Repo</a>
        <span class="badge">● Online</span>
      </div>
    </header>

    <div class="grid">
      <div class="card"><div class="label">Active VMs / Browsers</div><div class="value" id="active">0</div></div>
      <div class="card"><div class="label">Total Sessions</div><div class="value" id="total">0</div></div>
      <div class="card"><div class="label">Blocked Attempts</div><div class="value" id="rejected">0</div></div>
      <div class="card"><div class="label">Uptime</div><div class="value small-val" id="uptime">0s</div></div>
      <div class="card"><div class="label">Server RAM</div><div class="value small-val" id="ram">0 MB</div></div>
      <div class="card"><div class="label">CPU Load (1m)</div><div class="value small-val" id="cpu">0.00</div></div>
    </div>

    <div class="panel">
      <h2>🖥️ Connected VMs & Sessions</h2>
      <div id="clients-wrap"><div class="empty">No active VMs or browsers connected right now.</div></div>
    </div>

    <div class="panel">
      <h2>🔌 How to Connect & Deploy Your Own Free Server</h2>
      <p>This relay tunnels TCP traffic over WebSockets for WebAssembly VMs (like <strong>firefox-wasm</strong>) and Wisp proxies (like <strong>Ultraviolet</strong> / <strong>Scramjet</strong>).</p>
      <div class="code-box" id="ws-example">wss://bdwispserver.onrender.com/YOUR_PASSWORD/</div>
      <ol class="steps">
        <li><strong>Connect to this server:</strong> Paste the WebSocket URL above (replacing <code>YOUR_PASSWORD</code> with your server key) into your Wisp client or VM launcher.</li>
        <li><strong>Make your own free Wisp server:</strong> Fork or clone the source code from <a href="https://github.com/BD1493/Wisp-server-repo" target="_blank" rel="noreferrer">github.com/BD1493/Wisp-server-repo</a>.</li>
        <li><strong>Deploy for $0 on Render:</strong> Create a free <strong>Web Service</strong> on <a href="https://render.com" target="_blank" rel="noreferrer">Render.com</a>, connect your forked repo, and add an environment variable named <code>WISP_PASSWORD</code> with your secret password.</li>
        <li><strong>Keep it awake 24/7 (Optional):</strong> Add your Render <code>https://</code> URL to a free monitor on <a href="https://uptimerobot.com" target="_blank" rel="noreferrer">UptimeRobot</a> to ping it every 10 minutes.</li>
      </ol>
    </div>
  </div>

  <script>
    document.getElementById('ws-example').textContent =
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/YOUR_PASSWORD/';

    async function refresh() {
      try {
        const res = await fetch('/api/stats');
        const data = await res.json();
        document.getElementById('active').textContent = data.activeConnections;
        document.getElementById('total').textContent = data.totalConnections;
        document.getElementById('rejected').textContent = data.rejectedConnections;
        document.getElementById('uptime').textContent = data.uptime;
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

server.on('upgrade', (req, socket, head) => {
  const rawPath = new URL(req.url, 'http://localhost').pathname;
  const decodedPath = decodeURIComponent(rawPath);
  const segments = decodedPath.split('/').filter(Boolean);
  const firstSegment = segments.length > 0 ? segments[0] : '';

  if (firstSegment !== PASSWORD) {
    stats.rejectedConnections++;
    console.log(`[Rejected] Expected "${PASSWORD}", got "${firstSegment}"`);
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  req.url = '/';

  const id = Math.random().toString(36).slice(2, 8).toUpperCase();
  stats.activeConnections++;
  stats.totalConnections++;
  stats.clients.set(id, {
    id,
    connectedAt: new Date().toLocaleTimeString(),
    ua: (req.headers['user-agent'] || 'Unknown').slice(0, 60)
  });

  socket.on('close', () => {
    stats.activeConnections = Math.max(0, stats.activeConnections - 1);
    stats.clients.delete(id);
  });

  wisp.routeRequest(req, socket, head);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Password-protected Wisp server listening on ${PORT} (Password length: ${PASSWORD.length})`);
});
