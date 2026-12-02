import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// Seven static pages are published together: the airport chooser and the six
// guides. Relative asset paths (base: "./") keep the same build working at a
// custom domain root and under the default github.io project subpath.
// Keep the dev server from watching transient files (editor temp dirs, the
// headless-browser profile) that can be locked on Windows and crash the watcher.
export default defineConfig({
  base: "./",
  appType: "mpa",
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        chooser: fileURLToPath(new URL("./index.html", import.meta.url)),
        rjtt: fileURLToPath(new URL("./airports/rjtt/index.html", import.meta.url)),
        rjaa: fileURLToPath(new URL("./airports/rjaa/index.html", import.meta.url)),
        rjoo: fileURLToPath(new URL("./airports/rjoo/index.html", import.meta.url)),
        rjbb: fileURLToPath(new URL("./airports/rjbb/index.html", import.meta.url)),
        roah: fileURLToPath(new URL("./airports/roah/index.html", import.meta.url)),
        rjcc: fileURLToPath(new URL("./airports/rjcc/index.html", import.meta.url)),
      },
    },
  },
  server: {
    watch: {
      ignored: ["**/.edgeprofile/**", "**/*.tmpdir/**", "**/.*.tmp*"],
    },
  },
});
