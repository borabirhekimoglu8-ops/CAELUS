import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { sharedWebGLRenderer } from '../three/sharedWebGLRenderer';
import { SEA_TWIN_HORIZONS_H, type SeaTwinAccuracy, type SeaTwinHorizon } from '../domain/seaTwin/accuracy';
import type { PortTwinCategory, PortTwinSnapshot } from '../domain/seaTwin/portTwin';
import {
  boxSizeM,
  CATEGORY_COLOR,
  classModelFor,
  modelYaw,
  nearestForModels,
  HIGHLIGHTED,
  osmToTwinGeometry,
  scrubShips,
  twinHorizons,
  type ScrubbedShip,
  type TwinGeometry,
} from '../domain/seaTwin/portTwinScene';

/**
 * Live 3D port twin (Task 13, Track A4) behind `sea_twin_beta`, loaded only when it is opened.
 *
 * Quays, piers, breakwaters, berths, basins and anchorages come from OpenStreetMap (ODbL, rebuilt
 * weekly); ships come from the hourly AIS snapshot of the port box, sized by their AIS length
 * (or by their type's usual size when AIS sends none, drawn lighter). Tugs and pilots carry a
 * beacon. The time control moves ships with the future view: only to horizons the port's area has
 * measured, and each moved ship with its measured p90 error ring. Heights are exaggerated 3x.
 */

type Lang = 'tr' | 'en' | 'el' | 'fr';

