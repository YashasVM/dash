/* global window, document, T3Parser, T3Analyzer, FileReader, navigator */
(function () {
  "use strict";

  const SLIDE_DURATION_MS = 7800;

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
        model: "claude-opus-4-6",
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
        model: "gpt-5.3-codex",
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
        model: "gemini-3.5-pro",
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
        model: "claude-sonnet-4-6",
        totals: { uncachedInputTokens: 164000, cachedInputTokens: 1620000, cacheCreationTokens: 64000, outputTokens: 91000, reasoningTokens: 19000 },
        costUsd: 3.12,
        cacheSavingsUsd: 13.6,
        records: 41,
        sessions: 5
      },
      {
        day: "2026-11-19",
        hourStart: "2026-11-19T00:00:00Z",
        provider: "cursor",
        model: "cursor-composer",
        totals: { uncachedInputTokens: 92000, cachedInputTokens: 540000, cacheCreationTokens: 18000, outputTokens: 44000, reasoningTokens: 0 },
        costUsd: 1.48,
        cacheSavingsUsd: 4.1,
        records: 18,
        sessions: 2
      }
    ]
  }, null, 2);

  // ==================== DOM REFS ====================
  const landingView = document.getElementById("landing-view");
  const storyView = document.getElementById("story-view");
  const gridView = document.getElementById("grid-view");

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
  let currentReport = null;
  let currentSlides = [];
  let slideIndex = 0;
  let autoPlay = true;
  let slideTimer = null;
  let toastTimer = null;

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
    liveDetect.textContent = T3Parser.detectFormatPreview(val);
  }

  // ==================== SLIDE BUILDERS ====================
  function buildSlides(r) {
    const slides = [];

    // 1. INTRO SLIDE
    slides.push({
      id: "intro",
      label: "01 // INTRO",
      theme: "theme-intro",
      render: () => `
        <div class="slide-bg-shape" style="width:260px;height:260px;background:#8b5cf6;top:-70px;right:-60px;"></div>
        <div class="slide-bg-shape" style="width:200px;height:200px;background:#c3ff3d;bottom:-50px;left:-40px;opacity:0.25;"></div>
        <div class="slide-content">
          <div class="slide-kicker reveal reveal-1">T3 CODE // WRAPPED</div>
          <h2 class="slide-title reveal reveal-2">You didn&rsquo;t just code.<br/>You ran a control plane.</h2>
          <p class="slide-lead reveal reveal-3">
            We crunched your <strong>${escapeHtml(r.format)}</strong> locally in your browser.
            Here&rsquo;s what your coding agent era actually looked like.
          </p>
          <div class="mini-grid reveal reveal-4" style="margin-top:auto;">
            <div class="mini-box">
              <div class="mini-label">${r.isUsageOnly ? "API Records" : "Total Turns"}</div>
              <div class="mini-value" data-count="${r.totalTurns}">${r.totalTurns.toLocaleString()}</div>
              <div class="mini-sub">${r.isUsageOnly ? `${r.threadCount} sessions logged` : `${r.userTurns} yours · ${r.assistantTurns} agent`}</div>
            </div>
            <div class="mini-box">
              <div class="mini-label">Tokens Flowed</div>
              <div class="mini-value">${escapeHtml(r.totalTokensFormatted)}</div>
              <div class="mini-sub">${r.activeDays > 0 ? `Across ${r.activeDays} active day${r.activeDays === 1 ? "" : "s"}` : "Pure unfiltered context"}</div>
            </div>
          </div>
          <div class="fun-callout reveal reveal-5">
            Tap right or press <strong>→</strong> to unwrap your stats.
          </div>
        </div>
      `
    });

    // 2. VOLUME & SCALE SLIDE
    const usageExtra = r.usage
      ? `
        <div class="mini-box">
          <div class="mini-label">Est. Spend</div>
          <div class="mini-value">$${r.usage.costUsd.toFixed(2)}</div>
          <div class="mini-sub">API-equivalent value</div>
        </div>
        <div class="mini-box">
          <div class="mini-label">Cache Saved</div>
          <div class="mini-value" style="color:#c3ff3d;">$${r.usage.cacheSavingsUsd.toFixed(2)}</div>
          <div class="mini-sub">Prompt caching FTW</div>
        </div>`
      : `
        <div class="mini-box">
          <div class="mini-label">Total Words</div>
          <div class="mini-value" data-count="${r.totalWords}">${r.totalWords.toLocaleString()}</div>
          <div class="mini-sub">Avg ${r.avgUserWords} words / prompt</div>
        </div>
        <div class="mini-box">
          <div class="mini-label">Code &amp; Tools</div>
          <div class="mini-value">${r.codeBlockCount + r.toolCallCount}</div>
          <div class="mini-sub">${r.codeBlockCount} code blocks · ${r.toolCallCount} tool calls</div>
        </div>`;

    slides.push({
      id: "volume",
      label: "02 // VOLUME",
      theme: "theme-volume",
      render: () => `
        <div class="slide-bg-shape" style="width:240px;height:240px;background:#22d3ee;top:-60px;left:-60px;"></div>
        <div class="slide-content">
          <div class="slide-kicker reveal reveal-1">THE SCALE OF YOUR SESSIONS</div>
          <h2 class="slide-title reveal reveal-2">You pushed serious context.</h2>
          <div class="reveal reveal-3" style="margin:6px 0;">
            <div class="big-stat-number">${escapeHtml(r.totalTokensFormatted)}</div>
            <div class="big-stat-unit">${r.usage ? "EXACT TOKENS PROCESSED" : "ESTIMATED TOKENS EXCHANGED"}</div>
          </div>
          <div class="mini-grid reveal reveal-4">
            ${usageExtra}
          </div>
          <div class="fun-callout reveal reveal-5" style="margin-top:auto;">
            ${escapeHtml(r.funEquivalent)}
          </div>
        </div>
      `
    });

    // 3. RHYTHM OR PROMPT CADENCE SLIDE
    if (r.hasHours) {
      const maxH = Math.max(1, ...r.hours);
      const barsHtml = r.hours
        .map((c, h) => {
          const pct = Math.max(6, Math.round((c / maxH) * 100));
          const isPeak = h === r.peakHour;
          return `<div class="hour-bar ${isPeak ? "peak" : ""}" style="height:${pct}%" title="${h}:00 — ${c} events"></div>`;
        })
        .join("");

      slides.push({
        id: "rhythm",
        label: "03 // RHYTHM",
        theme: "theme-rhythm",
        render: () => `
          <div class="slide-bg-shape" style="width:240px;height:240px;background:#f43f5e;bottom:-60px;right:-60px;"></div>
          <div class="slide-content">
            <div class="slide-kicker reveal reveal-1">CIRCADIAN CODING RHYTHM</div>
            <h2 class="slide-title reveal reveal-2">${escapeHtml(r.chrono.badge)}</h2>
            <p class="slide-lead reveal reveal-3">${escapeHtml(r.chrono.headline)}</p>
            <div class="reveal reveal-4">
              <div class="hour-chart">${barsHtml}</div>
              <div class="hour-axis"><span>12A</span><span>6A</span><span>12P</span><span>6P</span><span>11P</span></div>
            </div>
            <div class="mini-grid reveal reveal-4">
              <div class="mini-box">
                <div class="mini-label">Peak Hour</div>
                <div class="mini-value">${escapeHtml(r.peakHourLabel)}</div>
              </div>
              <div class="mini-box">
                <div class="mini-label">After-Dark Share</div>
                <div class="mini-value">${Math.round(r.nightShare * 100)}%</div>
              </div>
            </div>
            <div class="fun-callout reveal reveal-5" style="margin-top:auto;">
              ${escapeHtml(r.chrono.detail)}
            </div>
          </div>
        `
      });
    } else {
      const maxB = Math.max(1, ...r.lengthBuckets.map((b) => b.count));
      const cadenceBars = r.lengthBuckets
        .map(
          (b) => `
          <div class="bar-row">
            <div class="bar-row-top">
              <span>${escapeHtml(b.label)}</span>
              <span class="bar-row-meta">${b.count} prompts</span>
            </div>
            <div class="bar-track"><div class="bar-fill" style="width:${Math.max(4, Math.round((b.count / maxB) * 100))}%"></div></div>
          </div>`
        )
        .join("");

      slides.push({
        id: "rhythm",
        label: "03 // CADENCE",
        theme: "theme-rhythm",
        render: () => `
          <div class="slide-bg-shape" style="width:240px;height:240px;background:#f43f5e;bottom:-60px;right:-60px;"></div>
          <div class="slide-content">
            <div class="slide-kicker reveal reveal-1">YOUR PROMPTING CADENCE</div>
            <h2 class="slide-title reveal reveal-2">${r.avgUserWords <= 15 ? "Short. Sharp. Lethal." : r.avgUserWords >= 40 ? "Full-Spec Architect." : "Crisp & Surgical."}</h2>
            <p class="slide-lead reveal reveal-3">Your average prompt weighed in at <strong>${r.avgUserWords} words</strong>.</p>
            <div class="bar-list reveal reveal-4">${cadenceBars}</div>
            <div class="fun-callout reveal reveal-5" style="margin-top:auto;">
              ${r.avgUserWords <= 15
                ? "You trust your agents to read your mind — and somehow it usually works."
                : "You give clear constraints so the agent nails the diff on pass one."}
            </div>
          </div>
        `
      });
    }

    // 4. AGENTS & STACK DNA SLIDE
    const agentList = r.topAgents.length
      ? r.topAgents
      : [{ name: "T3 Control Plane", count: 1 }];
    const maxA = Math.max(1, ...agentList.map((a) => a.count));
    const agentsHtml = agentList
      .slice(0, 4)
      .map(
        (a, idx) => `
        <div class="bar-row">
          <div class="bar-row-top">
            <span>#${idx + 1} ${escapeHtml(a.name)}</span>
            <span class="bar-row-meta">${r.usage ? T3Analyzer.formatCompact(a.count) + " tok" : a.count + "×"}</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(10, Math.round((a.count / maxA) * 100))}%"></div></div>
        </div>`
      )
      .join("");

    const stackTags = r.topStack.length
      ? r.topStack.map((s, i) => `<span class="word-tag ${i === 0 ? "top" : ""}">${escapeHtml(s.name)}</span>`).join("")
      : r.topModels.length
      ? r.topModels.map((m, i) => `<span class="word-tag ${i === 0 ? "top" : ""}">${escapeHtml(m.name)}</span>`).join("")
      : `<span class="word-tag top">Full-Stack Chaos</span>`;

    const filesLine = r.topFiles.length
      ? `Most-mentioned files: <strong>${r.topFiles.map((f) => escapeHtml(f.name)).join(", ")}</strong>`
      : r.topModels.length
      ? `Top models: <strong>${r.topModels.slice(0, 2).map((m) => escapeHtml(m.name)).join(" · ")}</strong>`
      : `One interface, every agent in sync.`;

    slides.push({
      id: "agents",
      label: "04 // ROSTER",
      theme: "theme-agents",
      render: () => `
        <div class="slide-bg-shape" style="width:240px;height:240px;background:#10b981;top:-50px;right:-60px;"></div>
        <div class="slide-content">
          <div class="slide-kicker reveal reveal-1">AGENT ROSTER &amp; STACK DNA</div>
          <h2 class="slide-title reveal reveal-2">Your go-to crew:<br/>${escapeHtml(agentList[0].name)}.</h2>
          <div class="bar-list reveal reveal-3">${agentsHtml}</div>
          <div class="reveal reveal-4">
            <div class="mini-label" style="margin-bottom:8px;">${r.topStack.length ? "Top Stack Signals" : "Top Models"}</div>
            <div class="tag-cloud">${stackTags}</div>
          </div>
          <div class="fun-callout reveal reveal-5" style="margin-top:auto;">
            ${filesLine}
          </div>
        </div>
      `
    });

    // 5. POLITENESS VS CHAOS & VOCABULARY
    const vibeComment =
      r.politenessScore >= 65 && r.chaosScore < 55
        ? "Impeccably polite. You say 'please' to a CLI tool and the robots will remember."
        : r.chaosScore >= 60
        ? "High-voltage debugging energy. Several stack traces were harmed in the making of this chat."
        : "Balanced operator energy — calm when it works, spicy when a test flakes.";

    const wordTags = r.topWords.length
      ? r.topWords
          .map((w, i) => `<span class="word-tag ${i < 2 ? "top" : ""}">${escapeHtml(w.word)} <small style="opacity:.7">×${w.count}</small></span>`)
          .join("")
      : `<span class="word-tag top">ship</span><span class="word-tag">diff</span><span class="word-tag">tokens</span>`;

    slides.push({
      id: "vibe",
      label: "05 // VIBE CHECK",
      theme: "theme-vibe",
      render: () => `
        <div class="slide-bg-shape" style="width:260px;height:260px;background:#fb923c;bottom:-70px;left:-60px;"></div>
        <div class="slide-content">
          <div class="slide-kicker reveal reveal-1">PROMPTING VIBE CHECK</div>
          <h2 class="slide-title reveal reveal-2">Polite diplomat or chaos goblin?</h2>
          <div class="mini-grid reveal reveal-3">
            <div class="mini-box">
              <div class="mini-label">Politeness</div>
              <div class="mini-value">${r.politenessScore}<span style="font-size:14px;opacity:.7">/100</span></div>
              <div class="mini-sub">${r.politeHits} please / thanks</div>
            </div>
            <div class="mini-box">
              <div class="mini-label">Chaos Index</div>
              <div class="mini-value">${r.chaosScore}<span style="font-size:14px;opacity:.7">/100</span></div>
              <div class="mini-sub">${r.chaosHits} panic / bug signals</div>
            </div>
          </div>
          <div class="reveal reveal-4">
            <div class="mini-label" style="margin-bottom:8px;">Signature Vocabulary</div>
            <div class="tag-cloud">${wordTags}</div>
          </div>
          <div class="fun-callout reveal reveal-5" style="margin-top:auto;">
            ${escapeHtml(vibeComment)}
          </div>
        </div>
      `
    });

    // 6. THREAD MISSIONS & NOTABLE QUOTES
    const intentList = r.intents.length
      ? r.intents.slice(0, 4)
      : [{ name: "Feature Building", count: 5 }, { name: "Bug Squashing", count: 3 }];
    const maxI = Math.max(1, ...intentList.map((i) => i.count));
    const intentsHtml = intentList
      .map(
        (it) => `
        <div class="bar-row">
          <div class="bar-row-top">
            <span>${escapeHtml(it.name)}</span>
            <span class="bar-row-meta">${it.count} signals</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.max(12, Math.round((it.count / maxI) * 100))}%"></div></div>
        </div>`
      )
      .join("");

    const quoteBlock = r.spiciestPrompt
      ? `<div class="quote-box reveal reveal-4"><div class="quote-label">Peak Drama Prompt</div>&ldquo;${escapeHtml(r.spiciestPrompt)}&rdquo;</div>`
      : r.shortestPrompt
      ? `<div class="quote-box reveal reveal-4"><div class="quote-label">Shortest Prompt</div>&ldquo;${escapeHtml(r.shortestPrompt)}&rdquo;</div>`
      : `<div class="fun-callout reveal reveal-4">Tip: Paste a full T3 Code chat transcript to unlock your funniest &amp; shortest prompt quotes!</div>`;

    slides.push({
      id: "missions",
      label: "06 // MISSIONS",
      theme: "theme-chaos",
      render: () => `
        <div class="slide-bg-shape" style="width:240px;height:240px;background:#38bdf8;top:-60px;left:-60px;"></div>
        <div class="slide-content">
          <div class="slide-kicker reveal reveal-1">HOW YOU SPENT YOUR THREADS</div>
          <h2 class="slide-title reveal reveal-2">#1 Mode:<br/>${escapeHtml(r.topIntent)}.</h2>
          <div class="bar-list reveal reveal-3">${intentsHtml}</div>
          ${quoteBlock}
          ${r.shortestPrompt && r.spiciestPrompt && r.shortestPrompt !== r.spiciestPrompt
            ? `<div class="quote-box reveal reveal-5" style="margin-top:auto;"><div class="quote-label">Shortest Prompt</div>&ldquo;${escapeHtml(r.shortestPrompt)}&rdquo;</div>`
            : ""}
        </div>
      `
    });

    // 7. ARCHETYPE REVEAL
    const statBarsHtml = r.statBars
      .map(
        (s) => `
        <div class="bar-row">
          <div class="bar-row-top">
            <span>${escapeHtml(s.label)}</span>
            <span class="bar-row-meta">${s.value}%</span>
          </div>
          <div class="bar-track"><div class="bar-fill" style="width:${s.value}%"></div></div>
        </div>`
      )
      .join("");

    slides.push({
      id: "archetype",
      label: "07 // ARCHETYPE",
      theme: "theme-archetype",
      confetti: true,
      render: () => `
        <div class="slide-content">
          <div class="archetype-pill reveal reveal-1">YOUR T3 CODE ARCHETYPE</div>
          <h2 class="archetype-name reveal reveal-2">${r.archetype.emoji} ${escapeHtml(r.archetype.name)}</h2>
          <p class="slide-lead reveal reveal-3" style="font-weight:600;opacity:0.92;">${escapeHtml(r.archetype.tagline)}</p>
          <div class="bar-list reveal reveal-4">${statBarsHtml}</div>
          <div class="fun-callout reveal reveal-5" style="margin-top:auto;">
            <strong>Roast:</strong> ${escapeHtml(r.archetype.roast)}<br/>
            <span style="color:#c3ff3d;font-size:12px;font-family:var(--font-mono);">SUPERPOWER: ${escapeHtml(r.archetype.superpower.toUpperCase())}</span>
          </div>
        </div>
      `
    });

    // 8. SHAREABLE SUMMARY POSTER
    const topAgentName = r.topAgents.length ? r.topAgents[0].name : "T3 Code";
    const topStackName = r.topStack.length ? r.topStack[0].name : (r.topModels.length ? r.topModels[0].name : r.topIntent);

    slides.push({
      id: "summary",
      label: "08 // SHARE",
      theme: "theme-summary",
      confetti: true,
      render: () => `
        <div class="slide-bg-shape" style="width:240px;height:240px;background:#c3ff3d;top:-90px;right:-70px;opacity:0.2;"></div>
        <div class="slide-content">
          <div class="slide-kicker reveal reveal-1">YOUR WRAPPED RECEIPT</div>
          <div class="poster-preview reveal reveal-2">
            <div class="poster-top">
              <span class="brand-lockup"><span class="t3-badge t3-badge-sm">T3</span><span style="font-family:var(--font-mono);font-size:11px;opacity:.8;">T3 CODE WRAPPED</span></span>
              <span style="font-family:var(--font-mono);font-size:11px;color:#c3ff3d;">yash0.in/t3</span>
            </div>
            <div>
              <div style="font-family:var(--font-mono);font-size:10px;opacity:.65;letter-spacing:.12em;">ARCHETYPE</div>
              <div class="poster-archetype">${r.archetype.emoji} ${escapeHtml(r.archetype.name)}</div>
            </div>
            <div class="poster-stats">
              <div class="poster-stat">
                <span>Tokens Flowed</span>
                <strong>${escapeHtml(r.totalTokensFormatted)}</strong>
              </div>
              <div class="poster-stat">
                <span>Top Agent</span>
                <strong>${escapeHtml(topAgentName)}</strong>
              </div>
              <div class="poster-stat">
                <span>Top Stack / Mode</span>
                <strong>${escapeHtml(topStackName)}</strong>
              </div>
              <div class="poster-stat">
                <span>${r.hasHours ? "Peak Hour" : "Politeness"}</span>
                <strong>${r.hasHours ? escapeHtml(r.peakHourLabel) : r.politenessScore + "/100"}</strong>
              </div>
            </div>
            <div style="font-size:12px;opacity:.78;line-height:1.45;">
              &ldquo;${escapeHtml(r.archetype.roast)}&rdquo;
            </div>
          </div>

          <div class="poster-actions reveal reveal-3" style="margin-top:auto;">
            <button type="button" class="btn-primary" data-action="download-png">Download PNG</button>
            <button type="button" class="btn-ghost" data-action="copy-summary">Copy Summary</button>
          </div>
        </div>
      `
    });

    return slides;
  }

  // ==================== STORY PLAYER ====================
  function renderProgressBars() {
    progressBars.innerHTML = currentSlides
      .map(
        (s, idx) => `
        <button type="button" class="progress-track ${idx < slideIndex ? "done" : idx === slideIndex ? "active" : ""}" data-slide-idx="${idx}" aria-label="Go to slide ${idx + 1}" style="--slide-duration:${SLIDE_DURATION_MS}ms">
          <div class="progress-fill"></div>
        </button>`
      )
      .join("");

    progressBars.querySelectorAll(".progress-track").forEach((btn) => {
      btn.addEventListener("click", () => {
        goToSlide(Number(btn.dataset.slideIdx));
      });
    });
  }

  function animateCounters(container) {
    container.querySelectorAll("[data-count]").forEach((el) => {
      const target = Number(el.dataset.count || 0);
      if (!Number.isFinite(target) || target <= 1) return;
      const start = performance.now();
      const duration = 700;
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
    slideTimer = setTimeout(() => {
      goToSlide(slideIndex + 1);
    }, SLIDE_DURATION_MS);
  }

  function goToSlide(idx) {
    if (!currentSlides.length) return;
    slideIndex = Math.max(0, Math.min(currentSlides.length - 1, idx));
    const slide = currentSlides[slideIndex];

    storyLabel.textContent = slide.label;
    prevBtn.disabled = slideIndex === 0;
    nextBtn.disabled = slideIndex === currentSlides.length - 1;

    renderProgressBars();

    storyStage.innerHTML = `<article class="slide-card ${slide.theme}">${slide.render()}</article>`;
    animateCounters(storyStage);
    bindSlideActions(storyStage);

    if (slide.confetti) {
      fireConfetti();
    }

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
      .map((s) => `<article class="slide-card ${s.theme}">${s.render()}</article>`)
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

  // ==================== SHAREABLE COPY & PNG EXPORT ====================
  function copySummaryText() {
    if (!currentReport) return;
    const r = currentReport;
    const topAgent = r.topAgents.length ? r.topAgents[0].name : "T3 Code";
    const topStack = r.topStack.length ? r.topStack[0].name : r.topIntent;
    const lines = [
      `T3 Code Wrapped ⚡`,
      `Archetype: ${r.archetype.emoji} ${r.archetype.name}`,
      `Tokens flowed: ${r.totalTokensFormatted} (${r.totalTurns.toLocaleString()} turns)`,
      `Top Agent: ${topAgent} · Top Stack: ${topStack}`,
      r.hasHours
        ? `Peak Hour: ${r.peakHourLabel} (${r.chrono.badge})`
        : `Politeness: ${r.politenessScore}/100 · Chaos: ${r.chaosScore}/100`,
      `"${r.archetype.roast}"`,
      `Unwrap yours -> https://yash0.in/t3`
    ];
    const text = lines.join("\n");
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast("Wrapped summary copied!"));
    } else {
      showToast("Copy unavailable in this browser");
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

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, 1080, 1350);
    bg.addColorStop(0, "#12101f");
    bg.addColorStop(0.55, "#09090d");
    bg.addColorStop(1, "#0d1610");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1080, 1350);

    // Ambient glow blobs
    const g1 = ctx.createRadialGradient(880, 180, 20, 880, 180, 420);
    g1.addColorStop(0, "rgba(195, 255, 61, 0.28)");
    g1.addColorStop(1, "rgba(195, 255, 61, 0)");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, 1080, 1350);

    const g2 = ctx.createRadialGradient(180, 1140, 20, 180, 1140, 460);
    g2.addColorStop(0, "rgba(139, 92, 246, 0.34)");
    g2.addColorStop(1, "rgba(139, 92, 246, 0)");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, 1080, 1350);

    // Header badge
    roundRect(ctx, 72, 72, 68, 68, 18);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.fillStyle = "#09090b";
    ctx.font = "800 30px monospace";
    ctx.fillText("T3", 88, 117);

    ctx.fillStyle = "#fafafa";
    ctx.font = "700 32px sans-serif";
    ctx.fillText("T3 CODE WRAPPED", 160, 116);

    ctx.fillStyle = "#c3ff3d";
    ctx.font = "700 24px monospace";
    ctx.textAlign = "right";
    ctx.fillText("yash0.in/t3", 1008, 115);
    ctx.textAlign = "left";

    // Archetype hero card
    roundRect(ctx, 72, 184, 936, 330, 34);
    const heroGrad = ctx.createLinearGradient(72, 184, 1008, 514);
    heroGrad.addColorStop(0, "#c3ff3d");
    heroGrad.addColorStop(0.55, "#22d3ee");
    heroGrad.addColorStop(1, "#a855f7");
    ctx.fillStyle = heroGrad;
    ctx.fill();

    ctx.fillStyle = "#09090b";
    ctx.font = "700 22px monospace";
    ctx.fillText("YOUR CODING ARCHETYPE", 112, 244);

    ctx.font = "800 62px sans-serif";
    wrapCanvasText(ctx, `${r.archetype.emoji} ${r.archetype.name}`, 112, 326, 856, 70, 2);

    ctx.font = "600 28px sans-serif";
    wrapCanvasText(ctx, r.archetype.tagline, 112, 434, 856, 36, 2);

    // 4 Stat bento boxes
    const topAgent = r.topAgents.length ? r.topAgents[0].name : "T3 Code";
    const topStack = r.topStack.length ? r.topStack[0].name : (r.topModels.length ? r.topModels[0].name : r.topIntent);
    const boxes = [
      { label: "TOKENS FLOWED", value: r.totalTokensFormatted, sub: `${r.totalTurns.toLocaleString()} turns` },
      { label: "TOP AGENT", value: topAgent, sub: r.topAgents.length > 1 ? `+ ${r.topAgents.length - 1} others` : "Primary driver" },
      { label: "TOP STACK / MODE", value: topStack, sub: r.topIntent },
      {
        label: r.hasHours ? "PEAK CODING HOUR" : "POLITENESS SCORE",
        value: r.hasHours ? r.peakHourLabel : `${r.politenessScore}/100`,
        sub: r.hasHours ? r.chrono.badge : `Chaos ${r.chaosScore}/100`
      }
    ];

    boxes.forEach((b, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const bx = 72 + col * 484;
      const by = 554 + row * 214;
      roundRect(ctx, bx, by, 452, 184, 28);
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#a1a1aa";
      ctx.font = "700 20px monospace";
      ctx.fillText(b.label, bx + 32, by + 50);

      ctx.fillStyle = "#fafafa";
      ctx.font = "800 44px sans-serif";
      wrapCanvasText(ctx, b.value, bx + 32, by + 114, 388, 48, 1);

      ctx.fillStyle = "#c3ff3d";
      ctx.font = "600 22px monospace";
      ctx.fillText(b.sub, bx + 32, by + 154);
    });

    // Stat bars panel
    roundRect(ctx, 72, 990, 936, 250, 28);
    ctx.fillStyle = "rgba(255,255,255,0.05)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.stroke();

    r.statBars.forEach((bar, i) => {
      const y = 1044 + i * 50;
      ctx.fillStyle = "#e4e4e7";
      ctx.font = "700 22px sans-serif";
      ctx.fillText(bar.label, 108, y);

      ctx.fillStyle = "#c3ff3d";
      ctx.font = "700 22px monospace";
      ctx.textAlign = "right";
      ctx.fillText(`${bar.value}%`, 972, y);
      ctx.textAlign = "left";

      roundRect(ctx, 360, y - 16, 530, 16, 8);
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();

      roundRect(ctx, 360, y - 16, Math.max(20, (530 * bar.value) / 100), 16, 8);
      ctx.fillStyle = "#c3ff3d";
      ctx.fill();
    });

    // Footer
    ctx.fillStyle = "#71717a";
    ctx.font = "600 22px monospace";
    ctx.fillText("100% LOCAL · GENERATED AT YASH0.IN/T3", 72, 1300);

    const link = document.createElement("a");
    link.download = "t3-code-wrapped.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
    showToast("Downloaded t3-code-wrapped.png!");
  }

  // ==================== CONFETTI ====================
  function fireConfetti() {
    const ctx = confettiCanvas.getContext("2d");
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;

    const colors = ["#c3ff3d", "#22d3ee", "#a855f7", "#f43f5e", "#fbbf24", "#ffffff"];
    const pieces = Array.from({ length: 70 }, () => ({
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
      if (alive && frame < 140) {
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
    if (e.dataTransfer && e.dataTransfer.files) {
      loadFiles(e.dataTransfer.files);
    }
  });

  prevBtn.addEventListener("click", () => goToSlide(slideIndex - 1));
  nextBtn.addEventListener("click", () => goToSlide(slideIndex + 1));
  toggleAutoBtn.addEventListener("click", toggleAutoPlay);
  gridToggleBtn.addEventListener("click", openGridView);
  resetBtn.addEventListener("click", resetToLanding);
  gridBackStoryBtn.addEventListener("click", openStoryView);
  gridResetBtn.addEventListener("click", resetToLanding);
  gridDownloadBtn.addEventListener("click", downloadPosterPng);

  // Tap left/right edges on mobile inside storyStage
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
})();
