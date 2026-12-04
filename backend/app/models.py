import ipaddress
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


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


class TransparencyMeta(BaseModel):
    model: str | None = None
    provider: str = "groq"
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: float = 0.0
    anonymized_counts: dict[str, int] = Field(default_factory=lambda: {"IP": 0, "MAC": 0, "HOST": 0})
    source_scores: dict[str, float] = Field(default_factory=dict)


class EnrichedDiagnoseResponse(DiagnoseResponse):
    cisco_commands: list[str] = Field(default_factory=list)
    ml_details: dict = Field(default_factory=dict)
    transparency: TransparencyMeta = Field(default_factory=TransparencyMeta)


class UploadDiagnoseResponse(EnrichedDiagnoseResponse):
    upload: dict = Field(default_factory=dict)


class TriggerCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=3, max_length=200)
    trigger_type: Literal["normal", "discovery_prototype"] | None = None
    discovery_rule: str | None = None
    expression: str = Field(min_length=5, max_length=1000)
    recovery_expression: str = ""
    severity: Literal["info", "warning", "average", "high", "disaster"] = "warning"
    category: str = "custom"
    mib_oid: str = "IF-MIB"
    description: str = Field(min_length=3, max_length=600)
    cisco_commands: list[str] = Field(default_factory=list)


class TriggerUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["active", "silenced"] | None = None
    silence_minutes: int | None = Field(default=None, ge=1, le=10080)
    reason: str | None = Field(default=None, max_length=300)
    expression: str | None = Field(default=None, min_length=5, max_length=1000)


class TriggerTranslateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expression: str = Field(min_length=5, max_length=1000)
    recovery_expression: str = ""
    trigger_name: str | None = Field(default=None, max_length=200)


class TriggerProposeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    instruction: str = Field(min_length=5, max_length=600)


class TriggerConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    proposal_id: str = Field(min_length=4, max_length=64)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(min_length=2, max_length=800)
    window_hours: int = Field(default=24, ge=1, le=48)


class NotificationSendRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: Literal["telegram", "discord", "slack", "teams"]
    title: str = Field(min_length=2, max_length=160)
    message: str = Field(min_length=2, max_length=1200)
    severity: Literal["info", "warning", "average", "high", "disaster"] = "high"
    webhook_url: str | None = None
    telegram_bot_token: str | None = None
    telegram_chat_id: str | None = None


ZABBIX_SEVERITY_ALIASES = {
    "0": "info", "not classified": "info", "1": "info", "information": "info", "info": "info",
    "2": "warning", "warning": "warning", "3": "average", "average": "average",
    "4": "high", "high": "high", "5": "disaster", "disaster": "disaster",
}


class ZabbixWebhookPayload(BaseModel):
    """Alerta enviado pela Media Type Webhook do Zabbix (campos extras são ignorados)."""

    model_config = ConfigDict(extra="ignore")
    host: str = Field(min_length=1, max_length=255)
    ip: str | None = Field(default=None, max_length=64)
    trigger_id: str | None = Field(default=None, max_length=64)
    trigger_name: str = Field(min_length=1, max_length=300)
    severity: str = "high"
    item_key: str | None = Field(default=None, max_length=255)
    event_id: str | None = Field(default=None, max_length=64)
    status: str = "PROBLEM"
    port: str | None = Field(default=None, max_length=64)

    @field_validator("severity", mode="before")
    @classmethod
    def _severity(cls, value):
        key = str(value).strip().lower()
        if key not in ZABBIX_SEVERITY_ALIASES:
            raise ValueError("Severidade desconhecida.")
        return ZABBIX_SEVERITY_ALIASES[key]

    @field_validator("status", mode="before")
    @classmethod
    def _status(cls, value):
        token = str(value).strip().upper()
        if token in {"PROBLEM", "1"}:
            return "PROBLEM"
        if token in {"RESOLVED", "OK", "0"}:
            return "RESOLVED"
        raise ValueError("Use PROBLEM ou RESOLVED.")

    @field_validator("ip")
    @classmethod
    def _ip(cls, value):
        if value in (None, ""):
            return None
        ipaddress.ip_address(value.strip())
        return value.strip()


class TelemetrySourceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source: Literal["sandbox", "zabbix"]
