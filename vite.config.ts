import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { build as buildWithEsbuild } from "esbuild";
import { defineConfig, type Plugin } from "vite";

const outDir = "dist";
const contentScriptManifestPath = "assets/content.js";

function buildContentScript(): Plugin {
  const contentEntry = resolve(__dirname, "src/content/content.ts");
  const contentOutput = resolve(__dirname, outDir, contentScriptManifestPath);

  return {
    name: "build-content-script",
    apply: "build",
    buildStart() {
      this.addWatchFile(contentEntry);
    },
    async closeBundle() {
      await mkdir(dirname(contentOutput), { recursive: true });
      await buildWithEsbuild({
        entryPoints: [contentEntry],
        outfile: contentOutput,
        bundle: true,
        format: "iife",
        platform: "browser",
        target: "es2022",
        sourcemap: true
      });
    }
  };
}

export default defineConfig({
  plugins: [buildContentScript()],
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: true,
    modulePreload: false,
    rollupOptions: {
      input: {
        background: resolve(__dirname, "src/background/background.ts"),
        sidepanel: resolve(__dirname, "src/sidepanel/sidepanel.html"),
        detail: resolve(__dirname, "src/detail/detail.html")
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]"
      }
    }
  }
});
