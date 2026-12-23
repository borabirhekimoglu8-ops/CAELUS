/**
 * Measured ports on the world stage: the real quays, buildings, containers, cranes and trees of a
 * port, solid and at their own size, from an open laser survey. A dated picture, not a live one, so
 * the ships that lay there that day are left out; live ships are drawn on top as everywhere else.
 * Nothing is fetched, three.js included, until the camera is close.
 */
import type maplibregl from 'maplibre-gl';
import { computePhysicalSolarAngleCore } from '../../three/solarAngle';
import type { PortManifest } from '../port/pack';
import type { PortDetail, PortScene } from '../port/scene';
import { lightAt, type Light } from '../light';
import type { WorldLayer } from './layer';
import type { QualityStep } from './quality';

const ID = 'world-measured-port';

export interface MeasuredPort {
  readonly unlocode: string;
  /** Where to look, and from where. */
  readonly view: { readonly lat: number; readonly lon: number; readonly zoom: number; readonly pitch: number; readonly bearing: number };
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** Every port with a pack under `public/ports`. */
export const MEASURED_PORTS: readonly MeasuredPort[] = [
  { unlocode: 'NZTRG', view: { lat: -37.6602, lon: 176.1745, zoom: 15.6, pitch: 64, bearing: -115 }, west: 176.151, south: -37.679, east: 176.206, north: -37.62 },
];

export const measuredPort = (unlocode: string): MeasuredPort | null => MEASURED_PORTS.find((p) => p.unlocode === unlocode) ?? null;

/** Fetched from here in, dropped again out there; in between nothing changes. */
export const LOAD_ZOOM = 12.5;
export const DROP_ZOOM = 11;
/** Degrees around the survey that still count as being at the port. */
const AROUND = 0.03;

export function portInView(camera: { lon: number; lat: number; zoom: number }, held: string | null): MeasuredPort | null {
  return (
    MEASURED_PORTS.find(
      (p) =>
        camera.zoom >= (held === p.unlocode ? DROP_ZOOM : LOAD_ZOOM) &&
        camera.lon > p.west - AROUND && camera.lon < p.east + AROUND && camera.lat > p.south - AROUND && camera.lat < p.north + AROUND
    ) ?? null
  );
}

/** A slow machine first loses small things and leaves, then the sharpness of the photo. */
export function portDetail(step: QualityStep, narrow: boolean): PortDetail {
  const slow = step.waveDetail === 'reduced';
  const slowest = step.dprCap <= 1.25;
  return {
    photos: slowest ? 2 : narrow ? 4 : 9,
    smallFrom: slowest ? 2 : slow || narrow ? 1 : 0.5,
    leavesFrom: slow ? Infinity : narrow ? 6 : 3,
  };
}

/** Stands in for the sun's height when the user asks for a light other than the hour's own. */
const ASKED_DEG: Readonly<Record<Light, number>> = { day: 35, dusk: -1, night: -20, bridge: -20 };

/** The sun as a direction (x east, y up, z south), and how much daylight there is. Night keeps a floor so that the port can be read. */
export function portLight(atMs: number, lat: number, lon: number, light: Light): { sun: [number, number, number]; day: number } {
  const real = computePhysicalSolarAngleCore(atMs, lat, lon);
  const { azimuthDeg } = real;
  const elevationDeg = lightAt(real.elevationDeg) === light ? real.elevationDeg : ASKED_DEG[light];
  const [e, a] = [(elevationDeg * Math.PI) / 180, (azimuthDeg * Math.PI) / 180];
  const t = Math.min(1, Math.max(0, (Math.sin(e) + 0.14) / 0.36));
  return { sun: [Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a)], day: Math.max(0.3, t * t * (3 - 2 * t)) };
}

interface Drawn {
  readonly manifest: PortManifest;
  readonly scene: PortScene;
  dispose(): void;
}

export interface MeasuredPortLayer extends WorldLayer<maplibregl.Map> {
  /** The light of the screen: the hour's own, or the one the user asked for. */
  setLook(light: Light): void;
}

