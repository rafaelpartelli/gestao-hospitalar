import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "super_robo"))
import extras as X


class T(unittest.TestCase):
    def test_instrumentos_e_wikipedia(self):
        proj = {"co_fase": "9", "nu_anoinicio_gestao": "2026", "nu_anofim_gestao": "2029", "projetos": [{"tipo": {"ds_projeto_tipo": "RAG"}, "nu_ano_exercicio": "2025",
                "status_ocorrencia": {"ds_projeto_status": "Aprovado"}, "dt_ultima_ocorrencia": "2026-05-01 10:00:00",
                "documentos": [{"no_original": "RAG 2025.pdf", "ds_url_download_documento": "https://digisusgmp.saude.gov.br/storage/x.pdf", "dt_emissao": "2026-05-01 10:00:00"},
                               {"no_original": "ruim", "ds_url_download_documento": "http://outro.site/x.pdf"}]}]}
        wiki = {"query": {"search": [{"title": "Montanha (Espírito Santo)"}], "pages": {"1": {"title": "Montanha (Espírito Santo)", "fullurl": "https://pt.wikipedia.org/wiki/M",
                "extract": "Montanha é um município brasileiro no estado do Espírito Santo. [1] Tem história."}}}}
        orig = X._get_json
        X._get_json = lambda url, *a, **k: proj if "digisus" in url else wiki
        try:
            r = X.instrumentos("3203502", "ES", "2026-12-01")
            p = r["fases"][0]["projetos"][0]
            self.assertEqual((p["instrumento"], p["ano"], p["situacao"], len(p["documentos"])), ("RAG", "2025", "Aprovado", 1))
            w = X.identificacao_wikipedia("Montanha")
            self.assertIn("CC BY-SA", w["licenca"]); self.assertNotIn("[1]", w["texto"])
        finally:
            X._get_json = orig

    def test_falha_vira_pendencia(self):
        orig = X._get_json
        def boom(*a, **k): raise RuntimeError("sem rede")
        X._get_json = boom
        try:
            self.assertTrue(X.instrumentos("3203502").startswith("[PREENCHER"))
            self.assertTrue(X.identificacao_wikipedia("Montanha").startswith("[PREENCHER"))
        finally:
            X._get_json = orig


if __name__ == "__main__":
    unittest.main()


class Intervalo(unittest.TestCase):
    def test_recente_15_dias(self):
        self.assertTrue(X.recente({"coletado_em": "2026-12-01T10:00:00"}, "2026-12-15T09:00:00"))
        self.assertFalse(X.recente({"coletado_em": "2026-12-01T10:00:00"}, "2026-12-16T10:00:01"))
        self.assertFalse(X.recente("[PREENCHER: x]", "2026-12-16T10:00:00"))
        self.assertFalse(X.recente({}, "2026-12-16T10:00:00"))