const COPY: Record<Lang, {
  title: (name: string) => string;
  close: string;
  loading: string;
  unreachable: string;
  notYet: string;
  noWebgl: string;
  snapshot: (utc: string) => string;
  now: string;
  hours: (h: number) => string;
  notMeasured: string;
  summary: (n: number, moved: number, faded: number) => string;
  ringNote: string;
  categories: Record<PortTwinCategory, string>;
  typeSized: string;
  fadedLegend: string;
  heightNote: string;
  osmCounts: (walls: number, anchorages: number, berths: number) => string;
  models: string;
  modelsLoading: string;
  modelStats: (own: number, cls: number, silhouette: number) => string;
  noAnchorage: string;
  help: string;
}> = {
  tr: {
    title: (n) => `3B liman ikizi: ${n}`,
    close: 'Kapat',
    loading: 'liman verisi okunuyor…',
    unreachable: 'Liman ikizi verisine ulaşılamadı.',
    notYet: 'Liman ikizi henüz yayımlanmadı; ilk saatlik çalıştırma bekleniyor.',
    noWebgl: 'Bu tarayıcı 3B çizimi açamadı. Sayılar aşağıda.',
    snapshot: (u) => `AIS görüntüsü ${u} UTC`,
    now: 'şimdi',
    hours: (h) => `+${h} sa`,
    notMeasured: 'ölçülmedi',
    summary: (n, m, f) => `${n} gemi · ${m} tahmin konumunda · ${f} soluk (ölçülmüş hata bandı yok)`,
    ringNote: 'Halka: bu alan, ufuk ve yöntem için ölçülen p90 konum hatası.',
    categories: { tug: 'römorkör', pilot: 'kılavuz', tanker: 'tanker', cargo: 'kargo', passenger: 'yolcu', service: 'hizmet', other: 'diğer' },
    typeSized: 'açık renk: AIS boyu yok, tip ortalaması',
    fadedLegend: 'soluk: tahmin edilmedi',
    heightNote: 'yükseklikler 3× abartılı',
    osmCounts: (w, a, b) => `OSM: ${w} rıhtım/iskele/mendirek parçası, ${a} demir yeri, ${b} rıhtım yeri`,
    noAnchorage: 'Bu kutuda OSM’de demir yeri alanı yok.',
    help: 'Sürükle: döndür · tekerlek: yakınlaş · sağ tık: kaydır',
    models: 'Yakındaki gemileri modelleriyle göster',
    modelsLoading: 'modeller yükleniyor…',
    modelStats: (o, c, s) => `Görünüm ortasındaki 4 km içinde: ${o} gemi kendi modeliyle (bu tarayıcının model kasasında), ${c} gemi tip modeliyle${s ? `, ${s} sade siluetle` : ''}. Modeller gerçek ölçekte; "diğer" gemiler gövde çizimiyle kalır.`,
  },
  en: {
    title: (n) => `3D port twin: ${n}`,
    close: 'Close',
    loading: 'reading port data…',
    unreachable: 'Port twin data could not be reached.',
    notYet: 'Port twin not published yet; waiting for the first hourly run.',
    noWebgl: 'This browser could not open the 3D view. Counts are below.',
    snapshot: (u) => `AIS snapshot ${u} UTC`,
    now: 'now',
    hours: (h) => `+${h} h`,
    notMeasured: 'not measured',
    summary: (n, m, f) => `${n} ships · ${m} at forecast position · ${f} faded (no measured error band)`,
    ringNote: 'Ring: measured p90 position error for this area, horizon and method.',
    categories: { tug: 'tug', pilot: 'pilot', tanker: 'tanker', cargo: 'cargo', passenger: 'passenger', service: 'service', other: 'other' },
    typeSized: 'light: no AIS length, type average',
    fadedLegend: 'faded: not forecast',
    heightNote: 'heights exaggerated 3×',
    osmCounts: (w, a, b) => `OSM: ${w} quay/pier/breakwater segments, ${a} anchorages, ${b} berths`,
    noAnchorage: 'No anchorage area is mapped in OSM inside this box.',
    help: 'Drag: rotate · wheel: zoom · right-click: pan',
    models: 'Show nearby ships as models',
    modelsLoading: 'loading models…',
    modelStats: (o, c, s) => `Within 4 km of the view's centre: ${o} ships as their own model (from this browser's model vault), ${c} as their type's model${s ? `, ${s} as a plain silhouette` : ''}. Models are true to scale; "other" ships keep their drawn hull.`,
  },
  el: {
    title: (n) => `Τρισδιάστατο ψηφιακό δίδυμο λιμένα: ${n}`,
    close: 'Κλείσιμο',
    loading: 'ανάγνωση δεδομένων λιμένα…',
    unreachable: 'Τα δεδομένα του διδύμου δεν είναι διαθέσιμα.',
    notYet: 'Δεν έχει δημοσιευθεί ακόμη· αναμένεται η πρώτη ωριαία εκτέλεση.',
    noWebgl: 'Αυτός ο περιηγητής δεν μπόρεσε να ανοίξει την 3Δ προβολή. Οι αριθμοί είναι παρακάτω.',
    snapshot: (u) => `Στιγμιότυπο AIS ${u} UTC`,
    now: 'τώρα',
    hours: (h) => `+${h} ώ`,
    notMeasured: 'δεν μετρήθηκε',
    summary: (n, m, f) => `${n} πλοία · ${m} σε θέση πρόβλεψης · ${f} αχνά (χωρίς μετρημένο σφάλμα)`,
    ringNote: 'Δακτύλιος: μετρημένο σφάλμα θέσης p90 για την περιοχή, τον ορίζοντα και τη μέθοδο.',
    categories: { tug: 'ρυμουλκό', pilot: 'πλοηγίδα', tanker: 'δεξαμενόπλοιο', cargo: 'φορτηγό', passenger: 'επιβατηγό', service: 'υπηρεσιακό', other: 'άλλο' },
    typeSized: 'ανοιχτό: χωρίς μήκος AIS, μέσος όρος τύπου',
    fadedLegend: 'αχνό: χωρίς πρόβλεψη',
    heightNote: 'τα ύψη τριπλασιασμένα',
    osmCounts: (w, a, b) => `OSM: ${w} τμήματα κρηπιδωμάτων/προβλητών, ${a} αγκυροβόλια, ${b} θέσεις πρόσδεσης`,
    noAnchorage: 'Δεν υπάρχει χαρτογραφημένο αγκυροβόλιο στο OSM σε αυτό το πλαίσιο.',
    help: 'Σύρετε: περιστροφή · ροδέλα: ζουμ · δεξί κλικ: μετακίνηση',
    models: 'Εμφάνιση κοντινών πλοίων ως μοντέλα',
    modelsLoading: 'φόρτωση μοντέλων…',
    modelStats: (o, c, s) => `Σε 4 km από το κέντρο: ${o} πλοία με το δικό τους μοντέλο (από το αποθετήριο αυτού του περιηγητή), ${c} με το μοντέλο του τύπου τους${s ? `, ${s} ως απλή σιλουέτα` : ''}. Τα μοντέλα είναι σε πραγματική κλίμακα.`,
  },
  fr: {
    title: (n) => `Jumeau portuaire 3D : ${n}`,
    close: 'Fermer',
    loading: 'lecture des données du port…',
    unreachable: 'Données du jumeau portuaire inaccessibles.',
    notYet: 'Pas encore publié ; première exécution horaire attendue.',
    noWebgl: 'Ce navigateur n’a pas pu ouvrir la vue 3D. Les chiffres sont ci-dessous.',
    snapshot: (u) => `Instantané AIS ${u} UTC`,
    now: 'maintenant',
    hours: (h) => `+${h} h`,
    notMeasured: 'non mesuré',
    summary: (n, m, f) => `${n} navires · ${m} en position prévue · ${f} estompés (pas d’erreur mesurée)`,
    ringNote: 'Anneau : erreur de position p90 mesurée pour cette zone, cet horizon et cette méthode.',
    categories: { tug: 'remorqueur', pilot: 'pilote', tanker: 'pétrolier', cargo: 'cargo', passenger: 'passagers', service: 'service', other: 'autre' },
    typeSized: 'clair : pas de longueur AIS, moyenne du type',
    fadedLegend: 'estompé : non prévu',
    heightNote: 'hauteurs exagérées 3×',
    osmCounts: (w, a, b) => `OSM : ${w} segments de quai/jetée/brise-lames, ${a} mouillages, ${b} postes`,
    noAnchorage: 'Aucune zone de mouillage cartographiée dans OSM dans ce cadre.',
    help: 'Glisser : tourner · molette : zoom · clic droit : déplacer',
    models: 'Afficher les navires proches en modèles',
    modelsLoading: 'chargement des modèles…',
    modelStats: (o, c, s) => `À moins de 4 km du centre : ${o} navires avec leur propre modèle (coffre de modèles de ce navigateur), ${c} avec le modèle de leur type${s ? `, ${s} en silhouette simple` : ''}. Modèles à l’échelle réelle ; les navires « autres » gardent leur coque dessinée.`,
  },
};

