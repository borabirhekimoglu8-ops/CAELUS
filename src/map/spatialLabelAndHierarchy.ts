/**
 * CAELUS NEON — Spatial Map Cartography Core:
 *   - Item 13: Cached Static Layers Registry (hinterlands, corridors, coastlines)
 *   - Item 15: Collision-Free Label Placement (Spatial Grid / R-Tree Culling)
 *   - Item 16: Zoom-Based Semantic Simplification (COUNTRY -> PORT_AUTHORITY -> COASTAL_FACILITY -> BERTH_PIER)
 *   - Item 52: Hairline Vector Leader Lines for displaced maritime labels
 */
import type { PortHierarchyNode, PortHierarchyNodeType } from '../contracts/ipcArrowContract';

// ---------------------------------------------------------------------------
// Item 13: Cached Static Layers Registry (parse once, zero duplicate allocations)
// ---------------------------------------------------------------------------
const staticLayerCache = new Map<string, GeoJSON.FeatureCollection>();

export function getOrBuildStaticLayer(
  layerKey: string,
  builder: () => GeoJSON.FeatureCollection
): GeoJSON.FeatureCollection {
  const hit = staticLayerCache.get(layerKey);
  if (hit) return hit;
  const built = builder();
  staticLayerCache.set(layerKey, built);
  return built;
}

export function getCachedStaticLayerCount(): number {
  return staticLayerCache.size;
}

// ---------------------------------------------------------------------------
// Item 16: Zoom-Based Semantic Simplification (Port Hierarchy)
// ---------------------------------------------------------------------------
export function allowedPortNodeTypesForZoom(zoom: number): readonly PortHierarchyNodeType[] {
  if (zoom < 4.5) return ['COUNTRY'];
  if (zoom < 8.0) return ['COUNTRY', 'PORT_AUTHORITY'];
  if (zoom < 11.5) return ['PORT_AUTHORITY', 'COASTAL_FACILITY'];
  return ['PORT_AUTHORITY', 'COASTAL_FACILITY', 'BERTH_PIER'];
}

export function filterPortHierarchyByZoom(
  nodes: readonly PortHierarchyNode[],
  zoom: number
): PortHierarchyNode[] {
  const allowed = new Set(allowedPortNodeTypesForZoom(zoom));
  return nodes.filter((n) => allowed.has(n.node_type));
}

export function semanticLabelTierForZoom(zoom: number): PortHierarchyNodeType {
  if (zoom < 4.5) return 'COUNTRY';
  if (zoom < 8.0) return 'PORT_AUTHORITY';
  if (zoom < 11.5) return 'COASTAL_FACILITY';
  return 'BERTH_PIER';
}

// ---------------------------------------------------------------------------
// Items 15 & 52: Collision-Free Label Placement (Spatial Grid) + Hairline Leader Lines
// ---------------------------------------------------------------------------
export interface LabelCandidate {
  readonly id: string;
  readonly text: string;
  readonly subtext?: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly priority: number; // higher = kept first
  readonly allowLeaderLine?: boolean;
}

export interface PlacedLabel {
  readonly id: string;
  readonly text: string;
  readonly subtext?: string;
  readonly x: number;
  readonly y: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly hasLeaderLine: boolean;
  readonly leaderPathSvg: string | null;
}

interface Box2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const LEADER_OFFSETS: readonly [number, number][] = [
  [0, -22],     // Directly above
  [26, -18],    // Upper-right leader
  [-26, -18],   // Upper-left leader
  [30, 14],     // Lower-right leader
  [-30, 14],    // Lower-left leader
  [0, 26],      // Below
];

export class SpatialLabelCuller {
  private readonly cellSize: number;
  private readonly grid = new Map<string, Box2D[]>();
  private readonly paddingPx: number;

  constructor(cellSizePx = 96, paddingPx = 6) {
    this.cellSize = Math.max(24, cellSizePx);
    this.paddingPx = Math.max(0, paddingPx);
  }

  clear(): void {
    this.grid.clear();
  }

  private cellRange(b: Box2D): [number, number, number, number] {
    return [
      Math.floor((b.minX - this.paddingPx) / this.cellSize),
      Math.floor((b.maxX + this.paddingPx) / this.cellSize),
      Math.floor((b.minY - this.paddingPx) / this.cellSize),
      Math.floor((b.maxY + this.paddingPx) / this.cellSize),
    ];
  }

  private collides(b: Box2D): boolean {
    const [cx0, cx1, cy0, cy1] = this.cellRange(b);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const bucket = this.grid.get(`${cx}:${cy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (
            b.minX - this.paddingPx < other.maxX &&
            b.maxX + this.paddingPx > other.minX &&
            b.minY - this.paddingPx < other.maxY &&
            b.maxY + this.paddingPx > other.minY
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private insert(b: Box2D): void {
    const [cx0, cx1, cy0, cy1] = this.cellRange(b);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = `${cx}:${cy}`;
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(b);
      }
    }
  }

  /**
   * Places highest-priority labels without overlap, automatically computing crisp 1px Swiss
   * cartographic vector leader lines (Item 52) when shifted from their anchor point.
   */
  placeLabels(
    candidates: readonly LabelCandidate[],
    viewportWidth: number,
    viewportHeight: number
  ): PlacedLabel[] {
    this.clear();
    const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
    const placed: PlacedLabel[] = [];

    for (const c of sorted) {
      if (
        c.anchorX < -40 ||
        c.anchorY < -40 ||
        c.anchorX > viewportWidth + 40 ||
        c.anchorY > viewportHeight + 40
      ) {
        continue;
      }

      const offsets = c.allowLeaderLine === false ? [LEADER_OFFSETS[0]] : LEADER_OFFSETS;
      for (let oi = 0; oi < offsets.length; oi++) {
        const [ox, oy] = offsets[oi];
        const centerX = c.anchorX + ox;
        const centerY = c.anchorY + oy;
        const box: Box2D = {
          minX: centerX - c.widthPx * 0.5,
          maxX: centerX + c.widthPx * 0.5,
          minY: centerY - c.heightPx * 0.5,
          maxY: centerY + c.heightPx * 0.5,
        };

        if (
          box.minX < 8 ||
          box.minY < 8 ||
          box.maxX > viewportWidth - 8 ||
          box.maxY > viewportHeight - 8
        ) {
          continue;
        }

        if (!this.collides(box)) {
          this.insert(box);
          const dist = Math.hypot(ox, oy);
          const hasLeader = dist > 12;
          // Crisp Swiss elbow leader line from anchor -> bend -> label edge
          const midX = c.anchorX + ox * 0.5;
          const midY = c.anchorY + oy * 0.72;
          const endX = centerX;
          const endY = oy < 0 ? box.maxY : box.minY;
          const leaderPathSvg = hasLeader
            ? `M ${c.anchorX.toFixed(1)} ${c.anchorY.toFixed(1)} L ${midX.toFixed(1)} ${midY.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`
            : null;

          placed.push({
            id: c.id,
            text: c.text,
            subtext: c.subtext,
            x: box.minX,
            y: box.minY,
            widthPx: c.widthPx,
            heightPx: c.heightPx,
            anchorX: c.anchorX,
            anchorY: c.anchorY,
            hasLeaderLine: hasLeader,
            leaderPathSvg,
          });
          break;
        }
      }
    }
    return placed;
  }
}
