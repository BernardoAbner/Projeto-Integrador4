from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Scenario(BaseModel):
    id: str
    name: str
    description: str


class DiagnoseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    scenario_id: str = Field(strict=True, min_length=1)


class Metric(BaseModel):
    t: int = Field(ge=0)
    in_mbps: float = Field(ge=0)
    out_mbps: float = Field(ge=0)
    in_errors: int = Field(ge=0)
    out_discards: int = Field(ge=0)
    broadcast_pps: int = Field(ge=0)
    oper_status: Literal["up", "down"]


class Anomaly(BaseModel):
    detected: bool
    score: float = Field(ge=0, le=1)
    points: list[int]
    source: Literal["pi3", "fallback"]


class Source(BaseModel):
    id: str
    doc: str
    section: str
    excerpt: str


class Diagnosis(BaseModel):
    summary: str
    probable_cause: str
    steps: list[str]
    powershell: str
    sources: list[Source]
    refused: bool


class DiagnoseResponse(BaseModel):
    metrics: list[Metric]
    anomaly: Anomaly
    diagnosis: Diagnosis | None


class ErrorResponse(BaseModel):
    error: str
    fields: dict[str, str]


class SnmpFeatureRow(BaseModel):
    model_config = ConfigDict(extra="forbid")
    etherStatsPkts1024to1518Octets: float = Field(ge=0)
    etherStatsPkts128to255Octets: float = Field(ge=0)
    etherStatsPkts256to511Octets: float = Field(ge=0)
    etherStatsPkts512to1023Octets: float = Field(ge=0)
    etherStatsPkts64Octets: float = Field(ge=0)
    etherStatsPkts65to127Octets: float = Field(ge=0)
    ifHCInOctets: float = Field(ge=0)
    ifHCOutOctets: float = Field(ge=0)
    ifInDiscards: float = Field(ge=0)
    ifInMulticastPkts: float = Field(ge=0)
    ifInUcastPkts: float = Field(ge=0)
    ifOutBroadcastPkts: float = Field(ge=0)
    ifOutDiscards: float = Field(ge=0)
    ifOutMulticastPkts: float = Field(ge=0)
    ifOutUcastPkts: float = Field(ge=0)


class SnmpDiagnoseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rows: list[SnmpFeatureRow] = Field(min_length=1, max_length=500)
    device: str | None = None
    interface: str | None = None
