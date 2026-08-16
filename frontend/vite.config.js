import { defineConfig } from "vite";

export default defineConfig({
  // This project intentionally avoids an extra React build plugin. Tell Vite's
  // JSX transformer to use React's automatic runtime so JSX modules do not
  // depend on a global `React` variable in the browser.
  esbuild: {
    jsx: "automatic",
  },
  server: {
    host: "0.0.0.0",
    port: 4173,
    strictPort: false,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:5001",
        changeOrigin: false,
        configure(proxy) {
          proxy.on("proxyReq", (proxyRequest) => {
            proxyRequest.removeHeader("origin");
          });
        },
      },
    },
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
});
