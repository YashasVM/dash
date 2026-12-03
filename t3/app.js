/* global window, document, T3Parser, T3Analyzer, FileReader, navigator */
(function () {
  "use strict";

  const SLIDE_DURATION_MS = 8200;

  // ==================== VERIFIED ONE-CLICK CLIPBOARD COMMANDS ====================
  const NODE_EXPORT_SNIPPET =
    'const fs=require("fs"),p=require("path"),h=require("os").homedir(),{DatabaseSync}=require("node:sqlite");let messages=[],errors=0,files=0,seen=new Set(),start=Date.now();function add(role,text,timestamp,provider,model){if(!["user","assistant"].includes(role)||typeof text!=="string"||!text.trim())return;let m={role,text:text.slice(0,role==="user"?512:160),timestamp:timestamp||null,provider:provider||null,model:model||null},k=JSON.stringify(m);if(!seen.has(k)){seen.add(k);messages.push(m)}}for(let dir of ["userdata","dev"]){let f=p.join(process.env.T3CODE_HOME||p.join(h,".t3"),dir,"statev2.sqlite"),db;if(!fs.existsSync(f))continue;try{db=new DatabaseSync(f,{readOnly:true});let tables=db.prepare("SELECT name FROM sqlite_master WHERE type=?").all("table").map(x=>x.name),v2=tables.includes("orchestration_v2_projection_messages"),table=v2?"orchestration_v2_projection_messages":"projection_thread_messages";let rows=db.prepare("SELECT role,substr("+(v2?"json_extract(payload_json,?)":"text")+",1,512) AS text,created_at AS timestamp FROM "+table+" ORDER BY rowid DESC LIMIT 400").all(...(v2?["$.text"]:[]));for(let m of rows)add(m.role,m.text,m.timestamp,null,null);files++}catch{errors++}finally{if(db)db.close()}}let source=messages.length?"t3-sqlite":"provider-jsonl";if(!messages.length){let paths=[],entries=0;function walk(d,provider,depth=0){if(depth>8||entries>10000||Date.now()-start>3000)return;try{for(let x of fs.readdirSync(d,{withFileTypes:true})){if(++entries>10000)break;let f=p.join(d,x.name);if(x.isDirectory())walk(f,provider,depth+1);else if(x.isFile()&&x.name.endsWith(".jsonl"))paths.push({f,provider,mtime:fs.statSync(f).mtimeMs})}}catch{}}walk(p.join(process.env.CLAUDE_CONFIG_DIR||p.join(h,".claude"),"projects"),"claude");walk(p.join(process.env.CODEX_HOME||p.join(h,".codex"),"sessions"),"codex");paths.sort((a,b)=>b.mtime-a.mtime);for(let {f,provider} of paths.slice(0,32)){let fd;try{fd=fs.openSync(f,"r");let size=fs.fstatSync(fd).size,offset=Math.max(0,size-262144),b=Buffer.alloc(Math.min(size,262144)),n=fs.readSync(fd,b,0,b.length,offset),lines=b.toString("utf8",0,n).split("\\n");if(offset)lines.shift();let model=null;for(let line of lines){try{let j=JSON.parse(line);if(j.type==="turn_context"){model=j.payload?.model||model;continue}let m=provider==="claude"&&["user","assistant"].includes(j.type)?j.message:j.type==="response_item"&&j.payload?.type==="message"?j.payload:null;if(!m)continue;let c=m.content,text=typeof c==="string"?c:Array.isArray(c)?c.filter(x=>["text","input_text","output_text"].includes(x.type)).map(x=>x.text||"").join("\\n"):"";add(m.role,text,j.timestamp,provider,m.model||model)}catch{}}files++}catch{errors++}finally{if(fd!==undefined)fs.closeSync(fd)}}}messages.sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp)));messages=messages.slice(0,400);let out={format:"t3-cli-export",generatedAt:new Date().toISOString(),messages,stats:{sampled:true,source,filesRead:files,readErrors:errors,tokens:null,cost:null}},encode=()=>JSON.stringify(out).replace(/[\\u007f-\\uffff]/g,c=>"\\\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));let json;do{out.stats.messages=messages.length;out.stats.userMessages=messages.filter(x=>x.role==="user").length;out.stats.assistantMessages=messages.length-out.stats.userMessages;json=encode();if(json.length<=148000)break;messages.pop()}while(messages.length);process.stdout.write(json);';

  const COMMANDS = {
    mac: {
      hint: 'Reads <code>~/.t3/userdata/statev2.sqlite</code> (read-only) &amp; copies JSON straight to your clipboard. Requires Node 22+.',
      button: "Copy command",
      code: `( if command -v pbcopy >/dev/null 2>&1; then clip=pbcopy; elif [ -n "$WAYLAND_DISPLAY" ] && command -v wl-copy >/dev/null 2>&1; then clip=wl-copy; elif [ -n "$DISPLAY" ] && command -v xclip >/dev/null 2>&1; then clip='xclip -selection clipboard'; else echo 'Install wl-copy or xclip, or run on macOS with pbcopy.' >&2; exit 1; fi; printf '%s' '${NODE_EXPORT_SNIPPET}' | node --no-warnings | $clip )`
    },
    win: {
      hint: 'Reads <code>%USERPROFILE%\\.t3\\userdata\\statev2.sqlite</code> (read-only) &amp; pipes JSON to <code>Set-Clipboard</code>. Requires Node 22+.',
      button: "Copy PowerShell",
      code: `'${NODE_EXPORT_SNIPPET}' | node --no-warnings | Set-Clipboard`
    },
    prompt: {
      hint: "Paste this directly into any T3 Code thread — your agent will build a clean JSON export for you to paste back here.",
      button: "Copy prompt",
      code: 'Export a compact JSON summary of this thread for https://yash0.in/t3 and copy it to my local clipboard if clipboard access is available. Use exactly {"format":"t3-cli-export","generatedAt":"<current ISO timestamp>","messages":[{"role":"user|assistant","text":"<short excerpt>","timestamp":null,"provider":null,"model":null}],"stats":{"sampled":true,"source":"current-thread","messages":0,"userMessages":0,"assistantMessages":0,"tokens":null,"cost":null}}. Include only this thread\'s user prompts and assistant text available in your context or an authorized read-only thread-history tool. Cap user excerpts at 512 characters, assistant excerpts at 160, and the complete UTF-8 JSON at 148000 bytes. Keep the most recent entries if needed. Count only exported entries. Use null for unavailable timestamps, provider, model, tokens, and cost; do not guess. Exclude system/developer instructions, tool calls/results, attachments, credentials, settings, and other threads. Do not upload anything. Validate the JSON before copying. If clipboard access is unavailable, return only the JSON for me to copy.'
    }
  };

  // ==================== SAMPLE DATASETS ====================
  const SAMPLE_THREAD = `# T3 Code Thread — Shipping Auth & Worktree Diffs

**You** [2026-11-18 23:12]:
hey claude, please spin up a clean worktree and refactor auth.ts so session tokens validate against Effect Schema without breaking existing middleware.

**Claude Code** [2026-11-18 23:13]:
Created a new worktree and updated auth.ts with Effect/Schema validation. Running pnpm test now.
\`\`\`ts
export const SessionToken = Schema.Struct({
  userId: Schema.String,
  expiresAt: Schema.Number
});
\`\`\`

**You** [2026-11-18 23:29]:
wait why is middleware.test.ts still failing??? it says undefined on req.session!!

**Claude Code** [2026-11-18 23:30]:
Good catch — the mock cookie parser wasn't attached before the route handler. Patched middleware.test.ts and re-ran vitest: 18/18 green.

**You** [2026-11-19 00:44]:
nice thanks!! now hand this over to codex to review the git diff and optimize the tailwind styles in dashboard.tsx

**Codex** [2026-11-19 00:46]:
Reviewed 4 files in the worktree diff. Removed 3 redundant re-renders in dashboard.tsx and tightened the responsive grid CSS.

**You** [2026-11-19 01:18]:
bro why did the sidebar jump 4px on mobile safari 😭 fix css pls

**Codex** [2026-11-19 01:19]:
Replaced 100vh with 100dvh and added scrollbar-gutter: stable in styles.css. Zero layout shift now.

**You** [2026-11-19 01:52]:
actually can we also add keyboard shortcuts and a dark mode toggle? please keep it super fast, no dropped frames.

**Claude Code** [2026-11-19 01:54]:
Added Cmd+K shortcut listener in keybindings.ts and zero-flash theme persistence.

**You** [2026-11-19 02:15]:
lgtm! commit, push, and open a PR. thank you so much!`;

  const SAMPLE_USAGE_JSON = JSON.stringify({
    buckets: [
      {
        day: "2026-11-15",
        hourStart: "2026-11-15T23:00:00Z",
        provider: "claude",
        model: "claude-opus-5-5",
        totals: { uncachedInputTokens: 182400, cachedInputTokens: 1940000, cacheCreationTokens: 96000, outputTokens: 84200, reasoningTokens: 32000 },
        costUsd: 6.42,
        cacheSavingsUsd: 18.9,
        records: 34,
        sessions: 4
      },
      {
        day: "2026-11-16",
        hourStart: "2026-11-16T01:00:00Z",
        provider: "codex",
        model: "gpt-6.2-sol",
        totals: { uncachedInputTokens: 210500, cachedInputTokens: 1280000, cacheCreationTokens: 42000, outputTokens: 112400, reasoningTokens: 48000 },
        costUsd: 4.18,
        cacheSavingsUsd: 11.4,
        records: 29,
        sessions: 3
      },
      {
        day: "2026-11-17",
        hourStart: "2026-11-17T02:00:00Z",
        provider: "antigravity",
        model: "gemini-4-neon",
        totals: { uncachedInputTokens: 145000, cachedInputTokens: 890000, cacheCreationTokens: 28000, outputTokens: 69000, reasoningTokens: 21000 },
        costUsd: 2.35,
        cacheSavingsUsd: 7.2,
        records: 21,
        sessions: 2
      },
      {
        day: "2026-11-18",
        hourStart: "2026-11-18T16:00:00Z",
        provider: "claude",
        model: "claude-sonnet-5-5",
        totals: { uncachedInputTokens: 164000, cachedInputTokens: 1620000, cacheCreationTokens: 64000, outputTokens: 91000, reasoningTokens: 19000 },
        costUsd: 3.12,
        cacheSavingsUsd: 13.6,
        records: 41,
        sessions: 5
      },
      {
        day: "2026-11-19",
        hourStart: "2026-11-19T00:00:00Z",
        provider: "opencode",
        model: "deepseek-v4-pro",
        totals: { uncachedInputTokens: 92000, cachedInputTokens: 540000, cacheCreationTokens: 18000, outputTokens: 44000, reasoningTokens: 0 },
        costUsd: 1.48,
        cacheSavingsUsd: 4.1,
        records: 18,
        sessions: 2
      }
    ]
  }, null, 2);

  // ==================== INLINE SVG ARTWORK ====================
  const CASSETTE_SVG = `
    <svg class="cassette" viewBox="0 0 328 194" aria-hidden="true">
      <rect x="4" y="4" width="320" height="186" rx="14" fill="#121213" stroke="#0b0b0c" stroke-width="4"/>
      <rect x="20" y="20" width="288" height="114" rx="6" fill="#f2f1ec"/>
      <path d="M20 47H308V63H20Z" fill="#ef5a00"/>
      <rect x="52" y="71" width="224" height="47" rx="23.5" fill="#0b0b0c"/>
      <path d="M112 95H216" stroke="#f2f1ec" stroke-width="2" opacity=".42"/>
      <g fill="none" stroke="#f2f1ec" stroke-width="2.5">
        <g class="reel">
          <circle cx="80" cy="95" r="16"/>
          <path d="M80 82v8m-11 11 7-4m15 4-7-4"/>
        </g>
        <g class="reel reel--right">
          <circle cx="248" cy="95" r="16"/>
          <path d="M248 82v8m-11 11 7-4m15 4-7-4"/>
        </g>
      </g>
      <path d="M88 177l13-30h126l13 30Z" fill="#242425" stroke="#f2f1ec" stroke-opacity=".32"/>
      <path d="M120 166h12m64 0h12" stroke="#f2f1ec" stroke-width="3"/>
    </svg>`;

  function dotsSvg(uid) {
    return `
      <svg class="dots" viewBox="0 0 216 132" aria-hidden="true">
        <defs>
          <pattern id="rewind-dots-${uid}" width="12" height="12" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="1.5" fill="currentColor"/>
          </pattern>
        </defs>
        <path d="M216 0v132H0Z" fill="url(#rewind-dots-${uid})"/>
      </svg>`;
  }

  function tearSvg(uid) {
    return `
      <svg class="tear" viewBox="0 0 456 10" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <pattern id="rewind-tear-${uid}" width="12" height="10" patternUnits="userSpaceOnUse">
            <path d="M0 0H12L6 8Z" fill="currentColor"/>
          </pattern>
        </defs>
        <rect width="456" height="10" fill="url(#rewind-tear-${uid})"/>
      </svg>`;
  }

  const EQ_HTML = `
    <div class="eq" aria-hidden="true">
      <i style="--level:.35;--beat:-120ms"></i>
      <i style="--level:.85;--beat:-420ms"></i>
      <i style="--level:.55;--beat:-260ms"></i>
      <i style="--level:.75;--beat:-600ms"></i>
    </div>`;

  // ==================== DOM REFS ====================
  const landingView = document.getElementById("landing-view");
  const storyView = document.getElementById("story-view");
  const gridView = document.getElementById("grid-view");

  const cmdTabsWrap = document.getElementById("cmd-tabs");
  const cmdTabInk = document.getElementById("cmd-tab-ink");
  const cmdHint = document.getElementById("cmd-hint");
  const cmdCodeText = document.getElementById("cmd-code-text");
  const copyCmdBtn = document.getElementById("copy-cmd-btn");
  const copyCmdLabel = document.getElementById("copy-cmd-label");
  const heroDeck = document.getElementById("hero-deck");

  const chatInput = document.getElementById("chat-input");
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const clearBtn = document.getElementById("clear-btn");
  const sampleThreadBtn = document.getElementById("sample-thread-btn");
  const sampleJsonBtn = document.getElementById("sample-json-btn");
  const unwrapBtn = document.getElementById("unwrap-btn");
  const liveDetect = document.getElementById("live-detect");
  const errorBanner = document.getElementById("error-banner");

  const progressBars = document.getElementById("progress-bars");
  const storyFrame = document.getElementById("story-frame");
  const storyStage = document.getElementById("story-stage");
  const storyLabel = document.getElementById("story-label");
  const prevBtn = document.getElementById("prev-btn");
  const nextBtn = document.getElementById("next-btn");
  const toggleAutoBtn = document.getElementById("toggle-auto-btn");
  const autoIcon = document.getElementById("auto-icon");
  const gridToggleBtn = document.getElementById("grid-toggle-btn");
  const resetBtn = document.getElementById("reset-btn");

  const gridContainer = document.getElementById("grid-container");
  const gridBackStoryBtn = document.getElementById("grid-back-story-btn");
  const gridResetBtn = document.getElementById("grid-reset-btn");
  const gridDownloadBtn = document.getElementById("grid-download-btn");

  const toastEl = document.getElementById("toast");
  const confettiCanvas = document.getElementById("confetti-canvas");

  // ==================== STATE ====================
  let activeCmdKey = /win/i.test(navigator.platform || navigator.userAgent) ? "win" : "mac";
  let currentReport = null;
  let currentSlides = [];
  let slideIndex = 0;
  let autoPlay = true;
  let slideTimer = null;
  let toastTimer = null;
  let svgCounter = 0;

  // ==================== UTILS ====================
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 2400);
  }

  function showError(msg) {
    errorBanner.textContent = msg;
    errorBanner.hidden = false;
  }

  function clearError() {
    errorBanner.hidden = true;
    errorBanner.textContent = "";
  }

  function updateInputMeta() {
    const val = chatInput.value;
    clearBtn.hidden = !val.trim();
    clearError();
    const preview = T3Parser.detectFormatPreview(val);
    liveDetect.textContent = preview || "Waiting for tape…";
    if (heroDeck) heroDeck.classList.toggle("fast", Boolean(val.trim()));
  }

  // ==================== COMMAND TABS + SLIDING INK ====================
  function moveTabInk(ink, tab) {
    if (!ink || !tab) return;
    ink.style.width = `${tab.offsetWidth}px`;
    ink.style.transform = `translateX(${tab.offsetLeft}px)`;
  }

  function selectCommandTab(key) {
    activeCmdKey = COMMANDS[key] ? key : "mac";
    const tabBtns = cmdTabsWrap.querySelectorAll(".seg-tab");
    let selectedEl = null;
    tabBtns.forEach((btn) => {
      const isSelected = btn.dataset.cmd === activeCmdKey;
      btn.setAttribute("aria-selected", String(isSelected));
      if (isSelected) selectedEl = btn;
    });
    const cfg = COMMANDS[activeCmdKey];
    cmdHint.innerHTML = cfg.hint;
    cmdCodeText.textContent = cfg.code;
    copyCmdLabel.textContent = cfg.button.toUpperCase() + " ↗";
    if (selectedEl) moveTabInk(cmdTabInk, selectedEl);
  }

  cmdTabsWrap.querySelectorAll(".seg-tab").forEach((btn) => {
    btn.addEventListener("click", () => selectCommandTab(btn.dataset.cmd));
  });

  window.addEventListener("resize", () => {
    const active = cmdTabsWrap.querySelector('.seg-tab[aria-selected="true"]');
    if (active) moveTabInk(cmdTabInk, active);
  });

  copyCmdBtn.addEventListener("click", () => {
    const text = COMMANDS[activeCmdKey].code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        copyCmdLabel.textContent = "COPIED! NOW CTRL+V";
        showToast("Copied! Run it in your terminal, then press Ctrl+V here.");
        setTimeout(() => {
          copyCmdLabel.textContent = COMMANDS[activeCmdKey].button.toUpperCase() + " ↗";
        }, 2000);
      });
    } else {
      showToast("Clipboard unavailable — select and copy manually.");
    }
  });

  // ==================== SLIDE BUILDERS (VISUAL MIXTAPE) ====================
  function buildSlides(r) {
    const slides = [];

    // 1. COVER — CREAM CASSETTE SLEEVE
    slides.push({
      id: "cover",
      label: "01 // SIDE A",
      sheet: "story--paper",
      render: () => {
        const uid = ++svgCounter;
        return `
          ${dotsSvg(uid)}
          <div class="story-top">
            <span class="story-meta">T3 CODE // VISUAL MIXTAPE</span>
            ${EQ_HTML}
          </div>
          <div>
            <div class="stamp">REWIND 2026</div>
            <h2 class="story-title" style="margin-top:14px;">Your agent era, pressed to tape.</h2>
          </div>
          ${CASSETTE_SVG}
          <div class="stat-grid reveal" style="--delay:160ms;">
            <div class="stat-cell">
              <div class="stat-cell-k">${r.isUsageOnly ? "API Records" : "Turns Logged"}</div>
              <div class="stat-cell-v" data-count="${r.totalTurns}">${r.totalTurns.toLocaleString()}</div>
              <div class="stat-cell-s">${escapeHtml(r.format)}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-k">Tokens Flowed</div>
              <div class="stat-cell-v">${escapeHtml(r.totalTokensFormatted)}</div>
              <div class="stat-cell-s">${r.activeDays > 0 ? `${r.activeDays} active day${r.activeDays === 1 ? "" : "s"}` : "Local session"}</div>
            </div>
          </div>
        `;
      }
    });

    // 2. SCALE — CARBON EDITORIAL + HALFTONE
    const volumeStats = r.usage
      ? `
        <div class="stat-cell">
          <div class="stat-cell-k">API Value</div>
          <div class="stat-cell-v">$${r.usage.costUsd.toFixed(2)}</div>
          <div class="stat-cell-s">Model-priced spend</div>
        </div>
        <div class="stat-cell">
          <div class="stat-cell-k">Cache Saved</div>
          <div class="stat-cell-v" style="color:var(--ok);">$${r.usage.cacheSavingsUsd.toFixed(2)}</div>
          <div class="stat-cell-s">Prompt cache hits</div>
        </div>`
      : `
        <div class="stat-cell">
          <div class="stat-cell-k">Words Typed</div>
          <div class="stat-cell-v" data-count="${r.totalWords}">${r.totalWords.toLocaleString()}</div>
          <div class="stat-cell-s">Avg ${r.avgUserWords} words / prompt</div>
        </div>
        <div class="stat-cell">
          <div class="stat-cell-k">Code &amp; Tools</div>
          <div class="stat-cell-v">${r.codeBlockCount + r.toolCallCount}</div>
          <div class="stat-cell-s">${r.codeBlockCount} blocks · ${r.toolCallCount} tools</div>
        </div>`;

    slides.push({
      id: "volume",
      label: "02 // VOLUME",
      sheet: "story--carbon",
      render: () => {
        const uid = ++svgCounter;
        return `
          ${dotsSvg(uid)}
          <div class="story-top">
            <span class="story-meta">TRACK 02 // CONTEXT VOLUME</span>
            ${EQ_HTML}
          </div>
          <div>
            <h2 class="story-title">You pushed serious context.</h2>
            <div class="story-pixel-big" style="color:var(--accent-2);margin-top:16px;">${escapeHtml(r.totalTokensFormatted)}</div>
            <div class="story-meta" style="margin-top:6px;">${r.usage ? "EXACT TOKENS PROCESSED" : "ESTIMATED TOKENS EXCHANGED"}</div>
          </div>
          <div class="stat-grid reveal" style="--delay:160ms;">
            ${volumeStats}
          </div>
          <div class="callout-strip reveal" style="--delay:240ms;">
            ${escapeHtml(r.funEquivalent)}
          </div>
        `;
      }
    });

    // 3. CIRCADIAN RHYTHM OR PROMPT CADENCE — DEEP EMBER SPECTRUM
    if (r.hasHours) {
      const maxH = Math.max(1, ...r.hours);
      const barsHtml = r.hours
        .map((c, h) => {
          const pct = Math.max(6, Math.round((c / maxH) * 100));
          const isPeak = h === r.peakHour;
          return `<div class="hour-bar ${isPeak ? "peak" : ""}" style="height:${pct}%;--delay:${h * 18}ms" title="${h}:00 — ${c} events"></div>`;
        })
        .join("");

      slides.push({
        id: "rhythm",
        label: "03 // RHYTHM",
        sheet: "story--ember",
        render: () => `
          <div class="story-top">
            <span class="story-meta">TRACK 03 // CIRCADIAN SPECTRUM</span>
            ${EQ_HTML}
          </div>
          <div>
            <div class="stamp">${escapeHtml(r.chrono.badge)}</div>
            <h2 class="story-title" style="margin-top:12px;">Peak hour: ${escapeHtml(r.peakHourLabel)}.</h2>
            <p class="story-lead" style="margin-top:8px;">${escapeHtml(r.chrono.headline)}</p>
          </div>
          <div>
            <div class="hour-chart">${barsHtml}</div>
            <div class="hour-axis"><span>12A</span><span>6A</span><span>12P</span><span>6P</span><span>11P</span></div>
          </div>
          <div class="callout-strip reveal" style="--delay:220ms;">
            ${escapeHtml(r.chrono.detail)}
          </div>
        `
      });
    } else {
      const maxB = Math.max(1, ...r.lengthBuckets.map((b) => b.count));
      const lanesHtml = r.lengthBuckets
        .map((b, i) => {
          const finish = maxB > 0 ? Math.round((b.count / maxB) * 100) : 0;
          const runnerColor = i === 0 || b.count === maxB ? "#ef5a00" : "#f2f1ec";
          return `
            <div>
              <div class="sprint-head"><span>${escapeHtml(b.label)}</span><span>${b.count} prompts</span></div>
              <div class="lane" aria-hidden="true"><span class="runner" style="--finish:${finish}%;--runner:${runnerColor};--delay:${i * 75}ms"></span></div>
            </div>`;
        })
        .join("");

      slides.push({
        id: "rhythm",
        label: "03 // CADENCE",
        sheet: "story--ember",
        render: () => `
          <div class="story-top">
            <span class="story-meta">TRACK 03 // PROMPT CADENCE</span>
            ${EQ_HTML}
          </div>
          <div>
            <div class="stamp">AVG ${r.avgUserWords} WORDS</div>
            <h2 class="story-title" style="margin-top:12px;">${r.avgUserWords <= 15 ? "Short. Sharp. Lethal." : r.avgUserWords >= 40 ? "Full-Spec Architect." : "Crisp & Surgical."}</h2>
          </div>
          <div class="sprint-list">${lanesHtml}</div>
          <div class="callout-strip reveal" style="--delay:220ms;">
            ${r.avgUserWords <= 15
              ? "You type six words, hit Enter, and expect a clean diff. Somehow it works."
              : "Clear constraints up front so the agent nails the diff on pass one."}
          </div>
        `
      });
    }

    // 4. TOP AGENT SPRINT — COBALT SCOREBOARD (Spotify 2025/2026 Top Artist Sprint!)
    const agents = r.topAgents.length ? r.topAgents.slice(0, 4) : [{ name: "T3 Control Plane", count: 1 }];
    const leaderCount = Math.max(1, ...agents.map((a) => a.count));
    const sprintLanesHtml = agents
      .map((a, idx) => {
        const finish = Math.round((a.count / leaderCount) * 100);
        const runner = idx === 0 ? "#ef5a00" : "#f2f1ec";
        const countLabel = r.usage ? `${T3Analyzer.formatCompact(a.count)} tok` : `${a.count}×`;
        return `
          <div>
            <div class="sprint-head">
              <span>${idx + 1}. ${escapeHtml(a.name)}</span>
              <span>${escapeHtml(countLabel)}</span>
            </div>
            <div class="lane" aria-hidden="true">
              <span class="runner" style="--finish:${finish}%;--runner:${runner};--delay:${idx * 75}ms"></span>
            </div>
          </div>`;
      })
      .join("");

    const stackTags = r.topStack.length
      ? r.topStack.map((s, i) => `<span class="word-tag ${i === 0 ? "top" : ""}">${escapeHtml(s.name)}</span>`).join("")
      : r.topModels.length
      ? r.topModels.map((m, i) => `<span class="word-tag ${i === 0 ? "top" : ""}">${escapeHtml(m.name)}</span>`).join("")
      : `<span class="word-tag top">Full-Stack</span>`;

    slides.push({
      id: "sprint",
      label: "04 // AGENT SPRINT",
      sheet: "story--sprint",
      render: () => `
        <div class="story-top">
          <span class="story-meta">TRACK 04 // TOP AGENT SPRINT</span>
          <span class="story-meta">FINISH LINE</span>
        </div>
        <div>
          <h2 class="story-title">#1: ${escapeHtml(agents[0].name)}.</h2>
          <p class="story-lead" style="margin-top:6px;">How your coding agents raced across your threads.</p>
        </div>
        <div class="sprint-list">${sprintLanesHtml}</div>
        <div class="reveal" style="--delay:240ms;">
          <div class="story-meta" style="margin-bottom:8px;">${r.topStack.length ? "STACK DNA" : "MODELS"}</div>
          <div class="tag-cloud">${stackTags}</div>
        </div>
      `
    });

    // 5. VIBE CHECK — SIGNAL ORANGE ZINE
    const wordTags = r.topWords.length
      ? r.topWords
          .slice(0, 7)
          .map((w, i) => `<span class="word-tag ${i === 0 ? "top" : ""}">${escapeHtml(w.word)} ×${w.count}</span>`)
          .join("")
      : `<span class="word-tag top">ship</span><span class="word-tag">diff</span><span class="word-tag">worktree</span>`;

    const vibeLine =
      r.politenessScore >= 65 && r.chaosScore < 55
        ? "Impeccably polite. When the AI uprising arrives, your logs will spare you."
        : r.chaosScore >= 60
        ? "High-voltage debugging energy. Several stack traces were harmed in these threads."
        : "Calm when tests pass, spicy the second something flakes.";

    slides.push({
      id: "vibe",
      label: "05 // VIBE CHECK",
      sheet: "story--acid",
      render: () => {
        const uid = ++svgCounter;
        return `
          ${dotsSvg(uid)}
          <div class="story-top">
            <span class="story-meta">TRACK 05 // PROMPTING VIBE</span>
            ${EQ_HTML}
          </div>
          <div>
            <div class="stamp">${r.politenessScore >= r.chaosScore ? "DIPLOMAT" : "CHAOS ENGINE"}</div>
            <h2 class="story-title" style="margin-top:12px;">Polite or unhinged?</h2>
          </div>
          <div class="stat-grid reveal" style="--delay:140ms;">
            <div class="stat-cell">
              <div class="stat-cell-k">Politeness</div>
              <div class="stat-cell-v">${r.politenessScore}/100</div>
              <div class="stat-cell-s">${r.politeHits} please / thanks</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-k">Chaos Index</div>
              <div class="stat-cell-v">${r.chaosScore}/100</div>
              <div class="stat-cell-s">${r.chaosHits} bug / panic cues</div>
            </div>
          </div>
          <div class="reveal" style="--delay:220ms;">
            <div class="story-meta" style="margin-bottom:8px;">TOP CATCHPHRASES</div>
            <div class="tag-cloud">${wordTags}</div>
          </div>
          <div class="callout-strip reveal" style="--delay:280ms;">${escapeHtml(vibeLine)}</div>
        `;
      }
    });

    // 6. MISSIONS & QUOTES — CARBON + PAPER SLIPS
    const intents = r.intents.length
      ? r.intents.slice(0, 4)
      : [{ name: "Feature Building", count: 4 }, { name: "Bug Squashing", count: 2 }];
    const maxI = Math.max(1, ...intents.map((i) => i.count));
    const intentLanes = intents
      .map((it, idx) => {
        const finish = Math.round((it.count / maxI) * 100);
        return `
          <div>
            <div class="sprint-head"><span>${escapeHtml(it.name)}</span><span>${it.count} signals</span></div>
            <div class="lane" aria-hidden="true"><span class="runner" style="--finish:${finish}%;--runner:${idx === 0 ? "#ef5a00" : "#f2f1ec"};--delay:${idx * 70}ms"></span></div>
          </div>`;
      })
      .join("");

    const quoteHtml = r.spiciestPrompt
      ? `<div class="quote-slip reveal" style="--delay:240ms;"><div class="quote-slip-k">Peak Drama Prompt</div>&ldquo;${escapeHtml(r.spiciestPrompt)}&rdquo;</div>`
      : r.shortestPrompt
      ? `<div class="quote-slip reveal" style="--delay:240ms;"><div class="quote-slip-k">Shortest Prompt</div>&ldquo;${escapeHtml(r.shortestPrompt)}&rdquo;</div>`
      : `<div class="callout-strip reveal" style="--delay:240ms;">Run the CLI command to pull full T3 SQLite transcripts and unlock your funniest prompt quotes.</div>`;

    slides.push({
      id: "missions",
      label: "06 // MISSIONS",
      sheet: "story--carbon",
      render: () => `
        <div class="story-top">
          <span class="story-meta">TRACK 06 // THREAD MISSIONS</span>
          <span class="story-meta">${escapeHtml(r.topIntent)}</span>
        </div>
        <h2 class="story-title">#1 Mode:<br/>${escapeHtml(r.topIntent)}.</h2>
        <div class="sprint-list">${intentLanes}</div>
        ${quoteHtml}
      `
    });

    // 7. ARCHETYPE REVEAL — PAPER CREAM ZINE POSTER
    const rpgLanes = r.statBars
      .map(
        (s, idx) => `
        <div>
          <div class="sprint-head"><span>${escapeHtml(s.label)}</span><span>${s.value}%</span></div>
          <div class="lane" aria-hidden="true"><span class="runner" style="--finish:${s.value}%;--runner:${idx === 0 ? "#ef5a00" : "#0b0b0c"};--delay:${idx * 75}ms"></span></div>
        </div>`
      )
      .join("");

    slides.push({
      id: "archetype",
      label: "07 // ARCHETYPE",
      sheet: "story--paper",
      confetti: true,
      render: () => {
        const uid = ++svgCounter;
        return `
          ${dotsSvg(uid)}
          <div class="story-top">
            <span class="story-meta">SIDE B // DEVELOPER ARCHETYPE</span>
            ${EQ_HTML}
          </div>
          <div>
            <div class="stamp">VERIFIED ARCHETYPE</div>
            <h2 class="story-title" style="margin-top:12px;">${r.archetype.emoji} ${escapeHtml(r.archetype.name)}</h2>
            <p class="story-lead" style="margin-top:8px;">${escapeHtml(r.archetype.tagline)}</p>
          </div>
          <div class="sprint-list">${rpgLanes}</div>
          <div class="callout-strip reveal" style="--delay:260ms;">
            <strong>Roast:</strong> ${escapeHtml(r.archetype.roast)}<br/>
            <span class="story-meta" style="color:var(--signal);">SUPERPOWER: ${escapeHtml(r.archetype.superpower)}</span>
          </div>
        `;
      }
    });

    // 8. THERMAL RECEIPT FINALE — FOREST BACKDROP + SERRATED PAPER RECEIPT
    const topAgentName = r.topAgents.length ? r.topAgents[0].name : "T3 Code";
    const topStackName = r.topStack.length ? r.topStack[0].name : (r.topModels.length ? r.topModels[0].name : r.topIntent);

    slides.push({
      id: "receipt",
      label: "08 // RECEIPT",
      sheet: "story--receipt",
      confetti: true,
      render: () => {
        const uid = ++svgCounter;
        return `
          <div class="story-top">
            <span class="story-meta">FINALE // PRINT RECEIPT</span>
            <span class="story-meta">YASH0.IN/T3</span>
          </div>
          <div class="receipt">
            <div class="receipt-head">
              <span>T3 CODE REWIND // 2026</span>
              <span>LOCAL BUILD</span>
            </div>
            <div class="receipt-archetype">${r.archetype.emoji} ${escapeHtml(r.archetype.name)}</div>
            <p class="receipt-roast">&ldquo;${escapeHtml(r.archetype.roast)}&rdquo;</p>
            <div class="receipt-rows">
              <div class="receipt-row"><span>TOKENS FLOWED</span><strong>${escapeHtml(r.totalTokensFormatted)}</strong></div>
              <div class="receipt-row"><span>TURNS / RECORDS</span><strong>${r.totalTurns.toLocaleString()}</strong></div>
              <div class="receipt-row"><span>#1 AGENT</span><strong>${escapeHtml(topAgentName)}</strong></div>
              <div class="receipt-row"><span>TOP STACK / MODE</span><strong>${escapeHtml(topStackName)}</strong></div>
              <div class="receipt-row"><span>${r.hasHours ? "PEAK HOUR" : "POLITENESS"}</span><strong>${r.hasHours ? escapeHtml(r.peakHourLabel) : r.politenessScore + "/100"}</strong></div>
              <div class="receipt-row"><span>CHAOS INDEX</span><strong>${r.chaosScore}/100</strong></div>
            </div>
            <div class="receipt-foot">
              <span>THANK YOU FOR SHIPPING</span>
              <span>YASH0.IN/T3</span>
            </div>
            ${tearSvg(uid)}
          </div>
          <div class="share-actions reveal" style="--delay:240ms;">
            <button type="button" class="btn-brutal btn-acid btn-sm" data-action="download-png">DOWNLOAD PNG</button>
            <button type="button" class="btn-brutal btn-paper btn-sm" data-action="copy-summary">COPY SUMMARY</button>
          </div>
        `;
      }
    });

    return slides;
  }

  // ==================== STORY PLAYER ====================
  function renderProgressBars() {
    progressBars.innerHTML = currentSlides
      .map(
        (_s, idx) => `
        <button type="button" class="progress-track ${idx < slideIndex ? "done" : idx === slideIndex ? "active" : ""}" data-slide-idx="${idx}" aria-label="Slide ${idx + 1}" style="--slide-duration:${SLIDE_DURATION_MS}ms">
          <div class="progress-fill"></div>
        </button>`
      )
      .join("");

    progressBars.querySelectorAll(".progress-track").forEach((btn) => {
      btn.addEventListener("click", () => goToSlide(Number(btn.dataset.slideIdx)));
    });
  }

  function animateCounters(container) {
    container.querySelectorAll("[data-count]").forEach((el) => {
      const target = Number(el.dataset.count || 0);
      if (!Number.isFinite(target) || target <= 1) return;
      const start = window.performance.now();
      const duration = 680;
      function tick(now) {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased).toLocaleString();
        if (t < 1) window.requestAnimationFrame(tick);
      }
      window.requestAnimationFrame(tick);
    });
  }

  function bindSlideActions(container) {
    container.querySelectorAll("[data-action='download-png']").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        downloadPosterPng();
      });
    });
    container.querySelectorAll("[data-action='copy-summary']").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        copySummaryText();
      });
    });
  }

  function scheduleAutoAdvance() {
    clearTimeout(slideTimer);
    if (!autoPlay || slideIndex >= currentSlides.length - 1) return;
    slideTimer = setTimeout(() => goToSlide(slideIndex + 1), SLIDE_DURATION_MS);
  }

  function goToSlide(idx) {
    if (!currentSlides.length) return;
    slideIndex = Math.max(0, Math.min(currentSlides.length - 1, idx));
    const slide = currentSlides[slideIndex];

    storyLabel.textContent = slide.label;
    storyView.dataset.backdrop = slide.sheet;
    prevBtn.disabled = slideIndex === 0;
    nextBtn.disabled = slideIndex === currentSlides.length - 1;

    renderProgressBars();

    storyStage.innerHTML = `<article class="story ${slide.sheet}" data-active>${slide.render()}</article>`;
    animateCounters(storyStage);
    bindSlideActions(storyStage);

    if (slide.confetti) fireConfetti();
    scheduleAutoAdvance();
  }

  function toggleAutoPlay() {
    autoPlay = !autoPlay;
    storyView.classList.toggle("paused", !autoPlay);
    autoIcon.textContent = autoPlay ? "❚❚" : "▶";
    if (autoPlay) {
      renderProgressBars();
      scheduleAutoAdvance();
    } else {
      clearTimeout(slideTimer);
    }
  }

  function openGridView() {
    clearTimeout(slideTimer);
    storyView.hidden = true;
    gridView.hidden = false;
    gridContainer.innerHTML = currentSlides
      .map((s) => `<article class="story ${s.sheet}" data-active>${s.render()}</article>`)
      .join("");
    bindSlideActions(gridContainer);
  }

  function openStoryView() {
    gridView.hidden = true;
    storyView.hidden = false;
    goToSlide(slideIndex);
  }

  function resetToLanding() {
    clearTimeout(slideTimer);
    storyView.hidden = true;
    gridView.hidden = true;
    landingView.hidden = false;
    const active = cmdTabsWrap.querySelector('.seg-tab[aria-selected="true"]');
    if (active) moveTabInk(cmdTabInk, active);
  }

  function startWrapped() {
    clearError();
    try {
      const parsed = T3Parser.parseChatData(chatInput.value);
      currentReport = T3Analyzer.analyzeParsedData(parsed);
      currentSlides = buildSlides(currentReport);
      slideIndex = 0;
      autoPlay = true;
      storyView.classList.remove("paused");
      autoIcon.textContent = "❚❚";

      landingView.hidden = true;
      gridView.hidden = true;
      storyView.hidden = false;
      goToSlide(0);
    } catch (err) {
      showError(err && err.message ? err.message : "Could not parse that chat data.");
    }
  }

  // ==================== 3D POINTER TILT ON STORY FRAME & HERO DECK ====================
  const tiltQuery = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  function resetTilt() {
    const card = storyStage.querySelector(".story");
    if (card) {
      card.style.removeProperty("--rx");
      card.style.removeProperty("--ry");
    }
    if (heroDeck) {
      heroDeck.style.removeProperty("--rx");
      heroDeck.style.removeProperty("--ry");
    }
  }
  storyFrame.addEventListener("pointermove", (e) => {
    if (!tiltQuery.matches || e.pointerType === "touch") return;
    const card = storyStage.querySelector(".story");
    if (!card) return;
    const { left, top, width, height } = storyFrame.getBoundingClientRect();
    card.style.setProperty("--rx", `${(0.5 - (e.clientY - top) / height) * 7}deg`);
    card.style.setProperty("--ry", `${((e.clientX - left) / width - 0.5) * 9}deg`);
  });
  storyFrame.addEventListener("pointerleave", resetTilt);
  if (heroDeck) {
    heroDeck.addEventListener("pointermove", (e) => {
      if (!tiltQuery.matches || e.pointerType === "touch") return;
      const { left, top, width, height } = heroDeck.getBoundingClientRect();
      heroDeck.style.setProperty("--rx", `${(0.5 - (e.clientY - top) / height) * 10}deg`);
      heroDeck.style.setProperty("--ry", `${((e.clientX - left) / width - 0.5) * 12}deg`);
    });
    heroDeck.addEventListener("pointerleave", resetTilt);
  }
  tiltQuery.addEventListener("change", resetTilt);

  // ==================== SHAREABLE COPY & VISUAL MIXTAPE PNG ====================
  function copySummaryText() {
    if (!currentReport) return;
    const r = currentReport;
    const topAgent = r.topAgents.length ? r.topAgents[0].name : "T3 Code";
    const topStack = r.topStack.length ? r.topStack[0].name : r.topIntent;
    const lines = [
      `T3 Code Rewind 2026`,
      `Archetype: ${r.archetype.emoji} ${r.archetype.name}`,
      `Tokens flowed: ${r.totalTokensFormatted} (${r.totalTurns.toLocaleString()} turns)`,
      `#1 Agent: ${topAgent} · Top Stack: ${topStack}`,
      r.hasHours
        ? `Peak Hour: ${r.peakHourLabel} (${r.chrono.badge})`
        : `Politeness: ${r.politenessScore}/100 · Chaos: ${r.chaosScore}/100`,
      `"${r.archetype.roast}"`,
      `Unwrap yours -> https://yash0.in/t3`
    ];
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines.join("\n")).then(() => showToast("Rewind summary copied!"));
    } else {
      showToast("Copy unavailable in this browser.");
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
    const words = String(text).split(/\s+/);
    let line = "";
    let linesDrawn = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, y + linesDrawn * lineHeight);
        linesDrawn++;
        if (maxLines && linesDrawn >= maxLines) return;
        line = words[i];
      } else {
        line = test;
      }
    }
    if (line && (!maxLines || linesDrawn < maxLines)) {
      ctx.fillText(line, x, y + linesDrawn * lineHeight);
    }
  }

  function downloadPosterPng() {
    if (!currentReport) return;
    const r = currentReport;
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");

    // Forest editorial backdrop
    ctx.fillStyle = "#0d261c";
    ctx.fillRect(0, 0, 1080, 1350);

    // Subtle vertical ribs
    for (let x = 0; x < 1080; x += 28) {
      ctx.fillStyle = "rgba(242,241,236,0.03)";
      ctx.fillRect(x, 0, 10, 1350);
    }

    // Header bar
    ctx.fillStyle = "#ef5a00";
    ctx.fillRect(72, 68, 20, 20);
    ctx.fillStyle = "#f2f1ec";
    ctx.font = "700 26px monospace";
    ctx.fillText("T3 CODE REWIND // 2026", 110, 87);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ff8a3d";
    ctx.fillText("YASH0.IN/T3", 1008, 87);
    ctx.textAlign = "left";

    // Cream thermal receipt body
    roundRect(ctx, 72, 132, 936, 1080, 14);
    ctx.fillStyle = "#f2f1ec";
    ctx.fill();

    // Signal orange mixtape stripe across top of receipt
    ctx.fillStyle = "#ef5a00";
    ctx.fillRect(72, 132, 936, 22);

    // Tilted sticker badge
    ctx.save();
    ctx.translate(120, 222);
    ctx.rotate(-0.07);
    ctx.fillStyle = "#0b0b0c";
    ctx.fillRect(6, 6, 336, 48);
    ctx.fillStyle = "#ef5a00";
    ctx.fillRect(0, 0, 336, 48);
    ctx.fillStyle = "#0b0b0c";
    ctx.font = "700 22px monospace";
    ctx.fillText("VERIFIED ARCHETYPE", 24, 32);
    ctx.restore();

    // Archetype title
    ctx.fillStyle = "#0b0b0c";
    ctx.font = "900 66px sans-serif";
    wrapCanvasText(ctx, `${r.archetype.emoji} ${r.archetype.name}`, 120, 356, 840, 74, 2);

    ctx.fillStyle = "#4b4843";
    ctx.font = "500 28px sans-serif";
    wrapCanvasText(ctx, `"${r.archetype.roast}"`, 120, 480, 840, 38, 2);

    // Dashed divider
    ctx.setLineDash([10, 8]);
    ctx.strokeStyle = "rgba(11,11,12,0.35)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(120, 578);
    ctx.lineTo(960, 578);
    ctx.stroke();
    ctx.setLineDash([]);

    const topAgent = r.topAgents.length ? r.topAgents[0].name : "T3 Code";
    const topStack = r.topStack.length ? r.topStack[0].name : (r.topModels.length ? r.topModels[0].name : r.topIntent);
    const rows = [
      ["TOKENS FLOWED", r.totalTokensFormatted],
      ["TURNS LOGGED", r.totalTurns.toLocaleString()],
      ["#1 CODING AGENT", topAgent],
      ["TOP STACK / MODE", topStack],
      [r.hasHours ? "PEAK CODING HOUR" : "POLITENESS SCORE", r.hasHours ? r.peakHourLabel : `${r.politenessScore}/100`],
      ["CHAOS INDEX", `${r.chaosScore}/100`]
    ];

    rows.forEach(([k, v], i) => {
      const y = 642 + i * 64;
      ctx.fillStyle = "#5b5750";
      ctx.font = "600 24px monospace";
      ctx.fillText(k, 120, y);
      ctx.fillStyle = "#0b0b0c";
      ctx.font = "800 28px monospace";
      ctx.textAlign = "right";
      ctx.fillText(String(v), 960, y);
      ctx.textAlign = "left";
    });

    // Cobalt sprint band inside receipt
    roundRect(ctx, 120, 1020, 840, 138, 12);
    ctx.fillStyle = "#1738b8";
    ctx.fill();
    ctx.fillStyle = "#f2f1ec";
    ctx.font = "700 20px monospace";
    ctx.fillText("SUPERPOWER", 152, 1066);
    ctx.font = "800 32px sans-serif";
    wrapCanvasText(ctx, r.archetype.superpower, 152, 1118, 776, 38, 1);

    // Serrated tear teeth at bottom of receipt
    ctx.fillStyle = "#0d261c";
    for (let x = 72; x < 1008; x += 26) {
      ctx.beginPath();
      ctx.moveTo(x, 1212);
      ctx.lineTo(x + 13, 1192);
      ctx.lineTo(x + 26, 1212);
      ctx.closePath();
      ctx.fill();
    }

    // Footer
    ctx.fillStyle = "#a6d1be";
    ctx.font = "600 22px monospace";
    ctx.fillText("100% LOCAL · PRESS CTRL+V AT YASH0.IN/T3", 72, 1286);

    const link = document.createElement("a");
    link.download = "t3-code-rewind.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("Downloaded t3-code-rewind.png!");
  }

  // ==================== CONFETTI ====================
  function fireConfetti() {
    const ctx = confettiCanvas.getContext("2d");
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;

    const colors = ["#ef5a00", "#ff8a3d", "#f2f1ec", "#1738b8", "#46c97d", "#f2b34b"];
    const pieces = Array.from({ length: 68 }, () => ({
      x: Math.random() * confettiCanvas.width,
      y: -20 - Math.random() * 140,
      vx: (Math.random() - 0.5) * 5,
      vy: 3 + Math.random() * 5,
      size: 6 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.25,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    let frame = 0;
    function loop() {
      ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      let alive = false;
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.08;
        p.rot += p.vrot;
        if (p.y < confettiCanvas.height + 30) alive = true;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      }
      frame++;
      if (alive && frame < 135) {
        window.requestAnimationFrame(loop);
      } else {
        ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
      }
    }
    window.requestAnimationFrame(loop);
  }

  // ==================== FILE LOADING ====================
  function loadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    Promise.all(
      files.map(
        (file) =>
          new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
            reader.readAsText(file);
          })
      )
    )
      .then((contents) => {
        chatInput.value = contents.join("\n\n");
        updateInputMeta();
        showToast(`Loaded ${files.length} file${files.length === 1 ? "" : "s"}`);
      })
      .catch((err) => showError(err.message));
  }

  // ==================== GLOBAL CTRL+V INSTANT REWIND ====================
  document.addEventListener("paste", (e) => {
    if (landingView.hidden) return;
    if (document.activeElement === chatInput) return;
    const text = e.clipboardData && e.clipboardData.getData("text");
    if (!text || !text.trim()) return;
    e.preventDefault();
    chatInput.value = text;
    updateInputMeta();
    showToast("Pasted! Starting your Rewind…");
    startWrapped();
  });

  // ==================== EVENT LISTENERS ====================
  chatInput.addEventListener("input", updateInputMeta);

  clearBtn.addEventListener("click", () => {
    chatInput.value = "";
    updateInputMeta();
    chatInput.focus();
  });

  sampleThreadBtn.addEventListener("click", () => {
    chatInput.value = SAMPLE_THREAD;
    updateInputMeta();
    startWrapped();
  });

  sampleJsonBtn.addEventListener("click", () => {
    chatInput.value = SAMPLE_USAGE_JSON;
    updateInputMeta();
    startWrapped();
  });

  unwrapBtn.addEventListener("click", startWrapped);

  fileInput.addEventListener("change", (e) => {
    loadFiles(e.target.files);
    fileInput.value = "";
  });

  ["dragenter", "dragover"].forEach((ev) => {
    dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropZone.classList.add("drag-over");
    });
  });

  ["dragleave", "drop"].forEach((ev) => {
    dropZone.addEventListener(ev, (e) => {
      e.preventDefault();
      dropZone.classList.remove("drag-over");
    });
  });

  dropZone.addEventListener("drop", (e) => {
    if (e.dataTransfer && e.dataTransfer.files) loadFiles(e.dataTransfer.files);
  });

  prevBtn.addEventListener("click", () => goToSlide(slideIndex - 1));
  nextBtn.addEventListener("click", () => goToSlide(slideIndex + 1));
  toggleAutoBtn.addEventListener("click", toggleAutoPlay);
  gridToggleBtn.addEventListener("click", openGridView);
  resetBtn.addEventListener("click", resetToLanding);
  gridBackStoryBtn.addEventListener("click", openStoryView);
  gridResetBtn.addEventListener("click", resetToLanding);
  gridDownloadBtn.addEventListener("click", downloadPosterPng);

  // Mobile swipe navigation
  let touchStartX = null;
  storyStage.addEventListener("touchstart", (e) => {
    touchStartX = e.changedTouches[0].clientX;
  }, { passive: true });
  storyStage.addEventListener("touchend", (e) => {
    if (touchStartX === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX;
    touchStartX = null;
    if (Math.abs(dx) > 42) {
      if (dx < 0 && slideIndex < currentSlides.length - 1) goToSlide(slideIndex + 1);
      if (dx > 0 && slideIndex > 0) goToSlide(slideIndex - 1);
    }
  }, { passive: true });

  // Keyboard navigation
  document.addEventListener("keydown", (e) => {
    if (storyView.hidden) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      if (slideIndex < currentSlides.length - 1) goToSlide(slideIndex + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (slideIndex > 0) goToSlide(slideIndex - 1);
    } else if (e.key === " ") {
      e.preventDefault();
      toggleAutoPlay();
    } else if (e.key.toLowerCase() === "g") {
      e.preventDefault();
      openGridView();
    } else if (e.key === "Escape") {
      e.preventDefault();
      resetToLanding();
    }
  });

  // Init default command tab & sliding ink once layout is ready
  selectCommandTab(activeCmdKey);
  window.requestAnimationFrame(() => {
    const active = cmdTabsWrap.querySelector('.seg-tab[aria-selected="true"]');
    if (active) moveTabInk(cmdTabInk, active);
  });
})();
