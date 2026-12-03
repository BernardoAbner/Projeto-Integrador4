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


def _traffic_series_for_switch(sw_raw: dict, window: int) -> list[dict]:
    """Calcula série horária de tráfego máximo/médio (Mbps) de um switch na janela."""
    ports = sw_raw["ports"]
    if not ports:
        return []
    slice_len = min(window, len(ports[0]["trends_48h"]))
    out = []
    for idx in range(-slice_len, 0):
        avgs = [p["trends_48h"][idx]["in_mbps_avg"] for p in ports if p["trends_48h"][idx]["in_mbps_avg"] is not None]
        maxs = [p["trends_48h"][idx]["in_mbps_max"] for p in ports if p["trends_48h"][idx]["in_mbps_max"] is not None]
        bcasts = [p["trends_48h"][idx]["broadcast_pps_max"] for p in ports if p["trends_48h"][idx]["broadcast_pps_max"] is not None]
        offset = ports[0]["trends_48h"][idx]["hour_offset"]
        out.append({
            "hour_offset": offset,
            "in_mbps_avg": round(sum(avgs) / len(avgs), 1) if avgs else 0.0,
            "in_mbps_max": round(max(maxs), 1) if maxs else 0.0,
            "broadcast_pps_max": int(max(bcasts)) if bcasts else 0,
        })
    return out


