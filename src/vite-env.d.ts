/// <reference types="vite/client" />

declare module 'gltfpack' {
  export function init(wasm: Promise<Uint8Array | ArrayBuffer>): void;
  export function pack(
    args: string[],
    iface: {
      read: (path: string) => Uint8Array | undefined;
      write: (path: string, data: Uint8Array) => void;
    }
  ): Promise<string>;
}

declare module 'highs/runtime?url' {
  const src: string;
  export default src;
}
