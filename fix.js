const fs = require('fs');
const content = fs.readFileSync('src/map/CpaRiskMapControl.tsx', 'utf8');
const fixed = content.replace("noData: 'Aucune carte de risque trouvée pour l'horizon sélectionné.',", 'noData: "Aucune carte de risque trouvée pour l\'horizon sélectionné.",');
fs.writeFileSync('src/map/CpaRiskMapControl.tsx', fixed);
