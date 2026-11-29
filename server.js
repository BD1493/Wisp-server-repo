import http from 'node:http';
import os from 'node:os';
import { server as wisp } from '@mercuryworkshop/wisp-js/server';

const PORT = process.env.PORT || 10000;
const PASSWORD = (process.env.WISP_PASSWORD || 'change-me-123').trim();

const stats = {
  startedAt: Date.now(),
  serverOnline: true,
  activeConnections: 0,
  totalConnections: 0,
  rejectedConnections: 0,
  clients: new Map(),
  sockets: new Map(),
  blockedIps: new Set()
};

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}

function formatUptime(ms) {
  const sec = Math.floor(ms / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return (d > 0 ? d + 'd ' : '') + h + 'h ' + m + 'm ' + s + 's';
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'Unknown';
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10000) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (pathname === '/api/stats') {
    const mem = process.memoryUsage();
    const loads = os.loadavg();
    const load1m = Array.isArray(loads) && typeof loads[0] === 'number' ? loads[0] : 0;

    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    });
    res.end(JSON.stringify({
      serverOnline: stats.serverOnline,
      uptime: formatUptime(Date.now() - stats.startedAt),
      activeConnections: stats.activeConnections,
      totalConnections: stats.totalConnections,
      rejectedConnections: stats.rejectedConnections,
      ramUsed: formatBytes(mem.rss),
      cpuLoad: load1m.toFixed(2),
      activeClients: Array.from(stats.clients.values()),
      blockedIps: Array.from(stats.blockedIps)
    }));
    return;
  }

  if (pathname === '/api/admin' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const providedPass = String(body.password || '').trim();

    if (providedPass !== PASSWORD) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: 'Incorrect password.' }));
      return;
    }

    const { action, id, ip } = body;

    if (action === 'toggle_status') {
      stats.serverOnline = !stats.serverOnline;
      if (!stats.serverOnline) {
        for (const [sid, sock] of stats.sockets.entries()) {
          try { sock.destroy(); } catch {}
          stats.sockets.delete(sid);
          stats.clients.delete(sid);
        }
        stats.activeConnections = 0;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, serverOnline: stats.serverOnline }));
      return;
    }

    if (action === 'disconnect' && id) {
      const sock = stats.sockets.get(id);
      if (sock) {
        try { sock.destroy(); } catch {}
        stats.sockets.delete(id);
      }
      stats.clients.delete(id);
      stats.activeConnections = Math.max(0, stats.clients.size);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (action === 'block' && id) {
      const client = stats.clients.get(id);
      const targetIp = (client && client.ip) || ip;
      if (targetIp && targetIp !== 'Unknown') {
        stats.blockedIps.add(targetIp);
      }
      const sock = stats.sockets.get(id);
      if (sock) {
        try { sock.destroy(); } catch {}
        stats.sockets.delete(id);
      }
      stats.clients.delete(id);
      stats.activeConnections = Math.max(0, stats.clients.size);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (action === 'unblock' && ip) {
      stats.blockedIps.delete(ip);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: 'Invalid action.' }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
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
    .container { width: 100%; max-width: 960px; }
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
    .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .status-toggle {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .status-toggle.online {
      background: rgba(16, 185, 129, 0.15);
      color: #10b981;
      border: 1px solid rgba(16, 185, 129, 0.4);
    }
    .status-toggle.online:hover {
      background: rgba(16, 185, 129, 0.28);
    }
    .status-toggle.offline {
      background: rgba(239, 68, 68, 0.15);
      color: #f87171;
      border: 1px solid rgba(239, 68, 68, 0.45);
    }
    .status-toggle.offline:hover {
      background: rgba(239, 68, 68, 0.28);
    }
    .gh-btn {
      background: #1f2433;
      color: #f3f4f6;
      text-decoration: none;
      border: 1px solid #2f374d;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
    }
    .gh-btn:hover { background: #ff6b35; border-color: #ff6b35; color: #fff; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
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
    .panel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 12px;
    }
    .panel h2 { font-size: 16px; color: #fff; }
    .live-dot { font-size: 12px; color: #34d399; font-weight: 600; }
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
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #1f2433; }
    th { color: #9ca3af; font-weight: 600; }
    .empty { color: #6b7280; font-size: 13px; padding: 8px 0; }
    .btn-sm {
      padding: 5px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      border: none;
      cursor: pointer;
      margin-right: 6px;
    }
    .btn-kick { background: #374151; color: #fff; }
    .btn-kick:hover { background: #4b5563; }
    .btn-block { background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4); }
    .btn-block:hover { background: #ef4444; color: #fff; }
    .btn-unblock { background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.35); }
    .btn-unblock:hover { background: #10b981; color: #fff; }
    .ip-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #090b10;
      border: 1px solid #262d40;
      padding: 5px 10px;
      border-radius: 8px;
      margin: 4px 6px 4px 0;
      font-size: 12px;
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>⚡ BD Private Wisp Relay</h1>
      <div class="header-actions">
        <a class="gh-btn" href="https://github.com/BD1493/Wisp-server-repo" target="_blank" rel="noreferrer">⭐ GitHub Repo</a>
        <button type="button" id="status-toggle-btn" class="status-toggle online" title="Click to toggle server Online/Offline">
          ● Online (Click to Pause)
        </button>
      </div>
    </header>

    <div class="grid">
      <div class="card"><div class="label">Active VMs / Browsers</div><div class="value" id="active">0</div></div>
      <div class="card"><div class="label">Total Sessions</div><div class="value" id="total">0</div></div>
      <div class="card"><div class="label">Blocked Attempts</div><div class="value" id="rejected">0</div></div>
      <div class="card"><div class="label">Uptime</div><div class="value small-val" id="uptime">Loading...</div></div>
      <div class="card"><div class="label">Server RAM</div><div class="value small-val" id="ram">Loading...</div></div>
      <div class="card"><div class="label">CPU Load (1m)</div><div class="value small-val" id="cpu">0.00</div></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2>🖥️ Connected VMs & Sessions</h2>
        <span class="live-dot" id="poll-indicator">● Auto-updating every 1.5s</span>
      </div>
      <div id="clients-wrap"><div class="empty">No active VMs or browsers connected right now.</div></div>
    </div>

    <div class="panel" id="blocked-panel" style="display:none;">
      <div class="panel-head">
        <h2>🚫 Blocked IP Addresses</h2>
      </div>
      <div id="blocked-wrap"></div>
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
    (function () {
      var proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
      document.getElementById('ws-example').textContent = proto + window.location.host + '/YOUR_PASSWORD/';

      var cachedAdminPass = '';
      var isCurrentlyOnline = true;

      async function sendAdminCommand(payload) {
        var pass = prompt('Enter server WISP_PASSWORD to confirm:', cachedAdminPass);
        if (pass === null) return;
        cachedAdminPass = pass;
        payload.password = pass;

        try {
          var res = await fetch('/api/admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          var result = await res.json();
          if (!res.ok || !result.ok) {
            cachedAdminPass = '';
            alert(result.error || 'Action failed.');
          } else {
            refresh();
          }
        } catch (err) {
          alert('Request error: ' + err.message);
        }
      }

      document.getElementById('status-toggle-btn').addEventListener('click', function () {
        var actionLabel = isCurrentlyOnline
          ? 'Turn server OFFLINE? (This will kick all active VMs and reject new connections.)'
          : 'Turn server ONLINE?';
        if (confirm(actionLabel)) {
          sendAdminCommand({ action: 'toggle_status' });
        }
      });

      document.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-action]');
        if (!btn) return;
        var action = btn.getAttribute('data-action');
        var id = btn.getAttribute('data-id');
        var ip = btn.getAttribute('data-ip');
        sendAdminCommand({ action: action, id: id, ip: ip });
      });

      async function refresh() {
        try {
          var res = await fetch('/api/stats?t=' + Date.now(), { cache: 'no-store' });
          var data = await res.json();

          isCurrentlyOnline = Boolean(data.serverOnline);
          var toggleBtn = document.getElementById('status-toggle-btn');
          if (isCurrentlyOnline) {
            toggleBtn.className = 'status-toggle online';
            toggleBtn.textContent = '● Online (Click to Pause)';
          } else {
            toggleBtn.className = 'status-toggle offline';
            toggleBtn.textContent = '● Offline (Click to Enable)';
          }

          document.getElementById('active').textContent = data.activeConnections;
          document.getElementById('total').textContent = data.totalConnections;
          document.getElementById('rejected').textContent = data.rejectedConnections;
          document.getElementById('uptime').textContent = data.uptime;
          document.getElementById('ram').textContent = data.ramUsed;
          document.getElementById('cpu').textContent = data.cpuLoad;

          var wrap = document.getElementById('clients-wrap');
          if (!data.activeClients || data.activeClients.length === 0) {
            wrap.innerHTML = '<div class="empty">No active VMs or browsers connected right now.</div>';
          } else {
            var rows = data.activeClients.map(function (c) {
              return '<tr>' +
                '<td><strong>' + c.id + '</strong></td>' +
                '<td>' + c.ip + '</td>' +
                '<td>' + c.connectedAt + '</td>' +
                '<td>' + c.ua + '</td>' +
                '<td>' +
                  '<button type="button" class="btn-sm btn-kick" data-action="disconnect" data-id="' + c.id + '">Disconnect</button>' +
                  '<button type="button" class="btn-sm btn-block" data-action="block" data-id="' + c.id + '" data-ip="' + c.ip + '">Block IP</button>' +
                '</td>' +
              '</tr>';
            }).join('');

            wrap.innerHTML = '<table><thead><tr><th>Session ID</th><th>IP Address</th><th>Connected</th><th>Client / Browser</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table>';
          }

          var blockedPanel = document.getElementById('blocked-panel');
          var blockedWrap = document.getElementById('blocked-wrap');
          if (data.blockedIps && data.blockedIps.length > 0) {
            blockedPanel.style.display = 'block';
            blockedWrap.innerHTML = data.blockedIps.map(function (ip) {
              return '<span class="ip-pill"><span>' + ip + '</span><button type="button" class="btn-sm btn-unblock" data-action="unblock" data-ip="' + ip + '">Unblock</button></span>';
            }).join('');
          } else {
            blockedPanel.style.display = 'none';
          }
        } catch (err) {
          document.getElementById('poll-indicator').textContent = '● Reconnecting...';
        }
      }

      refresh();
      setInterval(refresh, 1500);
    })();
  </script>
</body>
</html>`);
});

server.on('upgrade', (req, socket, head) => {
  const clientIp = getClientIp(req);

  if (!stats.serverOnline) {
    stats.rejectedConnections++;
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  if (stats.blockedIps.has(clientIp)) {
    stats.rejectedConnections++;
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const rawPath = new URL(req.url, 'http://localhost').pathname;
  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {}
  const segments = decodedPath.split('/').filter(Boolean);
  const firstSegment = segments.length > 0 ? segments[0] : '';

  if (firstSegment !== PASSWORD) {
    stats.rejectedConnections++;
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  req.url = '/';

  const id = Math.random().toString(36).slice(2, 8).toUpperCase();
  stats.activeConnections++;
  stats.totalConnections++;
  stats.sockets.set(id, socket);
  stats.clients.set(id, {
    id,
    ip: clientIp,
    connectedAt: new Date().toLocaleTimeString(),
    ua: (req.headers['user-agent'] || 'Unknown').slice(0, 50)
  });

  socket.on('close', () => {
    stats.sockets.delete(id);
    stats.clients.delete(id);
    stats.activeConnections = Math.max(0, stats.clients.size);
  });

  wisp.routeRequest(req, socket, head);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Password-protected Wisp server listening on ' + PORT);
});
