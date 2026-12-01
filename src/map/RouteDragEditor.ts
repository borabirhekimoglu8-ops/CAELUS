import { haversineNm } from '../routing/maritimeSeaRouter';
import { caelusEventBus } from '../contracts/events';

export interface RouteDragEditorState {
  originUnlocode: string;
  destinationUnlocode: string;
  viaPoints: [number, number][];
}

function roundCoord(pt: [number, number]): [number, number] {
  return [Number(pt[0].toFixed(4)), Number(pt[1].toFixed(4))];
}

/**
 * Harita üzerinde sürükle-bırak ara nokta (viaPoint) ekleme, taşıma ve sıfırlama editörü.
 */
export class RouteDragEditor {
  private state: RouteDragEditorState;

  constructor(originUnlocode: string, destinationUnlocode: string, initialVia: [number, number][] = []) {
    this.state = {
      originUnlocode,
      destinationUnlocode,
      viaPoints: initialVia.map(roundCoord),
    };
  }

  public getViaPoints(): [number, number][] {
    return [...this.state.viaPoints];
  }

  public insertViaPointOrdered(
    clickedCoord: [number, number],
    currentPathCoords: readonly [number, number][]
  ): [number, number][] {
    const clean = roundCoord(clickedCoord);
    if (this.state.viaPoints.length === 0 || currentPathCoords.length < 2) {
      this.state.viaPoints = [clean];
    } else {
      // Mevcut ara noktalara göre rota ilerleme sırasını koru
      let bestInsertIdx = this.state.viaPoints.length;
      let minScore = Infinity;
      for (let i = 0; i <= this.state.viaPoints.length; i++) {
        const prev = i === 0 ? currentPathCoords[0] : this.state.viaPoints[i - 1];
        const next =
          i === this.state.viaPoints.length
            ? currentPathCoords[currentPathCoords.length - 1]
            : this.state.viaPoints[i];
        const detour = haversineNm(prev, clean) + haversineNm(clean, next) - haversineNm(prev, next);
        if (detour < minScore) {
          minScore = detour;
          bestInsertIdx = i;
        }
      }
      const nextList = [...this.state.viaPoints];
      nextList.splice(bestInsertIdx, 0, clean);
      this.state.viaPoints = nextList;
    }

    this.emitUpdate(0);
    return this.getViaPoints();
  }

  public moveViaPoint(index: number, nextCoord: [number, number], totalDistanceNm = 0): [number, number][] {
    if (index < 0 || index >= this.state.viaPoints.length) {
      return this.getViaPoints();
    }
    const updated = [...this.state.viaPoints];
    updated[index] = roundCoord(nextCoord);
    this.state.viaPoints = updated;
    this.emitUpdate(totalDistanceNm);
    return this.getViaPoints();
  }

  public removeViaPoint(index: number): [number, number][] {
    if (index < 0 || index >= this.state.viaPoints.length) {
      return this.getViaPoints();
    }
    this.state.viaPoints = this.state.viaPoints.filter((_, i) => i !== index);
    this.emitUpdate(0);
    return this.getViaPoints();
  }

  public reset(): [number, number][] {
    this.state.viaPoints = [];
    this.emitUpdate(0);
    return [];
  }

  private emitUpdate(totalDistanceNm: number): void {
    caelusEventBus.publish('route:updated', {
      originUnlocode: this.state.originUnlocode,
      destinationUnlocode: this.state.destinationUnlocode,
      viaPoints: this.state.viaPoints,
      totalDistanceNm: Math.max(0, totalDistanceNm),
    });
  }
}
