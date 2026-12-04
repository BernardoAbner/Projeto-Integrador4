"""Regras preventivas determinísticas de mau contato físico (Tarefa #4 / C3-S1).

Detecta oscilações repetitivas de link (up -> down -> up, o chamado *flapping*)
dentro de uma janela configurável, MESMO quando os contadores de erro (CRC /
ifInErrors) ainda estão zerados. Esse padrão costuma indicar cabo, conector ou
transceptor (SFP) com mau contato antes de o problema virar uma falha crítica.

Portas marcadas como críticas (automação, safety, uplink) recebem prioridade
máxima: basta um número menor de quedas (``critical_min_flaps``) para gerar
alerta com severidade ``critical``.

Tudo é calculado em Python puro (sem LLM) e testado em ``tests/test_rules.py``.
"""

from dataclasses import dataclass
import threading

from pydantic import BaseModel, ConfigDict, Field

from app.detector import RuleAlert, RuleConfig
from app.models import Metric

RULE_FLAPPING = "flapping_preventivo"
RULE_CRITICAL_PORT = "flapping_porta_critica"


class PreventiveRulesSettings(BaseModel):
    """Configuração global exposta em ``GET/PUT /api/rules``."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    flapping_threshold: int = Field(default=3, ge=2, le=50)
    window_minutes: int = Field(default=1440, ge=5, le=2880)
    critical_min_flaps: int = Field(default=1, ge=1, le=10)


class PreventiveRulesUpdate(BaseModel):
    """Atualização parcial das regras (todos os campos opcionais)."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool | None = None
    flapping_threshold: int | None = Field(default=None, ge=2, le=50)
    window_minutes: int | None = Field(default=None, ge=5, le=2880)
    critical_min_flaps: int | None = Field(default=None, ge=1, le=10)


_LOCK = threading.Lock()
_SETTINGS = PreventiveRulesSettings()


def get_rules_settings() -> PreventiveRulesSettings:
    with _LOCK:
        return _SETTINGS.model_copy()


def update_rules_settings(update: PreventiveRulesUpdate) -> PreventiveRulesSettings:
    global _SETTINGS
    changes = update.model_dump(exclude_none=True)
    with _LOCK:
        merged = PreventiveRulesSettings.model_validate({**_SETTINGS.model_dump(), **changes})
        if merged.critical_min_flaps > merged.flapping_threshold:
            raise ValueError("critical_min_flaps não pode ser maior que flapping_threshold.")
        _SETTINGS = merged
        return _SETTINGS.model_copy()


def reset_rules_settings() -> None:
    """Volta à configuração padrão (usado em testes)."""
    global _SETTINGS
    with _LOCK:
        _SETTINGS = PreventiveRulesSettings()


def rule_config_for(
    *,
    sample_interval_minutes: int = 1,
    critical_port: bool = False,
    settings: PreventiveRulesSettings | None = None,
) -> RuleConfig:
    """Converte a configuração em minutos para o ``RuleConfig`` em número de amostras."""
    cfg = settings or get_rules_settings()
    interval = max(1, int(sample_interval_minutes))
    return RuleConfig(
        flapping_threshold=cfg.flapping_threshold,
        flapping_window_samples=max(1, cfg.window_minutes // interval),
        critical_port=critical_port,
        enabled=cfg.enabled,
        critical_min_flaps=cfg.critical_min_flaps,
    )


@dataclass(frozen=True)
class FlapWindow:
    """Maior concentração de quedas encontrada dentro da janela deslizante."""

    count: int
    start: int
    end: int


def flap_event_indices(statuses: list[str]) -> list[int]:
    """Índices onde o link caiu (transição up -> down)."""
    return [
        i for i in range(1, len(statuses))
        if statuses[i] == "down" and statuses[i - 1] == "up"
    ]


def densest_window(events: list[int], window: int) -> FlapWindow:
    """Janela deslizante (two pointers): máximo de eventos em ``window`` unidades de tempo."""
    if not events:
        return FlapWindow(0, 0, 0)
    ordered = sorted(events)
    best = FlapWindow(1, ordered[0], ordered[0])
    left = 0
    for right, value in enumerate(ordered):
        while value - ordered[left] >= window:
            left += 1
        count = right - left + 1
        if count > best.count:
            best = FlapWindow(count, ordered[left], value)
    return best


def classify_flaps(count: int, *, critical_port: bool, config: RuleConfig) -> tuple[str, str] | None:
    """Decide (rule_id, severidade) a partir do número de quedas na janela."""
    if not config.enabled or count <= 0:
        return None
    if critical_port and count >= config.critical_min_flaps:
        return RULE_CRITICAL_PORT, "critical"
    if count >= config.flapping_threshold:
        return RULE_FLAPPING, "high"
    return None


def flapping_rule(metrics: list[Metric], config: RuleConfig) -> list[RuleAlert]:
    """Regra principal: flapping repetitivo = possível mau contato físico."""
    if not config.enabled or len(metrics) < 2:
        return []
    statuses = [m.oper_status for m in metrics]
    events = flap_event_indices(statuses)
    best = densest_window(events, config.flapping_window_samples)
    decision = classify_flaps(best.count, critical_port=config.critical_port, config=config)
    if decision is None:
        return []
    rule_id, severity = decision

    window_metrics = metrics[best.start:best.end + 1]
    errors_in_window = max(0, window_metrics[-1].in_errors - window_metrics[0].in_errors) if window_metrics else 0
    error_note = (
        "sem erros CRC/entrada registrados" if errors_in_window == 0
        else f"com +{errors_in_window} erros de entrada"
    )
    points = [i for i in range(best.start, best.end + 1) if statuses[i] == "down"]
    if rule_id == RULE_CRITICAL_PORT:
        message = (
            f"Porta crítica com {best.count} queda(s) de link {error_note}. "
            "Prioridade máxima: inspecionar cabo, conector e transceptor antes de falha total."
        )
    else:
        message = (
            f"{best.count} quedas de link (up→down) dentro da janela {error_note}: "
            "indício de mau contato físico (cabo, conector ou SFP)."
        )
    return [RuleAlert(rule_id=rule_id, severity=severity, message=message, points=points)]


BUILTIN_RULES = [flapping_rule]
