/**
 * Runs a small static x86-64 Linux program inside the page or in Node.
 *
 * Rattle compiles only to x86-64 Linux, and CAELUS runs in browsers and on Cloudflare. This module
 * executes the program's own machine code, instruction by instruction, so the answer is computed by the
 * compiled Rattle program and not by a copy of its rules in TypeScript.
 *
 * It knows the integer instructions that such programs use, and the system calls read(0), write(1) and
 * exit, with the four that Rattle's runtime makes as it starts. The program gets no clock, network,
 * files or randomness, so the same input always gives the same output. An instruction, a system call or
 * an address that isn't known here stops the run with an error; nothing is guessed.
 */

export class X64Error extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'X64Error';
  }
}

export interface X64Result {
  exitCode: number;
  output: Uint8Array;
  /** Instructions executed. */
  steps: number;
}

const M64 = 0xffffffffffffffffn;
const MASK: Record<number, bigint> = { 1: 0xffn, 2: 0xffffn, 4: 0xffffffffn, 8: M64 };
const SIGN: Record<number, bigint> = { 1: 0x80n, 2: 0x8000n, 4: 0x80000000n, 8: 0x8000000000000000n };

const PAGE = 0x1000;
const BASE = 0x10000000;
const STACK_SIZE = 0x100000;
const MEMORY = 0x1000000;
const MAX_OUTPUT = 0x10000;

const RAX = 0;
const RCX = 1;
const RDX = 2;
const RSP = 4;
const RBP = 5;
const RSI = 6;
const RDI = 7;

interface Region {
  start: number;
  end: number;
  bytes: Uint8Array;
  view: DataView;
  write: boolean;
  execute: boolean;
}

function region(start: number, size: number, write: boolean, execute: boolean): Region {
  const bytes = new Uint8Array(size);
  return { start, end: start + size, bytes, view: new DataView(bytes.buffer), write, execute };
}

const hex = (n: number | bigint) => `0x${n.toString(16)}`;
const signed = (v: bigint, size: number) => BigInt.asIntN(size * 8, v);

class Machine {
  private readonly regs = new BigUint64Array(16);
  private readonly regions: Region[] = [];
  private rip = 0;
  private cf = false;
  private zf = false;
  private sf = false;
  private of = false;
  private inputAt = 0;
  private readonly output: number[] = [];

  constructor(
    elf: Uint8Array,
    private readonly input: Uint8Array
  ) {
    this.load(elf);
  }

  // ---- Memory

  private find(address: number, size: number): Region {
    for (const r of this.regions) if (address >= r.start && address + size <= r.end) return r;
    throw new X64Error(`no memory at ${hex(address)}`);
  }

  private read(address: number, size: number): bigint {
    const r = this.find(address, size);
    const at = address - r.start;
    if (size === 8) return r.view.getBigUint64(at, true);
    if (size === 4) return BigInt(r.view.getUint32(at, true));
    return BigInt(size === 2 ? r.view.getUint16(at, true) : r.view.getUint8(at));
  }

  private write(address: number, size: number, value: bigint): void {
    const r = this.find(address, size);
    if (!r.write) throw new X64Error(`a write to read-only memory at ${hex(address)}`);
    const at = address - r.start;
    if (size === 8) r.view.setBigUint64(at, value, true);
    else if (size === 4) r.view.setUint32(at, Number(value & 0xffffffffn), true);
    else if (size === 2) r.view.setUint16(at, Number(value & 0xffffn), true);
    else r.view.setUint8(at, Number(value & 0xffn));
  }

  // ---- Loading, as Linux does it for a static position-independent executable

