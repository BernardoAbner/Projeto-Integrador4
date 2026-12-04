"""Testes da entrada de dados próprios (Tarefa #6 / C3-S2): CSV/JSON e log colado."""

import json

import pytest
from fastapi.testclient import TestClient

from app.detector import PI3_FEATURES
from app.main import app
from app.models import Diagnosis, Source
from app.rules import reset_rules_settings
from app.scenarios import load_pi3_scenario
from app.upload import (
    UploadError,
    cli_signals_to_metrics,
    parse_cli_output,
    parse_telemetry_file,
    template_csv,
)

client = TestClient(app)

SHOW_INTERFACES = """GigabitEthernet1/0/7 is up, line protocol is up (connected)
  Hardware is Gigabit Ethernet, address is 00a1.b2c3.d4e5 (bia 00a1.b2c3.d4e5)
  Description: Uplink do SW-PATIO-09 (Linha de envase)
  Internet address is 10.77.12.5/24
  5 minute input rate 412000000 bits/sec, 35000 packets/sec
  5 minute output rate 198000000 bits/sec, 21000 packets/sec
     Received 1520 broadcasts (0 IP multicasts)
     4821 input errors, 4790 CRC, 31 frame, 0 overrun, 0 ignored
     0 output errors, 0 collisions, 3 interface resets
     5 carrier transitions
  Input queue: 0/75/0/0 (size/max/drops/flushes); Total output drops: 0
"""


@pytest.fixture(autouse=True)
def _reset_rules():
    reset_rules_settings()
    yield
    reset_rules_settings()


@pytest.fixture
def fake_diagnose(monkeypatch):
    calls = []

    def diagnose(metrics, anomaly, **kwargs):
        calls.append({"metrics": metrics, "anomaly": anomaly, **kwargs})
        return Diagnosis(
            summary="Falha identificada nos dados enviados.", probable_cause="Falha física na porta.",
            steps=["Verifique o cabo."], powershell="",
            sources=[Source(id="test-1", doc="Manual", section="1", excerpt="Trecho.")],
            refused=False,
        )

    monkeypatch.setattr("app.pipeline.diagnose", diagnose)
    return calls


def _simple_csv(rows: int = 60, *, crc_from: int | None = None, extra: str = "") -> str:
    lines = ["t,in_mbps,out_mbps,in_errors,out_discards,broadcast_pps,oper_status"]
    for t in range(rows):
        errors = (t - crc_from) * 80 if crc_from is not None and t >= crc_from else 0
        lines.append(f"{t},{120 + (t % 7) * 2.5},{98 + (t % 5) * 1.8},{errors},0,{40 + t % 6},up")
    return "\n".join(lines) + "\n" + extra


def _snmp_csv(rows: list[dict]) -> str:
    header = ",".join(PI3_FEATURES)
    body = "\n".join(",".join(str(row[f]) for f in PI3_FEATURES) for row in rows)
    return f"{header}\n{body}\n"


def _post(files=None, data=None):
    return client.post("/api/diagnose/upload", files=files, data=data or {})


# ----------------------------------------------------------------- CSV válido (6 colunas)

def test_valid_simple_csv_runs_fallback_detector(fake_diagnose):
    csv_text = _simple_csv(crc_from=20)
    response = _post(files={"file": ("telemetria.csv", csv_text, "text/csv")})
    assert response.status_code == 200
    body = response.json()
    assert body["anomaly"]["detected"] is True
    assert body["anomaly"]["source"] == "fallback"
    assert len(body["metrics"]) == 60
    assert body["upload"]["file"]["format"] == "simple"
    assert body["upload"]["file"]["model_expected"] == "fallback"
    assert body["diagnosis"]["summary"] == "Falha identificada nos dados enviados."


def test_normal_csv_does_not_call_llm(fake_diagnose):
    response = _post(files={"file": ("normal.csv", _simple_csv(), "text/csv")})
    assert response.status_code == 200
    assert response.json()["anomaly"]["detected"] is False
    assert response.json()["diagnosis"] is None
    assert fake_diagnose == []


