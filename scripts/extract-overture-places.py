#!/usr/bin/env python3
"""Reads the newest Overture Maps places release and keeps the listings whose name has a shipping word.

    python3 scripts/extract-overture-places.py --out candidates.ndjson [--release 2026-12-16.0]

Prints the release it read. scripts/build-agency-offices.ts then decides which listings are shipping
offices. The release is public (Amazon S3, no key); parts of about 800 MB are read one at a time and
deleted. Needs pyarrow (see .github/workflows/agency-offices-build.yml for the pinned version).
"""
import argparse
import json
import re
import tempfile
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.parquet as pq

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
CHUNK = 16 << 20
WORDS = (
    r"(?i)ship|maritim|mar[ií]tim|marine|port agen|vessel agen|liner agen|denizcil|gemi|navier|consignat|navig|naveg"
    r"|naftil|ναυτ|ναυλ|πρακτορ|reeder|rederij|schiff|scheep|cargadoor|skips|rederi|skepps|skibs|laivan|laivam|船|海运|海運|해운|선박"
    r"|судо|суда|судн|морск|морськ|ملاح|بحر|pelayaran|kapal|hàng hải|vận tải biển|tàu biển|żeglug|okręt|morsk|pomorsk"
    r"|stevedor|estiba|chandler|provveditori|raccomandat|marittim|navala|אוני"
)
COLUMNS = ["id", "names.primary", "taxonomy.primary", "bbox.xmin", "bbox.ymin", "websites", "phones", "addresses", "confidence", "operating_status", "sources"]


def get(url: str, headers: dict | None = None) -> bytes:
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=90) as reply:
                return reply.read()
        except OSError:
            if attempt == 4:
                raise
            time.sleep(2 ** attempt)
    raise AssertionError("unreachable")


def download(key: str, size: int, target: Path) -> None:
    with target.open("wb") as handle:
        handle.truncate(size)

    def part(start: int) -> None:
        end = min(size, start + CHUNK) - 1
        body = get(BUCKET + key, {"Range": f"bytes={start}-{end}"})
        if len(body) != end - start + 1:
            raise OSError(f"{key}: short read at {start}")
        with target.open("r+b") as handle:
            handle.seek(start)
            handle.write(body)

    with ThreadPoolExecutor(16) as pool:
        list(pool.map(part, range(0, size, CHUNK)))


def first(values):
    return values[0] if values else None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--release")
    args = parser.parse_args()

    release = args.release or max(re.findall(r"<Prefix>release/([^/<]+)/</Prefix>", get(f"{BUCKET}?list-type=2&prefix=release/&delimiter=/").decode()))
    listing = get(f"{BUCKET}?list-type=2&prefix=release/{release}/theme=places/type=place/").decode()
    parts = [(k, int(s)) for k, s in re.findall(r"<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>", listing, re.S)]
    if not parts:
        raise SystemExit(f"No places in release {release}")

    with tempfile.TemporaryDirectory() as tmp, open(args.out, "w", encoding="utf-8") as out:
        target = Path(tmp) / "part.parquet"
        for key, size in parts:
            download(key, size, target)
            table = pq.ParquetFile(target)
            for batch in table.iter_batches(batch_size=200_000, columns=COLUMNS):
                names = pc.struct_field(batch.column("names"), "primary")
                for row in batch.filter(pc.fill_null(pc.match_substring_regex(names, WORDS), False)).to_pylist():
                    if row["operating_status"] == "permanently_closed":
                        continue
                    address = first(row["addresses"]) or {}
                    source = first(row["sources"]) or {}
                    out.write(json.dumps({
                        "id": row["id"],
                        "name": row["names"]["primary"],
                        "kind": (row["taxonomy"] or {}).get("primary"),
                        "lat": round(row["bbox"]["ymin"], 5),
                        "lon": round(row["bbox"]["xmin"], 5),
                        "web": first(row["websites"]),
                        "tel": first(row["phones"]),
                        "street": address.get("freeform"),
                        "town": address.get("locality"),
                        "country": address.get("country"),
                        "confidence": round(row["confidence"] or 0, 2),
                        "dataset": source.get("dataset"),
                        "seen": (source.get("update_time") or "")[:10] or None,
                    }, ensure_ascii=False) + "\n")
            target.unlink()
    print(release)


if __name__ == "__main__":
    main()
