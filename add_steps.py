import sys
with open('.github/workflows/caelus-ci.yml', 'r', encoding='utf-8') as f:
    content = f.read()

old = '''      - name: Production Vite Build & Cloudflare Pages < 25 MiB / <= 250 KB Gzip Budget Guard
        run: |
          npm run build
          node -e '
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
                  if (sz > LIMIT_BYTES) oversize.push(${full} ( MiB));
                }
              }
            }
            walk("dist");
            if (oversize.length) {
              console.error("[CLOUDFLARE 25 MiB GUARD FAILED]\n" + oversize.join("\n"));
              process.exit(1);
            }
            const indexHtml = fs.readFileSync("dist/index.html", "utf8");
            const m = indexHtml.match(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/);
            if (m) {
              const entryPath = path.join("dist", m[1]);
              const gz = zlib.gzipSync(fs.readFileSync(entryPath)).length;
              console.log([BUNDLE GUARD] Entry :  KB gzip (budget <= 250 KB));
              if (gz > ENTRY_GZIP_LIMIT) {
                console.error([ENTRY GZIP GUARD FAILED]  exceeds 250 KB gzip);
                process.exit(1);
              }
            }
            console.log([CLOUDFLARE 25 MiB GUARD OK] Max dist/ file:  ( MiB < 25 MiB));
          '

      - name: Install Playwright Chromium'''

new = '''      - name: Production Vite Build & Cloudflare Pages < 25 MiB / <= 250 KB Gzip Budget Guard
        run: |
          npm run build
          node -e '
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
                  if (sz > LIMIT_BYTES) oversize.push(${full} ( MiB));
                }
              }
            }
            walk("dist");
            if (oversize.length) {
              console.error("[CLOUDFLARE 25 MiB GUARD FAILED]\n" + oversize.join("\n"));
              process.exit(1);
            }
            const indexHtml = fs.readFileSync("dist/index.html", "utf8");
            const m = indexHtml.match(/<script[^>]+type="module"[^>]+src="\/([^"]+)"/);
            if (m) {
              const entryPath = path.join("dist", m[1]);
              const gz = zlib.gzipSync(fs.readFileSync(entryPath)).length;
              console.log([BUNDLE GUARD] Entry :  KB gzip (budget <= 250 KB));
              if (gz > ENTRY_GZIP_LIMIT) {
                console.error([ENTRY GZIP GUARD FAILED]  exceeds 250 KB gzip);
                process.exit(1);
              }
            }
            console.log([CLOUDFLARE 25 MiB GUARD OK] Max dist/ file:  ( MiB < 25 MiB));
          '

      - name: Start Vite Preview Server
        run: |
          npx vite preview --port 5173 --host > /tmp/vite-preview.log 2>&1 &
          echo $! > /tmp/vite-preview.pid

      - name: Wait for Vite Preview Server Ready
        run: |
          for i in ; do
            if curl -fsS http://localhost:5173 > /dev/null 2>&1; then
              echo "[CI] Vite preview ready on localhost:5173 after s"
              exit 0
            fi
            sleep 1
          done
          echo "::error::Vite preview did not become ready on localhost:5173"
          cat /tmp/vite-preview.log || true
          exit 1

      - name: Run Sea Twin Visual Proof Gate
        run: |
          node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs \
            --url http://localhost:5173 \
            --out-dir sea-twin-visual-proof \
            --viewports 1280x720,390x844 \
            --selectors ".sea-twin-control"

      - name: Upload Sea Twin Visual Proof Artifact
        uses: actions/upload-artifact@v4
        with:
          name: sea-twin-visual-proof
          path: sea-twin-visual-proof
          if-no-files-found: ignore
          retention-days: 7

      - name: Install Playwright Chromium'''

content = content.replace(old, new)

with open('.github/workflows/caelus-ci.yml', 'w', encoding='utf-8') as f:
    f.write(content)
print('Done')