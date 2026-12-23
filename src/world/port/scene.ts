/**
 * The measured port as a three.js scene in local metres around its origin. Squares are built a few
 * milliseconds at a time, nearest first, so that the map keeps moving while the port appears.
 */
import * as THREE from 'three';
import { BEAM_FRAGMENT, BEAM_VERTEX, GROUND_FRAGMENT, PLAIN_VERTEX, SOLID_FRAGMENT, SOLID_VERTEX, TREE_FRAGMENT, TREE_VERTEX } from './shaders';
import { SQUARE_M, groundSquares, photoUrl, rgb565, solidSquares, type PortPack, type SolidSquare } from './pack';
import { buildSolids } from './solidMesh';

export interface PortDetail {
  /** Close photo tiles held at once. */
  readonly photos: number;
  /** Pixels a metre must take before small solids are drawn. */
  readonly smallFrom: number;
  /** The same for a tree's separate lobes. */
  readonly leavesFrom: number;
}

const BUILD_MS = 6;
const SEA_Y = -0.25;

interface Photo {
  readonly key: string;
  readonly tile: readonly [number, number];
  /** The survey ends in this tile, so what stands on it fades out with the photo. */
  readonly edge: boolean;
  readonly near: { value: THREE.Texture };
  readonly nearIn: { value: number };
  state: 'none' | 'loading' | 'shown' | 'failed';
}

export interface PortScene {
  readonly scene: THREE.Scene;
  setSun(direction: readonly [number, number, number], day: number, red: boolean): void;
  setDetail(detail: PortDetail): void;
  /** Builds and chooses what the next picture needs. `true` while there is more to do. */
  prepare(clip: THREE.Matrix4, viewHeightPx: number): boolean;
  /** Everything is built. */
  whole(): boolean;
  dispose(): void;
}

/** A unit cube's 36 corners with flat normals. */
function unitCube(): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  for (const axis of [0, 1, 2]) {
    for (const side of [-1, 1]) {
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
        const p = [0, 0, 0];
        const n = [0, 0, 0];
        p[axis] = side / 2;
        p[(axis + 1) % 3] = (u * side) / 2;
        p[(axis + 2) % 3] = v / 2;
        n[axis] = side;
        position.push(...p);
        normal.push(...n);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return g;
}

type Lobe = readonly [x: number, y: number, z: number, size: number];
const LOBES: readonly Lobe[] = [[0, 0.34, 0, 0.66], [0.45, -0.05, 0.1, 0.52], [-0.32, -0.02, 0.38, 0.54], [-0.28, -0.1, -0.42, 0.52], [0.18, -0.22, -0.44, 0.5], [0.2, -0.2, 0.5, 0.46]];

/** A crown of radius 1 around the origin, on a trunk down to the ground at -1.38. */
function crown(lobes: readonly Lobe[], detail: number): THREE.BufferGeometry {
  const parts = lobes.map(([x, y, z, size], seed) => {
    const g = new THREE.IcosahedronGeometry(1, detail);
    const p = g.attributes.position!;
    const normal: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
      const s = 1 + 0.26 * Math.sin(a * 5.1 + seed + 1) * Math.sin(b * 4.3 + 1.7) - 0.12 * Math.sin(c * 6.7 + a * 3.1);
      p.setXYZ(i, a * s, b * s * (b < 0 ? 0.75 : 1), c * s);
      normal.push(a, b, c);
    }
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.scale(size, size, size);
    g.translate(x, y, z);
    return g;
  });
  const trunk = new THREE.LatheGeometry([new THREE.Vector2(0.075, -1.43), new THREE.Vector2(0.045, 0.07)], 5).toNonIndexed();
  const all = [...parts, trunk];
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(all.flatMap((part) => Array.from(part.attributes[name]!.array)), 3));
  }
  for (const part of all) part.dispose();
  return g;
}

