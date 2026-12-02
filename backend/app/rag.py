"""Small, local section index; no remote source fetching at runtime."""

import json
import os
from functools import lru_cache
from pathlib import Path

from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from .models import Source

MANUALS = Path(__file__).resolve().parents[1] / "data" / "manuais"
DEFAULT_MIN_SCORE = 0.12
STOP_WORDS = sorted(ENGLISH_STOP_WORDS | set("""
a ao aos aquela aquelas aquele aqueles aquilo as ate com como da das de dela delas dele
 deles depois do dos e ela elas ele eles em entre era eram essa essas esse esses esta estas
 este estes eu foi foram ha isso isto ja lhe lhes mais mas me mesmo meu meus minha minhas
 muito na nas nao nem no nos nossa nossas nosso nossos num numa o os ou para pela pelas
 pelo pelos por qual quais quando que quem se sem seu seus so sua suas tambem te tem ter
 teu teus tua tuas um uma umas uns voce voces
""".split()))


@lru_cache(maxsize=1)
def index():
    sections = []
    for path in sorted(MANUALS.glob("*.json")):
        document = json.loads(path.read_text(encoding="utf-8"))
        sections.extend(Source(doc=document["doc"], **section) for section in document["sections"])
    vectorizer = TfidfVectorizer(strip_accents="unicode", ngram_range=(1, 2), stop_words=STOP_WORDS)
    matrix = vectorizer.fit_transform([f"{s.section} {s.excerpt}" for s in sections])
    return sections, vectorizer, matrix


def retrieve_with_scores(query: str, *, min_score: float | None = None) -> list[tuple[Source, float]]:
    threshold = float(os.getenv("RAG_MIN_SCORE", DEFAULT_MIN_SCORE)) if min_score is None else min_score
    sections, vectorizer, matrix = index()
    scores = cosine_similarity(vectorizer.transform([query]), matrix)[0]
    return [
        (sections[int(i)], round(float(scores[i]), 4))
        for i in scores.argsort()[::-1][:4]
        if scores[i] >= threshold
    ]


def retrieve(query: str, *, min_score: float | None = None) -> list[Source]:
    return [source for source, _score in retrieve_with_scores(query, min_score=min_score)]


def metric_query(metrics, *, pi3_class: str | None = None) -> str:
    """Only measured signals shape retrieval; interface descriptions cannot steer it."""
    rows = [m.model_dump() if hasattr(m, "model_dump") else m for m in metrics]
    signals = []
    if any(m.get("oper_status") == "down" for m in rows):
        signals.append("queda intermitente de link flapping ifOperStatus cabo")
    if any(m.get("in_errors", 0) > 0 for m in rows):
        signals.append("erros entrada CRC FCS ifInErrors cabo duplex")
    if any(m.get("out_discards", 0) > 0 for m in rows):
        signals.append("saturação de banda congestionamento ifOutDiscards buffers")
    if any(m.get("broadcast_pps", 0) > 1000 for m in rows):
        signals.append("tempestade broadcast storm taxa broadcast buffers")
    if pi3_class and pi3_class != "normal":
        signals.append("saturação de banda sobrecarga tráfego buffers descartes interface Ethernet")
    elif not signals and any(m.get("in_mbps", 0) > 800 or m.get("out_mbps", 0) > 800 for m in rows):
        signals.append("saturação de banda congestionamento buffers tráfego")
    return " ".join(signals)
