package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"sort"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/shirou/gopsutil/v3/cpu"
	"github.com/shirou/gopsutil/v3/disk"
	"github.com/shirou/gopsutil/v3/host"
	"github.com/shirou/gopsutil/v3/mem"
	"github.com/shirou/gopsutil/v3/net"
	"github.com/shirou/gopsutil/v3/process"
)

// ── Types ─────────────────────────────────────────────────────────────────────

type CPUMetrics struct {
	UsagePercent  float64   `json:"usage_percent"`
	PerCoreUsage  []float64 `json:"per_core_usage"`
	CoreCount     int       `json:"core_count"`
}

type MemMetrics struct {
	Total       uint64  `json:"total"`
	Used        uint64  `json:"used"`
	Free        uint64  `json:"free"`
	UsedPercent float64 `json:"used_percent"`
	SwapTotal   uint64  `json:"swap_total"`
	SwapUsed    uint64  `json:"swap_used"`
}

type DiskPartition struct {
	Device      string  `json:"device"`
	Mountpoint  string  `json:"mountpoint"`
	Total       uint64  `json:"total"`
	Used        uint64  `json:"used"`
	Free        uint64  `json:"free"`
	UsedPercent float64 `json:"used_percent"`
}

type NetworkStat struct {
	Name        string `json:"name"`
	BytesSent   uint64 `json:"bytes_sent"`
	BytesRecv   uint64 `json:"bytes_recv"`
	PacketsSent uint64 `json:"packets_sent"`
	PacketsRecv uint64 `json:"packets_recv"`
}

type ProcessInfo struct {
	PID     int32   `json:"pid"`
	Name    string  `json:"name"`
	CPU     float64 `json:"cpu_percent"`
	Memory  float32 `json:"memory_percent"`
	Status  string  `json:"status"`
}

type HostInfo struct {
	Hostname        string `json:"hostname"`
	OS              string `json:"os"`
	Platform        string `json:"platform"`
	KernelVersion   string `json:"kernel_version"`
	UptimeSeconds   uint64 `json:"uptime_seconds"`
}

type Metrics struct {
	Timestamp int64           `json:"timestamp"`
	CPU       CPUMetrics      `json:"cpu"`
	Memory    MemMetrics      `json:"memory"`
	Disks     []DiskPartition `json:"disks"`
	Network   []NetworkStat   `json:"network"`
	Processes []ProcessInfo   `json:"processes"`
	Host      HostInfo        `json:"host"`
}

// ── Collectors ────────────────────────────────────────────────────────────────

func collectCPU() CPUMetrics {
	total, _ := cpu.Percent(200*time.Millisecond, false)
	perCore, _ := cpu.Percent(200*time.Millisecond, true)
	count, _ := cpu.Counts(true)

	usage := 0.0
	if len(total) > 0 {
		usage = total[0]
	}
	return CPUMetrics{
		UsagePercent: usage,
		PerCoreUsage: perCore,
		CoreCount:    count,
	}
}

func collectMemory() MemMetrics {
	v, _ := mem.VirtualMemory()
	s, _ := mem.SwapMemory()
	return MemMetrics{
		Total:       v.Total,
		Used:        v.Used,
		Free:        v.Free,
		UsedPercent: v.UsedPercent,
		SwapTotal:   s.Total,
		SwapUsed:    s.Used,
	}
}

func collectDisks() []DiskPartition {
	parts, _ := disk.Partitions(false)
	var result []DiskPartition
	for _, p := range parts {
		usage, err := disk.Usage(p.Mountpoint)
		if err != nil {
			continue
		}
		result = append(result, DiskPartition{
			Device:      p.Device,
			Mountpoint:  p.Mountpoint,
			Total:       usage.Total,
			Used:        usage.Used,
			Free:        usage.Free,
			UsedPercent: usage.UsedPercent,
		})
	}
	return result
}

func collectNetwork() []NetworkStat {
	stats, _ := net.IOCounters(true)
	var result []NetworkStat
	for _, s := range stats {
		if s.BytesSent == 0 && s.BytesRecv == 0 {
			continue
		}
		result = append(result, NetworkStat{
			Name:        s.Name,
			BytesSent:   s.BytesSent,
			BytesRecv:   s.BytesRecv,
			PacketsSent: s.PacketsSent,
			PacketsRecv: s.PacketsRecv,
		})
	}
	return result
}

func collectProcesses(limit int) []ProcessInfo {
	procs, _ := process.Processes()
	var result []ProcessInfo

	for _, p := range procs {
		name, _ := p.Name()
		cpuPct, _ := p.CPUPercent()
		memPct, _ := p.MemoryPercent()
		statuses, _ := p.Status()
		status := "unknown"
		if len(statuses) > 0 {
			status = statuses[0]
		}

		result = append(result, ProcessInfo{
			PID:    p.Pid,
			Name:   name,
			CPU:    cpuPct,
			Memory: memPct,
			Status: status,
		})
	}

	// Sort by CPU desc
	sort.Slice(result, func(i, j int) bool {
		return result[i].CPU > result[j].CPU
	})

	if len(result) > limit {
		return result[:limit]
	}
	return result
}

func collectHost() HostInfo {
	info, _ := host.Info()
	return HostInfo{
		Hostname:      info.Hostname,
		OS:            info.OS,
		Platform:      info.Platform,
		KernelVersion: info.KernelVersion,
		UptimeSeconds: info.Uptime,
	}
}

// ── Handlers ──────────────────────────────────────────────────────────────────

func metricsHandler(w http.ResponseWriter, r *http.Request) {
	m := Metrics{
		Timestamp: time.Now().UnixMilli(),
		CPU:       collectCPU(),
		Memory:    collectMemory(),
		Disks:     collectDisks(),
		Network:   collectNetwork(),
		Processes: collectProcesses(15),
		Host:      collectHost(),
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(m)
}

func streamHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "Streaming not supported", http.StatusInternalServerError)
		return
	}

	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			m := Metrics{
				Timestamp: time.Now().UnixMilli(),
				CPU:       collectCPU(),
				Memory:    collectMemory(),
				Disks:     collectDisks(),
				Network:   collectNetwork(),
				Processes: collectProcesses(15),
				Host:      collectHost(),
			}
			data, _ := json.Marshal(m)
			fmt.Fprintf(w, "data: %s\n\n", data)
			flusher.Flush()
		}
	}
}

// ── Main ──────────────────────────────────────────────────────────────────────

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "9001"
	}

	r := chi.NewRouter()
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins: []string{"*"},
		AllowedMethods: []string{"GET"},
	}))

	r.Get("/metrics", metricsHandler)
	r.Get("/stream", streamHandler)
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	})

	log.Printf("[pulse] Metrics server running on :%s", port)
	log.Fatal(http.ListenAndServe(":"+port, r))
}
