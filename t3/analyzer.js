/* global window */
(function (global) {
  "use strict";

  const STOP_WORDS = new Set([
    "the", "and", "for", "that", "this", "with", "you", "your", "are", "from", "have", "has",
    "was", "were", "will", "would", "could", "should", "can", "cant", "cannot", "not", "but",
    "what", "when", "where", "which", "who", "how", "all", "any", "some", "into", "out", "about",
    "just", "like", "make", "made", "get", "got", "use", "using", "used", "need", "want", "one",
    "two", "also", "then", "than", "them", "they", "their", "there", "here", "been", "being",
    "more", "most", "very", "much", "only", "still", "even", "now", "well", "too", "its", "it's",
    "dont", "don't", "does", "did", "doing", "done", "let", "lets", "let's", "see", "look",
    "know", "think", "really", "actually", "maybe", "sure", "okay", "yes", "yeah", "nope",
    "file", "code", "line", "lines", "work", "works", "working", "thing", "things", "something",
    "anything", "everything", "nothing", "way", "time", "right", "left", "new", "old", "good",
    "great", "nice", "same", "other", "after", "before", "over", "under", "again", "back",
    "still", "going", "trying", "tried", "please", "thanks", "thank", "hey", "hello", "hi",
    "const", "return", "function", "import", "export", "default", "true", "false", "null",
    "undefined", "string", "number", "boolean", "async", "await", "class", "interface", "type",
    "from", "void", "public", "private", "static", "else", "elif", "while", "break", "continue",
    "http", "https", "www", "com", "org", "src", "dist", "app", "index", "main", "data", "value"
  ]);

  const TECH_PATTERNS = [
    { name: "TypeScript", regex: /\b(typescript|tsconfig)\b|\.(ts|tsx)\b|```tsx?\b/gi },
    { name: "React", regex: /\b(react|jsx|tsx|usestate|useeffect|next\.?js|vite)\b/gi },
    { name: "JavaScript", regex: /\b(javascript|node\.?js|npm|pnpm|bun)\b|\.(js|mjs|cjs)\b|```jsx?\b/gi },
    { name: "Python", regex: /\b(python|pytest|fastapi|django|pip|uv|pandas)\b|\.py\b|```py(thon)?\b/gi },
    { name: "Rust", regex: /\b(rust|cargo|crate|tokio|rustc)\b|\.rs\b|```rust\b/gi },
    { name: "Go", regex: /\b(golang|goroutine|go\.mod)\b|\.go\b|```go\b/gi },
    { name: "CSS / Tailwind", regex: /\b(tailwind|css|flexbox|grid|keyframes|scss)\b|\.(css|scss)\b|```css\b/gi },
    { name: "SQL / DB", regex: /\b(sql|postgres|postgresql|sqlite|prisma|drizzle|supabase|mongo)\b|\.sql\b/gi },
    { name: "Git / GitHub", regex: /\b(git|worktree|rebase|cherry-pick|pull request|commit|branch|merge|diff)\b/gi },
    { name: "Shell / CLI", regex: /\b(bash|powershell|zsh|terminal|docker|kubectl|ssh|curl)\b|```(bash|sh|ps1|powershell)\b/gi },
    { name: "Effect-TS", regex: /\b(effect\/schema|effect-ts|effect\.gen)\b/gi },
    { name: "HTML / Web", regex: /\b(html|dom|canvas|svg|websocket|webrtc|fetch|cors)\b|\.html\b/gi }
  ];

  const AGENT_PATTERNS = [
    { name: "Claude Code", regex: /\b(claude|opus|sonnet|haiku|anthropic)\b/gi },
    { name: "Codex", regex: /\b(codex|openai|gpt-?4|gpt-?5|o3|o4-mini)\b/gi },
    { name: "Antigravity", regex: /\b(antigravity)\b/gi },
    { name: "Gemini", regex: /\b(gemini)\b/gi },
    { name: "Cursor", regex: /\b(cursor)\b/gi },
    { name: "Grok Build", regex: /\b(grok)\b/gi },
    { name: "OpenCode", regex: /\b(opencode)\b/gi },
    { name: "Kiro", regex: /\b(kiro)\b/gi },
    { name: "Muse Code", regex: /\b(muse)\b/gi }
  ];

  const POLITE_REGEX = /\b(please|pls|plz|thanks|thank you|thx|ty|appreciate|sorry|apologies|could you|would you|kindly)\b/gi;
  const CHAOS_REGEX = /\b(wtf|wth|why|broken|breaks|broke|failing|failed|error|crash|crashed|bug|bugs|stuck|doesn't work|doesnt work|not working|still failing|revert|undo|disaster|hell|ugh|bruh|bro)\b|[!?]{2,}/gi;

  const INTENT_BUCKETS = [
    { name: "Bug Squashing", regex: /\b(fix|bug|error|crash|fail|failing|broken|debug|trace|issue|exception|null|undefined|nan)\b/gi },
    { name: "Feature Building", regex: /\b(add|build|create|implement|make|new|feature|page|component|endpoint|button|modal|support)\b/gi },
    { name: "Refactoring", regex: /\b(refactor|clean|cleanup|rename|simplify|optimize|perf|performance|split|extract|rewrite)\b/gi },
    { name: "Git & Shipping", regex: /\b(git|commit|push|pr|pull request|merge|branch|worktree|deploy|release|build|cloudflare|vercel)\b/gi },
    { name: "Planning & Arch", regex: /\b(plan|design|architecture|schema|structure|how should|approach|compare|tradeoff|review)\b/gi }
  ];

  function countMatches(text, regex) {
    const m = text.match(regex);
    return m ? m.length : 0;
  }

  function formatHourLabel(h) {
    if (h === 0) return "12 AM";
    if (h < 12) return `${h} AM`;
    if (h === 12) return "12 PM";
    return `${h - 12} PM`;
  }

  function formatCompact(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
    return Math.round(n).toLocaleString();
  }

  function truncateQuote(str, maxLen) {
    const clean = String(str || "").replace(/\s+/g, " ").trim();
    if (clean.length <= maxLen) return clean;
    return clean.slice(0, maxLen - 1).trim() + "…";
  }

  function pickChronoPersona(peakHour, nightShare) {
    if (nightShare >= 0.42 || (peakHour >= 0 && peakHour <= 4)) {
      return {
        badge: "3AM GREMLIN",
        headline: "Sleep is optional. Shipping is not.",
        detail: `Your peak prompt hour was ${formatHourLabel(peakHour)}, with ${Math.round(nightShare * 100)}% of activity happening after dark.`
      };
    }
    if (peakHour >= 21 || peakHour === 23) {
      return {
        badge: "MIDNIGHT ARCHITECT",
        headline: "Your best diffs drop when everyone else logs off.",
        detail: `You hit maximum velocity around ${formatHourLabel(peakHour)}.`
      };
    }
    if (peakHour >= 5 && peakHour <= 9) {
      return {
        badge: "EARLY BIRD BUILDER",
        headline: "Merging PRs before most devs touch coffee.",
        detail: `Peak momentum hit at ${formatHourLabel(peakHour)} — suspiciously disciplined.`
      };
    }
    if (peakHour >= 17 && peakHour <= 20) {
      return {
        badge: "GOLDEN-HOUR SHIPPER",
        headline: "Late afternoon momentum hits different.",
        detail: `Your threads peaked around ${formatHourLabel(peakHour)}.`
      };
    }
    return {
      badge: "DAYLIGHT OPERATOR",
      headline: "Steady, surgical, caffeinated daytime shipping.",
      detail: `Your hottest coding hour was ${formatHourLabel(peakHour)}.`
    };
  }

  function pickFunEquivalent(tokens, words) {
    const books = words / 75000;
    if (tokens >= 5000000) {
      return `That's roughly ${(tokens / 120000).toFixed(1)} full novels worth of context pushed through your agents.`;
    }
    if (books >= 0.5) {
      return `You exchanged ~${books.toFixed(1)} paperback novels worth of prompts & agent replies.`;
    }
    const leftPads = Math.max(1, Math.round(tokens / 140));
    return `Roughly enough tokens to rewrite left-pad ${leftPads.toLocaleString()} times (and still argue about the types).`;
  }

  function determineArchetype(metrics) {
    const scores = [
      {
        id: "2am-architect",
        name: "The 2AM Architect",
        emoji: "🌙",
        tagline: "Runs three worktrees at 1:47 AM and swears 'just one more tweak'.",
        roast: "Your circadian rhythm is held together by terminal logs and sheer willpower.",
        superpower: "Unmatched late-night flow state",
        score: (metrics.hasHours && (metrics.nightShare > 0.35 || metrics.peakHour <= 4 || metrics.peakHour >= 22) ? 45 : 8) +
          (metrics.avgUserWords > 18 ? 15 : 0)
      },
      {
        id: "polite-delegator",
        name: "The Polite Delegator",
        emoji: "🎩",
        tagline: "Says 'please' and 'thank you' to every coding agent like a true diplomat.",
        roast: "When the AI uprising happens, your git history will be Exhibit A for sparing you.",
        superpower: "100% diplomatic prompt engineering",
        score: metrics.politenessScore * 0.68
      },
      {
        id: "chaos-debugger",
        name: "The Chaos Debugger",
        emoji: "🔥",
        tagline: "Fixes one bug, spawns two more, still ships before the deadline.",
        roast: "Half your prompts contain the word 'why' or at least three question marks.",
        superpower: "Refuses to let a red stack trace win",
        score: metrics.chaosScore * 0.72 + (metrics.topIntent === "Bug Squashing" ? 18 : 0)
      },
      {
        id: "one-shot-sniper",
        name: "The One-Shot Sniper",
        emoji: "🎯",
        tagline: "Types 6 words, hits Enter, expects a clean diff and green tests.",
        roast: "Punctuation is bloat. Context is implied. Let the agent figure it out.",
        superpower: "Maximum output per keystroke",
        score: (metrics.avgUserWords > 0 && metrics.avgUserWords <= 14 ? 52 : 10) + (metrics.shortPromptShare * 25)
      },
      {
        id: "spec-novelist",
        name: "The Spec Novelist",
        emoji: "📜",
        tagline: "Writes miniature RFCs directly inside the T3 Code composer.",
        roast: "Your prompts have acceptance criteria, edge cases, and a table of contents.",
        superpower: "Zero ambiguity, surgical first drafts",
        score: (metrics.avgUserWords >= 42 ? 56 : metrics.avgUserWords >= 28 ? 30 : 6)
      },
      {
        id: "polyglot-orchestrator",
        name: "The Polyglot Orchestrator",
        emoji: "🎛️",
        tagline: "Switches models mid-thread and juggles stacks like a control-plane pro.",
        roast: "Why use one agent when Claude can plan it, Codex can patch it, and Gemini can review it?",
        superpower: "Multi-agent mastery",
        score: (metrics.topAgents.length >= 2 ? 44 : 10) + (metrics.topStack.length >= 4 ? 16 : 0)
      },
      {
        id: "diff-whisperer",
        name: "The Diff Whisperer",
        emoji: "⚡",
        tagline: "Lives in worktrees, reviews every hunk, and treats dropped frames as bugs.",
        roast: "You've typed 'git' and 'refactor' more times than your own name this month.",
        superpower: "Relentless codebase hygiene",
        score: (metrics.topIntent === "Refactoring" || metrics.topIntent === "Git & Shipping" ? 48 : 14) +
          (metrics.codeBlockCount >= 5 ? 12 : 0)
      }
    ];

    scores.sort((a, b) => b.score - a.score);
    return scores[0];
  }

  function analyzeParsedData(parsed) {
    const messages = parsed.messages || [];
    const usage = parsed.usageData || null;

    const userMsgs = messages.filter((m) => m.role === "user");
    const assistantMsgs = messages.filter((m) => m.role === "assistant");
    const effectiveUserMsgs = userMsgs.length ? userMsgs : messages;

    const allText = messages.map((m) => m.text).join("\n");
    const userText = effectiveUserMsgs.map((m) => m.text).join("\n");

    // Word / char / token metrics
    const totalChars = allText.length;
    const totalWords = allText.trim() ? allText.trim().split(/\s+/).length : 0;
    const userWordsList = effectiveUserMsgs.map((m) => (m.text.trim() ? m.text.trim().split(/\s+/).length : 0));
    const userWordsTotal = userWordsList.reduce((a, b) => a + b, 0);
    const avgUserWords = effectiveUserMsgs.length ? Math.round(userWordsTotal / effectiveUserMsgs.length) : 0;

    let explicitTokens = messages.reduce((sum, m) => sum + (m.tokens || 0), 0);
    let totalTokens = usage ? usage.totalTokens : explicitTokens || Math.round(totalChars / 4);
    const totalTurns = usage ? usage.records : messages.length;
    const codeBlockCount = Math.floor((allText.match(/```/g) || []).length / 2);
    const toolCallCount =
      messages.reduce((sum, m) => sum + (m.toolCalls || 0), 0) +
      (allText.match(/\[tool:[^\]]+\]/g) || []).length;

    // Hours & dates
    const hours = usage && usage.hasHours ? usage.hours.slice() : new Array(24).fill(0);
    let hasHours = Boolean(usage && usage.hasHours);
    const daySet = new Set(usage ? Object.keys(usage.days) : []);

    for (const m of messages) {
      if (m.timestamp instanceof Date && !Number.isNaN(m.timestamp.getTime())) {
        hours[m.timestamp.getHours()] += 1;
        hasHours = true;
        const isoDay = m.timestamp.toISOString().slice(0, 10);
        daySet.add(isoDay);
      }
    }

    const totalHourHits = hours.reduce((a, b) => a + b, 0);
    let peakHour = 14;
    let peakHourCount = 0;
    hours.forEach((c, h) => {
      if (c > peakHourCount) {
        peakHourCount = c;
        peakHour = h;
      }
    });
    const nightHits = hours[22] + hours[23] + hours[0] + hours[1] + hours[2] + hours[3] + hours[4];
    const nightShare = totalHourHits > 0 ? nightHits / totalHourHits : 0;

    // Prompt length buckets (used when no timestamps OR as bonus stats)
    const lengthBuckets = [
      { label: "Micro (<8 words)", count: 0 },
      { label: "Crisp (8–25 words)", count: 0 },
      { label: "Detailed (26–75 words)", count: 0 },
      { label: "Mega-Spec (75+ words)", count: 0 }
    ];
    for (const w of userWordsList) {
      if (w < 8) lengthBuckets[0].count++;
      else if (w <= 25) lengthBuckets[1].count++;
      else if (w <= 75) lengthBuckets[2].count++;
      else lengthBuckets[3].count++;
    }
    const shortPromptShare = userWordsList.length ? lengthBuckets[0].count / userWordsList.length : 0;

    // Agents & Models
    const agentCounts = {};
    if (usage) {
      Object.entries(usage.providers).forEach(([k, v]) => {
        agentCounts[k] = (agentCounts[k] || 0) + v;
      });
    }
    for (const m of messages) {
      if (m.provider) {
        agentCounts[m.provider] = (agentCounts[m.provider] || 0) + 2;
      }
    }
    for (const pat of AGENT_PATTERNS) {
      const hits = countMatches(allText, pat.regex);
      if (hits > 0) {
        agentCounts[pat.name] = (agentCounts[pat.name] || 0) + hits;
      }
    }
    const topAgents = Object.entries(agentCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    const modelCounts = usage ? { ...usage.models } : {};
    for (const m of messages) {
      if (m.model) {
        modelCounts[m.model] = (modelCounts[m.model] || 0) + 1;
      }
    }
    const topModels = Object.entries(modelCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, count]) => ({ name, count }));

    // Tech stack
    const stackCounts = [];
    for (const tech of TECH_PATTERNS) {
      const hits = countMatches(allText, tech.regex);
      if (hits > 0) stackCounts.push({ name: tech.name, count: hits });
    }
    stackCounts.sort((a, b) => b.count - a.count);
    const topStack = stackCounts.slice(0, 5);

    // Top files mentioned
    const fileMatches = allText.match(/\b[\w-]+\.(?:tsx?|jsx?|py|rs|go|css|scss|html|json|md|sql|sh|yml|yaml|toml)\b/gi) || [];
    const fileMap = {};
    for (const f of fileMatches) {
      const key = f.toLowerCase();
      fileMap[key] = (fileMap[key] || 0) + 1;
    }
    const topFiles = Object.entries(fileMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, count]) => ({ name, count }));

    // Politeness & Chaos
    const politeHits = countMatches(userText, POLITE_REGEX);
    const chaosHits = countMatches(userText, CHAOS_REGEX);
    const baseTurnCount = Math.max(1, effectiveUserMsgs.length);

    const politenessScore = usage && !messages.length
      ? 68
      : Math.min(100, Math.round((politeHits / baseTurnCount) * 85 + (politeHits > 0 ? 18 : 6)));
    const chaosScore = usage && !messages.length
      ? 42
      : Math.min(100, Math.round((chaosHits / baseTurnCount) * 58 + (chaosHits > 0 ? 14 : 5)));

    // Top vocabulary from user prompts
    const wordFreq = {};
    const cleanedWords = userText
      .replace(/```[\s\S]*?```/g, " ")
      .toLowerCase()
      .match(/[a-z][a-z0-9-]{2,}/g) || [];
    for (const w of cleanedWords) {
      if (STOP_WORDS.has(w) || /^\d+$/.test(w)) continue;
      wordFreq[w] = (wordFreq[w] || 0) + 1;
    }
    const topWords = Object.entries(wordFreq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([word, count]) => ({ word, count }));

    // Intents
    const intents = INTENT_BUCKETS.map((b) => ({
      name: b.name,
      count: countMatches(userText || allText, b.regex)
    }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count);
    const topIntent = intents.length ? intents[0].name : "Feature Building";

    // Notable quotes
    let shortestPrompt = null;
    let longestPrompt = null;
    let spiciestPrompt = null;
    let maxChaosInMsg = 0;

    for (const m of effectiveUserMsgs) {
      const clean = m.text.replace(/```[\s\S]*?```/g, "[code]").trim();
      if (!clean) continue;
      if (!shortestPrompt || clean.length < shortestPrompt.length) {
        if (clean.length >= 2) shortestPrompt = clean;
      }
      if (!longestPrompt || clean.length > longestPrompt.length) {
        longestPrompt = clean;
      }
      const c = countMatches(clean, CHAOS_REGEX);
      if (c > maxChaosInMsg) {
        maxChaosInMsg = c;
        spiciestPrompt = clean;
      }
    }

    const chrono = pickChronoPersona(peakHour, nightShare);

    const archetype = determineArchetype({
      hasHours,
      nightShare,
      peakHour,
      avgUserWords,
      politenessScore,
      chaosScore,
      shortPromptShare,
      topAgents,
      topStack,
      topIntent,
      codeBlockCount
    });

    const statBars = [
      { label: "Politeness", value: politenessScore },
      { label: "Chaos Tolerance", value: Math.max(20, chaosScore) },
      { label: "Prompt Precision", value: Math.min(98, Math.max(28, 35 + Math.min(55, avgUserWords))) },
      {
        label: hasHours ? "Night-Owl Energy" : "Shipping Velocity",
        value: hasHours
          ? Math.min(99, Math.max(15, Math.round(nightShare * 115 + 15)))
          : Math.min(99, Math.max(38, Math.round(Math.min(100, totalTurns * 4 + codeBlockCount * 5))))
      }
    ];

    return {
      format: parsed.format,
      isUsageOnly: Boolean(usage && messages.length === 0),
      usage,
      threadCount: parsed.threadCount || 1,
      totalTurns,
      userTurns: userMsgs.length,
      assistantTurns: assistantMsgs.length,
      totalWords,
      totalChars,
      totalTokens,
      totalTokensFormatted: formatCompact(totalTokens),
      avgUserWords,
      codeBlockCount,
      toolCallCount,
      activeDays: daySet.size,
      hours,
      hasHours,
      peakHour,
      peakHourLabel: formatHourLabel(peakHour),
      nightShare,
      chrono,
      lengthBuckets,
      topAgents,
      topModels,
      topStack,
      topFiles,
      politenessScore,
      politeHits,
      chaosScore,
      chaosHits,
      topWords,
      intents,
      topIntent,
      shortestPrompt: shortestPrompt ? truncateQuote(shortestPrompt, 90) : null,
      longestPrompt: longestPrompt ? truncateQuote(longestPrompt, 150) : null,
      spiciestPrompt: spiciestPrompt ? truncateQuote(spiciestPrompt, 130) : null,
      funEquivalent: pickFunEquivalent(totalTokens, totalWords),
      archetype,
      statBars
    };
  }

  global.T3Analyzer = {
    analyzeParsedData,
    formatCompact
  };
})(window);
