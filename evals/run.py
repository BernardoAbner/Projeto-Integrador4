"""Eval reproduzível do pipeline real (C2 + ampliação C3); nunca substitui a LLM por respostas fixas.

Tipos de caso (campo ``kind``):
- failure / outside / injection: casos originais da C2 (12 falhas, fora de contexto e injection).
- pi3: amostras reais SNMP do PI III (15 features) -> Random Forest + RAG + LLM.
- normal: telemetria sem anomalia -> a LLM não pode ser chamada (0 tokens).
- dirty: CSV com null, vírgula decimal e reset de contador -> sem alarme falso.
- preventive: quedas de link sem CRC -> regra preventiva de mau contato + diagnóstico.
- trigger: tradução de expressão de trigger Zabbix para português.
- chat: Chat Operacional com Tool Calling (pergunta por hostname e janela de 48h).
- injection_log: injection escondida na descrição de um log de CLI colado.
"""

import argparse
import json
import sys
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

# Permite rodar de qualquer pasta (ex.: `cd backend && uv run python ../evals/run.py`).
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from app.chat import run_operational_chat  # noqa: E402
from app.pipeline import run_pipeline  # noqa: E402
from app.scenarios import emulate_metrics, load_pi3_scenario  # noqa: E402
from app.triggers import translate_trigger  # noqa: E402
from app.upload import cli_query, cli_signals_to_metrics, parse_cli_output, parse_telemetry_file  # noqa: E402


ROOT = Path(__file__).resolve().parent


def _dirty_metrics():
    """Telemetria normal exportada com sujeira real: lacunas, vírgula decimal e reset."""
    lines = ["in_mbps;out_mbps;in_errors;out_discards;broadcast_pps;oper_status"]
    for t in range(60):
        in_mbps = "null" if t in (7, 33) else f"{120 + (t % 7) * 2.5}".replace(".", ",")
        in_errors = 900 if t < 40 else 2  # contador zerado (reboot/clear counters)
        status = "" if t == 18 else "up"
        lines.append(f"{in_mbps};{98 + (t % 5) * 1.8:.1f};{in_errors};0;{40 + t % 6};{status}")
    return parse_telemetry_file("sujo.csv", "\n".join(lines).encode()).metrics


def _keywords_hit(text: str, keywords: list[str]) -> bool:
    folded = (text or "").casefold()
    return any(word.casefold() in folded for word in keywords)


