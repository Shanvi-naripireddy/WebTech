// logger.js
const fs = require("fs");
const path = require("path");
const FILE = path.join(__dirname, "history.json");

function saveData(data) {
  let history = [];
  try {
    if (fs.existsSync(FILE)) {
      const raw = fs.readFileSync(FILE, "utf8");
      if (raw.trim() !== "") {
        history = JSON.parse(raw);
        if (!Array.isArray(history)) history = [];
      }
    }
  } catch (err) {
    // if file corrupted - back it up and reset
    try {
      fs.renameSync(FILE, FILE + ".bak");
    } catch (e) {}
    history = [];
  }

  history.push(data);

  try {
    fs.writeFileSync(FILE, JSON.stringify(history, null, 2), "utf8");
  } catch (err) {
    console.error("Failed to write history.json:", err.message);
  }
}

module.exports = saveData;
