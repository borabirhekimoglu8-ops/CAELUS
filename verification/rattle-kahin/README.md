# Kâhin, in Rattle

Kâhin finds the smallest upset that breaks a port call: a later arrival, a longer stay, less water or higher waves. The port-entry step shows its answers (`src/views/PortEntry/KahinCard.tsx`, flag `kahin`).

It is written in [Rattle](https://github.com/anthropics/rattle), Anthropic's research language, and its rules exist only there. `src/rattle/kahin.ts` turns a plan into the program's input, and `src/rattle/x64.ts` runs the compiled program's own machine code inside the page, since Rattle compiles only to x86-64 Linux. Nothing is sent to a server.

| File | What it is |
| --- | --- |
| `rt/kahin/main.rt` | The program |
| `rt/os/lib.rt` | Its two system calls, `read` and `write` |
| `src/Kahin.antt` | The same rules as definitions in AnTT, Rattle's proof language, with proofs |
| `gen.py` | Writes `cases.json` and `src/Cases.antt`: 300 calls, answered by a separate search |
| `build.sh` | Checks the proofs and compiles the program to `public/rattle/kahin.elf` |

## The rules

| Rule | The plan is kept while |
| --- | --- |
| Berth window | arrival ≤ the window's close |
| Certificates | max(arrival, the window's opening) + stay ≤ the end of the certificate that ends first |
| Water | draught + margin ≤ depth |
| Waves | wave ≤ limit |

## What is proved and what is tested

- **Proved** (AnTT, no axioms, checked again by its second kernel): for the definitions in `src/Kahin.antt`, the upset found breaks its rule and no smaller one does; the answer over both delay rules is the least of the two; a rule with a missing number is unknown.
- **Tested**: the program gives the expected answers on the 300 calls, on the processor and in the interpreter (`tests/rattle`). AnTT computes the proved definitions on the same calls (`src/Cases.antt`).
- **Not proved**: the program itself. That takes Rattle's full compiler, which needs 32 GiB of memory. This one was compiled with Rattle's small reference compiler (`--unproved`), and Anthropic calls Rattle a research preview.

## Input and output

Words are `u32`, little endian. `0xffffffff` is unknown and other numbers are below `0x80000000`. Times are minutes since 1970 (UTC), and lengths are centimetres.

| Input word | | Output word | |
| --- | --- | --- | --- |
| 0 | magic `0x4b414832` | 0 | magic |
| 1 | version, 2 | 1 | how many delay rules are known |
| 2 | arrival | 2 | least delay |
| 3, 4 | berth opens, closes | 3 | its rule: 1 window, 2 certificate, 0 none |
| 5 | stay | 4, 5 | delay that breaks the window, the certificate |
| 6, 7, 8 | draught, margin, depth | 6 | longer stay that breaks the certificate |
| 9, 10 | wave, limit | 7, 8 | loss of water, rise of waves |
| 11 | number of certificates, up to 32 | 9, 10 | the certificate that ends first: its place, its end |
| 12 to 43 | their ends | 11 to 14 | input words 2, 5, 11 and 1 again |

An upset of 0 means that the rule is broken already. Exit codes: 1 short input, 2 wrong magic or version, 3 too many certificates, 4 the answer couldn't be written, 5 a number that is too large.

## Changing it

1. Change `rt/kahin/main.rt`, `src/Kahin.antt` and `gen.py` together.
2. Run `./build.sh` on x86-64 Linux with 15 GB of memory.
3. Put the digest that it prints into `KAHIN_PROGRAM_SHA256` in `src/rattle/kahin.ts`.
4. Run `npx vitest run tests/rattle`.

`kahin.elf` contains parts of Rattle's core library (Apache-2.0): `LICENSE.rattle`, `NOTICE.rattle`.
