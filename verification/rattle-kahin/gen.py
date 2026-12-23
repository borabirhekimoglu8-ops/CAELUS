#!/usr/bin/env python3
"""Writes src/Cases.antt and cases.json: 300 port calls and the answers that they must get.

The answers come from a search that shares nothing with the program: it states each rule as a test and
looks for the first upset that fails it. AnTT then computes the proved definitions on the same calls
(src/Cases.antt), and CAELUS's tests run the compiled program on them (cases.json).
"""
import json, random

U = 0xFFFFFFFF
H = 0x7FFFFFFF  # the largest number that the program takes
MAGIC = 0x4B414832


def first(broken, high):
    """The least n that breaks the rule. A larger upset never mends one."""
    low = 0
    while low < high:
        mid = (low + high) // 2
        if broken(mid):
            high = mid
        else:
            low = mid + 1
    assert broken(low) and (low == 0 or not broken(low - 1))
    return low


def answers(c):
    e, o, cl, st, dr, m, w, v, l, certs = c
    top = 1 << 40
    end = None if not certs or U in certs else min(certs)
    window = U if U in (e, cl) else first(lambda d: e + d > cl, top)
    known = end is not None and U not in (e, o, st)
    delay = first(lambda d: max(e + d, o) + st > end, top) if known else U
    stay = first(lambda n: max(e, o) + st + n > end, top) if known else U
    water = U if U in (dr, m, w) else first(lambda x: w - x < dr + m, top)
    wave = U if U in (v, l) else first(lambda x: v + x > l, top)
    rules = sorted((d, r) for d, r in ((window, 1), (delay, 2)) if d != U)
    least = (len(rules), *rules[0]) if rules else (0, U, 0)
    place = certs.index(end) if end is not None else U
    return [MAGIC, *least, window, delay, stay, water, wave, place, U if end is None else end, e, st, len(certs), 2]


def words(c):
    e, o, cl, st, dr, m, w, v, l, certs = c
    return [MAGIC, 2, e, o, cl, st, dr, m, w, v, l, len(certs), *certs, *[U] * (32 - len(certs))]


random.seed(20261223)
T = 29_800_000  # minutes since 1970, in 2026
calls = [
    (T, T, T, 0, 0, 0, 0, 0, 0, [T]),
    (0, 0, H, 0, 0, 0, H, 0, H, [H]),
    (H, H, H, H, H, H, H, H, H, [H] * 32),
    (U, U, U, U, U, U, U, U, U, []),
    (T, T, T + 60, 600, 900, 100, 1200, 150, 300, []),
]
while len(calls) < 300:
    e = T + random.randint(0, 20000)
    o = e + random.choice([0, random.randint(-900, 900)])
    cl = max(e, o) + random.randint(-120, 3000)
    st = random.randint(60, 6000)
    certs = [random.choice([e + st + random.randint(-300, 6000), T + 1440 * random.randint(1, 900)]) for _ in range(random.choice([0, 1, 2, 3, 6, 32]) if random.random() < 0.9 else 0)]
    if len(certs) > 1 and random.random() < 0.2:
        certs[-1] = min(certs)
    c = [e, o, cl, st, random.randint(300, 2300), random.randint(0, 200), random.randint(300, 2600), random.randint(0, 900), random.randint(0, 700)]
    if random.random() < 0.3:
        c[random.randrange(9)] = U
    if certs and random.random() < 0.12:
        certs[random.randrange(len(certs))] = U
    calls.append((*c, certs))

with open("cases.json", "w") as f:
    f.write("[\n" + ",\n".join(json.dumps({"input": words(c)[: 12 + len(c[9])], "output": answers(c)}, separators=(",", ":")) for c in calls) + "\n]\n")

opt = lambda n: "none" if n == U else f"(some {n})"
with open("src/Cases.antt", "w") as f:
    f.write('''-- Written by gen.py. The proved definitions give the answers that a separate search found, for 300 calls.
from kahin.Kahin use Delay, cert_delay, cert_over, cert_stay, earliest, earliest_from, first_delay, first_over,
    full, partly, unknown, water_loss, wave_rise, window_delay, with₂, with₃, with₄
from Prim.Native.Nat use ℕ
from std.List use List, [], ◌∷◌
from std.Option use Option, none, some
from std.Path use refl, ◌≡◌

abbrev end_of : Option (ℕ × ℕ) → Option ℕ
end_of (some r) = some r.0
end_of none = none

abbrev place_of : Option (ℕ × ℕ) → Option ℕ
place_of (some r) = some r.1
place_of none = none

abbrev Answers : (eta opens closes stay draft margin depth wave limit : Option ℕ) → List (Option ℕ)
  → Delay → (window cert longer water waves place end : Option ℕ) → Type 0
Answers e o c s d m w v l certs least a b g h i j k =
  let x : Option ℕ = end_of (earliest certs) in
  (first_delay (window_delay e c) (cert_delay e o s x) ≡ least) × (window_delay e c ≡ a) × (cert_delay e o s x ≡ b)
  × (cert_stay e o s x ≡ g) × (water_loss d m w ≡ h) × (wave_rise v l ≡ i) × (place_of (earliest certs) ≡ j) × (x ≡ k)
''')
    for i, c in enumerate(calls):
        a = answers(c)
        least = "unknown" if a[1] == 0 else f"({'partly' if a[1] == 1 else 'full'} {a[2]} {a[3]})"
        certs = "[ " + ", ".join(map(lambda n: opt(n).strip("()"), c[9])) + " ]" if c[9] else "[]"
        f.write(f"\ncall{i} : Answers {' '.join(map(opt, c[:9]))} {certs}\n  {least} {' '.join(map(opt, a[4:11]))}\n"
                "unfolding first_over cert_over with₂ with₃ with₄ earliest earliest_from first_delay\n"
                f"call{i} = (refl, refl, refl, refl, refl, refl, refl, refl)\n")