/** `onShown` is told which port stands on the map, so that its source and date can be named. */
export function createMeasuredPortLayer(before: string, onShown: (manifest: PortManifest | null) => void): MeasuredPortLayer {
  let map: maplibregl.Map | null = null;
  let wanted: string | null = null;
  let drawn: Drawn | null = null;
  let abort: AbortController | null = null;
  let atMs = Date.now();
  let look: Light = 'night';
  let detail: PortDetail = portDetail({ waveDetail: 'full', dprCap: 2 }, window.innerWidth < 760);

  const light = () => {
    if (!drawn) return;
    const { sun, day } = portLight(atMs, drawn.manifest.origin.lat, drawn.manifest.origin.lon, look);
    drawn.scene.setSun(sun, day, look === 'bridge');
  };

  const drop = () => {
    abort?.abort();
    abort = null;
    wanted = null;
    if (!drawn) return;
    drawn.dispose();
    drawn = null;
    onShown(null);
  };

  const raise = async (unlocode: string) => {
    const host = map;
    const mine = (abort = new AbortController());
    wanted = unlocode;
    const [THREE, { createManagedThreeRenderer }, { createPortScene }, { fetchPortPack }] = await Promise.all([
      import('three'), import('../../core/webgl/SingleWebGLContext'), import('../port/scene'), import('../port/pack'),
    ]);
    const pack = await fetchPortPack(unlocode, mine.signal);
    if (!host || mine.signal.aborted) return;
    const { manifest } = pack;
    const canvas = host.getCanvas();
    const renderer = createManagedThreeRenderer({ canvas, context: (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGL2RenderingContext });
    renderer.autoClear = false;
    const scene = createPortScene(pack, detail, () => host.triggerRepaint());
    const camera = new THREE.Camera();
    const [e, s] = [manifest.east, manifest.south];
    // Local survey metres to the map's metres: x east, z south.
    const lay = new THREE.Matrix4().set(e[0], 0, e[1], e[2], 0, 1, 0, 0, s[0], 0, s[1], s[2], 0, 0, 0, 1);
    drawn = {
      manifest,
      scene,
      dispose() {
        if (host.getLayer(ID)) host.removeLayer(ID);
        scene.dispose();
        renderer.dispose();
      },
    };
    light();
    host.addLayer(
      {
        id: ID,
        type: 'custom',
        renderingMode: '3d',
        render(_gl, args) {
          const main = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
          const place = new THREE.Matrix4().fromArray(host.transform.getMatrixForModel([manifest.origin.lon, manifest.origin.lat], 0) as unknown as number[]);
          camera.projectionMatrix = main.multiply(place).multiply(lay);
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
          const more = scene.prepare(camera.projectionMatrix, canvas.height);
          renderer.resetState();
          renderer.render(scene.scene, camera);
          renderer.resetState();
          if (more) host.triggerRepaint();
        },
      },
      host.getLayer(before) ? before : undefined
    );
    onShown(manifest);
  };

  const arrive = () => {
    if (!map) return;
    const c = map.getCenter();
    const port = portInView({ lon: c.lng, lat: c.lat, zoom: map.getZoom() }, wanted);
    if (port?.unlocode === wanted) return;
    drop();
    if (!port) return;
    raise(port.unlocode).catch((error) => {
      if ((error as Error).name === 'AbortError') return;
      console.warn('[world] measured port', error);
    });
  };

  return {
    id: ID,
    mount(host) {
      map = host;
      map.on('moveend', arrive);
      arrive();
    },
    update(time) {
      atMs = time.atMs;
      light();
      if (drawn) map?.triggerRepaint();
    },
    setLook(next) {
      look = next;
      light();
      if (drawn) map?.triggerRepaint();
    },
    setQuality(step) {
      detail = portDetail(step, window.innerWidth < 760);
      drawn?.scene.setDetail(detail);
    },
    dispose() {
      map?.off('moveend', arrive);
      drop();
      map = null;
    },
  };
}
