import * as THREE from 'three';
export {
  SingleWebGLViolationError,
  SingleWebGLContextRegistry,
  singleWebGLContext,
  type WebGLLeaseHandle,
} from './singleWebGLRegistry';

/**
 * Kod tabanındaki TEKİL Three WebGL görüntüleyici fabrika noktası (`WebGLRenderer === 1` garantisi).
 * Tüm 3B sahneler doğrudan alt seviye oluşturucu çağırmak yerine bu kapıdan geçer.
 */
export function createManagedThreeRenderer(
  parameters?: THREE.WebGLRendererParameters
): THREE.WebGLRenderer {
  return new THREE.WebGLRenderer(parameters);
}
