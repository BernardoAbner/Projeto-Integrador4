"""Gerador reprodutível (numpy) de parque Cisco simulado com 48h e dados sujos reais."""

from functools import lru_cache
import numpy as np

# 12 switches Cisco Catalyst representativos de uma planta/operação industrial e corporativa.
SWITCH_SPECS = [
    {"hostname": "SW-CORE-01", "ip": "10.20.10.1", "mac": "00:1A:A1:10:00:01", "model": "Catalyst 9500-48Y4C", "role": "core", "location": "Datacenter Principal", "uptime_hours": 2140, "profile": "healthy"},
    {"hostname": "SW-CORE-02", "ip": "10.20.10.2", "mac": "00:1A:A1:10:00:02", "model": "Catalyst 9500-48Y4C", "role": "core", "location": "Datacenter Principal", "uptime_hours": 2138, "profile": "healthy"},
    {"hostname": "SW-DIST-01", "ip": "10.20.20.1", "mac": "00:1A:A1:20:00:01", "model": "Catalyst 9300-48P", "role": "distribution", "location": "Sala Técnica Norte", "uptime_hours": 980, "profile": "bandwidth_saturation"},
    {"hostname": "SW-DIST-02", "ip": "10.20.20.2", "mac": "00:1A:A1:20:00:02", "model": "Catalyst 9300-48P", "role": "distribution", "location": "Sala Técnica Sul", "uptime_hours": 1420, "profile": "healthy_noisy"},
    {"hostname": "SW-IND-01", "ip": "10.20.30.1", "mac": "00:1A:A1:30:00:01", "model": "Cisco IE-3400-8T2S", "role": "industrial", "location": "Pátio Operacional A", "uptime_hours": 612, "profile": "critical_flapping"},
    {"hostname": "SW-IND-02", "ip": "10.20.30.2", "mac": "00:1A:A1:30:00:02", "model": "Cisco IE-3400-8T2S", "role": "industrial", "location": "Pátio Operacional B", "uptime_hours": 488, "profile": "critical_crc"},
    {"hostname": "SW-IND-03", "ip": "10.20.30.3", "mac": "00:1A:A1:30:00:03", "model": "Cisco IE-3300-8T2S", "role": "industrial", "location": "Subestação Leste", "uptime_hours": 124, "profile": "high_temp_cpu"},
    {"hostname": "SW-IND-04", "ip": "10.20.30.4", "mac": "00:1A:A1:30:00:04", "model": "Cisco IE-3300-8T2S", "role": "industrial", "location": "Terminal de Carga", "uptime_hours": 740, "profile": "healthy"},
    {"hostname": "SW-ACC-01", "ip": "10.20.40.1", "mac": "00:1A:A1:40:00:01", "model": "Catalyst 9200L-48P", "role": "access", "location": "Prédio Administrativo 1", "uptime_hours": 1650, "profile": "healthy"},
    {"hostname": "SW-ACC-02", "ip": "10.20.40.2", "mac": "00:1A:A1:40:00:02", "model": "Catalyst 9200L-48P", "role": "access", "location": "Oficina de Manutenção", "uptime_hours": 310, "profile": "broadcast_storm"},
    {"hostname": "SW-ACC-03", "ip": "10.20.40.3", "mac": "00:1A:A1:40:00:03", "model": "Catalyst 2960X-48TD", "role": "access", "location": "Portaria e CFTV", "uptime_hours": 5, "profile": "recent_reboot"},
    {"hostname": "SW-ACC-04", "ip": "10.20.40.4", "mac": "00:1A:A1:40:00:04", "model": "Catalyst 2960X-24PS", "role": "access", "location": "Almoxarifado", "uptime_hours": 1120, "profile": "healthy_noisy"},
]


def _diurnal_factor(hour_idx: int) -> float:
    """Curva realista de carga em 48h (maior tráfego em horário comercial)."""
    hour = hour_idx % 24
    return 1.0 + 0.45 * float(np.sin((hour - 6) * np.pi / 12)) if 7 <= hour <= 19 else 0.65


