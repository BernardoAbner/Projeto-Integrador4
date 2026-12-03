"""Agregação determinística para o Painel BI (Visão Geral do Parque e Visão Individual por Switch)."""

from collections import Counter

from app.telemetry import get_telemetry_provider


def _classify_issue_category(issue_text: str) -> str:
    lower = issue_text.lower()
    if "flapping" in lower:
        return "Flapping / Mau Contato"
    if "erros_entrada" in lower or "crc" in lower:
        return "Erros CRC / Entrada"
    if "saturacao" in lower or "banda" in lower:
        return "Saturação de Banda"
    if "broadcast" in lower:
        return "Broadcast Storm"
    if "temperatura" in lower or "cpu" in lower:
        return "Hardware / CPU / Temp"
    if "reinicializacao" in lower or "reboot" in lower:
        return "Reinicialização / Uptime"
    return "Outros"


def build_bi_summary(target: str = "all", *, window_hours: int = 24) -> dict | None:
    """Gera o resumo consolidado de BI para todo o parque ('all') ou um switch específico (hostname/IP)."""
    provider = get_telemetry_provider()
    window = max(1, min(int(window_hours), 48))
    clean_target = (target or "all").strip()
    collection_mode = "history (detalhado)" if window <= 3 else "trends (agregado por hora)"

    if clean_target.lower() in {"", "all", "todos"}:
        switches_meta = provider.list_switches()
        health_list = [
            provider.get_switch_health(sw["hostname"], window_hours=window)
            for sw in switches_meta
        ]
        health_list = [h for h in health_list if h is not None]

        healthy_count = sum(1 for h in health_list if h["health_status"] == "healthy")
        warning_count = sum(1 for h in health_list if h["health_status"] == "warning")
        critical_count = sum(1 for h in health_list if h["health_status"] == "critical")
        avg_score = round(sum(h["health_score"] for h in health_list) / max(len(health_list), 1), 1)
        active_triggers_total = sum(len(h["active_triggers"]) for h in health_list)
        critical_ports_affected = sum(h["critical_ports_affected"] for h in health_list)
        null_samples = sum(h["data_quality"]["null_samples"] for h in health_list)
        counter_resets = sum(h["data_quality"]["counter_resets"] for h in health_list)

        dist = Counter()
        alerts_feed = []
        switch_rows = []
        for h in health_list:
            for issue in h["system_issues"]:
                dist[_classify_issue_category(issue)] += 1
            for port in h["ports"]:
                for issue in port["issues"]:
                    dist[_classify_issue_category(issue)] += 1
            for trig in h["active_triggers"]:
                alerts_feed.append({
                    "hostname": h["hostname"],
                    "ip": h["ip"],
                    "location": h["location"],
                    "severity": trig["severity"],
                    "title": trig["name"],
                    "port": trig.get("port"),
                    "critical_port": bool(trig.get("critical_port")),
                })
            switch_rows.append({
                "hostname": h["hostname"],
                "ip": h["ip"],
                "model": h["model"],
                "role": h["role"],
                "location": h["location"],
                "uptime_hours": h["uptime_hours"],
                "health_status": h["health_status"],
                "health_score": h["health_score"],
                "cpu_max_pct": h["system_stats"]["cpu_max_pct"],
                "temp_max_c": h["system_stats"]["temp_max_c"],
                "active_triggers_count": len(h["active_triggers"]),
                "affected_ports_count": h["affected_ports_count"],
                "critical_ports_affected": h["critical_ports_affected"],
            })

        # Ranking dos switches mais críticos primeiro
        switch_rows.sort(key=lambda r: (r["health_score"], -r["critical_ports_affected"], r["hostname"]))
        sev_order = {"disaster": 0, "high": 1, "average": 2, "warning": 3, "info": 4}
        alerts_feed.sort(key=lambda a: (0 if a["critical_port"] else 1, sev_order.get(a["severity"], 5)))

        # Série temporal agregada do parque (média de CPU e máxima de temperatura por hora)
        series_len = min(len(h["system_series"]) for h in health_list) if health_list else 0
        trend_series = []
        for idx in range(series_len):
            cpus = [
                h["system_series"][idx]["cpu_pct"]
                for h in health_list
                if h["system_series"][idx]["cpu_pct"] is not None
            ]
            temps = [
                h["system_series"][idx]["temp_c"]
                for h in health_list
                if h["system_series"][idx]["temp_c"] is not None
            ]
            offset = health_list[0]["system_series"][idx]["hour_offset"]
            trend_series.append({
                "hour_offset": offset,
                "cpu_avg_pct": round(sum(cpus) / len(cpus), 1) if cpus else 0.0,
                "temp_max_c": round(max(temps), 1) if temps else 0.0,
            })

        return {
            "mode": "fleet",
            "target": "all",
            "window_hours": window,
            "collection_mode": collection_mode,
            "provider": provider.provider_name,
            "kpis": {
                "switches_total": len(health_list),
                "healthy_count": healthy_count,
                "warning_count": warning_count,
                "critical_count": critical_count,
                "avg_health_score": avg_score,
                "active_triggers_total": active_triggers_total,
                "critical_ports_affected": critical_ports_affected,
                "dirty_data_handled": {
                    "null_samples": null_samples,
                    "counter_resets": counter_resets,
                },
            },
            "failure_distribution": [{"category": k, "count": v} for k, v in dist.most_common()],
            "trend_series": trend_series,
            "switches": switch_rows,
            "alerts_feed": alerts_feed,
        }

    # Visão Individual por Hostname ou IP
    health = provider.get_switch_health(clean_target, window_hours=window)
    if health is None:
        return None

    dist = Counter()
    for issue in health["system_issues"]:
        dist[_classify_issue_category(issue)] += 1
    for port in health["ports"]:
        for issue in port["issues"]:
            dist[_classify_issue_category(issue)] += 1

    alerts_feed = [
        {
            "hostname": health["hostname"],
            "ip": health["ip"],
            "location": health["location"],
            "severity": trig["severity"],
            "title": trig["name"],
            "port": trig.get("port"),
            "critical_port": bool(trig.get("critical_port")),
        }
        for trig in health["active_triggers"]
    ]

    trend_series = [
        {
            "hour_offset": pt["hour_offset"],
            "cpu_avg_pct": pt["cpu_pct"] if pt["cpu_pct"] is not None else 0.0,
            "mem_pct": pt["mem_pct"] if pt["mem_pct"] is not None else 0.0,
            "temp_max_c": pt["temp_c"] if pt["temp_c"] is not None else 0.0,
        }
        for pt in health["system_series"]
    ]

    return {
        "mode": "switch",
        "target": health["hostname"],
        "window_hours": window,
        "collection_mode": collection_mode,
        "provider": provider.provider_name,
        "switch": {
            "hostname": health["hostname"],
            "ip": health["ip"],
            "mac": health["mac"],
            "model": health["model"],
            "role": health["role"],
            "location": health["location"],
            "ios_version": health["ios_version"],
            "uptime_hours": health["uptime_hours"],
        },
        "kpis": {
            "health_score": health["health_score"],
            "health_status": health["health_status"],
            "uptime_hours": health["uptime_hours"],
            "cpu_max_pct": health["system_stats"]["cpu_max_pct"],
            "mem_max_pct": health["system_stats"]["mem_max_pct"],
            "temp_max_c": health["system_stats"]["temp_max_c"],
            "active_triggers_total": len(health["active_triggers"]),
            "critical_ports_affected": health["critical_ports_affected"],
            "dirty_data_handled": health["data_quality"],
        },
        "failure_distribution": [{"category": k, "count": v} for k, v in dist.most_common()],
        "trend_series": trend_series,
        "ports": health["ports"],
        "system_issues": health["system_issues"],
        "alerts_feed": alerts_feed,
    }
