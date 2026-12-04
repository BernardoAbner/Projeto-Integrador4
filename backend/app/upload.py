"""Entrada de dados próprios do operador (Tarefa #6 / C3-S2).

Aceita telemetria em CSV ou JSON em dois formatos:

* **Simplificado (6 colunas):** ``in_mbps, out_mbps, in_errors, out_discards,
  broadcast_pps, oper_status`` (coluna ``t`` opcional) -> detector IsolationForest.
* **SNMP completo (15 features RMON/IF-MIB):** as mesmas colunas usadas no treino do
  PI III -> ativa o Random Forest do PI III (``source="pi3"``).

Também converte a saída colada de ``show interfaces`` (Cisco IOS) ou de
``Get-NetAdapterStatistics`` (Windows) em sinais estruturados. O texto bruto do log
NUNCA é enviado à LLM: apenas números e identificadores tipados (que ainda passam
pelo ``Anonymizer`` no ``diagnose``).

Dados sujos são tratados de forma determinística: células vazias/``null``/``NaN``
viram lacunas preenchidas com o último valor válido (e são contadas), e resets de
contador continuam sendo tratados pelo detector (incremento nunca negativo).
"""

import csv
from dataclasses import dataclass, field
import io
import json
import math
import re

from pydantic import ValidationError

from app.detector import PI3_FEATURES
from app.models import Metric
from app.scenarios import snmp_rows_to_metrics

MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_ROWS = 2000
MIN_ROWS = 2
MAX_CLI_CHARS = 20_000

SIMPLE_COLUMNS = ["in_mbps", "out_mbps", "in_errors", "out_discards", "broadcast_pps", "oper_status"]
NULL_TOKENS = {"", "null", "none", "nan", "na", "n/a", "-", "unknown", "?"}
UP_TOKENS = {"up", "1", "true", "ativo", "connected"}
DOWN_TOKENS = {"down", "0", "false", "inativo", "disconnected", "notpresent", "lowerlayerdown"}


class UploadError(ValueError):
    """Erro de validação do arquivo enviado (vira HTTP 422 padronizado)."""

    def __init__(self, field_name: str, message: str):
        super().__init__(message)
        self.field_name = field_name
        self.message = message


@dataclass
class ParsedTelemetry:
    data_format: str
    metrics: list[Metric]
    snmp_rows: list[dict[str, float]] | None = None
    null_cells: int = 0
    counter_resets: int = 0
    warnings: list[str] = field(default_factory=list)

    def summary(self) -> dict:
        return {
            "format": self.data_format,
            "rows": len(self.metrics),
            "model_expected": "pi3" if self.data_format == "snmp15" else "fallback",
            "data_quality": {"null_cells_filled": self.null_cells, "counter_resets": self.counter_resets},
            "warnings": self.warnings,
        }


# --------------------------------------------------------------------------- arquivos


