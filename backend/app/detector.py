"""Detector híbrido: Modelo Random Forest do PI III (15 features SNMP) + Fallback IsolationForest + Hook de Regras."""

from collections import Counter
from dataclasses import dataclass, field
from functools import lru_cache
import json
import math
from pathlib import Path
import pickle
import random
from typing import Callable

import numpy as np
from sklearn.ensemble import IsolationForest

from app.models import Anomaly, Metric

PI3_DIR = Path(__file__).resolve().parents[1] / "models" / "pi3"

PI3_FEATURES = [
    "etherStatsPkts1024to1518Octets",
    "etherStatsPkts128to255Octets",
    "etherStatsPkts256to511Octets",
    "etherStatsPkts512to1023Octets",
    "etherStatsPkts64Octets",
    "etherStatsPkts65to127Octets",
    "ifHCInOctets",
    "ifHCOutOctets",
    "ifInDiscards",
    "ifInMulticastPkts",
    "ifInUcastPkts",
    "ifOutBroadcastPkts",
    "ifOutDiscards",
    "ifOutMulticastPkts",
    "ifOutUcastPkts",
]

PI3_CLASS_LABELS = {
    "normal": "Tráfego normal (sem anomalia)",
    "sign_a": "Anomalia industrial sign_a (aumento de vazão/pacotes)",
    "sign_b": "Anomalia industrial sign_b (rajada intensa de pacotes unicast)",
    "sign_c": "Anomalia industrial sign_c (sobrecarga bidirecional de tráfego)",
    "sign_d": "Anomalia industrial sign_d (desvio de perfil de pacotes)",
    "sign_e": "Anomalia industrial sign_e (pico de broadcast/multicast de saída)",
    "sign_f": "Anomalia industrial sign_f (sobrecarga com descartes de entrada)",
    "sign_g": "Anomalia industrial sign_g (surto acentuado de octetos na entrada)",
}


@dataclass(frozen=True)
class RuleConfig:
    """Configuração para regras determinísticas preventivas (ponto de extensão #4)."""

    flapping_threshold: int = 3
    flapping_window_samples: int = 60
    critical_port: bool = False
    enabled: bool = True
    critical_min_flaps: int = 1


@dataclass(frozen=True)
class RuleAlert:
    """Alerta gerado por uma regra preventiva determinística."""

    rule_id: str
    severity: str
    message: str
    points: list[int] = field(default_factory=list)


RuleEvaluator = Callable[[list[Metric], RuleConfig], list[RuleAlert]]
_CUSTOM_RULES: list[RuleEvaluator] = []


def register_rule(evaluator: RuleEvaluator) -> None:
    """Registra uma função avaliadora de regra preventiva (usado na tarefa #4)."""
    if evaluator not in _CUSTOM_RULES:
        _CUSTOM_RULES.append(evaluator)


def clear_custom_rules() -> None:
    """Remove regras registradas dinamicamente (útil em testes unitários)."""
    _CUSTOM_RULES.clear()


def evaluate_custom_rules(
    metrics: list[Metric], rules_config: RuleConfig | None = None
) -> list[RuleAlert]:
    """Executa as regras preventivas nativas (#4) e as registradas dinamicamente."""
    # Import tardio evita import circular (app.rules depende de RuleAlert/RuleConfig).
    from app.rules import BUILTIN_RULES, rule_config_for

    config = rules_config or rule_config_for()
    alerts: list[RuleAlert] = []
    for evaluator in [*BUILTIN_RULES, *_CUSTOM_RULES]:
        alerts.extend(evaluator(metrics, config))
    return alerts


@lru_cache(maxsize=1)
def load_pi3_model() -> dict | None:
    """Carrega o Random Forest, StandardScaler e LabelEncoder do PI III, se presentes."""
    model_path = PI3_DIR / "model_rf.pkl"
    scaler_path = PI3_DIR / "standard_scaler.pkl"
    encoder_path = PI3_DIR / "label_encoder.pkl"
    meta_path = PI3_DIR / "metadata.json"
    if not (model_path.exists() and scaler_path.exists() and encoder_path.exists()):
        return None
    with model_path.open("rb") as f:
        model = pickle.load(f)
    with scaler_path.open("rb") as f:
        scaler = pickle.load(f)
    with encoder_path.open("rb") as f:
        encoder = pickle.load(f)
    metadata = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    return {"model": model, "scaler": scaler, "encoder": encoder, "metadata": metadata}


def _features(metrics: list[Metric]) -> list[list[float]]:
    result = []
    previous = None
    for metric in metrics:
        # Contadores acumulados viram incrementos; reset nunca vira erro negativo.
        errors = max(0, metric.in_errors - previous.in_errors) if previous else 0
        discards = max(0, metric.out_discards - previous.out_discards) if previous else 0
        result.append([
            metric.in_mbps, metric.out_mbps, math.log1p(errors),
            math.log1p(discards), math.log1p(metric.broadcast_pps),
            float(metric.oper_status == "down"),
        ])
        previous = metric
    return result


