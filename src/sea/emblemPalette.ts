/**
 * Lightweight porthole colour palette and horizon constant (`K2`) used synchronously on first paint,
 * kept separate from the async `/brand/caelus-logo.svg` XML & Bézier geometry loader in `./emblem`.
 */

export type PortholeLightMode = 'day' | 'dusk' | 'night' | 'bridge';

export interface PortholePalette {
  readonly mode: PortholeLightMode;
  readonly skyTop: string;
  readonly skyMid: string;
  readonly skyLow: string;
  readonly horizonGlow: string;
  readonly horizonLine: string;
  readonly seaHorizon: string;
  readonly seaMid: string;
  readonly seaDeep: string;
  readonly glintColor: string;
  readonly rimLight: string;
  readonly rimMid: string;
  readonly rimShadow: string;
  readonly glassArc: string;
  readonly tickCardinal: string;
  readonly tickMinor: string;
}

/** Where the porthole's internal sea meets its sky in the 256×256 coordinate space (`u = -0.40` in `amblem.js`). */
export const PORTHOLE_HORIZON_Y = 176;

const PALETTE_ROWS: Record<
  PortholeLightMode,
  readonly [
    string, string, string, string, string,
    string, string, string, string, string,
    string, string, string, string, string,
  ]
> = {
  bridge: [
    '#050100', '#180400', '#3D0B00', '#7A1A00', '#B82E00',
    '#471000', '#1A0400', '#050100', '#D43800', '#E04800',
    '#8F2400', '#330A00', '#9E2800', '#E04800', '#9E2800',
  ],
  day: [
    '#153B61', '#376F9C', '#8CB6D2', '#D7E7F0', '#F2F8FB',
    '#235C80', '#0B2D47', '#03101D', '#EBF5FA', '#FFF3D4',
    '#C7A86F', '#594220', '#B8D8EE', '#F7E7C2', '#C9AB74',
  ],
  night: [
    '#030811', '#071425', '#0F2440', '#1C3B5E', '#426B94',
    '#102842', '#061322', '#02070E', '#7EA8CE', '#F0DFB8',
    '#B59660', '#4A3619', '#7FA5C7', '#EAD8AE', '#B59660',
  ],
  dusk: [
    '#040913', '#0C1829', '#292D3C', '#B67940', '#ECC183',
    '#47301C', '#0B1723', '#030810', '#EAB972', '#FFF2D2',
    '#C8A86E', '#57401E', '#8DB4D2', '#F5E4BE', '#C4A66F',
  ],
};

/**
 * Sky, horizon, sea, sun-glint and brass-rim palette inside the porthole glass for each lighting
 * mode. Bridge red-light mode keeps every RGB blue channel strictly at `#00` to preserve dark
 * adaptation on the bridge.
 */
export function portholePalette(mode: PortholeLightMode): PortholePalette {
  const [
    skyTop, skyMid, skyLow, horizonGlow, horizonLine,
    seaHorizon, seaMid, seaDeep, glintColor, rimLight,
    rimMid, rimShadow, glassArc, tickCardinal, tickMinor,
  ] = PALETTE_ROWS[mode];
  return {
    mode,
    skyTop,
    skyMid,
    skyLow,
    horizonGlow,
    horizonLine,
    seaHorizon,
    seaMid,
    seaDeep,
    glintColor,
    rimLight,
    rimMid,
    rimShadow,
    glassArc,
    tickCardinal,
    tickMinor,
  };
}