def _build_port(
    rng: np.random.Generator,
    name: str,
    alias: str,
    *,
    critical: bool = False,
    anomaly_kind: str | None = None,
    inject_dirty: bool = False,
) -> dict:
    # 48 registros horários (trends) e 36 registros de 5 min (últimas 3h — history)
    trends = []
    cum_errors = 0
    cum_discards = 0
    null_samples = 0
    counter_resets = 0

    for h in range(48):
        factor = _diurnal_factor(h)
        in_avg = round(float(max(10.0, rng.normal(135.0 * factor, 18.0))), 2)
        out_avg = round(float(max(8.0, rng.normal(110.0 * factor, 15.0))), 2)
        bcast = int(max(15, rng.normal(45, 10)))
        flaps = 0
        err_delta = 0
        disc_delta = 0
        speed_mbps = 1000
        duplex = "full"

        # Dados sujos: buraco de coleta SNMP (null)
        if inject_dirty and h in (11, 37):
            null_samples += 1
            trends.append({
                "hour_offset": -47 + h,
                "in_mbps_avg": None,
                "in_mbps_max": None,
                "out_mbps_avg": None,
                "in_errors": None,
                "out_discards": None,
                "broadcast_pps_max": None,
                "flaps": 0,
                "oper_status": "unknown",
            })
            continue

        # Pico isolado benigno (ruído de 1 amostra que não deve enganar o consolidador)
        if inject_dirty and h == 22 and anomaly_kind is None:
            in_avg = 510.0

        # Padrões de anomalia nas janelas recentes (últimas 48h / 24h / 3h)
        if anomaly_kind == "critical_flapping" and h in (18, 31, 44, 45, 46, 47):
            flaps = 2 if h >= 45 else 1
        elif anomaly_kind == "critical_crc" and h >= 36:
            err_delta = int(rng.integers(90, 180))
            if h == 42:
                # Reset de contador SNMP no meio da janela (dado sujo real!)
                cum_errors = 0
                counter_resets += 1
        elif anomaly_kind == "bandwidth_saturation" and h >= 40:
            in_avg = round(float(rng.uniform(910, 985)), 2)
            out_avg = round(float(rng.uniform(860, 955)), 2)
            disc_delta = int(rng.integers(140, 290))
        elif anomaly_kind == "broadcast_storm" and h >= 44:
            bcast = int(rng.integers(38000, 62000))
            in_avg = round(float(rng.uniform(790, 900)), 2)

        cum_errors += err_delta
        cum_discards += disc_delta
        in_max = round(in_avg * float(rng.uniform(1.06, 1.18)), 2)
        trends.append({
            "hour_offset": -47 + h,
            "in_mbps_avg": in_avg,
            "in_mbps_max": min(1000.0, in_max),
            "out_mbps_avg": out_avg,
            "in_errors": cum_errors,
            "out_discards": cum_discards,
            "broadcast_pps_max": bcast,
            "flaps": flaps,
            "oper_status": "down" if (anomaly_kind == "critical_flapping" and h == 47) else "up",
        })

    # Amostras detalhadas das últimas 3h (36 pontos de 5 min)
    history_3h = []
    h_err = 0
    h_disc = 0
    for idx in range(36):
        in_v = round(float(max(12.0, rng.normal(145.0, 15.0))), 2)
        out_v = round(float(max(10.0, rng.normal(115.0, 12.0))), 2)
        bcast = int(max(15, rng.normal(48, 8)))
        status = "up"
        if anomaly_kind == "critical_flapping" and idx in (8, 14, 21, 28, 33):
            status = "down"
            in_v = out_v = 0.0
        elif anomaly_kind == "critical_crc" and idx >= 12:
            h_err += int(rng.integers(40, 95))
            if idx == 24:
                h_err = 0  # Reset de contador na janela curta
        elif anomaly_kind == "bandwidth_saturation" and idx >= 10:
            in_v = round(float(rng.uniform(930, 990)), 2)
            out_v = round(float(rng.uniform(890, 970)), 2)
            h_disc += int(rng.integers(75, 160))
        elif anomaly_kind == "broadcast_storm" and idx >= 16:
            bcast = int(rng.integers(42000, 65000))
            in_v = round(float(rng.uniform(810, 895)), 2)
        history_3h.append({
            "t": idx,
            "in_mbps": in_v,
            "out_mbps": out_v,
            "in_errors": h_err,
            "out_discards": h_disc,
            "broadcast_pps": bcast,
            "oper_status": status,
        })

    return {
        "name": name,
        "alias": alias,
        "critical": critical,
        "speed_mbps": 1000,
        "duplex": "full",
        "anomaly_kind": anomaly_kind,
        "data_quality": {
            "null_samples": null_samples,
            "counter_resets": counter_resets,
        },
        "trends_48h": trends,
        "history_3h": history_3h,
    }


