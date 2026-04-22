<div align="center">

```
 ██████╗ ██╗   ██╗██╗     ███████╗███████╗
 ██╔══██╗██║   ██║██║     ██╔════╝██╔════╝
 ██████╔╝██║   ██║██║     ███████╗█████╗  
 ██╔═══╝ ██║   ██║██║     ╚════██║██╔══╝  
 ██║     ╚██████╔╝███████╗███████║███████╗
 ╚═╝      ╚═════╝ ╚══════╝╚══════╝╚══════╝
```

**Live terminal system monitor. CPU, RAM, Disk, Network — all in one view.**

[![Go](https://img.shields.io/badge/Go-1.22-00ADD8?style=flat-square&logo=go)](https://golang.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript)](https://typescriptlang.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

</div>

---

## What it looks like

```
┌─ CPU Usage % ──────────────────┐ ┌─ Memory Usage % ───────────────┐
│  100 ┤                         │ │  100 ┤                         │
│   75 ┤          ╭╮             │ │   75 ┤                         │
│   50 ┤    ╭─╮  ╭╯╰╮   ╭╮       │ │   50 ┤  ─────────────────────  │
│   25 ┤╭╮ ╭╯ ╰──╯  ╰───╯╰╮      │ │   25 ┤                         │
│    0 ┼──────────────────────   │ │    0 ┼──────────────────────   │
└────────────────────────────────┘ └────────────────────────────────┘
┌─ CPU Cores ─────┐ ┌─ Memory ────────┐ ┌─ Host ────────────────────┐
│ CPU0  12.3%     │ │ Total:  16.0 GB │ │ Host:   my-macbook        │
│ CPU1   8.1%     │ │ Used:   9.2 GB  │ │ OS:     darwin            │
│ CPU2  45.6%     │ │ Free:   6.8 GB  │ │ Uptime: 2d 4h 12m         │
│ CPU3   3.2%     │ │ Swap:   2.0 GB  │ │ Cores:  8                 │
└─────────────────┘ └─────────────────┘ └───────────────────────────┘
┌─ Disks ───────────────────────────────┐ ┌─ Network ───────────────┐
│ Mount    Total    Used    Free   Use% │ │ eth0   ↑ 1.2GB ↓ 8GB    │
│ /        500 GB   210 GB  290 GB  42% │ │ lo     ↑ 100MB ↓ 100MB  │
└───────────────────────────────────────┘ └─────────────────────────┘
┌─ Top Processes (by CPU) ──────────────────────────────────────────┐
│ PID    Name              CPU%    MEM%    Status                   │
│ 1234   node              12.3%   2.1%    running                  │
│ 5678   python3            8.4%   1.8%    running                  │
└───────────────────────────────────────────────────────────────────┘
```

---

## Architecture

```
┌──────────────────────────┐        ┌──────────────────────────┐
│   Go Metrics Server      │        │  TypeScript Dashboard    │
│                          │        │                          │
│  gopsutil collects:      │────────│  blessed-contrib TUI     │
│  • CPU per-core          │  HTTP  │  • Live line charts      │
│  • RAM / Swap            │  REST  │  • Process table         │
│  • Disk partitions       │        │  • Disk / Network tables │
│  • Network I/O           │        │  • Updates every 1.5s    │
│  • Top processes         │        │                          │
│  :9001                   │        │  runs in your terminal   │
└──────────────────────────┘        └──────────────────────────┘
```

---

## Quick Start

### 1. Start the metrics server

```bash
cd server
go mod tidy
go run .
# → [pulse] Metrics server running on :9001
```

### 2. Start the dashboard

```bash
cd dashboard
npm install
npm run dev
```

Press `q` to quit, `Tab` to focus panels.

---

## API

The server exposes two endpoints:

```bash
# Snapshot — single JSON response
curl http://localhost:9001/metrics

# Stream — Server-Sent Events, pushes every second
curl http://localhost:9001/stream
```

Example response:
```json
{
  "timestamp": 1718000000000,
  "cpu": { "usage_percent": 14.2, "core_count": 8, "per_core_usage": [...] },
  "memory": { "total": 17179869184, "used": 9663676416, "used_percent": 56.2 },
  "disks": [{ "mountpoint": "/", "total": 499963174912, "used_percent": 42.1 }],
  "network": [{ "name": "eth0", "bytes_sent": 1234567, "bytes_recv": 8901234 }],
  "processes": [{ "pid": 1234, "name": "node", "cpu_percent": 12.3 }],
  "host": { "hostname": "my-machine", "os": "darwin", "uptime_seconds": 86400 }
}
```

You can point any client (Grafana, custom scripts, etc.) at `:9001/metrics`.

---

## Project Structure

```
pulse/
├── server/           # Go — metrics collection + HTTP API
│   ├── main.go       # gopsutil collectors + chi router
│   ├── go.mod
│   └── Dockerfile
└── dashboard/        # TypeScript — terminal UI
    ├── src/index.ts  # blessed-contrib dashboard
    ├── package.json
    └── tsconfig.json
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `9001` | Metrics server port |
| `PULSE_URL` | `http://localhost:9001` | Dashboard → server URL |

---

## License

[MIT](LICENSE)
