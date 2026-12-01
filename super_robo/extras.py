"""Coletas de rede do super robo para as etapas 1 e 2 da trilha do gestor.

1) Instrumentos de gestao do DigiSUS (acesso publico, sem login): GET /v1.5/transparencia/downloads/list?co_fase=&sg_uf=&co_municipio_ibge=
   devolve JSON com os projetos (Plano de Saude, Pactuacao, PAS, RDQA, RAG), situacao, data da ultima ocorrencia e documentos publicados.
   Entram so tipo, ano, situacao, data e titulo e link publico dos documentos. Nenhum campo de pessoa.
2) Identificacao do municipio na Wikipedia em portugues (texto de introducao, CC BY-SA 4.0). Nao e fonte oficial: o arquivo leva a licenca,
   o link e o aviso para conferir com o IBGE. O navegador nao busca a Wikipedia (CSP), por isso o robo grava o texto.

Falha de rede nunca derruba o robo: devolve o marcador [PREENCHER: ...]. Status das fontes: Em teste ate o primeiro teste registrado."""
import json, re, time, urllib.parse, urllib.request

DIGISUS = "https://digisusgmp.saude.gov.br/v1.5/transparencia/downloads/list"
FASES_MUNICIPAIS = [("9", "2026 a 2029"), ("2", "2022 a 2025"), ("1", "2018 a 2021")]
WIKI = "https://pt.wikipedia.org/w/api.php"
UA = "PartelliRobo/1.0 (partelli.pro; contato institucional no site)"
MAX_TXT = 900


def pend(t):
    return f"[PREENCHER: {t}]"


def _get_json(url, tentativas=2, espera=2):
    ultimo = None
    for i in range(tentativas):
        try:
            rq = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(rq, timeout=40) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:  # rede, HTTP ou JSON invalido
            ultimo = e
            time.sleep(espera)
    raise RuntimeError(str(ultimo)[:160])


def _data(v):
    return str(v)[:10] if v else None


def instrumentos(cod7, uf="ES", agora=None):
    """Instrumentos de gestao do municipio por fase. cod7: codigo IBGE de 7 digitos; o DigiSUS usa o mesmo codigo."""
    fases, erros = [], []
    for cf, rot in FASES_MUNICIPAIS:
        q = urllib.parse.urlencode({"co_fase": cf, "sg_uf": uf, "co_municipio_ibge": str(cod7)[:6]})
        try:
            j = _get_json(f"{DIGISUS}?{q}")
        except RuntimeError as e:
            erros.append(f"fase {rot}: {e}")
            continue
        if not isinstance(j, dict) or "projetos" not in j:
            erros.append(f"fase {rot}: sem gestao cadastrada")
            continue
        proj = []
        for p in j.get("projetos") or []:
            docs, vistos = [], set()
            for d in p.get("documentos") or []:
                url = d.get("ds_url_download_documento")
                # guarda de privacidade do site recusa 11 ou mais digitos seguidos (ex.: nome de arquivo com data e hora): esses links ficam fora
                if isinstance(url, str) and url.startswith("https://digisusgmp.saude.gov.br/") and not re.search(r"\d{11,}", url) and url not in vistos:
                    vistos.add(url)
                    docs.append({"titulo": re.sub(r"\d{11,}", "...", d.get("no_original") or "")[:160], "link": url, "emissao": _data(d.get("dt_emissao"))})
            docs.sort(key=lambda x: bool(re.search(r"resolu|implanta|camscanner", x["titulo"], re.I)))  # documento principal antes de resolucoes e anexos
            docs = docs[:6]
            proj.append({"instrumento": ((p.get("tipo") or {}).get("ds_projeto_tipo")), "ano": p.get("nu_ano_exercicio"),
                         "situacao": ((p.get("status_ocorrencia") or {}).get("ds_projeto_status")),
                         "ultima_ocorrencia": _data(p.get("dt_ultima_ocorrencia")), "documentos": docs})
        proj.sort(key=lambda x: (str(x["instrumento"]), str(x["ano"])))
        fases.append({"fase": rot, "periodo": f"{j.get('nu_anoinicio_gestao')} a {j.get('nu_anofim_gestao')}", "projetos": proj})
    if not fases:
        return pend("instrumentos do DigiSUS nao coletados (" + "; ".join(erros)[:200] + ")")
    return {"fonte": "DigiSUS Gestor, acesso publico (transparencia/downloads)", "status_fonte": "Em teste", "coletado_em": agora,
            "fases": fases, "avisos": erros,
            "obs": "Situacao e datas como publicadas no DigiSUS. Meta so entra na plataforma com fonte e ano."}


def _limpa(txt):
    txt = re.sub(r"\s*\[\d+\]", "", txt or "")
    txt = re.sub(r"\s+", " ", txt).strip()
    if len(txt) <= MAX_TXT:
        return txt
    corte = txt[:MAX_TXT]
    i = max(corte.rfind(". "), corte.rfind(".\n"))
    return corte[:i + 1] if i > 400 else corte.rstrip() + "..."


def identificacao_wikipedia(nome, uf_nome="Espírito Santo", agora=None):
    """Introducao do artigo do municipio na Wikipedia em portugues. Escolhe o resultado cujo texto cita o estado."""
    try:
        q = urllib.parse.urlencode({"action": "query", "list": "search", "srsearch": f'"{nome}" municipio {uf_nome}', "srlimit": 5, "format": "json"})
        achados = _get_json(f"{WIKI}?{q}")["query"]["search"]
        for a in achados:
            t = a["title"]
            if nome.lower() not in t.lower():
                continue
            q2 = urllib.parse.urlencode({"action": "query", "prop": "extracts|info", "exintro": 1, "explaintext": 1, "inprop": "url", "titles": t, "format": "json", "redirects": 1})
            pg = next(iter(_get_json(f"{WIKI}?{q2}")["query"]["pages"].values()))
            ext = pg.get("extract") or ""
            if uf_nome.lower() in ext.lower() and ("municípi" in ext.lower() or "municipi" in ext.lower()):
                return {"fonte": "Wikipedia em portugues (nao oficial)", "status_fonte": "Em teste", "coletado_em": agora, "titulo": pg.get("title"),
                        "link": pg.get("fullurl"), "licenca": "CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br)",
                        "texto": _limpa(ext),
                        "aviso": "Texto da Wikipedia, de edicao aberta. Conferir com o IBGE antes de usar em documento oficial. Citar a fonte e a licenca."}
        return pend("artigo do municipio nao localizado na Wikipedia")
    except Exception as e:
        return pend("Wikipedia nao coletada (" + str(e)[:120] + ")")


INTERVALO_DIAS = 15


def recente(secao, agora, dias=INTERVALO_DIAS):
    """True se a secao ja coletada (dict com coletado_em) tem menos de `dias` dias em relacao a `agora`. Segura contra data ausente ou invalida."""
    from datetime import datetime
    try:
        c = datetime.fromisoformat(str(secao["coletado_em"])[:19])
        a = datetime.fromisoformat(str(agora)[:19])
        return isinstance(secao, dict) and 0 <= (a - c).total_seconds() < dias * 86400
    except Exception:
        return False
