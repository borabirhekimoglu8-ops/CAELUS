import re

with open(r"C:\Users\Lenovo\Desktop\CAELUS-main\.github\workflows\caelus-ci.yml", "r") as f:
    content = f.read()

# Fix the JavaScript block - replace the whole node -e section
old_js = """          node -e '
            const fs = require("fs");
            const path = require("path");
            const zlib = require("zlib");
            const LIMIT_BYTES = 25 * 1024 * 1024;
            const ENTRY_GZIP_LIMIT = 250 * 1024;
            let maxFile = { file: "", size: 0 };
            const oversize = [];
            function walk(dir) {
              for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, ent.name);
                if (ent.isDirectory()) walk(full);
                else {
                  const sz = fs.statSync(full).size;
                  if (sz > maxFile.size) maxFile = { file: full, size: sz };
                  if (sz > LIMIT_BYTES) oversize.push({full} ({(sz / 1048576).toFixed(2)} MiB));
                }
              }
            }
            walk("dist");
            if (oversize.length) {
              console.error("[CLOUDFLARE 25 MiB GUARD FAILED]
" + oversize.join("
"));
              process.exit(1);
            }
            const indexHtml = fs.readFileSync("dist/index.html", "utf8");
            const m = indexHtml.match(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/);
            if (m) {
              const entryPath = path.join("dist", m[1]);
              const gz = zlib.gzipSync(fs.readFileSync(entryPath)).length;
              console.log([BUNDLE GUARD] Entry {m[1]}: {(gz / 1024).toFixed(1)} KB gzip (budget <= 250 KB));
              if (gz > ENTRY_GZIP_LIMIT) {
                console.error([ENTRY GZIP GUARD FAILED] {m[1]} exceeds 250 KB gzip);
                process.exit(1);
              }
            }
            console.log([CLOUDFLARE 25 MiB GUARD OK] Max dist/ file: {maxFile.file} ({(maxFile.size / 1048576).toFixed(2)} MiB < 25 MiB));
          ''"""

new_js = """          node -e '
            const fs = require("fs");
            const path = require("path");
            const zlib = require("zlib");
            const LIMIT_BYTES = 25 * 1024 * 1024;
            const ENTRY_GZIP_LIMIT = 250 * 1024;
            let maxFile = { file: "", size: 0 };
            const oversize = [];
            function walk(dir) {
              for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, ent.name);
                if (ent.isDirectory()) walk(full);
                else {
                  const sz = fs.statSync(full).size;
                  if (sz > maxFile.size) maxFile = { file: full, size: sz };
                  if (sz > LIMIT_BYTES) oversize.push(`${full} (${(sz / 1048576).toFixed(2)} MiB)`);
                }
              }
            }
            walk("dist");
            if (oversize.length) {
              console.error("[CLOUDFLARE 25 MiB GUARD FAILED]\\n" + oversize.join("\\n"));
              process.exit(1);
            }
            const indexHtml = fs.readFileSync("dist/index.html", "utf8");
            const m = indexHtml.match(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/);
            if (m) {
              const entryPath = path.join("dist", m[1]);
              const gz = zlib.gzipSync(fs.readFileSync(entryPath)).length;
              console.log(`[BUNDLE GUARD] Entry ${m[1]}: ${(gz / 1024).toFixed(1)} KB gzip (budget <= 250 KB)`);
              if (gz > ENTRY_GZIP_LIMIT) {
                console.error(`[ENTRY GZIP GUARD FAILED] ${m[1]} exceeds 250 KB gzip`);
                process.exit(1);
              }
            }
            console.log(`[CLOUDFLARE 25 MiB GUARD OK] Max dist/ file: ${maxFile.file} (${(maxFile.size / 1048576).toFixed(2)} MiB < 25 MiB)`);
          ''"""

content = content.replace(old_js, new_js)

# Fix line 363 - format the visual proof gate command with newlines
old_cmd = '          node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs             --url http://localhost:5173             --out-dir sea-twin-visual-proof             --viewports 1280x720,390x844             --selectors ".sea-twin-control"'
new_cmd = """          node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs \\
            --url http://localhost:5173 \\
            --out-dir sea-twin-visual-proof \\
            --viewports 1280x720,390x844 \\
            --selectors ".sea-twin-control" """

content = content.replace(old_cmd, new_cmd)

with open(r"C:\Users\Lenovo\Desktop\CAELUS-main\.github\workflows\caelus-ci.yml", "w") as f:
    f.write(content)

print("Done")
