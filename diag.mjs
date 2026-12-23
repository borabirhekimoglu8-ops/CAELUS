import fs from 'node:fs';
import * as M from './scripts/update-ports-unlocode.mjs';
const csv=await M.fetchUneceReleaseCsv();const rows=M.parseUnlocodeCsv(csv);const places=M.placesBySubdivision(csv);const wpi=M.indexWpiFeaturesByCountry(await M.fetchAllNgaWpiFeatures());
const names=new Map();for(const l of csv.split(/\r?\n/)){const c=M.splitCsvRow(l);if(c.length<11||!c[2])continue;const n=c[1]+':'+(c[4]||'').split('/')[0].replace(/\([^)]*\)/g,'').trim().toLowerCase();const s=names.get(n)??[];s.push(`${c[1]}${c[2]} ${c[4]} [${c[5]}] ${c[10]}`);names.set(n,s)}
const R=Math.PI/180,km=(a,b,c,d)=>6371*2*Math.asin(Math.sqrt(Math.sin((c-a)*R/2)**2+Math.cos(a*R)*Math.cos(c*R)*Math.sin((d-b)*R/2)**2));
const near=(r,la,lo)=>{const p=(places.get(r.country)||[]).map(x=>[x.subdivision,Math.round(km(la,lo,x.lat,x.lon))]).sort((a,b)=>a[1]-b[1]);return{own:p.find(x=>x[0]===r.subdivision)??null,near:p.slice(0,3)}};
const {PORTS}=await import('searoute-ts/ports');
const want=new Set(process.env.CODES.split(' '));const idx=JSON.parse(fs.readFileSync('public/data/ports_index.json'));const have=new Map(idx.ports.map(p=>[p.unlocode,p]));
const out=[];let nullFits=0,nullList=[];
for(const r of rows){const h=have.get(r.unlocode);if(h?.coordSource&&h.coordSource!=='unece'&&M.fitsSubdivision(r,h.lat,h.lon,places)===null){nullFits++;if(nullList.length<200)nullList.push(`${r.unlocode} ${r.name} [${r.subdivision}] ${h.lat},${h.lon} ${h.coordSource}`)}
 const w=M.matchWpiFeature(r,wpi);const interesting=want.has(r.unlocode)||(h===undefined&&w);
 if(!interesting)continue;const k=r.country+':'+(r.nameWoDiacritics||r.name).split('/')[0].replace(/\([^)]*\)/g,'').trim().toLowerCase();
 out.push({code:r.unlocode,name:r.name,sub:r.subdivision,wpi:w,wpiNear:w&&near(r,w.lat,w.lon),sr:PORTS[r.unlocode]?.coordinates,srNear:PORTS[r.unlocode]&&near(r,PORTS[r.unlocode].coordinates[1],PORTS[r.unlocode].coordinates[0]),same:names.get(k)})}
fs.writeFileSync('diag.json',JSON.stringify({nullFits,nullList,out},null,1));
