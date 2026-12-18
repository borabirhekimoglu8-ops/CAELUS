import sys
with open('.github/workflows/caelus-ci.yml', 'rb') as f:
    content = f.read()

# The file has literal backslash-n characters (two bytes: 0x5c 0x6e)
# In Python bytes, we need to match b'\\\\n' which is the two characters backslash and n
old = b'READ_ONLY_GITHUB_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}\n      Z3_SYS_Z3_VERSION: \"5.4.1\"\n      CAELUS_SEA_TWIN_PROOF_DIR: sea-twin-visual-proof'
# But the file actually has literal backslash-n, so we need:
old = b'READ_ONLY_GITHUB_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}\x5cn      Z3_SYS_Z3_VERSION: \"5.4.1\"\x5cn      CAELUS_SEA_TWIN_PROOF_DIR: sea-twin-visual-proof'
new = b'READ_ONLY_GITHUB_TOKEN: \$\{\{ secrets.GITHUB_TOKEN \}\}\r\n      Z3_SYS_Z3_VERSION: \"5.4.1\"\r\n      CAELUS_SEA_TWIN_PROOF_DIR: sea-twin-visual-proof'

print('Old found:', old in content)
content = content.replace(old, new)

with open('.github/workflows/caelus-ci.yml', 'wb') as f:
    f.write(content)
print('Env fix done')