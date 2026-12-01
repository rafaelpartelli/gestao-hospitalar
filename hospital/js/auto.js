/* Preenchimento automatico das etapas 1, 3, 4, 5, 6, 7 e 8 a partir dos JSON do robo (/dados/rede_<cod>_*.json).
   Regras: so dado oficial colhido pelo robo, com fonte e data; campo sem dado fica vazio (aparece como [PREENCHER]); nada de nome de pessoa.
   Lancamentos automaticos levam _auto e o codigo do municipio; a cada rodada os automaticos do municipio sao trocados, os manuais ficam. */
(function () {
'use strict';
const D = new URL('dados/', location.href).href;
const ROBO = 'Robô Partelli (automático)';
const get = async n => { try { const r = await fetch(D + n, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
const arr = x => Array.isArray(x) ? x : [];
const num = v => (typeof v === 'number' && isFinite(v)) ? v : '';
const dia = g => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(g || '')); return m ? m[1] : ''; };
const comp6 = c => /^\d{6}$/.test(String(c || '')) ? String(c).slice(4) + '/' + String(c).slice(0, 4) : (/^\d{2}\/\d{4}$/.test(String(c || '')) ? c : '');
const TIPO = { Hospital: ['05', '07', '62'], UBS: ['01', '02'], UPA: ['73'], CAPS: ['70'], 'Policlínica ou ambulatório': ['04', '36'], 'Vigilância em saúde': ['50', '64', '68', '76', '81'] };
const tipoUn = t => { const c = String(t || '').padStart(2, '0'); for (const k in TIPO) if (TIPO[k].indexOf(c) >= 0) return k; return 'Outro'; };
const ehNome = s => typeof s === 'string' && s && !/\d{11,}/.test(s);

function semana(se, ano) { // SE aproximada: domingo da semana epidemiologica, em MM/AAAA
  const d = new Date(Date.UTC(ano, 0, 1 + (se - 1) * 7)); return ('0' + (d.getUTCMonth() + 1)).slice(-2) + '/' + d.getUTCFullYear();
}

async function preencher(api) {
  window.PartelliAuto._api = api;
  const S = api.S(), m = S.mun;
  if (!m || !/^\d{7}$/.test(String(m.id))) { return { msg: '' }; }
  const cod = String(m.id);
  const [estab, nomes, cnes, rec, terr, prod, ident, instr] = await Promise.all([get(`rede_${cod}_estab.json`), get('rede_nomes_cnes.json'), get(`rede_${cod}_cnes.json`), get(`rede_${cod}_recursos.json`), get(`rede_${cod}_territorio.json`), get(`rede_${cod}_producao.json`), get(`rede_${cod}_ident.json`), get(`rede_${cod}_instrumentos.json`)]);
  if (!estab && !cnes && !rec && !terr && !prod && !ident && !instr) return { msg: 'Este município ainda não está na lista do robô (hoje: municípios piloto do ES). Preencha as etapas manualmente, com fonte e data.' };
  const nome = (nomes && nomes.nomes) || {};
  const coleta = dia((estab || cnes || rec || prod || {}).gerado_em) || api.hoje();
  const ctx = { fonte: '', coleta: coleta, resp: ROBO };
  const novos = {};
  const add = (k, e) => { (novos[k] = novos[k] || []).push(Object.assign({ _id: 'a' + api.uid(), _auto: cod }, e)); };
  let nUn = 0;

  // etapa 1: unidades (CNES com producao ou profissionais que atendem o SUS; nome so quando publico)
  const todosEst = arr(estab && estab.secao && estab.secao.estabelecimentos);
  const temSus = todosEst.some(e => e.vinculo_sus != null), temPub = todosEst.some(e => e.gestao_publica != null);
  const ests = temSus ? todosEst.filter(e => e.vinculo_sus === true) : (temPub ? todosEst.filter(e => e.gestao_publica === true) : todosEst); // somente estabelecimentos que atendem o SUS (VINC_SUS do CNES); sem o campo, gestao publica
  S.unidades = S.unidades.filter(u => !(u._auto === cod && !ests.some(e => e.cnes === u.cnes))); // retira unidades automaticas que nao atendem o SUS
  ests.forEach(e => {
    if (!S.unidades.some(u => u.cnes === e.cnes)) { S.unidades.push({ cnes: e.cnes, tipo: tipoUn(e.tipo_unidade), desc: ehNome(nome[e.cnes]) ? String(nome[e.cnes]).slice(0, 80) : '', _auto: cod }); nUn++; }
    else { const u = S.unidades.find(x => x.cnes === e.cnes); if (u._auto && !u.desc && ehNome(nome[e.cnes])) u.desc = String(nome[e.cnes]).slice(0, 80); }
  });

  // etapa 1: resumo do municipio (Wikipedia, texto livre CC BY-SA 4.0, nao oficial). Nao sobrescreve texto digitado pelo gestor.
  const idt = ident && ident.secao;
  if (idt && typeof idt.texto === 'string' && idt.texto && (!S.ident.resumo || S.ident._autoResumo === cod)) {
    const nota = ' (Fonte: Wikipédia, ' + String(idt.licenca || 'CC BY-SA 4.0') + ', ' + String(idt.link || '') + ', coletado em ' + (dia(idt.coletado_em) || coleta) + '. Texto não oficial: conferir com o IBGE.)';
    S.ident.resumo = (idt.texto.slice(0, Math.max(0, 1200 - nota.length)) + nota).slice(0, 1200); S.ident._autoResumo = cod;
  }

  // etapa 2: instrumentos de gestao (DigiSUS, acesso publico). Somente o que o DigiSUS publica; sem meta.
  const IN = t => { t = String(t || ''); const q = /([123])\s*[ºo°]?\s*quadrimestre/i.exec(t); const r2 = /([123])\s*[ºo°]\s*RDQA/i.exec(t) || q; if (/RDQA|quadrimestral/i.test(t)) return r2 ? 'RDQA ' + r2[1] + 'º quadrimestre' : ''; if (/relat[óo]rio anual|RAG/i.test(t)) return 'RAG (Relatório Anual de Gestão)'; if (/programa[çc][ãa]o anual|\bPAS\b/i.test(t)) return 'Programação Anual de Saúde'; if (/plano (municipal|estadual)? ?de sa[úu]de|\bPMS\b|\bPES\b/i.test(t)) return 'Plano de Saúde'; return ''; };
  const ST = t => /aprovad/i.test(String(t || '')) ? 'Aprovado pelo Conselho' : /elabora/i.test(String(t || '')) ? 'Em elaboração' : /avaliad/i.test(String(t || '')) ? 'Elaborado' : 'A verificar';
  const ins = instr && instr.secao; let nIns = 0;
  arr(ins && ins.fases).slice(0, 1).forEach(f => arr(f.projetos).forEach(p => {
    const nome2 = IN(p.instrumento); if (!nome2 || !arr(p.documentos).length) return;
    const doc = arr(p.documentos)[0];
    add('2.instr', { instrumento: nome2, periodo: /^Plano/.test(nome2) ? String(f.periodo || '') : String(p.ano || ''), status: ST(p.situacao), link: doc && /^https:\/\/digisusgmp\.saude\.gov\.br\//.test(String(doc.link)) ? doc.link : '', meta: '', metaFonte: '', metaAno: '', analise: '', resp: ROBO, fonte: 'DigiSUS (acesso público)', coleta: coleta }); nIns++;
  }));

  // etapa 1: regiao de saude (CNES, campo REGSAUDE). Nao sobrescreve texto digitado pelo gestor.
  const rg = estab && estab.secao && estab.secao.regiao_saude;
  if (rg && rg.codigo && (!S.ident.regiao || S.ident._autoReg === cod)) {
    S.ident.regiao = (rg.nome ? String(rg.nome).slice(0, 80) + ' (código CNES ' + rg.codigo + ')' : 'Código CNES ' + rg.codigo + ' (nome a confirmar na CIB do estado)');
    S.ident.regiaoFonte = 'CNES (DATASUS), campo REGSAUDE, competência ' + comp6(rg.competencia) + ', coletado em ' + coleta; S.ident._autoReg = cod;
  }

  // etapa 1: IDHM (Atlas, via IBGE Cidades), so se a API confirmar o nome do indicador
  try {
    if (!S.ident.idh) {
      const B = 'https://servicodados.ibge.gov.br/api/v1/pesquisas/37/indicadores/30255';
      const [meta, res] = await Promise.all([fetch(B).then(r => r.ok ? r.json() : null), fetch(B + '/resultados/' + cod).then(r => r.ok ? r.json() : null)]);
      const nomeInd = meta && meta[0] && meta[0].indicador, serie = res && res[0] && res[0].res && res[0].res[0] && res[0].res[0].res, anos = serie ? Object.keys(serie) : [];
      const ano = anos.sort().pop(), v = ano ? Number(String(serie[ano]).replace(',', '.')) : NaN;
      if (/IDHM|Desenvolvimento Humano/i.test(String(nomeInd || '')) && isFinite(v) && v > 0 && v <= 1) { S.ident.idh = String(v); S.ident.idhFonte = 'IDHM ' + ano + ', Atlas do Desenvolvimento Humano (PNUD, Ipea, FJP), via IBGE Cidades'; }
    }
  } catch (e) { /* IDH fica para lançamento manual */ }

  // etapa 3 e 4: por estabelecimento
  ests.forEach(e => {
    arr(e.sih).filter(x => !arr(S.dados['3.hosp']).some(m => !m._auto && m.unidade === e.cnes && m.comp === x.competencia)).forEach(x => add('3.hosp', Object.assign({ unidade: e.cnes, comp: x.competencia, env: typeof x.rejeitadas === 'number' ? (Number(x.aih) || 0) + x.rejeitadas : '', apr: num(x.aih), rej: typeof x.rejeitadas === 'number' ? x.rejeitadas : '', np: '', vapr: num(x.valor_total), vrej: '', obs: 'Aprovadas (RD) e rejeitadas (ER) do SIH; enviadas = aprovadas + rejeitadas. Não processadas e valor rejeitado: lançar (o ER não traz R$).' }, ctx, { fonte: 'SIH/SUS (DATASUS)' })));
    arr(e.sia && e.sia.por_mes).forEach(x => add('3.amb', Object.assign({ unidade: e.cnes, comp: x.mes_processamento, qtd: num(x.quantidade_aprovada), val: num(x.valor_aprovado), obs: 'Somente produção aprovada (quantidade aprovada).' }, ctx, { fonte: 'SIA/SUS (DATASUS)' })));
    arr(e.ciha).forEach(x => add('3.ciha', Object.assign({ unidade: e.cnes, comp: x.competencia, qtd: num(x.registros), obs: 'CIHA, sem valor financeiro.' }, ctx, { fonte: 'CIHA (DATASUS)' })));
    const p = e.profissionais;
    if (p) arr(arr(p.cbo_todos).length ? p.cbo_todos : p.principais_cbo).forEach(c => {
      const h = (Number(c.horas_ambulatoriais) || 0) + (Number(c.horas_hospitalares) || 0) + (Number(c.horas_outras) || 0);
      if (/^\d{6}$/.test(String(c.cbo))) add('4.prof', Object.assign({ unidade: e.cnes, comp: comp6(p.competencia), cbo: String(c.cbo), qtd: num(c.vinculos), ch: c.vinculos && h ? Math.round(h / c.vinculos * 10) / 10 : '', vinculo: '', lotacao: '', obs: 'Vínculos do CNES (não é número de pessoas). Carga horária é a média por vínculo. Vínculo e lotação: lançar.' }, ctx, { fonte: 'CNES' }));
    });
  });

  // etapa 5: emendas (Radar de Recursos)
  const em = rec && rec.secao && rec.secao.emendas;
  if (em && typeof em.proposto_rs === 'number') add('5.em', Object.assign({ ano: String(em.ano_da_proposta || ''), objeto: 'Emendas parlamentares do Radar de Recursos (' + (em.propostas || 0) + ' proposta(s)). Empenhado R$ ' + (em.empenhado_rs || 0).toLocaleString('pt-BR') + ', pago R$ ' + (em.pago_rs || 0).toLocaleString('pt-BR') + '.', valor: em.proposto_rs, status: 'A verificar', prazo: 'Não se aplica', link: /^[A-Z]{2}$/.test(String(m.uf || '')) ? 'https://partelli.pro/gestor/recursos/?uf=' + String(m.uf).toLowerCase() : '', obs: 'Valor proposto no ano. Execução financeira, não meta. Link: painel de recursos do partelli.pro (dados do FNS, Painéis InvestSUS). Prazo dispensado pelo gestor. Objeto por emenda: a fonte não informa, lançar.' }, ctx, { fonte: 'FNS / InvestSUS' }));

  // etapa 6: habilitacoes do CNES, so "Habilitado" com portaria
  const hb = cnes && cnes.secao && cnes.secao.habilitacoes;
  arr(hb && hb.itens).forEach(h => {
    const por = h.portaria ? String(h.portaria) + (h.data_portaria ? ', ' + h.data_portaria : '') : '';
    const vig = h.vigencia_inicio ? (comp6(h.vigencia_inicio) + ' a ' + (String(h.vigencia_fim) === '999999' ? 'sem data final' : comp6(h.vigencia_fim))) : '';
    add('6.prog', Object.assign({ programa: h.descricao || ('Habilitação CNES, código ' + h.codigo), situacao: por ? 'Habilitado' : 'A verificar', portaria: por, vigencia: vig, unidade: h.cnes, obs: 'Cadastro CNES (HB). Conferir a portaria no DOU.' }, ctx, { fonte: 'CNES' }));
  });

  // etapa 7: equipes (CNES EP)
  const eqs = cnes && cnes.secao && cnes.secao.equipes_cadastro;
  arr(eqs && eqs.itens).forEach(t => {
    const d = String(t.descricao || ''), tipo = /fam[ií]lia/i.test(d) ? 'eSF' : /aten[cç][aã]o prim/i.test(d) ? 'eAP' : /bucal/i.test(d) ? 'eSB' : /multi/i.test(d) ? 'eMulti' : 'Outra';
    add('7.eq', Object.assign({ unidade: '', comp: comp6(eqs.competencia), tipo: tipo, neq: num(t.equipes), cbo: '', qtd: '', ch: '', obs: 'Equipes ativas do município (CNES EP), ' + d + '. Unidade, CBO e profissionais: lançar.' }, ctx, { fonte: 'CNES' }));
  });

  // etapa 8: dengue (InfoDengue, via Sala de Gestao)
  const dg = terr && terr.secao && terr.secao.dengue;
  if (dg && Array.isArray(dg.valores) && typeof dg.se === 'number') {
    const ano = Number(String(terr.gerado_em || '').slice(0, 4)) || new Date().getFullYear(), c = semana(dg.se, ano), v = dg.valores;
    if (typeof v[3] === 'number') add('8.vig', Object.assign({ comp: c, ind: 'Dengue, casos (semana epidemiológica ' + dg.se + ')', valor: v[3], un: 'casos', obs: 'InfoDengue. Competência aproximada pela semana epidemiológica.' }, ctx, { fonte: 'InfoDengue' }));
    if (typeof v[4] === 'number') add('8.vig', Object.assign({ comp: c, ind: 'Dengue, incidência (semana epidemiológica ' + dg.se + ')', valor: v[4], un: 'incidência, unidade da fonte', obs: 'InfoDengue. Conferir a unidade na fonte.' }, ctx, { fonte: 'InfoDengue' }));
  }

  // troca os automaticos antigos do municipio pelos novos; os manuais ficam
  ['2.instr', '3.hosp', '3.amb', '3.ciha', '4.prof', '5.em', '6.prog', '7.eq', '8.vig'].forEach(k => {
    const antigos = arr(S.dados[k]).filter(e => !(e._auto === cod));
    S.dados[k] = antigos.concat(novos[k] || []);
  });
  api.save();
  const tot = Object.keys(novos).reduce((s, k) => s + novos[k].length, 0);
  return { msg: 'Preenchido automaticamente com dados do robô (' + tot + ' lançamentos e ' + nUn + ' unidades novas), com fonte e data de coleta. Campos sem dado oficial ficam como [PREENCHER]. Confira antes de emitir o relatório.' };
}

// ---- importacao de planilha (CSV) do faturamento, etapa 3 (producao hospitalar). Tudo no navegador; nada e enviado.
const MODELO = 'cnes;competencia;enviadas;aprovadas;rejeitadas;nao_processadas;valor_aprovado;valor_rejeitado;observacao\n[PREENCHER: 7 digitos];[PREENCHER: MM/AAAA];[PREENCHER];[PREENCHER];[PREENCHER];[PREENCHER];[PREENCHER: R$];[PREENCHER: R$];\n';
const semAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_');
const numBr = t => { t = String(t == null ? '' : t).trim().replace(/R\$\s*/i, '').replace(/\s/g, ''); if (!t) return NaN; if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.'); return Number(t); };
function importarCsv(txt, fonte, resp, api) {
  const S = api.S(), hoje = api.hoje();
  const lin = String(txt || '').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  if (lin.length < 2) return 'Planilha sem linhas de dados.';
  const sep = lin[0].indexOf(';') >= 0 ? ';' : ',';
  const cab = lin[0].split(sep).map(semAcento), cols = ['cnes', 'competencia', 'enviadas', 'aprovadas', 'rejeitadas', 'nao_processadas', 'valor_aprovado', 'valor_rejeitado'];
  const falta = cols.filter(c => cab.indexOf(c) < 0);
  if (falta.length) return 'Cabeçalho incompleto. Faltam as colunas: ' + falta.join(', ') + '. Baixe o modelo.';
  const ix = {}; cab.forEach((c, i) => { ix[c] = i; });
  if (lin.length > 501) return 'Limite de 500 linhas por importação.';
  const ok = [], recus = [];
  lin.slice(1).forEach((l, n) => {
    const c = l.split(sep), g = k => (ix[k] == null ? '' : String(c[ix[k]] == null ? '' : c[ix[k]]).trim()), nl = 'Linha ' + (n + 2) + ': ';
    if (/\d{11,}/.test(l)) { recus.push(nl + 'sequência longa de dígitos (possível dado pessoal).'); return; }
    if (!/^\d{7}$/.test(g('cnes'))) { recus.push(nl + 'CNES deve ter 7 dígitos.'); return; }
    if (!/^(0[1-9]|1[0-2])\/\d{4}$/.test(g('competencia'))) { recus.push(nl + 'competência deve ser MM/AAAA.'); return; }
    const v = {}; let bad = '';
    ['enviadas', 'aprovadas', 'rejeitadas', 'nao_processadas'].forEach(k => { const x = numBr(g(k)); if (!isFinite(x) || x < 0 || Math.floor(x) !== x) bad = bad || k; v[k] = x; });
    ['valor_aprovado', 'valor_rejeitado'].forEach(k => { const x = numBr(g(k)); if (!isFinite(x) || x < 0) bad = bad || k; v[k] = x; });
    if (bad) { recus.push(nl + 'valor inválido ou vazio em ' + bad + '.'); return; }
    ok.push({ _id: 'i' + api.uid(), unidade: g('cnes'), comp: g('competencia'), env: v.enviadas, apr: v.aprovadas, rej: v.rejeitadas, np: v.nao_processadas, vapr: v.valor_aprovado, vrej: v.valor_rejeitado, fonte: fonte, coleta: hoje, resp: resp, obs: ('Planilha importada pelo gestor (CSV). ' + g('observacao')).slice(0, 300) });
  });
  if (ok.length) {
    const lista = (S.dados['3.hosp'] = S.dados['3.hosp'] || []);
    ok.forEach(e => { const i = lista.findIndex(m => m.unidade === e.unidade && m.comp === e.comp); if (i >= 0) lista.splice(i, 1); lista.push(e); });
    api.save();
  }
  return (ok.length + ' linha(s) importada(s)' + (recus.length ? ', ' + recus.length + ' recusada(s): ' + recus.slice(0, 5).join(' ') + (recus.length > 5 ? ' (e mais ' + (recus.length - 5) + ')' : '') : '')).replace(/\.+$/, '') + '.';
}
function montaImport() {
  if (!window.PartelliAuto) return;
  const f = document.querySelector('form.lanc[data-k="3.hosp"]');
  if (!f || document.getElementById('pa-imp')) return;
  const mk = (t, at, tx) => { const e = document.createElement(t); Object.keys(at || {}).forEach(k => e.setAttribute(k, at[k])); if (tx != null) e.textContent = tx; return e; };
  const box = mk('details', { id: 'pa-imp', class: 'cartao' }), sm = mk('summary', null, 'Importar planilha do faturamento (CSV)');
  const p = mk('p', { class: 'instr' }, 'Para AIHs enviadas, não processadas e valor rejeitado, que o SIH público não traz. Use o relatório do seu sistema de faturamento, uma linha por CNES e competência, separado por ponto e vírgula, com as colunas do modelo. Linha com CNES e competência já lançados substitui o lançamento anterior. O arquivo é lido no navegador e não é enviado a nenhum servidor. Não inclua nome de paciente, CPF ou CNS.');
  const a = mk('a', { class: 'btn sec', download: 'modelo-producao-hospitalar.csv', href: 'data:text/csv;charset=utf-8,' + encodeURIComponent(MODELO) }, 'Baixar modelo');
  const fonteSrc = f.querySelector('select[name="fonte"]'), selF = mk('select', { id: 'pa-imp-fonte', 'aria-label': 'Fonte' });
  selF.append(mk('option', { value: '' }, 'Fonte do arquivo'));
  if (fonteSrc) Array.from(fonteSrc.options).forEach(o => { if (o.value) selF.append(mk('option', { value: o.value }, o.value)); });
  const rs = mk('input', { id: 'pa-imp-resp', maxlength: '120', placeholder: 'Responsável (função ou setor)', 'aria-label': 'Responsável (função ou setor)' });
  const fi = mk('input', { id: 'pa-imp-arq', type: 'file', accept: '.csv,text/csv,text/plain', 'aria-label': 'Arquivo CSV' });
  const bt = mk('button', { class: 'btn', type: 'button' }, 'Importar'), msg = mk('div', { id: 'pa-imp-msg', role: 'status' }, window.PartelliAuto.msgImp || '');
  bt.addEventListener('click', () => {
    const api = window.PartelliAuto._api, arq = fi.files && fi.files[0], resp = rs.value.trim();
    const m = t => { msg.textContent = t; };
    if (!api || !api.S().mun) return m('Escolha o município na etapa 1 antes de importar.');
    if (!selF.value) return m('Selecione a fonte do arquivo.');
    if (!resp || /\d{11,}|@/.test(resp)) return m('Informe o responsável pelo lançamento (função ou setor), sem nome de pessoa, e-mail ou número de documento.');
    if (!arq) return m('Selecione o arquivo CSV.');
    if (arq.size > 500000) return m('Arquivo acima de 500 KB.');
    const r = new FileReader();
    r.onload = () => { window.PartelliAuto.msgImp = importarCsv(String(r.result || ''), selF.value, resp, api); if (window.PartelliApp && window.PartelliApp.refazer) window.PartelliApp.refazer(); else m(window.PartelliAuto.msgImp); };
    r.onerror = () => m('Não foi possível ler o arquivo.');
    r.readAsText(arq, 'utf-8');
  });
  const linha = mk('div', { class: 'form' }); [selF, rs, fi].forEach(x => { const d = mk('div', { class: 'campo' }); d.append(x); linha.append(d); });
  const ac = mk('div', { class: 'acoes' }); ac.append(bt, a);
  box.append(sm, p, linha, ac, msg); f.insertAdjacentElement('beforebegin', box);
  if (window.PartelliAuto.msgImp) box.open = true;
}
new MutationObserver(montaImport).observe(document.documentElement, { childList: true, subtree: true });
window.PartelliAuto = { preencher: preencher, msg: '' };
montaImport();
})();