function pickLang(locale: string | undefined): Lang {
  const l = (locale ?? 'tr').slice(0, 2).toLowerCase();
  return l === 'en' || l === 'el' || l === 'fr' ? l : 'tr';
}

const VERT = 3;
const KIND_COLOR: Record<string, string> = { quay: '#E7E5E4', pier: '#D6D3D1', breakwater: '#A8A29E', coast: '#84CC16', basin: '#38BDF8', anchorage: '#FBBF24' };

type Load<T> = { kind: 'loading' } | { kind: 'unreachable' } | { kind: 'not_yet' } | { kind: 'ok'; data: T };

async function loadLayer<T>(port: string, layer: 'ships' | 'osm', listKey: string): Promise<Load<T>> {
  try {
    const r = await fetch(`/api/v1/sea-twin/port-twin?port=${port}&layer=${layer}`, { headers: { Accept: 'application/json' } });
    const body = (await r.json().catch(() => null)) as (Record<string, unknown> & { ok?: boolean; error?: string }) | null;
    if (r.ok && body?.ok && Array.isArray(body[listKey])) return { kind: 'ok', data: body as unknown as T };
    if (body?.error === 'NOT_MEASURED_YET') return { kind: 'not_yet' };
    return { kind: 'unreachable' };
  } catch {
    return { kind: 'unreachable' };
  }
}

