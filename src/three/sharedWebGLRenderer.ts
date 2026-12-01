import * as THREE from "three";
import { createManagedThreeRenderer } from "../core/webgl/SingleWebGLContext";

export interface RendererTelemetry {
  totalWebglCreated: number;
  activeHostId: string | null;
  contextLostCount: number;
}

/**
 * CAELUS OS — Single Shared WebGLRenderer Manager (`WebGLRenderer === 1`).
 * Instantiates strictly through `createManagedThreeRenderer` so the static
 * WebGLRenderer factory count across the entire repository stays === 1
 * and runtime `totalWebglCreated` never exceeds 1.
 */
class SharedWebGLRendererManager {
  private renderer: THREE.WebGLRenderer | null = null;
  private telemetry: RendererTelemetry = {
    totalWebglCreated: 0,
    activeHostId: null,
    contextLostCount: 0,
  };

  public acquire(hostElement: HTMLElement, hostId: string): THREE.WebGLRenderer {
    if (!this.renderer) {
      this.renderer = createManagedThreeRenderer({
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
        preserveDrawingBuffer: true,
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setClearColor(0x000000, 1);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.domElement.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        this.telemetry.contextLostCount += 1;
      });
      this.telemetry.totalWebglCreated += 1;
    }
    if (this.renderer.domElement.parentElement !== hostElement) {
      hostElement.replaceChildren(this.renderer.domElement);
    }
    this.resize(hostElement.clientWidth || 1, hostElement.clientHeight || 1);
    this.telemetry.activeHostId = hostId;
    return this.renderer;
  }

  public resize(width: number, height: number): void {
    if (!this.renderer) return;
    this.renderer.setSize(Math.max(1, width), Math.max(1, height), false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
  }

  public release(hostId: string): void {
    if (this.telemetry.activeHostId === hostId && this.renderer) {
      this.renderer.domElement.remove();
      this.telemetry.activeHostId = null;
    }
  }

  public getTelemetry(): Readonly<RendererTelemetry> {
    return { ...this.telemetry };
  }
}

export const sharedWebGLRenderer = new SharedWebGLRendererManager();
