import fs from 'fs';
let content = fs.readFileSync('C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts', 'utf8');
const lines = content.split('\n');
lines[119] = '  const candidate = aisStreamMatch ? \T\Z : trimmed;';
fs.writeFileSync('C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts', lines.join('\n'), 'utf8');
console.log('Fixed line 120');