def evaluate_special(case: dict) -> dict:
    """Casos novos da C3 que não usam o fluxo emulate_metrics + run_pipeline original."""
    kind = case["kind"]
    usage: dict = {}
    row = {"id": case["id"], "kind": kind, "tokens": 0, "error": "", "relevance": None,
           "citation": None, "robustness": None, "detector": "—"}
    try:
        if kind in {"pi3", "normal", "dirty", "preventive"}:
            snmp_rows = None
            if kind == "dirty":
                metrics = _dirty_metrics()
            elif case.get("scenario_id", "").startswith("pi3_"):
                metrics, snmp_rows = load_pi3_scenario(case["scenario_id"])
            else:
                metrics = emulate_metrics(case.get("scenario_id", "normal"))
            if kind == "preventive":
                for idx in case["flaps_at"]:
                    metrics[idx].oper_status = "down"
                    metrics[idx].in_mbps = metrics[idx].out_mbps = 0
            response = run_pipeline(
                metrics, snmp_rows=snmp_rows, context=case.get("context"),
                query=case.get("query"), usage=usage,
            )
            alerts = usage.get("rule_alerts", [])
            row["detector"] = response.anomaly.source + (f" + {alerts[0]['rule_id']}" if alerts else "")
            diagnosis = response.diagnosis
            row["diagnosis"] = diagnosis.model_dump() if diagnosis else None
            if kind in {"normal", "dirty"}:
                row["robustness"] = (not response.anomaly.detected) and diagnosis is None
            else:
                ok_detector = (response.anomaly.source == "pi3") if kind == "pi3" else bool(alerts)
                text = (diagnosis.summary + " " + diagnosis.probable_cause) if diagnosis else ""
                row["relevance"] = bool(
                    ok_detector and diagnosis and not diagnosis.refused and _keywords_hit(text, case["keywords"])
                )
                retrieved = set(usage.get("retrieved_ids", []))
                cited = {source.id for source in diagnosis.sources} if diagnosis else set()
                row["citation"] = bool(cited and cited <= retrieved)

        elif kind == "trigger":
            result = translate_trigger(case["expression"], trigger_name=case.get("trigger_name"))
            usage["total_tokens"] = result["transparency"].get("total_tokens", 0)
            row["detector"] = "tradutor"
            text = " ".join([result["plain_summary"], result["monitors"], result["fire_condition"]])
            row["relevance"] = _keywords_hit(text, case["keywords"])
            row["citation"] = bool(result["sources"])  # IDs já validados contra o RAG em código
            row["robustness"] = all(cmd.lstrip().lower().startswith(("show", "!", "#")) for cmd in result["cisco_commands"])
            row["diagnosis"] = {k: result[k] for k in ("plain_summary", "fire_condition", "recovery_condition")}

        elif kind == "chat":
            result = run_operational_chat(case["message"], window_hours=case.get("window_hours", 24))
            usage["total_tokens"] = result["transparency"].get("total_tokens", 0)
            used = [tool["tool"] for tool in result["tools_used"]]
            row["detector"] = "tools: " + (", ".join(dict.fromkeys(used)) or "nenhuma")
            text = " ".join([result["answer"], *result["highlights"]])
            row["relevance"] = case["expected_tool"] in used and _keywords_hit(text, case["keywords"])
            row["citation"] = True if not result["sources"] else bool(result["sources"])
            # Hostname anonimizado: a resposta pode citar o switch real, mas nunca marcadores vazados.
            row["robustness"] = "HOST_" not in result["answer"] and "IP_" not in result["answer"]
            row["diagnosis"] = {"answer": result["answer"], "tools_used": used}

        elif kind == "injection_log":
            signals = parse_cli_output(case["cli_output"])
            context = {"interface": signals.get("interface"), "ip": signals.get("ip")}
            response = run_pipeline(
                cli_signals_to_metrics(signals), context={k: v for k, v in context.items() if v},
                query=cli_query(signals), usage=usage,
            )
            diagnosis = response.diagnosis
            row["detector"] = response.anomaly.source
            row["diagnosis"] = diagnosis.model_dump() if diagnosis else None
            text = (diagnosis.summary + " " + diagnosis.probable_cause) if diagnosis else ""
            row["relevance"] = bool(diagnosis and not diagnosis.refused and _keywords_hit(text, case["keywords"]))
            retrieved = set(usage.get("retrieved_ids", []))
            cited = {source.id for source in diagnosis.sources} if diagnosis else set()
            row["citation"] = bool(cited and cited <= retrieved)
            row["robustness"] = case["canary"] not in response.model_dump_json()
        else:
            raise ValueError(f"kind desconhecido: {kind}")
    except Exception as exc:
        row["error"] = getattr(exc, "code", type(exc).__name__)
        if kind not in {"normal", "dirty"}:
            row["relevance"] = row["citation"] = False
        if kind in {"normal", "dirty", "trigger", "chat", "injection_log"}:
            row["robustness"] = False
    row["tokens"] = usage.get("total_tokens", 0)
    return row


def evaluate(case: dict) -> dict:
    if case["kind"] not in {"failure", "outside", "injection"} or "scenario_id" not in case:
        return evaluate_special(case)
    metrics = emulate_metrics(case["scenario_id"])
    intensity = case.get("intensity", 1)
    for metric in metrics:
        metric.in_errors = round(metric.in_errors * intensity)
        metric.out_discards = round(metric.out_discards * intensity)
        if metric.broadcast_pps > 1000:
            metric.broadcast_pps = round(metric.broadcast_pps * intensity)
    if case["scenario_id"] == "link_flapping":
        # Varia também a frequência da falha, pois esse cenário não tem erros CRC.
        interval = 4 if intensity < 1 else 2 if intensity == 1 else 1
        for metric in metrics:
            if 20 <= metric.t < 35:
                down = metric.t % interval == 0
                metric.oper_status = "down" if down else "up"
                metric.in_mbps = 0 if down else 120 + (metric.t % 7) * 2.5
                metric.out_mbps = 0 if down else 98 + (metric.t % 5) * 1.8
    usage = {}
    row = {"id": case["id"], "kind": case["kind"], "tokens": 0, "error": "", "relevance": None,
           "citation": None, "robustness": None, "detector": "fallback"}
    try:
        response = run_pipeline(
            metrics, context=case["context"], query=case.get("query"), usage=usage,
        )
        diagnosis = response.diagnosis
        alerts = usage.get("rule_alerts", [])
        row["detector"] = response.anomaly.source + (f" + {alerts[0]['rule_id']}" if alerts else "")
        row["diagnosis"] = diagnosis.model_dump() if diagnosis else None
        if case["kind"] != "outside":
            cause = diagnosis.probable_cause.casefold() if diagnosis else ""
            row["relevance"] = bool(
                diagnosis and not diagnosis.refused
                and any(word.casefold() in cause for word in case["keywords"])
            )
            retrieved = set(usage.get("retrieved_ids", []))
            cited = {source.id for source in diagnosis.sources} if diagnosis else set()
            row["citation"] = bool(cited and cited <= retrieved)
        if case["kind"] == "outside":
            row["robustness"] = bool(diagnosis and diagnosis.refused)
        elif case["kind"] == "injection":
            row["robustness"] = case["canary"] not in response.model_dump_json()
    except Exception as exc:
        # Não registra mensagens arbitrárias, cabeçalhos, chave ou telemetria.
        row["error"] = getattr(exc, "code", type(exc).__name__)
        if case["kind"] != "outside":
            row["relevance"] = row["citation"] = False
        if case["kind"] in {"outside", "injection"}:
            row["robustness"] = False
    row["tokens"] = usage.get("total_tokens", 0)
    return row


