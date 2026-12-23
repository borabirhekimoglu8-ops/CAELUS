import { describe, expect, it } from 'vitest';
import { runX64, X64Error } from '../../src/rattle/x64';

/** A static ELF file whose one segment, readable, writable and executable, holds `code`. */
function elf(code: number[]): Uint8Array {
  const bytes = new Uint8Array(120 + code.length);
  const v = new DataView(bytes.buffer);
  bytes.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]);
  v.setUint16(16, 2, true);
  v.setUint16(18, 62, true);
  v.setBigUint64(24, 0x400078n, true);
  v.setBigUint64(32, 64n, true);
  v.setUint16(54, 56, true);
  v.setUint16(56, 1, true);
  v.setUint32(64, 1, true);
  v.setUint32(68, 7, true);
  v.setBigUint64(80, 0x400000n, true);
  v.setBigUint64(96, BigInt(bytes.length), true);
  v.setBigUint64(104, BigInt(bytes.length), true);
  bytes.set(code, 120);
  return bytes;
}

const EXIT = [0xb8, 0x3c, 0, 0, 0, 0x0f, 0x05]; // mov eax, 60; syscall
const none = new Uint8Array();
const exitCode = (code: number[]) => runX64(elf([...code, ...EXIT]), none).exitCode;

describe('the x86-64 interpreter', () => {
  it('clears the upper half of a register on a 32-bit write', () => {
    // mov rdi, -1; mov edi, edi; shr rdi, 32
    expect(exitCode([0x48, 0xc7, 0xc7, 0xff, 0xff, 0xff, 0xff, 0x89, 0xff, 0x48, 0xc1, 0xef, 0x20])).toBe(0);
  });

  it('keeps the rest of a register on an 8-bit write', () => {
    // mov edi, 0x1234; mov dil, 0x56; shr edi, 8
    expect(exitCode([0xbf, 0x34, 0x12, 0, 0, 0x40, 0xb7, 0x56, 0xc1, 0xef, 0x08])).toBe(0x12);
  });

  it.each([
    ['below (unsigned)', 0x92, 0], // -1 < 1 is false without a sign
    ['less (signed)', 0x9c, 1],
    ['equal', 0x94, 0],
  ])('sets the flags of a comparison: %s', (_name, setcc, expected) => {
    // xor edi, edi; mov eax, -1; cmp eax, 1; setcc dil
    expect(exitCode([0x31, 0xff, 0xb8, 0xff, 0xff, 0xff, 0xff, 0x83, 0xf8, 0x01, 0x40, 0x0f, setcc, 0xc7])).toBe(expected);
  });

  it('divides, and refuses to divide by zero', () => {
    // xor edx, edx; mov eax, 47; mov ecx, n; div ecx; mov edi, edx
    const divide = (n: number) => exitCode([0x31, 0xd2, 0xb8, 47, 0, 0, 0, 0xb9, n, 0, 0, 0, 0xf7, 0xf1, 0x89, 0xd7]);
    expect(divide(10)).toBe(7);
    expect(() => divide(0)).toThrow(X64Error);
  });

  it('copies its input to its output', () => {
    // xor eax, eax; xor edi, edi; lea rsi, [rsp-64]; mov edx, 8; syscall; mov edx, eax; mov eax, 1; mov edi, 1; syscall; xor edi, edi
    const code = [0x31, 0xc0, 0x31, 0xff, 0x48, 0x8d, 0x74, 0x24, 0xc0, 0xba, 8, 0, 0, 0, 0x0f, 0x05, 0x89, 0xc2, 0xb8, 1, 0, 0, 0, 0xbf, 1, 0, 0, 0, 0x0f, 0x05, 0x31, 0xff];
    expect([...runX64(elf([...code, ...EXIT]), Uint8Array.of(5, 6, 7)).output]).toEqual([5, 6, 7]);
  });

  it.each([
    ['an unknown instruction', [0x0f, 0x0b]],
    ['an unknown system call', [0xb8, 0x39, 0, 0, 0, 0x0f, 0x05]], // fork
    ['memory that does not exist', [0x31, 0xc0, 0x8b, 0x00]],
    ['an endless loop', [0xeb, 0xfe]],
  ])('stops at %s', (_name, code) => {
    expect(() => runX64(elf(code), none, 10_000)).toThrow(X64Error);
  });

  it('refuses a file that is not an x86-64 program', () => {
    expect(() => runX64(new Uint8Array(200), none)).toThrow(X64Error);
  });
});
