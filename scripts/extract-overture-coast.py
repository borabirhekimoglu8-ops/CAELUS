#!/usr/bin/env python3
"""Lists the coastal facilities of the newest Overture Maps release: piers, quays, ferry landings,
marinas, ports, shipyards and terminals.

    python3 scripts/extract-overture-coast.py --out coast.ndjson [--release 2026-12-16.0]

Prints the release it read. An unnamed pier or quay is written as a position only: it is on the map,
and it tells scripts/build-coastal-places.ts which industrial grounds stand at the water.
"""
import argparse
import json

import pyarrow.compute as pc

from overture_parquet import batches, newest_release

BOX = ["bbox.xmin", "bbox.ymin", "bbox.xmax", "bbox.ymax"]
SHORE = r"^(pier|quay|ferry_terminal|marina)$"


def middle(row: dict) -> tuple[float, float]:
    b = row["bbox"]
    return round((b["ymin"] + b["ymax"]) / 2, 4), round((b["xmin"] + b["xmax"]) / 2, 4)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--release")
    args = parser.parse_args()
    release = args.release or newest_release()

    with open(args.out, "w", encoding="utf-8") as out:
        def write(**row) -> None:
            out.write(json.dumps({k: v for k, v in row.items() if v is not None}, ensure_ascii=False) + "\n")

        for kind in ("infrastructure", "land_use"):
            for batch in batches(release, "base", kind, ["names.primary", "class", *BOX, "source_tags"]):
                named = pc.is_valid(pc.struct_field(batch.column("names"), "primary"))
                shore = pc.match_substring_regex(batch.column("class"), SHORE)
                works = pc.and_kleene(pc.equal(batch.column("class"), "industrial"), named)
                for row in batch.filter(pc.fill_null(pc.or_kleene(shore, works), False)).to_pylist():
                    lat, lon = middle(row)
                    tags = dict(row["source_tags"] or [])
                    name = (row["names"] or {}).get("primary")
                    if not name:
                        write(lat=lat, lon=lon)
                        continue
                    write(name=name, kind=row["class"], use=tags.get("industrial"), harbour=tags.get("seamark:harbour:category") or tags.get("harbour"),
                          operator=tags.get("operator"), web=tags.get("website"), tel=tags.get("phone"), lat=lat, lon=lon)

        columns = ["names.primary", "taxonomy.primary", "bbox.xmin", "bbox.ymin", "confidence", "operating_status"]
        for batch in batches(release, "places", "place", columns):
            for row in batch.filter(pc.fill_null(pc.match_substring_regex(pc.struct_field(batch.column("taxonomy"), "primary"), r"^(marina|pier)$"), False)).to_pylist():
                name = (row["names"] or {}).get("primary")
                if name and (row["confidence"] or 0) >= 0.5 and row["operating_status"] != "permanently_closed":
                    write(name=name, kind=row["taxonomy"]["primary"], listed=True, lat=round(row["bbox"]["ymin"], 4), lon=round(row["bbox"]["xmin"], 4))
    print(release)


if __name__ == "__main__":
    main()
