import re

with open(r"C:\Users\Lenovo\Desktop\CAELUS-main\.github\workflows\caelus-ci.yml", "r") as f:
    content = f.read()

# Fix line 322 - oversize.push with template literal
content = content.replace(
    "oversize.push({full} ({(sz / 1048576).toFixed(2)} MiB));",
    "oversize.push(`${full} (${(sz / 1048576).toFixed(2)} MiB)`);"
)

# Fix lines 328-330 - console.error with proper newlines
content = content.replace(
    'console.error("[CLOUDFLARE 25 MiB GUARD FAILED]\n" + oversize.join("\n"));',
    'console.error("[CLOUDFLARE 25 MiB GUARD FAILED]\\n" + oversize.join("\\n"));'
)

# Fix line 338 - console.log with template literal
content = content.replace(
    "console.log([BUNDLE GUARD] Entry {m[1]}: {(gz / 1024).toFixed(1)} KB gzip (budget <= 250 KB));",
    "console.log(`[BUNDLE GUARD] Entry ${m[1]}: ${(gz / 1024).toFixed(1)} KB gzip (budget <= 250 KB)`);"
)

# Fix line 340 - console.error with template literal
content = content.replace(
    "console.error([ENTRY GZIP GUARD FAILED] {m[1]} exceeds 250 KB gzip);",
    "console.error(`[ENTRY GZIP GUARD FAILED] ${m[1]} exceeds 250 KB gzip`);"
)

# Fix line 344 - console.log with template literal
content = content.replace(
    "console.log([CLOUDFLARE 25 MiB GUARD OK] Max dist/ file: {maxFile.file} ({(maxFile.size / 1048576).toFixed(2)} MiB < 25 MiB));",
    "console.log(`[CLOUDFLARE 25 MiB GUARD OK] Max dist/ file: ${maxFile.file} (${(maxFile.size / 1048576).toFixed(2)} MiB < 25 MiB)`);"
)

with open(r"C:\Users\Lenovo\Desktop\CAELUS-main\.github\workflows\caelus-ci.yml", "w") as f:
    f.write(content)

print("Done")
