import sys
with open('.github/workflows/caelus-ci.yml', 'rb') as f:
    content = f.read()
content = content.replace(b'echo \$! > /tmp/vite-preview.pid', b'echo $! > /tmp/vite-preview.pid')
content = content.replace(b'for i in \; do', b'for i in ; do')
content = content.replace(b'echo "[CI] Vite preview ready on localhost:5173 after \s"', b'echo "[CI] Vite preview ready on localhost:5173 after s"')
with open('.github/workflows/caelus-ci.yml', 'wb') as f:
    f.write(content)
print('Done')