$content = Get-Content 'C:\Users\Lenovo\Desktop\CAELUS-main\src\map\CpaRiskMapControl.tsx' -Raw
$content = $content -replace \"errorBand: 'Bande d'erreur (p50/p90 nm)',\", 'errorBand: \"Bande d\'erreur (p50/p90 nm)\",'
$content = $content -replace \"giveWay: 'Céder le passage',\", 'giveWay: \"Céder le passage\",'
$content = $content -replace \"standOn: 'Maintenir cap',\", 'standOn: \"Maintenir cap\",'
$content = $content -replace \"headOn: 'Rencontre de front',\", 'headOn: \"Rencontre de front\",'
$content = $content -replace \"crossingPort: 'Croissance bâbord',\", 'crossingPort: \"Croissance bâbord\",'
$content = $content -replace \"overtaking: 'Dépassement',\", 'overtaking: \"Dépassement\",'
$content = $content -replace \"overtaken: 'Dépassé',\", 'overtaken: \"Dépassé\",'
Set-Content 'C:\Users\Lenovo\Desktop\CAELUS-main\src\map\CpaRiskMapControl.tsx' -Value $content -Encoding UTF8
