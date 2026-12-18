import sys
with open('.github/workflows/caelus-ci.yml', 'rb') as f:
    content = f.read()

# Fix env section - the file has literal backslash-n (two chars: backslash and n)
content = content.replace(
    b'READ_ONLY_GITHUB_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}\\\\n      Z3_SYS_Z3_VERSION: \"5.4.1\"\\\\n      CAELUS_SEA_TWIN_PROOF_DIR: sea-twin-visual-proof',
    b'READ_ONLY_GITHUB_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}\r\n      Z3_SYS_Z3_VERSION: \"5.4.1\"\r\n      CAELUS_SEA_TWIN_PROOF_DIR: sea-twin-visual-proof'
)

with open('.github/workflows/caelus-ci.yml', 'wb') as f:
    f.write(content)
print('Env fix done')