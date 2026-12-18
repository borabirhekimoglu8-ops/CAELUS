import fs from 'fs';
let content = fs.readFileSync('C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts', 'utf8');
const lines = content.split('\n');
lines[204] = '  const url = \?bbox=\,\,\,\;';
lines[212] = '    console.warn([SeaTwin] Open Waters \ for \);';
fs.writeFileSync('C:/Users/Lenovo/Desktop/CAELUS-main/scripts/sea-twin-batch.ts', lines.join('\n'), 'utf8');
console.log('Fixed lines 205, 213');