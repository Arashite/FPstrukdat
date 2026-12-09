"""Model Pydantic untuk validasi request API."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator


class Point(BaseModel):
    """Koordinat [lat, lng] yang valid dan finite (bukan NaN/Infinity)."""

    lat: float = Field(ge=-90, le=90, allow_inf_nan=False)
    lng: float = Field(ge=-180, le=180, allow_inf_nan=False)


class Destination(Point):
    """Titik tujuan dengan ID stabil dari frontend dan label tampilan (A, B, ...)."""

    id: str = Field(min_length=1, max_length=20)
    label: str = Field(min_length=1, max_length=20)


class CompareRequest(BaseModel):
    """Input /api/compare: 1 titik awal + 1–10 tujuan + profil kampus (bike/foot)."""

    start: Point
    destinations: list[Destination] = Field(min_length=1, max_length=10)
    profile: Literal["bike", "foot"] = "bike"

    @field_validator("destinations")
    @classmethod
    def unique_ids(cls, destinations: list[Destination]) -> list[Destination]:
        ids = [d.id for d in destinations]
        if len(set(ids)) != len(ids):
            raise ValueError("ID tujuan harus unik")
        if "S" in ids:
            raise ValueError("ID 'S' khusus untuk titik awal")
        return destinations


class RouteRequest(CompareRequest):
    """Input /api/route: sama dengan CompareRequest + mode."""

    mode: Literal["ordered", "greedy"]