@lru_cache(maxsize=1)
def initialize_detector() -> tuple[IsolationForest, float]:
    rng = random.Random(42)
    normal = [
        [rng.uniform(70, 190), rng.uniform(55, 160),
         math.log1p(rng.randint(0, 2) if rng.random() < 0.08 else 0),
         math.log1p(rng.randint(0, 2) if rng.random() < 0.08 else 0),
         math.log1p(rng.uniform(20, 90)), 0]
        for _ in range(1500)
    ]
    model = IsolationForest(n_estimators=150, random_state=42, n_jobs=1)
    model.fit(normal)
    # A margem evita chamar ruído normal da simulação de falha de rede.
    baseline = [
        [120 + (t % 7) * 2.5, 98 + (t % 5) * 1.8,
         0, 0, math.log1p(40 + t % 6), 0]
        for t in range(210)
    ]
    threshold = float(min(model.score_samples(baseline))) - 0.025
    # Pré-carrega o modelo do PI III na subida se disponível.
    load_pi3_model()
    return model, threshold


def detect_pi3(snmp_rows: list[dict[str, float]]) -> tuple[Anomaly, dict]:
    """Classifica amostras SNMP (15 features RMON/IF-MIB) com o Random Forest do PI III."""
    bundle = load_pi3_model()
    if bundle is None:
        raise RuntimeError("Modelo do PI III indisponível.")
    if not snmp_rows:
        return Anomaly(detected=False, score=0.0, points=[], source="pi3"), {
            "predicted_class": "normal",
            "class_counts": {},
            "confidence": 0.0,
            "model_metadata": bundle["metadata"],
        }

    matrix = np.asarray(
        [[float(row[col]) for col in PI3_FEATURES] for row in snmp_rows],
        dtype=np.float64,
    )
    scaled = bundle["scaler"].transform(matrix)
    preds = bundle["model"].predict(scaled)
    probas = bundle["model"].predict_proba(scaled)
    labels = bundle["encoder"].inverse_transform(preds).tolist()
    normal_idx = int(bundle["encoder"].transform(["normal"])[0])

    # Probabilidade de não ser "normal" em cada amostra.
    anomaly_probs = 1.0 - probas[:, normal_idx]
    points = [idx for idx, label in enumerate(labels) if label != "normal"]
    anomaly_labels = [label for label in labels if label != "normal"]
    counts = dict(Counter(labels))
    dominant = Counter(anomaly_labels).most_common(1)[0][0] if anomaly_labels else "normal"
    score = float(max(anomaly_probs[points])) if points else float(max(anomaly_probs))
    score = round(min(max(score, 0.0), 1.0), 4)

    anomaly = Anomaly(detected=bool(points), score=score, points=points, source="pi3")
    details = {
        "predicted_class": dominant,
        "predicted_description": PI3_CLASS_LABELS.get(dominant, dominant),
        "class_counts": counts,
        "confidence": score,
        "model_metadata": bundle["metadata"],
    }
    return anomaly, details


def detect_detailed(
    metrics: list[Metric],
    *,
    snmp_rows: list[dict[str, float]] | None = None,
    rules_config: RuleConfig | None = None,
) -> tuple[Anomaly, dict]:
    """Executa detecção híbrida (PI III ou IsolationForest + regras preventivas) com detalhes."""
    details: dict = {"predicted_class": None, "rule_alerts": []}

    if snmp_rows and load_pi3_model() is not None:
        anomaly, pi3_details = detect_pi3(snmp_rows)
        details.update(pi3_details)
    elif not metrics:
        anomaly = Anomaly(detected=False, score=0.0, points=[], source="fallback")
    else:
        model, threshold = initialize_detector()
        scores = model.score_samples(_features(metrics))
        points = [index for index, score in enumerate(scores) if score < threshold]
        anomaly = Anomaly(
            detected=bool(points),
            score=round(float(-min(scores)), 4),
            points=points,
            source="fallback",
        )

    rule_alerts = evaluate_custom_rules(metrics, rules_config)
    details["rule_alerts"] = [
        {"rule_id": a.rule_id, "severity": a.severity, "message": a.message, "points": a.points}
        for a in rule_alerts
    ]
    if rule_alerts:
        merged_points = sorted(set(anomaly.points) | {p for a in rule_alerts for p in a.points})
        anomaly = Anomaly(
            detected=True,
            score=max(anomaly.score, 0.85),
            points=merged_points,
            source=anomaly.source,
        )
    return anomaly, details


def detect(
    metrics: list[Metric],
    *,
    snmp_rows: list[dict[str, float]] | None = None,
    rules_config: RuleConfig | None = None,
) -> Anomaly:
    anomaly, _ = detect_detailed(metrics, snmp_rows=snmp_rows, rules_config=rules_config)
    return anomaly
