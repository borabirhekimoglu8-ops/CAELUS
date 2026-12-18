import sys
with open('.github/workflows/caelus-ci.yml', 'rb') as f:
    content = f.read()
p1 = b'READ_ONLY_GITHUB_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}'
# Use raw bytes for the pattern
p1 = b'READ_ONLY_GITHUB_TOKEN: ' + b'\x24\x7b\x7b secrets.GITHUB_TOKEN \x7d\x7d'
p2 = b'      Z3_SYS_Z3_VERSION: "5.4.1"'
p3 = b'      CAELUS_SEA_TWIN_PROOF_DIR: sea-twin-visual-proof'
old = p1 + bytes([0x5c, 0x6e]) + p2 + bytes([0x5c, 0x6e]) + p3
new = p1 + b'\r\n' + p2 + b'\r\n' + p3
print('Old found:', old in content)
content = content.replace(old, new)
with open('.github/workflows/caelus-ci.yml', 'wb') as f:
    f.write(content)
print('Env fix done')