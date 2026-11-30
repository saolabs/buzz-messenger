import { resolve } from "node:path";
import { defineConfig, externalizeDepsPlugin, loadEnv } from "electron-vite";
import react from "@vitejs/plugin-react";
export default defineConfig(({ command, mode }) => {
  if (command === "serve" && process.env.BUZZ_VN360PLUS_ORIGIN === undefined) {
    const { BUZZ_VN360PLUS_ORIGIN } = loadEnv(mode, process.cwd(), "BUZZ_VN360PLUS_ORIGIN");
    if (BUZZ_VN360PLUS_ORIGIN) process.env.BUZZ_VN360PLUS_ORIGIN = BUZZ_VN360PLUS_ORIGIN;
  }

  return {
    main: {
      plugins: [externalizeDepsPlugin()],
      build: { lib: { entry: resolve("electron/main.ts") } },
    },
    preload: {
      plugins: [externalizeDepsPlugin()],
      build: { lib: { entry: resolve("electron/preload.ts") } },
    },
    renderer: {
      root: ".",
      plugins: [
        react(),
        {
          // React Fast Refresh cần inline script khi dev.
          name: "dev-react-csp",
          apply: "serve",
          transformIndexHtml: (html) => html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"),
        },
      ],
      build: { rollupOptions: { input: resolve("index.html") } },
    },
  };
});