  private load(elf: Uint8Array): void {
    const file = new DataView(elf.buffer, elf.byteOffset, elf.byteLength);
    if (elf.length < 64 || file.getUint32(0, false) !== 0x7f454c46 || elf[4] !== 2 || file.getUint16(18, true) !== 62)
      throw new X64Error('not an x86-64 ELF file');
    const u64 = (at: number) => Number(file.getBigUint64(at, true));
    const shared = file.getUint16(16, true) === 3;
    const base = shared ? BASE : 0;
    const entry = base + u64(24);
    const phoff = u64(32);
    const phsize = file.getUint16(54, true);
    const phnum = file.getUint16(56, true);
    let top = 0;
    let headers = 0;
    for (let i = 0; i < phnum; i += 1) {
      const at = phoff + i * phsize;
      const type = file.getUint32(at, true);
      if (type === 3) throw new X64Error('the program asks for a dynamic loader');
      if (type !== 1) continue;
      const flags = file.getUint32(at + 4, true);
      const offset = u64(at + 8);
      const address = u64(at + 16);
      const inFile = u64(at + 32);
      const inMemory = u64(at + 40);
      const start = Math.floor(address / PAGE) * PAGE;
      const end = Math.ceil((address + inMemory) / PAGE) * PAGE;
      if (offset + inFile > elf.length || end - start > 0x4000000) throw new X64Error('a segment is out of range');
      const r = region(base + start, end - start, (flags & 2) !== 0, (flags & 1) !== 0);
      r.bytes.set(elf.subarray(offset, offset + inFile), address - start);
      this.regions.push(r);
      top = Math.max(top, r.end);
      if (phoff >= offset && phoff < offset + inFile) headers = base + address + phoff - offset;
    }

    const stack = region(top + 0x100000, STACK_SIZE, true, false);
    this.regions.push(stack);

    // The first stack: argc, argv, envp and the auxiliary vector, and above them the strings.
    const name = stack.end - 32;
    stack.bytes.set([0x72, 0x61, 0x74, 0x74, 0x6c, 0x65, 0], STACK_SIZE - 32); // "rattle"
    const aux = [3, headers, 4, phsize, 5, phnum, 6, PAGE, 7, 0, 9, entry, 23, 0, 25, stack.end - 64, 31, name, 0, 0];
    const words = [1, name, 0, 0, ...aux];
    const sp = Math.floor((stack.end - 256 - words.length * 8) / 16) * 16;
    words.forEach((w, i) => this.write(sp + i * 8, 8, BigInt(w)));
    this.regs[RSP] = BigInt(sp);
    this.rip = entry;
  }

  // ---- Flags

  private setLogic(result: bigint, size: number): void {
    this.cf = false;
    this.of = false;
    this.zf = result === 0n;
    this.sf = (result & SIGN[size]) !== 0n;
  }

  /** The eight operations that share one encoding: add, or, adc, sbb, and, sub, xor, cmp. */
  private alu(op: number, a: bigint, b: bigint, size: number): bigint {
    const mask = MASK[size];
    if (op === 1 || op === 4 || op === 6) {
      const r = op === 1 ? a | b : op === 4 ? a & b : a ^ b;
      this.setLogic(r, size);
      return r;
    }
    const carry = (op === 2 || op === 3) && this.cf ? 1n : 0n;
    const adds = op === 0 || op === 2;
    const full = adds ? a + b + carry : a - b - carry;
    const r = full & mask;
    this.cf = adds ? full > mask : full < 0n;
    this.of = ((adds ? (a ^ r) & (b ^ r) : (a ^ b) & (a ^ r)) & SIGN[size]) !== 0n;
    this.zf = r === 0n;
    this.sf = (r & SIGN[size]) !== 0n;
    return r;
  }

  private shift(op: number, value: bigint, count: number, size: number): bigint {
    const bits = size * 8;
    const n = count & (size === 8 ? 63 : 31);
    if (n === 0) return value;
    const mask = MASK[size];
    const top = SIGN[size];
    if (op === 0 || op === 1) {
      const by = BigInt(n % bits);
      const left = op === 0 ? by : (BigInt(bits) - by) % BigInt(bits);
      const r = ((value << left) | (value >> (BigInt(bits) - left))) & mask;
      this.cf = op === 0 ? (r & 1n) !== 0n : (r & top) !== 0n;
      this.of = op === 0 ? ((r & top) !== 0n) !== this.cf : ((r & top) !== 0n) !== ((r & (top >> 1n)) !== 0n);
      return r;
    }
    const by = BigInt(n);
    let r: bigint;
    if (op === 4 || op === 6) {
      r = (value << by) & mask;
      this.cf = ((value >> (BigInt(bits) - by)) & 1n) !== 0n && n <= bits;
      this.of = ((r & top) !== 0n) !== this.cf;
    } else if (op === 5) {
      r = value >> by;
      this.cf = ((value >> (by - 1n)) & 1n) !== 0n;
      this.of = (value & top) !== 0n;
    } else if (op === 7) {
      r = (signed(value, size) >> by) & mask;
      this.cf = ((signed(value, size) >> (by - 1n)) & 1n) !== 0n;
      this.of = false;
    } else throw new X64Error('a rotate through carry');
    this.zf = r === 0n;
    this.sf = (r & top) !== 0n;
    return r;
  }

