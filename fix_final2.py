import sys
with open('.github/workflows/caelus-ci.yml', 'r', encoding='utf-8') as f:
    content = f.read()

# Fix the for loop
content = content.replace('for i in ; do', 'for i in ; do')

# Fix the echo with variable
content = content.replace('echo \"[CI] Vite preview ready on localhost:5173 after s\"', 'echo \"[CI] Vite preview ready on localhost:5173 after s\"')

with open('.github/workflows/caelus-ci.yml', 'w', encoding='utf-8') as f:
    f.write(content)
print('Done')