"""Fallback IsolationForest, calibrado somente com telemetria normal fictícia."""

from functools import lru_cache
import math
import random

from sklearn.ensemble import IsolationForest

from app.models import Anomaly, Metric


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
    return model, threshold


def detect(metrics: list[Metric]) -> Anomaly:
    if not metrics:
        return Anomaly(detected=False, score=0, points=[], source="fallback")
    model, threshold = initialize_detector()
    scores = model.score_samples(_features(metrics))
    points = [index for index, score in enumerate(scores) if score < threshold]
    return Anomaly(
        detected=bool(points), score=round(float(-min(scores)), 4),
        points=points, source="fallback",
    )
