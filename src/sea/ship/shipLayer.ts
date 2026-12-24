/**
 * Draws one shipyard ship into the sea's own canvas: its reflection before the water, the ship itself after it.
 * Everything it holds on the graphics chip is given back when the ship changes.
 */
import type { ShipModel } from '../../naval/shipyard';
import { showsTowards, type LightKind } from '../../naval/shipyard/lights';
import { VERTEX_STRIDE } from '../../naval/shipyard/mesh';
import type { Program, Value } from '../engine';
import { SFS, SVS, VS } from '../shaders';
import { mix, smooth, type Vec3 } from '../sky';
import { inShipAxes, shipPlace, type ShipPose } from './pose';
import { skyRays, straightView, type RayCount } from './shadowRays';
import { DEPTH_FS, DEPTH_VS, LIGHT_FS, LIGHT_VS, LINE_FS, LINE_VS, OVER_FS, SHIP_VS, seaWithShip, shipFragment } from './shipShaders';

/** What the sea lends to the ship's drawing. */
export interface SeaTools {
  readonly gl: WebGL2RenderingContext;
  readonly program: (vertex: string, fragment: string) => Program;
  readonly use: (program: Program, values: Record<string, Value>) => void;
  readonly quad: (to: WebGLFramebuffer | null, w: number, h: number) => void;
}

/** The sea's values for this frame. */
export interface SeaFrame {
  readonly common: Record<string, Value> & { readonly pano: WebGLTexture };
  readonly sun: Vec3;
  readonly moon: Vec3;
  readonly waveM: number;
  readonly seconds: number;
  readonly dt: number;
  readonly patches: Vec3;
  readonly heights: readonly [WebGLTexture, WebGLTexture, WebGLTexture];
}

export interface ShipLayer {
  readonly seaProgram: Program;
  /** How far the ship has sailed over the wave pattern, metres. */
  readonly offset: [number, number];
  /** Draws the reflection and returns what the water needs to show it, with foam and wake. */
  before(frame: SeaFrame, pose: ShipPose, w: number, h: number): Record<string, Value>;
  after(frame: SeaFrame, pose: ShipPose, w: number, h: number): void;
  dispose(): void;
}

const LIGHT_COLOUR: Readonly<Record<LightKind, Vec3>> = {
  starboard: [0.05, 1, 0.42],
  port: [1, 0.1, 0.05],
  masthead: [1, 0.95, 0.82],
  stern: [1, 0.95, 0.82],
};
const SUN_MAP = 2048;
const KNOT = 0.5144;
/** x y z size, then the colour. */
const LIGHT_STRIDE = 7;

