import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const env = loadEnv(mode, root, "VEILFRAME_");
  const port = env.VEILFRAME_SERVICE_PORT || "8000";
  const proxy = { "/api": `http://127.0.0.1:${port}` };

  return {
    plugins: [react()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    define: { __VEILFRAME_SERVICE_PORT__: JSON.stringify(port) },
    clearScreen: false,
    server: {
      host: "127.0.0.1",
      port: 1420,
      strictPort: true,
      watch: { ignored: ["**/src-tauri/**"] },
      proxy,
    },
    preview: { proxy },
  };
});
