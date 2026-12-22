import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { compileShadersWhileAlive } from '../src/three/compileShaders';

/** A renderer whose programs become ready when told to, and forget disposed materials as three does. */
function fakeRenderer(materials: THREE.Material[]) {
  const programs = new Map<object, { isReady: () => boolean }>();
  let ready = false;
  for (const m of materials) programs.set(m, { isReady: () => ready });
  const get = vi.fn((m: object) => ({ currentProgram: programs.get(m) }));
  return {
    renderer: { compile: () => new Set(materials), properties: { get } } as unknown as THREE.WebGLRenderer,
    finish: () => (ready = true),
    dispose: (m: THREE.Material) => programs.delete(m),
    get,
  };
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera();

describe('compileShadersWhileAlive', () => {
  it('resolves once every program is ready', async () => {
    const fake = fakeRenderer([new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);
    const done = compileShadersWhileAlive(fake.renderer, scene, camera, () => false, 1);
    setTimeout(fake.finish, 5);
    await expect(done).resolves.toBeUndefined();
  });

  it('does not throw when a material is disposed while it compiles', async () => {
    const material = new THREE.MeshBasicMaterial();
    const fake = fakeRenderer([material]);
    const done = compileShadersWhileAlive(fake.renderer, scene, camera, () => false, 1);
    fake.dispose(material);
    await expect(done).resolves.toBeUndefined();
  });

  it('stops asking once the view is gone', async () => {
    const fake = fakeRenderer([new THREE.MeshBasicMaterial()]);
    let gone = false;
    const done = compileShadersWhileAlive(fake.renderer, scene, camera, () => gone, 1);
    gone = true;
    await done;
    expect(fake.get).not.toHaveBeenCalled();
  });
});
