/* Declaração de Ajuste Anual do IRPF — "réplica" das fichas do programa da Receita Federal (pedido do dono 30/12/2026).
   Só o usuário Kleydson enxerga (dados pessoais dele e da família). Duas leituras:
   • Ano-calendário 2025 (exercício 2026): regra e tabela JÁ VIGENTES — tem que bater com o programa da Receita (conferido: restituir R$ 112,44).
   • Ano-calendário 2026 (exercício 2027): SIMULAÇÃO com a Lei 15.270/2025 (redução do imposto até R$ 88.200 de renda tributável, IRPF mínimo acima de R$ 600 mil, retenção de 10% sobre dividendos acima de R$ 50 mil/mês).
   Os dados ficam em S ("irpf_pessoas" e "irpf_decl_<pessoa>_<ano>"). */
(function (root) {
  const r2 = v => Math.round((Number(v) || 0) * 100) / 100;
  const cents = v => Math.round((Number(v) || 0) * 100);
  const num = v => { if (typeof v === 'number') return r2(v); const n = parseFloat(String(v == null ? '' : v).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? 0 : r2(n); };
  const fmt = v => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const ehDono = () => { try { return typeof root._ehKleydson === 'function' && !!root._ehKleydson(root.currentUser); } catch (e) { return false; } };

  // ───────── parâmetros por ano-calendário ─────────
  const T2026 = [[29145.60, 0, 0], [33919.80, .075, 2185.92], [45012.60, .15, 4729.92], [55976.16, .225, 8105.88], [Infinity, .275, 10904.76]]; // tabela mensal x 12
  const PARAMS = {
    '2025': { exercicio: 2026, oficial: true, tabela: [[28467.20, 0, 0], [33919.80, .075, 2135.04], [45012.60, .15, 4679.03], [55976.16, .225, 8054.97], [Infinity, .275, 10853.78]], dep: 2275.08, instr: 3561.50, simpPct: .20, simpTeto: 17640.00, previdCompl: .12, lei15270: false },
    '2026': { exercicio: 2027, oficial: false, tabela: T2026, dep: 2275.08, instr: 3561.50, simpPct: .20, simpTeto: 17640.00, previdCompl: .12, lei15270: true }
  };
  const imposto = (base, P) => { base = Math.max(0, base); const f = P.tabela.find(x => base <= x[0]); return r2(Math.max(0, base * f[1] - f[2])); };

  // Códigos da ficha "Pagamentos Efetuados" (os que o programa usa com mais frequência)
  const COD_PAG = [['01', '01 - Instrução no Brasil'], ['02', '02 - Instrução no exterior'], ['09', '09 - Fonoaudiólogo (Brasil)'], ['10', '10 - Médico (Brasil)'], ['11', '11 - Dentista (Brasil)'], ['12', '12 - Psicólogo (Brasil)'], ['13', '13 - Fisioterapeuta (Brasil)'], ['14', '14 - Terapeuta ocupacional (Brasil)'], ['21', '21 - Hospital / clínica / laboratório (Brasil)'], ['22', '22 - Hospital / clínica / laboratório (exterior)'], ['26', '26 - Plano de saúde'], ['27', '27 - Prótese / aparelho ortopédico'], ['30', '30 - Pensão alimentícia judicial (residente no Brasil)'], ['31', '31 - Pensão alimentícia judicial (não residente)'], ['33', '33 - Pensão por escritura pública (Brasil)'], ['34', '34 - Pensão por escritura pública (exterior)'], ['36', '36 - Previdência complementar (limite do patrocinador)'], ['37', '37 - Previdência complementar (acima do limite)'], ['38', '38 - Livro caixa'], ['99', '99 - Outros (não dedutível)']];
  const SAUDE = ['09', '10', '11', '12', '13', '14', '21', '22', '26', '27'], PENSAO = ['30', '31', '33', '34'];
  const COD_ISENTO = [['01', '01 - Bolsa de estudo / pesquisa'], ['03', '03 - Pensão, aposentadoria por moléstia grave'], ['04', '04 - Ganho na venda de imóvel residencial (reinvestimento)'], ['09', '09 - Lucros e dividendos recebidos'], ['10', '10 - Indenização por rescisão / FGTS'], ['12', '12 - Rendimentos de caderneta de poupança, LCI, LCA'], ['20', '20 - Ganho na alienação de bem até R$ 35 mil'], ['25', '25 - Restituição do imposto de anos anteriores'], ['26', '26 - Rendimento de sócio ou titular de Simples'], ['99', '99 - Outros']];
  const COD_EXCL = [['01', '01 - 13º salário'], ['06', '06 - Rendimentos de aplicações financeiras'], ['07', '07 - Juros sobre capital próprio'], ['10', '10 - Rendimentos de FII'], ['11', '11 - Participação nos lucros ou resultados (PLR)'], ['12', '12 - Outros'], ['16', '16 - Lucros e dividendos acima do limite (retenção de 10%)']];
  const GRUPOS_BEM = [['01', '01 - Bens imóveis'], ['02', '02 - Bens móveis'], ['03', '03 - Participações societárias'], ['04', '04 - Aplicações e investimentos'], ['06', '06 - Depósitos à vista e numerário'], ['07', '07 - Fundos'], ['99', '99 - Outros bens e direitos']];

  // ───────── cálculo ─────────
  function calcular(D, ac) {
    const P = PARAMS[ac] || PARAMS['2025'];
    const sum = (l, k) => r2((l || []).reduce((a, x) => a + cents(num(x[k])), 0) / 100);
    const rPJt = (D.rendPJ || []).filter(x => x.benef !== 'dep'), rPJd = (D.rendPJ || []).filter(x => x.benef === 'dep');
    const rPFt = (D.rendPF || []).filter(x => x.benef !== 'dep'), rPFd = (D.rendPF || []).filter(x => x.benef === 'dep');
    const tribPJt = sum(rPJt, 'rend'), tribPJd = sum(rPJd, 'rend'), tribPF = sum(rPFt, 'rend') + sum(rPFd, 'rend');
    const trib = r2(tribPJt + tribPJd + tribPF);
    const prevOf = sum(D.rendPJ, 'prev') + sum(D.rendPF, 'prev');
    const pg = D.pagamentos || [];
    const nomeQuem = x => String(x.quem || 'titular');
    const instrPor = {}; pg.filter(x => ['01', '02'].includes(x.cod)).forEach(x => { instrPor[nomeQuem(x)] = r2((instrPor[nomeQuem(x)] || 0) + num(x.valor) - num(x.naoDed)); });
    const instrucao = r2(Object.keys(instrPor).reduce((a, k) => a + Math.min(instrPor[k], P.instr), 0));
    const medicas = r2(pg.filter(x => SAUDE.includes(x.cod)).reduce((a, x) => a + num(x.valor) - num(x.naoDed), 0));
    const pensao = r2(pg.filter(x => PENSAO.includes(x.cod)).reduce((a, x) => a + num(x.valor) - num(x.naoDed), 0));
    const livro = r2(pg.filter(x => x.cod === '38').reduce((a, x) => a + num(x.valor), 0));
    const pcLim = r2(pg.filter(x => x.cod === '36').reduce((a, x) => a + num(x.valor), 0)), pcExc = r2(pg.filter(x => x.cod === '37').reduce((a, x) => a + num(x.valor), 0));
    const previdCompl = r2(Math.min(pcLim + pcExc, trib * P.previdCompl));
    const dependentes = r2((D.dependentes || []).length * P.dep);
    const dedLegais = r2(prevOf + previdCompl + dependentes + instrucao + medicas + pensao + livro);
    const retTit = r2(sum(rPJt, 'irrf') + sum(rPFt, 'irrf')), retDep = r2(sum(rPJd, 'irrf') + sum(rPFd, 'irrf'));
    const pa = D.pagos || {};
    const carne = r2(num(pa.carneLeao) + num(pa.carneLeaoDep)), compl = num(pa.complementar), exterior = num(pa.exterior), l11033 = num(pa.lei11033);
    const pago = r2(retTit + retDep + compl + carne + exterior + l11033);
    // redução da Lei 15.270/2025 (ano-calendário 2026 em diante): depende da renda tributável do ano
    const reducao = (impBruto) => {
      if (!P.lei15270) return 0;
      if (trib <= 60000) return impBruto;
      if (trib <= 88200) return Math.min(impBruto, Math.max(0, r2(11743.44 - 0.133145 * trib)));
      return 0;
    };
    const monta = (base, ded) => { const bruto = imposto(base, P), red = r2(reducao(bruto)), dev = r2(Math.max(0, bruto - red)); const saldo = r2(dev - pago); return { ded: r2(ded), base: r2(base), bruto, reducao: red, devido: dev, aliq: trib > 0 ? Math.floor(dev / trib * 10000) / 100 : 0, saldo }; };
    const legal = monta(Math.max(0, trib - dedLegais), dedLegais);
    const simpDed = r2(Math.min(trib * P.simpPct, P.simpTeto));
    const simp = monta(Math.max(0, trib - simpDed), simpDed);
    const melhor = legal.devido <= simp.devido ? 'legal' : 'simplificada';
    // IRPF mínimo (a partir do ano-calendário 2026)
    const isentos = sum(D.isentos, 'valor'), exclusiva = sum(D.exclusiva, 'valor');
    const rendaTotal = r2(trib + isentos + exclusiva);
    let irpfm = null;
    if (P.lei15270 && rendaTotal > 600000) {
      const al = Math.min(0.10, (rendaTotal - 600000) / 600000 * 0.10), bruto = r2(rendaTotal * al), retDiv = sum(D.isentos, 'retido'), jaPago = r2((melhor === 'legal' ? legal : simp).devido + retDiv);
      irpfm = { aliquota: al, devidoMinimo: bruto, jaPago, retDiv, adicional: r2(Math.max(0, bruto - jaPago)) };
    }
    const bensAtual = r2((D.bens || []).reduce((a, x) => a + cents(num(x.atual)), 0) / 100), bensAnt = r2((D.bens || []).reduce((a, x) => a + cents(num(x.anterior)), 0) / 100);
    return { P, trib, tribPJt, tribPJd, tribPF, prevOf, previdCompl, dependentes, instrucao, medicas, pensao, livro, dedLegais, retTit, retDep, pago, legal, simp, melhor, rendaTotal, isentos, exclusiva, irpfm, bensAtual, bensAnt, nDep: (D.dependentes || []).length };
  }

  // ───────── dados ─────────
  const PES_PADRAO = [];
  const getPes = () => { if (ST.fixa) return [ST.fixa]; let l = S.g('irpf_pessoas'); if (!Array.isArray(l)) l = PES_PADRAO.slice(); return l; };
  const chave = (id, ac) => 'irpf_decl_' + id + '_' + ac;
  const vazio = p => ({ ident: { nome: p.nome, cpf: p.cpf, nasc: '', conjuge: 'Não', ocupacao: '', natureza: '', endereco: '', email: '' }, dependentes: [], alimentandos: [], rendPJ: [], rendPF: [], isentos: [], exclusiva: [], pagos: {}, pagamentos: [], doacoes: [], bens: [], dividas: [] });
  function carregar(id, ac) {
    let D = S.g(chave(id, ac));
    if (D && typeof D === 'object' && !Array.isArray(D)) return D;
    const p = getPes().find(x => x.id === id) || { id: id, nome: '', cpf: '' };
    if (ac === '2025') D = vazio(p);
    else { const base = S.g(chave(id, '2025')); D = JSON.parse(JSON.stringify(base && typeof base === 'object' ? base : vazio(p))); }
    S.s(chave(id, ac), D); return D;
  }

  // ───────── estado / tela ─────────
  const ST = { pes: '', ac: '2025', ficha: 'inicio', fixa: null, rootId: 'declpfRoot', semGate: false, semBarra: false };
  const FICHAS = [['inicio', 'Início'], ['ident', 'Identificação do Contribuinte'], ['dependentes', 'Dependentes'], ['alimentandos', 'Alimentandos'], ['rendPJ', 'Rend. Trib. Receb. de Pessoa Jurídica'], ['rendPF', 'Rend. Trib. Receb. de PF / Exterior'], ['isentos', 'Rendimentos Isentos e Não Tributáveis'], ['exclusiva', 'Rend. Sujeitos à Tributação Exclusiva / Definitiva'], ['pagos', 'Imposto Pago / Retido'], ['pagamentos', 'Pagamentos Efetuados'], ['doacoes', 'Doações Efetuadas'], ['bens', 'Bens e Direitos'], ['dividas', 'Dívidas e Ônus Reais'], ['resumo', 'Resumo da Declaração / Cálculo do Imposto']];
  const DEF = {
    dependentes: { cols: [['nome', 'Nome', 't'], ['cpf', 'CPF', 't'], ['nasc', 'Nascimento', 't'], ['parentesco', 'Parentesco (código)', 't']], novo: () => ({ id: uid(), nome: '', cpf: '', nasc: '', parentesco: '' }) },
    alimentandos: { cols: [['nome', 'Nome', 't'], ['cpf', 'CPF', 't'], ['nasc', 'Nascimento', 't'], ['decisao', 'Decisão judicial / escritura', 't']], novo: () => ({ id: uid(), nome: '', cpf: '', nasc: '', decisao: '' }) },
    rendPJ: { cols: [['benef', 'De quem', ['titular', 'Titular'], ['dep', 'Dependente']], ['fonte', 'Fonte pagadora', 't'], ['cnpj', 'CNPJ/CPF', 't'], ['rend', 'Rend. recebidos de PJ', 'n'], ['prev', 'Contr. prev. oficial', 'n'], ['irrf', 'Imposto retido', 'n'], ['decimo', '13º salário', 'n'], ['irrf13', 'IRRF s/ 13º', 'n']], total: ['rend', 'prev', 'irrf', 'decimo', 'irrf13'], novo: () => ({ id: uid(), benef: 'titular', fonte: '', cnpj: '', rend: 0, prev: 0, irrf: 0, decimo: 0, irrf13: 0 }) },
    rendPF: { cols: [['benef', 'De quem', ['titular', 'Titular'], ['dep', 'Dependente']], ['fonte', 'Nome / origem', 't'], ['cnpj', 'CPF/CNPJ', 't'], ['rend', 'Rendimento', 'n'], ['prev', 'Contr. prev. / livro caixa', 'n'], ['irrf', 'Imposto pago (carnê-leão)', 'n']], total: ['rend', 'prev', 'irrf'], novo: () => ({ id: uid(), benef: 'titular', fonte: '', cnpj: '', rend: 0, prev: 0, irrf: 0 }) },
    isentos: { cols: [['cod', 'Tipo', COD_ISENTO], ['benef', 'Beneficiário', ['titular', 'Titular'], ['dep', 'Dependente']], ['fonte', 'Fonte pagadora', 't'], ['cnpj', 'CNPJ/CPF', 't'], ['desc', 'Descrição', 't'], ['valor', 'Valor', 'n'], ['retido', 'IR retido s/ dividendos (10%)', 'n']], total: ['valor', 'retido'], novo: () => ({ id: uid(), cod: '99', benef: 'titular', fonte: '', cnpj: '', desc: '', valor: 0, retido: 0 }) },
    exclusiva: { cols: [['cod', 'Tipo', COD_EXCL], ['benef', 'Beneficiário', ['titular', 'Titular'], ['dep', 'Dependente']], ['fonte', 'Fonte pagadora', 't'], ['cnpj', 'CNPJ', 't'], ['valor', 'Valor', 'n'], ['desc', 'Observação', 't']], total: ['valor'], novo: () => ({ id: uid(), cod: '06', benef: 'titular', fonte: '', cnpj: '', valor: 0, desc: '' }) },
    pagamentos: { cols: [['cod', 'Código', COD_PAG], ['nome', 'Nome do beneficiário', 't'], ['doc', 'CPF/CNPJ', 't'], ['quem', 'Pago por (titular / dependente / alimentando)', 't'], ['valor', 'Valor pago', 'n'], ['naoDed', 'Parc. não dedutível', 'n'], ['desc', 'Descrição', 't']], total: ['valor', 'naoDed'], novo: () => ({ id: uid(), cod: '10', nome: '', doc: '', quem: 'titular', valor: 0, naoDed: 0, desc: '' }) },
    doacoes: { cols: [['nome', 'Beneficiário', 't'], ['doc', 'CNPJ', 't'], ['valor', 'Valor', 'n']], total: ['valor'], novo: () => ({ id: uid(), nome: '', doc: '', valor: 0 }) },
    bens: { cols: [['grupo', 'Grupo', GRUPOS_BEM], ['cod', 'Código', 't'], ['disc', 'Discriminação', 't'], ['cnpj', 'CNPJ/CPF', 't'], ['anterior', 'Situação 31/12 do ano anterior', 'n'], ['atual', 'Situação 31/12', 'n']], total: ['anterior', 'atual'], novo: () => ({ id: uid(), grupo: '04', cod: '', disc: '', cnpj: '', anterior: 0, atual: 0 }) },
    dividas: { cols: [['cod', 'Código', 't'], ['disc', 'Discriminação', 't'], ['anterior', 'Situação 31/12 do ano anterior', 'n'], ['atual', 'Situação 31/12', 'n']], total: ['anterior', 'atual'], novo: () => ({ id: uid(), cod: '', disc: '', anterior: 0, atual: 0 }) }
  };

  const D_ = () => carregar(ST.pes, ST.ac), grava = D => S.s(chave(ST.pes, ST.ac), D);
  const inp = (val, onch, tipo, w) => '<input class="si" ' + (tipo === 'n' ? 'style="text-align:right;width:' + (w || 100) + 'px" value="' + esc(fmt(num(val))) + '"' : 'style="width:100%;min-width:' + (w || 110) + 'px" value="' + esc(val) + '"') + ' onchange="' + onch + '">';
  const selH = (val, onch, opts) => '<select class="si" onchange="' + onch + '">' + opts.map(o => { const v = Array.isArray(o) ? o[0] : o, t = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(v) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>';
  const caixa = (t, v, cor, sub) => '<div style="background:transparent;border:1px solid var(--border,#cbd5e1);border-radius:10px;padding:10px 14px;min-width:190px"><div style="font-size:11px;color:var(--slate);text-transform:uppercase;letter-spacing:.04em">' + t + '</div><div style="font-size:20px;font-weight:700;' + (cor ? 'color:' + cor : '') + '">' + v + '</div>' + (sub ? '<div style="font-size:11px;color:var(--slate)">' + sub + '</div>' : '') + '</div>';
  const R = v => 'R$ ' + fmt(v);

  function tabelaFicha(fid, D) {
    const df = DEF[fid], lista = D[fid] || [];
    const sub = { pagamentos: 'Informe os pagamentos dedutíveis (saúde, instrução, pensão judicial, previdência). Para dependentes e alimentandos, escreva o nome em "Pago por".', alimentandos: 'Pensão alimentícia, instrução e saúde pagas em favor de alimentandos dependem de decisão judicial, acordo homologado ou escritura pública.' }[fid] || '';
    let h = (sub ? '<div style="font-size:12px;color:var(--slate);margin-bottom:8px">' + sub + '</div>' : '') + '<div class="tw" style="overflow:auto"><table class="data" style="width:100%"><thead><tr>' + df.cols.map(c => '<th style="' + (c[2] === 'n' ? 'text-align:right' : '') + '">' + c[1] + '</th>').join('') + '<th></th></tr></thead><tbody>';
    lista.forEach((x, i) => {
      h += '<tr>' + df.cols.map(c => { const k = c[0], oc = "IrpfDecl.set('" + fid + "'," + i + ",'" + k + "',this.value)"; if (c[2] === 'n') return '<td style="text-align:right">' + inp(x[k], oc, 'n') + '</td>'; if (c[2] === 't') return '<td>' + inp(x[k], oc, 't', k === 'disc' || k === 'nome' || k === 'fonte' ? 150 : 90) + '</td>'; const opts = Array.isArray(c[2]) && Array.isArray(c[2][0]) && c[2].length > 2 ? c[2] : c.slice(2); return '<td>' + selH(x[k], oc, opts) + '</td>'; }).join('') + '<td><button class="btn bo bsm" title="Excluir esta linha" onclick="IrpfDecl.del(\'' + fid + '\',' + i + ')">✕</button></td></tr>';
    });
    if (!lista.length) h += '<tr><td colspan="' + (df.cols.length + 1) + '" style="color:var(--slate);padding:14px">Sem informações.</td></tr>';
    if (df.total && lista.length) h += '<tr style="font-weight:700">' + df.cols.map(c => df.total.includes(c[0]) ? '<td style="text-align:right">' + fmt(lista.reduce((a, x) => a + num(x[c[0]]), 0)) + '</td>' : '<td>' + (c === df.cols[0] ? 'TOTAL' : '') + '</td>').join('') + '<td></td></tr>';
    return h + '</tbody></table></div><div style="margin-top:10px"><button class="btn bp bsm" onclick="IrpfDecl.add(\'' + fid + '\')">＋ Novo</button></div>';
  }

  function fichaIdent(D) {
    const I = D.ident || {}, f = (k, rot, w) => '<label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--slate);flex:1;min-width:' + (w || 200) + 'px">' + rot + '<input class="si" value="' + esc(I[k] || '') + '" onchange="IrpfDecl.setId(\'' + k + '\',this.value)"></label>';
    return '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">' + f('nome', 'Nome', 320) + f('cpf', 'CPF', 150) + f('nasc', 'Data de nascimento', 130) + f('conjuge', 'Possui cônjuge ou companheiro(a)?', 150) + '</div><div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">' + f('natureza', 'Natureza da ocupação', 320) + f('ocupacao', 'Ocupação principal', 260) + '</div><div style="display:flex;gap:12px;flex-wrap:wrap">' + f('endereco', 'Endereço', 420) + f('email', 'E-mail', 240) + '</div>';
  }

  function fichaPagos(D, c) {
    const pa = D.pagos || {}, f = (k, rot) => '<tr><td>' + rot + '</td><td style="text-align:right">' + inp(pa[k], "IrpfDecl.setPago('" + k + "',this.value)", 'n') + '</td></tr>';
    return '<table class="data" style="max-width:640px"><tbody><tr><td>Imposto retido na fonte do titular (soma das fichas de rendimentos)</td><td style="text-align:right"><b>' + fmt(c.retTit) + '</b></td></tr><tr><td>Imposto retido na fonte dos dependentes</td><td style="text-align:right"><b>' + fmt(c.retDep) + '</b></td></tr>' + f('complementar', 'Imposto complementar') + f('carneLeao', 'Carnê-Leão do titular') + f('carneLeaoDep', 'Carnê-Leão dos dependentes') + f('exterior', 'Imposto pago no exterior') + f('lei11033', 'Imposto retido na fonte (Lei 11.033/2004)') + '<tr style="font-weight:700"><td>Total do imposto pago</td><td style="text-align:right">' + fmt(c.pago) + '</td></tr></tbody></table>';
  }

  function painelResumo(D, c, completo) {
    const linha = (rot, v, forte) => '<tr' + (forte ? ' style="font-weight:700"' : '') + '><td>' + rot + '</td><td style="text-align:right">' + fmt(v) + '</td></tr>';
    const bloco = (tit, o, ativa) => '<div style="flex:1;min-width:300px;border:1px solid ' + (ativa ? 'var(--teal,#14b8a6)' : 'var(--border,#1e293b)') + ';border-radius:10px;padding:12px"><div style="font-weight:700;margin-bottom:6px">' + tit + (ativa ? ' <span style="font-size:11px;color:var(--teal,#14b8a6)">— mais vantajosa</span>' : '') + '</div><table class="data" style="width:100%"><tbody>' + linha('Rendimentos tributáveis', c.trib) + linha('Deduções', o.ded) + linha('Base de cálculo do imposto', o.base, 1) + linha('Imposto pela tabela progressiva', o.bruto) + (c.P.lei15270 ? linha('Redução da Lei 15.270/2025', o.reducao) : '') + linha('Imposto devido', o.devido, 1) + linha('Alíquota efetiva (%)', o.aliq) + linha('Total do imposto pago', c.pago) + '<tr style="font-weight:700;font-size:15px"><td>' + (o.saldo < 0 ? 'IMPOSTO A RESTITUIR' : 'SALDO DE IMPOSTO A PAGAR') + '</td><td style="text-align:right;color:' + (o.saldo < 0 ? '#16a34a' : '#dc2626') + '">' + fmt(Math.abs(o.saldo)) + '</td></tr></tbody></table></div>';
    let h = '<div style="display:flex;gap:14px;flex-wrap:wrap">' + bloco('Declaração com deduções legais', c.legal, c.melhor === 'legal') + bloco('Declaração simplificada (desconto de 20%, limite R$ ' + fmt(c.P.simpTeto) + ')', c.simp, c.melhor === 'simplificada') + '</div>';
    if (completo) {
      h += '<div style="font-size:13px;font-weight:700;margin:16px 0 6px">Deduções legais — detalhe</div><table class="data" style="max-width:640px"><tbody>' + linha('Contribuição à previdência oficial', c.prevOf) + linha('Previdência complementar (até 12% da renda)', c.previdCompl) + linha('Dependentes (' + c.nDep + ' × ' + fmt(c.P.dep) + ')', c.dependentes) + linha('Despesas com instrução (limite ' + fmt(c.P.instr) + ' por pessoa)', c.instrucao) + linha('Despesas médicas', c.medicas) + linha('Pensão alimentícia judicial', c.pensao) + linha('Livro caixa', c.livro) + linha('TOTAL DE DEDUÇÕES', c.dedLegais, 1) + '</tbody></table>';
      h += '<div style="font-size:13px;font-weight:700;margin:16px 0 6px">Outras informações</div><table class="data" style="max-width:640px"><tbody>' + linha('Rendimentos isentos e não tributáveis', c.isentos) + linha('Rendimentos sujeitos à tributação exclusiva/definitiva', c.exclusiva) + linha('Bens e direitos em 31/12 do ano anterior', c.bensAnt) + linha('Bens e direitos em 31/12 do ano', c.bensAtual) + '</tbody></table>';
      if (c.P.lei15270) h += '<div style="margin-top:14px;font-size:12px;color:var(--slate);max-width:760px">Simulação com a Lei 15.270/2025: quem tem renda tributável anual até R$ 60.000 fica sem imposto; entre R$ 60.000 e R$ 88.200 a redução diminui até zerar; acima de R$ 88.200 vale a tabela cheia. Renda total acima de R$ 600.000 entra no IRPF mínimo (até 10%). Lucros e dividendos pagos por uma mesma empresa a uma mesma pessoa acima de R$ 50.000 no mês sofrem retenção de 10% sobre o TOTAL do mês (art. 6º-A da Lei 9.250); os dividendos continuam fora da base do IRPF normal e essa retenção é antecipação — a lei só manda abatê-la do IRPF mínimo (art. 16-A, § 5º). Para quem não chega a R$ 600.000 de renda, o texto da lei não diz se a retenção pode ser compensada no ajuste. Valores da tabela, do limite de instrução e do desconto simplificado de 2026 estão copiados de 2025 e devem ser conferidos quando a Receita publicar as regras do exercício 2027.</div>' + (c.irpfm ? '<div style="margin-top:10px;font-weight:700;color:#dc2626">IRPF mínimo: alíquota ' + fmt(c.irpfm.aliquota * 100) + '% → devido mínimo ' + R(c.irpfm.devidoMinimo) + ' · já pago (imposto devido + retenção de dividendos ' + R(c.irpfm.retDiv) + ') ' + R(c.irpfm.jaPago) + ' · adicional a pagar ' + R(c.irpfm.adicional) + '</div>' : '');
      else h += '<div style="margin-top:14px;font-size:12px;color:var(--slate)">Ano-calendário 2025 (exercício 2026): regra e tabela já vigentes — o resultado deve ser igual ao do programa da Receita Federal.</div>';
    }
    return h;
  }

  function corpo(D, c) {
    switch (ST.ficha) {
      case 'inicio': { const m = c[c.melhor]; return '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:16px">' + caixa('Rendimentos tributáveis', R(c.trib)) + caixa('Total de deduções', R(c.dedLegais), '', 'deduções legais') + caixa(m.saldo < 0 ? 'Imposto a restituir' : 'Imposto a pagar', R(Math.abs(m.saldo)), m.saldo < 0 ? '#16a34a' : '#dc2626', c.melhor === 'legal' ? 'por deduções legais' : 'pela simplificada') + caixa('Isentos e não tributáveis', R(c.isentos)) + '</div>' + painelResumo(D, c, false) + '<div style="font-size:12px;color:var(--slate);margin-top:12px">Use o menu à esquerda para abrir cada ficha, como no programa da Receita. Tudo é calculado na hora.</div>'; }
      case 'ident': return fichaIdent(D);
      case 'pagos': return fichaPagos(D, c);
      case 'resumo': return painelResumo(D, c, true);
      default: return tabelaFicha(ST.ficha, D);
    }
  }

  function render(el, opts) {
    if (opts) { ST.fixa = opts.fixa || null; ST.rootId = opts.rootId || ST.rootId; ST.semGate = !!opts.semGate; ST.semBarra = !!opts.semBarra; if (ST.fixa) ST.pes = ST.fixa.id; }
    el = el || document.getElementById(ST.rootId); if (!el) return;
    if (!ST.semGate && !ehDono()) { el.innerHTML = '<div style="padding:24px;color:var(--slate)">🔒 Esta tela é restrita: só o usuário Kleydson pode ver.</div>'; return; }
    if (!ST.fixa && typeof S.emps === 'function' && !ST.sociosOk) { ST.sociosOk = 1; try { API.puxarSocios(true); } catch (e) { console.warn(e); } }
    const pes = getPes();
    if (!pes.length) { el.innerHTML = (!ST.semBarra && root.DeclPF && root.DeclPF.barraHtml ? root.DeclPF.barraHtml('irpf') : '') + '<div class="ptitle">Declaração de Ajuste Anual — IRPF</div><div style="color:var(--slate);margin:10px 0">Nenhuma pessoa cadastrada. <button class="btn bp bsm" onclick="IrpfDecl.novaPessoa()">＋ Pessoa</button></div>'; return; }
    if (!pes.find(p => p.id === ST.pes)) ST.pes = pes[0].id;
    if (!ST.fixa && typeof S.emps === 'function') { try { const pk = ST.pes + '|' + ST.ac, agora = Date.now(); ST.sinc = ST.sinc || {}; if (!ST.sinc[pk] || agora - ST.sinc[pk] > 120000) { ST.sinc[pk] = agora; setTimeout(() => { try { const antes = JSON.stringify(S.g(chave(ST.pes, ST.ac))), t0 = Date.now(); API.puxarEmpresas(true); console.log('[IRPF] dados das empresas: ' + (Date.now() - t0) + ' ms'); if (JSON.stringify(S.g(chave(ST.pes, ST.ac))) !== antes) rr(); } catch (e) { console.warn('[IRPF]', e); } }, 30); } } catch (e) { console.warn(e); } }
    const P = PARAMS[ST.ac], D = D_(), c = calcular(D, ST.ac);
    const menu = FICHAS.map(f => '<div onclick="IrpfDecl.ficha(\'' + f[0] + '\')" style="padding:7px 10px;border-radius:7px;cursor:pointer;font-size:12.5px;' + (ST.ficha === f[0] ? 'background:var(--teal,#14b8a6);color:#04211d;font-weight:700' : '') + '">' + f[1] + '</div>').join('');
    const m = c[c.melhor];
    el.innerHTML = (!ST.semBarra && root.DeclPF && root.DeclPF.barraHtml ? root.DeclPF.barraHtml('irpf') : '')
      + '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><div class="ptitle" style="margin-bottom:0">Declaração de Ajuste Anual — IRPF ' + P.exercicio + '</div>'
      + (ST.fixa ? '<b>' + esc(ST.fixa.nome) + '</b>' : '<select class="si" style="width:auto" onchange="IrpfDecl.pessoa(this.value)">' + pes.map(p => '<option value="' + p.id + '"' + (p.id === ST.pes ? ' selected' : '') + '>' + esc(p.nome) + '</option>').join('') + '</select><button class="btn bo bsm" onclick="IrpfDecl.novaPessoa()">＋ Pessoa</button>')
      + '<select class="si" style="width:auto" onchange="IrpfDecl.ano(this.value)"><option value="2025"' + (ST.ac === '2025' ? ' selected' : '') + '>Ano-calendário 2025 · exercício 2026 (oficial)</option><option value="2026"' + (ST.ac === '2026' ? ' selected' : '') + '>Ano-calendário 2026 · exercício 2027 (simulação — nova lei)</option></select>'
      + '<button class="btn bo bsm" onclick="IrpfDecl.importar()" title="Carrega os dados desta declaração de um arquivo .json">Importar dados</button><button class="btn bo bsm" onclick="IrpfDecl.exportar()" title="Baixa uma cópia dos dados desta declaração">Exportar</button>'
      + '<button class="btn bo bsm" onclick="IrpfDecl.pdf()" title="Gera o PDF desta declaração no modelo da Receita">PDF</button>'
      + (ST.ac === '2026' ? '<button class="btn bo bsm" onclick="IrpfDecl.copiar2025()" title="Substitui os dados de 2026 pelos de 2025 para você refazer a simulação">Copiar dados de 2025</button>' : '') + '</div>'
      + '<div style="display:grid;grid-template-columns:260px 1fr;gap:16px;align-items:start"><div style="border:1px solid var(--border,#1e293b);border-radius:10px;padding:8px;position:sticky;top:8px"><div style="font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--slate);padding:4px 10px">Fichas da Declaração</div>' + menu
      + '<div style="border-top:1px solid var(--border,#1e293b);margin-top:8px;padding:10px"><div style="font-size:11px;color:var(--slate)">Opção pela tributação</div><div style="font-size:12px;margin:3px 0">' + (c.melhor === 'legal' ? 'Por deduções legais' : 'Simplificada') + '</div><div style="font-size:11px;color:var(--slate)">' + (m.saldo < 0 ? 'Imposto a restituir' : 'Imposto a pagar') + '</div><div style="font-size:17px;font-weight:700;color:' + (m.saldo < 0 ? '#16a34a' : '#dc2626') + '">' + R(Math.abs(m.saldo)) + '</div><div style="font-size:11px;color:var(--slate)">Alíquota efetiva: ' + fmt(m.aliq) + '%</div></div></div>'
      + '<div style="min-width:0"><div style="font-size:15px;font-weight:700;margin-bottom:10px">' + esc((FICHAS.find(f => f[0] === ST.ficha) || [])[1]) + '</div>' + corpo(D, c) + '</div></div>';
  }

  const rr = () => render();
  const API = {
    render, abrir: () => rr(), calcular, PARAMS,
    puxarSocios: (calado) => {
      const dig = v => String(v || '').replace(/\D/g, ''), nm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const l = getPes().slice(), tem = {}; l.forEach(p => { if (dig(p.cpf)) tem[dig(p.cpf)] = 1; tem['n' + nm(p.nome)] = 1; });
      let novos = 0; (S.emps() || []).forEach(e => { let soc = []; try { soc = root.lucSocGet(e.eid) || []; } catch (x) {} soc.forEach(s => {
        const n = nm(s.nome), d = dig(s.doc); if (!n || n.indexOf('kleydson') >= 0 || n === 'maria sebastiana de brito') return;
        if ((d && tem[d]) || tem['n' + n]) return; if (d) tem[d] = 1; tem['n' + n] = 1; l.push({ id: uid(), nome: s.nome, cpf: s.doc || '' }); novos++; }); });
      if (novos) S.s('irpf_pessoas', l); if (!calado) { alert(novos ? novos + ' sócio(s) das empresas adicionado(s).' : 'Nenhum sócio novo: todos já estão na lista.'); rr(); } },
    puxarEmpresas: (calado) => {
      const dig = v => String(v || '').replace(/\D/g, ''), nm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
      const p = getPes().find(x => x.id === ST.pes), D = D_(), ano = ST.ac, cpf = dig((D.ident || {}).cpf || (p && p.cpf)), nome = nm((D.ident || {}).nome || (p && p.nome));
      if (!cpf && !nome) { if (!calado) alert('Preencha o nome ou o CPF na ficha Identificação.'); return; }
      const meses = (typeof LUC_MESES !== 'undefined' && LUC_MESES) || ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
      const ach = []; (S.emps() || []).forEach(e => { let soc = []; try { soc = root.lucSocGet(e.eid) || []; } catch (x) {} soc.forEach(s => { if ((cpf && dig(s.doc) === cpf) || (!cpf && nm(s.nome) === nome)) ach.push({ e, s }); }); });
      if (!ach.length) { if (!calado) alert('Não encontrei esta pessoa como sócia em nenhuma empresa.'); return; }
      D.bens = (D.bens || []).filter(x => !x.auto); D.isentos = (D.isentos || []).filter(x => !x.auto); D.rendPJ = (D.rendPJ || []).filter(x => !x.auto); D.exclusiva = (D.exclusiva || []).filter(x => !x.auto);
      // cadastro de sócios: nascimento, endereço, e-mail e CPF (só completa o que está vazio)
      try { const rec = root.Socios && root.Socios.achar({ nome: (D.ident || {}).nome || (p && p.nome), doc: (D.ident || {}).cpf || (p && p.cpf) }); if (rec) { D.ident = D.ident || {}; if (!D.ident.nasc && rec.nascimento) D.ident.nasc = root.Socios.fmtData(rec.nascimento); if (!D.ident.endereco && rec.endereco) D.ident.endereco = [rec.endereco + (rec.numero ? ', ' + rec.numero : ''), rec.complemento, rec.bairro, (rec.cidade || '') + (rec.uf ? '/' + rec.uf : ''), rec.cep ? 'CEP ' + rec.cep : ''].filter(Boolean).join(' - '); if (!D.ident.email && rec.email) D.ident.email = rec.email; if (!D.ident.cpf && rec.doc) D.ident.cpf = rec.doc; } } catch (x) {}
      const resumo = [];
      ach.forEach(({ e, s }) => {
        const pcts = s.pct || {}, pctIni = num(s.pct_ant), muda = []; let ult = pctIni; for (let mm = 1; mm <= 12; mm++) { const k = ano + '-' + String(mm).padStart(2, '0'); if (pcts[k] != null) { const v = num(pcts[k]); if (v !== ult) { muda.push(String(mm).padStart(2, '0') + '/' + ano + ': ' + fmt(ult) + '% → ' + fmt(v) + '%'); ult = v; } } }
        const pctMes = ult;
        let div = 0, acima = 0; const porMes = [], porMesAc = []; meses.forEach(m => { try { let vm = 0; (root.lucGetMesData(e.eid, ano, m) || []).forEach(r => { if (r.sid === s.id) vm += num(r.baixas); }); if (vm <= 0) return; const mm = String(m).padStart(2, '0'); if ((PARAMS[ano] || {}).lei15270 && vm > 50000) { acima += vm; porMesAc.push(mm + ': ' + fmt(vm)); } else { div += vm; porMes.push(mm + ': ' + fmt(vm)); } } catch (x) {} });
        if ((pctIni > 0 || pctMes > 0) && !D.bens.some(x => x.grupo === '03' && x.cnpj && x.cnpj === e.cnpj)) D.bens.push({ id: uid(), auto: true, grupo: '03', cod: '02', disc: (pctMes > 0 ? 'Participação de ' + fmt(pctMes) + '% em 31/12/' + ano : 'Sem participação em 31/12/' + ano) + ' (início do ano: ' + fmt(pctIni) + '%) no capital de ' + e.nome + (muda.length ? ' — alterações: ' + muda.join('; ') : '') + ' (informar o valor da participação no balanço)', cnpj: e.cnpj || '', anterior: 0, atual: 0 });
        if ((div + acima) > 0 && !D.isentos.some(x => x.cod === '09' && x.cnpj && x.cnpj === e.cnpj)) D.isentos.push({ id: uid(), auto: true, cod: '09', benef: 'titular', fonte: e.nome, cnpj: e.cnpj || '', desc: 'Lucros e dividendos distribuídos em ' + ano + ' (' + porMes.concat(porMesAc).sort().join('; ') + ')' + (acima > 0 ? ' — meses acima de R$ 50.000 (' + porMesAc.join('; ') + ') com retenção de 10% sobre o total do mês' : ''), valor: r2(div + acima), retido: r2(acima * 0.10) });
        let pb = 0, pi = 0, pr = 0; try { const pl = (S.g('luc_prolabore_' + ano + '_' + e.eid) || {})[s.id] || {}; meses.forEach(m => { const v = pl[String(m).padStart(2, '0')]; if (v && typeof v === 'object') { pb += num(v.b != null ? v.b : v.l); pi += num(v.i); pr += num(v.r); } else if (v != null) pb += num(v); }); } catch (x) {}
        if (pb > 0 && !D.rendPJ.some(x => x.cnpj && x.cnpj === e.cnpj)) D.rendPJ.push({ id: uid(), auto: true, benef: 'titular', fonte: e.nome, cnpj: e.cnpj || '', rend: r2(pb), prev: r2(pi), irrf: r2(pr), decimo: 0, irrf13: 0 });
        resumo.push(e.nome + ': ' + fmt(pctMes) + '% | dividendos ' + fmt(div) + ' | pro-labore ' + fmt(pb));
      });
      grava(D); if (!calado) { alert('Puxei ' + ach.length + ' empresa(s):\n' + resumo.join('\n') + '\n\nCompletei também nascimento e endereço pelo Cadastro de Sócios, quando existiam. Confira os valores: o valor da participação em Bens e Direitos você informa.'); rr(); } },
    pdf: async () => {
      try {
        if (!root.jspdf || !root.jspdf.jsPDF) { await new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'; sc.onload = ok; sc.onerror = () => no(new Error('não consegui carregar a biblioteca de PDF')); document.head.appendChild(sc); }); }
        const D = D_(), ac = ST.ac, c = calcular(D, ac), P = c.P, I = D.ident || {};
        let selo = null; try { const r = await fetch('jjr-timbre.png?v=3'); if (r.ok) { const b = await r.blob(); selo = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(b); }); } } catch (e) {}
        const doc = new root.jspdf.jsPDF({ unit: 'mm', format: 'a4' }), L = 12, RX = 198, F = v => fmt(v), TOP = 35;
        const nome = String(I.nome || '').toUpperCase(), cpf = I.cpf || '', marca = ac === '2026' ? 'SIMULAÇÃO' : 'CONFERÊNCIA JJR';
        let y = TOP;
        const cab = () => {
          doc.setTextColor(232); doc.setFont('helvetica', 'bold'); doc.setFontSize(54); doc.text(marca, 105, 175, { angle: 55, align: 'center' });
          if (selo) { try { const ip = doc.getImageProperties(selo), h = 12, w = h * ip.width / ip.height; doc.addImage(selo, 'PNG', L, 2.5, w, h); } catch (e) {} }
          doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5);
          doc.text('NOME:  ' + nome, L, 21); doc.text('CPF:  ' + cpf, L, 26.5); doc.text('DECLARAÇÃO DE AJUSTE ANUAL', L, 32);
          doc.text('IMPOSTO SOBRE A RENDA - PESSOA FÍSICA', 105, 26.5); doc.text('EXERCÍCIO ' + P.exercicio, 105, 32); doc.text('ANO-CALENDÁRIO ' + ac, RX, 32, { align: 'right' });
          doc.setLineWidth(0.6); doc.line(L, 16.5, RX, 16.5); doc.line(L, 34, RX, 34); doc.setLineWidth(0.2); y = TOP + 8;
        };
        const nova = () => { doc.addPage(); cab(); };
        const need = h => { if (y + h > 280) nova(); };
        const sec = (t, dir) => { need(14); y += 3; doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text(t, L, y); if (dir) { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text(dir, RX, y, { align: 'right' }); } y += 1.6; doc.setLineWidth(0.4); doc.line(L, y, RX, y); doc.setLineWidth(0.2); y += 4.2; };
        const sem = () => { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text('Sem Informações', L, y); y += 5; };
        const txt = (t, x, w) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(8); const ls = doc.splitTextToSize(String(t == null ? '' : t), w); doc.text(ls, x, y); return ls.length; };
        // tabela simples: cols [{t, w, r}], rows = arrays
        const tab = (cols, rows, tot) => {
          const xs = []; let x = L; cols.forEach(cc => { xs.push(x); x += cc.w; });
          const linha = (vals, neg) => { doc.setFont('helvetica', neg ? 'bold' : 'normal'); doc.setFontSize(7.8); const ls = vals.map((v, i) => doc.splitTextToSize(String(v == null ? '' : v), cols[i].w - 2)), n = Math.max(1, ...ls.map(q => q.length)); need(n * 3.6 + 2); ls.forEach((q, i) => doc.text(q, cols[i].r ? xs[i] + cols[i].w - 1 : xs[i], y, cols[i].r ? { align: 'right' } : undefined)); y += n * 3.6 + 1.2; };
          linha(cols.map(cc => cc.t), true); doc.setLineWidth(0.15); doc.line(L, y - 3, RX, y - 3); doc.setLineWidth(0.2);
          rows.forEach(r => linha(r)); if (tot) { doc.line(L, y - 3, RX, y - 3); linha(tot, true); } y += 1;
        };
        const nomeQ = x => x.benef === 'dep' ? 'Dependente' : 'Titular';
        cab();
        // ----- identificação
        sec('IDENTIFICAÇÃO DO CONTRIBUINTE');
        const kv = (k, v, x0, off) => { need(5); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.text(k, x0 || L, y); doc.text(String(v || ''), (x0 || L) + (off || 46), y); };
        kv('Nome:', I.nome ? String(I.nome).toUpperCase() : ''); kv('CPF:', cpf, 130, 12); y += 5; kv('Data de Nascimento:', I.nasc); y += 5; kv('Possui cônjuge ou companheiro(a)?', I.conjuge || 'Não'); y += 5;
        kv('Endereço:', I.endereco); y += 5; kv('E-mail:', I.email); y += 5; kv('Natureza da Ocupação:', I.natureza); y += 5; kv('Ocupação Principal:', I.ocupacao); y += 7;
        sec('DEPENDENTES'); if (!(D.dependentes || []).length) sem(); else tab([{ t: 'NOME', w: 90 }, { t: 'CPF', w: 34 }, { t: 'NASCIMENTO', w: 30 }, { t: 'PARENTESCO', w: 32 }], D.dependentes.map(x => [x.nome, x.cpf, x.nasc, x.parentesco]));
        sec('ALIMENTANDOS'); if (!(D.alimentandos || []).length) sem(); else { need(16); const n = txt('Os pagamentos de pensão alimentícia ou de despesas com instrução ou médicas em favor dos alimentandos devem ser em razão de decisão judicial, acordo homologado judicialmente ou escritura pública a que se refere o art. 733 da Lei nº 13.105, de 16 de março de 2015 - Código de Processo Civil.', L, RX - L); y += n * 3.6 + 2; tab([{ t: 'NOME', w: 70 }, { t: 'CPF', w: 32 }, { t: 'NASCIMENTO', w: 28 }, { t: 'INFORMAÇÕES DA DECISÃO', w: 56 }], D.alimentandos.map(x => [x.nome, x.cpf, x.nasc, x.decisao])); }
        // ----- rendimentos
        const soma = (l, k) => r2((l || []).reduce((a, x) => a + cents(num(x[k])), 0) / 100);
        const pj = b => (D.rendPJ || []).filter(x => (b === 'dep') === (x.benef === 'dep')), pf = b => (D.rendPF || []).filter(x => (b === 'dep') === (x.benef === 'dep'));
        const colPJ = [{ t: 'NOME DA FONTE PAGADORA', w: 62 }, { t: 'REND. RECEBIDOS DE PES. JURÍDICA', w: 28, r: 1 }, { t: 'CONTR. PREVID. OFICIAL', w: 24, r: 1 }, { t: 'IMPOSTO RETIDO NA FONTE', w: 24, r: 1 }, { t: '13º SALÁRIO', w: 24, r: 1 }, { t: 'IRRF SOBRE 13º', w: 24, r: 1 }];
        const rowPJ = x => [x.fonte + '\nCNPJ/CPF: ' + x.cnpj, F(num(x.rend)), F(num(x.prev)), F(num(x.irrf)), F(num(x.decimo)), F(num(x.irrf13))];
        ['titular', 'dep'].forEach(b => { sec('RENDIMENTOS TRIBUTÁVEIS RECEBIDOS DE PESSOA JURÍDICA PELO' + (b === 'dep' ? 'S DEPENDENTES' : ' TITULAR'), '(Valores em Reais)'); const l = pj(b); if (!l.length) sem(); else tab(colPJ, l.map(rowPJ), ['TOTAL', F(soma(l, 'rend')), F(soma(l, 'prev')), F(soma(l, 'irrf')), F(soma(l, 'decimo')), F(soma(l, 'irrf13'))]); });
        ['titular', 'dep'].forEach(b => { sec('RENDIMENTOS TRIBUTÁVEIS RECEBIDOS DE PESSOA FÍSICA E DO EXTERIOR PELO' + (b === 'dep' ? 'S DEPENDENTES' : ' TITULAR'), '(Valores em Reais)'); const l = pf(b); if (!l.length) sem(); else tab([{ t: 'NOME / ORIGEM', w: 80 }, { t: 'CPF/CNPJ', w: 34 }, { t: 'RENDIMENTO', w: 26, r: 1 }, { t: 'PREV./LIVRO CAIXA', w: 26, r: 1 }, { t: 'IMPOSTO PAGO', w: 20, r: 1 }], l.map(x => [x.fonte, x.cnpj, F(num(x.rend)), F(num(x.prev)), F(num(x.irrf))]), ['TOTAL', '', F(soma(l, 'rend')), F(soma(l, 'prev')), F(soma(l, 'irrf'))]); });
        const nomeCod = (lista, cod) => (lista.find(o => o[0] === cod) || [cod, cod])[1];
        sec('RENDIMENTOS ISENTOS E NÃO TRIBUTÁVEIS', '(Valores em Reais)'); if (!(D.isentos || []).length) sem(); else tab([{ t: 'TIPO', w: 52 }, { t: 'BENEFICIÁRIO', w: 22 }, { t: 'FONTE PAGADORA', w: 48 }, { t: 'VALOR', w: 20, r: 1 }, { t: 'DESCRIÇÃO', w: 44 }], D.isentos.map(x => [nomeCod(COD_ISENTO, x.cod), nomeQ(x), (x.fonte || '') + (x.cnpj ? '\n' + x.cnpj : ''), F(num(x.valor)), x.desc || '']), ['TOTAL', '', '', F(soma(D.isentos, 'valor')), '']);
        sec('RENDIMENTOS SUJEITOS À TRIBUTAÇÃO EXCLUSIVA / DEFINITIVA', '(Valores em Reais)'); if (!(D.exclusiva || []).length) sem(); else tab([{ t: 'TIPO', w: 76 }, { t: 'BENEFICIÁRIO', w: 24 }, { t: 'FONTE PAGADORA', w: 64 }, { t: 'VALOR', w: 22, r: 1 }], D.exclusiva.map(x => [nomeCod(COD_EXCL, x.cod), nomeQ(x), (x.fonte || '') + (x.cnpj ? '\n' + x.cnpj : ''), F(num(x.valor))]), ['TOTAL', '', '', F(soma(D.exclusiva, 'valor'))]);
        sec('PAGAMENTOS EFETUADOS', '(Valores em Reais)'); if (!(D.pagamentos || []).length) sem(); else tab([{ t: 'CÓDIGO / BENEFICIÁRIO', w: 84 }, { t: 'CPF/CNPJ', w: 34 }, { t: 'PAGO POR', w: 30 }, { t: 'VALOR PAGO', w: 22, r: 1 }, { t: 'NÃO DEDUT.', w: 16, r: 1 }], D.pagamentos.map(x => [nomeCod(COD_PAG, x.cod) + '\n' + (x.nome || '') + (x.desc ? ' - ' + x.desc : ''), x.doc, x.quem || 'titular', F(num(x.valor)), F(num(x.naoDed))]), ['TOTAL', '', '', F(soma(D.pagamentos, 'valor')), F(soma(D.pagamentos, 'naoDed'))]);
        sec('DOAÇÕES EFETUADAS', '(Valores em Reais)'); if (!(D.doacoes || []).length) sem(); else tab([{ t: 'BENEFICIÁRIO', w: 110 }, { t: 'CNPJ', w: 46 }, { t: 'VALOR', w: 30, r: 1 }], D.doacoes.map(x => [x.nome, x.doc, F(num(x.valor))]), ['TOTAL', '', F(soma(D.doacoes, 'valor'))]);
        sec('BENS E DIREITOS', '(Valores em Reais)'); if (!(D.bens || []).length) sem(); else tab([{ t: 'GRUPO / CÓDIGO / DISCRIMINAÇÃO', w: 108 }, { t: 'CNPJ/CPF', w: 30 }, { t: 'SITUAÇÃO EM 31/12/' + (Number(ac) - 1), w: 24, r: 1 }, { t: 'SITUAÇÃO EM 31/12/' + ac, w: 24, r: 1 }], D.bens.map(x => [nomeCod(GRUPOS_BEM, x.grupo) + ' · ' + (x.cod || '') + '\n' + (x.disc || ''), x.cnpj, F(num(x.anterior)), F(num(x.atual))]), ['TOTAL', '', F(soma(D.bens, 'anterior')), F(soma(D.bens, 'atual'))]);
        sec('DÍVIDAS E ÔNUS REAIS', '(Valores em Reais)'); if (!(D.dividas || []).length) sem(); else tab([{ t: 'CÓDIGO / DISCRIMINAÇÃO', w: 126 }, { t: 'SITUAÇÃO EM 31/12/' + (Number(ac) - 1), w: 30, r: 1 }, { t: 'SITUAÇÃO EM 31/12/' + ac, w: 30, r: 1 }], D.dividas.map(x => [(x.cod || '') + ' ' + (x.disc || ''), F(num(x.anterior)), F(num(x.atual))]), ['TOTAL', F(soma(D.dividas, 'anterior')), F(soma(D.dividas, 'atual'))]);
        // ----- resumo (uma página por forma de tributação)
        const resumo = (tit, o) => {
          nova(); doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.text('RESUMO', L, y); doc.text(tit, 60, y); y += 6;
          const t1 = s => { need(8); y += 2; doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.text(s, L, y); y += 5; };
          const ln = (k, v, xv, xl, forte) => { need(5); doc.setFont('helvetica', forte ? 'bold' : 'normal'); doc.setFontSize(8); const ls = doc.splitTextToSize(k, (xv || RX) - (xl || L + 3) - 14); doc.text(ls, xl || L + 3, y); doc.text(F(v), xv || RX, y, { align: 'right' }); y += ls.length * 3.8 + 0.8; };
          t1('RENDIMENTOS TRIBUTÁVEIS'); ln('Recebidos de Pessoa Jurídica pelo titular', c.tribPJt); ln('Recebidos de Pessoa Jurídica pelos dependentes', c.tribPJd); ln('Recebidos de Pessoa Física/Exterior', c.tribPF); ln('TOTAL', c.trib, 0, 0, true);
          t1('DEDUÇÕES'); if (o === c.legal) { ln('Contribuição à previdência oficial', c.prevOf); ln('Contribuição à previdência complementar', c.previdCompl); ln('Dependentes', c.dependentes); ln('Despesas com instrução', c.instrucao); ln('Despesas médicas', c.medicas); ln('Pensão alimentícia judicial', c.pensao); ln('Livro caixa', c.livro); } else ln('Desconto simplificado (20%, limite R$ ' + F(P.simpTeto) + ')', o.ded);
          ln('TOTAL', o.ded, 0, 0, true);
          t1('IMPOSTO DEVIDO'); ln('Base de cálculo do imposto', o.base, 110); ln('Imposto pela tabela progressiva', o.bruto, 110); if (P.lei15270) ln('Redução da Lei 15.270/2025', o.reducao, 110); ln('Imposto devido', o.devido, 110, 0, true); ln('Alíquota efetiva (%)', o.aliq, 110);
          t1('IMPOSTO PAGO'); ln('Imposto retido na fonte do titular', c.retTit, 110); ln('Imposto retido na fonte dos dependentes', c.retDep, 110); ln('Carnê-Leão e demais', r2(c.pago - c.retTit - c.retDep), 110); ln('Total do imposto pago', c.pago, 110, 0, true);
          need(14); y += 3; doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(o.saldo < 0 ? 'IMPOSTO A RESTITUIR' : 'SALDO DE IMPOSTO A PAGAR', L, y); doc.text(F(Math.abs(o.saldo)), RX, y, { align: 'right' }); y += 6;
        };
        resumo('TRIBUTAÇÃO UTILIZANDO AS DEDUÇÕES LEGAIS', c.legal); resumo('TRIBUTAÇÃO UTILIZANDO O DESCONTO SIMPLIFICADO', c.simp);
        if (c.irpfm) { need(14); y += 4; doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.text('IRPF MÍNIMO (Lei 15.270/2025): alíquota ' + F(c.irpfm.aliquota * 100) + '% · devido mínimo ' + F(c.irpfm.devidoMinimo) + ' · adicional a pagar ' + F(c.irpfm.adicional), L, y); }
        // ----- marca d'água e rodapé em todas as páginas
        const n = doc.getNumberOfPages(), agora = new Date().toLocaleString('pt-BR');
        for (let i = 1; i <= n; i++) {
          doc.setPage(i); doc.setTextColor(0); doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5);
          doc.text(ac === '2026' ? 'Simulação com a Lei 15.270/2025 - sem valor fiscal' : 'Conferência JJR - não é a declaração entregue', L, 289); doc.text('Página ' + i + ' de ' + n, 105, 289, { align: 'center' }); doc.text('Gerado em ' + agora, RX, 289, { align: 'right' });
        }
        doc.save('IRPF_' + (nome || 'declaracao').replace(/[^A-Z0-9]+/g, '_').slice(0, 40) + '_AC' + ac + '.pdf');
      } catch (e) { console.error(e); alert('Não consegui gerar o PDF: ' + e.message); }
    },
    novaPessoa: () => { const n = prompt('Nome da pessoa:'); if (!n || !n.trim()) return; const l = getPes().slice(), id = uid(); l.push({ id, nome: n.trim(), cpf: '' }); S.s('irpf_pessoas', l); ST.pes = id; rr(); },
    ficha: f => { ST.ficha = f; rr(); }, pessoa: id => { ST.pes = id; rr(); }, ano: a => { ST.ac = a; rr(); },
    add: f => { const D = D_(); (D[f] = D[f] || []).push(DEF[f].novo()); grava(D); rr(); },
    del: (f, i) => { if (!confirm('Excluir esta linha?')) return; const D = D_(); D[f].splice(i, 1); grava(D); rr(); },
    set: (f, i, k, v) => { const D = D_(), col = DEF[f].cols.find(c => c[0] === k); D[f][i][k] = col && col[2] === 'n' ? num(v) : v; D[f][i].auto = false; grava(D); rr(); },
    setId: (k, v) => { const D = D_(); D.ident = D.ident || {}; D.ident[k] = v; grava(D); },
    setPago: (k, v) => { const D = D_(); D.pagos = D.pagos || {}; D.pagos[k] = num(v); grava(D); rr(); },
    importar: () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json'; i.onchange = () => { const f = i.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { try { const D = JSON.parse(r.result); if (!D || typeof D !== 'object' || !D.ident) throw new Error('arquivo inválido'); if (!confirm('Trocar os dados desta declaração (' + ST.ac + ') pelos do arquivo?')) return; S.s(chave(ST.pes, ST.ac), D); rr(); } catch (e) { alert('Não consegui ler o arquivo: ' + e.message); } }; r.readAsText(f); }; i.click(); },
    exportar: () => { const b = new Blob([JSON.stringify(D_(), null, 1)], { type: 'application/json' }), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'irpf_' + ST.pes + '_' + ST.ac + '.json'; a.click(); },
    copiar2025: () => { if (!confirm('Trocar os dados de 2026 pelos de 2025? O que você digitou em 2026 será substituído.')) return; const b = S.g(chave(ST.pes, '2025')); if (b) S.s(chave(ST.pes, '2026'), JSON.parse(JSON.stringify(b))); rr(); }
  };
  root.IrpfDecl = API;
})(typeof window !== 'undefined' ? window : globalThis);
