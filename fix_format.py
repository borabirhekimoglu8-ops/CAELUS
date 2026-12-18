import sys
with open('.github/workflows/caelus-ci.yml', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix the formatting issues
content = content.replace('echo \\$! > /tmp/vite-preview.pid', 'echo \$! > /tmp/vite-preview.pid')
content = content.replace('for i in \\; do', 'for i in \; do')
content = content.replace('echo \"[CI] Vite preview ready on localhost:5173 after \\s\"', 'echo \"[CI] Vite preview ready on localhost:5173 after \s\"')

# Fix the visual proof gate command - add proper line breaks
old_vpg = '''      - name: Run Sea Twin Visual Proof Gate
        run: |
          node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs             --url http://localhost:5173             --out-dir sea-twin-visual-proof             --viewports 1280x720,390x844             --selectors ".sea-twin-control"'''

new_vpg = '''      - name: Run Sea Twin Visual Proof Gate
        run: |
          node .agents/skills/caelus-visual-audit/scripts/visual-proof-gate.mjs \
            --url http://localhost:5173 \
            --out-dir sea-twin-visual-proof \
            --viewports 1280x720,390x844 \
            --selectors ".sea-twin-control"'''

content = content.replace(old_vpg, new_vpg)

with open('.github/workflows/caelus-ci.yml', 'w', encoding='utf-8') as f:
    f.write(content)
print('Done')