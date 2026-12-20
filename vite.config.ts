// Self-hosted Vite config: no @lovable.dev/vite-tanstack-config. Assembled by hand from the same
// underlying plugins that wrapper used (tailwindcss, vite-tsconfig-paths, TanStack Start's own
// vite plugin, nitro, @vitejs/plugin-react), targeting nitro's plain Node "node-server" preset
// instead of Cloudflare Workers. VITE_* vars are injected by Vite itself via loadEnv below, same
// effect as the wrapper's envDefine option.
import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { workflowsPlugin } from "@lovable.dev/workflows-sdk/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const define: Record<string, string> = {};
  for (const [key, value] of Object.entries(env))
    define[`import.meta.env.${key}`] = JSON.stringify(value);

  return {
    define,
    resolve: {
      alias: { "@": `${process.cwd()}/src` },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    plugins: [
      // Generates the background-job manifests and the route the engine calls. Removed in Phase 4.
      workflowsPlugin(),
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      // No server.entry override: nitro's node-server preset supplies its own plain Node HTTP
      // entry, unlike the Cloudflare Workers fetch() shape src/server.ts used to wrap.
      // importProtection.behavior: "error" turns a *.server.ts import reaching client code into
      // a hard build failure instead of silently stripping the export — verified by a deliberate
      // test import during this migration.
      tanstackStart({ importProtection: { behavior: "error" } }),
      nitro({ preset: "node-server" }),
      viteReact(),
    ],
    server: { host: "::", port: 8080 },
  };
});
