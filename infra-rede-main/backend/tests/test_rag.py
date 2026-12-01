import pytest

from app.rag import index, metric_query, retrieve
from app.scenarios import emulate_metrics


@pytest.mark.parametrize("scenario,expected", [
    ("link_flapping", {"cisco-physical", "rfc2863-oper-status"}),
    ("crc_errors", {"cisco-crc", "rfc3635-fcs"}),
    ("bandwidth_saturation", {"rfc2863-discards", "cisco-broadcast"}),
    ("broadcast_storm", {"cisco-broadcast", "rfc2863-broadcast"}),
])
def test_retrieval_is_relevant(scenario, expected):
    found = retrieve(metric_query(emulate_metrics(scenario)))
    assert 1 <= len(found) <= 4
    assert {source.id for source in found} & expected


def test_out_of_domain_and_score_threshold():
    assert retrieve("receita culinária bolo chocolate ovos açúcar forno") == []
    assert retrieve("Qual receita de bolo de cenoura leva farinha, açúcar e fermento?") == []
    assert retrieve("Como posso fazer uma viagem para a praia com a minha família?") == []
    assert retrieve("CRC FCS", min_score=1.1) == []
    assert len({source.id for source in index()[0]}) == len(index()[0])