def build_bi_summary(target: str = "all", *, window_hours: int = 24) -> dict | None:
    """Gera o resumo consolidado de BI para todo o parque ('all') ou um switch específico (hostname/IP)."""
    provider = get_telemetry_provider()
    window = max(1, min(int(window_hours), 48))
    clean_target = (target or "all").strip()
    collection_mode = "history (detalhado)" if window <= 3 else "trends (agregado por hora)"

    if clean_target.lower() in {"", "all", "todos"}:
        switches_meta = provider.list_switches()
        health_list = []
        raw_list = []
        for sw in switches_meta:
            h = provider.get_switch_health(sw["hostname"], window_hours=window)
            raw = provider.find_switch(sw["hostname"])
            if h is not None and raw is not None:
                health_list.append(h)
                raw_list.append(raw)

        healthy_count = sum(1 for h in health_list if h["health_status"] == "healthy")
        warning_count = sum(1 for h in health_list if h["health_status"] == "warning")
        critical_count = sum(1 for h in health_list if h["health_status"] == "critical")
        avg_score = round(sum(h["health_score"] for h in health_list) / max(len(health_list), 1), 1)
        active_triggers_total = sum(len(h["active_triggers"]) for h in health_list)
        critical_ports_affected = sum(h["critical_ports_affected"] for h in health_list)
        null_samples = sum(h["data_quality"]["null_samples"] for h in health_list)
        counter_resets = sum(h["data_quality"]["counter_resets"] for h in health_list)

        total_in_errors = 0
        total_out_discards = 0
        total_flaps = 0
        peak_in_mbps = 0.0
        peak_broadcast_pps = 0
        peak_temp_c = 0.0
        peak_cpu_pct = 0.0

        dist = Counter()
        alerts_feed = []
        switch_rows = []
        error_crc_chart = []
        discards_chart = []
        flapping_chart = []
        broadcast_chart = []

        for h in health_list:
            sw_err = sum(p["stats"]["in_errors_delta"] for p in h["ports"])
            sw_disc = sum(p["stats"]["out_discards_delta"] for p in h["ports"])
            sw_flaps = sum(p["stats"]["flaps_count"] for p in h["ports"])
            sw_in_max = max((p["stats"]["in_mbps_max"] for p in h["ports"]), default=0.0)
            sw_bcast_max = max((p["stats"]["broadcast_pps_max"] for p in h["ports"]), default=0)

            total_in_errors += sw_err
            total_out_discards += sw_disc
            total_flaps += sw_flaps
            peak_in_mbps = max(peak_in_mbps, sw_in_max)
            peak_broadcast_pps = max(peak_broadcast_pps, sw_bcast_max)
            peak_temp_c = max(peak_temp_c, h["system_stats"]["temp_max_c"])
            peak_cpu_pct = max(peak_cpu_pct, h["system_stats"]["cpu_max_pct"])

            if sw_err > 0:
                error_crc_chart.append({"label": h["hostname"], "sub": h["ip"], "value": sw_err})
            if sw_disc > 0:
                discards_chart.append({"label": h["hostname"], "sub": h["ip"], "value": sw_disc})
            if sw_flaps > 0:
                flapping_chart.append({"label": h["hostname"], "sub": h["ip"], "value": sw_flaps})
            if sw_bcast_max > 500:
                broadcast_chart.append({"label": h["hostname"], "sub": h["ip"], "value": sw_bcast_max})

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
                "mem_max_pct": h["system_stats"]["mem_max_pct"],
                "temp_max_c": h["system_stats"]["temp_max_c"],
                "in_mbps_max": round(sw_in_max, 1),
                "in_errors_delta": sw_err,
                "out_discards_delta": sw_disc,
                "flaps_count": sw_flaps,
                "broadcast_pps_max": sw_bcast_max,
                "active_triggers_count": len(h["active_triggers"]),
                "affected_ports_count": h["affected_ports_count"],
                "critical_ports_affected": h["critical_ports_affected"],
            })

        switch_rows.sort(key=lambda r: (r["health_score"], -r["critical_ports_affected"], r["hostname"]))
        for chart in (error_crc_chart, discards_chart, flapping_chart, broadcast_chart):
            chart.sort(key=lambda item: -item["value"])

        sev_order = {"disaster": 0, "high": 1, "average": 2, "warning": 3, "info": 4}
        alerts_feed.sort(key=lambda a: (0 if a["critical_port"] else 1, sev_order.get(a["severity"], 5)))

        # Série temporal agregada do parque (hardware + tráfego)
        series_len = min(len(h["system_series"]) for h in health_list) if health_list else 0
        per_sw_traffic = [_traffic_series_for_switch(raw, window) for raw in raw_list]
        trend_series = []
        traffic_series = []
        for idx in range(series_len):
            cpus = [
                h["system_series"][idx]["cpu_pct"]
                for h in health_list
                if h["system_series"][idx]["cpu_pct"] is not None
            ]
            mems = [
                h["system_series"][idx]["mem_pct"]
                for h in health_list
                if h["system_series"][idx]["mem_pct"] is not None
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
                "mem_avg_pct": round(sum(mems) / len(mems), 1) if mems else 0.0,
                "temp_max_c": round(max(temps), 1) if temps else 0.0,
            })
            t_avgs = [ts[idx]["in_mbps_avg"] for ts in per_sw_traffic if idx < len(ts)]
            t_maxs = [ts[idx]["in_mbps_max"] for ts in per_sw_traffic if idx < len(ts)]
            traffic_series.append({
                "hour_offset": offset,
                "in_mbps_avg": round(sum(t_avgs) / len(t_avgs), 1) if t_avgs else 0.0,
                "in_mbps_max": round(max(t_maxs), 1) if t_maxs else 0.0,
            })

        availability_pct = round(max(95.0, 100.0 - (total_flaps * 0.08) - (critical_count * 0.15)), 2)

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
                "availability_pct": availability_pct,
                "active_triggers_total": active_triggers_total,
                "critical_ports_affected": critical_ports_affected,
                "peak_in_mbps": round(peak_in_mbps, 1),
                "total_in_errors": total_in_errors,
                "total_out_discards": total_out_discards,
                "total_flaps": total_flaps,
                "peak_broadcast_pps": peak_broadcast_pps,
                "peak_cpu_pct": peak_cpu_pct,
                "peak_temp_c": peak_temp_c,
                "dirty_data_handled": {
                    "null_samples": null_samples,
                    "counter_resets": counter_resets,
                },
            },
            "status_breakdown": [
                {"label": "Saudáveis", "key": "healthy", "count": healthy_count},
                {"label": "Atenção", "key": "warning", "count": warning_count},
                {"label": "Críticos", "key": "critical", "count": critical_count},
            ],
            "failure_distribution": [{"category": k, "count": v} for k, v in dist.most_common()],
            "error_charts": {
                "crc_errors": error_crc_chart,
                "out_discards": discards_chart,
                "flapping": flapping_chart,
                "broadcast": broadcast_chart,
            },
            "trend_series": trend_series,
            "traffic_series": traffic_series,
            "switches": switch_rows,
            "alerts_feed": alerts_feed,
        }

    # Visão Individual por Hostname ou IP
    health = provider.get_switch_health(clean_target, window_hours=window)
    raw = provider.find_switch(clean_target)
    if health is None or raw is None:
        return None

    dist = Counter()
    for issue in health["system_issues"]:
        dist[_classify_issue_category(issue)] += 1
    for port in health["ports"]:
        for issue in port["issues"]:
            dist[_classify_issue_category(issue)] += 1

    ports_ok = sum(1 for p in health["ports"] if not p["issues"])
    ports_warn = sum(1 for p in health["ports"] if p["severity"] == "warning")
    ports_crit = sum(1 for p in health["ports"] if p["severity"] == "critical")

    total_in_errors = sum(p["stats"]["in_errors_delta"] for p in health["ports"])
    total_out_discards = sum(p["stats"]["out_discards_delta"] for p in health["ports"])
    total_flaps = sum(p["stats"]["flaps_count"] for p in health["ports"])
    peak_in_mbps = max((p["stats"]["in_mbps_max"] for p in health["ports"]), default=0.0)
    peak_broadcast_pps = max((p["stats"]["broadcast_pps_max"] for p in health["ports"]), default=0)

    error_crc_chart = [
        {"label": p["port"], "sub": p["alias"], "value": p["stats"]["in_errors_delta"]}
        for p in health["ports"]
        if p["stats"]["in_errors_delta"] > 0
    ]
    discards_chart = [
        {"label": p["port"], "sub": p["alias"], "value": p["stats"]["out_discards_delta"]}
        for p in health["ports"]
        if p["stats"]["out_discards_delta"] > 0
    ]
    flapping_chart = [
        {"label": p["port"], "sub": p["alias"], "value": p["stats"]["flaps_count"]}
        for p in health["ports"]
        if p["stats"]["flaps_count"] > 0
    ]
    broadcast_chart = [
        {"label": p["port"], "sub": p["alias"], "value": p["stats"]["broadcast_pps_max"]}
        for p in health["ports"]
        if p["stats"]["broadcast_pps_max"] > 500
    ]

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
            "mem_avg_pct": pt["mem_pct"] if pt["mem_pct"] is not None else 0.0,
            "temp_max_c": pt["temp_c"] if pt["temp_c"] is not None else 0.0,
        }
        for pt in health["system_series"]
    ]
    traffic_series = _traffic_series_for_switch(raw, window)
    availability_pct = round(max(92.0, 100.0 - (total_flaps * 0.25) - (1.0 if health["uptime_hours"] < 12 else 0.0)), 2)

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
            "availability_pct": availability_pct,
            "uptime_hours": health["uptime_hours"],
            "cpu_max_pct": health["system_stats"]["cpu_max_pct"],
            "mem_max_pct": health["system_stats"]["mem_max_pct"],
            "temp_max_c": health["system_stats"]["temp_max_c"],
            "peak_in_mbps": round(peak_in_mbps, 1),
            "total_in_errors": total_in_errors,
            "total_out_discards": total_out_discards,
            "total_flaps": total_flaps,
            "peak_broadcast_pps": peak_broadcast_pps,
            "active_triggers_total": len(health["active_triggers"]),
            "critical_ports_affected": health["critical_ports_affected"],
            "dirty_data_handled": health["data_quality"],
        },
        "status_breakdown": [
            {"label": "Portas OK", "key": "healthy", "count": ports_ok},
            {"label": "Atenção", "key": "warning", "count": ports_warn},
            {"label": "Críticas", "key": "critical", "count": ports_crit},
        ],
        "failure_distribution": [{"category": k, "count": v} for k, v in dist.most_common()],
        "error_charts": {
            "crc_errors": error_crc_chart,
            "out_discards": discards_chart,
            "flapping": flapping_chart,
            "broadcast": broadcast_chart,
        },
        "trend_series": trend_series,
        "traffic_series": traffic_series,
        "ports": health["ports"],
        "system_issues": health["system_issues"],
        "alerts_feed": alerts_feed,
    }
