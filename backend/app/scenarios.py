"""Telemetria fictícia e determinística de uma porta de switch de 1 Gbps."""

from app.models import Metric, Scenario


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


def emulate_metrics(scenario_id: str) -> list[Metric]:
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
