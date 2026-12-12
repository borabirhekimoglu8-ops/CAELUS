"""UV-space triangle rasterizer for texture baking.

Replaces the two nvdiffrast calls in o_voxel.postprocess.to_glb
(dr.rasterize in UV space and dr.interpolate of vertex positions), so the
GLB export does not depend on nvdiffrast, whose licence forbids commercial use.

Convention matches nvdiffrast with clip coordinates uv * 2 - 1: texel
(row r, column c) samples the point u = (c + 0.5) / size, v = (r + 0.5) / size.
"""
from typing import Tuple

import torch


def rasterize_uv(
    uvs: torch.Tensor,
    faces: torch.Tensor,
    size: int,
    max_candidates: int = 16_000_000,
) -> Tuple[torch.Tensor, torch.Tensor]:
    """Rasterize UV triangles into a size x size grid.

    Args:
        uvs: (V, 2) float UV coordinates in [0, 1].
        faces: (F, 3) long vertex indices into uvs.
        size: texture resolution in texels.
        max_candidates: texels tested per batch, to bound memory.

    Returns:
        face_id: (size, size) long, -1 where no triangle covers the texel.
        bary: (size, size, 3) float barycentric weights of the covering triangle.
    """
    device = uvs.device
    faces = faces.long()
    px = uvs.float() * size - 0.5  # texel-centre coordinates
    tri = px[faces]  # (F, 3, 2)

    lo = torch.ceil(tri.min(dim=1).values).clamp(0, size - 1).long()
    hi = torch.floor(tri.max(dim=1).values).clamp(0, size - 1).long()
    w = (hi[:, 0] - lo[:, 0] + 1).clamp(min=0)
    h = (hi[:, 1] - lo[:, 1] + 1).clamp(min=0)
    counts = w * h

    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    counts = torch.where(area.abs() > 1e-12, counts, torch.zeros_like(counts))

    face_id = torch.full((size * size,), -1, dtype=torch.long, device=device)
    bary = torch.zeros((size * size, 3), dtype=torch.float32, device=device)

    cum = torch.cumsum(counts, 0)
    total = int(cum[-1].item()) if counts.numel() else 0
    start_face = 0
    done = 0
    n_faces = faces.shape[0]
    while start_face < n_faces and done < total:
        limit = done + max_candidates
        end_face = int(torch.searchsorted(cum, torch.tensor(limit, device=device), right=True).item())
        end_face = max(end_face, start_face + 1)
        end_face = min(end_face, n_faces)
        sel = torch.arange(start_face, end_face, device=device)
        sel_counts = counts[sel]
        n = int(sel_counts.sum().item())
        if n > 0:
            fidx = torch.repeat_interleave(sel, sel_counts)
            offsets = torch.cumsum(sel_counts, 0) - sel_counts
            local = torch.arange(n, device=device) - torch.repeat_interleave(offsets, sel_counts)
            fw = w[fidx]
            x = lo[fidx, 0] + local % fw
            y = lo[fidx, 1] + local // fw
            p = torch.stack([x, y], dim=-1).float()
            pa, pb, pc = a[fidx], b[fidx], c[fidx]
            ar = area[fidx]
            w0 = ((pb[:, 0] - p[:, 0]) * (pc[:, 1] - p[:, 1]) - (pb[:, 1] - p[:, 1]) * (pc[:, 0] - p[:, 0])) / ar
            w1 = ((pc[:, 0] - p[:, 0]) * (pa[:, 1] - p[:, 1]) - (pc[:, 1] - p[:, 1]) * (pa[:, 0] - p[:, 0])) / ar
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
            lin = (y * size + x)[inside]
            face_id[lin] = fidx[inside]
            bary[lin] = torch.stack([w0, w1, w2], dim=-1)[inside]
        done = int(cum[end_face - 1].item())
        start_face = end_face

    return face_id.view(size, size), bary.view(size, size, 3)


def interpolate(attr: torch.Tensor, faces: torch.Tensor, face_id: torch.Tensor, bary: torch.Tensor) -> torch.Tensor:
    """Interpolate per-vertex attributes at rasterized texels (zeros where uncovered)."""
    covered = face_id >= 0
    out = torch.zeros((*face_id.shape, attr.shape[-1]), dtype=attr.dtype, device=attr.device)
    f = faces.long()[face_id[covered]]  # (N, 3)
    wts = bary[covered].to(attr.dtype)
    out[covered] = (attr[f] * wts.unsqueeze(-1)).sum(dim=1)
    return out
