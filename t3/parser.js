/* global window */
(function (global) {
  "use strict";

  const USER_ROLES = new Set(["user", "human", "you", "me", "prompt", "author", "dev", "developer"]);
  const ASSISTANT_ROLES = new Set([
    "assistant", "ai", "model", "bot", "t3", "t3 code", "claude", "claude code",
    "codex", "gpt", "chatgpt", "gemini", "antigravity", "cursor", "grok",
    "opencode", "kiro", "pi", "muse", "agent", "system-assistant"
  ]);

  function normalizeRole(raw) {
    if (!raw) return "unknown";
    const cleaned = String(raw).trim().toLowerCase().replace(/[*_#`:\[\]()]/g, "").trim();
    if (USER_ROLES.has(cleaned)) return "user";
    if (ASSISTANT_ROLES.has(cleaned)) return "assistant";
    if (/^(user|you|human|me)\b/.test(cleaned)) return "user";
    if (/^(assistant|claude|codex|gemini|gpt|cursor|grok|opencode|antigravity|agent|t3|ai|model)\b/.test(cleaned)) {
      return "assistant";
    }
    return "unknown";
  }

  function extractProviderFromLabel(raw) {
    if (!raw) return null;
    const s = String(raw).toLowerCase();
    if (s.includes("claude") || s.includes("opus") || s.includes("sonnet") || s.includes("haiku")) return "Claude Code";
    if (s.includes("codex") || s.includes("gpt") || s.includes("o3") || s.includes("o4")) return "Codex";
    if (s.includes("antigravity")) return "Antigravity";
    if (s.includes("gemini")) return "Gemini";
    if (s.includes("cursor")) return "Cursor";
    if (s.includes("grok")) return "Grok Build";
    if (s.includes("opencode")) return "OpenCode";
    if (s.includes("kiro")) return "Kiro";
    if (s.includes("muse")) return "Muse Code";
    if (/\bpi\b/.test(s)) return "Pi";
    return null;
  }

  function extractTextFromContent(content) {
    if (content == null) return "";
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .map((part) => {
          if (typeof part === "string") return part;
          if (!part || typeof part !== "object") return "";
          if (typeof part.text === "string") return part.text;
          if (typeof part.content === "string") return part.content;
          if (part.type === "tool_use" || part.type === "tool_call") {
            return `[tool:${part.name || part.toolName || "call"}]`;
          }
          if (part.type === "thinking" && typeof part.thinking === "string") {
            return "";
          }
          return "";
        })
        .filter(Boolean)
        .join("\n");
    }
    if (typeof content === "object") {
      if (typeof content.text === "string") return content.text;
      if (typeof content.parts !== "undefined") return extractTextFromContent(content.parts);
      if (typeof content.content !== "undefined") return extractTextFromContent(content.content);
    }
    return "";
  }

  function parseTimestamp(val) {
    if (val == null || val === "") return null;
    if (typeof val === "number") {
      const ms = val < 1e12 ? val * 1000 : val;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const str = String(val).trim();
    if (!str) return null;
    const direct = new Date(str);
    if (!Number.isNaN(direct.getTime())) return direct;
    // Handle time-only like "02:14 AM" or "23:45"
    const timeOnly = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (timeOnly) {
      let h = parseInt(timeOnly[1], 10);
      const m = parseInt(timeOnly[2], 10);
      const ampm = timeOnly[4] ? timeOnly[4].toLowerCase() : null;
      if (ampm === "pm" && h < 12) h += 12;
      if (ampm === "am" && h === 12) h = 0;
      const d = new Date();
      d.setHours(h, m, 0, 0);
      return d;
    }
    return null;
  }

  function extractInlineTimestamp(line) {
    // ISO date-time
    const iso = line.match(/\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\b/);
    if (iso) return parseTimestamp(iso[1]);
    // Bracketed or trailing time e.g. [11:42 PM] or (02:15)
    const clock = line.match(/[\[(]\s*(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)\s*[\])]/i);
    if (clock) return parseTimestamp(clock[1]);
    return null;
  }

  function parseUsageJson(obj) {
    const buckets = Array.isArray(obj.buckets)
      ? obj.buckets
      : obj.usage && Array.isArray(obj.usage.buckets)
      ? obj.usage.buckets
      : null;
    if (!buckets || !buckets.length) return null;

    const first = buckets[0];
    if (!first || typeof first !== "object" || (!first.totals && first.costUsd == null && !first.provider)) {
      return null;
    }

    const usageData = {
      totalTokens: 0,
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      costUsd: 0,
      cacheSavingsUsd: 0,
      sessions: 0,
      records: 0,
      providers: {},
      models: {},
      days: {},
      hours: new Array(24).fill(0),
      hasHours: false
    };

    for (const b of buckets) {
      const t = b.totals || {};
      const uncached = Number(t.uncachedInputTokens || 0);
      const cached = Number(t.cachedInputTokens || 0);
      const cacheCreate = Number(t.cacheCreationTokens || 0);
      const out = Number(t.outputTokens || 0);
      const reasoning = Number(t.reasoningTokens || 0);
      const bucketTokens = uncached + cached + cacheCreate + out;

      usageData.inputTokens += uncached + cached + cacheCreate;
      usageData.cachedInputTokens += cached;
      usageData.outputTokens += out;
      usageData.reasoningTokens += reasoning;
      usageData.totalTokens += bucketTokens;
      usageData.costUsd += Number(b.costUsd || 0);
      usageData.cacheSavingsUsd += Number(b.cacheSavingsUsd || 0);
      usageData.sessions += Number(b.sessions || 0);
      usageData.records += Number(b.records || 1);

      const prov = extractProviderFromLabel(b.provider) || b.provider || "Unknown";
      usageData.providers[prov] = (usageData.providers[prov] || 0) + (bucketTokens || Number(b.records || 1));

      if (b.model) {
        usageData.models[b.model] = (usageData.models[b.model] || 0) + (bucketTokens || Number(b.records || 1));
      }
      if (b.day) {
        usageData.days[b.day] = (usageData.days[b.day] || 0) + (Number(b.records || 1));
      }
      if (b.hourStart) {
        const d = parseTimestamp(b.hourStart);
        if (d) {
          usageData.hours[d.getHours()] += Number(b.records || 1);
          usageData.hasHours = true;
        }
      }
    }

    return {
      format: "T3 Usage JSON",
      messages: [],
      usageData,
      threadCount: usageData.sessions || Object.keys(usageData.days).length || 1
    };
  }

  function extractMessagesFromJsonObject(obj) {
    const out = [];
    let threadCount = 0;

    function pushMessage(item, inheritedMeta) {
      if (!item || typeof item !== "object") return;
      const nested = item.message && typeof item.message === "object" ? item.message : null;
      const roleRaw = item.role || item.sender || item.author?.role || item.type || nested?.role;
      const role = normalizeRole(roleRaw);
      const text = extractTextFromContent(
        item.content ?? item.text ?? item.body ?? item.prompt ?? nested?.content ?? nested?.text
      );
      if (!text || !text.trim()) return;

      const ts = parseTimestamp(
        item.timestamp || item.createdAt || item.created_at || item.create_time || item.date || item.time || nested?.timestamp
      );
      const model = item.model || item.modelId || nested?.model || inheritedMeta?.model || null;
      const provider =
        extractProviderFromLabel(item.provider || item.agent || model || roleRaw || inheritedMeta?.provider) || null;

      let toolCalls = 0;
      if (Array.isArray(item.tool_calls)) toolCalls += item.tool_calls.length;
      if (Array.isArray(item.toolCalls)) toolCalls += item.toolCalls.length;
      if (Array.isArray(item.content)) {
        toolCalls += item.content.filter((c) => c && (c.type === "tool_use" || c.type === "tool_call")).length;
      }
      if (nested && Array.isArray(nested.content)) {
        toolCalls += nested.content.filter((c) => c && (c.type === "tool_use" || c.type === "tool_call")).length;
      }

      const usage = item.usage || nested?.usage || null;
      out.push({
        role: role === "unknown" ? "assistant" : role,
        text: text.trim(),
        timestamp: ts,
        model,
        provider,
        toolCalls,
        tokens: usage ? Number(usage.total_tokens || (usage.input_tokens || 0) + (usage.output_tokens || 0) || 0) : 0
      });
    }

    if (Array.isArray(obj)) {
      // Array of threads or array of messages
      const looksLikeThreads = obj.some((x) => x && typeof x === "object" && (Array.isArray(x.messages) || x.mapping));
      if (looksLikeThreads) {
        for (const thread of obj) {
          threadCount++;
          const meta = { model: thread.model, provider: thread.provider };
          if (Array.isArray(thread.messages)) {
            thread.messages.forEach((m) => pushMessage(m, meta));
          } else if (thread.mapping && typeof thread.mapping === "object") {
            Object.values(thread.mapping).forEach((node) => {
              if (node && node.message) pushMessage(node.message, meta);
            });
          }
        }
      } else {
        threadCount = 1;
        obj.forEach((m) => pushMessage(m, {}));
      }
      return { messages: out, threadCount };
    }

    if (obj && typeof obj === "object") {
      if (Array.isArray(obj.threads)) {
        return extractMessagesFromJsonObject(obj.threads);
      }
      if (Array.isArray(obj.conversations)) {
        return extractMessagesFromJsonObject(obj.conversations);
      }
      if (Array.isArray(obj.messages)) {
        threadCount = 1;
        obj.messages.forEach((m) => pushMessage(m, { model: obj.model, provider: obj.provider }));
        return { messages: out, threadCount };
      }
      if (Array.isArray(obj.turns)) {
        threadCount = 1;
        obj.turns.forEach((m) => pushMessage(m, { model: obj.model, provider: obj.provider }));
        return { messages: out, threadCount };
      }
      if (obj.mapping && typeof obj.mapping === "object") {
        threadCount = 1;
        Object.values(obj.mapping).forEach((node) => {
          if (node && node.message) pushMessage(node.message, {});
        });
        return { messages: out, threadCount };
      }
    }

    return { messages: out, threadCount: threadCount || 1 };
  }

  function tryParseJsonl(raw) {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;
    let parsedCount = 0;
    const objects = [];
    for (const line of lines) {
      if (!line.startsWith("{")) continue;
      try {
        objects.push(JSON.parse(line));
        parsedCount++;
      } catch (_err) {
        // Ignore non-JSON lines in mixed logs
      }
    }
    if (parsedCount < 2) return null;
    const { messages } = extractMessagesFromJsonObject(objects);
    if (!messages.length) return null;
    return {
      format: "JSONL Transcript",
      messages,
      usageData: null,
      threadCount: 1
    };
  }

  function parseMarkdownOrTranscript(raw) {
    const lines = raw.split(/\r?\n/);
    const messages = [];
    let current = null;
    let inFence = false;

    const headerPattern =
      /^(?:#{1,4}\s*)?(?:\*\*|__)?(You|User|Human|Me|Assistant|AI|T3|T3 Code|Claude(?: Code)?|Codex|Gemini|Antigravity|Cursor|Grok|OpenCode|Agent|Model)(?:\*\*|__)?\s*(?:[\[(]([^\])]+)[\])])?\s*:?\s*(.*)$/i;

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith("```")) {
        inFence = !inFence;
      }

      if (!inFence) {
        const match = line.match(headerPattern);
        if (match) {
          const speaker = match[1];
          const tsRaw = match[2];
          const rest = match[3] || "";
          // Avoid matching ordinary prose like "You can run npm test" unless it has markdown prefix, colon, or timestamp
          const hasExplicitMarker =
            /^(?:#{1,4}\s|\*\*|__)/.test(trimmed) ||
            /:\s*/.test(line.slice(0, speaker.length + 28)) ||
            Boolean(tsRaw) ||
            rest.trim() === "";

          if (hasExplicitMarker) {
            if (current && current.text.trim()) {
              messages.push(current);
            }
            const role = normalizeRole(speaker);
            current = {
              role: role === "unknown" ? "assistant" : role,
              text: rest.trim(),
              timestamp: parseTimestamp(tsRaw) || extractInlineTimestamp(line),
              model: null,
              provider: extractProviderFromLabel(speaker),
              toolCalls: 0,
              tokens: 0
            };
            continue;
          }
        }
      }

      if (current) {
        current.text += (current.text ? "\n" : "") + line;
      }
    }

    if (current && current.text.trim()) {
      messages.push(current);
    }

    if (messages.length >= 2) {
      return {
        format: "Markdown / Thread Transcript",
        messages,
        usageData: null,
        threadCount: Math.max(1, (raw.match(/^#\s+/gm) || []).length)
      };
    }
    return null;
  }

  function parseRawText(raw) {
    // Split on double newlines while preserving fenced code blocks
    const blocks = [];
    const lines = raw.split(/\r?\n/);
    let buf = [];
    let inFence = false;

    for (const line of lines) {
      if (line.trim().startsWith("```")) inFence = !inFence;
      if (!inFence && line.trim() === "" && buf.length) {
        blocks.push(buf.join("\n").trim());
        buf = [];
      } else if (line.trim() !== "" || inFence) {
        buf.push(line);
      }
    }
    if (buf.length) blocks.push(buf.join("\n").trim());

    const messages = blocks.filter(Boolean).map((block, idx) => {
      const hasCodeBlock = block.includes("```") || block.length > 360;
      const role = hasCodeBlock && idx % 2 === 1 ? "assistant" : idx % 2 === 0 ? "user" : "assistant";
      return {
        role,
        text: block,
        timestamp: extractInlineTimestamp(block),
        model: null,
        provider: extractProviderFromLabel(block),
        toolCalls: 0,
        tokens: 0
      };
    });

    return {
      format: "Raw Pasted Chat",
      messages,
      usageData: null,
      threadCount: 1
    };
  }

  function parseChatData(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) {
      throw new Error("Paste some T3 Code chat data or drop a file first.");
    }

    // 1. Try JSON
    if (raw.startsWith("{") || raw.startsWith("[")) {
      try {
        const parsed = JSON.parse(raw);
        const usageResult = parseUsageJson(parsed);
        if (usageResult) return usageResult;

        if (parsed && parsed.format === "t3-cli-export" && Array.isArray(parsed.messages)) {
          const { messages, threadCount } = extractMessagesFromJsonObject(parsed);
          if (messages.length > 0) {
            const src = parsed.stats && parsed.stats.source;
            const label =
              src === "t3-sqlite"
                ? "T3 Code SQLite Export"
                : src === "provider-jsonl"
                ? "T3 Agent JSONL Export"
                : "T3 Thread Export";
            return {
              format: label,
              messages,
              usageData: null,
              threadCount: (parsed.stats && parsed.stats.filesRead) || threadCount
            };
          }
        }

        const { messages, threadCount } = extractMessagesFromJsonObject(parsed);
        if (messages.length > 0) {
          return {
            format: "T3 / Agent JSON Export",
            messages,
            usageData: null,
            threadCount
          };
        }
      } catch (_err) {
        // Fall through to JSONL
      }
    }

    // 2. Try JSONL
    const jsonl = tryParseJsonl(raw);
    if (jsonl) return jsonl;

    // 3. Try Markdown / Transcript
    const md = parseMarkdownOrTranscript(raw);
    if (md) return md;

    // 4. Fallback: Raw pasted text
    const fallback = parseRawText(raw);
    if (!fallback.messages.length) {
      throw new Error("Couldn't find any readable text in that input.");
    }
    return fallback;
  }

  function detectFormatPreview(rawInput) {
    const raw = String(rawInput || "").trim();
    if (!raw) return "";
    try {
      const res = parseChatData(raw);
      if (res.usageData) {
        return `Detected: ${res.format} · ${res.usageData.records.toLocaleString()} records`;
      }
      return `Detected: ${res.format} · ${res.messages.length.toLocaleString()} turns`;
    } catch (_err) {
      return "";
    }
  }

  global.T3Parser = {
    parseChatData,
    detectFormatPreview
  };
})(window);
