#!/usr/bin/env node
/**
 * Extract GTA VI (VIctory / Leonida) benchmark runs and live play telemetry
 * from %LOCALAPPDATA%\victory into gta/data.json for yash0.in/gta.
 *
 * Clean-room: exports performance telemetry, hardware specs, and git metadata only.
 * No game assets, hashes, paths into game dumps, or copyrighted media are exported.
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_PATH = path.join(__dirname, "data.json");
const VICTORY_HOME = path.join(process.env.LOCALAPPDATA || "", "victory");
const CODE_ROOT = "C:\\Users\\ADMIN\\code";

const RE_FPS =
  /^(?<ts>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?.*?(?<fps>\d+\.\d+)\s+fps,\s+(?<ms>\d+\.\d+)\s+ms\/frame\s*\((?<prep>\d+\.\d+)\s+preparing:\s+copies\s+(?<copies>\d+\.\d+)\s+ms\s+(?<copies_mb>\d+\.\d+)\s+MB,\s+textures\s+(?<tex>\d+\.\d+)\s+ms\s+(?<tex_mb>\d+\.\d+)\s+MB;\s+(?<gpu>\d+\.\d+)\s+on the GPU;\s+(?<cb>\d+\.\d+)\s+copying back\s+(?<cb_mb>\d+\.\d+)\s+MB\),\s+(?<draws>\d+)\s+draws\/frame,\s+dropped\s+(?<dropped>\d+)/;

const RE_FPS_SIMPLE =
  /^(?<ts>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?.*?(?<fps>\d+\.\d+)\s+fps,\s+(?<ms>\d+\.\d+)\s+ms\/frame.*?,\s*(?<draws>\d+)\s+draws\/frame/;

const RE_FRAME_TIMES =
  /frame times:\s+(?<frames>\d+)\s+frames,\s+median\s+(?<med>[\d.]+)\s+ms,\s+p95\s+(?<p95>[\d.]+),\s+p99\s+(?<p99>[\d.]+),\s+longest\s+(?<longest>[\d.]+);\s+(?<over50>\d+)\s+over 50 ms,\s+(?<over100>\d+)\s+over 100 ms/;

const RE_PRESENT_RES = /presenting to a window width=(\d+)\s+height=(\d+)/;
const RE_STREAMLINE = /dlss=(true|false)\s+framegen=(true|false)\s+mode="([^"]+)"/;
const RE_UPSCALING = /upscaling\s+(.+)$/;
const RE_BENCH_TS = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/;

function parseTsFromName(name) {
  const m = RE_BENCH_TS.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : { iso, ms: dt.getTime() };
}

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function median(sorted) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

function round(n, digits = 1) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function downsample(items, maxPoints = 72) {
  if (items.length <= maxPoints) return items;
  const step = items.length / maxPoints;
  const out = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(items[Math.floor(i * step)]);
  }
  return out;
}

function classifyRun(label, source) {
  if (source === "play-log") return "live";
  const low = label.toLowerCase();
  if (/(memory|file-backed|page|preload|inplace|staging|trim|lazy|soft-views|512k|speculative)/.test(low)) {
    return "memory";
  }
  if (/(nvidia-iter|nvidia-graphics|face-stage)/.test(low)) return "nvidia";
  if (/(render|raytracing|720p|native-720)/.test(low)) return "render";
  return "tuning";
}

function cleanLabel(dirname) {
  let s = dirname.replace(/^bench-/, "").replace(/-\d{8}-\d{6}$/, "");
  if (!s || /^\d{8}-\d{6}$/.test(s)) return "initial-baseline";
  return s;
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQ = !inQ;
    } else if (ch === "," && !inQ) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function parseResourcesCsv(csvPath) {
  if (!fs.existsSync(csvPath)) return { summary: {}, series: [] };
  const text = fs.readFileSync(csvPath, "utf8");
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return { summary: {}, series: [] };
  const headers = parseCsvLine(lines[0]);
  const idx = Object.fromEntries(headers.map((h, i) => [h.trim(), i]));

  const pick = (row, keys) => {
    for (const k of keys) {
      const i = idx[k];
      if (i !== undefined && row[i] !== undefined && row[i] !== "") {
        const v = Number(row[i]);
        if (Number.isFinite(v)) return v;
      }
    }
    return null;
  };

  const vrams = [], gpus = [], temps = [], privs = [], wss = [], ramFrees = [], commitFrees = [], powers = [];
  const series = [];

  for (let i = 1; i < lines.length; i++) {
    const row = parseCsvLine(lines[i]);
    const sec = pick(row, ["Second"]);
    const vram = pick(row, ["GpuUsedMiB"]);
    const gpu = pick(row, ["GpuPercent"]);
    const temp = pick(row, ["GpuTempC", "GpuC"]);
    const priv = pick(row, ["PrivateMiB"]);
    const ws = pick(row, ["WorkingSetMiB"]);
    const ramFree = pick(row, ["RamFreeMiB", "HostFreeMiB"]);
    const commitFree = pick(row, ["CommitFreeMiB"]);
    const power = pick(row, ["GpuPowerW"]);

    if (vram !== null) vrams.push(vram);
    if (gpu !== null) gpus.push(gpu);
    if (temp !== null) temps.push(temp);
    if (priv !== null) privs.push(priv);
    if (ws !== null) wss.push(ws);
    if (ramFree !== null) ramFrees.push(ramFree);
    if (commitFree !== null) commitFrees.push(commitFree);
    if (power !== null) powers.push(power);

    if (sec !== null) {
      const pt = { t: round(sec, 1) };
      if (vram !== null) pt.vram = Math.round(vram);
      if (gpu !== null) pt.gpu = Math.round(gpu);
      if (temp !== null) pt.temp = Math.round(temp);
      if (priv !== null) pt.priv = Math.round(priv);
      if (ramFree !== null) pt.ramFree = Math.round(ramFree);
      series.push(pt);
    }
  }

  const summary = {};
  if (vrams.length) {
    summary.peakVramMiB = Math.round(Math.max(...vrams));
    summary.avgVramMiB = Math.round(mean(vrams));
  }
  if (gpus.length) {
    summary.avgGpuPct = round(mean(gpus), 1);
    summary.peakGpuPct = Math.round(Math.max(...gpus));
  }
  if (temps.length) summary.peakGpuTempC = Math.round(Math.max(...temps));
  if (privs.length) summary.peakPrivateMiB = Math.round(Math.max(...privs));
  if (wss.length) summary.peakWorkingSetMiB = Math.round(Math.max(...wss));
  if (ramFrees.length) summary.minRamFreeMiB = Math.round(Math.min(...ramFrees));
  if (commitFrees.length) summary.minCommitFreeMiB = Math.round(Math.min(...commitFrees));
  if (powers.length) summary.peakGpuPowerW = round(Math.max(...powers), 1);

  return { summary, series: downsample(series, 64) };
}

function parseLog(logPath) {
  const text = fs.readFileSync(logPath, "utf8");
  const lines = text.split(/\r?\n/);

  const allSamples = [];
  const worldSamples = [];
  let pendingFt = null;
  let firstTs = null;
  let lastTs = null;
  let dlssMode = null;
  let dlssOn = null;
  let fgOn = null;
  let resolution = null;
  let outOfVram = 0;
  let memPressure = 0;

  for (const line of lines) {
    if (line.includes("out of VRAM")) outOfVram++;
    if (line.includes("host memory pressure:")) memPressure++;

    if (!resolution) {
      const rm = RE_PRESENT_RES.exec(line);
      if (rm) resolution = `${rm[1]}x${rm[2]}`;
    }

    if (dlssOn === null) {
      const sm = RE_STREAMLINE.exec(line);
      if (sm) {
        dlssOn = sm[1] === "true";
        fgOn = sm[2] === "true";
        dlssMode = sm[3];
      }
    }
    if (dlssMode === null && line.includes("upscaling")) {
      const um = RE_UPSCALING.exec(line);
      if (um) {
        const txt = um[1].toLowerCase();
        if (txt.includes("dlss on")) dlssOn = true;
        else if (txt.includes("dlss off")) dlssOn = false;
        if (txt.includes("frame generation on")) fgOn = true;
        else if (txt.includes("frame generation off")) fgOn = false;
        for (const mode of ["quality", "balanced", "performance", "ultra"]) {
          if (txt.includes(mode)) {
            dlssMode = mode;
            break;
          }
        }
      }
    }

    const ftm = RE_FRAME_TIMES.exec(line);
    if (ftm) {
      const g = ftm.groups;
      pendingFt = {
        frames: Number(g.frames),
        med: Number(g.med),
        p95: Number(g.p95),
        p99: Number(g.p99),
        longest: Number(g.longest),
        over50: Number(g.over50),
        over100: Number(g.over100),
      };
      continue;
    }

    if (line.includes("draws/frame") && line.includes("fps,")) {
      const m = RE_FPS.exec(line) || RE_FPS_SIMPLE.exec(line);
      if (m) {
        const g = m.groups;
        const tsMs = g.ts ? Date.parse(g.ts) : Number.NaN;
        if (Number.isFinite(tsMs)) {
          if (firstTs === null) firstTs = tsMs;
          lastTs = tsMs;
        }
        const t = Number.isFinite(tsMs) && firstTs !== null ? round((tsMs - firstTs) / 1000, 1) : allSamples.length * 5;
        const sample = {
          t,
          fps: Number(g.fps),
          ms: Number(g.ms),
          prep: g.prep !== undefined ? Number(g.prep) : null,
          copies: g.copies !== undefined ? Number(g.copies) : null,
          tex: g.tex !== undefined ? Number(g.tex) : null,
          gpu: g.gpu !== undefined ? Number(g.gpu) : null,
          cb: g.cb !== undefined ? Number(g.cb) : null,
          draws: Number(g.draws),
          dropped: g.dropped !== undefined ? Number(g.dropped) : null,
          ft: pendingFt,
        };
        pendingFt = null;
        allSamples.push(sample);
        if (sample.draws >= 500) worldSamples.push(sample);
      }
    }
  }

  const result = {
    totalSamples: allSamples.length,
    inGameSamples: worldSamples.length,
    durationSec: firstTs !== null && lastTs !== null ? round((lastTs - firstTs) / 1000, 1) : allSamples.length * 5,
    dlss: dlssOn ? dlssMode || "on" : dlssOn === false ? "off" : null,
    frameGen: fgOn,
    resolution,
    outOfVram,
    memPressure,
  };

  if (worldSamples.length) {
    const fpsSorted = worldSamples.map((s) => s.fps).sort((a, b) => a - b);
    const msSorted = worldSamples.map((s) => s.ms).sort((a, b) => a - b);
    result.avgFps = round(mean(fpsSorted), 2);
    result.medianFps = round(median(fpsSorted), 2);
    result.p10Fps = round(percentile(fpsSorted, 0.1), 2);
    result.peakFps = round(fpsSorted[fpsSorted.length - 1], 2);
    result.minFps = round(fpsSorted[0], 2);
    result.avgMs = round(mean(msSorted), 1);
    result.p90Ms = round(percentile(msSorted, 0.9), 1);
    result.worstMs = round(msSorted[msSorted.length - 1], 1);
    result.avgDraws = Math.round(mean(worldSamples.map((s) => s.draws)));

    const avgField = (field) => {
      const vals = worldSamples.map((s) => s[field]).filter((v) => v !== null);
      return vals.length ? round(mean(vals), 1) : null;
    };
    const prep = avgField("prep");
    const copies = avgField("copies");
    const tex = avgField("tex");
    const gpu = avgField("gpu");
    const cb = avgField("cb");
    const dropped = avgField("dropped");
    if (prep !== null) result.avgPrepMs = prep;
    if (copies !== null) result.avgCopiesMs = copies;
    if (tex !== null) result.avgTexMs = tex;
    if (gpu !== null) result.avgGpuMs = gpu;
    if (cb !== null) result.avgCopyBackMs = cb;
    if (dropped !== null) result.avgDropped = dropped;

    const fts = worldSamples.map((s) => s.ft).filter(Boolean);
    if (fts.length) {
      result.presentedFrames = fts.reduce((a, x) => a + x.frames, 0);
      result.over50Frames = fts.reduce((a, x) => a + x.over50, 0);
      result.over100Frames = fts.reduce((a, x) => a + x.over100, 0);
      result.longestFrameMs = round(Math.max(...fts.map((x) => x.longest)), 1);
      result.medianFrameMs = round(median(fts.map((x) => x.med).sort((a, b) => a - b)), 1);
      result.p95FrameMs = round(median(fts.map((x) => x.p95).sort((a, b) => a - b)), 1);
      result.p99FrameMs = round(median(fts.map((x) => x.p99).sort((a, b) => a - b)), 1);
    }
  }

  result.series = downsample(
    allSamples.map((s) => {
      const pt = { t: s.t, fps: s.fps, ms: s.ms, draws: s.draws, w: s.draws >= 500 ? 1 : 0 };
      if (s.prep !== null) pt.prep = s.prep;
      if (s.gpu !== null) pt.gpu = s.gpu;
      if (s.cb !== null) pt.cb = s.cb;
      return pt;
    }),
    72,
  );
  return result;
}

function sanitizeSwitch(k, v) {
  if (/GAME_DIR|DATA_DIR|CACHE_DIR|CAPTURE|LOG|KEYS/i.test(k)) return null;
  const s = String(v);
  if (!s || /[A-Za-z]:\\|Users\\/i.test(s)) return null;
  return s;
}

function parseSwitches(runDir) {
  const switches = {};
  const ov = path.join(runDir, "overrides.json");
  if (fs.existsSync(ov)) {
    try {
      const data = JSON.parse(fs.readFileSync(ov, "utf8"));
      if (data && typeof data === "object") {
        for (const [k, v] of Object.entries(data)) {
          const clean = sanitizeSwitch(k, v);
          if (clean !== null) switches[k] = clean;
        }
      }
    } catch {}
  }
  const rb = path.join(runDir, "run-bench.ps1");
  if (fs.existsSync(rb)) {
    try {
      const txt = fs.readFileSync(rb, "utf8");
      for (const m of txt.matchAll(/^\s*(VICTORY_[A-Z0-9_]+)\s*=\s*'([^']*)'/gm)) {
        const [, k, v] = m;
        const clean = sanitizeSwitch(k, v);
        if (clean !== null) switches[k] = clean;
      }
    } catch {}
  }
  return switches;
}

function gitInfo(repoDir) {
  if (!fs.existsSync(path.join(repoDir, ".git"))) return null;
  try {
    const out = execFileSync("git", ["-C", repoDir, "log", "-1", "--format=%h|%cI|%s"], { encoding: "utf8" }).trim();
    const branch = execFileSync("git", ["-C", repoDir, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).trim();
    const [commit, date, subject] = out.split("|");
    return { name: path.basename(repoDir), branch, commit, date, subject };
  } catch {
    return null;
  }
}

const runs = [];
const benchTimestamps = [];

if (fs.existsSync(VICTORY_HOME)) {
  const entries = fs.readdirSync(VICTORY_HOME, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory() || !ent.name.startsWith("bench-")) continue;
    const runDir = path.join(VICTORY_HOME, ent.name);
    const logPath = path.join(runDir, "game.log");
    if (!fs.existsSync(logPath)) continue;

    const parsedTs = parseTsFromName(ent.name);
    const tsIso = parsedTs ? parsedTs.iso : new Date(fs.statSync(runDir).mtimeMs).toISOString().slice(0, 19);
    if (parsedTs) benchTimestamps.push(parsedTs.ms);

    const label = cleanLabel(ent.name);
    const parsed = parseLog(logPath);
    const { summary: resources, series: resourceSeries } = parseResourcesCsv(path.join(runDir, "resources.csv"));
    const switches = parseSwitches(runDir);

    runs.push({
      id: ent.name,
      label,
      category: classifyRun(label, "bench"),
      source: "bench",
      timestamp: tsIso,
      ...parsed,
      resources,
      resourceSeries,
      switches,
    });
  }

  const logsDir = path.join(VICTORY_HOME, "logs");
  if (fs.existsSync(logsDir)) {
    for (const file of fs.readdirSync(logsDir)) {
      if (!file.startsWith("victory-nvidia-") || !file.endsWith(".log")) continue;
      const stem = file.replace(/\.log$/, "");
      const parsedTs = parseTsFromName(stem);
      if (!parsedTs) continue;
      if (benchTimestamps.some((bt) => Math.abs(parsedTs.ms - bt) <= 10_000)) continue;
      const parsed = parseLog(path.join(logsDir, file));
      if (parsed.inGameSamples < 3) continue;
      const dtLabel = `${stem.slice(-11, -7)}-${stem.slice(-6, -2)}`;
      runs.push({
        id: stem,
        label: `live-session-${dtLabel}`,
        category: "live",
        source: "play-log",
        timestamp: parsedTs.iso,
        ...parsed,
        resources: {},
        resourceSeries: [],
        switches: {},
      });
    }
  }
}

runs.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

const worldRuns = runs.filter((r) => r.inGameSamples > 0 && r.avgFps);
const bestAvg = worldRuns.reduce((best, r) => (!best || r.avgFps > best.avgFps ? r : best), null);
const bestPeak = worldRuns.reduce((best, r) => (!best || r.peakFps > best.peakFps ? r : best), null);
const firstWorld = worldRuns[0] || null;
const latestWorld = worldRuns[worldRuns.length - 1] || null;

const repos = [
  path.join(CODE_ROOT, "mandy"),
  path.join(CODE_ROOT, "VIctory-NVIDIA"),
  path.join(CODE_ROOT, "BS", "VIctory-7900XTX"),
  path.join(CODE_ROOT, "VIctory-LITE"),
  path.join(CODE_ROOT, "VIctory"),
]
  .map(gitInfo)
  .filter(Boolean);

const payload = {
  generatedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  hardware: {
    gpu: "NVIDIA GeForce RTX 4050 Laptop GPU",
    vramGiB: 6,
    vramBudgetMiB: 5152,
    sharedBudgetMiB: 7355,
    driver: "621.40",
    cpu: "13th Gen Intel Core i5-13420H",
    ramGiB: 16,
    os: "Windows 11 (Build 26300)",
    profile: "Xbox Series S (1.0.2.1)",
  },
  targets: [
    { name: "Playable Floor", fps: 10, budgetMs: 100.0 },
    { name: "Smooth Target", fps: 20, budgetMs: 50.0 },
    { name: "Console Lock", fps: 30, budgetMs: 33.3 },
  ],
  summary: {
    totalRuns: runs.length,
    inGameRuns: worldRuns.length,
    totalInGameSamples: worldRuns.reduce((a, r) => a + r.inGameSamples, 0),
    totalPresentedFrames: worldRuns.reduce((a, r) => a + (r.presentedFrames || 0), 0),
    baselineAvgFps: firstWorld ? firstWorld.avgFps : null,
    baselineRunId: firstWorld ? firstWorld.id : null,
    bestAvgFps: bestAvg ? bestAvg.avgFps : null,
    bestAvgRunId: bestAvg ? bestAvg.id : null,
    bestAvgLabel: bestAvg ? bestAvg.label : null,
    bestPeakFps: bestPeak ? bestPeak.peakFps : null,
    bestPeakRunId: bestPeak ? bestPeak.id : null,
    latestAvgFps: latestWorld ? latestWorld.avgFps : null,
    latestRunId: latestWorld ? latestWorld.id : null,
  },
  milestones: [
    {
      date: "2026-11-26",
      title: "Initial RTX 4050 Audit & Baseline",
      status: "done",
      fps: "2.1–3.6 FPS",
      detail:
        "Identified 255 ms/frame submission prep bottleneck, 98.5% redundant write-watch checks, and 18–21 GiB private commit pressure on 16 GB RAM.",
    },
    {
      date: "2026-11-26",
      title: "720p & Tuned Render Passes",
      status: "done",
      fps: "7–13 FPS",
      detail:
        "Tuned worker threads, DirectStorage I/O, compact ordered passes, watch/relay indexing, and 720p render experiments.",
    },
    {
      date: "2026-11-28",
      title: "VIctory-NVIDIA + DLSS & Streamline",
      status: "done",
      fps: bestAvg ? `${bestAvg.avgFps} avg / ${bestPeak.peakFps} peak` : "14–25+ FPS",
      detail:
        "Enabled Streamline 2.14.16 DLSS Super Resolution (Quality / Balanced) and RTX 4050 memory & watch-range optimizations.",
    },
    {
      date: "2026-11-28",
      title: "6 GB VRAM & 16 GB RAM Stability",
      status: "done",
      fps: "Zero OOM crashes",
      detail:
        "Benchmarked file-backed memory, deferred pages, soft views, lazy lists, and staging reuse to survive world transitions cleanly.",
    },
    {
      date: "2026-11-29",
      title: "Shipped RTX 4050 Preset & Harness",
      status: "done",
      fps: "Play-RTX4050-Optimized",
      detail:
        "Committed dedicated RTX 4050 launcher, watch-range allocation reduction, and automated headless desktop benchmark runner.",
    },
    {
      date: "2026-12-02",
      title: "Mandy Upstream Sync & 30 FPS Push",
      status: "active",
      fps: "Target: 30 FPS",
      detail:
        "Synced ProjectLeonida/mandy main. Tracking sustained 20–30 FPS warm gameplay with tight p95/p99 frame pacing.",
    },
  ],
  bottlenecks: [
    {
      area: "Submission Preparation",
      severity: "high",
      metric: "255 ms baseline → reduced via watch-range & pool tuning",
      note: "Descriptor sync, write-watch scans, CPU snapshots, and upload/residency work on the submitting thread.",
    },
    {
      area: "6 GB VRAM & 16 GB RAM Ceiling",
      severity: "high",
      metric: "5,152 MiB local budget / 7,355 MiB shared",
      note: "World transitions push private commit toward pagefile limit; levels-on-demand and staging reuse keep sessions alive.",
    },
    {
      area: "Copy-Back & Relay Latency",
      severity: "medium",
      metric: "VICTORY_RELAY=1 async copy-back thread",
      note: "Shader-written memory readbacks run beside submission; stalls still spike p95/p99 on heavy world frames.",
    },
    {
      area: "Wave32 Compute Shaders",
      severity: "medium",
      metric: "RTX 4050 (32-wide subgroups) vs Xbox Series (wave64)",
      note: "Requires wave-wide emulation or targeted hash retries for compute pipelines that assume 64-lane waves.",
    },
  ],
  repos,
  runs,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(payload), "utf8");
const kb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
console.log(`Wrote ${OUT_PATH} (${kb} KB)`);
console.log(`Runs: ${runs.length} total, ${worldRuns.length} with in-game 3D samples`);
if (firstWorld) console.log(`First in-game: ${firstWorld.avgFps} avg FPS (${firstWorld.label})`);
if (bestAvg) console.log(`Best avg FPS:  ${bestAvg.avgFps} avg / ${bestAvg.medianFps} med (${bestAvg.label})`);
if (bestPeak) console.log(`Best peak FPS: ${bestPeak.peakFps} peak (${bestPeak.label})`);
if (latestWorld) console.log(`Latest run:    ${latestWorld.avgFps} avg FPS (${latestWorld.label})`);