interface OsmFile {
  features: Array<{ properties?: { kind?: string; name?: string; ref?: string } | null; geometry?: { type: string; coordinates: unknown } | null }>;
  attribution?: string;
  generatedAtUtc?: string;
}

/** Ship hull with a pointed bow: unit length along -z, unit beam along x, unit height along +y. */
function hullGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0.5);
  s.lineTo(0.5, 0.25);
  s.lineTo(0.5, -0.5);
  s.lineTo(-0.5, -0.5);
  s.lineTo(-0.5, 0.25);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

function buildStatic(geo: TwinGeometry, widthM: number, depthM: number): THREE.Group {
  const group = new THREE.Group();
  const water = new THREE.Mesh(new THREE.PlaneGeometry(widthM, depthM), new THREE.MeshBasicMaterial({ color: 0x0b2a43 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -1;
  group.add(water);

  // Anchorages filled, basins outlined.
  for (const a of geo.areas) {
    const shape = new THREE.Shape(a.ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    if (a.kind === 'anchorage') {
      const m = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshBasicMaterial({ color: KIND_COLOR.anchorage, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2;
      group.add(m);
    }
    const pts = a.ring.map(([x, z]) => new THREE.Vector3(x, 0.5, z));
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: KIND_COLOR[a.kind] })));
  }

  // Structure walls as one mesh, their footprints as one line set so they read from above too.
  const pos: number[] = [];
  const col: number[] = [];
  const edge: number[] = [];
  const edgeCol: number[] = [];
  const c = new THREE.Color();
  for (const w of geo.walls) {
    c.set(KIND_COLOR[w.kind] ?? '#D6D3D1');
    const [a, b, cc, d] = w.quad.map(([x, y, z]) => [x, y * VERT, z]);
    for (const v of [a, b, cc, a, cc, d]) {
      pos.push(v[0], v[1], v[2]);
      col.push(c.r, c.g, c.b);
    }
    edge.push(d[0], d[1], d[2], cc[0], cc[1], cc[2]);
    edgeCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
  }
  if (pos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    group.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    const e = new THREE.BufferGeometry();
    e.setAttribute('position', new THREE.Float32BufferAttribute(edge, 3));
    e.setAttribute('color', new THREE.Float32BufferAttribute(edgeCol, 3));
    group.add(new THREE.LineSegments(e, new THREE.LineBasicMaterial({ vertexColors: true })));
  }

  if (geo.berths.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(geo.berths.flatMap((b) => [b.x, 2, b.z]), 3));
    group.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x67e8f9, size: 4, sizeAttenuation: false })));
  }
  return group;
}

function buildShips(ships: readonly ScrubbedShip[], hull: THREE.BufferGeometry, skip: ReadonlySet<number> = new Set()): THREE.Group {
  const group = new THREE.Group();
  const groups: Record<'solid' | 'typed' | 'faded', ScrubbedShip[]> = { solid: [], typed: [], faded: [] };
  ships.forEach((s, i) => {
    if (!skip.has(i)) groups[s.state === 'faded' ? 'faded' : s.lengthFromType ? 'typed' : 'solid'].push(s);
  });
  const opacity = { solid: 1, typed: 0.6, faded: 0.25 } as const;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  for (const key of ['solid', 'typed', 'faded'] as const) {
    const list = groups[key];
    if (!list.length) continue;
    const mat = new THREE.MeshBasicMaterial({ transparent: opacity[key] < 1, opacity: opacity[key], depthWrite: opacity[key] === 1 });
    const mesh = new THREE.InstancedMesh(hull, mat, list.length);
    list.forEach((s, i) => {
      q.setFromAxisAngle(up, -(s.headingRad ?? 0));
      const h = Math.max(6, s.beamM * 0.5) * VERT;
      m4.compose(new THREE.Vector3(s.x, 0, s.z), q, new THREE.Vector3(s.beamM, h, s.lengthM));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, color.set(CATEGORY_COLOR[s.category]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);
  }

  // Beacons over tugs and pilots; p90 rings and tracks for ships that moved.
  const beacon: number[] = [];
  const beaconCol: number[] = [];
  const ring: number[] = [];
  for (const s of ships) {
    if (HIGHLIGHTED.has(s.category) && s.state !== 'faded') {
      color.set(CATEGORY_COLOR[s.category]);
      beacon.push(s.x, 0, s.z, s.x, 180, s.z);
      beaconCol.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
    if (s.state === 'projected' && s.band && s.band.p90Nm > 0) {
      const r = s.band.p90Nm * 1852;
      for (let i = 0; i < 48; i++) {
        const a0 = (i / 48) * Math.PI * 2;
        const a1 = ((i + 1) / 48) * Math.PI * 2;
        ring.push(s.x + r * Math.cos(a0), 1, s.z + r * Math.sin(a0), s.x + r * Math.cos(a1), 1, s.z + r * Math.sin(a1));
      }
    }
  }
  if (beacon.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(beacon, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(beaconCol, 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })));
  }
  if (ring.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.7 })));
  }
  return group;
}

