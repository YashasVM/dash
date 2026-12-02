(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const fmt = (n, d = 1) => (n === null || n === undefined || Number.isNaN(n) ? "—" : Number(n).toFixed(d));
  const fmtInt = (n) => (n === null || n === undefined || Number.isNaN(n) ? "—" : Math.round(Number(n)).toLocaleString());
  const fmtDate = (iso) => {
    if (!iso) return "—";
    const [d, t] = iso.split("T");
    return `${d.slice(5)} ${t ? t.slice(0, 5) : ""}`;
  };

  let DATA = null;
  let progMetric = "fps";
  let selectedRunId = null;
  let compareRunId = "";
  let filterCat = "ingame";
  let searchQuery = "";
  let sortKey = "timestamp";
  let sortDir = -1; // desc

  let progHitPoints = [];
  let timelineHitPoints = [];

  function setupCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(80, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function renderHeaderAndKpis() {
    const { hardware, summary, generatedAt, targets } = DATA;
    $("#synced-at").textContent = `synced ${generatedAt.replace("T", " ").replace("Z", " UTC")}`;

    if (summary.baselineAvgFps && summary.bestAvgFps) {
      const mult = summary.bestAvgFps / summary.baselineAvgFps;
      $("#gain-mult").textContent = `${mult.toFixed(1)}× (${summary.baselineAvgFps.toFixed(2)} → ${summary.bestAvgFps.toFixed(2)} FPS)`;
    }

    const hwItems = [
      ["GPU", `${hardware.gpu} (${hardware.vramGiB} GB)`],
      ["Driver", hardware.driver],
      ["CPU", hardware.cpu],
      ["RAM", `${hardware.ramGiB} GB`],
      ["VRAM Budget", `${hardware.vramBudgetMiB.toLocaleString()} MiB`],
      ["Profile", hardware.profile],
    ];
    $("#hw-strip").innerHTML = hwItems
      .map(([k, v]) => `<div class="hw-chip"><span>${esc(k)}</span>${esc(v)}</div>`)
      .join("");

    const peakFgNote = summary.bestPeakFps ? `~${Math.round(summary.bestPeakFps * 2)} w/ 2× FG` : "";
    const kpis = [
      {
        k: "Best In-Game Avg",
        v: summary.bestAvgFps ? `${summary.bestAvgFps.toFixed(2)}` : "—",
        unit: "FPS",
        sub: summary.bestAvgLabel || "—",
      },
      {
        k: "Peak Rendered FPS",
        v: summary.bestPeakFps ? `${summary.bestPeakFps.toFixed(1)}` : "—",
        unit: peakFgNote,
        sub: `Baseline started at ${fmt(summary.baselineAvgFps, 2)} FPS`,
      },
      {
        k: "Runs Tracked",
        v: `${summary.totalRuns}`,
        unit: `${summary.inGameRuns} 3D world`,
        sub: `${fmtInt(summary.totalInGameSamples)} in-game windows`,
      },
      {
        k: "Presented Frames",
        v: fmtInt(summary.totalPresentedFrames),
        unit: "logged",
        sub: `Latest avg: ${fmt(summary.latestAvgFps, 2)} FPS`,
      },
    ];
    $("#kpi-grid").innerHTML = kpis
      .map(
        (c) => `
      <div class="kpi">
        <div class="kpi-k">${esc(c.k)}</div>
        <div class="kpi-v">${esc(c.v)}<small>${esc(c.unit)}</small></div>
        <div class="kpi-sub">${esc(c.sub)}</div>
      </div>`
      )
      .join("");

    const targetFps = (DATA.target && DATA.target.fps) || 30;
    const targetMs = (DATA.target && DATA.target.budgetMs) || 33.3;
    const bestAvg = summary.bestAvgFps || 0;
    const bestPeak = summary.bestPeakFps || 0;
    const bestRun = DATA.runs.find((r) => r.id === summary.bestAvgRunId);
    const bestMs = bestRun && bestRun.avgMs ? bestRun.avgMs : bestAvg > 0 ? 1000 / bestAvg : 0;

    const avgPct = Math.min(100, Math.round((bestAvg / targetFps) * 100));
    const peakPct = Math.min(100, Math.round((bestPeak / targetFps) * 100));
    const budgetPct = bestMs > 0 ? Math.min(100, Math.round((targetMs / bestMs) * 100)) : 0;
    const avgGap = Math.max(0, targetFps - bestAvg);
    const peakGap = Math.max(0, targetFps - bestPeak);
    const msToCut = Math.max(0, bestMs - targetMs);
    const speedup = bestAvg > 0 ? targetFps / bestAvg : 0;

    const cards = [
      {
        name: "Avg FPS vs 30 FPS",
        meta: `${bestAvg.toFixed(2)} / ${targetFps} FPS`,
        pct: avgPct,
        hit: bestAvg >= targetFps,
        left: bestAvg >= targetFps ? "TARGET REACHED" : `${avgPct}% · need +${avgGap.toFixed(1)} FPS`,
        right: bestAvg >= targetFps ? "1.00×" : `${speedup.toFixed(2)}× needed`,
      },
      {
        name: "Peak FPS vs 30 FPS",
        meta: `${bestPeak.toFixed(1)} / ${targetFps} FPS`,
        pct: peakPct,
        hit: bestPeak >= targetFps,
        left: bestPeak >= targetFps ? "TARGET REACHED" : `${peakPct}% · need +${peakGap.toFixed(1)} FPS`,
        right: bestPeak > 0 ? `~${Math.round(bestPeak * 2)} FPS w/ 2× FG` : "—",
      },
      {
        name: "Frame Budget vs 33.3 ms",
        meta: `${bestMs ? bestMs.toFixed(1) : "—"} ms → ${targetMs} ms`,
        pct: budgetPct,
        hit: bestMs > 0 && bestMs <= targetMs,
        left: bestMs > 0 && bestMs <= targetMs ? "WITHIN BUDGET" : `cut ${msToCut.toFixed(1)} ms/frame`,
        right: `${budgetPct}% efficiency`,
      },
    ];

    $("#targets-grid").innerHTML = cards
      .map(
        (c) => `
        <div class="target-box">
          <div class="target-top">
            <span class="target-name">${esc(c.name)}</span>
            <span class="target-meta">${esc(c.meta)}</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill ${c.hit ? "hit" : ""}" style="width:${c.pct}%"></div>
          </div>
          <div class="target-foot">
            <span class="${c.hit ? "hit-txt" : ""}">${esc(c.left)}</span>
            <span>${esc(c.right)}</span>
          </div>
        </div>`
      )
      .join("");
  }

  function renderProgressionChart() {
    const canvas = $("#progression-canvas");
    const { ctx, w, h } = setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const worldRuns = DATA.runs.filter((r) => r.inGameSamples > 0 && r.avgFps);
    const points =
      progMetric === "vram"
        ? worldRuns.filter((r) => r.resources && r.resources.peakVramMiB)
        : worldRuns;

    const pad = { top: 22, right: 20, bottom: 34, left: 52 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    if (!points.length) {
      ctx.fillStyle = "#857f77";
      ctx.font = '13px "Geist Mono", monospace';
      ctx.fillText("No telemetry points for this metric yet.", pad.left, h / 2);
      return;
    }

    let maxY = 32;
    if (progMetric === "fps") {
      maxY = Math.max(32, Math.ceil(Math.max(...points.map((r) => r.peakFps || r.avgFps)) / 5) * 5 + 2);
    } else if (progMetric === "ms") {
      maxY = Math.max(200, Math.ceil(Math.max(...points.map((r) => r.p90Ms || r.avgMs || 100)) / 50) * 50);
    } else {
      maxY = Math.max(6000, Math.ceil(Math.max(...points.map((r) => r.resources.peakVramMiB || 5152)) / 1000) * 1000);
    }

    const xOf = (i) => pad.left + (points.length === 1 ? cw / 2 : (i / (points.length - 1)) * cw);
    const yOf = (val) => pad.top + ch - Math.min(1, Math.max(0, val / maxY)) * ch;

    // Horizontal grid
    ctx.strokeStyle = "rgba(242, 241, 236, 0.07)";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#757069";
    ctx.font = '11px "Geist Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const val = (maxY / ticks) * i;
      const y = yOf(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      const label = progMetric === "vram" ? `${(val / 1024).toFixed(1)}G` : `${Math.round(val)}`;
      ctx.fillText(label, pad.left - 8, y);
    }

    // Reference target line (30 FPS / 33.3 ms)
    if (progMetric === "fps") {
      const y = yOf(30);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(70, 201, 125, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = "rgba(70, 201, 125, 0.9)";
      ctx.textAlign = "right";
      ctx.fillText("30 FPS target (33.3 ms)", w - pad.right - 4, y - 9);
      ctx.restore();
    } else if (progMetric === "ms") {
      const y = yOf(33.3);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(70, 201, 125, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = "rgba(70, 201, 125, 0.9)";
      ctx.textAlign = "right";
      ctx.fillText("33.3 ms target (30 FPS)", w - pad.right - 4, y - 9);
      ctx.restore();
    } else if (progMetric === "vram") {
      const y = yOf(DATA.hardware.vramBudgetMiB);
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = "rgba(239, 90, 90, 0.55)";
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillStyle = "rgba(239, 90, 90, 0.8)";
      ctx.textAlign = "right";
      ctx.fillText("5,152 MiB VRAM Budget", w - pad.right - 4, y - 8);
      ctx.restore();
    }

    const drawSeries = (getter, color, width = 2, fillGrad = false) => {
      ctx.save();
      ctx.beginPath();
      points.forEach((r, i) => {
        const x = xOf(i);
        const y = yOf(getter(r));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = "round";
      ctx.stroke();

      if (fillGrad) {
        ctx.lineTo(xOf(points.length - 1), pad.top + ch);
        ctx.lineTo(xOf(0), pad.top + ch);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + ch);
        grad.addColorStop(0, "rgba(239, 90, 0, 0.25)");
        grad.addColorStop(1, "rgba(239, 90, 0, 0.0)");
        ctx.fillStyle = grad;
        ctx.fill();
      }
      ctx.restore();
    };

    if (progMetric === "fps") {
      drawSeries((r) => r.peakFps || r.avgFps, "rgba(88, 196, 220, 0.65)", 1.5, false);
      drawSeries((r) => r.avgFps, "#ef5a00", 2.4, true);
    } else if (progMetric === "ms") {
      drawSeries((r) => r.p90Ms || r.avgMs, "rgba(239, 90, 90, 0.55)", 1.5, false);
      drawSeries((r) => r.avgMs, "#f2b34b", 2.4, true);
    } else {
      drawSeries((r) => r.resources.peakVramMiB || 0, "#58c4dc", 2.2, true);
    }

    // Points + hit targets
    progHitPoints = [];
    points.forEach((r, i) => {
      const x = xOf(i);
      const primary =
        progMetric === "fps"
          ? r.avgFps
          : progMetric === "ms"
            ? r.avgMs
            : r.resources.peakVramMiB || 0;
      const y = yOf(primary);
      const isSelected = r.id === selectedRunId;

      ctx.beginPath();
      ctx.arc(x, y, isSelected ? 5.5 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? "#ffffff" : progMetric === "vram" ? "#58c4dc" : "#ff8a3d";
      ctx.fill();
      if (isSelected) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ef5a00";
        ctx.stroke();
      }
      progHitPoints.push({ x, y, run: r });
    });

    // X-axis labels (first, mid, last)
    ctx.fillStyle = "#757069";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const idxs = [0, Math.floor((points.length - 1) / 2), points.length - 1];
    new Set(idxs).forEach((i) => {
      const r = points[i];
      ctx.fillText(fmtDate(r.timestamp), xOf(i), h - pad.bottom + 10);
    });

    const legend =
      progMetric === "fps"
        ? [
            ["#ef5a00", "Avg In-Game FPS"],
            ["#58c4dc", "Peak In-Game FPS"],
          ]
        : progMetric === "ms"
          ? [
              ["#f2b34b", "Avg Frame Time (ms)"],
              ["#ef5a5a", "p90 Frame Time (ms)"],
            ]
          : [["#58c4dc", "Peak GPU VRAM (MiB)"]];
    $("#progression-legend").innerHTML = legend
      .map(([c, t]) => `<span class="leg-item"><i class="leg-swatch" style="background:${c}"></i>${esc(t)}</span>`)
      .join("");
  }

  function renderInspector() {
    const run = DATA.runs.find((r) => r.id === selectedRunId) || DATA.runs[DATA.runs.length - 1];
    if (!run) return;
    selectedRunId = run.id;

    $("#select-run-a").value = run.id;
    const dlssStr = run.dlss ? `DLSS ${run.dlss}` : "Native / Default";
    const fgStr = run.frameGen ? " · FG 2× ON" : "";
    const resStr = run.resolution ? ` · ${run.resolution}` : "";
    $("#inspector-subtitle").textContent = `${run.label} · ${fmtDate(run.timestamp)} · ${dlssStr}${fgStr}${resStr}`;

    // Compare strip
    const runB = compareRunId ? DATA.runs.find((r) => r.id === compareRunId) : null;
    const cmpEl = $("#compare-strip");
    if (runB && runB.id !== run.id) {
      cmpEl.hidden = false;
      const deltaCell = (label, a, b, unit, higherBetter = true) => {
        if (a == null || b == null) {
          return `<div class="cmp-cell"><span class="cmp-k">${esc(label)}</span><span class="cmp-v">—</span></div>`;
        }
        const diff = a - b;
        const pct = b !== 0 ? (diff / b) * 100 : 0;
        const good = higherBetter ? diff >= 0 : diff <= 0;
        const sign = diff >= 0 ? "+" : "";
        return `
          <div class="cmp-cell">
            <span class="cmp-k">${esc(label)}</span>
            <span class="cmp-v ${good ? "delta-pos" : "delta-neg"}">${sign}${diff.toFixed(1)} ${esc(unit)} (${sign}${pct.toFixed(0)}%)</span>
          </div>`;
      };
      cmpEl.innerHTML = [
        deltaCell("Avg FPS (A vs B)", run.avgFps, runB.avgFps, "FPS", true),
        deltaCell("Peak FPS (A vs B)", run.peakFps, runB.peakFps, "FPS", true),
        deltaCell("Avg Frame Time", run.avgMs, runB.avgMs, "ms", false),
        deltaCell("Submit Prep", run.avgPrepMs, runB.avgPrepMs, "ms", false),
      ].join("");
    } else {
      cmpEl.hidden = true;
    }

    const metrics = [
      ["Avg FPS", run.avgFps ? `${run.avgFps.toFixed(2)}` : "—"],
      ["Median / p10", run.medianFps ? `${run.medianFps.toFixed(1)} / ${fmt(run.p10Fps, 1)}` : "—"],
      ["Peak FPS", run.peakFps ? `${run.peakFps.toFixed(1)}` : "—"],
      ["p95 / p99 ms", run.p95FrameMs ? `${run.p95FrameMs} / ${run.p99FrameMs}` : fmt(run.p90Ms, 1)],
      ["Avg Draws", fmtInt(run.avgDraws)],
      ["Peak VRAM", run.resources?.peakVramMiB ? `${run.resources.peakVramMiB} MiB` : "—"],
    ];
    $("#inspector-metrics").innerHTML = metrics
      .map(([k, v]) => `<div class="m-box"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join("");

    renderTimelineChart(run);
    renderBreakdown(run);
    renderResourceChart(run);

    const swEntries = Object.entries(run.switches || {});
    const swBlock = $("#switches-block");
    if (swEntries.length) {
      swBlock.hidden = false;
      $("#switches-count").textContent = `${swEntries.length} flags`;
      $("#switch-pills").innerHTML = swEntries
        .map(([k, v]) => `<span class="sw-pill">${esc(k)}=<b>${esc(v)}</b></span>`)
        .join("");
    } else {
      swBlock.hidden = true;
    }
  }

  function renderTimelineChart(run) {
    const canvas = $("#timeline-canvas");
    const { ctx, w, h } = setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const pts = run.series || [];
    $("#timeline-meta").textContent = `${run.inGameSamples} in-game / ${run.totalSamples} total samples · ${fmt(run.durationSec, 0)}s`;

    const pad = { top: 16, right: 16, bottom: 26, left: 40 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    if (!pts.length) {
      ctx.fillStyle = "#857f77";
      ctx.font = '12px "Geist Mono", monospace';
      ctx.fillText("No timeline samples captured.", pad.left, h / 2);
      timelineHitPoints = [];
      return;
    }

    const maxT = Math.max(1, pts[pts.length - 1].t || 1);
    const maxFps = Math.max(32, Math.ceil(Math.max(...pts.map((p) => p.fps)) / 5) * 5);
    const maxDraws = Math.max(1000, Math.max(...pts.map((p) => p.draws || 0)));

    const xOf = (t) => pad.left + (t / maxT) * cw;
    const yFps = (v) => pad.top + ch - Math.min(1, v / maxFps) * ch;
    const yDraws = (v) => pad.top + ch - Math.min(1, v / maxDraws) * ch;

    // Shade 3D world intervals
    pts.forEach((p, i) => {
      if (!p.w) return;
      const x0 = xOf(p.t);
      const x1 = i + 1 < pts.length ? xOf(pts[i + 1].t) : pad.left + cw;
      ctx.fillStyle = "rgba(239, 90, 0, 0.08)";
      ctx.fillRect(x0, pad.top, Math.max(2, x1 - x0), ch);
    });

    // Grid
    ctx.strokeStyle = "rgba(242, 241, 236, 0.07)";
    ctx.fillStyle = "#757069";
    ctx.font = '10.5px "Geist Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 3; i++) {
      const val = (maxFps / 3) * i;
      const y = yFps(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(w - pad.right, y);
      ctx.stroke();
      ctx.fillText(Math.round(val), pad.left - 6, y);
    }

    // 30 FPS target line
    const y30 = yFps(30);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(70, 201, 125, 0.55)";
    ctx.beginPath();
    ctx.moveTo(pad.left, y30);
    ctx.lineTo(w - pad.right, y30);
    ctx.stroke();
    ctx.fillStyle = "rgba(70, 201, 125, 0.85)";
    ctx.textAlign = "right";
    ctx.fillText("30 FPS", w - pad.right - 4, y30 - 7);
    ctx.restore();

    // Draws line (subtle cyan)
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yDraws(p.draws || 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "rgba(88, 196, 220, 0.45)";
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // FPS line (orange)
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yFps(p.fps);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#ef5a00";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    timelineHitPoints = pts.map((p) => ({ x: xOf(p.t), y: yFps(p.fps), pt: p }));

    ctx.fillStyle = "#757069";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("0s", pad.left, h - pad.bottom + 8);
    ctx.fillText(`${Math.round(maxT / 2)}s`, pad.left + cw / 2, h - pad.bottom + 8);
    ctx.fillText(`${Math.round(maxT)}s`, pad.left + cw, h - pad.bottom + 8);
  }

  function renderBreakdown(run) {
    const body = $("#breakdown-body");
    const prep = run.avgPrepMs || 0;
    const gpu = run.avgGpuMs || 0;
    const cb = run.avgCopyBackMs || 0;
    const total = prep + gpu + cb;
    $("#breakdown-meta").textContent = run.avgMs ? `${run.avgMs} ms/frame avg` : "—";

    if (!total) {
      body.innerHTML = `<div class="mono-dim">No per-stage breakdown in this run.</div>`;
      return;
    }

    const pPrep = Math.round((prep / total) * 100);
    const pGpu = Math.round((gpu / total) * 100);
    const pCb = Math.max(0, 100 - pPrep - pGpu);

    body.innerHTML = `
      <div class="stacked-bar" title="Prep ${pPrep}% · GPU ${pGpu}% · Copy-back ${pCb}%">
        <div class="sb-seg" style="width:${pPrep}%;background:#ef5a00"></div>
        <div class="sb-seg" style="width:${pGpu}%;background:#46c97d"></div>
        <div class="sb-seg" style="width:${pCb}%;background:#58c4dc"></div>
      </div>
      <div class="breakdown-rows">
        <div class="bd-row"><span class="bd-label"><i class="bd-dot" style="background:#ef5a00"></i>Preparing</span><span>${prep.toFixed(1)} ms (${pPrep}%)</span></div>
        <div class="bd-row"><span class="bd-label"><i class="bd-dot" style="background:#46c97d"></i>On GPU</span><span>${gpu.toFixed(1)} ms (${pGpu}%)</span></div>
        <div class="bd-row"><span class="bd-label"><i class="bd-dot" style="background:#58c4dc"></i>Copy-Back</span><span>${cb.toFixed(1)} ms (${pCb}%)</span></div>
        <div class="bd-row"><span class="bd-label"><i class="bd-dot" style="background:#f2b34b"></i>Copies / Tex</span><span>${fmt(run.avgCopiesMs, 1)} / ${fmt(run.avgTexMs, 1)} ms</span></div>
      </div>`;
  }

  function renderResourceChart(run) {
    const canvas = $("#resource-canvas");
    const { ctx, w, h } = setupCanvas(canvas);
    ctx.clearRect(0, 0, w, h);

    const pts = run.resourceSeries || [];
    const res = run.resources || {};
    $("#resource-meta").textContent = res.peakVramMiB
      ? `Peak ${res.peakVramMiB} MiB · GPU ${fmt(res.avgGpuPct, 0)}% · ${res.peakGpuTempC ?? "—"}°C`
      : "No resources.csv (live play log)";

    const pad = { top: 10, right: 12, bottom: 20, left: 42 };
    const cw = w - pad.left - pad.right;
    const ch = h - pad.top - pad.bottom;

    if (!pts.length) {
      ctx.fillStyle = "#757069";
      ctx.font = '11.5px "Geist Mono", monospace';
      ctx.fillText("Hardware CSV only recorded during bench-* runs.", pad.left, h / 2);
      return;
    }

    const maxT = Math.max(1, pts[pts.length - 1].t || 1);
    const maxVram = Math.max(6144, ...pts.map((p) => p.vram || 0));
    const xOf = (t) => pad.left + (t / maxT) * cw;
    const yVram = (v) => pad.top + ch - Math.min(1, v / maxVram) * ch;
    const yGpu = (v) => pad.top + ch - Math.min(1, v / 100) * ch;

    // 5152 MiB budget line
    const by = yVram(DATA.hardware.vramBudgetMiB);
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = "rgba(239, 90, 90, 0.5)";
    ctx.beginPath();
    ctx.moveTo(pad.left, by);
    ctx.lineTo(w - pad.right, by);
    ctx.stroke();
    ctx.restore();

    // GPU % line
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yGpu(p.gpu || 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "rgba(70, 201, 125, 0.6)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // VRAM line
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yVram(p.vram || 0);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#58c4dc";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#757069";
    ctx.font = '10px "Geist Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText("6G", pad.left - 6, yVram(6144));
    ctx.fillText("0", pad.left - 6, pad.top + ch);
  }

  function renderTable() {
    const q = searchQuery.trim().toLowerCase();
    let list = DATA.runs.filter((r) => {
      if (filterCat === "ingame" && !(r.inGameSamples > 0)) return false;
      if (filterCat !== "all" && filterCat !== "ingame" && r.category !== filterCat) return false;
      if (!q) return true;
      const hay = `${r.label} ${r.id} ${r.category} ${r.dlss || ""} ${Object.keys(r.switches || {}).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });

    const getSortVal = (r, key) => {
      if (key === "peakVram") return r.resources?.peakVramMiB ?? -1;
      if (key === "label" || key === "timestamp" || key === "category") return r[key] || "";
      return r[key] ?? -1;
    };

    list.sort((a, b) => {
      const va = getSortVal(a, sortKey);
      const vb = getSortVal(b, sortKey);
      if (typeof va === "string") return va.localeCompare(vb) * sortDir;
      return (va - vb) * sortDir;
    });

    $("#table-count").textContent = `Showing ${list.length} of ${DATA.runs.length} runs`;
    $("#runs-tbody").innerHTML = list
      .map((r) => {
        const fpsCls = r.avgFps >= 30 ? "fps-good" : r.avgFps >= 12 ? "fps-mid" : "fps-low";
        const up = r.dlss ? `${r.dlss}${r.frameGen ? " + FG" : ""}` : r.frameGen ? "FG" : "—";
        const vram = r.resources?.peakVramMiB ? `${r.resources.peakVramMiB} MiB` : "—";
        const p95 = r.p95FrameMs ? `${r.p95FrameMs}` : r.p90Ms ? `${r.p90Ms}*` : "—";
        return `
        <tr data-id="${esc(r.id)}" class="${r.id === selectedRunId ? "selected" : ""}">
          <td>${esc(fmtDate(r.timestamp))}</td>
          <td>${esc(r.label)}</td>
          <td><span class="cat-tag cat-${esc(r.category)}">${esc(r.category)}</span></td>
          <td class="num ${fpsCls}">${r.avgFps ? r.avgFps.toFixed(2) : "—"}</td>
          <td class="num">${r.medianFps ? r.medianFps.toFixed(2) : "—"}</td>
          <td class="num">${r.peakFps ? r.peakFps.toFixed(1) : "—"}</td>
          <td class="num">${esc(p95)}</td>
          <td class="num">${fmtInt(r.avgDraws)}</td>
          <td class="num">${esc(vram)}</td>
          <td class="num">${r.inGameSamples || 0}</td>
          <td>${esc(up)}</td>
        </tr>`;
      })
      .join("");

    document.querySelectorAll(".runs-table th").forEach((th) => {
      th.classList.toggle("sorted", th.dataset.sort === sortKey);
    });
  }

  function renderMilestonesAndRepos() {
    $("#milestones-list").innerHTML = DATA.milestones
      .map(
        (m) => `
      <li class="ms-item ${m.status === "active" ? "active" : ""}">
        <div class="ms-date">${esc(m.date)}</div>
        <div class="ms-top">
          <span class="ms-title">${esc(m.title)}</span>
          <span class="ms-fps">${esc(m.fps)}</span>
        </div>
        <p class="ms-detail">${esc(m.detail)}</p>
      </li>`
      )
      .join("");

    $("#bottleneck-list").innerHTML = DATA.bottlenecks
      .map(
        (b) => `
      <div class="bn-item">
        <div class="bn-top">
          <strong>${esc(b.area)}</strong>
          <span class="sev sev-${esc(b.severity)}">${esc(b.severity)}</span>
        </div>
        <div class="bn-metric">${esc(b.metric)}</div>
        <p class="bn-note">${esc(b.note)}</p>
      </div>`
      )
      .join("");

    $("#repo-list").innerHTML = DATA.repos
      .map(
        (r) => `
      <div class="repo-item">
        <div class="repo-top">
          <span class="repo-name">${esc(r.name)} <span class="mono-dim">(${esc(r.branch)})</span></span>
          <span class="repo-sha">${esc(r.commit)}</span>
        </div>
        <p class="repo-subj">${esc(r.subject)}</p>
      </div>`
      )
      .join("");
  }

  function populateRunSelectors() {
    const opts = DATA.runs
      .slice()
      .reverse()
      .map((r) => {
        const fps = r.avgFps ? `${r.avgFps.toFixed(2)} FPS` : "no 3D";
        return `<option value="${esc(r.id)}">${esc(fmtDate(r.timestamp))} · ${esc(r.label)} (${fps})</option>`;
      })
      .join("");
    $("#select-run-a").innerHTML = opts;
    $("#select-run-b").innerHTML = `<option value="">None</option>${opts}`;
  }

  function bindEvents() {
    $("#prog-metric-tabs").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-metric]");
      if (!btn) return;
      progMetric = btn.dataset.metric;
      document.querySelectorAll("#prog-metric-tabs .seg").forEach((b) => b.classList.toggle("active", b === btn));
      renderProgressionChart();
    });

    $("#select-run-a").addEventListener("change", (e) => {
      selectedRunId = e.target.value;
      renderProgressionChart();
      renderInspector();
      renderTable();
    });

    $("#select-run-b").addEventListener("change", (e) => {
      compareRunId = e.target.value;
      renderInspector();
    });

    $("#category-filters").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-cat]");
      if (!btn) return;
      filterCat = btn.dataset.cat;
      document.querySelectorAll("#category-filters .fpill").forEach((b) => b.classList.toggle("active", b === btn));
      renderTable();
    });

    $("#search-input").addEventListener("input", (e) => {
      searchQuery = e.target.value;
      renderTable();
    });

    document.querySelectorAll(".runs-table th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const k = th.dataset.sort;
        if (sortKey === k) sortDir *= -1;
        else {
          sortKey = k;
          sortDir = k === "label" ? 1 : -1;
        }
        renderTable();
      });
    });

    $("#runs-tbody").addEventListener("click", (e) => {
      const tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      selectedRunId = tr.dataset.id;
      renderProgressionChart();
      renderInspector();
      renderTable();
      $("#inspector").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    // Progression canvas hover + click
    const progCanvas = $("#progression-canvas");
    const progTip = $("#progression-tooltip");
    progCanvas.addEventListener("mousemove", (e) => {
      const rect = progCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let best = null;
      let bestDist = 28;
      for (const hp of progHitPoints) {
        const d = Math.hypot(hp.x - mx, hp.y - my);
        if (d < bestDist) {
          bestDist = d;
          best = hp;
        }
      }
      if (!best) {
        progTip.hidden = true;
        progCanvas.style.cursor = "default";
        return;
      }
      progCanvas.style.cursor = "pointer";
      const r = best.run;
      progTip.hidden = false;
      progTip.innerHTML = `
        <div class="tt-title">${esc(r.label)}</div>
        <div class="tt-row"><span>Date</span><span>${esc(fmtDate(r.timestamp))}</span></div>
        <div class="tt-row"><span>Avg / Med</span><span>${fmt(r.avgFps, 2)} / ${fmt(r.medianFps, 2)} FPS</span></div>
        <div class="tt-row"><span>Peak FPS</span><span>${fmt(r.peakFps, 1)} FPS</span></div>
        <div class="tt-row"><span>Avg Frame</span><span>${fmt(r.avgMs, 1)} ms</span></div>
        <div class="tt-row"><span>Upscaling</span><span>${esc(r.dlss || "default")}${r.frameGen ? " + FG" : ""}</span></div>`;
      const left = Math.min(rect.width - 220, Math.max(10, best.x + 12));
      const top = Math.max(10, best.y - 70);
      progTip.style.left = `${left}px`;
      progTip.style.top = `${top}px`;
    });

    progCanvas.addEventListener("mouseleave", () => {
      progTip.hidden = true;
    });

    progCanvas.addEventListener("click", (e) => {
      const rect = progCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let best = null;
      let bestDist = 28;
      for (const hp of progHitPoints) {
        const d = Math.hypot(hp.x - mx, hp.y - my);
        if (d < bestDist) {
          bestDist = d;
          best = hp;
        }
      }
      if (best) {
        selectedRunId = best.run.id;
        renderProgressionChart();
        renderInspector();
        renderTable();
      }
    });

    // Timeline canvas hover
    const tlCanvas = $("#timeline-canvas");
    const tlTip = $("#timeline-tooltip");
    tlCanvas.addEventListener("mousemove", (e) => {
      const rect = tlCanvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      let best = null;
      let bestDist = 24;
      for (const hp of timelineHitPoints) {
        const d = Math.abs(hp.x - mx);
        if (d < bestDist) {
          bestDist = d;
          best = hp;
        }
      }
      if (!best) {
        tlTip.hidden = true;
        return;
      }
      const p = best.pt;
      tlTip.hidden = false;
      tlTip.innerHTML = `
        <div class="tt-title">t = ${p.t}s ${p.w ? "· 3D World" : "· Menu/Load"}</div>
        <div class="tt-row"><span>FPS</span><span>${fmt(p.fps, 2)} (${fmt(p.ms, 1)} ms)</span></div>
        <div class="tt-row"><span>Draws</span><span>${fmtInt(p.draws)}</span></div>
        ${p.prep != null ? `<div class="tt-row"><span>Prep / GPU</span><span>${fmt(p.prep, 1)} / ${fmt(p.gpu, 1)} ms</span></div>` : ""}`;
      tlTip.style.left = `${Math.min(rect.width - 210, Math.max(8, best.x + 10))}px`;
      tlTip.style.top = `10px`;
    });
    tlCanvas.addEventListener("mouseleave", () => {
      tlTip.hidden = true;
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderProgressionChart();
        renderInspector();
      }, 120);
    });
  }

  async function init() {
    try {
      const res = await fetch("./data.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      DATA = await res.json();
      selectedRunId = DATA.summary.bestAvgRunId || DATA.summary.latestRunId || (DATA.runs[0] && DATA.runs[0].id);
      compareRunId = DATA.summary.baselineRunId && DATA.summary.baselineRunId !== selectedRunId ? DATA.summary.baselineRunId : "";

      renderHeaderAndKpis();
      populateRunSelectors();
      if (compareRunId) $("#select-run-b").value = compareRunId;
      renderProgressionChart();
      renderInspector();
      renderTable();
      renderMilestonesAndRepos();
      bindEvents();
    } catch (err) {
      $("#synced-at").textContent = "failed to load data.json";
      console.error(err);
    }
  }

  init();
})();