# ----------------------------------------------------------------- CSV válido (15 features)

def test_valid_snmp15_csv_activates_pi3_model(fake_diagnose):
    _, snmp_rows = load_pi3_scenario("pi3_packet_burst")
    response = _post(files={"file": ("snmp.csv", _snmp_csv(snmp_rows), "text/csv")})
    assert response.status_code == 200
    body = response.json()
    assert body["upload"]["file"]["format"] == "snmp15"
    assert body["anomaly"]["source"] == "pi3"
    assert body["ml_details"]["predicted_class"]


def test_json_upload_is_accepted(fake_diagnose):
    rows = [
        {"in_mbps": 120, "out_mbps": 98, "in_errors": 0, "out_discards": 0, "broadcast_pps": 40, "oper_status": "up"}
        for _ in range(10)
    ]
    response = _post(files={"file": ("dados.json", json.dumps({"rows": rows}), "application/json")})
    assert response.status_code == 200
    assert response.json()["upload"]["file"]["rows"] == 10


# ----------------------------------------------------------------- CSV malformado -> 422

@pytest.mark.parametrize("content", [
    "a,b,c\n1,2,3\n4,5,6\n",                                                   # colunas erradas
    "in_mbps,out_mbps,in_errors,out_discards,broadcast_pps,oper_status\n1,2,3,4,5,up\n",  # 1 linha só
    _simple_csv(5).replace("120.0", "abc", 1),                                 # texto em coluna numérica
    _simple_csv(5).replace(",up\n", ",talvez\n", 1),                            # status inválido
    _simple_csv(5).replace("98.0", "-5", 1),                                    # valor negativo
    "",                                                                         # vazio
])
def test_malformed_csv_returns_422(content, fake_diagnose):
    response = _post(files={"file": ("ruim.csv", content, "text/csv")})
    assert response.status_code == 422
    assert response.json()["error"] == "invalid_upload"
    assert "file" in response.json()["fields"]
    assert fake_diagnose == []


def test_invalid_json_returns_422():
    response = _post(files={"file": ("x.json", "{nao e json", "application/json")})
    assert response.status_code == 422


def test_request_without_file_and_log_returns_422():
    response = _post()
    assert response.status_code == 422
    assert response.json()["error"] == "invalid_upload"


# ----------------------------------------------------------------- dados sujos

def test_dirty_data_nulls_and_counter_reset_are_handled():
    lines = ["in_mbps;out_mbps;in_errors;out_discards;broadcast_pps;oper_status"]
    for t in range(30):
        in_errors = 500 if t < 15 else 3        # reset de contador no meio
        in_mbps = "null" if t in (4, 9) else "120,5"  # lacunas SNMP + vírgula decimal
        status = "" if t == 7 else "up"
        lines.append(f"{in_mbps};98;{in_errors};0;40;{status}")
    parsed = parse_telemetry_file("sujo.csv", "\n".join(lines).encode())
    assert parsed.data_format == "simple"
    assert len(parsed.metrics) == 30
    assert parsed.null_cells == 3
    assert parsed.counter_resets == 1
    assert parsed.metrics[4].in_mbps == 120.5      # preenchido com o último válido
    assert parsed.metrics[7].oper_status == "up"
    assert len(parsed.warnings) == 2


def test_dirty_upload_does_not_create_false_alarm(fake_diagnose):
    lines = ["in_mbps,out_mbps,in_errors,out_discards,broadcast_pps,oper_status"]
    for t in range(60):
        errors = 200 if t < 30 else 0             # reset não pode virar erro
        value = "" if t % 17 == 0 else f"{120 + (t % 7) * 2.5}"
        lines.append(f"{value},98,{errors},0,40,up")
    response = _post(files={"file": ("sujo.csv", "\n".join(lines), "text/csv")})
    assert response.status_code == 200
    assert response.json()["anomaly"]["detected"] is False