type ModelKind = 'own' | 'class' | 'silhouette';

/**
 * A ship's 3D model: its own sealed model from the IMO vault when this browser holds one, else the
 * class model for its category, else nothing (it keeps its drawn hull). Shared geometry from the
 * model cache is never disposed here.
 */
async function loadShipModel(s: ScrubbedShip, renderer: THREE.WebGLRenderer): Promise<{ obj: THREE.Object3D; kind: ModelKind } | null> {
  const { neonGlbManager, seatVesselAtWaterline } = await import('../three/neonGlbManager');
  const classKey = classModelFor(s.category, s.lengthM);
  let entry: Awaited<ReturnType<typeof neonGlbManager.loadVesselClassGlb>> | null = null;
  let kind: ModelKind = 'class';
  if (s.imo) {
    try {
      const { loadImoVesselGlbWithSource } = await import('../three/glbVault');
      const res = await loadImoVesselGlbWithSource(s.imo, null);
      if (res?.source === 'imo_vault') {
        const ab = res.bytes.buffer.slice(res.bytes.byteOffset, res.bytes.byteOffset + res.bytes.byteLength) as ArrayBuffer;
        entry = await neonGlbManager.decodeAndCacheGlbBuffer(`imo:${s.imo}`, classKey ?? 'cargo_general', 0, `vault:${s.imo}`, ab, renderer);
        kind = 'own';
      }
    } catch {
      entry = null;
    }
  }
  if (!entry) {
    if (!classKey) return null;
    entry = await neonGlbManager.loadVesselClassGlb(classKey, renderer, { loaMeters: s.lengthM, beamMeters: s.beamM, draftMeters: s.beamM * 0.35 });
    kind = entry.metadata.isFallbackSilhouette ? 'silhouette' : 'class';
  }
  const model = neonGlbManager.instantiateCachedScene(entry);
  seatVesselAtWaterline(model, s.lengthM, Math.max(1, s.beamM * 0.35));
  const holder = new THREE.Group();
  holder.add(model);
  holder.position.set(s.x, 0, s.z);
  holder.rotation.y = modelYaw(s.headingRad);
  holder.userData.sharedModel = true;
  return { obj: holder, kind };
}

/** Ships within this distance of the view's centre get models, nearest first. */
const MODEL_RADIUS_M = 4000;
const MODEL_MAX = 24;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export interface PortTwin3DProps {
  port: string;
  locale?: string;
  accuracy: SeaTwinAccuracy | null;
  onClose: () => void;
}