export function createPortScene(pack: PortPack, detail: PortDetail, changed: () => void): PortScene {
  const { manifest, numbers } = pack;
  const { origin, size, unlocode } = manifest;
  const [width, depth] = size;
  const scene = new THREE.Scene();
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const textures = new Set<THREE.Texture>([blank]);
  let gone = false;

  const light = {
    sun: { value: new THREE.Vector3(0, 1, 0) },
    day: { value: 1 },
    red: { value: 0 },
    // Its alpha is empty until it has arrived, so nothing is drawn without a photo.
    overview: { value: blank as THREE.Texture },
    overviewAt: { value: new THREE.Vector4(-origin.x, -origin.z, 1 / width, 1 / depth) },
    eye: { value: new THREE.Vector3(0, 1e4, 0) },
  };

  const loadPhoto = async (tile: readonly [number, number] | null): Promise<THREE.Texture | null> => {
    const reply = await fetch(photoUrl(unlocode, tile));
    if (!reply.ok) throw new Error(`port photo ${reply.status}`);
    const picture = await createImageBitmap(await reply.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    if (gone) {
      picture.close();
      return null;
    }
    const texture = new THREE.Texture(picture);
    texture.flipY = false;
    texture.anisotropy = 8;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    textures.add(texture);
    return texture;
  };
  void loadPhoto(null)
    .then((t) => {
      if (!t) return;
      light.overview.value = t;
      changed();
    })
    .catch((error) => console.warn('[world] port photo', error));

  const photoM = manifest.photo.tile;
  const photos = new Map<string, Photo>();
  for (const [i, j, edge] of manifest.photo.tiles) {
    const key = `${i}_${j}`;
    photos.set(key, { key, tile: [i, j], edge: edge === 1, near: { value: blank }, nearIn: { value: 0 }, state: 'none' });
  }
  const noPhoto: Photo = { key: '', tile: [0, 0], edge: true, near: { value: blank }, nearIn: { value: 0 }, state: 'failed' };
  const materials: THREE.Material[] = [];
  const keep = <M extends THREE.Material>(m: M): M => {
    materials.push(m);
    return m;
  };
  const surfaces = new Map<string, { ground: THREE.ShaderMaterial; solid: THREE.ShaderMaterial }>();
  /** A square of 256 m always lies in one photo tile. */
  const surfaceAt = (i: number, j: number) => {
    const key = `${Math.floor((i * SQUARE_M) / photoM)}_${Math.floor((j * SQUARE_M) / photoM)}`;
    let made = surfaces.get(key);
    if (!made) {
      const photo = photos.get(key) ?? noPhoto;
      const uniforms = {
        ...light, near: photo.near, nearIn: photo.nearIn,
        nearAt: { value: new THREE.Vector4(photo.tile[0] * photoM - origin.x, photo.tile[1] * photoM - origin.z, 1 / photoM, 1 / photoM) },
      };
      made = {
        ground: keep(new THREE.ShaderMaterial({ uniforms, vertexShader: PLAIN_VERTEX, fragmentShader: GROUND_FRAGMENT, side: THREE.DoubleSide, transparent: true })),
        solid: keep(new THREE.ShaderMaterial({ uniforms, vertexShader: SOLID_VERTEX, fragmentShader: SOLID_FRAGMENT, side: THREE.DoubleSide, transparent: photo.edge })),
      };
      surfaces.set(key, made);
    }
    return made;
  };

  const geometries: THREE.BufferGeometry[] = [];
  // The sea of the same photo, one sheet for each of its tiles, just below the waterline.
  for (const [i, j] of manifest.photo.tiles) {
    const [x0, z0] = [i * photoM - origin.x, j * photoM - origin.z];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x0, SEA_Y, z0, x0 + photoM, SEA_Y, z0, x0 + photoM, SEA_Y, z0 + photoM, x0, SEA_Y, z0 + photoM], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    geometries.push(g);
    const sheet = new THREE.Mesh(g, surfaceAt((i * photoM) / SQUARE_M, (j * photoM) / SQUARE_M).ground);
    sheet.renderOrder = -1;
    scene.add(sheet);
  }
  for (const { i, j, points, index } of groundSquares(manifest, numbers)) {
    for (let k = 0; k < points.length; k += 3) {
      points[k]! -= origin.x;
      points[k + 2]! -= origin.z;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(points, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    geometries.push(g);
    scene.add(new THREE.Mesh(g, surfaceAt(i, j).ground));
  }

  const squares: { mesh: THREE.Mesh; far: number; all: number }[] = [];
  let waiting: SolidSquare[] = solidSquares(manifest, numbers);
  const flat = (ring: readonly (readonly [number, number])[]) =>
    ring.length === 4 ? [[0, 1, 2], [0, 2, 3]] : THREE.ShapeUtils.triangulateShape(ring.map(([x, z]) => new THREE.Vector2(x, z)), []);
  const build = (square: SolidSquare) => {
    const made = buildSolids(square.read(), square.far, square, origin, flat);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(made.position, 3));
    g.setAttribute('face', new THREE.BufferAttribute(made.face, 4));
    g.setAttribute('colour', new THREE.BufferAttribute(made.colour, 4, true));
    g.setIndex(new THREE.BufferAttribute(made.index, 1));
    g.computeBoundingSphere();
    geometries.push(g);
    const mesh = new THREE.Mesh(g, surfaceAt(square.i, square.j).solid);
    mesh.renderOrder = 1;
    scene.add(mesh);
    squares.push({ mesh, far: made.farCount, all: made.index.length });
  };

  const instanced: THREE.InstancedMesh[] = [];
  const paint = new THREE.Color();
  const setColour = (mesh: THREE.InstancedMesh, k: number, code: number) => {
    const [r, g, b] = rgb565(code);
    // The shaders do their own conversion, so the numbers go through unchanged.
    mesh.setColorAt(k, paint.setRGB(r / 255, g / 255, b / 255, THREE.LinearSRGBColorSpace));
  };

  const plainTree = crown([[0, 0, 0, 1]], 0);
  const leafyTree = crown(LOBES, 1);
  geometries.push(plainTree, leafyTree);
  const groves: THREE.InstancedMesh[] = [];
  {
    const n = manifest.treeCount;
    const tree = (list: number, k: number) => numbers.trees[list * n + k]!;
    const bySquare = new Map<number, number[]>();
    for (let k = 0; k < n; k++) {
      const key = Math.floor(tree(0, k) / 10 / photoM) * 1000 + Math.floor(tree(1, k) / 10 / photoM);
      const list = bySquare.get(key);
      if (list) list.push(k);
      else bySquare.set(key, [k]);
    }
    const [whole, fading] = [false, true].map((transparent) => keep(new THREE.ShaderMaterial({ uniforms: light, vertexShader: TREE_VERTEX, fragmentShader: TREE_FRAGMENT, transparent })));
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const at = new THREE.Vector3();
    const scale = new THREE.Vector3();
    for (const [key, members] of bySquare) {
      const edge = photos.get(`${Math.floor(key / 1000)}_${key % 1000}`)?.edge ?? true;
      const mesh = new THREE.InstancedMesh(plainTree, edge ? fading : whole, members.length);
      mesh.renderOrder = 1;
      members.forEach((k, slot) => {
        const height = tree(3, k) / 20;
        const half = height * 0.42;
        const radius = tree(4, k) / 20;
        at.set(tree(0, k) / 10 - origin.x, tree(2, k) / 20 + height - half, tree(1, k) / 10 - origin.z);
        mesh.setMatrixAt(slot, matrix.compose(at, turn.setFromAxisAngle(up, k * 2.4), scale.set(radius, half, radius)));
        setColour(mesh, slot, tree(5, k));
      });
      mesh.computeBoundingSphere();
      groves.push(mesh);
      instanced.push(mesh);
      scene.add(mesh);
    }
  }

  {
    const cube = unitCube();
    geometries.push(cube);
    const mesh = new THREE.InstancedMesh(cube, keep(new THREE.ShaderMaterial({ uniforms: light, vertexShader: BEAM_VERTEX, fragmentShader: BEAM_FRAGMENT })), manifest.beamCount);
    const matrix = new THREE.Matrix4();
    const [a, b, along, side, over] = Array.from({ length: 5 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    for (let k = 0; k < manifest.beamCount; k++) {
      const v = numbers.beams.subarray(k * 9, k * 9 + 9);
      a.set(v[0]! / 10 - origin.x, v[1]! / 10, v[2]! / 10 - origin.z);
      b.set(v[3]! / 10 - origin.x, v[4]! / 10, v[5]! / 10 - origin.z);
      const [wide, high] = [v[6]! / 100, v[7]! / 100];
      along.subVectors(b, a);
      const length = along.length();
      along.normalize();
      over.set(0, 1, 0);
      if (Math.abs(along.y) > 0.98) over.set(0.178, 0, -0.984);
      side.crossVectors(over, along).normalize();
      over.crossVectors(along, side);
      matrix.makeBasis(side.multiplyScalar(wide), over.multiplyScalar(high), along.multiplyScalar(length + Math.min(wide, high) * 0.6)).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      mesh.setMatrixAt(k, matrix);
      setColour(mesh, k, v[8]!);
    }
    mesh.computeBoundingSphere();
    instanced.push(mesh);
    scene.add(mesh);
  }

  const corner = new THREE.Vector4();
  /** Where a point falls on the screen (-1 to 1) and how many pixels a metre takes there. */
  const see = (clip: THREE.Matrix4, x: number, y: number, z: number, viewHeightPx: number) => {
    corner.set(x, y, z, 1).applyMatrix4(clip);
    const w = corner.w;
    const [sx, sy] = [corner.x / w, corner.y / w];
    const m = clip.elements;
    const scale = Math.hypot(m[0]!, m[4]!, m[8]!) + Math.hypot(m[1]!, m[5]!, m[9]!);
    return { ahead: w > 0, sx, sy, pixels: w > 0 ? (scale / 2 / w) * viewHeightPx * 0.5 : Infinity };
  };

  let loading = 0;
  const choosePhotos = (clip: THREE.Matrix4, viewHeightPx: number) => {
    const half = photoM / 2;
    const wanted = [...photos.values()]
      .map((photo) => {
        const cx = photo.tile[0] * photoM + half - origin.x;
        const cz = photo.tile[1] * photoM + half - origin.z;
        let best = 0;
        for (const [ox, oz] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const at = see(clip, cx + ox * half, 0, cz + oz * half, viewHeightPx);
          if (at.ahead && Math.abs(at.sx) < 1.3 && Math.abs(at.sy) < 1.3) best = Math.max(best, at.pixels);
        }
        return { photo, best };
      })
      .filter(({ best }) => best > 0.35)
      .sort((p, q) => q.best - p.best)
      .slice(0, detail.photos)
      .map(({ photo }) => photo);
    for (const photo of photos.values()) {
      if (photo.state !== 'shown' || wanted.includes(photo)) continue;
      // Kept while there is room; a view that comes back finds it.
      if ([...photos.values()].filter((p) => p.state === 'shown').length <= detail.photos) break;
      textures.delete(photo.near.value);
      photo.near.value.dispose();
      photo.near.value = blank;
      photo.nearIn.value = 0;
      photo.state = 'none';
    }
    for (const photo of wanted) {
      if (loading >= 2) return;
      if (photo.state !== 'none') continue;
      photo.state = 'loading';
      loading++;
      void loadPhoto(photo.tile)
        .then((texture) => {
          if (!texture) return;
          photo.near.value = texture;
          photo.nearIn.value = 1;
          photo.state = 'shown';
        })
        .catch((error) => {
          photo.state = 'failed';
          console.warn('[world] port photo', error);
        })
        .finally(() => {
          loading--;
          if (!gone) changed();
        });
    }
  };

  const back = new THREE.Matrix4();
  return {
    scene,
    setSun([x, y, z], day, red) {
      light.sun.value.set(x, y, z).normalize();
      light.day.value = day;
      light.red.value = red ? 1 : 0;
    },
    setDetail(next) {
      detail = next;
    },
    whole: () => waiting.length === 0,
    prepare(clip, viewHeightPx) {
      // The eye is where the clip matrix sends w to nothing: far enough along the view for the sides.
      back.copy(clip).invert();
      const near = new THREE.Vector4(0, 0, -1, 1).applyMatrix4(back);
      light.eye.value.set(near.x / near.w, near.y / near.w, near.z / near.w);
      if (waiting.length > 0) {
        const nearness = (s: SolidSquare) => {
          const at = see(clip, (s.i + 0.5) * SQUARE_M - origin.x, 0, (s.j + 0.5) * SQUARE_M - origin.z, viewHeightPx);
          return at.ahead ? Math.max(Math.abs(at.sx), Math.abs(at.sy)) : 1e6;
        };
        const order = new Map(waiting.map((s) => [s, nearness(s)]));
        waiting.sort((p, q) => order.get(q)! - order.get(p)!);
        const until = performance.now() + BUILD_MS;
        while (waiting.length > 0 && performance.now() < until) build(waiting.pop()!);
      }
      for (const { mesh, far, all } of squares) {
        const { center } = mesh.geometry.boundingSphere!;
        mesh.geometry.setDrawRange(0, see(clip, center.x, center.y, center.z, viewHeightPx).pixels > detail.smallFrom ? all : far);
      }
      for (const grove of groves) {
        const { center } = grove.boundingSphere!;
        grove.geometry = see(clip, center.x, center.y, center.z, viewHeightPx).pixels > detail.leavesFrom ? leafyTree : plainTree;
      }
      choosePhotos(clip, viewHeightPx);
      return waiting.length > 0;
    },
    dispose() {
      gone = true;
      waiting = [];
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) {
        (t.image as { close?: () => void } | undefined)?.close?.();
        t.dispose();
      }
      for (const mesh of instanced) mesh.dispose();
      scene.clear();
    },
  };
}
