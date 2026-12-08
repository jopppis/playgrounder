"""Geometry helpers. Stored data is in longitude/latitude (OGC:CRS84).

Distances are measured in ETRS-TM35FIN (EPSG:3067), the metric projection Finland uses.
"""

from collections.abc import Sequence

import numpy as np
import pyproj
import shapely

_TO_TM35 = pyproj.Transformer.from_crs("OGC:CRS84", "EPSG:3067", always_xy=True)


def to_tm35(lons: Sequence[float], lats: Sequence[float]) -> np.ndarray:
    """Points in metres, as an array of shapely Points."""
    x, y = _TO_TM35.transform(np.asarray(lons, dtype=float), np.asarray(lats, dtype=float))
    return shapely.points(x, y)


def geometries_to_tm35(geometries: Sequence[shapely.Geometry]) -> np.ndarray:
    return shapely.transform(
        np.asarray(geometries, dtype=object),
        lambda xy: np.column_stack(_TO_TM35.transform(xy[:, 0], xy[:, 1])),
    )


def close_pairs(points: np.ndarray, distance: float) -> list[tuple[int, int, float]]:
    """Index pairs (i < j) of points no more than `distance` apart, with their distance."""
    i, j = shapely.STRtree(points).query(points, predicate="dwithin", distance=distance)
    keep = i < j
    i, j = i[keep], j[keep]
    gaps = shapely.distance(points[i], points[j])
    return sorted(zip(i.tolist(), j.tolist(), gaps.tolist(), strict=True))


def clusters(count: int, pairs: Sequence[tuple[int, int, float]]) -> list[list[int]]:
    """Groups of indexes connected through `pairs`, each sorted, leaving out singletons."""
    parent = list(range(count))

    def root(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, j, _ in pairs:
        parent[root(j)] = root(i)
    groups: dict[int, list[int]] = {}
    for i in range(count):
        groups.setdefault(root(i), []).append(i)
    return sorted(g for g in groups.values() if len(g) > 1)
