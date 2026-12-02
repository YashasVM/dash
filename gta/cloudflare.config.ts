import type { CloudflareConfig } from "cf/config";

export default {
  worker: {
    name: "a-site-gta",
    compatibilityDate: "2026-11-19",
    observability: {
      enabled: true,
    },
    triggers: [
      {
        type: "fetch",
        pattern: "a.yash0.in/gta*",
      },
    ],
  },
} satisfies CloudflareConfig;
