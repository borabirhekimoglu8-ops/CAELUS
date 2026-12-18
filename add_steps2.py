import sys
with open('.github/workflows/caelus-ci.yml', 'r', encoding='utf-8') as f:
    content = f.read()

# Find the exact text between the build step and Install Playwright Chromium
old = '''          '\n\n      - name: Install Playwright Chromium'''

new = '''          '

      - name: Start Vite Preview Server
        run: |
          npx vite preview --port 5173 --host > /tmp/vite-preview.log 2>&1 &
          echo \$! > /tmp/vite-preview.pid

      - name: Wait for Vite Preview Server Ready
        run: |
          for i in \; do
            if curl -fsS http://localhost:5173 > /dev/null 2>&1; then
              echo "[CI] Vite preview ready on localhost:5173 after \s"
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