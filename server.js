// server.js
const http = require("http");
const getStats = require("./monitor");
const saveData = require("./logger");
const checkAlerts = require("./alerts");
const fs = require("fs");
const path = require("path");

const HISTORY_FILE = path.join(__dirname, "history.json");
const PORT = 3000;
const POLL_INTERVAL_MS = 5000; // collect every 5 seconds

// Ensure history file exists (create with [] if missing)
if (!fs.existsSync(HISTORY_FILE)) {
  fs.writeFileSync(HISTORY_FILE, "[]", "utf8");
}

// Periodic collection & save
setInterval(() => {
  try {
    const stats = getStats();
    saveData(stats);
  } catch (err) {
    console.error("Error collecting stats:", err.message);
  }
}, POLL_INTERVAL_MS);

// Simple home page (so / doesn't show Not Found)
function homePage() {
  return `
  <html>
    <head><title>RealTimeMonitor</title></head>
    <body style="font-family: Arial, sans-serif; padding:20px;">
      <h1>RealTimeMonitor</h1>
      <p>Available endpoints:</p>
      <ul>
        <li><a href="/stats">/stats</a> - current combined stats + alerts (JSON)</li>
        <li><a href="/history">/history</a> - full history JSON</li>
        <li><a href="/disk">/disk</a> - disk info (JSON)</li>
        <li><a href="/network">/network</a> - network info (JSON)</li>
        <li><a href="/processes">/processes</a> - process list (JSON)</li>
        <li><a href="/alerts">/alerts</a> - current alerts only (JSON)</li>
      </ul>
      <p>Open these URLs in your browser or fetch them with fetch/curl for visualization.</p>
    </body>
  </html>
  `;
}

const server = http.createServer((req, res) => {
  try {
    if (req.url === "/" || req.url === "/index.html") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(homePage());
      return;
    }

    if (req.url === "/stats") {
      const stats = getStats();
      const alerts = checkAlerts(stats);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ stats, alerts }, null, 2));
      return;
    }

    if (req.url === "/history") {
      const raw = fs.readFileSync(HISTORY_FILE, "utf8");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(raw);
      return;
    }

    if (req.url === "/disk") {
      const stats = getStats();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(stats.disk, null, 2));
      return;
    }

    if (req.url === "/network") {
      const stats = getStats();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(stats.network, null, 2));
      return;
    }

    if (req.url === "/processes") {
      const stats = getStats();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(stats.processes, null, 2));
      return;
    }

    if (req.url === "/alerts") {
      const stats = getStats();
      const alerts = checkAlerts(stats);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ alerts }, null, 2));
      return;
    }

    // default
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not Found");
  } catch (err) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log("Endpoints: /stats  /history  /disk  /network  /processes  /alerts");
});