export default function PortTwin3D({ port, locale, accuracy, onClose }: PortTwin3DProps) {
  const c = COPY[pickLang(locale)];
  const [ships, setShips] = useState<Load<PortTwinSnapshot>>({ kind: 'loading' });
  const [osm, setOsm] = useState<Load<OsmFile>>({ kind: 'loading' });
  const [horizon, setHorizon] = useState<0 | SeaTwinHorizon>(0);
  const [webgl, setWebgl] = useState<'pending' | 'ok' | 'failed'>('pending');
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<{
    scene: THREE.Scene;
    render: () => void;
    shipGroup: THREE.Group | null;
    modelGroup: THREE.Group | null;
    hull: THREE.BufferGeometry;
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
  } | null>(null);
  const [modelMode, setModelMode] = useState(false);
  const [modelCentre, setModelCentre] = useState<{ x: number; z: number } | null>(null);
  const [modelStats, setModelStats] = useState<{ own: number; cls: number; silhouette: number; loading: boolean }>({ own: 0, cls: 0, silhouette: 0, loading: false });

  useEffect(() => {
    void loadLayer<PortTwinSnapshot>(port, 'ships', 'ships').then(setShips);
    void loadLayer<OsmFile>(port, 'osm', 'features').then(setOsm);
  }, [port]);

  const snap = ships.kind === 'ok' ? ships.data : null;
  const offered = useMemo(() => (snap ? twinHorizons(accuracy, snap.area) : []), [snap, accuracy]);
  const scrubbed = useMemo(() => (snap ? scrubShips(snap, horizon, accuracy) : []), [snap, horizon, accuracy]);
  const geo = useMemo(() => (snap && osm.kind === 'ok' ? osmToTwinGeometry(snap.box, osm.data.features) : null), [snap, osm]);

  // Scene: built once the ships are in (geometry joins when it arrives).
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !snap) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = sharedWebGLRenderer.acquire(host, 'port-twin-3d');
    } catch {
      setWebgl('failed');
      return;
    }
    const { widthM, depthM } = boxSizeM(snap.box);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070d19);
    const camera = new THREE.PerspectiveCamera(45, Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight), 20, Math.max(widthM, depthM) * 4);
    const moving = scrubShips(snap, 0, null);
    const target = new THREE.Vector3(median(moving.map((s) => s.x)), 0, median(moving.map((s) => s.z)));
    camera.position.set(target.x - 2500, 9000, target.z + 9000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(target);
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 300;
    controls.maxDistance = Math.max(widthM, depthM) * 1.5;
    const render = () => renderer.render(scene, camera);
    controls.addEventListener('change', render);
    controls.update();
    const ro = new ResizeObserver(() => {
      sharedWebGLRenderer.resize(host.clientWidth, host.clientHeight);
      camera.aspect = Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight);
      camera.updateProjectionMatrix();
      render();
    });
    ro.observe(host);
    const hull = hullGeometry();
    const onEnd = () => setModelCentre({ x: controls.target.x, z: controls.target.z });
    controls.addEventListener('end', onEnd);
    sceneRef.current = { scene, render, shipGroup: null, modelGroup: null, hull, renderer, camera, controls };
    setWebgl('ok');
    render();
    return () => {
      ro.disconnect();
      controls.removeEventListener('end', onEnd);
      controls.dispose();
      const models = sceneRef.current?.modelGroup;
      if (models) scene.remove(models);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && m.geometry !== hull) m.geometry.dispose();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      hull.dispose();
      sceneRef.current = null;
      sharedWebGLRenderer.release('port-twin-3d');
    };
  }, [snap]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s || !geo || !snap || webgl !== 'ok') return;
    const { widthM, depthM } = boxSizeM(snap.box);
    const g = buildStatic(geo, widthM, depthM);
    g.name = 'static';
    s.scene.add(g);
    s.render();
    return () => {
      s.scene.remove(g);
    };
  }, [geo, snap, webgl]);

  // Ships near the view's centre that get 3D models while model mode is on.
  const picks = useMemo(
    () => (modelMode && modelCentre ? nearestForModels(scrubbed, modelCentre.x, modelCentre.z, MODEL_MAX, MODEL_RADIUS_M) : []),
    [modelMode, modelCentre, scrubbed]
  );

  useEffect(() => {
    const s = sceneRef.current;
    if (!s || webgl !== 'ok') return;
    // Ships that get a model leave the instanced hulls; any without a model come back as hulls below.
    const modelled = new Set(picks);
    if (s.shipGroup) s.scene.remove(s.shipGroup);
    if (s.modelGroup) s.scene.remove(s.modelGroup);
    s.modelGroup = null;
    s.shipGroup = buildShips(scrubbed, s.hull, modelled);
    s.scene.add(s.shipGroup);
    s.render();
    if (!picks.length) {
      setModelStats({ own: 0, cls: 0, silhouette: 0, loading: false });
      return;
    }
    let cancelled = false;
    setModelStats((m) => ({ ...m, loading: true }));
    void (async () => {
      const group = new THREE.Group();
      const stats = { own: 0, cls: 0, silhouette: 0 };
      const missing = new Set<number>();
      for (const i of picks) {
        const r = await loadShipModel(scrubbed[i], s.renderer).catch(() => null);
        if (cancelled) return;
        if (!r) {
          missing.add(i);
          continue;
        }
        group.add(r.obj);
        if (r.kind === 'own') stats.own += 1;
        else if (r.kind === 'class') stats.cls += 1;
        else stats.silhouette += 1;
      }
      if (cancelled || sceneRef.current !== s) return;
      if (missing.size) {
        // "Other" ships have no class model: draw them as hulls again.
        if (s.shipGroup) s.scene.remove(s.shipGroup);
        s.shipGroup = buildShips(scrubbed, s.hull, new Set(picks.filter((i) => !missing.has(i))));
        s.scene.add(s.shipGroup);
      }
      s.modelGroup = group;
      s.scene.add(group);
      s.render();
      setModelStats({ ...stats, loading: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [scrubbed, webgl, picks]);

  const showModels = () => {
    const s = sceneRef.current;
    if (!s) return;
    const t = s.controls.target;
    s.camera.position.set(t.x - 900, 1100, t.z + 1500);
    s.controls.update();
    s.render();
    setModelCentre({ x: t.x, z: t.z });
    setModelMode(true);
  };

  const moved = scrubbed.filter((s) => s.state === 'projected').length;
  const faded = scrubbed.filter((s) => s.state === 'faded').length;
  const anchorages = geo?.areas.filter((a) => a.kind === 'anchorage').length ?? 0;
  const btn = (active: boolean, enabled: boolean): React.CSSProperties => ({
    background: active ? '#FBBF24' : 'transparent',
    color: active ? '#1C1917' : enabled ? '#FDE68A' : '#A8A29E',
    border: `1px solid ${enabled ? '#FBBF24' : '#57534E'}`,
    borderRadius: '0px',
    padding: '3px 8px',
    fontSize: '11px',
    fontWeight: 700,
    cursor: enabled ? 'pointer' : 'not-allowed',
  });

  // Portalled to <body>: the sea twin control sits in its own stacking context under the route panel.
  return createPortal(
    <div
      data-testid="port-twin-3d"
      data-webgl={webgl}
      data-ships={snap?.ships.length ?? 0}
      data-projected={moved}
      data-faded={faded}
      data-walls={geo?.walls.length ?? 0}
      data-anchorages={anchorages}
      data-berths={geo?.berths.length ?? 0}
      data-models-own={modelStats.own}
      data-models-class={modelStats.cls}
      data-models-silhouette={modelStats.silhouette}
      data-models-loading={modelStats.loading ? 'true' : 'false'}
      role="dialog"
      aria-label={c.title(snap?.name ?? port)}
      style={{
        position: 'fixed',
        top: 56,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(980px, 94vw)',
        height: 'min(640px, 82vh)',
        zIndex: 1000,
        background: 'rgba(12, 10, 6, 0.97)',
        border: '1px solid #FBBF24',
        color: '#F5F5F4',
        fontSize: '12px',
        display: 'flex',
        flexDirection: 'column',
        padding: 10,
        gap: 6,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
        <strong style={{ color: '#FDE68A' }}>{c.title(snap?.name ?? port)}</strong>
        <button type="button" data-testid="port-twin-close" onClick={onClose} style={btn(false, true)}>
          {c.close}
        </button>
      </div>
      {ships.kind === 'loading' && <span style={{ color: '#A8A29E' }}>{c.loading}</span>}
      {ships.kind === 'unreachable' && <span data-testid="port-twin-unreachable" style={{ color: '#FCD34D', fontWeight: 600 }}>{c.unreachable}</span>}
      {ships.kind === 'not_yet' && <span data-testid="port-twin-not-yet" style={{ color: '#FCD34D', fontWeight: 600 }}>{c.notYet}</span>}
      {snap && (
        <div role="group" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ color: '#A8A29E', marginRight: 6 }}>{c.snapshot(snap.generatedAtUtc.slice(0, 16).replace('T', ' '))}</span>
          {([0, ...SEA_TWIN_HORIZONS_H] as const).map((h) => {
            const ok = h === 0 || offered.includes(h);
            return (
              <button
                key={h}
                type="button"
                data-testid={`port-twin-horizon-${h}`}
                disabled={!ok}
                aria-pressed={horizon === h}
                title={ok ? undefined : c.notMeasured}
                onClick={() => setHorizon(h)}
                style={btn(horizon === h, ok)}
              >
                {h === 0 ? c.now : c.hours(h)}
                {!ok && <span style={{ fontWeight: 400 }}>{` · ${c.notMeasured}`}</span>}
              </button>
            );
          })}
        </div>
      )}
      {snap && webgl === 'ok' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" data-testid="port-twin-models" aria-pressed={modelMode} onClick={showModels} style={btn(modelMode, true)}>
            {c.models}
          </button>
          {modelMode && (
            <span data-testid="port-twin-model-stats" style={{ color: '#D6D3D1' }}>
              {modelStats.loading ? c.modelsLoading : c.modelStats(modelStats.own, modelStats.cls, modelStats.silhouette)}
            </span>
          )}
        </div>
      )}
      <div ref={hostRef} data-testid="port-twin-canvas" style={{ flex: 1, minHeight: 200, position: 'relative', background: '#070d19' }}>
        {webgl === 'failed' && <span style={{ position: 'absolute', top: 8, left: 8, color: '#FCD34D' }}>{c.noWebgl}</span>}
      </div>
      {snap && (
        <>
          <span data-testid="port-twin-summary" style={{ fontWeight: 600 }}>
            {c.summary(snap.ships.length, moved, faded)}
          </span>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', color: '#D6D3D1' }}>
            {(Object.keys(CATEGORY_COLOR) as PortTwinCategory[]).map((k) => (
              <span key={k} data-testid={`port-twin-count-${k}`}>
                <span style={{ display: 'inline-block', width: 9, height: 9, background: CATEGORY_COLOR[k], marginRight: 4 }} />
                {`${c.categories[k]} ${snap.counts[k] ?? 0}`}
              </span>
            ))}
          </div>
          <span style={{ color: '#A8A29E' }}>{`${c.typeSized} · ${c.fadedLegend} · ${c.heightNote}${horizon !== 0 ? ` · ${c.ringNote}` : ''} · ${c.help}`}</span>
        </>
      )}
      {geo && (
        <span style={{ color: '#A8A29E' }}>
          {c.osmCounts(geo.walls.length, anchorages, geo.berths.length)}
          {anchorages === 0 ? ` ${c.noAnchorage}` : ''}
        </span>
      )}
      <span style={{ color: '#A8A29E', fontSize: '11px' }}>
        {'AIS: Open Waters (keyless) · '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" style={{ color: '#FDE68A' }}>
          © OpenStreetMap contributors (ODbL)
        </a>
      </span>
    </div>,
    document.body
  );
}