@lru_cache(maxsize=1)
def generate_cisco_fleet() -> list[dict]:
    """Gera o parque Cisco simulado completo (12 switches, 48h, portas críticas e dados sujos)."""
    rng = np.random.default_rng(42)
    fleet: list[dict] = []

    for spec in SWITCH_SPECS:
        profile = spec["profile"]
        is_industrial = spec["role"] == "industrial"
        cpu_base = 76.0 if profile == "high_temp_cpu" else 28.0
        temp_base = 66.0 if profile == "high_temp_cpu" else 39.0
        mem_base = 71.0 if profile == "high_temp_cpu" else 42.0

        system_trends_48h = []
        for h in range(48):
            factor = _diurnal_factor(h)
            cpu = round(float(np.clip(rng.normal(cpu_base * (0.9 + 0.15 * factor), 4.0), 8, 99)), 1)
            mem = round(float(np.clip(rng.normal(mem_base, 2.5), 18, 96)), 1)
            temp = round(float(np.clip(rng.normal(temp_base + (3.0 if h >= 40 and profile == "high_temp_cpu" else 0.0), 1.4), 24, 82)), 1)
            if profile == "healthy_noisy" and h == 19:
                # Dado sujo: amostra nula em CPU/temp
                system_trends_48h.append({"hour_offset": -47 + h, "cpu_pct": None, "mem_pct": mem, "temp_c": None})
            else:
                system_trends_48h.append({"hour_offset": -47 + h, "cpu_pct": cpu, "mem_pct": mem, "temp_c": temp})

        ports = [
            _build_port(
                rng,
                "Te1/0/1" if not is_industrial else "Gi1/1",
                "Uplink Core Principal",
                critical=True,
                anomaly_kind="bandwidth_saturation" if profile == "bandwidth_saturation" else None,
                inject_dirty=True,
            ),
            _build_port(
                rng,
                "Gi1/0/2",
                "Controlador CLP / Automação Linha 1" if is_industrial else "Servidor Local",
                critical=is_industrial,
                anomaly_kind="critical_crc" if profile == "critical_crc" else None,
                inject_dirty=(profile in {"critical_crc", "healthy_noisy"}),
            ),
            _build_port(
                rng,
                "Gi1/0/4",
                "Equipamento Crítico de Campo / Safety" if is_industrial else "Estação Técnica 04",
                critical=is_industrial,
                anomaly_kind="critical_flapping" if profile == "critical_flapping" else None,
                inject_dirty=(profile == "critical_flapping"),
            ),
            _build_port(
                rng,
                "Gi1/0/18",
                "Ramal Acesso Oficina" if profile == "broadcast_storm" else "Acesso Geral 18",
                critical=False,
                anomaly_kind="broadcast_storm" if profile == "broadcast_storm" else None,
                inject_dirty=(profile == "healthy_noisy"),
            ),
        ]

        active_triggers = []
        if profile == "critical_flapping":
            active_triggers.append({
                "trigger_id": "cisco-link-flapping",
                "name": "Interface Gi1/0/4: Link flapping / oscilação repetitiva",
                "severity": "high",
                "port": "Gi1/0/4",
                "critical_port": True,
            })
        elif profile == "critical_crc":
            active_triggers.append({
                "trigger_id": "cisco-high-error-rate",
                "name": "Interface Gi1/0/2: High error rate (CRC / ifInErrors)",
                "severity": "high",
                "port": "Gi1/0/2",
                "critical_port": True,
            })
        elif profile == "bandwidth_saturation":
            active_triggers.append({
                "trigger_id": "cisco-high-bandwidth",
                "name": "Interface Te1/0/1: High bandwidth usage (> 90%)",
                "severity": "high",
                "port": "Te1/0/1",
                "critical_port": True,
            })
            active_triggers.append({
                "trigger_id": "cisco-high-out-discards",
                "name": "Interface Te1/0/1: High output discards",
                "severity": "warning",
                "port": "Te1/0/1",
                "critical_port": True,
            })
        elif profile == "broadcast_storm":
            active_triggers.append({
                "trigger_id": "cisco-broadcast-storm",
                "name": "Interface Gi1/0/18: Broadcast storm detected",
                "severity": "high",
                "port": "Gi1/0/18",
                "critical_port": False,
            })
        elif profile == "high_temp_cpu":
            active_triggers.append({
                "trigger_id": "cisco-envmon-hardware",
                "name": "Sensor Temp-Chassi: Temperature critical (> 65°C)",
                "severity": "disaster",
                "port": None,
                "critical_port": False,
            })
            active_triggers.append({
                "trigger_id": "cisco-high-cpu",
                "name": "High CPU utilization (over 80% for 5m)",
                "severity": "high",
                "port": None,
                "critical_port": False,
            })
        elif profile == "recent_reboot":
            active_triggers.append({
                "trigger_id": "cisco-device-rebooted",
                "name": "Device has been restarted (uptime < 10h)",
                "severity": "average",
                "port": None,
                "critical_port": False,
            })

        fleet.append({
            **{k: spec[k] for k in ("hostname", "ip", "mac", "model", "role", "location", "uptime_hours")},
            "ios_version": "IOS-XE 17.9.4a" if "9" in spec["model"] or "IE-" in spec["model"] else "IOS 15.2(7)E",
            "system_trends_48h": system_trends_48h,
            "ports": ports,
            "active_triggers": active_triggers,
        })

    return fleet