  private condition(code: number): boolean {
    let r: boolean;
    switch (code >> 1) {
      case 0: r = this.of; break;
      case 1: r = this.cf; break;
      case 2: r = this.zf; break;
      case 3: r = this.cf || this.zf; break;
      case 4: r = this.sf; break;
      case 6: r = this.sf !== this.of; break;
      case 7: r = this.zf || this.sf !== this.of; break;
      default: throw new X64Error('a condition on parity');
    }
    return (code & 1) !== 0 ? !r : r;
  }

  // ---- One instruction. Fields of the one being decoded:

  private rex = 0;
  private reg = 0;
  private rm = 0;
  /** The operand's address, or null if it is a register. */
  private at: number | null = null;

  private fetch(size: number): bigint {
    const r = this.find(this.rip, size);
    if (!r.execute) throw new X64Error(`no code at ${hex(this.rip)}`);
    const v = this.read(this.rip, size);
    this.rip += size;
    return v;
  }

  private fetchSigned(size: number): bigint {
    return signed(this.fetch(size), size);
  }

  /** `after` is the number of bytes of the instruction that follow, for addresses relative to its end. */
  private modrm(after: number): void {
    const byte = Number(this.fetch(1));
    const mod = byte >> 6;
    this.reg = ((byte >> 3) & 7) | ((this.rex & 4) << 1);
    const low = byte & 7;
    if (mod === 3) {
      this.rm = low | ((this.rex & 1) << 3);
      this.at = null;
      return;
    }
    let sum = 0n;
    let relative = false;
    if (low === 4) {
      const sib = Number(this.fetch(1));
      const index = ((sib >> 3) & 7) | ((this.rex & 2) << 2);
      const base = sib & 7;
      if (index !== 4) sum += this.regs[index] << BigInt(sib >> 6);
      if (base === 5 && mod === 0) sum += this.fetchSigned(4);
      else sum += this.regs[base | ((this.rex & 1) << 3)];
    } else if (low === 5 && mod === 0) relative = true;
    else sum += this.regs[low | ((this.rex & 1) << 3)];
    if (relative) {
      const by = this.fetchSigned(4);
      sum = BigInt(this.rip + after) + by;
    } else if (mod === 1) sum += this.fetchSigned(1);
    else if (mod === 2) sum += this.fetchSigned(4);
    this.at = Number(sum & M64);
  }

  private getReg(n: number, size: number): bigint {
    if (size === 1 && n >= 4 && n < 8 && this.rex === 0) return (this.regs[n - 4] >> 8n) & 0xffn;
    return this.regs[n] & MASK[size];
  }

  private setReg(n: number, size: number, value: bigint): void {
    if (size === 8) this.regs[n] = value & M64;
    else if (size === 4) this.regs[n] = value & 0xffffffffn;
    else if (size === 1 && n >= 4 && n < 8 && this.rex === 0)
      this.regs[n - 4] = (this.regs[n - 4] & ~0xff00n) | ((value & 0xffn) << 8n);
    else this.regs[n] = (this.regs[n] & (M64 ^ MASK[size])) | (value & MASK[size]);
  }

  private getRm(size: number): bigint {
    return this.at === null ? this.getReg(this.rm, size) : this.read(this.at, size);
  }

  private setRm(size: number, value: bigint): void {
    if (this.at === null) this.setReg(this.rm, size, value);
    else this.write(this.at, size, value);
  }

  private push(value: bigint): void {
    this.regs[RSP] -= 8n;
    this.write(Number(this.regs[RSP]), 8, value);
  }

  private pop(): bigint {
    const v = this.read(Number(this.regs[RSP]), 8);
    this.regs[RSP] += 8n;
    return v;
  }

  private jump(target: bigint): void {
    this.rip = Number(target & M64);
  }

