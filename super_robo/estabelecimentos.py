"""Producao por estabelecimento (CNES) do municipio: ambulatorio (SIA aprovado), internacoes (SIH), CIHA e profissionais (CNES PF).
Somente agregados por codigo CNES. Nunca nome de profissional, CPF, CNS, CNPJ, endereco, telefone ou e-mail. Nome do estabelecimento NAO vem daqui:
fica em rede_nomes_cnes.json (coletor proprio, sujeito a filtro de pessoa fisica)."""
import sqlite3

TOP_PROC = 5
TOP_CBO = 8
MAX_ESTAB = 300


def _tem(con, t):
    return con.execute("SELECT 1 FROM sqlite_master WHERE name=?", (t,)).fetchone() is not None


def _comp_pf(con, c6):
    r = con.execute("SELECT MAX(competen) FROM pf WHERE codufmun=?", (c6,)).fetchone()
    return r[0] if r else None


def publico(nat_jur, esfera):
    """Gestao publica pelo CNES: natureza juridica do grupo 1 (administracao publica) ou, sem ela, esfera administrativa federal, estadual ou municipal.
    Devolve True, False ou None (sem informacao)."""
    n = str(nat_jur or "").strip()
    if n.isdigit():
        return n.zfill(4)[0] == "1"
    e = str(esfera or "").strip()
    if e in ("1", "2", "3"):
        return True
    if e == "4":
        return False
    return None