export function createShipLayer({ gl, program, use, quad }: SeaTools, ship: ShipModel, rays: RayCount): ShipLayer {
  const programs = {
    ship: program(SHIP_VS, shipFragment(rays)),
    depth: program(DEPTH_VS, DEPTH_FS),
    light: program(LIGHT_VS, LIGHT_FS),
    line: program(LINE_VS, LINE_FS),
    over: program(VS, OVER_FS),
  };
  const seaProgram = program(SVS, seaWithShip(SFS));
  const height = ship.measured.airDraftM;
  const undo: (() => void)[] = [];

  const mesh = (vertices: Float32Array, indices: Uint32Array) => {
    const vao = gl.createVertexArray();
    const buffers = [gl.createBuffer(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    for (const [at, size, from] of [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 3, 8], [4, 2, 11]]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, VERTEX_STRIDE * 4, from * 4);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    undo.push(() => {
      gl.deleteVertexArray(vao);
      buffers.forEach((b) => gl.deleteBuffer(b));
    });
    return { vao, count: indices.length };
  };
  const hull = mesh(ship.vertices, ship.indices);
  const cards = ship.cardIndices.length ? mesh(ship.cardVertices, ship.cardIndices) : null;
  const lines = mesh(ship.vertices, ship.lines);

  const picture = (data: Uint8Array, oneChannel = false) => {
    const t = gl.createTexture();
    const { width: w, height: h } = ship.texture;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (oneChannel) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    undo.push(() => gl.deleteTexture(t));
    return t;
  };
  const bytes = (a: Uint8ClampedArray) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const near = picture(bytes(ship.texture.near));
  const far = picture(bytes(ship.texture.far));
  const cutOut = picture(ship.mask.map((x) => x * 255), true);

  // Shadow maps: the sky's turn with the ship and are drawn once, the sun's again when the light has moved.
  const skySize = rays > 6 ? 768 : 512;
  const depthMap = (layers: number, size: number) => {
    const t = gl.createTexture();
    const kind = layers ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    gl.bindTexture(kind, t);
    if (layers) gl.texStorage3D(kind, 1, gl.DEPTH_COMPONENT24, size, size, layers);
    else gl.texStorage2D(kind, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(kind, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(kind, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    undo.push(() => gl.deleteTexture(t));
    return t;
  };
  const skyMap = depthMap(rays, skySize);
  const sunMap = depthMap(0, SUN_MAP);
  const shadowTarget = gl.createFramebuffer();
  undo.push(() => gl.deleteFramebuffer(shadowTarget));
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const castShadow = (view: number[], layer: number | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget);
    if (layer === null) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sunMap, 0);
    else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, skyMap, 0, layer);
    const size = layer === null ? SUN_MAP : skySize;
    gl.viewport(0, 0, size, size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use(programs.depth, { gm: view });
    gl.bindVertexArray(hull.vao);
    gl.drawElements(gl.TRIANGLES, hull.count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  const directions = skyRays(rays);
  const skyViews = directions.map((d) => straightView(d, ship.lengthM, ship.beamM, height));
  skyViews.forEach(castShadow);
  let sunFrom: Vec3 | null = null;
  let sunView: number[] = [];

  const lightPoints = gl.createVertexArray();
  const lightBuffer = gl.createBuffer();
  gl.bindVertexArray(lightPoints);
  gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, ship.lights.length * LIGHT_STRIDE * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, LIGHT_STRIDE * 4, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, LIGHT_STRIDE * 4, 16);
  gl.bindVertexArray(null);
  undo.push(() => {
    gl.deleteVertexArray(lightPoints);
    gl.deleteBuffer(lightBuffer);
  });

  // The ship is drawn apart with smoothed edges and laid over the water; its mirror image at half the size.
  const makeTargets = (w: number, h: number) => {
    const free: (() => void)[] = [];
    const colour = (cw: number, ch: number, levels: number) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, cw, ch);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      free.push(() => gl.deleteTexture(t));
      return t;
    };
    const frame = () => {
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      free.push(() => gl.deleteFramebuffer(f));
      return f;
    };
    const buffer = (attachment: number, format: number, bw: number, bh: number, samples: number) => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, bw, bh);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, b);
      free.push(() => gl.deleteRenderbuffer(b));
    };
    const [mw, mh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
    const mirror = colour(mw, mh, Math.floor(Math.log2(Math.max(mw, mh))) + 1);
    const mirrorTarget = frame();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mirror, 0);
    buffer(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT16, mw, mh, 0);
    const smoothTarget = frame();
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    buffer(gl.COLOR_ATTACHMENT0, gl.RGBA8, w, h, samples);
    buffer(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24, w, h, samples);
    const flat = colour(w, h, 1);
    const flatTarget = frame();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, flat, 0);
    return { w, h, mw, mh, mirror, mirrorTarget, smoothTarget, flat, flatTarget, free: () => free.forEach((f) => f()) };
  };
  let targets: ReturnType<typeof makeTargets> | null = null;

  const paint = (frame: SeaFrame, pose: ShipPose, mirrored: boolean, to: WebGLFramebuffer | null, w: number, h: number) => {
    const place = shipPlace(pose, ship.lengthM, frame.waveM, frame.seconds);
    const lit = inShipAxes(frame.sun[1] > -0.03 ? frame.sun : frame.moon, pose.heading);
    const l = Math.hypot(lit[0], Math.max(0.02, lit[1]), lit[2]);
    const from: Vec3 = [lit[0] / l, Math.max(0.02, lit[1]) / l, lit[2] / l];
    if (!sunFrom || sunFrom[0] * from[0] + sunFrom[1] * from[1] + sunFrom[2] * from[2] < 0.99999) {
      sunFrom = from;
      sunView = straightView(from, ship.lengthM, ship.beamM, height);
      castShadow(sunView, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const [d0, d1, d2] = frame.heights;
    const values: Record<string, Value> = {
      ...frame.common, B: place.basis, P: place.at, ay: mirrored ? 1 : 0, res: [w, h], d0, d1, d2, LL: frame.patches, off: offset,
    };
    if (pose.look === 'wireframe') {
      use(programs.line, values);
      gl.bindVertexArray(lines.vao);
      gl.drawElements(gl.LINES, lines.count, gl.UNSIGNED_INT, 0);
    } else {
      const section = pose.look === 'section';
      const bearing = (Math.sin(((pose.azimuth - pose.heading) * Math.PI) / 180) > 0 ? -1 : 1);
      const risen = height + 1;
      use(programs.ship, {
        ...values, tA: near, tB: far, tM: cutOut, kz: [...ship.texture.gain], gk: skyMap, gs: sunMap, gm: sunView,
        gy: skyViews.flat(), gd: directions.flat(), cz: [section ? 1 : 0, 0, bearing], fz: pose.lights,
        holo: pose.look === 'hologram' ? 0.85 : 0, kay: pose.look === 'sources' ? 1 : 0,
        insa: pose.built === null ? 1e3 : mix(-ship.draftM, risen, pose.built), boyu: risen,
        kal: rays === 6 || mirrored ? 0 : 1, bridge: ship.bridge ? [ship.bridge.y0, ship.bridge.y1] : [1e4, 1e4],
      });
      for (const part of [hull, cards]) {
        if (!part) continue;
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 0);
      }
    }
    if (pose.lights > 0 && (pose.look === 'solid' || pose.look === 'sources') && pose.built === null) {
      // Each light shows only over the arc the rules give it.
      const seen = inShipAxes([-place.at[0], 0, -place.at[2]], pose.heading);
      const angle = (Math.atan2(seen[2], seen[0]) * 180) / Math.PI;
      const shown = ship.lights.filter((x) => showsTowards(x, angle));
      gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER, 0,
        new Float32Array(shown.flatMap((x) => [...x.position, x.kind === 'masthead' ? 1.25 : 1, ...LIGHT_COLOUR[x.kind]]))
      );
      use(programs.light, { ...values, bp: h * 1.4, A: pose.lights * (mirrored ? 0.7 : 1) });
      gl.depthMask(false);
      gl.bindVertexArray(lightPoints);
      gl.drawArrays(gl.POINTS, 0, shown.length);
      gl.depthMask(true);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  };

  const offset: [number, number] = [0, 0];
  return {
    seaProgram,
    offset,
    before(frame, pose, w, h) {
      if (targets?.w !== w || targets.h !== h) {
        targets?.free();
        targets = makeTargets(w, h);
      }
      const heading = (pose.heading * Math.PI) / 180;
      const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
      const speed = pose.look === 'section' || pose.look === 'hologram' ? 0 : pose.speedKn * KNOT;
      const dt = Math.min(0.2, frame.dt);
      offset[0] += sin * speed * dt;
      offset[1] += cos * speed * dt;
      paint(frame, pose, true, targets.mirrorTarget, targets.mw, targets.mh);
      gl.bindTexture(gl.TEXTURE_2D, targets.mirror);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      const { at } = shipPlace(pose, ship.lengthM, frame.waveM, frame.seconds);
      const foam = pose.look === 'section' || pose.look === 'hologram' ? 0 : pose.built === null ? 1 : smooth(0.2, 0.5, pose.built);
      return {
        yT: targets.mirror,
        yG: pose.look === 'hologram' ? 0.49 : 1,
        gP: [at[0], at[2], sin, cos],
        gD: [ship.lengthM / 2, ship.beamM / 2, speed, foam],
      };
    },
    after(frame, pose, w, h) {
      if (!targets) return;
      paint(frame, pose, false, targets.smoothTarget, w, h);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.smoothTarget);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.flatTarget);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      use(programs.over, { s: targets.flat, A: 1 });
      quad(null, w, h);
      gl.disable(gl.BLEND);
    },
    dispose() {
      targets?.free();
      targets = null;
      undo.forEach((f) => f());
      for (const { p } of [...Object.values(programs), seaProgram]) gl.deleteProgram(p);
    },
  };
}