  /** Runs one instruction. Returns the exit code when the program ends. */
  private step(): number | null {
    const start = this.rip;
    let wide = false;
    this.rex = 0;
    let op = Number(this.fetch(1));
    // Prefixes: a 16-bit operand, segments that mean nothing in 64-bit code, and lock (there is one thread).
    while (op === 0x66 || op === 0x2e || op === 0x36 || op === 0x3e || op === 0xf0) {
      if (op === 0x66) wide = true;
      op = Number(this.fetch(1));
    }
    if (op >= 0x40 && op <= 0x4f) {
      this.rex = op;
      op = Number(this.fetch(1));
    }
    const size = (this.rex & 8) !== 0 ? 8 : wide ? 2 : 4;
    const unknown = () => new X64Error(`an unknown instruction ${hex(op)} at ${hex(start)}`);

    if (op < 0x40 && (op & 7) < 6) {
      const kind = op >> 3;
      const n = (op & 1) !== 0 ? size : 1;
      if ((op & 7) >= 4) {
        const b = this.fetchSigned(n === 8 ? 4 : n) & MASK[n];
        const r = this.alu(kind, this.getReg(RAX, n), b, n);
        if (kind !== 7) this.setReg(RAX, n, r);
        return null;
      }
      this.modrm(0);
      const toReg = (op & 2) !== 0;
      const a = toReg ? this.getReg(this.reg, n) : this.getRm(n);
      const b = toReg ? this.getRm(n) : this.getReg(this.reg, n);
      const r = this.alu(kind, a, b, n);
      if (kind !== 7) {
        if (toReg) this.setReg(this.reg, n, r);
        else this.setRm(n, r);
      }
      return null;
    }
    if (op >= 0x50 && op <= 0x57) {
      this.push(this.regs[(op & 7) | ((this.rex & 1) << 3)]);
      return null;
    }
    if (op >= 0x58 && op <= 0x5f) {
      this.regs[(op & 7) | ((this.rex & 1) << 3)] = this.pop();
      return null;
    }
    if (op >= 0x70 && op <= 0x7f) {
      const by = this.fetchSigned(1);
      if (this.condition(op & 15)) this.jump(BigInt(this.rip) + by);
      return null;
    }
    if (op >= 0xb0 && op <= 0xb7) {
      this.setReg((op & 7) | ((this.rex & 1) << 3), 1, this.fetch(1));
      return null;
    }
    if (op >= 0xb8 && op <= 0xbf) {
      this.setReg((op & 7) | ((this.rex & 1) << 3), size, this.fetch(size));
      return null;
    }

    switch (op) {
      case 0x0f:
        return this.twoBytes(size, start);
      case 0x63:
        this.modrm(0);
        this.setReg(this.reg, size, signed(this.getRm(4), 4));
        return null;
      case 0x68:
        this.push(this.fetchSigned(4) & M64);
        return null;
      case 0x6a:
        this.push(this.fetchSigned(1) & M64);
        return null;
      case 0x69:
      case 0x6b: {
        const imm = op === 0x6b ? 1 : size === 2 ? 2 : 4;
        this.modrm(imm);
        this.multiply(this.getRm(size), this.fetchSigned(imm), size);
        return null;
      }
      case 0x80:
      case 0x81:
      case 0x83: {
        const n = op === 0x80 ? 1 : size;
        const imm = op === 0x81 ? (n === 2 ? 2 : 4) : 1;
        this.modrm(imm);
        const kind = this.reg & 7;
        const a = this.getRm(n);
        const r = this.alu(kind, a, this.fetchSigned(imm) & MASK[n], n);
        if (kind !== 7) this.setRm(n, r);
        return null;
      }
      case 0x84:
      case 0x85: {
        const n = op === 0x84 ? 1 : size;
        this.modrm(0);
        this.setLogic(this.getRm(n) & this.getReg(this.reg, n), n);
        return null;
      }
      case 0x86:
      case 0x87: {
        const n = op === 0x86 ? 1 : size;
        this.modrm(0);
        const old = this.getRm(n);
        this.setRm(n, this.getReg(this.reg, n));
        this.setReg(this.reg, n, old);
        return null;
      }
      case 0x88:
      case 0x89:
        this.modrm(0);
        this.setRm(op === 0x88 ? 1 : size, this.getReg(this.reg, op === 0x88 ? 1 : size));
        return null;
      case 0x8a:
      case 0x8b:
        this.modrm(0);
        this.setReg(this.reg, op === 0x8a ? 1 : size, this.getRm(op === 0x8a ? 1 : size));
        return null;
      case 0x8d:
        this.modrm(0);
        if (this.at === null) throw unknown();
        this.setReg(this.reg, size, BigInt(this.at));
        return null;
      case 0x90:
        if ((this.rex & 1) !== 0) throw unknown();
        return null;
      case 0x98:
        if (size === 2) throw unknown();
        this.setReg(RAX, size, signed(this.getReg(RAX, size / 2), size / 2));
        return null;
      case 0x99:
        this.setReg(RDX, size, (this.getReg(RAX, size) & SIGN[size]) !== 0n ? MASK[size] : 0n);
        return null;
      case 0xa8:
      case 0xa9: {
        const n = op === 0xa8 ? 1 : size;
        this.setLogic(this.getReg(RAX, n) & (this.fetchSigned(n === 8 ? 4 : n) & MASK[n]), n);
        return null;
      }
      case 0xc0:
      case 0xc1:
      case 0xd0:
      case 0xd1:
      case 0xd2:
      case 0xd3: {
        const n = (op & 1) === 0 ? 1 : size;
        this.modrm(op < 0xd0 ? 1 : 0);
        const kind = this.reg & 7;
        const value = this.getRm(n);
        const by = op < 0xd0 ? Number(this.fetch(1)) : op < 0xd2 ? 1 : Number(this.regs[RCX] & 0xffn);
        this.setRm(n, this.shift(kind, value, by, n));
        return null;
      }
      case 0xc3:
        this.jump(this.pop());
        return null;
      case 0xc6:
      case 0xc7: {
        const n = op === 0xc6 ? 1 : size;
        const imm = n === 8 ? 4 : n;
        this.modrm(imm);
        if ((this.reg & 7) !== 0) throw unknown();
        this.setRm(n, this.fetchSigned(imm) & MASK[n]);
        return null;
      }
      case 0xc9:
        this.regs[RSP] = this.regs[RBP];
        this.regs[RBP] = this.pop();
        return null;
      case 0xe8: {
        const by = this.fetchSigned(4);
        this.push(BigInt(this.rip));
        this.jump(BigInt(this.rip) + by);
        return null;
      }
      case 0xe9:
      case 0xeb: {
        const by = this.fetchSigned(op === 0xe9 ? 4 : 1);
        this.jump(BigInt(this.rip) + by);
        return null;
      }
      case 0xf6:
      case 0xf7:
        this.unary(op === 0xf6 ? 1 : size);
        return null;
      case 0xfe:
      case 0xff: {
        const n = op === 0xfe ? 1 : size;
        this.modrm(0);
        const kind = this.reg & 7;
        if (kind < 2) {
          const carry = this.cf;
          this.setRm(n, this.alu(kind === 0 ? 0 : 5, this.getRm(n), 1n, n));
          this.cf = carry;
        } else if (op === 0xff && (kind === 2 || kind === 4)) {
          const target = this.getRm(8);
          if (kind === 2) this.push(BigInt(this.rip));
          this.jump(target);
        } else if (op === 0xff && kind === 6) this.push(this.getRm(8));
        else throw unknown();
        return null;
      }
      default:
        throw unknown();
    }
  }

