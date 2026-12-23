#!/usr/bin/env python3
"""Reads the newest Overture Maps places release and keeps the listings whose name has a shipping word.

    python3 scripts/extract-overture-places.py --out candidates.ndjson [--release 2026-12-16.0]

Prints the release it read. scripts/build-agency-offices.ts then decides which listings are shipping
offices. Needs pyarrow (see .github/workflows/agency-offices-build.yml for the pinned version).
"""
import argparse
import json

import pyarrow.compute as pc

from overture_parquet import batches, newest_release

WORDS = (
    r"(?i)ship|maritim|mar[ií]tim|marine|port agen|vessel agen|liner agen|denizcil|gemi|navier|consignat|navig|naveg"
    r"|naftil|ναυτ|ναυλ|πρακτορ|reeder|rederij|schiff|scheep|cargadoor|skips|rederi|skepps|skibs|laivan|laivam|船|海运|海運|해운|선박"
    r"|судо|суда|судн|морск|морськ|ملاح|بحر|pelayaran|kapal|hàng hải|vận tải biển|tàu biển|żeglug|okręt|morsk|pomorsk"
    r"|stevedor|estiba|chandler|provveditori|raccomandat|marittim|navala|אוני"
)
COLUMNS = ["id", "names.primary", "taxonomy.primary", "bbox.xmin", "bbox.ymin", "websites", "phones", "addresses", "confidence", "operating_status", "sources"]


def first(values):
    return values[0] if values else None


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--release")
    args = parser.parse_args()

    release = args.release or newest_release()
    with open(args.out, "w", encoding="utf-8") as out:
        for batch in batches(release, "places", "place", COLUMNS):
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
    print(release)


if __name__ == "__main__":
    main()
