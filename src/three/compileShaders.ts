/**
 * Pre-compiles a scene's shader programs in the background, safely against the view going away.
 *
 * three's `renderer.compileAsync` polls on a timer and reads `currentProgram.isReady()` from each
 * material. When the view is torn down (or a hull swapped) before the programs are ready, the
 * materials are disposed, `currentProgram` is gone and the timer throws an uncaught TypeError
 * ("Cannot read properties of undefined (reading 'isReady')") that no caller can catch.
 */
import type * as THREE from 'three';

interface Program {
  isReady(): boolean;
}

export async function compileShadersWhileAlive(
  renderer: Pick<THREE.WebGLRenderer, 'compile' | 'properties'>,
  scene: THREE.Object3D,
  camera: THREE.Camera,
  isGone: () => boolean,
  pollMs = 10
): Promise<void> {
  const pending = renderer.compile(scene, camera);
  while (pending.size > 0) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));
    if (isGone()) return;
    for (const material of pending) {
      const { currentProgram } = renderer.properties.get(material) as { currentProgram?: Program };
      // A material disposed in the meantime has no program left to wait for.
      if (!currentProgram || currentProgram.isReady()) pending.delete(material);
    }
  }
}
