export const COMPRESSIBLE: Set<string>;
export const MIN_BYTES: number;
export interface Sidecar {
  file: string;
  bytes: number;
  original: number;
}
export function precompressDir(dir: string): Sidecar[];
