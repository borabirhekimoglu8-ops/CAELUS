export interface RuntimePin {
  runtime: string;
  version: string;
  release_tag: string;
  note?: string;
  assets: Record<string, { url: string; sha256: string; bytes: number }>;
}
export function fillRuntimePin(pin: RuntimePin, folder: string): RuntimePin;
