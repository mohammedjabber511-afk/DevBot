import fs from "node:fs";
import path from "node:path";
import { STATUS_PATH } from "../config.js";

export function writeBotStatus(status) {
  try {
    fs.mkdirSync(path.dirname(STATUS_PATH), { recursive: true });
    const tmp = `${STATUS_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...status, updatedAt: new Date().toISOString() }, null, 2));
    fs.renameSync(tmp, STATUS_PATH);
  } catch {
    // status is best-effort only
  }
}

export function readBotStatus() {
  try {
    const raw = fs.readFileSync(STATUS_PATH, "utf8");
    const data = JSON.parse(raw);
    const updated = Date.parse(data.updatedAt || "");
    const stale = !Number.isFinite(updated) || Date.now() - updated > 90_000;
    return { ...data, online: Boolean(data.online) && !stale, stale };
  } catch {
    return { online: false, stale: true };
  }
}
