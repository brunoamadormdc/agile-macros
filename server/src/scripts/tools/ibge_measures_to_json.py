#!/usr/bin/env python3
"""Converte a Tabela de Medidas Referidas do IBGE (POF 2008-2009) em JSON.

Fonte: https://ftp.ibge.gov.br/Orcamentos_Familiares/Pesquisa_de_Orcamentos_Familiares_2008_2009/
       Tabela_de_Medidas_Referidas_para_os_Alimentos_Consumidos_no_Brasil/tabelamedidas_bd.zip
Uso:   pip install xlrd && python3 ibge_measures_to_json.py tabelamedidas_bd.xls ../../datasets/ibge-measures.json

Agrupa por (alimento, preparo) e guarda, para cada tipo de medida caseira, a
mediana do peso em gramas e quantas linhas a sustentam. Filtros de plausibilidade
e a escolha das medidas exibidas ficam em src/utils/ibgeMeasures.js.
"""
import collections, json, statistics, sys
import xlrd

PREP = {
    "CROZIDO(A)": "cozido", "COZIDO(A)": "cozido", "FRITO(A)": "frito", "ASSADO(A)": "assado",
    "REFOGADO(A)": "refogado", "CRU(A)": "cru", "GRELHADO(A)/BRASA/CHURRASCO": "grelhado",
    "NAO SE APLICA": "",
}
# tipo de medida do IBGE -> rótulo exibido (singular)
LABEL = {
    "UNIDADE": "unidade", "UNIDADE PEQUENA": "unidade pequena", "UNIDADE MEDIA": "unidade média",
    "UNIDADE GRANDE": "unidade grande", "FATIA": "fatia", "PEDACO": "pedaço", "RODELA": "rodela",
    "COLHER DE SOPA": "colher de sopa", "COLHER DE SOBREMESA": "colher de sobremesa",
    "COLHER DE CHA": "colher de chá", "COLHER DE CAFE": "colher de café",
    "COLHER DE ARROZ/SERVIR": "colher de servir", "CONCHA": "concha",
    "COPO AMERICANO": "copo americano", "COPO MEDIO": "copo", "COPO GRANDE": "copo grande",
    "XICARA DE CHA": "xícara de chá", "XICARA DE CAFE": "xícara de café", "PRATO RASO": "prato raso",
    "PRATO FUNDO": "prato fundo", "PRATO DE SOBREMESA": "prato de sobremesa", "BIFE": "bife",
    "FILE": "filé", "TIGELA": "tigela", "CANECA": "caneca", "LATA": "lata", "PORCAO": "porção",
    "METADE": "metade",
}


def main(src, dst):
    sheet = xlrd.open_workbook(src).sheet_by_index(0)
    groups = collections.OrderedDict()
    for r in range(sheet.nrows):
        v = [c.value for c in sheet.row(r)]
        if not (isinstance(v[0], float) and isinstance(v[8], float)):
            continue
        prep = PREP.get(v[3])
        label = LABEL.get(v[5])
        if prep is None or label is None or not 1 <= v[8] <= 1500:
            continue
        groups.setdefault((v[1], prep), collections.defaultdict(list))[label].append(v[8])
    out = {
        "_meta": {
            "source": "IBGE, Pesquisa de Orçamentos Familiares 2008-2009, Tabela de Medidas Referidas para os Alimentos Consumidos no Brasil",
            "url": "https://ftp.ibge.gov.br/Orcamentos_Familiares/Pesquisa_de_Orcamentos_Familiares_2008_2009/Tabela_de_Medidas_Referidas_para_os_Alimentos_Consumidos_no_Brasil/",
        },
        "groups": [
            {
                "food": food,
                "prep": prep,
                "measures": [
                    {"label": l, "amount": round(statistics.median(w), 1), "n": len(w)}
                    for l, w in sorted(m.items())
                ],
            }
            for (food, prep), m in groups.items()
        ],
    }
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out['groups'])} grupos (alimento + preparo)")


if __name__ == "__main__":
    main(*sys.argv[1:3])
