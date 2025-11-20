// alerts.js
// Returns an array of alert strings (empty if none).

function checkAlerts(stats) {
  const alerts = [];

  // CPU percent available from monitor
  const cpuPercent = stats && stats.cpu && typeof stats.cpu.percent === "number" ? stats.cpu.percent : null;
  if (cpuPercent !== null && cpuPercent > 80) {
    alerts.push(`High CPU usage: ${cpuPercent}%`);
  }

  // Memory
  const memPercent = stats && stats.memory && typeof stats.memory.usagePercent === "number" ? stats.memory.usagePercent : null;
  if (memPercent !== null && memPercent > 80) {
    alerts.push(`High Memory usage: ${memPercent}%`);
  }

  // Disk: warn if any mount > 90%
  if (Array.isArray(stats.disk)) {
    for (const d of stats.disk) {
      if (d && d.usedPercent >= 90) {
        alerts.push(`Disk ${d.filesystem || d.mount || "?"} is ${d.usedPercent}% full`);
      }
    }
  }

  // Network: if huge delta (this is subjective)
  if (stats.network && typeof stats.network === "object") {
    for (const iface in stats.network) {
      const info = stats.network[iface];
      if (info && typeof info.rx_delta === "number" && typeof info.tx_delta === "number") {
        // if > 100MB in the last interval (unlikely in 5s) warn:
        if (info.rx_delta > 100 * 1024 * 1024 || info.tx_delta > 100 * 1024 * 1024) {
          alerts.push(`High network traffic on ${iface}: rx ${info.rx_delta} tx ${info.tx_delta}`);
        }
      }
    }
  }

  return alerts;
}

module.exports = checkAlerts;
