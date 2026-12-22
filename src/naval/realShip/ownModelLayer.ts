/**
 * Draws one ship's own model on the map, at its real size, inside the map's own WebGL context.
 * Three.js is loaded with the first model.
 */
import type maplibregl from 'maplibre-gl';
import type * as Three from 'three';
import type { OwnModel } from './ownModel';

export interface ModelPlace {
  readonly lat: number;
  readonly lon: number;
  readonly headingDeg: number;
  /** Shown where the ship last was, not where it is. */
  readonly dim: boolean;
}

export interface OwnModelLayer {
  /** Draws `model` at `place`; `null` for either draws nothing. Resolves to whether it is on show. */
  show(model: OwnModel | null, place: ModelPlace | null): Promise<boolean>;
  dispose(): void;
}

const ID = 'world-own-model';

/** The model's bow is +X with +Y up; the map's model space has north at −Z. */
export const yawOf = (headingDeg: number) => ((90 - headingDeg) * Math.PI) / 180;

interface Scene {
  readonly THREE: typeof Three;
  readonly renderer: Three.WebGLRenderer;
  readonly scene: Three.Scene;
  readonly camera: Three.Camera;
}

export function createOwnModelLayer(map: maplibregl.Map): OwnModelLayer {
  let gone = false;
  let place: ModelPlace | null = null;
  let loaded: { readonly model: OwnModel; readonly root: Three.Object3D } | null = null;
  let stage: Promise<Scene> | null = null;
  let turn = 0;

  const free = (root: Three.Object3D) =>
    root.traverse((o) => {
      const mesh = o as Three.Mesh;
      mesh.geometry?.dispose();
      for (const m of [mesh.material ?? []].flat() as Three.MeshStandardMaterial[]) {
        m.map?.dispose();
        m.dispose();
      }
    });

  const open = (): Promise<Scene> =>
    (stage ??= (async () => {
      const [THREE, { createManagedThreeRenderer }] = await Promise.all([import('three'), import('../../core/webgl/SingleWebGLContext')]);
      const canvas = map.getCanvas();
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGL2RenderingContext;
      const renderer = createManagedThreeRenderer({ canvas, context: gl });
      renderer.autoClear = false;
      // The sea is opaque: nothing below the waterline is drawn.
      renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)];
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x5b7480, 2.2));
      const sun = new THREE.DirectionalLight(0xffffff, 1.6);
      sun.position.set(-0.5, 1, 0.6);
      scene.add(sun);
      const opened: Scene = { THREE, renderer, scene, camera: new THREE.Camera() };
      if (gone) {
        renderer.dispose();
        return opened;
      }
      map.addLayer({
        id: ID,
        type: 'custom',
        renderingMode: '3d',
        render(_gl, args) {
          if (!loaded || !place) return;
          const main = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
          const model = new THREE.Matrix4().fromArray(map.transform.getMatrixForModel([place.lon, place.lat], 0) as unknown as number[]);
          opened.camera.projectionMatrix = main.multiply(model);
          opened.camera.projectionMatrixInverse.copy(opened.camera.projectionMatrix).invert();
          renderer.resetState();
          renderer.render(scene, opened.camera);
          renderer.resetState();
        },
      });
      return opened;
    })());

  const load = async (model: OwnModel): Promise<Three.Object3D> => {
    const [{ THREE }, { GLTFLoader }] = await Promise.all([open(), import('three/examples/jsm/loaders/GLTFLoader.js')]);
    const { bytes } = model;
    const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const root = (await new GLTFLoader().parseAsync(copy, '')).scene;
    root.traverse((o) => {
      const mesh = o as Three.Mesh;
      mesh.frustumCulled = false;
      for (const m of [mesh.material ?? []].flat() as Three.Material[]) m.side = THREE.DoubleSide;
    });
    return root;
  };

  return {
    async show(model, at) {
      const mine = ++turn;
      place = at;
      if (loaded && (!model || loaded.model !== model)) {
        loaded.root.removeFromParent();
        free(loaded.root);
        loaded = null;
      }
      if (model && at && !loaded) {
        const root = await load(model);
        if (gone || mine !== turn) {
          free(root);
          return false;
        }
        loaded = { model, root };
        (await open()).scene.add(root);
      }
      if (loaded && at) {
        loaded.root.rotation.y = yawOf(at.headingDeg);
        loaded.root.traverse((o) => {
          for (const m of [(o as Three.Mesh).material ?? []].flat() as Three.Material[]) {
            m.transparent = at.dim;
            m.opacity = at.dim ? 0.35 : 1;
          }
        });
      }
      if (!gone) map.triggerRepaint();
      return Boolean(loaded && at);
    },
    dispose() {
      gone = true;
      turn++;
      if (loaded) free(loaded.root);
      loaded = null;
      if (map.getLayer(ID)) map.removeLayer(ID);
      void stage?.then(({ renderer }) => renderer.dispose());
    },
  };
}