def _decode(raw: bytes) -> str:
    if len(raw) > MAX_UPLOAD_BYTES:
        raise UploadError("file", f"Arquivo maior que {MAX_UPLOAD_BYTES // 1024 // 1024} MB.")
    for encoding in ("utf-8-sig", "latin-1"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise UploadError("file", "Codificação de texto não suportada.")


def _read_csv(text: str) -> list[dict]:
    sample = text[:4096]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    if not reader.fieldnames:
        raise UploadError("file", "CSV sem cabeçalho.")
    rows = []
    for line_no, row in enumerate(reader, start=2):
        if None in row:
            raise UploadError("file", f"Linha {line_no} tem mais colunas que o cabeçalho.")
        if all((value or "").strip() == "" for value in row.values()):
            continue
        rows.append(row)
    return rows


def _read_json(text: str) -> list[dict]:
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise UploadError("file", f"JSON inválido (linha {exc.lineno}).") from None
    if isinstance(data, dict):
        data = data.get("rows", data.get("metrics"))
    if not isinstance(data, list) or not all(isinstance(item, dict) for item in data):
        raise UploadError("file", "O JSON deve ser uma lista de objetos ou {\"rows\": [...]}.")
    return data


def _norm_key(key: str) -> str:
    return (key or "").strip().strip('"').strip()


def _is_null(value) -> bool:
    if value is None:
        return True
    if isinstance(value, float) and math.isnan(value):
        return True
    return isinstance(value, str) and value.strip().lower() in NULL_TOKENS


def _to_float(value, *, column: str, line: int) -> float:
    if isinstance(value, bool):
        raise UploadError("file", f"Valor inválido em '{column}' (linha {line}).")
    if isinstance(value, (int, float)):
        number = float(value)
    else:
        text = str(value).strip().replace(" ", "")
        # Aceita vírgula decimal (planilhas pt-BR) quando não há ponto.
        if "," in text and "." not in text:
            text = text.replace(",", ".")
        try:
            number = float(text)
        except ValueError:
            raise UploadError("file", f"Valor não numérico em '{column}' (linha {line}).") from None
    if math.isinf(number) or math.isnan(number):
        raise UploadError("file", f"Valor inválido em '{column}' (linha {line}).")
    if number < 0:
        raise UploadError("file", f"Valor negativo em '{column}' (linha {line}).")
    return number


def _status(value, *, line: int) -> str | None:
    if _is_null(value):
        return None
    token = str(value).strip().lower()
    if token in UP_TOKENS:
        return "up"
    if token in DOWN_TOKENS:
        return "down"
    raise UploadError("file", f"oper_status inválido na linha {line} (use up/down ou 1/0).")


def _count_resets(values: list[float]) -> int:
    return sum(1 for prev, cur in zip(values, values[1:]) if cur < prev)


def _fill_gaps(values: list, default):
    """Preenche lacunas com o último valor válido; lacunas iniciais usam o primeiro válido."""
    filled = list(values)
    last = None
    for i, value in enumerate(filled):
        if value is None:
            filled[i] = last
        else:
            last = value
    first_valid = next((v for v in filled if v is not None), default)
    return [first_valid if v is None else v for v in filled]


def _parse_columns(rows: list[dict], columns: list[str]) -> tuple[dict[str, list], int]:
    """Converte e valida cada coluna, preenchendo lacunas (null/vazio) de forma determinística."""
    raw_columns: dict[str, list] = {column: [] for column in columns}
    nulls = 0
    for idx, row in enumerate(rows):
        line = idx + 2
        for column in columns:
            raw = row.get(column)
            if column == "oper_status":
                parsed = _status(raw, line=line)
            else:
                parsed = None if _is_null(raw) else _to_float(raw, column=column, line=line)
            if parsed is None:
                nulls += 1
            raw_columns[column].append(parsed)
    filled = {
        column: _fill_gaps(values, "up" if column == "oper_status" else 0.0)
        for column, values in raw_columns.items()
    }
    return filled, nulls


def _parse_simple(rows: list[dict]) -> ParsedTelemetry:
    cols, nulls = _parse_columns(rows, SIMPLE_COLUMNS)
    metrics: list[Metric] = []
    for idx in range(len(rows)):
        try:
            metrics.append(Metric(
                t=idx,
                in_mbps=cols["in_mbps"][idx],
                out_mbps=cols["out_mbps"][idx],
                in_errors=int(round(cols["in_errors"][idx])),
                out_discards=int(round(cols["out_discards"][idx])),
                broadcast_pps=int(round(cols["broadcast_pps"][idx])),
                oper_status=cols["oper_status"][idx],
            ))
        except ValidationError:
            raise UploadError("file", f"Linha {idx + 2} fora do formato esperado.") from None
    parsed = ParsedTelemetry("simple", metrics, null_cells=nulls)
    parsed.counter_resets = (
        _count_resets([m.in_errors for m in metrics]) + _count_resets([m.out_discards for m in metrics])
    )
    return parsed


def _parse_snmp(rows: list[dict]) -> ParsedTelemetry:
    cols, nulls = _parse_columns(rows, PI3_FEATURES)
    snmp_rows = [{feature: cols[feature][idx] for feature in PI3_FEATURES} for idx in range(len(rows))]
    return ParsedTelemetry("snmp15", snmp_rows_to_metrics(snmp_rows), snmp_rows=snmp_rows, null_cells=nulls)


def parse_telemetry_file(filename: str, raw: bytes) -> ParsedTelemetry:
    """Lê CSV/JSON, detecta o formato (6 colunas ou 15 features) e trata dados sujos."""
    name = (filename or "").lower()
    text = _decode(raw)
    if not text.strip():
        raise UploadError("file", "Arquivo vazio.")
    if name.endswith(".json") or (not name.endswith(".csv") and text.lstrip()[:1] in "[{"):
        rows = _read_json(text)
    else:
        rows = _read_csv(text)
    rows = [{_norm_key(k): v for k, v in row.items()} for row in rows]

    if len(rows) < MIN_ROWS:
        raise UploadError("file", f"São necessárias ao menos {MIN_ROWS} amostras.")
    if len(rows) > MAX_ROWS:
        raise UploadError("file", f"Máximo de {MAX_ROWS} amostras por arquivo.")

    columns = set().union(*(row.keys() for row in rows))
    if set(PI3_FEATURES) <= columns:
        parsed = _parse_snmp(rows)
    elif set(SIMPLE_COLUMNS) <= {c.lower() for c in columns}:
        rows = [{k.lower(): v for k, v in row.items()} for row in rows]
        parsed = _parse_simple(rows)
    else:
        missing = [c for c in SIMPLE_COLUMNS if c not in {x.lower() for x in columns}]
        raise UploadError(
            "file",
            "Colunas obrigatórias ausentes: " + ", ".join(missing)
            + ". Use o modelo de 6 colunas ou o de 15 features SNMP.",
        )
    if parsed.null_cells:
        parsed.warnings.append(f"{parsed.null_cells} célula(s) vazia(s)/null preenchidas com o último valor válido.")
    if parsed.counter_resets:
        parsed.warnings.append(f"{parsed.counter_resets} reset(s) de contador detectado(s); incrementos negativos foram ignorados.")
    return parsed


# --------------------------------------------------------------------------- log colado

_IFACE_RE = re.compile(
    r"^(?P<iface>(?:[A-Za-z]+Ethernet|Ethernet|Port-channel|Vlan|Gi|Te|Fa|Fo|Hu|Twe)[\w/.:-]*)\s+is\s+"
    r"(?P<admin>administratively down|up|down)\s*,\s*line protocol is\s+(?P<proto>up|down)",
    re.IGNORECASE | re.MULTILINE,
)
_IPV4_RE = re.compile(r"Internet address is\s+(?P<ip>\d{1,3}(?:\.\d{1,3}){3})", re.IGNORECASE)
_CISCO_PATTERNS = {
    "input_rate_bps": r"input rate\s+(\d+)\s+bits/sec",
    "output_rate_bps": r"output rate\s+(\d+)\s+bits/sec",
    "input_errors": r"(\d+)\s+input errors",
    "crc": r"(\d+)\s+CRC",
    "frame": r"(\d+)\s+frame",
    "output_drops": r"Total output drops:\s*(\d+)",
    "output_errors": r"(\d+)\s+output errors",
    "broadcasts": r"Received\s+(\d+)\s+broadcasts",
    "interface_resets": r"(\d+)\s+interface resets",
    "carrier_transitions": r"(\d+)\s+carrier transitions",
}
_WINDOWS_PATTERNS = {
    "input_errors": r"ReceivedPacketErrors\s*:\s*(\d+)",
    "input_discards": r"ReceivedDiscardedPackets\s*:\s*(\d+)",
    "output_drops": r"OutboundDiscardedPackets\s*:\s*(\d+)",
    "output_errors": r"OutboundPacketErrors\s*:\s*(\d+)",
    "broadcasts": r"ReceivedBroadcastPackets\s*:\s*(\d+)",
}


def _first_int(pattern: str, text: str) -> int | None:
    match = re.search(pattern, text, re.IGNORECASE)
    return int(match.group(1)) if match else None


def parse_cli_output(text: str) -> dict:
    """Extrai sinais estruturados de ``show interfaces`` ou ``Get-NetAdapterStatistics``."""
    if not text or not text.strip():
        raise UploadError("cli_output", "Saída de comando vazia.")
    if len(text) > MAX_CLI_CHARS:
        raise UploadError("cli_output", f"Saída de comando maior que {MAX_CLI_CHARS} caracteres.")

    iface_match = _IFACE_RE.search(text)
    if iface_match or re.search(r"line protocol is", text, re.IGNORECASE):
        source = "cisco_show_interfaces"
        patterns = _CISCO_PATTERNS
    elif re.search(r"ReceivedPacketErrors|ReceivedDiscardedPackets|OutboundDiscardedPackets", text):
        source = "windows_netadapter"
        patterns = _WINDOWS_PATTERNS
    else:
        raise UploadError(
            "cli_output",
            "Formato não reconhecido. Cole a saída de 'show interfaces' (Cisco IOS) ou de Get-NetAdapterStatistics.",
        )

    counters = {name: _first_int(pattern, text) for name, pattern in patterns.items()}
    counters = {name: value for name, value in counters.items() if value is not None}
    signals: dict = {"source": source, "counters": counters}
    if iface_match:
        signals["interface"] = iface_match.group("iface")
        signals["link_status"] = "up" if iface_match.group("proto").lower() == "up" else "down"
    ip_match = _IPV4_RE.search(text)
    if ip_match:
        signals["ip"] = ip_match.group("ip")

    findings = []
    if counters.get("crc", 0) > 0 or counters.get("input_errors", 0) > 0:
        findings.append("erros CRC / erros de entrada na interface")
    if counters.get("output_drops", 0) > 0 or counters.get("input_discards", 0) > 0:
        findings.append("descartes de pacotes por saturação de buffer ou banda")
    if counters.get("carrier_transitions", 0) > 0 or counters.get("interface_resets", 0) > 0:
        findings.append("oscilação de link (carrier transitions / interface resets) indicando possível mau contato")
    if signals.get("link_status") == "down":
        findings.append("link com line protocol down")
    signals["findings"] = findings
    return signals


def cli_signals_to_metrics(signals: dict) -> list[Metric]:
    """Converte uma leitura pontual de contadores em 2 amostras: baseline zerada + leitura atual.

    Os contadores da CLI são acumulados desde o último ``clear counters``; o detector
    trabalha com incrementos, então a amostra 0 representa o ponto de partida.
    """
    counters = signals.get("counters", {})
    in_mbps = round(counters.get("input_rate_bps", 0) / 1_000_000, 2)
    out_mbps = round(counters.get("output_rate_bps", 0) / 1_000_000, 2)
    status = signals.get("link_status", "up")
    flapping = counters.get("carrier_transitions", 0) > 0 or counters.get("interface_resets", 0) > 0
    baseline = Metric(t=0, in_mbps=in_mbps, out_mbps=out_mbps, in_errors=0, out_discards=0,
                      broadcast_pps=0, oper_status="up")
    current = Metric(
        t=1,
        in_mbps=in_mbps,
        out_mbps=out_mbps,
        in_errors=counters.get("input_errors", counters.get("crc", 0)),
        out_discards=counters.get("output_drops", 0) + counters.get("input_discards", 0),
        broadcast_pps=0,
        oper_status="down" if (status == "down" or flapping) else "up",
    )
    return [baseline, current]


def cli_query(signals: dict) -> str | None:
    """Consulta RAG montada só com termos técnicos (o log bruto nunca entra na busca)."""
    if not signals.get("findings"):
        return None
    return "Cisco IOS interface " + "; ".join(signals["findings"])


def template_csv(data_format: str) -> str:
    """Modelos para download na UI (6 colunas ou 15 features SNMP)."""
    if data_format == "snmp15":
        header = ",".join(PI3_FEATURES)
        row = ",".join("0" for _ in PI3_FEATURES)
        return f"{header}\n{row}\n{row}\n"
    lines = ["t," + ",".join(SIMPLE_COLUMNS)]
    for t in range(6):
        lines.append(f"{t},120.5,98.2,{t * 5},0,42,up")
    return "\n".join(lines) + "\n"
