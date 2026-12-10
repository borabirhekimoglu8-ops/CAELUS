/**
 * Lenovo ThinkPad X1 Yoga (Intel Iris Xe) Tekil WebGL Bütçe Yöneticisi
 * Aynı anda en fazla 1 adet aktif 3B grafik bağlamına izin verir.
 */
export type WebGLOwnerId = 'maplibre-deck' | 'maplibre-straits' | 'ship-studio-360' | 'fleet-studio-3d-room';

interface ActiveRegistration {
  owner: WebGLOwnerId;
  acquiredAt: number;
  release: () => void;
}

class SingleWebGLBudgetController {
  private current: ActiveRegistration | null = null;
  private switchCount = 0;
  private maxObservedActiveCount = 0;

  private syncWindowTelemetry(): void {
    if (typeof window !== 'undefined') {
      (window as any).__CAELUS_WEBGL_BUDGET__ = this.getSnapshot();
    }
  }

  /**
   * Yeni bir 3B sahne bağlamı açılmadan önce mevcut bağlamı deterministik olarak kapatır.
   */
  public acquire(owner: WebGLOwnerId, releaseCallback: () => void): () => void {
    if (this.current && this.current.owner !== owner) {
      try {
        this.current.release();
      } catch {
        // Güvenli temizlik
      }
      this.current = null;
      this.switchCount += 1;
    } else if (this.current && this.current.owner === owner) {
      try {
        this.current.release();
      } catch {
        // Aynı sahne yeniden başlatılıyorsa eskisini bırak
      }
      this.current = null;
    }

    const reg: ActiveRegistration = {
      owner,
      acquiredAt: Date.now(),
      release: releaseCallback,
    };
    this.current = reg;
    this.maxObservedActiveCount = Math.max(this.maxObservedActiveCount, 1);
    this.syncWindowTelemetry();

    return () => {
      if (this.current === reg) {
        try {
          reg.release();
        } catch {
          // Güvenli temizlik
        }
        this.current = null;
        this.syncWindowTelemetry();
      }
    };
  }

  public releaseAll(): void {
    if (this.current) {
      try {
        this.current.release();
      } catch {
        // Güvenli temizlik
      }
      this.current = null;
      this.syncWindowTelemetry();
    }
  }

  public getSnapshot(): {
    activeCount: 0 | 1;
    activeOwner: WebGLOwnerId | null;
    maxBudget: 1;
    maxObservedActiveCount: number;
    switchCount: number;
  } {
    return {
      activeCount: this.current ? 1 : 0,
      activeOwner: this.current ? this.current.owner : null,
      maxBudget: 1,
      maxObservedActiveCount: this.maxObservedActiveCount,
      switchCount: this.switchCount,
    };
  }
}

export const webglBudgetGuard = new SingleWebGLBudgetController();
if (typeof window !== 'undefined') {
  (window as any).__CAELUS_WEBGL_BUDGET__ = webglBudgetGuard.getSnapshot();
}
