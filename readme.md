# ⚡ BD Private Wisp Relay

A lightweight, password-protected **Wisp WebSocket-to-TCP relay server** powered by [`@mercuryworkshop/wisp-js`](https://github.com/MercuryWorkshop/wisp-js) and Node.js, complete with a real-time dark-mode telemetry dashboard.

Built to power browser-based WebAssembly VMs (like `firefox-wasm`) and Service-Worker web proxies (like Ultraviolet and Scramjet) with zero external database dependencies.

---

## ✨ Features

* **🔒 Password-Protected WebSocket Tunneling:** Rejects unauthorized WebSocket upgrade requests (`401 Unauthorized`) unless the secret URL path matches your configured `WISP_PASSWORD`.
* **📊 Live Telemetry Dashboard:** Built-in web UI at `/` showing active connected VMs/browsers, total sessions, blocked connection attempts, real-time upload/download bandwidth, server uptime, RAM usage, and CPU load.
* **🪶 Zero-Config & Lightweight:** Runs on a single Node.js HTTP server (`server.js`) with zero external UI frameworks or databases.
* **☁️ Free Cloud Ready:** Designed for zero-cost deployment on Render, Koyeb, or any Node.js container.

---

## 🚀 Quick Start (Local)

1. **Clone the repository:**
   ```bash
   git clone https://github.com/BD1493/Wisp-server-repo.git
   cd Wisp-server-repo
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Start the server with your password:**
   ```bash
   WISP_PASSWORD="your-secret-password" npm start
   ```

4. **Open the dashboard:**
   Visit `http://localhost:10000/` in your browser.

---

## ☁️ Deploying on Render (Free Tier)

1. Fork or push this repository to GitHub.
2. Create a new **Web Service** on [Render](https://render.com) connected to your repository.
3. Set the following service settings:
   * **Build Command:** `npm install` (or `yarn install`)
   * **Start Command:** `npm start`
4. Add an **Environment Variable** in the Render dashboard:
   * **Key:** `WISP_PASSWORD`
   * **Value:** `your-secret-password`
5. Deploy! Once live, your dashboard is accessible at `https://onrender.com`.

---

## 🔌 Connecting a Client

Point your Wisp-compatible client (`firefox-wasm`, `epoxy-transport`, `libcurl.js`, etc.) to your server's WebSocket endpoint using your password as the URL path:

```text
wss://://onrender.com
```

Any connection attempt missing the password path will be rejected immediately and logged under **Blocked Attempts** on your dashboard.

---

## 🛠️ API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/` | `GET` | Live HTML monitoring dashboard (auto-refreshes every 3s) |
| `/api/stats` | `GET` | JSON telemetry payload (connections, bandwidth, RAM, CPU, active clients) |
| `/:password/` | `UPGRADE` | Authenticated Wisp WebSocket tunnel |
