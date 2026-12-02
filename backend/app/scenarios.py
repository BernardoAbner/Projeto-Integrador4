"""Telemetria fictícia determinística (C2) + cenários reais do dataset SNMP do PI III."""

from functools import lru_cache
import json
from pathlib import Path

from app.detector import PI3_FEATURES
from app.models import Metric, Scenario

PI3_SAMPLES_PATH = Path(__file__).resolve().parents[1] / "data" / "pi3_samples.json"

SCENARIOS = {
    "link_flapping": Scenario(
        id="link_flapping", name="Queda intermitente de link",
        description="A porta alterna entre up e down, interrompendo o tráfego.",
    ),
    "crc_errors": Scenario(
        id="crc_errors", name="Erros CRC",
        description="O contador de erros de entrada cresce durante a transmissão.",
    ),
    "bandwidth_saturation": Scenario(
        id="bandwidth_saturation", name="Saturação de banda",
        description="O tráfego se aproxima de 1 Gbps e há descartes de saída.",
    ),
    "broadcast_storm": Scenario(
        id="broadcast_storm", name="Broadcast storm",
        description="Uma rajada de broadcast sobrecarrega a porta do switch.",
    ),
}


@lru_cache(maxsize=1)
def _load_pi3_bundle() -> dict:
    if not PI3_SAMPLES_PATH.exists():
        return {"features": PI3_FEATURES, "scenarios": {}}
    return json.loads(PI3_SAMPLES_PATH.read_text(encoding="utf-8"))


def list_pi3_scenarios() -> dict[str, Scenario]:
    bundle = _load_pi3_bundle()
    return {
        sid: Scenario(id=sid, name=entry["name"], description=entry["description"])
        for sid, entry in bundle.get("scenarios", {}).items()
    }


def list_all_scenarios(*, include_pi3: bool = False) -> list[Scenario]:
    scenarios = list(SCENARIOS.values())
    if include_pi3:
        scenarios.extend(list_pi3_scenarios().values())
    return scenarios


def is_pi3_scenario(scenario_id: str) -> bool:
    return scenario_id in _load_pi3_bundle().get("scenarios", {})


def snmp_rows_to_metrics(snmp_rows: list[dict[str, float]]) -> list[Metric]:
    """Projeta as 15 features SNMP RMON/IF-MIB para o formato visual do gráfico."""
    metrics: list[Metric] = []
    acc_in_errors = 0
    acc_out_discards = 0
    for t, row in enumerate(snmp_rows):
        # ifHCInOctets/ifHCOutOctets no dataset PI III estão em janela de ~1s-5s;
        # normaliza para Mbps de visualização mantendo proporção dos picos reais.
        in_mbps = round(max(0.0, float(row.get("ifHCInOctets", 0.0)) * 8.0 / 1_000_000.0), 2)
        out_mbps = round(max(0.0, float(row.get("ifHCOutOctets", 0.0)) * 8.0 / 1_000_000.0), 2)
        acc_in_errors += max(0, int(round(float(row.get("ifInDiscards", 0.0)))))
        acc_out_discards += max(0, int(round(float(row.get("ifOutDiscards", 0.0)))))
        bcast = max(0, int(round(float(row.get("ifOutBroadcastPkts", 0.0)))))
        metrics.append(
            Metric(
                t=t,
                in_mbps=in_mbps,
                out_mbps=out_mbps,
                in_errors=acc_in_errors,
                out_discards=acc_out_discards,
                broadcast_pps=bcast,
                oper_status="up",
            )
        )
    return metrics


def load_pi3_scenario(scenario_id: str) -> tuple[list[Metric], list[dict[str, float]]]:
    """Retorna (métricas para gráfico, 15 features SNMP reais) para um cenário do PI III."""
    bundle = _load_pi3_bundle()
    features = bundle.get("features", PI3_FEATURES)
    entry = bundle["scenarios"][scenario_id]
    snmp_rows = [dict(zip(features, values)) for values in entry["rows"]]
    return snmp_rows_to_metrics(snmp_rows), snmp_rows


def emulate_metrics(scenario_id: str) -> list[Metric]:
    if is_pi3_scenario(scenario_id):
        metrics, _ = load_pi3_scenario(scenario_id)
        return metrics
    metrics = []
    for t in range(60):
        metric = Metric(
            t=t, in_mbps=120 + (t % 7) * 2.5, out_mbps=98 + (t % 5) * 1.8,
            in_errors=0, out_discards=0, broadcast_pps=40 + t % 6,
            oper_status="up",
        )
        if scenario_id == "crc_errors":
            metric.in_errors = min(max(t - 19, 0), 15) * 80
        if scenario_id == "bandwidth_saturation":
            metric.out_discards = min(max(t - 19, 0), 15) * 120
        if 20 <= t < 35:
            if scenario_id == "link_flapping" and t % 2 == 0:
                metric.oper_status = "down"
                metric.in_mbps = metric.out_mbps = 0
            elif scenario_id == "bandwidth_saturation":
                metric.in_mbps = 970 + t % 5
                metric.out_mbps = 960 + t % 7
            elif scenario_id == "broadcast_storm":
                metric.broadcast_pps = 50000 + (t % 5) * 1000
                metric.in_mbps = 850 + t % 7
        metrics.append(metric)
    return metrics
