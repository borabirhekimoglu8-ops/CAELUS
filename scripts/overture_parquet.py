"""Reads chosen columns out of an Overture Maps release (public Amazon S3 bucket, no key).

The parts are up to 900 MB each; only the byte ranges of the asked columns are downloaded, into a
sparse file that is deleted after use. Needs pyarrow.
"""
import http.client
import io
import re
import struct
import tempfile
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.parquet as pq

BUCKET = "https://overturemaps-us-west-2.s3.amazonaws.com/"
GAP = 64 << 10
CHUNK = 24 << 20


def get(url: str, headers: dict | None = None) -> bytes:
    for attempt in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=90) as reply:
                return reply.read()
        except (OSError, http.client.HTTPException):
            if attempt == 5:
                raise
            time.sleep(2 ** attempt)
    raise AssertionError("unreachable")


def newest_release() -> str:
    return max(re.findall(r"<Prefix>release/([^/<]+)/</Prefix>", get(f"{BUCKET}?list-type=2&prefix=release/&delimiter=/").decode()))


def batches(release: str, theme: str, kind: str, columns: list[str]):
    """Every record batch of one theme and type, with the asked columns (dotted paths) only."""
    listing = get(f"{BUCKET}?list-type=2&prefix=release/{release}/theme={theme}/type={kind}/").decode()
    parts = [(k, int(s)) for k, s in re.findall(r"<Key>([^<]+\.parquet)</Key>.*?<Size>(\d+)</Size>", listing, re.S)]
    if not parts:
        raise SystemExit(f"No {theme}/{kind} in release {release}")
    with tempfile.TemporaryDirectory() as tmp:
        target = Path(tmp) / "part.parquet"
        for key, size in parts:
            _download(key, size, columns, target)
            yield from pq.ParquetFile(target).iter_batches(batch_size=200_000, columns=columns)
            target.unlink()


def _download(key: str, size: int, columns: list[str], target: Path) -> None:
    def read(start: int, end: int) -> bytes:
        body = get(BUCKET + key, {"Range": f"bytes={start}-{end - 1}"})
        if len(body) != end - start:
            raise OSError(f"{key}: short read at {start}")
        return body

    footer = struct.unpack("<I", read(size - 8, size)[:4])[0] + 8
    tail = read(size - footer, size)
    meta = pq.ParquetFile(io.BytesIO(b"PAR1" + tail)).metadata
    wanted = []
    for g in range(meta.num_row_groups):
        group = meta.row_group(g)
        for c in range(group.num_columns):
            column = group.column(c)
            if any(column.path_in_schema == w or column.path_in_schema.startswith(w + ".") for w in columns):
                start = column.dictionary_page_offset or column.data_page_offset
                wanted.append((start, start + column.total_compressed_size))
    ranges: list[list[int]] = []
    for start, end in sorted(wanted):
        if ranges and start - ranges[-1][1] < GAP and end - ranges[-1][0] < CHUNK:
            ranges[-1][1] = max(end, ranges[-1][1])
        else:
            ranges.append([start, end])

    with target.open("wb") as handle:
        handle.truncate(size)
        handle.write(b"PAR1")
        handle.seek(size - footer)
        handle.write(tail)

    def part(span: list[int]) -> None:
        body = read(*span)
        with target.open("r+b") as handle:
            handle.seek(span[0])
            handle.write(body)

    with ThreadPoolExecutor(24) as pool:
        list(pool.map(part, ranges))
