import fs from 'fs';
const content = fs.readFileSync('src/map/ColregsCpaLayer.ts', 'utf8');
const fixed = content.replace(
`export interface OwnShipKinematicState {
  position: [number, number]; // [lon, lat]
  cogDeg: number; // 0..360 gerçek kuzey
  sogKnots: number;
  loaMeters: number;
}`,
`export interface OwnShipKinematicState {
  position: [number, number]; // [lon, lat]
  cogDeg: number; // 0..360 gerçek kuzey
  sogKnots: number;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
}`
);
fs.writeFileSync('src/map/ColregsCpaLayer.ts', fixed);
