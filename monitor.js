// monitor.js
// Collects CPU, memory, disk, network and process info.
// Uses os module + child_process to call platform commands (Option A).

const os = require("os");
const { execSync } = require("child_process");

let previousCpuTimes = null; // for CPU percent calculation
let previousNet = null;      // for simple network delta (Linux)

/**
 * safeParseInt - helper
 */
function safeParseInt(v) {
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? 0 : n;
}

/**
 * getCpuPercent - compute CPU usage percent since last call
 * Simple method: compare idle/total times across samples.
 */
function getCpuPercent() {
  const cpus = os.cpus();

  let totalIdle = 0;
  let totalTick = 0;

  for (const cpu of cpus) {
    for (const type in cpu.times) {
      totalTick += cpu.times[type];
    }
    totalIdle += cpu.times.idle;
  }

  const current = { idle: totalIdle, total: totalTick };

  if (!previousCpuTimes) {
    previousCpuTimes = current;
    return { percent: 0 }; // cannot compute on first call
  }

  const idleDiff = current.idle - previousCpuTimes.idle;
  const totalDiff = current.total - previousCpuTimes.total;
  previousCpuTimes = current;

  const usage = totalDiff > 0 ? (100 * (1 - idleDiff / totalDiff)) : 0;
  return { percent: Number(usage.toFixed(2)) };
}

/**
 * getMemory - total, free, used, percent
 */
function getMemory() {
  const total = os.totalmem();
  const free = os.freemem();
  const used = total - free;
  const usagePercent = total > 0 ? (used / total * 100) : 0;

  return {
    total,
    free,
    used,
    usagePercent: Number(usagePercent.toFixed(2))
  };
}

/**
 * getDisk - cross-platform using child_process
 * Linux/macOS: df -kP
 * Windows: wmic logicaldisk get Caption,FreeSpace,Size
 */
function getDisk() {
  try {
    const platform = os.platform();

    if (platform === "win32") {
      // WMIC returns columns; parse them
      const out = execSync('wmic logicaldisk get Caption,FreeSpace,Size /FORMAT:CSV', { encoding: "utf8" });
      // Format: Node,Caption,FreeSpace,Size \r\n <node>,C:,12345,987654 ...
      const lines = out.trim().split(/\r?\n/).filter(Boolean);
      const disks = [];
      for (const line of lines.slice(1)) {
        const parts = line.split(",");
        if (parts.length < 4) continue;
        const caption = parts[1];
        const free = safeParseInt(parts[2]);
        const size = safeParseInt(parts[3]);
        const used = size - free;
        disks.push({
          filesystem: caption,
          size,
          free,
          used,
          usedPercent: size > 0 ? Number(((used / size) * 100).toFixed(2)) : 0
        });
      }
      return disks;
    } else {
      // UNIX-style
      // -k: 1K-blocks; -P: POSIX output (avoid wrapping)
      const out = execSync("df -kP", { encoding: "utf8" });
      const lines = out.trim().split(/\r?\n/);
      // remove header
      const disks = [];
      for (const line of lines.slice(1)) {
        const cols = line.replace(/\s+/g, " ").split(" ");
        // Filesystem 1024-blocks Used Available Use% Mounted on
        if (cols.length >= 6) {
          const filesystem = cols[0];
          const size = safeParseInt(cols[1]) * 1024;     // bytes
          const used = safeParseInt(cols[2]) * 1024;
          const free = safeParseInt(cols[3]) * 1024;
          const usep = cols[4].replace("%", "");
          disks.push({
            filesystem,
            size,
            used,
            free,
            usedPercent: Number(usep)
          });
        }
      }
      return disks;
    }
  } catch (err) {
    // fallback: return empty array with error note
    return { error: "disk-collection-failed", message: err.message };
  }
}

/**
 * getNetwork - returns basic interface info and simple byte counters (best effort)
 * Linux: reads /proc/net/dev
 * macOS: uses netstat -ib
 * Windows: uses netstat -e (summary)
 */
