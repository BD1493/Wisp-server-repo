import http from 'node:http';
import os from 'node:os';
import { server as wisp } from '@mercuryworkshop/wisp-js/server';

const PORT = process.env.PORT || 10000;
const PASSWORD = (process.env.WISP_PASSWORD || 'change-me-123').trim();

let serverOnline = true;
const bannedIPs = new Set();
const logs = [];
const MAX_LOGS = 150;

const stats = {
  startedAt: Date.now(),
  activeConnections: 0,
  totalConnections: 0,
  rejectedConnections: 0,
  clients: new Map()
};

function addLog(type, ip, message) {
  logs.unshift({
    id: Math.random().toString(36).slice(2, 9),
    time: new Date().toLocaleTimeString('en-US', { hour12: false }),
    type,
    ip: ip || 'system',
    message
  });
  if (logs.length > MAX_LOGS) logs.pop();
}

function getClientIP(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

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

function checkAdmin(req) {
  const provided = (req.headers['x-admin-password'] || '').trim();
  return provided.length > 0 && provided === PASSWORD;
}

addLog('INFO', 'system', `Wisp relay server started on port ${PORT}`);

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (reqUrl.pathname === '/api/stats') {
    const mem = process.memoryUsage();
    const loadArr = os.loadavg();
    const load1m = Array.isArray(loadArr) && loadArr.length > 0 ? loadArr[0] : 0;

    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({
      online: serverOnline,
      uptime: formatUptime(Date.now() - stats.startedAt),
      activeConnections: stats.activeConnections,
      totalConnections: stats.totalConnections,
      rejectedConnections: stats.rejectedConnections,
      ramUsed: formatBytes(mem.rss),
      cpuLoad: Number(load1m).toFixed(2),
      bannedCount: bannedIPs.size
    }));
    return;
  }

  if (reqUrl.pathname === '/api/logs') {
    if (!checkAdmin(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid admin password' }));
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify({
      logs,
      activeClients: Array.from(stats.clients.values()).map((c) => ({
        id: c.id,
        ip: c.ip,
        connectedAt: c.connectedAt,
        ua: c.ua
      })),
      bannedIPs: Array.from(bannedIPs)
    }));
    return;
  }

  if (reqUrl.pathname === '/api/admin' && req.method === 'POST') {
    if (!checkAdmin(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Invalid admin password' }));
      return;
    }

    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const adminIp = getClientIP(req);

        if (payload.action === 'toggle_status') {
          serverOnline = !serverOnline;
          addLog('ADMIN', adminIp, `Server switched ${serverOnline ? 'ONLINE' : 'OFFLINE'}`);
          if (!serverOnline) {
            for (const [id, client] of stats.clients.entries()) {
              try { client.socket.destroy(); } catch {}
              stats.clients.delete(id);
            }
            stats.activeConnections = 0;
          }
        } else if (payload.action === 'kick' && payload.sessionId) {
          const client = stats.clients.get(payload.sessionId);
          if (client) {
            try { client.socket.destroy(); } catch {}
            stats.clients.delete(payload.sessionId);
            stats.activeConnections = Math.max(0, stats.activeConnections - 1);
            addLog('ADMIN', adminIp, `Kicked session ${payload.sessionId} (${client.ip})`);
          }
        } else if (payload.action === 'ban' && payload.ip) {
          bannedIPs.add(payload.ip);
          addLog('BLOCKED', adminIp, `Banned IP ${payload.ip}`);
          for (const [id, client] of stats.clients.entries()) {
            if (client.ip === payload.ip) {
              try { client.socket.destroy(); } catch {}
              stats.clients.delete(id);
              stats.activeConnections = Math.max(0, stats.activeConnections - 1);
            }
          }
        } else if (payload.action === 'unban' && payload.ip) {
          bannedIPs.delete(payload.ip);
          addLog('ADMIN', adminIp, `Unbanned IP ${payload.ip}`);
        } else if (payload.action === 'clear_logs') {
          logs.length = 0;
          addLog('ADMIN', adminIp, 'Cleared security logs');
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, online: serverOnline }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Bad request' }));
      }
    });
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>BD Private Wisp Relay</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: radial-gradient(circle at top, #131826 0%, #090b10 75%);
      color: #f3f4f6;
      font-family: system-ui, -apple-system, sans-serif;
      padding: 28px 18px;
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
      margin-bottom: 22px;
      padding-bottom: 16px;
      border-bottom: 1px solid #1f2433;
    }
    h1 { font-size: 21px; font-weight: 700; display: flex; align-items: center; gap: 10px; }
    .header-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .btn {
      background: #1a2030;
      color: #f3f4f6;
      text-decoration: none;
      border: 1px solid #2e374f;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn:hover { background: #262f47; }
    .status-btn.online {
      background: rgba(16, 185, 129, 0.15);
      color: #10b981;
      border-color: rgba(16, 185, 129, 0.4);
    }
    .status-btn.offline {
      background: rgba(239, 68, 68, 0.15);
      color: #f87171;
      border-color: rgba(239, 68, 68, 0.4);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
      margin-bottom: 22px;
    }
    .card {
      background: rgba(19, 23, 34, 0.9);
      border: 1px solid #1f2433;
      border-radius: 12px;
      padding: 16px;
    }
    .label { font-size: 11px; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.05em; }
    .value { font-size: 24px; font-weight: 700; margin-top: 6px; color: #fff; }
    .small-val { font-size: 19px; padding-top: 4px; }
    .panel {
      background: rgba(19, 23, 34, 0.9);
      border: 1px solid #1f2433;
      border-radius: 12px;
      padding: 20px;
      margin-bottom: 20px;
    }
    .panel-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }
    .panel-head h2 { font-size: 16px; color: #fff; }
    .live-dot { font-size: 12px; color: #34d399; font-weight: 600; }
    .locked-box {
      background: #0b0d13;
      border: 1px dashed #2e374f;
      border-radius: 10px;
      padding: 28px 16px;
      text-align: center;
    }
    .locked-box p { color: #9ca3af; font-size: 13px; margin-bottom: 14px; }
    .unlock-btn {
      background: #ff6b35;
      color: #fff;
      border: none;
      padding: 8px 18px;
      border-radius: 8px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    .unlock-btn:hover { background: #ff5414; }
    .log-terminal {
      background: #07090d;
      border: 1px solid #1f2536;
      border-radius: 10px;
      padding: 12px;
      max-height: 310px;
      overflow-y: auto;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
    }
    .log-row {
      display: flex;
      gap: 10px;
      padding: 5px 4px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.04);
      align-items: baseline;
    }
    .log-time { color: #6b7280; flex-shrink: 0; }
    .log-tag {
      padding: 1px 6px;
      border-radius: 4px;
      font-size: 10px;
      font-weight: 700;
      flex-shrink: 0;
    }
    .tag-CONNECTED { background: rgba(16, 185, 129, 0.18); color: #34d399; }
    .tag-BLOCKED { background: rgba(239, 68, 68, 0.2); color: #f87171; }
    .tag-ADMIN { background: rgba(251, 191, 36, 0.2); color: #fbbf24; }
    .tag-INFO { background: rgba(96, 165, 250, 0.2); color: #60a5fa; }
    .tag-DISCONNECTED { background: rgba(156, 163, 175, 0.18); color: #9ca3af; }
    .log-ip { color: #93c5fd; flex-shrink: 0; }
    .log-msg { color: #e5e7eb; word-break: break-word; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 14px; }
    th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid #1f2433; }
    th { color: #9ca3af; font-weight: 600; font-size: 12px; }
    .act-btn {
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid #374151;
      background: #1f2937;
      color: #f3f4f6;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      margin-right: 4px;
    }
    .act-btn.danger { border-color: rgba(239, 68, 68, 0.45); color: #f87171; }
    .act-btn.danger:hover { background: #dc2626; color: #fff; }
    .code-box {
      background: #090b10;
      border: 1px solid #262d40;
      border-radius: 8px;
      padding: 10px 14px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      color: #ff8c5a;
      margin: 10px 0 14px;
    }
    .steps { padding-left: 18px; font-size: 13px; color: #d1d5db; }
    .steps li { margin-bottom: 7px; }
    .steps code { background: #090b10; padding: 2px 6px; border-radius: 4px; color: #93c5fd; }
    .steps a { color: #ff6b35; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <h1>⚡ BD Private Wisp Relay</h1>
      <div class="header-actions">
        <a class="btn" href="https://github.com/BD1493/Wisp-server-repo" target="_blank" rel="noreferrer">⭐ GitHub Repo</a>
        <button id="admin-auth-btn" class="btn" type="button">🔑 Unlock Admin Logs</button>
        <button id="status-toggle-btn" class="btn status-btn online" type="button">● Online</button>
      </div>
    </header>

    <div class="grid">
      <div class="card"><div class="label">Active VMs</div><div class="value" id="active">0</div></div>
      <div class="card"><div class="label">Total Sessions</div><div class="value" id="total">0</div></div>
      <div class="card"><div class="label">Blocked Attempts</div><div class="value" id="rejected">0</div></div>
      <div class="card"><div class="label">Uptime</div><div class="value small-val" id="uptime">0s</div></div>
      <div class="card"><div class="label">Server RAM</div><div class="value small-val" id="ram">0 MB</div></div>
      <div class="card"><div class="label">CPU Load (1m)</div><div class="value small-val" id="cpu">0.00</div></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2>🛡️ Security Logs & Active Sessions</h2>
        <div id="admin-toolbar" style="display:none; gap:8px; align-items:center;">
          <span class="live-dot">● Live (1.5s)</span>
          <button id="clear-logs-btn" class="act-btn" type="button">Clear Logs</button>
          <button id="lock-btn" class="act-btn" type="button">Lock</button>
        </div>
      </div>

      <div id="locked-view" class="locked-box">
        <p>Blocked connection logs, visitor IP addresses, and kick/ban controls require your Wisp server password.</p>
        <button id="unlock-main-btn" class="unlock-btn" type="button">🔑 Enter Admin Password</button>
      </div>

      <div id="unlocked-view" style="display:none;">
        <div id="clients-wrap"></div>
        <div id="banned-wrap" style="margin-bottom:14px;"></div>
        <div class="log-terminal" id="log-terminal"></div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <h2>🔌 How to Connect & Self-Host</h2>
      </div>
      <p style="font-size:13px; color:#9ca3af;">Connect any Wisp client (<strong>firefox-wasm</strong> or <strong>Ultraviolet</strong>) using your secret key path:</p>
      <div class="code-box" id="ws-example">wss://bdwispserver.onrender.com/YOUR_PASSWORD/</div>
      <ol class="steps">
        <li>Fork <a href="https://github.com/BD1493/Wisp-server-repo" target="_blank" rel="noreferrer">github.com/BD1493/Wisp-server-repo</a>.</li>
        <li>Create a free <strong>Web Service</strong> on <a href="https://render.com" target="_blank" rel="noreferrer">Render.com</a> and set <code>WISP_PASSWORD</code> in Environment Variables.</li>
        <li>Keep it awake 24/7 for free using a 10-minute HTTP monitor on <a href="https://uptimerobot.com" target="_blank" rel="noreferrer">UptimeRobot</a>.</li>
      </ol>
    </div>
  </div>

  <script>
    document.getElementById('ws-example').textContent =
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/YOUR_PASSWORD/';

    let adminPass = sessionStorage.getItem('bd_wisp_admin_pass') || '';

    function esc(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    async function promptForPassword() {
      const entered = prompt('Enter your WISP_PASSWORD:');
      if (!entered) return false;
      const res = await fetch('/api/logs', {
        headers: { 'x-admin-password': entered.trim() }
      });
      if (!res.ok) {
        alert('Wrong password.');
        return false;
      }
      adminPass = entered.trim();
      sessionStorage.setItem('bd_wisp_admin_pass', adminPass);
      updateLockUI();
      refreshAll();
      return true;
    }

    function updateLockUI() {
      const unlocked = Boolean(adminPass);
      document.getElementById('locked-view').style.display = unlocked ? 'none' : 'block';
      document.getElementById('unlocked-view').style.display = unlocked ? 'block' : 'none';
      document.getElementById('admin-toolbar').style.display = unlocked ? 'flex' : 'none';
      document.getElementById('admin-auth-btn').textContent = unlocked ? '🔓 Admin Unlocked' : '🔑 Unlock Admin Logs';
    }

    async function sendAdminAction(payload) {
      if (!adminPass) {
        const ok = await promptForPassword();
        if (!ok) return;
      }
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-password': adminPass
        },
        body: JSON.stringify(payload)
      });
      if (res.status === 401) {
        adminPass = '';
        sessionStorage.removeItem('bd_wisp_admin_pass');
        updateLockUI();
        alert('Invalid password.');
        return;
      }
      refreshAll();
    }

    async function refreshAll() {
      try {
        const sRes = await fetch('/api/stats', { cache: 'no-store' });
        const s = await sRes.json();
        document.getElementById('active').textContent = s.activeConnections;
        document.getElementById('total').textContent = s.totalConnections;
        document.getElementById('rejected').textContent = s.rejectedConnections;
        document.getElementById('uptime').textContent = s.uptime;
        document.getElementById('ram').textContent = s.ramUsed;
        document.getElementById('cpu').textContent = s.cpuLoad;

        const toggleBtn = document.getElementById('status-toggle-btn');
        if (s.online) {
          toggleBtn.textContent = '● Online (Click to Pause)';
          toggleBtn.className = 'btn status-btn online';
        } else {
          toggleBtn.textContent = '● Offline (Click to Start)';
          toggleBtn.className = 'btn status-btn offline';
        }
      } catch (e) {}

      if (!adminPass) return;

      try {
        const lRes = await fetch('/api/logs', {
          cache: 'no-store',
          headers: { 'x-admin-password': adminPass }
        });
        if (lRes.status === 401) {
          adminPass = '';
          sessionStorage.removeItem('bd_wisp_admin_pass');
          updateLockUI();
          return;
        }
        const data = await lRes.json();

        const cWrap = document.getElementById('clients-wrap');
        if (!data.activeClients.length) {
          cWrap.innerHTML = '<p style="font-size:12px; color:#6b7280; margin-bottom:12px;">No active VMs connected right now.</p>';
        } else {
          cWrap.innerHTML = '<table><thead><tr><th>Session</th><th>IP Address</th><th>Connected</th><th>Client</th><th>Actions</th></tr></thead><tbody>' +
            data.activeClients.map(function (c) {
              return '<tr>' +
                '<td><strong>' + esc(c.id) + '</strong></td>' +
                '<td>' + esc(c.ip) + '</td>' +
                '<td>' + esc(c.connectedAt) + '</td>' +
                '<td>' + esc(c.ua) + '</td>' +
                '<td>' +
                  '<button class="act-btn" data-act="kick" data-id="' + esc(c.id) + '">Kick</button>' +
                  '<button class="act-btn danger" data-act="ban" data-ip="' + esc(c.ip) + '">Block IP</button>' +
                '</td></tr>';
            }).join('') +
            '</tbody></table>';
        }

        const bWrap = document.getElementById('banned-wrap');
        if (data.bannedIPs.length) {
          bWrap.innerHTML = '<div style="font-size:12px; color:#f87171;">Blocked IPs: ' +
            data.bannedIPs.map(function (ip) {
              return '<button class="act-btn" data-act="unban" data-ip="' + esc(ip) + '">Unblock ' + esc(ip) + '</button>';
            }).join(' ') + '</div>';
        } else {
          bWrap.innerHTML = '';
        }

        const term = document.getElementById('log-terminal');
        if (!data.logs.length) {
          term.innerHTML = '<div style="color:#6b7280;">No logs recorded yet.</div>';
        } else {
          term.innerHTML = data.logs.map(function (entry) {
            return '<div class="log-row">' +
              '<span class="log-time">[' + esc(entry.time) + ']</span>' +
              '<span class="log-tag tag-' + esc(entry.type) + '">' + esc(entry.type) + '</span>' +
              '<span class="log-ip">' + esc(entry.ip) + '</span>' +
              '<span class="log-msg">' + esc(entry.message) + '</span>' +
            '</div>';
          }).join('');
        }
      } catch (e) {}
    }

    document.getElementById('admin-auth-btn').addEventListener('click', promptForPassword);
    document.getElementById('unlock-main-btn').addEventListener('click', promptForPassword);
    document.getElementById('lock-btn').addEventListener('click', function () {
      adminPass = '';
      sessionStorage.removeItem('bd_wisp_admin_pass');
      updateLockUI();
    });
    document.getElementById('clear-logs-btn').addEventListener('click', function () {
      sendAdminAction({ action: 'clear_logs' });
    });
    document.getElementById('status-toggle-btn').addEventListener('click', function () {
      sendAdminAction({ action: 'toggle_status' });
    });

    document.getElementById('unlocked-view').addEventListener('click', function (e) {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const act = btn.getAttribute('data-act');
      if (act === 'kick') sendAdminAction({ action: 'kick', sessionId: btn.getAttribute('data-id') });
      if (act === 'ban') sendAdminAction({ action: 'ban', ip: btn.getAttribute('data-ip') });
      if (act === 'unban') sendAdminAction({ action: 'unban', ip: btn.getAttribute('data-ip') });
    });

    updateLockUI();
    refreshAll();
    setInterval(refreshAll, 1500);
  </script>
</body>
</html>`);
});

server.on('upgrade', (req, socket, head) => {
  const clientIp = getClientIP(req);

  if (!serverOnline) {
    stats.rejectedConnections++;
    addLog('BLOCKED', clientIp, 'Rejected connection while server is OFFLINE');
    socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  if (bannedIPs.has(clientIp)) {
    stats.rejectedConnections++;
    addLog('BLOCKED', clientIp, 'Rejected connection from banned IP');
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const rawPath = new URL(req.url, 'http://localhost').pathname;
  const decodedPath = decodeURIComponent(rawPath);
  const firstSegment = decodedPath.split('/').filter(Boolean)[0] || '';

  if (firstSegment !== PASSWORD) {
    stats.rejectedConnections++;
    addLog('BLOCKED', clientIp, `Invalid password attempt ("${firstSegment || 'empty'}")`);
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  req.url = '/';

  const id = Math.random().toString(36).slice(2, 8).toUpperCase();
  const ua = (req.headers['user-agent'] || 'Unknown').slice(0, 60);
  stats.activeConnections++;
  stats.totalConnections++;
  stats.clients.set(id, {
    id,
    ip: clientIp,
    connectedAt: new Date().toLocaleTimeString(),
    ua,
    socket
  });

  addLog('CONNECTED', clientIp, `Session ${id} connected (${ua})`);

  socket.on('close', () => {
    if (stats.clients.has(id)) {
      stats.activeConnections = Math.max(0, stats.activeConnections - 1);
      stats.clients.delete(id);
      addLog('DISCONNECTED', clientIp, `Session ${id} disconnected`);
    }
  });

  wisp.routeRequest(req, socket, head);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Password-protected Wisp server listening on ${PORT}`);
});
