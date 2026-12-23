import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { AR_TABLE_COPY, detectArSupport, tableScale, type ArSupport } from '../../domain/ar/arTable';

export interface ArTableViewerProps {
  readonly glbBuffer: ArrayBuffer;
  /** Real length overall in metres, when known; used only to print the scale. */
  readonly loaMeters: number | null;
  readonly vesselName: string;
  readonly onClose: () => void;
}

type ViewState = 'loading' | 'ready' | 'no_webgl' | 'load_failed';

async function parseGlb(buffer: ArrayBuffer, renderer: THREE.WebGLRenderer): Promise<THREE.Object3D> {
  const [{ GLTFLoader }, { MeshoptDecoder }, { neonGlbManager }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    import('../../three/neonGlbManager'),
  ]);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const ktx2 = await neonGlbManager.ensureKtx2LoaderAsync(renderer).catch(() => null);
  if (ktx2) loader.setKTX2Loader(ktx2);
  const gltf = await loader.parseAsync(buffer.slice(0), '');
  return gltf.scene;
}

/**
 * Prompt 27 (Part B.7, idea 24.9): the ship's studio GLB on a table with WebXR (immersive-ar and
 * hit-test), or in a plain 3D view where the device has no AR.
 */
export const ArTableViewer: React.FC<ArTableViewerProps> = ({ glbBuffer, loaMeters, vesselName, onClose }) => {
  const { locale } = useI18n();
  const copy = AR_TABLE_COPY[locale] ?? AR_TABLE_COPY.en;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [support, setSupport] = useState<ArSupport>('checking');
  const [view, setView] = useState<ViewState>('loading');
  const [ratio, setRatio] = useState<number | null>(null);
  const [inAr, setInAr] = useState(false);
  const [arError, setArError] = useState(false);
  const startArRef = useRef<(() => Promise<void>) | null>(null);
  const endArRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    const xr = (navigator as Navigator & { xr?: { isSessionSupported?: (m: string) => Promise<boolean> } }).xr;
    void detectArSupport(xr).then((s) => !cancelled && setSupport(s));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setView('no_webgl');
      return;
    }
    let disposed = false;
    const width = mount.clientWidth || 640;
    const height = mount.clientHeight || 420;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(1, 2, 1);
    scene.add(sun);
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.01, 20);
    camera.position.set(0.45, 0.3, 0.55);

    let model: THREE.Object3D | null = null;
    let controls: { update: () => void; dispose: () => void; target: THREE.Vector3 } | null = null;
    const reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.08, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf5e7c6 }));
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);

    void (async () => {
      try {
        const loaded = await parseGlb(glbBuffer, renderer);
        if (disposed) return;
        const box = new THREE.Box3().setFromObject(loaded);
        const size = box.getSize(new THREE.Vector3());
        const { factor, ratio: r } = tableScale(Math.max(size.x, size.z), loaMeters);
        const center = box.getCenter(new THREE.Vector3());
        loaded.position.sub(center);
        const holder = new THREE.Group();
        holder.add(loaded);
        holder.scale.setScalar(factor);
        // sit the hull on the table: lowest point at y = 0
        holder.position.y = (size.y / 2) * factor;
        model = holder;
        scene.add(holder);
        setRatio(r);
        const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
        if (disposed) return;
        const oc = new OrbitControls(camera, renderer.domElement);
        oc.target.set(0, (size.y / 2) * factor, 0);
        oc.update();
        controls = oc;
        setView('ready');
      } catch {
        if (!disposed) setView('load_failed');
      }
    })();

    let hitTestSource: XRHitTestSource | null = null;
    let session: XRSession | null = null;

    renderer.setAnimationLoop((_t, frame) => {
      if (frame && hitTestSource && renderer.xr.isPresenting) {
        const refSpace = renderer.xr.getReferenceSpace();
        const results = frame.getHitTestResults(hitTestSource);
        const pose = results.length > 0 && refSpace ? results[0].getPose(refSpace) : null;
        reticle.visible = Boolean(pose);
        if (pose) reticle.matrix.fromArray(pose.transform.matrix);
      } else {
        controls?.update();
      }
      renderer.render(scene, camera);
    });

    startArRef.current = async () => {
      const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
      if (!xr || !model) return;
      try {
        const s = await xr.requestSession('immersive-ar', {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['dom-overlay'],
          domOverlay: overlayRef.current ? { root: overlayRef.current } : undefined,
        });
        session = s;
        renderer.xr.enabled = true;
        renderer.xr.setReferenceSpaceType('local');
        await renderer.xr.setSession(s);
        const viewer = await s.requestReferenceSpace('viewer');
        hitTestSource = (await s.requestHitTestSource?.({ space: viewer })) ?? null;
        model.visible = false;
        s.addEventListener('select', () => {
          if (!model || !reticle.visible) return;
          model.position.setFromMatrixPosition(reticle.matrix);
          model.visible = true;
        });
        s.addEventListener('end', () => {
          hitTestSource?.cancel?.();
          hitTestSource = null;
          session = null;
          renderer.xr.enabled = false;
          reticle.visible = false;
          if (model) {
            model.visible = true;
            model.position.set(0, model.position.y, 0);
          }
          setInAr(false);
        });
        setInAr(true);
        setArError(false);
      } catch {
        setArError(true);
      }
    };
    endArRef.current = () => {
      void session?.end();
    };

    return () => {
      disposed = true;
      void session?.end().catch(() => undefined);
      renderer.setAnimationLoop(null);
      controls?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [glbBuffer, loaMeters]);

  const supportText =
    support === 'checking' ? copy.checking : support === 'no_xr' ? copy.noXr : support === 'no_ar' ? copy.noAr : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${copy.title}: ${vesselName}`}
      data-testid="ar-table-viewer"
      className="caelus-always-dark"
      style={{ position: 'fixed', inset: 0, zIndex: 9700, background: 'rgba(2, 8, 16, 0.92)', display: 'flex', flexDirection: 'column' }}
    >
      <header style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--caelus-border-subtle, #16304D)' }}>
        <strong style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>{`${copy.title}: ${vesselName}`}</strong>
        <button
          type="button"
          className="caelus-btn-ghost"
          aria-label={copy.closeAria}
          data-testid="ar-table-close"
          onClick={onClose}
          style={{ width: '32px', height: '32px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '0px' }}
        >
          <X size={16} />
        </button>
      </header>
      <div ref={overlayRef} style={{ padding: '8px 16px', display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', fontSize: '12.5px', color: 'var(--caelus-ink-primary, #E6EEF7)' }}>
        {supportText && <span data-testid="ar-table-support">{supportText}</span>}
        {support === 'ar' && view === 'ready' && !inAr && (
          <button type="button" className="caelus-btn-primary" data-testid="ar-table-start" onClick={() => void startArRef.current?.()} style={{ height: '36px', padding: '0 14px', borderRadius: '0px' }}>
            {copy.placeOnTable}
          </button>
        )}
        {inAr && (
          <>
            <span>{copy.tapToPlace}</span>
            <button type="button" className="caelus-btn-ghost" onClick={() => endArRef.current?.()} style={{ height: '36px', padding: '0 14px', borderRadius: '0px' }}>
              {copy.exitAr}
            </button>
          </>
        )}
        {view === 'ready' && <span data-testid="ar-table-scale">{ratio !== null ? copy.scale(ratio) : copy.scaleUnknown}</span>}
        {view === 'no_webgl' && <span role="alert">{copy.noWebgl}</span>}
        {view === 'load_failed' && <span role="alert">{copy.loadFailed}</span>}
        {arError && <span role="alert">{copy.arFailed}</span>}
      </div>
      <div ref={mountRef} data-testid="ar-table-canvas" style={{ flex: '1 1 auto', minHeight: '320px' }} />
    </div>
  );
};
