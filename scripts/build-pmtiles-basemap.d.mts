type Ring = Array<[number, number]>;
/** A polygon's pieces in one tile, each `[outer ring, ...holes]` in tile units. */
export function polygonsInTile(rings: Ring[], z: number, x: number, y: number): Ring[][];
export function clipRingsToTile(rings: Ring[]): Ring[];