# ----------------------------------------------------------------- log colado + anonimização

def test_parse_cisco_show_interfaces():
    signals = parse_cli_output(SHOW_INTERFACES)
    assert signals["source"] == "cisco_show_interfaces"
    assert signals["interface"] == "GigabitEthernet1/0/7"
    assert signals["counters"]["crc"] == 4790
    assert signals["counters"]["carrier_transitions"] == 5
    assert signals["ip"] == "10.77.12.5"
    metrics = cli_signals_to_metrics(signals)
    assert len(metrics) == 2 and metrics[1].in_errors == 4821


def test_parse_windows_netadapter():
    text = "Name : Ethernet\nReceivedPacketErrors : 17\nReceivedDiscardedPackets : 2\nOutboundDiscardedPackets : 0\n"
    signals = parse_cli_output(text)
    assert signals["source"] == "windows_netadapter"
    assert signals["counters"]["input_errors"] == 17


def test_unknown_log_format_is_rejected():
    with pytest.raises(UploadError):
        parse_cli_output("isso não é saída de comando")
    response = _post(data={"cli_output": "isso não é saída de comando"})
    assert response.status_code == 422
    assert "cli_output" in response.json()["fields"]


def test_pasted_log_ip_and_mac_never_reach_llm(monkeypatch):
    captured = {}

    def fake_llm(system_prompt, payload, **kwargs):
        captured["payload"] = json.dumps(payload, ensure_ascii=False)
        source_id = payload["sources"][0]["id"]
        return json.dumps({
            "summary": "Erros CRC na interface do equipamento IP_1.",
            "probable_cause": "Cabo ou conector com defeito.",
            "steps": ["Verificar o cabo da porta."],
            "powershell": "",
            "source_ids": [source_id],
            "refused": False,
        })

    monkeypatch.setattr("app.diagnose.call_llm_json", fake_llm)
    response = _post(data={"cli_output": SHOW_INTERFACES, "device": "SW-PATIO-09"})
    assert response.status_code == 200
    sent = captured["payload"]
    assert "10.77.12.5" not in sent
    assert "00a1.b2c3.d4e5" not in sent
    assert "SW-PATIO-09" not in sent
    assert "IP_1" in sent
    body = response.json()
    # A resposta restaura o IP real para o operador, mas não ecoa o log bruto.
    assert "10.77.12.5" in body["diagnosis"]["summary"]
    assert body["upload"]["cli"]["ip_detected"] is True
    assert "ip" not in body["upload"]["cli"]
    assert body["transparency"]["anonymized_counts"]["IP"] >= 1


def test_critical_port_flag_promotes_single_flap(fake_diagnose):
    # Uma única queda de link (t=10) numa série de 30 amostras.
    lines = _simple_csv(30).splitlines()
    parts = lines[11].split(",")
    parts[-1] = "down"
    lines[11] = ",".join(parts)
    csv_text = "\n".join(lines) + "\n"
    common = _post(files={"file": ("p.csv", csv_text, "text/csv")}, data={"critical_port": "false"})
    critical = _post(files={"file": ("p.csv", csv_text, "text/csv")}, data={"critical_port": "true"})
    assert common.status_code == critical.status_code == 200
    assert not any(a["rule_id"] == "flapping_porta_critica" for a in common.json()["ml_details"]["rule_alerts"])
    assert critical.json()["ml_details"]["rule_alerts"][0]["rule_id"] == "flapping_porta_critica"


def test_templates_download():
    simple = client.get("/api/diagnose/upload/template?format=simple")
    assert simple.status_code == 200
    assert simple.text.startswith("t,in_mbps")
    snmp = client.get("/api/diagnose/upload/template?format=snmp15")
    assert snmp.text.split("\n")[0].split(",") == PI3_FEATURES
    assert client.get("/api/diagnose/upload/template?format=xls").status_code == 422
    assert parse_telemetry_file("m.csv", template_csv("simple").encode()).data_format == "simple"
