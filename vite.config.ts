import { rmSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function draftsIndexMiddleware(): Plugin {
  const attach = (middlewares: {
    use: (
      fn: (
        req: { url?: string },
        res: { writeHead: (code: number, headers: Record<string, string>) => void; end: () => void },
        next: () => void,
      ) => void,
    ) => void;
  }) => {
    middlewares.use((req, res, next) => {
      const path = (req.url || "").split("?")[0];
      if (path === "/drafts") {
        res.writeHead(302, { Location: "/drafts/" });
        res.end();
        return;
      }
      if (path === "/drafts/") {
        req.url = "/drafts/index.html";
      }
      next();
    });
  };

  return {
    name: "drafts-index",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

function excludeDraftsFromBuild(): Plugin {
  return {
    name: "exclude-drafts-from-build",
    apply: "build",
    closeBundle() {
      rmSync(resolve(process.cwd(), "dist/drafts"), {
        recursive: true,
        force: true,
      });
    },
  };
}

export default defineConfig({
  plugins: [draftsIndexMiddleware(), excludeDraftsFromBuild(), react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom"],
          katex: ["katex"],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8788",
      "/img": "http://127.0.0.1:8788",
    },
  },
});
