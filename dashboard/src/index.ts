#!/usr/bin/env node
import * as blessed from "blessed";
const contrib = require("blessed-contrib");
import axios from "axios";

const SERVER_URL = process.env.PULSE_URL ?? "http://localhost:9001";

// ── Types ─────────────────────────────────────────────────────────────────────

interface Metrics {
  timestamp: number;
  cpu: { usage_percent: number; per_core_usage: number[]; core_count: number };
  memory: { total: number; used: number; free: number; used_percent: number; swap_total: number; swap_used: number };
  disks: { device: string; mountpoint: string; total: number; used: number; free: number; used_percent: number }[];
  network: { name: string; bytes_sent: number; bytes_recv: number }[];
  processes: { pid: number; name: string; cpu_percent: number; memory_percent: number; status: string }[];
  host: { hostname: string; os: string; platform: string; uptime_seconds: number };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m`;
}

function colorForPercent(pct: number): string {
  if (pct >= 85) return "{red-fg}";
  if (pct >= 60) return "{yellow-fg}";
  return "{green-fg}";
}

function bar(pct: number, width = 20): string {
  const filled = Math.round((pct / 100) * width);
  const color = colorForPercent(pct);
  return `${color}${"█".repeat(filled)}${"{/}"}${"░".repeat(width - filled)}`;
}

// ── History buffers ───────────────────────────────────────────────────────────

const HISTORY = 60;
const cpuHistory: number[] = Array(HISTORY).fill(0);
const memHistory: number[] = Array(HISTORY).fill(0);

// ── Build UI ──────────────────────────────────────────────────────────────────

const screen = blessed.screen({ smartCSR: true, title: "Pulse — System Monitor" });

const grid = new contrib.grid({ rows: 12, cols: 12, screen });

// CPU line chart
const cpuChart = grid.set(0, 0, 4, 6, contrib.line, {
  label: " CPU Usage % ",
  showLegend: true,
  legend: { width: 12 },
  style: { line: "cyan", text: "white", baseline: "black" },
  wholeNumbersOnly: false,
  maxY: 100,
});

// Memory line chart
const memChart = grid.set(0, 6, 4, 6, contrib.line, {
  label: " Memory Usage % ",
  showLegend: true,
  legend: { width: 12 },
  style: { line: "magenta", text: "white", baseline: "black" },
  wholeNumbersOnly: false,
  maxY: 100,
});

// CPU per-core gauges (as a table)
const coreTable = grid.set(4, 0, 3, 4, contrib.table, {
  keys: true,
  label: " CPU Cores ",
  columnSpacing: 2,
  columnWidth: [6, 8, 22],
});

// Memory details
const memBox = grid.set(4, 4, 3, 4, blessed.box, {
  label: " Memory ",
  tags: true,
  padding: { left: 1, right: 1, top: 0, bottom: 0 },
  style: { border: { fg: "cyan" } },
});

// Host info
const hostBox = grid.set(4, 8, 3, 4, blessed.box, {
  label: " Host ",
  tags: true,
  padding: { left: 1, right: 1, top: 0, bottom: 0 },
  style: { border: { fg: "cyan" } },
});

// Disk table
const diskTable = grid.set(7, 0, 3, 6, contrib.table, {
  keys: true,
  label: " Disks ",
  columnSpacing: 2,
  columnWidth: [16, 12, 12, 12, 8],
});

// Network table
const netTable = grid.set(7, 6, 3, 6, contrib.table, {
  keys: true,
  label: " Network ",
  columnSpacing: 2,
  columnWidth: [10, 12, 12],
});

// Process table
const procTable = grid.set(10, 0, 2, 12, contrib.table, {
  keys: true,
  label: " Top Processes (by CPU) ",
  columnSpacing: 2,
  columnWidth: [7, 22, 10, 10, 10],
});

// Status bar
const statusBar = grid.set(11, 0, 1, 12, blessed.box, {
  tags: true,
  padding: { left: 1 },
  style: { bg: "black" },
});

// ── Update UI ─────────────────────────────────────────────────────────────────

function update(m: Metrics) {
  // CPU chart
  cpuHistory.push(Math.round(m.cpu.usage_percent));
  if (cpuHistory.length > HISTORY) cpuHistory.shift();
  cpuChart.setData([{
    title: `${m.cpu.usage_percent.toFixed(1)}%`,
    x: Array.from({ length: HISTORY }, (_, i) => String(i - HISTORY + 1)),
    y: [...cpuHistory],
    style: { line: "cyan" },
  }]);

  // Memory chart
  memHistory.push(Math.round(m.memory.used_percent));
  if (memHistory.length > HISTORY) memHistory.shift();
  memChart.setData([{
    title: `${m.memory.used_percent.toFixed(1)}%`,
    x: Array.from({ length: HISTORY }, (_, i) => String(i - HISTORY + 1)),
    y: [...memHistory],
    style: { line: "magenta" },
  }]);

  // Per-core table
  coreTable.setData({
    headers: ["Core", "Usage", "Bar"],
    data: m.cpu.per_core_usage.map((pct, i) => [
      `CPU${i}`,
      `${pct.toFixed(1)}%`,
      `${"█".repeat(Math.round(pct / 5))}`,
    ]),
  });

  // Memory details
  const mem = m.memory;
  memBox.setContent(
    `Total:  {bold}${formatBytes(mem.total)}{/}\n` +
    `Used:   {yellow-fg}${formatBytes(mem.used)}{/} (${mem.used_percent.toFixed(1)}%)\n` +
    `Free:   {green-fg}${formatBytes(mem.free)}{/}\n` +
    `\n` +
    `Swap:   ${formatBytes(mem.swap_total)}\n` +
    `SwapUsed: ${formatBytes(mem.swap_used)}`
  );

  // Host info
  const h = m.host;
  hostBox.setContent(
    `Host:    {bold}${h.hostname}{/}\n` +
    `OS:      ${h.platform}\n` +
    `Kernel:  ${h.os}\n` +
    `Uptime:  {green-fg}${formatUptime(h.uptime_seconds)}{/}\n` +
    `Cores:   ${m.cpu.core_count}`
  );

  // Disk table
  diskTable.setData({
    headers: ["Device", "Total", "Used", "Free", "Use%"],
    data: m.disks.map(d => [
      d.mountpoint.slice(0, 14),
      formatBytes(d.total),
      formatBytes(d.used),
      formatBytes(d.free),
      `${d.used_percent.toFixed(1)}%`,
    ]),
  });

  // Network table
  netTable.setData({
    headers: ["Interface", "↑ Sent", "↓ Recv"],
    data: m.network.slice(0, 8).map(n => [
      n.name.slice(0, 9),
      formatBytes(n.bytes_sent),
      formatBytes(n.bytes_recv),
    ]),
  });

  // Process table
  procTable.setData({
    headers: ["PID", "Name", "CPU%", "MEM%", "Status"],
    data: m.processes.map(p => [
      String(p.pid),
      p.name.slice(0, 20),
      `${p.cpu_percent.toFixed(1)}%`,
      `${p.memory_percent.toFixed(1)}%`,
      p.status,
    ]),
  });

  // Status bar
  const now = new Date().toLocaleTimeString();
  statusBar.setContent(
    `{bold}{cyan-fg}PULSE{/}  ` +
    `Server: {green-fg}${SERVER_URL}{/}  ` +
    `Updated: {yellow-fg}${now}{/}  ` +
    `{dim}[q] quit  [tab] focus panel{/}`
  );

  screen.render();
}

// ── Polling ───────────────────────────────────────────────────────────────────

async function fetchMetrics(): Promise<void> {
  try {
    const { data } = await axios.get<Metrics>(`${SERVER_URL}/metrics`, { timeout: 3000 });
    update(data);
  } catch {
    statusBar.setContent(`{red-fg}✗ Cannot connect to ${SERVER_URL} — retrying...{/}`);
    screen.render();
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────

screen.key(["q", "C-c"], () => process.exit(0));
screen.key(["tab"], () => screen.focusNext());

fetchMetrics();
setInterval(fetchMetrics, 1500);

screen.render();