def montar(banco, cod, tab=None):
    """Devolve {'fonte', 'estabelecimentos': [{cnes, tipo_unidade, sih, sia, ciha, profissionais}]} ou {'situacao': ...}."""
    c6 = cod[:6]
    try:
        con = sqlite3.connect(banco)
    except sqlite3.Error:
        return {"situacao": "A confirmar: base SQLite nao encontrada"}
    try:
        e = {}
        regiao = None
        def ficha(c):
            return e.setdefault(c, {"cnes": c, "tipo_unidade": None, "natureza_juridica": None, "gestao_publica": None, "vinculo_sus": None, "sih": [], "sia": {"por_mes": [], "principais_procedimentos": []}, "ciha": [], "profissionais": None})
        if _tem(con, "st"):
            comp = con.execute("SELECT MAX(competen) FROM st WHERE codufmun=?", (c6,)).fetchone()[0]
            cols = {r[1] for r in con.execute("PRAGMA table_info(st)")}
            esf = "esfera_a" if "esfera_a" in cols else "NULL"
            nj = "nat_jur" if "nat_jur" in cols else "NULL"
            vs = "vinc_sus" if "vinc_sus" in cols else "NULL"
            if "regsaude" in cols:
                r = con.execute("SELECT regsaude, COUNT(*) FROM st WHERE codufmun=? AND competen=? AND regsaude IS NOT NULL AND TRIM(regsaude)<>'' GROUP BY regsaude ORDER BY COUNT(*) DESC", (c6, comp)).fetchone()
                if r:
                    cod_r = str(r[0]).strip()
                    nome_r = ""
                    t = ((tab or {}).get("tabelas") or {}).get("regiao_saude")
                    if isinstance(t, dict):
                        for k in dict.fromkeys([cod_r, cod_r.lstrip("0"), cod_r.zfill(5), cod_r.zfill(6)]):
                            if t.get(k):
                                nome_r = str(t[k]).strip(); break
                    regiao = {"codigo": cod_r, "nome": nome_r or None, "competencia": comp, "fonte": "CNES (DATASUS), campo REGSAUDE"}
            for c, t, n, ea, v in con.execute(f"SELECT DISTINCT cnes, tp_unid, {nj}, {esf}, {vs} FROM st WHERE codufmun=? AND competen=?", (c6, comp)):
                f = ficha(c)
                if str(v or "").strip() in ("0", "1"):
                    f["vinculo_sus"] = str(v).strip() == "1"
                f["tipo_unidade"] = t
                f["natureza_juridica"] = str(n).strip() if n not in (None, "") else None
                f["gestao_publica"] = publico(n, ea)
        if _tem(con, "rd"):
            for c, a, m, n, v, o, d in con.execute("SELECT cnes, ano, mes, SUM(n_linhas), SUM(val_tot), SUM(mortes), SUM(dias_perm) FROM rd WHERE munic_mov=? GROUP BY cnes, ano, mes ORDER BY cnes, ano, mes", (c6,)):
                ficha(c)["sih"].append({"competencia": f"{m}/{a}", "aih": n, "valor_total": round(v or 0, 2), "obitos": o, "dias_permanencia": d})
        if _tem(con, "pa"):
            for c, mv, q, v in con.execute("SELECT cnes, mvm, SUM(qtd_apr), SUM(val_apr) FROM pa WHERE ufmun=? GROUP BY cnes, mvm ORDER BY cnes, mvm", (c6,)):
                ficha(c)["sia"]["por_mes"].append({"mes_processamento": f"{mv[4:]}/{mv[:4]}", "quantidade_aprovada": q, "valor_aprovado": round(v or 0, 2)})
            for c, p, q, v in con.execute("SELECT cnes, proc_id, SUM(qtd_apr), SUM(val_apr) FROM pa WHERE ufmun=? GROUP BY cnes, proc_id ORDER BY cnes, SUM(val_apr) DESC", (c6,)):
                lst = ficha(c)["sia"]["principais_procedimentos"]
                if len(lst) < TOP_PROC:
                    lst.append({"procedimento": p, "quantidade_aprovada": q, "valor_aprovado": round(v or 0, 2)})
        if _tem(con, "ciha"):
            for c, a, m, n, q, d, o in con.execute("SELECT cnes, ano, mes, SUM(n_linhas), SUM(qt_proc), SUM(dias_perm), SUM(mortes) FROM ciha WHERE munic_mov=? GROUP BY cnes, ano, mes ORDER BY cnes, ano, mes", (c6,)):
                ficha(c)["ciha"].append({"competencia": f"{m}/{a}", "registros": n, "quantidade_procedimentos": q, "dias_permanencia": d, "obitos": o})
        if _tem(con, "pf"):
            comp = _comp_pf(con, c6)
            if comp:
                for c, n, a, h, o in con.execute("SELECT cnes, SUM(n_linhas), SUM(hora_amb), SUM(horahosp), SUM(horaoutr) FROM pf WHERE codufmun=? AND competen=? GROUP BY cnes", (c6, comp)):
                    ficha(c)["profissionais"] = {"competencia": comp, "vinculos": n, "horas_ambulatoriais": a, "horas_hospitalares": h, "horas_outras": o, "principais_cbo": [], "cbo_todos": []}
                for c, b, n, a, h, o in con.execute("SELECT cnes, cbo, SUM(n_linhas), SUM(hora_amb), SUM(horahosp), SUM(horaoutr) FROM pf WHERE codufmun=? AND competen=? GROUP BY cnes, cbo ORDER BY cnes, SUM(n_linhas) DESC", (c6, comp)):
                    p = ficha(c)["profissionais"]
                    if p:
                        p["cbo_todos"].append({"cbo": b, "vinculos": n})
                    if p and len(p["principais_cbo"]) < TOP_CBO:
                        p["principais_cbo"].append({"cbo": b, "vinculos": n, "horas_ambulatoriais": a, "horas_hospitalares": h, "horas_outras": o})
        if _tem(con, "er") and e:
            for c in list(e):  # ER nao tem municipio: filtra pelos CNES do municipio (por RD, SIA, CIHA, PF ou ST)
                for ano, m, n in con.execute("SELECT ano, mes, SUM(n_linhas) FROM er WHERE cnes=? GROUP BY ano, mes", (c,)):
                    comp = f"{m}/{ano}"
                    x = next((y for y in e[c]["sih"] if y["competencia"] == comp), None)
                    if x is None:
                        x = {"competencia": comp, "aih": 0, "valor_total": 0, "obitos": 0, "dias_permanencia": 0}; e[c]["sih"].append(x)
                    x["rejeitadas"] = n
        def peso(f):
            return sum(x["valor_total"] for x in f["sih"]) + sum(x["valor_aprovado"] for x in f["sia"]["por_mes"])
        lista = [f for f in e.values() if f["sih"] or f["sia"]["por_mes"] or f["ciha"] or f["profissionais"]]
        lista.sort(key=lambda f: (-peso(f), f["cnes"]))
        if not lista:
            return {"situacao": "A confirmar: sem producao ou profissionais por estabelecimento na base"}
        return {"fonte": "SIH, SIA (aprovado), CIHA e CNES PF, agregados por CNES na base local", "regiao_saude": regiao, "total": len(lista), "truncado": len(lista) > MAX_ESTAB,
                "obs": "Contagem de vinculos, nao de pessoas. Sem nome de profissional ou qualquer dado de identificacao. vinculo_sus: campo VINC_SUS do CNES (estabelecimento atende o SUS), null quando nao informado. gestao_publica: natureza juridica do grupo 1 (administracao publica) no CNES; null quando o CNES nao informa.", "estabelecimentos": lista[:MAX_ESTAB]}
    finally:
        con.close()
