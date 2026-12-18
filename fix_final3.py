import sys
with open('.github/workflows/caelus-ci.yml', 'rb') as f:
    content = f.read()

# Fix the for loop - use bytes to avoid PowerShell interpretation
content = content.replace(b'for i in ; do', b'for i in ; do')

# Fix the echo with variable
content = content.replace(b'echo \"[CI] Vite preview ready on localhost:5173 after s\"', b'echo \"[CI] Vite preview ready on localhost:5173 after s\"')

with open('.github/workflows/caelus-ci.yml', 'wb') as f:
    f.write(content)
print('Done')