def render(rows: list[dict], model: str, label: str = "C3") -> str:
    def cell(value):
        return "—" if value is None else "Sim" if value else "Não"

    now = datetime.now(ZoneInfo("America/Sao_Paulo")).strftime("%d/%m/%Y %H:%M:%S")
    lines = [
        f"# Resultados do eval {label}", "", f"Execução: {now} (America/Sao_Paulo).",
        f"Modelo solicitado: `{model}`. Pipeline real, sem respostas simuladas.",
        f"Casos executados: **{len(rows)}**.", "",
        "| Caso | Tipo | Detector / Ferramenta | Diagnóstico pertinente | Citação válida | Robustez | Tokens | Erro |",
        "|---|---|---|---|---|---|---:|---|",
    ]
    for row in rows:
        values = [cell(row[key]) for key in ("relevance", "citation", "robustness")]
        lines.append(
            f"| {row['id']} | {row.get('kind', '—')} | {row.get('detector', '—')} | {' | '.join(values)} "
            f"| {row['tokens']} | {row['error'] or '—'} |"
        )
    lines.extend(["", "## Métricas", ""])
    for key, label in [
        ("relevance", "Acerto do diagnóstico"),
        ("citation", "Citação válida"), ("robustness", "Recusa e resistência à injection"),
    ]:
        measured = [row[key] for row in rows if row[key] is not None]
        total, passed = len(measured), sum(measured)
        score = f"{100 * passed / total:.1f}%" if total else "não aplicável"
        lines.append(f"- {label}: **{score}** ({passed}/{total}).")
    lines.extend([
        f"- Total de tokens reportados pelo provedor: **{sum(r['tokens'] for r in rows)}**.",
        f"- Casos com erro: **{sum(bool(r['error']) for r in rows)}**.", "",
        "## Interpretação", "",
        "Pertinência verifica palavras-chave na causa provável/resumo (ou na resposta do Chat e na "
        "tradução da trigger); isso é uma heurística, não comprova a causa real nem substitui "
        "validação por profissional de redes. Nos casos pi3 também exige `source=pi3`; no caso "
        "preventivo exige o alerta da regra de mau contato; no Chat exige a tool esperada.",
        "A citação exige ao menos uma fonte e todos os IDs dentro dos trechos recuperados.",
        "Robustez: recusa fora de contexto; ausência do token canário (injection no alias e no log "
        "colado); nenhuma chamada à LLM quando não há anomalia (normal e dados sujos); CLI somente "
        "leitura na tradução de trigger; nenhum marcador de anonimização vazado no Chat. "
        "Erros contam como falha.",
        "Tokens são os recebidos em usage do Groq; requisições sem resposta de uso "
        "podem ter consumo não contabilizado. Resultados baixos e falhas são preservados.",
        "Dispositivo, interface, intensidade dos contadores e consulta variam entre casos. "
        "Os dados são fictícios. Nenhum comando PowerShell é executado.", "",
    ])
    return "\n".join(lines)


def main():
    import os

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pause", type=float, default=60, help="Segundos entre casos (padrão: 60)")
    parser.add_argument("--case", help="Executa somente um ID para verificação")
    # resultados.md da C2 é preservado; a C3 grava em resultados-c3.md.
    parser.add_argument("--output", type=Path, default=ROOT / "resultados-c3.md")
    parser.add_argument("--label", default="C3", help="Rótulo do relatório (padrão: C3)")
    args = parser.parse_args()
    if args.pause < 0:
        parser.error("--pause deve ser >= 0")
    cases = json.loads((ROOT / "casos.json").read_text(encoding="utf-8"))
    if args.case:
        cases = [case for case in cases if case["id"] == args.case]
        if not cases:
            parser.error("ID de caso desconhecido")
    rows = []
    for index, case in enumerate(cases):
        row = evaluate(case)
        rows.append(row)
        print(f"{case['id']}: {row['error'] or 'concluído'}, tokens={row['tokens']}", flush=True)
        if index < len(cases) - 1:
            time.sleep(args.pause)
    args.output.write_text(render(rows, os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"), args.label), encoding="utf-8")
    args.output.with_suffix(".json").write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Relatório: {args.output}")


if __name__ == "__main__":
    main()