function getNetwork() {
  const platform = os.platform();

  try {
    if (platform === "linux") {
      // Read /proc/net/dev
      const raw = execSync("cat /proc/net/dev", { encoding: "utf8" });
      const lines = raw.trim().split(/\r?\n/).slice(2); // skip headers
      const infos = {};
      for (const line of lines) {
        const parts = line.trim().split(/[:\s]+/).filter(Boolean);
        // parts: iface, rx_bytes, rx_packets, ... tx_bytes is later
        if (parts.length >= 17) {
          const iface = parts[0];
          const rx_bytes = safeParseInt(parts[1]);
          const tx_bytes = safeParseInt(parts[9]);
          infos[iface] = { rx_bytes, tx_bytes };
        }
      }
      // produce delta since previous call to show rates
      let rates = {};
      if (previousNet) {
        for (const k of Object.keys(infos)) {
          if (previousNet[k]) {
            const drx = infos[k].rx_bytes - previousNet[k].rx_bytes;
            const dtx = infos[k].tx_bytes - previousNet[k].tx_bytes;
            rates[k] = { rx_bytes: infos[k].rx_bytes, tx_bytes: infos[k].tx_bytes, rx_delta: drx, tx_delta: dtx };
          } else {
            rates[k] = { rx_bytes: infos[k].rx_bytes, tx_bytes: infos[k].tx_bytes, rx_delta: 0, tx_delta: 0 };
          }
        }
      } else {
        for (const k of Object.keys(infos)) {
          rates[k] = { rx_bytes: infos[k].rx_bytes, tx_bytes: infos[k].tx_bytes, rx_delta: 0, tx_delta: 0 };
        }
      }
      previousNet = infos;
      return rates;
    } else if (platform === "darwin") {
      // macOS: netstat -ib
      const raw = execSync("netstat -ib", { encoding: "utf8" });
      const lines = raw.trim().split(/\r?\n/);
      const infos = {};
      for (const line of lines.slice(1)) {
        const cols = line.replace(/\s+/g, " ").split(" ");
        // Example columns: Name  Mtu   Network     Address            Ipkts Ierrs    Opkts Oerrs  Coll
        // On many macs there are columns ibytes and obytes at the end (varies). We'll try to capture last two numerical columns
        const name = cols[0];
        // find numeric columns from the end
        const numeric = cols.slice(1).filter(x => /^\d+$/.test(x));
        if (numeric.length >= 2) {
          const ibytes = safeParseInt(numeric[numeric.length - 2]);
          const obytes = safeParseInt(numeric[numeric.length - 1]);
          infos[name] = { rx_bytes: ibytes, tx_bytes: obytes };
        }
      }
      previousNet = previousNet || {};
      // create rates similar to linux
      const rates = {};
      for (const k of Object.keys(infos)) {
        if (previousNet[k]) {
          const drx = infos[k].rx_bytes - (previousNet[k].rx_bytes || 0);
          const dtx = infos[k].tx_bytes - (previousNet[k].tx_bytes || 0);
          rates[k] = { rx_bytes: infos[k].rx_bytes, tx_bytes: infos[k].tx_bytes, rx_delta: drx, tx_delta: dtx };
        } else {
          rates[k] = { rx_bytes: infos[k].rx_bytes, tx_bytes: infos[k].tx_bytes, rx_delta: 0, tx_delta: 0 };
        }
      }
      previousNet = infos;
      return rates;
    } else if (platform === "win32") {
      // Windows: netstat -e gives summary
      const raw = execSync("netstat -e", { encoding: "utf8" });
      // netstat -e output contains a section "Bytes" with Received and Sent
      const lines = raw.trim().split(/\r?\n/);
      let bytes = { received: null, sent: null };
      for (const line of lines) {
        const l = line.trim();
        if (/Bytes/.test(l) && /Received/.test(l)) {
          // next line likely contains numbers
          const idx = lines.indexOf(line);
          const next = lines[idx + 1] || "";
          const nums = next.trim().split(/\s+/).map(x => safeParseInt(x));
          if (nums.length >= 2) {
            bytes.received = nums[0];
            bytes.sent = nums[1];
          }
          break;
        }
      }
      return { summary: bytes, raw: raw };
    } else {
      // fallback: report interface addresses
      const nif = os.networkInterfaces();
      return { interfaces: nif };
    }
  } catch (err) {
    return { error: "network-collection-failed", message: err.message };
  }
}

/**
 * getProcesses - top processes (Unix: ps, Windows: tasklist)
 */
function getProcesses() {
  try {
    const platform = os.platform();
    if (platform === "win32") {
      // tasklist returns CSV when requested
      const raw = execSync('tasklist /FO CSV /NH', { encoding: "utf8" });
      const lines = raw.trim().split(/\r?\n/).filter(Boolean);
      const procs = [];
      for (const line of lines) {
        // CSV fields: "Image Name","PID","Session Name","Session#","Mem Usage"
        // naive parse by splitting on "," but fields are quoted
        const parts = line.split('","').map(p => p.replace(/^"+|"+$/g, ""));
        if (parts.length >= 5) {
          const name = parts[0];
          const pid = safeParseInt(parts[1]);
          // Mem Usage like "10,240 K"
          const memStr = parts[4].replace(/[^0-9]/g, "");
          const mem = safeParseInt(memStr) * 1024; // approximate to bytes
          procs.push({ pid, name, mem });
        }
      }
      return procs.slice(0, 30);
    } else {
      // Unix-like: ps -eo pid,comm,%cpu,%mem --sort=-%cpu
      const raw = execSync("ps -eo pid,comm,%cpu,%mem --sort=-%cpu | head -n 20", { encoding: "utf8" });
      const lines = raw.trim().split(/\r?\n/).slice(1); // skip header
      const procs = [];
      for (const line of lines) {
        const cols = line.trim().replace(/\s+/g, " ").split(" ");
        if (cols.length >= 4) {
          const pid = safeParseInt(cols[0]);
          const comm = cols[1];
          const cpu = parseFloat(cols[2]) || 0;
          const mem = parseFloat(cols[3]) || 0;
          procs.push({ pid, command: comm, cpuPercent: cpu, memPercent: mem });
        }
      }
      return procs;
    }
  } catch (err) {
    return { error: "process-collection-failed", message: err.message };
  }
}

/**
 * getStats - master function returns everything
 */
function getStats() {
  return {
    timestamp: new Date().toISOString(),
    cpu: {
      ...getCpuPercent(),
      loadavg: os.loadavg() // may be [0,0,0] on windows
    },
    memory: getMemory(),
    disk: getDisk(),
    network: getNetwork(),
    processes: getProcesses(),
    platform: os.platform(),
    uptime: os.uptime()
  };
}

module.exports = getStats;
