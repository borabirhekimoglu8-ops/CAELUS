import { describe, expect, it } from 'vitest';
import index from '../../public/data/ports_index.json';
import { parsePorts, searchPorts } from '../../src/world/data/ports';

const ports = parsePorts(index);

describe('ports', () => {
  it('reads the whole shipped index', () => {
    expect(ports.length).toBeGreaterThan(11_000);
    expect(parsePorts(null)).toEqual([]);
  });

  it('finds ports on any continent by code or by name without accents', () => {
    expect(searchPorts(ports, 'nlrtm')[0]!.unlocode).toBe('NLRTM');
    expect(searchPorts(ports, 'singapore').map((p) => p.country)).toContain('SG');
    expect(searchPorts(ports, 'izmir').map((p) => p.country)).toContain('TR');
    expect(searchPorts(ports, 'santos').map((p) => p.country)).toContain('BR');
  });

  it('asks for two letters and stops at the limit', () => {
    expect(searchPorts(ports, 'a')).toEqual([]);
    expect(searchPorts(ports, 'an', 5)).toHaveLength(5);
  });
});
