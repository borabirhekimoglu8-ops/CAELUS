$manifest = Get-Content MANIFEST.sha256
$errors = 0
foreach ($line in $manifest) {
    if ($line -match '^([a-f0-9]{64})\s+(.+)$') {
        $expectedHash = $matches[1]
        $file = $matches[2]
        if (Test-Path $file) {
            $actualHash = (Get-FileHash -Algorithm SHA256 $file).Hash.ToLower()
            if ($actualHash -ne $expectedHash) {
                Write-Error ("Mismatch: {0} (expected {1}, got {2})" -f $file, $expectedHash, $actualHash)
                $errors++
            }
        } else {
            Write-Error ("Missing: {0}" -f $file)
            $errors++
        }
    }
}
if ($errors -eq 0) {
    Write-Host 'MANIFEST.sha256 verification PASSED'
} else {
    Write-Error ("{0} errors found" -f $errors)
    exit 1
}