  private multiply(a: bigint, b: bigint, size: number): void {
    const full = signed(a, size) * signed(b & MASK[size], size);
    const r = full & MASK[size];
    this.cf = signed(r, size) !== full;
    this.of = this.cf;
    this.setReg(this.reg, size, r);
  }

  private unary(size: number): void {
    // The operand's address may be relative to the end of the instruction, and only test has a constant.
    const peek = Number(this.read(this.rip, 1));
    const kind = (peek >> 3) & 7;
    const imm = kind < 2 ? (size === 8 ? 4 : size) : 0;
    this.modrm(imm);
    const v = this.getRm(size);
    const mask = MASK[size];
    if (kind < 2) this.setLogic(v & (this.fetchSigned(imm) & mask), size);
    else if (kind === 2) this.setRm(size, ~v & mask);
    else if (kind === 3) this.setRm(size, this.alu(5, 0n, v, size));
    else {
      if (size === 1) throw new X64Error('a multiplication or division of bytes');
      const bits = BigInt(size * 8);
      const low = this.getReg(RAX, size);
      if (kind === 4 || kind === 5) {
        const full = kind === 4 ? low * v : signed(low, size) * signed(v, size);
        this.setReg(RAX, size, full & mask);
        this.setReg(RDX, size, (full >> bits) & mask);
        this.cf = kind === 4 ? full > mask : signed(full & mask, size) !== full;
        this.of = this.cf;
      } else {
        if (v === 0n) throw new X64Error('a division by zero');
        const wide = (this.getReg(RDX, size) << bits) | low;
        const a = kind === 6 ? wide : BigInt.asIntN(size * 16, wide);
        const b = kind === 6 ? v : signed(v, size);
        const q = a / b;
        if (kind === 6 ? q > mask : signed(q & mask, size) !== q) throw new X64Error('a division that overflows');
        this.setReg(RAX, size, q & mask);
        this.setReg(RDX, size, (a % b) & mask);
      }
    }
  }

  private twoBytes(size: number, start: number): number | null {
    const op = Number(this.fetch(1));
    if (op >= 0x40 && op <= 0x4f) {
      this.modrm(0);
      const v = this.getRm(size);
      // With a 32-bit operand the upper half is cleared either way.
      this.setReg(this.reg, size, this.condition(op & 15) ? v : this.getReg(this.reg, size));
      return null;
    }
    if (op >= 0x80 && op <= 0x8f) {
      const by = this.fetchSigned(4);
      if (this.condition(op & 15)) this.jump(BigInt(this.rip) + by);
      return null;
    }
    if (op >= 0x90 && op <= 0x9f) {
      this.modrm(0);
      this.setRm(1, this.condition(op & 15) ? 1n : 0n);
      return null;
    }
    switch (op) {
      case 0x05:
        return this.systemCall();
      case 0x1f:
        this.modrm(0);
        return null;
      case 0xaf:
        this.modrm(0);
        this.multiply(this.getReg(this.reg, size), this.getRm(size), size);
        return null;
      case 0xb0:
      case 0xb1: {
        const n = op === 0xb0 ? 1 : size;
        this.modrm(0);
        const old = this.getRm(n);
        this.alu(7, this.getReg(RAX, n), old, n);
        if (this.zf) this.setRm(n, this.getReg(this.reg, n));
        else this.setReg(RAX, n, old);
        return null;
      }
      case 0xb6:
      case 0xb7:
        this.modrm(0);
        this.setReg(this.reg, size, this.getRm(op === 0xb6 ? 1 : 2));
        return null;
      case 0xbe:
      case 0xbf:
        this.modrm(0);
        this.setReg(this.reg, size, signed(this.getRm(op === 0xbe ? 1 : 2), op === 0xbe ? 1 : 2));
        return null;
      default:
        throw new X64Error(`an unknown instruction 0x0f ${hex(op)} at ${hex(start)}`);
    }
  }

  // ---- Linux

  private systemCall(): number | null {
    const call = Number(this.regs[RAX]);
    const [a, b, c] = [Number(this.regs[RDI]), Number(this.regs[RSI]), Number(this.regs[RDX])];
    // As on the processor.
    this.regs[RCX] = BigInt(this.rip);
    let answer = 0;
    switch (call) {
      case 0: {
        if (a !== 0) throw new X64Error('a read of something other than the input');
        const n = Math.min(c, this.input.length - this.inputAt);
        for (let i = 0; i < n; i += 1) this.write(b + i, 1, BigInt(this.input[this.inputAt + i]));
        this.inputAt += n;
        answer = n;
        break;
      }
      case 1: {
        if (a !== 1) throw new X64Error('a write to something other than the output');
        if (this.output.length + c > MAX_OUTPUT) throw new X64Error('too much output');
        for (let i = 0; i < c; i += 1) this.output.push(Number(this.read(b + i, 1)));
        answer = c;
        break;
      }
      // What the runtime asks as it starts: to be told of a fault, whether its stack can be read (Linux
      // answers EINVAL if so and EFAULT if not), the stack's limit and the size of the memory.
      case 13:
        break;
      case 14:
        if (a !== 3) throw new X64Error('a change of the signal mask');
        answer = this.regions.some((r) => b >= r.start && b + 8 <= r.end) ? -22 : -14;
        break;
      case 97:
        if (a !== 3) throw new X64Error(`a question about limit ${a}`);
        this.write(b, 8, BigInt(STACK_SIZE));
        this.write(b + 8, 8, BigInt(STACK_SIZE));
        break;
      case 99:
        for (let i = 0; i < 112; i += 8) this.write(a + i, 8, 0n);
        this.write(a + 32, 8, BigInt(MEMORY));
        this.write(a + 40, 8, BigInt(MEMORY));
        this.write(a + 104, 4, 1n);
        break;
      case 60:
      case 231:
        return a & 0xff;
      default:
        throw new X64Error(`an unknown system call ${call}`);
    }
    this.regs[RAX] = BigInt(answer) & M64;
    return null;
  }

  run(maxSteps: number): X64Result {
    for (let steps = 1; steps <= maxSteps; steps += 1) {
      const code = this.step();
      if (code !== null) return { exitCode: code, output: Uint8Array.from(this.output), steps };
    }
    throw new X64Error(`no end after ${maxSteps} instructions`);
  }
}

/** Runs `elf` with `input` as its standard input. Throws `X64Error` rather than guess. */
export function runX64(elf: Uint8Array, input: Uint8Array, maxSteps = 2_000_000): X64Result {
  return new Machine(elf, input).run(maxSteps);
}
