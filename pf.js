/* FLUXO PF — controle de fluxo de caixa de pessoa física (contas a pagar/receber, cartões, extrato, saldo mês a mês).
   Dados no banco próprio do Fluxo PF (S.g/S.s): pf_lista... usam as MESMAS chaves do módulo antigo do KCBM (kcbm_pf_*) para facilitar levar os dados.
   Cadastros universais: tipos de gasto/receita, fornecedores e clientes, bandeiras. Nada é apagado sem confirmar. */
(function (root) {
  'use strict';
  // ───────────── utilidades ─────────────
  const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const p2 = n => String(n).padStart(2, '0');
  const cents = v => Math.round((Number(v) || 0) * 100);
  const R$ = v => 'R$ ' + (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const num = t => { let s = String(t == null ? '' : t).trim(); if (!s) return 0; const neg = /^-/.test(s); s = s.replace(/[^\d.,]/g, ''); if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.'); const x = parseFloat(s); return isNaN(x) ? 0 : (neg ? -x : x); };
  const br = d => d ? String(d).slice(8, 10) + '/' + String(d).slice(5, 7) + '/' + String(d).slice(0, 4) : '';
  const hoje = () => { const d = new Date(); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const rotMes = m => MESES[+m.slice(5, 7) - 1].replace(/^./, c => c.toUpperCase()) + ' de ' + m.slice(0, 4);
  const somaMes = (m, n) => { const y = +m.slice(0, 4), mm = +m.slice(5, 7) - 1 + n; const d = new Date(y, mm, 1); return d.getFullYear() + '-' + p2(d.getMonth() + 1); };
  const fimMes = m => { const y = +m.slice(0, 4), mm = +m.slice(5, 7); return m + '-' + p2(new Date(y, mm, 0).getDate()); };
  const ultimoDiaUtil = m => { const ult = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate(); let d = ult; while ([0, 6].includes(new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, d).getDay())) d--; return m + '-' + p2(d); };
  const diaNoMes = (m, dia) => { const ult = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate(); return m + '-' + p2(Math.min(dia, ult)); };
  const dataMaisDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const dig = s => String(s || '').replace(/\D/g, '');
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function cpfValido(c) {
    c = dig(c); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
    for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; }
    return true;
  }
  const fmtCpf = c => { c = dig(c); return c.length === 11 ? c.slice(0, 3) + '.' + c.slice(3, 6) + '.' + c.slice(6, 9) + '-' + c.slice(9) : c; };
  const S_ = () => { if (typeof S === 'undefined') throw new Error('S indisponível'); return S; }; // S é const global do site (não fica em window.S)
  const lerChave = (k, padrao) => { try { const v = S_().g(k); return (v == null) ? padrao : v; } catch (e) { return padrao; } };
  const gravarChave = (k, v) => { try { S_().s(k, v); } catch (e) { console.warn('PF: não salvou', k, e); if (root.toast) root.toast('Não consegui salvar — tente de novo.', 'err'); } };
  const lerLista = () => { const v = lerChave('kcbm_pf_lista', []); return Array.isArray(v) ? v : []; };
  const gravarLista = l => gravarChave('kcbm_pf_lista', l);
  const lerTipos = () => { const v = lerChave('kcbm_pf_tipos', []); return Array.isArray(v) ? v : []; };
  const lerPorQuem = () => { const v = lerChave('kcbm_pf_porquem', []); return Array.isArray(v) ? v : []; };
  const seloPorQuem = it => (it && it.porQuem) ? ' <span title="Por quem eu pago" style="display:inline-block;background:#fde047;color:#422006;font-size:10.5px;font-weight:700;padding:1px 8px;border-radius:99px;margin-left:4px;white-space:nowrap">' + E(it.porQuem) + '</span>' : '';
  const seloRepasse = it => (it && it.repasse) ? ' <span title="Repasse entre pessoas" style="display:inline-block;background:rgba(127,127,127,.18);color:var(--slate);font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:99px;margin-left:4px;white-space:nowrap">👥 ' + (it.repasse.lado === 'credito' ? 'quem paga: ' + E(it.repasse.paraNome || '') : 'pago por você, de ' + E(it.repasse.deNome || '')) + '</span>' : '';
  const seloTransf0 = it => (it && it.transf && it.transf.de) ? ' <span title="Transferido do cartão ' + E(it.transf.de) + (it.transf.em ? ' em ' + br(it.transf.em) : '') + '" style="display:inline-block;background:rgba(127,127,127,.18);color:var(--slate);font-size:10.5px;font-weight:600;padding:1px 7px;border-radius:99px;margin-left:4px;white-space:nowrap">⇄ veio de ' + E(it.transf.de) + '</span>' : '';
  const seloTransf = it => seloTransf0(it) + seloRepasse(it);
  const datalistPorQuem = id => { const vistos = new Set(), lista = []; lerPorQuem().concat(lerTerceiros()).forEach(t => { const n = String(t.nome || '').trim(), k = norm(n); if (n && !vistos.has(k)) { vistos.add(k); lista.push(n); } }); return '<datalist id="' + id + '">' + lista.sort((a, b) => a.localeCompare(b, 'pt-BR')).map(n => '<option value="' + E(n) + '">').join('') + '</datalist>'; }; // sugere os nomes de "Por quem pago" + os de "A quem pago / de quem recebo"
  function registrarPorQuem(nome) { nome = (nome || '').trim(); if (!nome) return; const l = lerPorQuem(); if (l.some(t => norm(t.nome) === norm(nome))) return; gravarChave('kcbm_pf_porquem', l.concat([{ id: uid(), nome }])); }
  const lerTerceiros = () => { const v = lerChave('kcbm_pf_terceiros', []); return Array.isArray(v) ? v : []; };
  const BANDEIRAS = ['Mastercard', 'Visa', 'Elo', 'American Express', 'Hipercard', 'Diners Club', 'Discover', 'Cabal', 'Sorocred', 'JCB', 'Aura'];
  const lerBandeirasProprias = () => { const v = lerChave('kcbm_pf_bandeiras', []); return Array.isArray(v) ? v : []; };
  const fechMes = () => { try { const f = S_().fechAtual(); if (/^\d{4}-\d{2}$/.test(f || '')) return f; } catch (e) {} return hoje().slice(0, 7); };
  const novoDados = () => ({ saldoIni: { mes: '', pagar: 0, receber: 0, definido: false }, cartoes: [], pagar: [], receber: [], entradas: [], gastos: [], extrato: [] });
  const lerDados = id => { const v = lerChave('kcbm_pf_' + id, null); return (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length) ? Object.assign(novoDados(), v) : novoDados(); };
  const gravarDados = (id, d) => gravarChave('kcbm_pf_' + id, d);
  // mês em que o saldo começa: o definido nos "Saldos iniciais" ou, se não definiu, o Fechamento Atual do site
  const mesInicio = d => (d.saldoIni && d.saldoIni.definido && /^\d{4}-\d{2}$/.test(d.saldoIni.mes || '')) ? d.saldoIni.mes : fechMes();
  const LIMITE_MESES = 60; // recorrências são projetadas 5 anos à frente do Fechamento Atual

  // ───────────── regras de negócio (puras, testáveis) ─────────────
  function dividir(valor, n) { // n parcelas em centavos exatos; a sobra vai na última
    n = Math.max(1, Math.floor(n) || 1); const t = cents(valor), base = Math.trunc(t / n), out = [];
    for (let i = 0; i < n; i++) out.push((i === n - 1 ? t - base * (n - 1) : base) / 100);
    return out;
  }
  // Compra até o dia de fechamento entra na fatura que fecha no mesmo mês; depois, na do mês seguinte.
  // Vence no mês do fechamento se o dia de vencimento é maior que o de fechamento; senão, no mês seguinte.
  function faturaDaCompra(dataCompra, cartao) {
    if (cartao && cartao.mesmoDia) { const v = diaNoMes(somaMes(dataCompra.slice(0, 7), 1), +dataCompra.slice(8, 10)); return { fatura: v, venc: v }; }   // cartão de loja: vence no mesmo dia, no mês seguinte
    const m = dataCompra.slice(0, 7), dia = +dataCompra.slice(8, 10), fech = +cartao.fechamento || 31, venc = +cartao.vencimento || 10;
    const mesFecha = dia <= fech ? m : somaMes(m, 1);
    const mesVenc = venc > fech ? mesFecha : somaMes(mesFecha, 1);
    return { fatura: mesFecha, venc: diaNoMes(mesVenc, venc) };
  }
  // Opções de vencimento de fatura para o cartão: do mês anterior ao automático até 8 meses depois. Ex.: 10/11/2026 (fatura de novembro).
  function opcoesFatura(cartao, data) {
    if (cartao && cartao.mesmoDia) return [['', 'Automático — vence no mesmo dia da compra, no mês seguinte']];
    if (!cartao || !(cartao.fechamento >= 1 && cartao.vencimento >= 1)) return [['', 'Cartão sem fechamento/vencimento']];
    const f0 = faturaDaCompra(data || hoje(), cartao), m0 = f0.venc.slice(0, 7), out = [['', 'Automático — pela data da compra (vence ' + br(f0.venc) + ')']];
    for (let i = -1; i <= 8; i++) { const mv = somaMes(m0, i), v = diaNoMes(mv, +cartao.vencimento), fm = (+cartao.vencimento > +cartao.fechamento) ? mv : somaMes(mv, -1); out.push([mv, br(v) + ' — fatura de ' + rotMes(fm)]); }
    return out;
  }
  function gerarParcelas(item, cartao) { // compra (única ou parcelada)
    const n = item.parcelado ? Math.max(1, Math.floor(item.n) || 1) : 1, vals = dividir(item.valor, n), out = [];
    if (item.forma === 'cartao' && cartao && cartao.mesmoDia) {
      const base = item.venc1 || faturaDaCompra(item.data, cartao).venc, dia0 = +(item.venc1 || item.data).slice(8, 10);
      for (let i = 0; i < n; i++) { const v = diaNoMes(somaMes(base.slice(0, 7), i), dia0); out.push({ n: i + 1, fatura: v, venc: v, valor: vals[i], pago: false, dataPago: null }); }
    } else if (item.forma === 'cartao' && cartao) {
      let f0 = faturaDaCompra(item.data, cartao);
      if (item.vencFat) { const mv = item.vencFat; f0 = { fatura: (+cartao.vencimento > +cartao.fechamento) ? mv : somaMes(mv, -1), venc: diaNoMes(mv, +cartao.vencimento) }; }
      for (let i = 0; i < n; i++) out.push({ n: i + 1, fatura: somaMes(f0.fatura, i), venc: diaNoMes(somaMes(f0.venc.slice(0, 7), i), +f0.venc.slice(8, 10)), valor: vals[i], pago: false, dataPago: null });
    } else {
      const v0 = item.venc1 || (item.parcelado ? dataMaisDias(item.data, 30) : item.data);
      for (let i = 0; i < n; i++) out.push({ n: i + 1, venc: diaNoMes(somaMes(v0.slice(0, 7), i), +v0.slice(8, 10)), valor: vals[i], pago: false, dataPago: null });
    }
    return out;
  }
  // Recorrência: mensal (padrão), anual ou semanal. Cria as ocorrências do início até `ateMes` (ou até o fim, se encerrada). Só ACRESCENTA o que falta.
  // Semanal projeta no máximo 2 anos à frente (para não criar centenas de linhas).
  const recRot = it => it && it.freq === 'anual' ? 'anual' : it && it.freq === 'semanal' ? 'semanal' : 'mensal';
  function estenderRecorrencia(item, cartao, ateMes) {
    if (!item.rec || !item.inicio) return false;
    item.parcelas = item.parcelas || [];
    const nova = (mes, dia) => { const p = { n: item.parcelas.reduce((a, q) => Math.max(a, q.n || 0), 0) + 1, mes, rec: true, valor: Number(item.valor) || 0, pago: false, dataPago: null };
      if (item.forma === 'cartao' && cartao) { let f = faturaDaCompra(dia, cartao); if (item.deslocFat) f = deslocarFatura({ fatura: f.fatura, venc: f.venc, dia: +String(dia).slice(8, 10) }, cartao, item.deslocFat); p.fatura = f.fatura; p.venc = f.venc; } else p.venc = dia; item.parcelas.push(p); };   // deslocFat: a cobrança foi transferida de cartão escolhendo uma fatura diferente da automática; as próximas mantêm o mesmo deslocamento
    let mudou = false;
    if (item.freq === 'semanal') {
      const ateS = ateMes < somaMes(fechMes(), 24) ? ateMes : somaMes(fechMes(), 24), lim = item.fim ? dataMaisDias(item.fim + '-01', -1) : diaNoMes(ateS, 31);
      const ult = item.parcelas.length ? item.parcelas.reduce((a, p) => ((p.dia || p.venc) > a ? (p.dia || p.venc) : a), '0000-00-00') : null;
      let d0 = ult ? dataMaisDias(ult, 7) : (item.inicioData || (item.inicio + '-' + p2(+item.diaVenc || 1)));
      for (; d0 <= lim; d0 = dataMaisDias(d0, 7)) { if ((item.puladas || []).indexOf(d0) >= 0) continue; nova(d0.slice(0, 7), d0); item.parcelas[item.parcelas.length - 1].dia = d0; mudou = true; }
      return mudou;
    }
    const passo = item.freq === 'anual' ? 12 : 1, ultimo = item.parcelas.length ? item.parcelas.reduce((a, p) => p.mes > a ? p.mes : a, '0000-00') : null;
    let m = ultimo ? somaMes(ultimo, passo) : item.inicio;
    const limite = item.fim ? somaMes(item.fim, -1) : ateMes;
    for (; m <= limite && m <= ateMes; m = somaMes(m, passo)) { if ((item.puladas || []).indexOf(m) >= 0) continue; nova(m, item.ultimoUtil ? ultimoDiaUtil(m) : diaNoMes(m, +item.diaVenc || 1)); mudou = true; }
    return mudou;
  }
  function garantirRecorrencias(d, ateMes) {
    let mudou = false;
    ['pagar', 'receber'].forEach(tp => (d[tp] || []).forEach(it => { if (it.rec) { const c = it.cartaoId ? (d.cartoes || []).find(x => x.id === it.cartaoId) : null; if (estenderRecorrencia(it, c, ateMes)) mudou = true; } }));
    return mudou;
  }
  // Alterar o valor de uma ocorrência: só ela, ou ela e as próximas ainda em aberto (e o valor padrão da recorrência).
  function alterarValorParcela(item, n, novo, paraFrente) {
    let k = 0;
    (item.parcelas || []).forEach(p => { if (p.n === n && !p.pago) { p.valor = novo; k++; } else if (paraFrente && p.n > n && !p.pago) { p.valor = novo; k++; } });
    if (paraFrente && item.rec) item.valor = novo;
    return k;
  }
  function encerrarRecorrencia(item, mes) { // tira as ocorrências em aberto a partir de `mes` e não gera mais
    item.fim = mes; const antes = (item.parcelas || []).length;
    item.parcelas = (item.parcelas || []).filter(p => p.pago || !(p.mes >= mes)); return antes - item.parcelas.length;
  }
  // ── Transferir um lançamento de cartão para outro cartão ──
  // Cada lançamento pertence a UM cartão. Por isso, passar só uma parcela/ocorrência (ou "desta em diante") separa o lançamento em dois:
  // o que muda vai para um lançamento novo no cartão de destino e o resto fica onde estava. O que já foi pago nunca é mexido.
  // Para "voltar" basta transferir de novo, escolhendo o cartão de origem a partir do mês que quiser.
  const mesesEntre = (a, b) => (+String(b).slice(0, 4) - +String(a).slice(0, 4)) * 12 + (+String(b).slice(5, 7) - +String(a).slice(5, 7));
  const cartaoPronto = c => !!c && (!!c.mesmoDia || (+c.fechamento >= 1 && +c.vencimento >= 1));
  function fatDoVenc(c, mv) { return { fatura: (+c.vencimento > +c.fechamento) ? mv : somaMes(mv, -1), venc: diaNoMes(mv, +c.vencimento) }; }   // fatura (mês do fechamento) e data de vencimento do cartão c no mês de vencimento mv
  function deslocarFatura(nat, c, k) {   // anda k meses a partir da fatura "natural" (nat = {fatura, venc, dia})
    if (!k) return { fatura: nat.fatura, venc: nat.venc, dia: nat.dia };
    if (c.mesmoDia) { const v = diaNoMes(somaMes(nat.venc.slice(0, 7), k), nat.dia || +nat.venc.slice(8, 10)); return { fatura: v, venc: v, dia: nat.dia }; }
    const f = fatDoVenc(c, somaMes(nat.venc.slice(0, 7), k)); return { fatura: f.fatura, venc: f.venc, dia: nat.dia };
  }
  function naturalNoCartao(it, q, c) {   // em que fatura do cartão c esta ocorrência cairia sozinha (pela data da compra/cobrança)
    if (it.rec) { const dia = q.dia || diaNoMes(q.mes || String(q.venc || '').slice(0, 7), +it.diaVenc || 1), f = faturaDaCompra(dia, c); return { fatura: f.fatura, venc: f.venc, dia: +String(dia).slice(8, 10) }; }
    const base = String(it.data || q.venc || hoje()).slice(0, 10), f0 = faturaDaCompra(base, c);
    return deslocarFatura({ fatura: f0.fatura, venc: f0.venc, dia: +base.slice(8, 10) }, c, Math.max(0, (+q.n || 1) - 1));
  }
  // Depois de mudar fechamento/vencimento do cartão: leva as parcelas AINDA EM ABERTO (a partir deste mês) para a fatura e o vencimento que o cartão novo manda.
  // O que já foi pago nunca é mexido; compra/transferência com vencimento escolhido à mão (vencFat/deslocFat), taxas automáticas, ajustes e contratos ficam como estão.
  function refazerFaturasDoCartao(d, c) {
    if (!cartaoPronto(c)) return 0; let k = 0; const ini = hoje().slice(0, 8) + '01';
    ['pagar', 'receber'].forEach(tp => (d[tp] || []).forEach(it => {
      if (it.forma !== 'cartao' || it.cartaoId !== c.id || it.taxaAuto || it.manual || it.ajuste || it.contratoId || it.vencFat || it.deslocFat) return;
      (it.parcelas || []).forEach(q => { if (q.pago || String(q.venc || '') < ini) return; const nt = naturalNoCartao(it, q, c); if (nt.fatura !== q.fatura || nt.venc !== q.venc) { q.fatura = nt.fatura; q.venc = nt.venc; k++; } });
    }));
    return k;
  }
  // Saldo inicial de fatura criado antes de 25/12/2026 guardava a fatura como o mês do VENCIMENTO. Quando o cartão vence antes de fechar (ex.: fecha 26, vence 9),
  // a fatura é o mês anterior e o saldo caía junto com a fatura seguinte (somava com o que já estava pago). Só muda o rótulo da fatura; valor e pagamento ficam como estão.
  function acertarFaturaSaldoInicial(d) {
    let mu = false;
    (d.pagar || []).forEach(it => { if (!it.manual || it.forma !== 'cartao') return; const c = (d.cartoes || []).find(x => x.id === it.cartaoId); if (!c || c.mesmoDia || !cartaoPronto(c)) return;
      (it.parcelas || []).forEach(q => { if (!q.venc || String(q.fatura || '').length !== 7) return; const f = fatDoVenc(c, String(q.venc).slice(0, 7)).fatura; if (f !== q.fatura) { q.fatura = f; mu = true; } }); });
    return mu;
  }
  function bloqueioTransf(it, p) {   // motivo pelo qual NÃO dá para transferir (vazio = pode)
    if (!it || it.forma !== 'cartao' || !it.cartaoId) return 'Só compras no cartão de crédito podem ser transferidas.';
    if (p && p.pago) return 'Essa parcela já foi paga: o site não mexe no que já foi pago. Desfaça a baixa antes.';
    if (it.taxaAuto) return 'Taxa de uso e anuidade são automáticas e ficam no cartão a que pertencem.';
    if (it.manual) return 'Saldo inicial de fatura não muda de cartão.';
    if (it.ajuste) return 'Ajuste de fatura fica na própria fatura.';
    if (it.contratoId) return 'Esta compra faz parte de um parcelamento/financiamento: mude pela aba do contrato.';
    return '';
  }
  // ── Repasse entre pessoas (31/12/2026): "quem paga é outra pessoa" ──
  // Na pessoa de ORIGEM a cobrança continua (histórico), mas entra um CRÉDITO de mesmo valor (linha negativa na mesma fatura/vencimento): o valor a pagar dela diminui.
  // Na pessoa de DESTINO nasce uma conta a pagar com o mesmo valor e vencimento (de onde veio: "Maria: Renner").
  // Os dois lados levam o mesmo código (repasse.id) para poder desfazer. Nada que já foi pago é mexido.
  function bloqueioRepasse(it, p) {
    if (!it) return 'Lançamento não encontrado.';
    if (p && p.pago) return 'Essa parcela já foi paga: o site não mexe no que já foi pago. Desfaça a baixa antes.';
    if (p && p.repasse) return 'Essa parcela já foi repassada para ' + (p.repasse.paraNome || 'outra pessoa') + '.';
    if (it.repasse) return 'Este lançamento já é um repasse: para voltar, use ↩ nele.';
    if (it.taxaAuto) return 'Taxa de uso e anuidade são automáticas.';
    if (it.manual) return 'Saldo inicial de fatura não se repassa.';
    if (it.ajuste) return 'Ajuste de fatura fica na própria fatura.';
    if (it.contratoId) return 'Faz parte de um contrato (parcelamento/financiamento): mude pela aba do contrato.';
    return '';
  }
  // Parcelas afetadas: a escolhida e, se modo = 'frente', as próximas em aberto (qtd = quantas no total; 0/vazio = todas as já previstas).
  function planoRepasse(d, itemId, n, modo, qtd) {
    const it = (d.pagar || []).find(x => x.id === itemId), p = it && (it.parcelas || []).find(q => q.n === n); if (!it || !p) return { erro: 'Lançamento não encontrado.' };
    const bl = bloqueioRepasse(it, p); if (bl) return { erro: bl };
    let alvo = [p];
    if (modo === 'frente') { alvo = (it.parcelas || []).filter(q => !q.pago && !q.repasse && String(q.venc) >= String(p.venc)).sort((a, b) => String(a.venc).localeCompare(String(b.venc))); if (Number(qtd) > 0) alvo = alvo.slice(0, Number(qtd)); }
    if (!alvo.length) return { erro: 'Nada em aberto para repassar.' };
    return { it, p, alvo, total: alvo.reduce((a, q) => a + cents(q.valor), 0) / 100 };
  }
  // Aplica nos dados da origem (dO) e do destino (dD). Quem chama grava os dois.
  function aplicarRepasse(dO, dD, pl, origem, destino) {
    const rid = uid(), it = pl.it, k = pl.alvo.length;
    pl.alvo.forEach(q => { q.repasse = { id: rid, para: destino.id, paraNome: destino.nome }; });
    const cred = { id: uid(), data: it.data, fornecedor: 'Repasse para ' + destino.nome + ': ' + (it.fornecedor || ''), tipo: it.tipo || '', valor: -pl.total, parcelado: k > 1, n: k, forma: it.forma, cartaoId: it.cartaoId, repasse: { id: rid, lado: 'credito', para: destino.id, paraNome: destino.nome },
      parcelas: pl.alvo.map((q, i) => { const x = { n: i + 1, venc: q.venc, valor: -q.valor, pago: false, dataPago: null }; if (q.fatura) x.fatura = q.fatura; if (q.mes) x.mes = q.mes; return x; }) };
    if (it.forma !== 'cartao') cred.cliente = ''; dO.pagar = dO.pagar || []; dO.pagar.push(cred);
    const deb = { id: uid(), data: hoje(), fornecedor: origem.nome + ': ' + (it.fornecedor || ''), tipo: it.tipo || '', valor: pl.total, parcelado: k > 1, n: k, forma: 'avista', repasse: { id: rid, lado: 'debito', de: origem.id, deNome: origem.nome },
      parcelas: pl.alvo.map((q, i) => ({ n: i + 1, venc: q.venc, valor: q.valor, pago: false, dataPago: null })) };
    dD.pagar = dD.pagar || []; dD.pagar.push(deb);
    return { rid, credId: cred.id, debId: deb.id };
  }
  // Desfaz um repasse (pelo código): só se nada do lado do destino foi pago.
  function desfazerRepasse(dO, dD, rid) {
    const deb = (dD.pagar || []).find(x => x.repasse && x.repasse.id === rid && x.repasse.lado === 'debito');
    if (deb && (deb.parcelas || []).some(q => q.pago)) return 'Já há pagamento do lado de ' + (deb.repasse.deNome ? 'quem recebeu a cobrança' : 'destino') + ': desfaça a baixa antes.';
    const cred = (dO.pagar || []).find(x => x.repasse && x.repasse.id === rid && x.repasse.lado === 'credito'); if (cred && (cred.parcelas || []).some(q => q.pago)) return 'O crédito já foi baixado: desfaça a baixa antes.';
    dO.pagar = (dO.pagar || []).filter(x => !(x.repasse && x.repasse.id === rid)); dD.pagar = (dD.pagar || []).filter(x => !(x.repasse && x.repasse.id === rid));
    (dO.pagar || []).forEach(x => (x.parcelas || []).forEach(q => { if (q.repasse && q.repasse.id === rid) delete q.repasse; }));
    return '';
  }
  // Planeja (sem gravar nada) a transferência da parcela n do lançamento itemId para o cartão destId.
  // mvEsc = vencimento escolhido para a primeira (AAAA-MM) ou '' para o automático; modo = 'so' (só esta) ou 'frente' (esta e as seguintes em aberto).
  function planoTransferencia(d, itemId, n, destId, mvEsc, modo) {
    const it = (d.pagar || []).find(x => x.id === itemId), dest = (d.cartoes || []).find(x => x.id === destId), orig = it && (d.cartoes || []).find(x => x.id === it.cartaoId);
    const p = it && (it.parcelas || []).find(q => q.n === n); if (!it || !p || !orig) return { erro: 'Não achei essa compra no cartão. Atualize a tela e tente de novo.' };
    const bl = bloqueioTransf(it, p); if (bl) return { erro: bl };
    if (!dest || dest.id === orig.id) return { erro: 'Escolha outro cartão.' };
    if (!cartaoPronto(dest)) return { erro: 'O cartão ' + dest.nome + ' ainda não tem fechamento e vencimento. Clique no lápis do cartão e preencha.' };
    modo = modo === 'frente' ? 'frente' : 'so';
    const chave = q => it.freq === 'semanal' ? (q.dia || q.venc) : (q.mes || String(q.venc || '').slice(0, 7));
    const alvoQ = (modo === 'frente' ? (it.parcelas || []).filter(q => !q.pago && (it.rec ? chave(q) >= chave(p) : +q.n >= +p.n)) : [p]).slice().sort((a, b) => it.rec ? String(chave(a)).localeCompare(String(chave(b))) : (+a.n - +b.n));
    const nat0 = naturalNoCartao(it, p, dest), shift = (!dest.mesmoDia && mvEsc && /^\d{4}-\d{2}$/.test(mvEsc)) ? mesesEntre(nat0.venc.slice(0, 7), mvEsc) : 0;
    const alvo = alvoQ.map(q => { const f = deslocarFatura(naturalNoCartao(it, q, dest), dest, shift); return { q, fatura: f.fatura, venc: f.venc }; });
    const fats = faturasDoCartao(d, dest.id), paga = alvo.map(a => fats.find(f => f.fatura === a.fatura)).find(f => f && f.pago > 0.004);
    if (paga) return { erro: 'A fatura de ' + rotMes(paga.fatura) + ' do cartão ' + dest.nome + ' já foi paga (ou tem parte paga). Escolha outro vencimento.' };
    return { it, p, orig, dest, modo, shift, alvo, inPlace: !it.rec && alvo.length === (it.parcelas || []).length };
  }
  function aplicarTransferencia(d, pl) {   // grava no objeto de dados d o que planoTransferencia() planejou; quem chama salva
    const { it, p, orig, dest, modo, shift, alvo, inPlace } = pl, marca = { deId: orig.id, de: orig.nome, em: hoje() };
    const dia0 = x => x.dia || diaNoMes(x.mes || String(x.venc || '').slice(0, 7), +it.diaVenc || 1);
    const ajustaNota = (item) => { const nt = item.notaId && (d.notas || []).find(x => x.id === item.notaId); if (!nt || !nt.pg || nt.pg.tipo !== 'cartao') return; const ids = Array.isArray(nt.pg.pagarIds) ? nt.pg.pagarIds : [nt.pg.pagarId]; if (ids.every(id => { const x = (d.pagar || []).find(y => y.id === id); return !x || x.cartaoId === dest.id; })) nt.pg.cartaoId = dest.id; };   // rótulo "pago no cartão X" da nota acompanha
    if (inPlace) {   // o lançamento inteiro muda de cartão (todas as parcelas estão em aberto e vão juntas)
      it.cartaoId = dest.id; it.transf = marca; alvo.forEach(a => { a.q.fatura = a.fatura; a.q.venc = a.venc; });
      if (!it.fatiado) { if (dest.mesmoDia) { it.venc1 = alvo[0].venc; delete it.vencFat; } else { it.venc1 = ''; it.vencFat = alvo[0].venc.slice(0, 7); } }
      ajustaNota(it); return { movidas: alvo.length, itemId: it.id };
    }
    const novo = JSON.parse(JSON.stringify(it)); novo.id = uid(); novo.cartaoId = dest.id; novo.transf = marca;
    ['pedido', 'itens', 'numero', 'notaId'].forEach(k => delete novo[k]);   // o detalhamento (itens/nota) fica no original: assim nada é contado duas vezes
    const movidas = new Set(alvo.map(a => a.q)), copiar = a => Object.assign({}, a.q, { fatura: a.fatura, venc: a.venc });
    if (it.rec) {
      if (modo === 'frente') {   // a repetição antiga termina antes deste mês e começa uma nova no cartão de destino
        const k0 = String(it.freq === 'semanal' ? (p.dia || p.venc) : (p.mes || String(p.venc || '').slice(0, 7))), mes0 = p.mes || String(p.venc || '').slice(0, 7);
        novo.inicio = mes0; if (it.freq === 'semanal') novo.inicioData = p.dia || p.venc; novo.parcelas = alvo.map(copiar);
        novo.puladas = (it.puladas || []).filter(x => String(x) >= k0); if (shift) novo.deslocFat = shift; else delete novo.deslocFat;
        it.parcelas = (it.parcelas || []).filter(q => !movidas.has(q)); it.fim = mes0; it.puladas = (it.puladas || []).filter(x => String(x) < k0);
      } else {   // só esta ocorrência: vira um lançamento avulso no outro cartão e sai da repetição (sem voltar a ser gerada)
        ['rec', 'freq', 'inicio', 'inicioData', 'fim', 'puladas', 'diaVenc', 'deslocFat'].forEach(k => delete novo[k]);
        novo.parcelado = false; novo.n = 1; novo.valor = p.valor; novo.data = dia0(p); novo.parcelas = [{ n: 1, fatura: alvo[0].fatura, venc: alvo[0].venc, valor: p.valor, pago: false, dataPago: null }];
        if (dest.mesmoDia) { novo.venc1 = alvo[0].venc; delete novo.vencFat; } else { novo.venc1 = ''; novo.vencFat = alvo[0].venc.slice(0, 7); }
        it.puladas = (it.puladas || []).concat([it.freq === 'semanal' ? (p.dia || p.venc) : (p.mes || String(p.venc || '').slice(0, 7))]); it.parcelas = (it.parcelas || []).filter(q => q !== p);
      }
    } else {   // compra parcelada: as parcelas escolhidas vão para o novo lançamento; as demais ficam (os dois ficam "travados" para não regerar parcelas na edição)
      novo.parcelas = alvo.map(copiar); novo.valor = novo.parcelas.reduce((a, q) => a + cents(q.valor), 0) / 100; novo.fatiado = true;
      it.parcelas = (it.parcelas || []).filter(q => !movidas.has(q)); it.valor = it.parcelas.reduce((a, q) => a + cents(q.valor), 0) / 100; it.fatiado = true;
    }
    d.pagar.push(novo); ajustaNota(it);
    if (!(it.parcelas || []).length) d.pagar = d.pagar.filter(x => x !== it);   // a repetição antiga ficou sem nenhuma ocorrência: sai
    return { movidas: alvo.length, itemId: novo.id };
  }
  // Opções do campo "Em qual fatura entra?": automática + vencimentos próximos do cartão de destino (mostra o que a fatura já tem; fatura já paga fica desabilitada)
  function opcoesDestino(d, it, p, dest) {
    const nat = naturalNoCartao(it, p, dest); if (dest.mesmoDia) return [{ v: '', t: 'Automático — vence ' + br(nat.venc) + ' (mesmo dia da compra, no mês seguinte)' }];
    const fats = faturasDoCartao(d, dest.id), info = fk => { const f = fats.find(x => x.fatura === fk); return f ? (f.pago > 0.004 ? ' · já paga' : (f.total > 0.004 ? ' · já tem ' + R$(f.total) : '')) : ''; };
    const out = [{ v: '', t: 'Automático — pela data da compra: vence ' + br(nat.venc) + ' (fatura de ' + rotMes(nat.fatura) + ')' + info(nat.fatura), off: (fats.find(x => x.fatura === nat.fatura) || {}).pago > 0.004 }];
    for (let i = -1; i <= 8; i++) { const mv = somaMes(nat.venc.slice(0, 7), i), f = fatDoVenc(dest, mv), jaPaga = ((fats.find(x => x.fatura === f.fatura) || {}).pago || 0) > 0.004; out.push({ v: mv, t: br(f.venc) + ' — fatura de ' + rotMes(f.fatura) + info(f.fatura), off: jaPaga }); }
    return out;
  }
  // Saldo acumulado no fim de um mês: saldo inicial + vencimentos até o mês − pagamentos até o mês (o que não foi baixado acumula).
  // opc.semCartao: só contas fora do cartão (o cartão aparece pela fatura).
  function saldoMes(dados, tipo, mes, opc) {
    const itens = (dados[tipo] || []).filter(it => !(opc && opc.semCartao && it.forma === 'cartao')), fim = fimMes(mes), ini = Number((dados.saldoIni || {})[tipo]) || 0, ant = fimMes(somaMes(mes, -1));
    let venceAntes = 0, pagoAntes = 0, novos = 0, pagos = 0, aVencer = 0; const abertas = [];
    itens.forEach(it => (it.parcelas || []).forEach(p0 => {
      const p = (p0.pago && p0.dataPago && p0.dataPago < p0.venc) ? Object.assign({}, p0, { venc: p0.dataPago }) : p0; // baixado antes do vencimento: conta no mês da baixa
      const v = cents(p.valor);
      if (p.venc <= ant) venceAntes += v; else if (p.venc <= fim) novos += v; else aVencer += v;
      if (p.pago && p.dataPago) { if (p.dataPago <= ant) pagoAntes += v; else if (p.dataPago <= fim) pagos += v; }
      const pagaAteFim = p.pago && p.dataPago && p.dataPago <= fim;
      if (p.venc <= fim && !pagaAteFim) abertas.push({ item: it, p: p0 });
    }));
    const a2 = cents(ini) + venceAntes - pagoAntes;
    return { anterior: a2 / 100, novos: novos / 100, pagos: pagos / 100, final: (a2 + novos - pagos) / 100, aVencer: aVencer / 100, abertas, saldoIni: ini };
  }
  function faturasDoCartao(dados, cartaoId) {
    const mapa = {};
    (dados.pagar || []).forEach(it => { if (it.forma !== 'cartao' || it.cartaoId !== cartaoId) return; (it.parcelas || []).forEach(p => { const k = p.fatura; if (!k) return; (mapa[k] = mapa[k] || { fatura: k, venc: p.venc, total: 0, pago: 0, linhas: [] }); mapa[k].total += cents(p.valor); if (p.pago) mapa[k].pago += cents(p.valor); mapa[k].linhas.push({ item: it, p }); }); });
    return Object.keys(mapa).sort().map(k => { const f = mapa[k]; return { difBaixa: f.linhas.reduce((a, x) => a + cents(x.p.difBaixa || 0), 0) / 100, fatura: f.fatura, venc: f.venc, total: f.total / 100, pago: f.pago / 100, aberto: (f.total - f.pago) / 100, linhas: f.linhas }; });
  }
  // Limite em uso NO MÊS de referência: é o que já foi COMPRADO até o fim desse mês e ainda não foi pago (a compra pesa no limite na data em que acontece, mesmo que a fatura só vença no mês seguinte; compra parcelada pesa inteira; assinatura mensal pesa mês a mês). Quando a fatura é paga, o limite volta (no mês do pagamento). Sem mês = tudo em aberto.
  const limiteUsado = (dados, cartaoId, mes) => {
    if (!mes) return faturasDoCartao(dados, cartaoId).reduce((a, f) => a + f.aberto, 0);
    let t = 0;
    (dados.pagar || []).forEach(it => {
      if (it.forma !== 'cartao' || it.cartaoId !== cartaoId) return;
      (it.parcelas || []).forEach(p => {
        if (p.pago && (!p.dataPago || p.dataPago.slice(0, 7) <= mes)) return; // já pago até o mês: limite devolvido
        const mc = it.manual ? '' : (it.rec ? (p.mes || (p.venc || '').slice(0, 7)) : String(it.data || '').slice(0, 7));
        if (it.manual || mc <= mes) t += cents(p.valor);
      });
    });
    return t / 100;
  };
  // Limite UNIFICADO: cartões com `limiteCom` = id de outro cartão dividem o limite dele (conta uma vez só). Vencimentos podem ser diferentes.
  const mestreDe = (dados, c) => { const m = c && c.limiteCom && (dados.cartoes || []).find(x => x.id === c.limiteCom && !x.limiteCom); return m || c; };
  const gruposCartoes = dados => { const g = {}; (dados.cartoes || []).forEach(c => { const m = mestreDe(dados, c); (g[m.id] = g[m.id] || { mestre: m, membros: [] }).membros.push(c); }); return Object.keys(g).map(k => g[k]); };
  const grupoUso = (dados, g, mes) => g.membros.reduce((a, c) => a + limiteUsado(dados, c.id, mes), 0);
  // Faturas que VENCEM no mês, de todos os cartões (para a aba Saldo).
  function faturasQueVencemNoMes(dados, mes) {
    const out = []; (dados.cartoes || []).forEach(c => faturasDoCartao(dados, c.id).forEach(f => { if (f.venc.slice(0, 7) === mes) out.push({ cartao: c, ...f }); })); return out;
  }
  // Ajuste de fatura: o valor correto informado vira uma linha de ajuste (positiva ou negativa) na própria fatura.
  function ajusteDeFatura(dados, cartaoId, fatura, valorCorreto, hojeIso) {
    const f = faturasDoCartao(dados, cartaoId).find(x => x.fatura === fatura); if (!f) return null;
    const dif = (cents(valorCorreto) - cents(f.total)) / 100; if (!dif) return null;
    return { id: uid(), data: hojeIso || hoje(), fornecedor: 'Ajuste de fatura', tipo: 'Ajuste', valor: dif, parcelado: false, n: 1, forma: 'cartao', cartaoId, ajuste: true, parcelas: [{ n: 1, fatura, venc: f.venc, valor: dif, pago: false, dataPago: null }] };
  }
  // ── Taxa de uso / Anuidade automáticas por cartão ──
  // • Taxa de uso (c.taxaUso + c.taxaUsoValor): em toda fatura COM lançamentos, entra "Taxa de Utilização de Cartão de Crédito".
  // • Anuidade (c.anuidade + c.anuidadeValor): em toda fatura SEM lançamentos, entra "Anuidade de Cartão de Crédito" (para lembrar que vai cobrar). Janela: do mês de referência até 12 meses à frente.
  // Os lançamentos automáticos têm taxaAuto = 'uso' | 'anuidade'. Se a fatura passa a ter (ou deixa de ter) uso, o lançamento automático se ajusta sozinho (desde que não esteja baixado).
  const TAXA_NOME = { uso: 'Taxa de Utilização de Cartão de Crédito', anuidade: 'Anuidade de Cartão de Crédito' };
  function sincronizarTaxasCartao(d) {
    let mu = false; d.pagar = d.pagar || [];
    const ativos = (d.cartoes || []).filter(c => ((c.taxaUso && Number(c.taxaUsoValor) > 0) || (c.anuidade && Number(c.anuidadeValor) > 0)) && c.fechamento >= 1 && c.vencimento >= 1);
    const ids = new Set(ativos.map(c => c.id));
    // cartões que deixaram de cobrar: tira os automáticos que ainda não foram baixados
    const n0 = d.pagar.length;
    d.pagar = d.pagar.filter(it => !(it.taxaAuto && (!ids.has(it.cartaoId) || !(((d.cartoes || []).find(c => c.id === it.cartaoId) || {})[it.taxaAuto === 'uso' ? 'taxaUso' : 'anuidade'])) && !(it.parcelas || []).some(p => p.pago)));
    if (d.pagar.length !== n0) mu = true;
    ativos.forEach(c => {
      const usos = {}, ocupadas = {}; // usos: faturas com compras (sem contar o saldo inicial); ocupadas: faturas com qualquer lançamento
      d.pagar.forEach(it => { if (it.cartaoId !== c.id || it.forma !== 'cartao' || it.taxaAuto) return; (it.parcelas || []).forEach(p => { if (!p.fatura) return; ocupadas[p.fatura] = true; if (it.manual) return; const u = usos[p.fatura] = usos[p.fatura] || { venc: p.venc, data: it.data || p.venc }; if ((it.data || '') && it.data < u.data) u.data = it.data; }); });
      const ign = c.taxaIgnorar || [];
      const quer = {}; // fatura -> 'uso' | 'anuidade'
      Object.keys(usos).forEach(f => { if (c.taxaUso && Number(c.taxaUsoValor) > 0) quer[f] = 'uso'; });
      if (c.anuidade && Number(c.anuidadeValor) > 0) for (let k = 0; k <= 12; k++) {
        const vm = somaMes(fechMes(), k), f = (+c.vencimento > +c.fechamento) ? vm : somaMes(vm, -1);
        if (!ocupadas[f]) quer[f] = 'anuidade';
      }
      const mesVenc = f => (+c.vencimento > +c.fechamento) ? f : somaMes(f, 1);
      const existentes = d.pagar.filter(it => it.taxaAuto && it.cartaoId === c.id);
      Object.keys(quer).forEach(f => {
        const tp = quer[f], valor = Number(tp === 'uso' ? c.taxaUsoValor : c.anuidadeValor);
        if (ign.indexOf(tp + '|' + f) >= 0) return;
        const ex = existentes.filter(it => it.taxaAuto === tp && it.parcelas && it.parcelas[0] && it.parcelas[0].fatura === f);
        if (ex.length === 0) {
          const venc = (usos[f] && usos[f].venc) || diaNoMes(mesVenc(f), +c.vencimento), data = (usos[f] && usos[f].data) || venc;
          d.pagar.push({ id: uid(), data, fornecedor: TAXA_NOME[tp], tipo: 'Anuidade de Cartão de Crédito', valor, parcelado: false, n: 1, forma: 'cartao', cartaoId: c.id, venc1: '', taxaAuto: tp, parcelas: [{ n: 1, fatura: f, venc, valor, pago: false, dataPago: null }] }); mu = true;
        } else {
          ex.slice(1).forEach(it => { if (!(it.parcelas || []).some(p => p.pago)) { d.pagar = d.pagar.filter(x => x !== it); mu = true; } });
          const it = ex[0]; if (!it.taxaEditada && !it.parcelas[0].pago && Number(it.parcelas[0].valor) !== valor) { it.valor = valor; it.parcelas[0].valor = valor; mu = true; }
        }
      });
      // tira os automáticos que não valem mais (fatura passou a ter/deixou de ter uso) e ainda não foram baixados
      existentes.forEach(it => { const f = it.parcelas && it.parcelas[0] && it.parcelas[0].fatura; if (quer[f] !== it.taxaAuto && !(it.parcelas || []).some(p => p.pago) && d.pagar.indexOf(it) >= 0) { d.pagar = d.pagar.filter(x => x !== it); mu = true; } });
    });
    return mu;
  }
  // Transferência entre contas: a linha de um banco aponta o outro banco (classe.contraBancoId). Quando existe no outro banco uma linha de mesma data e valor oposto, as duas se amarram sozinhas.
  function parearTransferencias(d) {
    let mu = false; const ex = d.extrato || [];
    const livre = (x, bancoId) => x.bancoId === bancoId && !x.baixa && (!x.classe || (x.classe.tipo === 'transferencia' && !x.classe.parId));
    ex.filter(l => l.classe && l.classe.tipo === 'transferencia' && !l.classe.parId).forEach(l => {
      if (l.classe.parId) return;
      const alvo = cents(-l.valor), nome = ((d.bancos || []).find(b => b.id === l.bancoId) || {}).nome || l.banco || '';
      let c = ex.filter(x => x.id !== l.id && livre(x, l.classe.contraBancoId) && cents(x.valor) === alvo && x.data === l.data && (!x.classe || x.classe.contraBancoId === l.bancoId));
      if (!c.length) c = ex.filter(x => x.id !== l.id && livre(x, l.classe.contraBancoId) && cents(x.valor) === alvo && (!x.classe || x.classe.contraBancoId === l.bancoId) && Math.abs(new Date(x.data + 'T12:00:00') - new Date(l.data + 'T12:00:00')) <= 3 * 86400000);
      if (c.length !== 1) return;
      const m = c[0]; l.classe.parId = m.id;
      m.classe = Object.assign({}, m.classe || { auto: true }, { tipo: 'transferencia', contraBancoId: l.bancoId, contraBanco: nome, categoria: 'Transferência entre contas', parId: l.id }); mu = true;
    });
    return mu;
  }
  // avisos: transferências que saíram/entraram em outro banco e ainda não foram conciliadas neste
  function transfPendentes(d, bancoId) { return (d.extrato || []).filter(l => l.classe && l.classe.tipo === 'transferencia' && !l.classe.parId && l.classe.contraBancoId === bancoId); }
  function lancamentoTexto(l, banco) {
    banco = banco || 'Banco';
    if (l.baixa && l.baixa.length) return l.valor < 0 ? 'D Fornecedores (contas a pagar) · C ' + banco : 'D ' + banco + ' · C Clientes (contas a receber)';
    if (l.classe && l.classe.tipo === 'transferencia') { const o = l.classe.contraBanco || 'outro banco', pr = l.classe.parId ? '' : ' — aguardando o outro lado'; return (l.valor < 0 ? 'D ' + o + ' (transferência) · C ' + banco : 'D ' + banco + ' · C ' + o + ' (transferência)') + pr; }
    if (l.classe) return l.valor < 0 ? 'D Despesa — ' + (l.classe.categoria || 'Gastos') + ' · C ' + banco : 'D ' + banco + ' · C Receita — ' + (l.classe.categoria || 'Entradas');
    return '';
  }
  root.__kcbmPfTeste = { ultimoDiaUtil, sincronizarTaxasCartao, garantirBancos, parearTransferencias, transfPendentes, get bancoTipoDe() { return bancoTipoDe; }, baixaAutomatica, mestreDe, gruposCartoes, grupoUso, temaCartao, get CORES_CARTAO() { return CORES_CARTAO; }, bandeiraSvg, lerLista, gravarLista, lerDados, gravarDados, dividir, faturaDaCompra, gerarParcelas, estenderRecorrencia, garantirRecorrencias, planoTransferencia, aplicarTransferencia, opcoesDestino, bloqueioTransf, planoRepasse, aplicarRepasse, desfazerRepasse, naturalNoCartao, deslocarFatura, alterarValorParcela, encerrarRecorrencia, saldoMes, faturasDoCartao, faturasQueVencemNoMes, ajusteDeFatura, limiteUsado, lancamentoTexto, cpfValido, somaMes, num, mesInicio, saldoSerie, aplicarParcelarFatura, get aplicarOp() { return aplicarOp; }, relatorioPessoaHTML };

  // Símbolo de cada bandeira (desenho simples em SVG, sem imagem externa). Bandeira própria/desconhecida: cartão genérico com as iniciais.
  function bandeiraSvg(nome, h) {
    h = h || 22; const w = Math.round(h * 1.6), n = norm(nome), cab = c => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 30" width="' + w + '" height="' + h + '" style="vertical-align:middle;flex:none" role="img" aria-label="' + E(nome || 'cartão') + '">' + c + '</svg>';
    const txt = (t, x, y, sz, cor2, extra) => '<text x="' + x + '" y="' + y + '" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="' + sz + '" fill="' + cor2 + '" ' + (extra || '') + '>' + t + '</text>';
    if (n === 'mastercard') return cab('<rect width="48" height="30" rx="4" fill="#fff" stroke="#d6d6d6"/><circle cx="19" cy="15" r="9.5" fill="#EB001B"/><circle cx="29" cy="15" r="9.5" fill="#F79E1B"/><path d="M24 7.2a9.5 9.5 0 0 1 0 15.6a9.5 9.5 0 0 1 0-15.6z" fill="#FF5F00"/>');
    if (n === 'visa') return cab('<defs><clipPath id="kpfVisaClip"><rect width="48" height="30" rx="4"/></clipPath></defs><g clip-path="url(#kpfVisaClip)"><rect width="48" height="30" fill="#fff"/><rect width="48" height="5.6" fill="#1A1F71"/><rect y="24.4" width="48" height="5.6" fill="#F7B600"/></g><rect width="48" height="30" rx="4" fill="none" stroke="#d6d6d6" stroke-width=".8"/>' + txt('VISA', 24, 21.4, 14.5, '#1A1F71', 'font-style="italic" letter-spacing="-.4"'));
    if (n === 'elo') return cab('<rect width="48" height="30" rx="4" fill="#111"/>' + txt('elo', 19, 21, 15, '#fff') + '<circle cx="33" cy="11" r="2.6" fill="#FFCB05"/><circle cx="38" cy="16" r="2.6" fill="#00A4E0"/><circle cx="33" cy="21" r="2.6" fill="#EF4123"/>');
    if (n === 'american express') return cab('<rect width="48" height="30" rx="4" fill="#2E77BB"/>' + txt('AMEX', 24, 19, 11.5, '#fff'));
    if (n === 'hipercard') return cab('<rect width="48" height="30" rx="4" fill="#B3131B"/>' + txt('Hipercard', 24, 18.5, 8.3, '#fff'));
    if (n === 'diners club') return cab('<rect width="48" height="30" rx="4" fill="#fff" stroke="#d6d6d6"/><circle cx="24" cy="15" r="9.5" fill="none" stroke="#0079BE" stroke-width="2.4"/><rect x="23" y="5.5" width="2" height="19" fill="#0079BE"/><path d="M17 15a7 7 0 0 1 4.2-6.4v12.8A7 7 0 0 1 17 15zM31 15a7 7 0 0 0-4.2-6.4v12.8A7 7 0 0 0 31 15z" fill="#0079BE" opacity=".25"/>');
    if (n === 'discover') return cab('<rect width="48" height="30" rx="4" fill="#fff" stroke="#d6d6d6"/><circle cx="34" cy="15" r="6.2" fill="#F76F20"/>' + txt('DISCOVER', 19, 18.5, 6.4, '#222'));
    if (n === 'cabal') return cab('<rect width="48" height="30" rx="4" fill="#0B4EA2"/>' + txt('CABAL', 24, 19, 10.5, '#fff'));
    if (n === 'jcb') return cab('<rect width="48" height="30" rx="4" fill="#fff" stroke="#d6d6d6"/><rect x="7" y="5" width="10" height="20" rx="3" fill="#0E4C96"/><rect x="19" y="5" width="10" height="20" rx="3" fill="#D6001C"/><rect x="31" y="5" width="10" height="20" rx="3" fill="#00A35C"/>' + txt('J', 12, 19, 10, '#fff') + txt('C', 24, 19, 10, '#fff') + txt('B', 36, 19, 10, '#fff'));
    if (n === 'sorocred') return cab('<rect width="48" height="30" rx="4" fill="#E2231A"/>' + txt('Soro', 24, 14, 9, '#fff') + txt('cred', 24, 24, 9, '#fff'));
    if (n === 'aura') return cab('<rect width="48" height="30" rx="4" fill="#00A859"/>' + txt('AURA', 24, 19, 11, '#fff'));
    const ini = (nome || '?').trim().split(/\s+/).map(x => x[0]).join('').slice(0, 3).toUpperCase();
    return cab('<rect width="48" height="30" rx="4" fill="#64748B"/><rect y="6" width="48" height="5" fill="#334155"/>' + txt(E(ini), 24, 23, 10, '#fff'));
  }
  // Cores do cartão (30 opções). O texto do cartão vira branco nas cores escuras e escuro nas claras.
  const CORES_CARTAO = [
    ['Vermelho', '#DC2626'], ['Vermelho-tijolo', '#B91C1C'], ['Avermelhado suave', '#C2554D'], ['Rosa antigo', '#B8636E'], ['Pink', '#E11D74'], ['Rosa claro', '#F4A6B8'],
    ['Laranja', '#EA580C'], ['Laranja suave', '#F2994A'], ['Âmbar', '#F59E0B'], ['Amarelo', '#FACC15'], ['Mostarda', '#C9A227'], ['Lima', '#84CC16'],
    ['Verde', '#16A34A'], ['Verde escuro', '#166534'], ['Verde-água', '#0D9488'], ['Menta', '#6EE7B7'], ['Ciano', '#06B6D4'], ['Azul-céu', '#38BDF8'],
    ['Azul', '#2563EB'], ['Azul-marinho', '#1E3A8A'], ['Índigo', '#4338CA'], ['Roxo', '#7E22CE'], ['Lilás', '#A78BFA'], ['Berinjela', '#581C87'],
    ['Marrom', '#92400E'], ['Café', '#5B3A29'], ['Cinza', '#6B7280'], ['Grafite', '#1F2937'], ['Preto', '#111827'], ['Prata', '#CBD5E1']
  ];
  function temaCartao(cor) {
    if (!/^#[0-9a-f]{6}$/i.test(cor || '')) return { bg: 'var(--white)', fg: 'var(--ink)', mut: 'var(--slate)', neg: '#dc2626', pos: 'var(--teal)', borda: 'var(--border)', sel: 'var(--teal)' };
    const r = parseInt(cor.slice(1, 3), 16), g = parseInt(cor.slice(3, 5), 16), b = parseInt(cor.slice(5, 7), 16), escuro = (0.299 * r + 0.587 * g + 0.114 * b) < 150;
    return escuro ? { bg: cor, fg: '#fff', mut: 'rgba(255,255,255,.78)', neg: '#FECACA', pos: '#fff', borda: 'rgba(0,0,0,.25)', sel: '#fff' } : { bg: cor, fg: '#111827', mut: 'rgba(17,24,39,.72)', neg: '#991B1B', pos: '#14532D', borda: 'rgba(0,0,0,.18)', sel: '#111827' };
  }
  // ───────────── estado e telas ─────────────
  const ST = { movMeses: null, movMesesRef: '', movAtras: false, bancoSel: '', pf: null, aba: 'movimentacao', movFiltro: 'todos', movAberto: {}, acumAberto: {}, scr: {}, dreAberto: {}, dreModo: 'ano', mesSaldo: null, mesLista: hoje().slice(0, 7), cartaoSel: null, mesFatura: null, tela: 'lista' };
  const el = () => document.getElementById('pf-app');
  const CARTAO = '<svg width="18" height="14" viewBox="0 0 18 14" style="vertical-align:-2px"><defs><linearGradient id="pfPrata" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#c9ced6"/><stop offset=".55" stop-color="#f4f6f8"/><stop offset=".8" stop-color="#9aa1ab"/><stop offset="1" stop-color="#dfe3e8"/></linearGradient></defs><rect x="0.5" y="0.5" width="17" height="13" rx="2" fill="url(#pfPrata)" stroke="#8b929c"/><rect x="0.5" y="3" width="17" height="2.6" fill="#6b727c"/><rect x="2.5" y="9" width="5" height="1.6" rx=".8" fill="#8b929c"/></svg>';
  const ICO_DOIS = '<svg width="18" height="16" viewBox="0 0 24 20" style="vertical-align:-3px;color:var(--ink);filter:drop-shadow(0 0 2.5px currentColor)"><circle cx="8" cy="6" r="4" fill="currentColor"/><path d="M0 19c0-4.4 3.6-7 8-7s8 2.6 8 7z" fill="currentColor"/><circle cx="17" cy="7" r="3.3" fill="currentColor" opacity=".75"/><path d="M13.5 12.4c.9-.3 2-.4 3.5-.4 4 0 7 2.2 7 6.5v.5h-8.6c0-2.6-.8-5-1.9-6.6z" fill="currentColor" opacity=".75"/><ellipse cx="6.7" cy="4.6" rx="1.5" ry="1" fill="#fff" opacity=".45"/></svg>', ICO_UM = '<svg width="16" height="16" viewBox="0 0 20 20" style="vertical-align:-3px;color:var(--ink);filter:drop-shadow(0 0 2.5px currentColor)"><circle cx="10" cy="5.5" r="4.5" fill="currentColor"/><path d="M1 19c0-5 4-8 9-8s9 3 9 8z" fill="currentColor"/><ellipse cx="8.3" cy="3.8" rx="1.7" ry="1.1" fill="#fff" opacity=".45"/></svg>';
  const ICO_MOV = '<svg width="17" height="17" viewBox="0 0 24 24" style="vertical-align:-3px;filter:drop-shadow(0 0 3px #ffc400)" fill="none" stroke="#ffc400" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11V9a3 3 0 0 1 3-3h11"/><path d="M15 2.5L18.5 6 15 9.5"/><path d="M20 13v2a3 3 0 0 1-3 3H6"/><path d="M9 21.5L5.5 18 9 14.5"/></svg>';
  const prataIco = (id, corpo) => '<svg width="17" height="17" viewBox="0 0 24 24" style="vertical-align:-3px"><defs><linearGradient id="pfP' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#c9ced6"/><stop offset=".55" stop-color="#f4f6f8"/><stop offset=".8" stop-color="#9aa1ab"/><stop offset="1" stop-color="#dfe3e8"/></linearGradient></defs><g fill="url(#pfP' + id + ')" stroke="#7b838e" stroke-width="1" stroke-linejoin="round">' + corpo + '</g></svg>';
  const ICO_EMP = prataIco('e', '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="6.3" fill="none"/><path d="M12 7.5v9M14.6 9.6c-.5-1-1.5-1.4-2.6-1.4-1.5 0-2.6.8-2.6 2s1 1.7 2.6 2 2.6.8 2.6 2-1.1 2-2.6 2c-1.2 0-2.2-.5-2.7-1.5" fill="none" stroke-linecap="round"/>');
  const ICO_FIN = prataIco('f', '<path d="M2.5 11.5L12 3l9.5 8.5h-2.5V21h-5v-6h-4v6h-5v-9.5z"/>');
  const ICO_PAR = prataIco('p', '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5" fill="none"/>');
  const ICO_CX = prataIco('c', '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3" fill="none"/><circle cx="6" cy="12" r="1" fill="#7b838e"/><circle cx="18" cy="12" r="1" fill="#7b838e"/>');
  const ICO_NF = prataIco('n', '<path d="M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M8.5 7h7M8.5 11h7M8.5 15h4" fill="none" stroke-linecap="round"/>');
  const ICO_MERC = prataIco('m', '<path d="M2 3h3l2.4 11.5a2 2 0 0 0 2 1.5h8.2a2 2 0 0 0 2-1.5L21 7H6"/><circle cx="9.5" cy="20" r="1.6"/><circle cx="17.5" cy="20" r="1.6"/>');
  const isMob = () => { try { return window.matchMedia('(max-width:720px)').matches; } catch (e) { return false; } };
  try { window.matchMedia('(max-width:720px)').addEventListener('change', () => { try { render(); } catch (e) {} }); } catch (e) {}
  const MOB_ABAS = ['movimentacao', 'cartoes', 'mercado', 'saldo'];
  const ABAS = [['movimentacao', ICO_MOV, 'Movimentação', 'Movim.'], ['extrato', '🏦', 'Extrato bancário', 'Extrato'], ['cartoes', CARTAO, 'Cartões de crédito', 'Cartões'], ['emprestimos', ICO_EMP, 'Empréstimos', 'Empr.'], ['financiamentos', ICO_FIN, 'Financiamentos', 'Financ.'], ['parcelamentos', ICO_PAR, 'Parcelamentos', 'Parcel.'], ['notas', ICO_NF, 'Documentos', 'Docs'], ['mercado', ICO_MERC, 'Mercado', 'Mercado'], ['saldo', '⚖', 'Saldo', 'Saldo'], ['acumulado', '📈', 'Acumulado', 'Acumul.'], ['dre', '📑', 'DRE', 'DRE'], ['ir', '🧾', 'Imposto de Renda', 'IR']];
  const B = (txt, on, cls, ttl) => '<button class="btn ' + (cls || 'bo') + ' bsm" ' + (ttl ? 'title="' + E(ttl) + '" ' : '') + 'onclick="' + on + '">' + txt + '</button>';
  const btnTransf0 = (d, x) => (x && !x.p.pago && (d.cartoes || []).length > 1 && !bloqueioTransf(x.item, x.p)) ? B('⇄', "kcbmPf.transferirForm('" + x.item.id + "'," + x.p.n + ")", 'bo', 'Transferir para outro cartão (só esta fatura ou daqui em diante)') + ' ' : '';
  // 👥 = passar a cobrança para outra pessoa pagar; ↩ = desfazer um repasse já feito (só nas linhas de repasse)
  const btnRepasse = (d, x) => { if (!x || !x.item || ehSim(ST.pf)) return ''; if (x.item.repasse) return (x.p && x.p.pago) ? '' : B('↩', "kcbmPf.repasseDesfazer('" + x.item.repasse.id + "')", 'bo', 'Desfazer este repasse entre pessoas') + ' '; return (!x.p.pago && !bloqueioRepasse(x.item, x.p) && lerLista().length > 1) ? B('👥', "kcbmPf.repasseForm('" + x.item.id + "'," + x.p.n + ")", 'bo', 'Passar esta cobrança para outra pessoa pagar') + ' ' : ''; };
  const btnTransf = (d, x) => btnTransf0(d, x) + btnRepasse(d, x);
  const IN = 'width:100%;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:var(--white);color:var(--ink);font:inherit;font-size:13px';
  const TH = 'padding:7px 9px;text-align:left;font-size:11.5px;white-space:nowrap;background:var(--ink2);color:#fff';
  const TD = 'padding:6px 9px;border-bottom:1px solid var(--border);font-size:12.5px;vertical-align:top';
  const dadosAtual = () => { const d = lerDados(ST.pf); let mu = garantirRecorrencias(d, somaMes(fechMes(), LIMITE_MESES)); if (garantirBancos(d)) mu = true; if (garantirInfinitePay(d)) mu = true; if (acertarFaturaSaldoInicial(d)) mu = true; if (parearTransferencias(d)) mu = true; if (sincronizarTaxasCartao(d)) mu = true; if (mu) gravarDados(ST.pf, d); return d; };
  const pfAtual = () => { if (ehSim(ST.pf)) { const s = simDeId(ST.pf), b = s && lerLista().find(x => x.id === s.pfId); return (s && b) ? Object.assign({}, b, { id: ST.pf, nome: '🧪 SIMULAÇÃO: ' + s.nome + ' (' + b.nome + ')' }) : undefined; } return lerLista().find(x => x.id === ST.pf); };
  // Tabela com cabeçalho congelado (fica visível ao rolar) e linha de filtros logo abaixo (um campo por coluna; filtra na hora, sem recarregar).
  function tabela(cols, linhas, vazio, semFiltro) {
    const sig = cols.map(c => String(c.t).replace(/<[^>]*>/g, '')).join('|') + '#' + (ST.pf || '') + (ST.aba || '') + (ST.tela || '');
    const fil = semFiltro ? '' : '<tr class="kpfFiltroLinha">' + cols.map((c, i) => '<th style="' + TH + ';padding:3px 5px;font-weight:400">' + (c.f ? c.f : (String(c.t).replace(/<[^>]*>/g, '').trim()) ? '<input class="kpfFiltroIn" data-i="' + i + '" placeholder="filtrar" oninput="kcbmPf.filtrar(this)" style="width:100%;min-width:60px;box-sizing:border-box;padding:3px 6px;font-size:11.5px;border-radius:5px;border:1px solid var(--border);background:var(--white);color:var(--ink)">' : '') + '</th>').join('') + '</tr>';
    return '<div style="overflow:auto;max-height:calc(100vh - 150px);border:1px solid var(--border);border-radius:8px"><table data-sig="' + E(sig) + '" data-nf="' + (semFiltro ? 0 : 1) + '" style="width:100%;border-collapse:collapse"><thead style="position:sticky;top:0;z-index:3"><tr>' + cols.map(c => '<th style="' + TH + (c.r ? ';text-align:right' : '') + '">' + c.t + '</th>').join('') + '</tr>' + fil + '</thead><tbody>'
      + (linhas.length ? linhas.join('') : '<tr><td colspan="' + cols.length + '" style="padding:22px;text-align:center;color:var(--slate)">' + (vazio || 'Nada por aqui ainda.') + '</td></tr>') + '</tbody></table></div>';
  }
  const FILTROS = {};
  function aplicarFiltroTabela(t) {
    const f = FILTROS[t.getAttribute('data-sig')] || {}, ks = Object.keys(f).filter(k => f[k]);
    t.querySelectorAll('.kpfFiltroIn').forEach(inp => { const v = f[inp.getAttribute('data-i')] || ''; if (inp.value !== v) inp.value = v; });
    let visivel = true, filtrada = null; const rows = Array.from(t.tBodies[0] ? t.tBodies[0].rows : []);
    const casa = (k, txt) => norm(txt).indexOf(norm(f[k])) >= 0, R = x => R$(x);
    // Linha de fatura de cartão (data-lin = lançamentos dentro dela): o filtro de Descrição/Tipo/Valor também procura DENTRO da fatura.
    // Se só alguns lançamentos casam, a fatura aparece com o valor SÓ deles (e, se aberta, só eles aparecem).
    const reset = r => { const n = r.querySelector('.kpfFatN'), v = r.querySelector('.kpfFatV'); if (n && n.dataset.o != null) { n.textContent = n.dataset.o; delete n.dataset.o; } if (v && v.dataset.o != null) { v.textContent = v.dataset.o; v.title = v.dataset.t || ''; delete v.dataset.o; delete v.dataset.t; } };
    const dDe = f['1de'] || '', dAte = f['1ate'] || '';
    rows.forEach((r, ri) => {
      if (r.classList.contains('kpfRodape')) return;
      const sub = r.cells.length === 1 && r.cells[0].colSpan > 1;
      if (sub) { if (rows.length > 1) r.style.display = visivel ? '' : 'none'; const ins = Array.from(r.querySelectorAll('table tr')); ins.forEach((x, i) => { x.style.display = (filtrada && filtrada.ok && !filtrada.ok[i]) ? 'none' : ''; }); return; }
      filtrada = null; reset(r);
      const lin = r.getAttribute('data-lin'); let L = null; if (lin) { try { L = JSON.parse(lin); } catch (x) { L = null; } }
      const outros = ks.filter(k => ['4', '5', '6', '1de', '1ate'].indexOf(k) < 0), itemK = ks.filter(k => ['4', '5', '6'].indexOf(k) >= 0);
      let ok = outros.every(k => casa(k, r.cells[+k] ? r.cells[+k].textContent : ''));
      if (ok && (dDe || dAte)) { const dv = r.getAttribute('data-venc') || ''; if (dv && ((dDe && dv < dDe) || (dAte && dv > dAte))) ok = false; }
      if (ok && L && itemK.length) {
        const rowOk = k => casa(k, r.cells[+k] ? r.cells[+k].textContent : '');
        if (itemK.every(rowOk)) { ok = true; }   // o nome do cartão/tipo/valor da própria fatura já casa: mostra a fatura inteira
        else {
          const oks = L.map(x => itemK.every(k => rowOk(k) || (k === '4' ? casa(k, x[0]) : k === '5' ? casa(k, x[1]) : (casa(k, R(-x[2])) || casa(k, R(x[2])) || casa(k, String(x[2]).replace('.', ','))))));
          const qt = oks.filter(Boolean).length; ok = qt > 0;
          if (ok) { const soma = Math.round(L.reduce((a, x, i) => a + (oks[i] ? x[2] : 0), 0) * 100) / 100, n = r.querySelector('.kpfFatN'), v = r.querySelector('.kpfFatV');
            if (n) { n.dataset.o = n.textContent; n.textContent = qt + ' de ' + L.length + ' lançamento(s) com o filtro'; }
            if (v) { v.dataset.o = v.textContent; v.dataset.t = v.title || ''; v.textContent = R(-soma); v.title = 'Só o que casa com o filtro. Fatura inteira: ' + v.dataset.o; }
            filtrada = { ok: oks }; }
        }
      } else if (ok && itemK.length) { ok = itemK.every(k => casa(k, r.cells[+k] ? r.cells[+k].textContent : '')); }
      visivel = ok; r.style.display = visivel ? '' : 'none';
    });
  }
  function rotularTabelas() {
    try { const e = el(); if (!e) return; e.querySelectorAll('table[data-nf]').forEach(t => { const hs = Array.from(t.querySelectorAll('thead tr:first-child th')).map(h => h.textContent.trim()); t.classList.add('tabCard'); Array.from(t.tBodies[0] ? t.tBodies[0].rows : []).forEach(r => { if (r.cells.length === hs.length) Array.from(r.cells).forEach((c, i) => c.setAttribute('data-label', hs[i] || '')); }); }); } catch (x) { console.warn('rotular', x); }
  }
  const aplicarFiltros = () => { try { const e = el(); if (e) e.querySelectorAll('table[data-nf="1"]').forEach(aplicarFiltroTabela); } catch (x) { console.warn('filtros', x); } };
  const td = (v, r) => '<td style="' + TD + (r ? ';text-align:right;white-space:nowrap' : '') + '">' + v + '</td>';
  const cor = v => v < 0 ? '#dc2626' : 'var(--teal)';
  function modal(titulo, corpoHtml, aoSalvar, rotSalvar, larg) {
    let m = document.getElementById('kpfModal'); if (m) m.remove();
    m = document.createElement('div'); m.id = 'kpfModal';
    m.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.55);display:flex;align-items:flex-start;justify-content:center;padding:5vh 12px;overflow:auto';
    m.innerHTML = '<div style="background:var(--white);color:var(--ink);border:1px solid var(--border);border-radius:12px;width:100%;max-width:' + (larg || 560) + 'px;padding:16px 18px;box-shadow:0 12px 40px rgba(0,0,0,.5)"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="font-size:15px">' + titulo + '</b><button id="kpfX" style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--slate)">✕</button></div><div id="kpfCorpo">' + corpoHtml + '</div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn bo" id="kpfCancel">' + (aoSalvar ? 'Cancelar' : 'Fechar') + '</button>' + (aoSalvar ? '<button class="btn bp" id="kpfOk">' + (rotSalvar || 'Salvar') + '</button>' : '') + '</div></div>';
    document.body.appendChild(m);
    const fechar = () => { m.remove(); };
    m.querySelector('#kpfX').onclick = m.querySelector('#kpfCancel').onclick = fechar;
    if (aoSalvar) m.querySelector('#kpfOk').onclick = async () => { const r = await aoSalvar(m); if (r !== false) fechar(); };
    return m;
  }
  const campo = (rot, html, dica) => '<div style="margin-bottom:9px"><label style="font-size:11.5px;font-weight:600;color:var(--slate);display:block;margin-bottom:3px">' + rot + '</label>' + html + (dica ? '<div style="font-size:11px;color:var(--slate);margin-top:2px">' + dica + '</div>' : '') + '</div>';
  const inp = (id, v, tipo, extra) => '<input id="' + id + '" type="' + (tipo || 'text') + '" value="' + E(v == null ? '' : v) + '" style="' + IN + '" ' + (extra || '') + '>';
  const sel = (id, opts, v, extra) => '<select id="' + id + '" style="' + IN + '" ' + (extra || '') + '>' + opts.map(o => '<option value="' + E(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + E(o[1]) + '</option>').join('') + '</select>';
  const val = (m, id) => (m.querySelector('#' + id) || {}).value;
  const chk = (m, id) => !!(m.querySelector('#' + id) || {}).checked;
  // seleção de tipo de gasto/receita (cadastro universal)
  const tiposDe = nat => lerTipos().filter(t => t.natureza === nat).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const selTipo = (id, nat, atual) => { const ts = tiposDe(nat); return ts.length ? sel(id, [['', '— escolha —']].concat(ts.map(t => [t.nome, t.nome])), atual || '') + (atual && !ts.some(t => t.nome === atual) ? '<div style="font-size:11px;color:#b45309">"' + E(atual) + '" não está mais na lista de tipos.</div>' : '') : '<div style="font-size:12px;color:#b45309">Nenhum tipo de ' + nat + ' cadastrado — cadastre em “Tipos de gasto / receita” (na lista de pessoas físicas).</div><input type="hidden" id="' + id + '" value="">'; };
  const navMes = (mes) => '<div style="display:flex;align-items:center;gap:6px"><b style="min-width:150px" title="O mês vem da data lá em cima, no topo do site">' + rotMes(mes) + '</b></div>';
  // campo de pessoa (fornecedor/cliente) com sugestões do cadastro universal
  const datalistCred = (id, d) => '<datalist id="' + id + '">' + (d.cartoes || []).map(c => '<option value="' + E(c.nome) + '">Cartão de crédito</option>').join('') + (d.bancos || []).map(b => '<option value="' + E(b.nome) + '">Conta corrente</option>').join('') + lerTerceiros().filter(t => t.tipo === 'fornecedor' || t.tipo === 'ambos').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map(t => '<option value="' + E(t.nome) + '">').join('') + '</datalist>';
  const datalistTerc = (id, tipo) => '<datalist id="' + id + '">' + lerTerceiros().filter(t => t.tipo === tipo || t.tipo === 'ambos').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')).map(t => '<option value="' + E(t.nome) + '">').join('') + '</datalist>';
  function registrarTerceiro(nome, tipo) { // todo fornecedor/cliente digitado entra no cadastro universal
    nome = (nome || '').trim(); if (!nome) return; const l = lerTerceiros(), x = l.find(t => norm(t.nome) === norm(nome));
    if (!x) l.push({ id: uid(), nome, tipo }); else if (x.tipo !== tipo && x.tipo !== 'ambos') x.tipo = 'ambos'; else return;
    gravarChave('kcbm_pf_terceiros', l);
  }

  // ───────────── lista de pessoas ─────────────
  function telaLista() {
    const lista = lerLista();
    const linhas = lista.map(p => {
      const d = lerDados(p.id), m = fechMes() < mesInicio(d) ? mesInicio(d) : fechMes();
      const sp = saldoMes(d, 'pagar', m), sr = saldoMes(d, 'receber', m), SSp = saldoSerie(d), LSp = SSp.linhas.find(x => x.k === SSp.m) || { fim: 0 }, dif = LSp.fim; // Saldo total = "Saldo no fim do mês" da aba Saldo (o mesmo número)
      return '<tr style="cursor:pointer" onclick="kcbmPf.abrir(\'' + p.id + '\')"><td style="' + TD + ';font-weight:600">' + E(p.nome) + '</td>' + td(E(fmtCpf(p.cpf)) || '—') + td(R$(sp.final), 1) + td(R$(sr.final), 1) + td('<b style="color:' + (dif < 0 ? '#dc2626' : '#16a34a') + '">' + R$(dif) + '</b>', 1)
        + '<td style="' + TD + ';text-align:right;white-space:nowrap" onclick="event.stopPropagation()">' + B('Abrir', "kcbmPf.abrir('" + p.id + "')", 'bp') + ' ' + B('PDF', "kcbmPf.pdfPessoa('" + p.id + "')", 'bo', 'PDF desta pessoa (dados reais), do mês do topo') + ' ' + B('🧪 Simulação', "kcbmPf.simulacoes('" + p.id + "')", 'bo', 'Abrir uma simulação: cópia dos dados reais para testar parcelamentos sem mexer no real') + ' ' + B('✏️', "kcbmPf.editarPessoa('" + p.id + "')", 'bo', 'Editar nome/CPF') + ' ' + B('🗑', "kcbmPf.excluirPessoa('" + p.id + "')", 'bo', 'Excluir esta pessoa e todos os dados dela (pede confirmação)') + '</td></tr>';
    });
    el().innerHTML = '<div style="padding:18px 22px 40px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px"><div style="font-size:1.3rem;font-weight:700">Pessoa Física</div>'
      + '<div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">' + B('🏷 Tipos de gasto / receita', "kcbmPf.tela('tipos')") + B(ICO_DOIS + ' A quem pago / de quem recebo', "kcbmPf.tela('terceiros')") + B(ICO_UM + ' Por quem pago', "kcbmPf.tela('porquem')") + B('⬇ Exportar dados', 'kcbmPf.exportar()', 'bo', 'Baixa um arquivo com tudo deste módulo (para levar ao Fluxo PF ou guardar como backup)') + B('+ Nova pessoa física', 'kcbmPf.novaPessoa()', 'bp') + '</div></div>'
      + '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">Cadastre a pessoa e abra para lançar contas a pagar/receber, extrato, cartões e ver o saldo. Os valores são do mês do topo (' + rotMes(fechMes()) + '): tudo que ainda não foi pago ou recebido até o fim do mês, incluindo as faturas de cartão. Saldo total = o "Saldo no fim do mês" da aba Saldo de cada pessoa (parte do saldo anterior e das contas correntes; verde positivo, vermelho negativo).</div>'
      + tabela([{ t: 'Pessoa' }, { t: 'CPF' }, { t: 'Saldo a pagar', r: 1 }, { t: 'Saldo a receber', r: 1 }, { t: 'Saldo total', r: 1 }, { t: '' }], linhas, 'Nenhuma pessoa física cadastrada. Clique em "+ Nova pessoa física".') + '</div>';
  }
  function formPessoa(p) { return campo('Nome *', inp('kpfNome', p ? p.nome : '', 'text', 'maxlength="120"')) + campo('CPF', inp('kpfCpf', p ? fmtCpf(p.cpf) : '', 'text', 'inputmode="numeric" maxlength="14" placeholder="000.000.000-00"')) + campo('Observação', inp('kpfObs', p ? p.obs : '', 'text', 'maxlength="200"')); }
  function lerFormPessoa(m) {
    const nome = (val(m, 'kpfNome') || '').trim(); if (!nome) { root.toast('Informe o nome.', 'err'); return null; }
    const cpf = dig(val(m, 'kpfCpf')); if (cpf && !cpfValido(cpf) && !confirm('Esse CPF não parece válido. Salvar mesmo assim?')) return null;
    return { nome, cpf, obs: (val(m, 'kpfObs') || '').trim() };
  }
  // ── cadastros universais ──
  function telaTipos() {
    const ts = lerTipos().sort((a, b) => a.natureza.localeCompare(b.natureza) || a.nome.localeCompare(b.nome, 'pt-BR'));
    const linhas = ts.map(t => '<tr>' + td('<b>' + E(t.nome) + '</b>') + td(t.natureza === 'gasto' ? '<span style="color:#dc2626">Gasto</span>' : '<span style="color:var(--teal)">Receita</span>') + '<td style="' + TD + ';text-align:right">' + B('✏️', "kcbmPf.tipoForm('" + t.id + "')") + ' ' + B('🗑', "kcbmPf.tipoExcluir('" + t.id + "')") + '</td></tr>');
    el().innerHTML = '<div style="padding:18px 22px 40px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">' + B('← Pessoas físicas', "kcbmPf.tela('lista')") + '<div style="font-size:1.25rem;font-weight:700">🏷 Tipos de gasto / receita</div><div style="margin-left:auto">' + B('+ Novo tipo', 'kcbmPf.tipoForm()', 'bp') + '</div></div>'
      + '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">Cadastro único: vale para <b>todas as pessoas físicas</b>. Os tipos de gasto aparecem nas contas a pagar e nos gastos; os de receita, nas contas a receber e nas entradas.</div>'
      + tabela([{ t: 'Nome' }, { t: 'É' }, { t: '' }], linhas, 'Nenhum tipo cadastrado. Clique em "+ Novo tipo".') + '</div>';
  }
  function telaPorQuem() {
    const ts = lerPorQuem().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const linhas = ts.map(t => '<tr>' + td(seloPorQuem({ porQuem: t.nome })) + '<td style="' + TD + ';text-align:right">' + B('✏️', "kcbmPf.porQuemForm('" + t.id + "')") + ' ' + B('🗑', "kcbmPf.porQuemExcluir('" + t.id + "')") + '</td></tr>');
    el().innerHTML = '<div style="padding:18px 22px 40px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">' + B('← Pessoas físicas', "kcbmPf.tela('lista')") + '<div style="font-size:1.25rem;font-weight:700">' + ICO_UM + ' Por quem pago</div><div style="margin-left:auto">' + B('+ Novo', 'kcbmPf.porQuemForm()', 'bp') + '</div></div>'
      + '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">Pessoas que usam um gasto que você paga (ex.: um filho no futebol). Ao lançar uma conta a pagar você escolhe aqui, e o nome aparece como um selinho amarelo ao lado de <b>a quem pago</b>. Cadastro único para todas as pessoas.</div>'
      + tabela([{ t: 'Nome' }, { t: '' }], linhas, 'Ninguém cadastrado ainda. Clique em "+ Novo" (ou digite o nome direto ao lançar uma conta).') + '</div>';
  }
  function telaTerceiros() {
    const ts = lerTerceiros().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const linhas = ts.map(t => '<tr>' + td('<b>' + E(t.nome) + '</b>') + td({ fornecedor: 'A quem pago', cliente: 'De quem recebo', ambos: 'Os dois' }[t.tipo] || '') + td(E(t.doc || '')) + '<td style="' + TD + ';text-align:right">' + B('✏️', "kcbmPf.tercForm('" + t.id + "')") + ' ' + B('🗑', "kcbmPf.tercExcluir('" + t.id + "')") + '</td></tr>');
    el().innerHTML = '<div style="padding:18px 22px 40px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">' + B('← Pessoas físicas', "kcbmPf.tela('lista')") + '<div style="font-size:1.25rem;font-weight:700">' + ICO_DOIS + ' A quem pago / de quem recebo</div><div style="margin-left:auto">' + B('+ Novo', 'kcbmPf.tercForm()', 'bp') + '</div></div>'
      + '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">Cadastro único para todas as pessoas. Quem recebe o seu dinheiro (<b>a quem pago</b>) e quem lhe paga (<b>de quem recebo</b>) entra aqui sozinho quando você lança uma conta, e depois aparece como sugestão ao cadastrar de novo.</div>'
      + tabela([{ t: 'Nome' }, { t: 'Tipo' }, { t: 'CPF/CNPJ' }, { t: '' }], linhas, 'Ninguém cadastrado ainda.') + '</div>';
  }

  // ───────────── dentro da pessoa ─────────────
  function telaPessoa() {
    const p = pfAtual(); if (!p) { ST.pf = null; return telaLista(); }
    if (isMob() && MOB_ABAS.indexOf(ST.aba) < 0) ST.aba = 'movimentacao';
    const abas = ABAS.filter(a => !isMob() || MOB_ABAS.indexOf(a[0]) >= 0).map(a => '<button class="kpfTab" onclick="kcbmPf.aba(\'' + a[0] + '\')" style="padding:8px 14px;border:1px solid var(--border);border-bottom:' + (ST.aba === a[0] ? '3px solid var(--teal)' : '1px solid var(--border)') + ';background:' + (ST.aba === a[0] ? 'var(--white)' : 'transparent') + ';color:var(--ink);font-weight:' + (ST.aba === a[0] ? '700' : '500') + ';border-radius:8px 8px 0 0;cursor:pointer;font-size:12.5px;white-space:nowrap">' + '<span class="kpfI">' + a[1] + '</span><span class="lg"> ' + a[2] + '</span><span class="sh">' + a[3] + '</span></button>').join('');
    el().innerHTML = '<div style="padding:16px 22px 40px"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px">' + B(ehSim(ST.pf) ? '← Sair da simulação' : '← Pessoas físicas', 'kcbmPf.voltar()') + '<div style="font-size:1.25rem;font-weight:700">' + E(p.nome) + '</div><div style="font-size:12px;color:var(--slate)">' + E(fmtCpf(p.cpf)) + '</div>' + (ehSim(ST.pf) ? '' : B('🧾 Anexar nota fiscal', 'kcbmPf.notaAnexar()', 'bo soDesk', 'Anexar NFC-e / nota fiscal (XML ou PDF)')) + '</div>' + bannerSim()
      + '<div class="kpfTabs" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:12px;border-bottom:1px solid var(--border)">' + abas + '</div><div id="kpfAba">' + telaAba() + '</div></div>';
  }
  function telaAba() {
    const d = dadosAtual();
    return ({ entradas: () => abaMov(d, 'entradas'), gastos: () => abaMov(d, 'gastos'), extrato: () => abaExtrato(d), movimentacao: () => abaMovimentacao(d), pagar: () => abaTitulos(d, 'pagar'), receber: () => abaTitulos(d, 'receber'), saldo: () => abaSaldo(d), cartoes: () => abaCartoes(d), acumulado: () => abaAcumulado(d), caixa: () => abaSaldoCaixa(d), dre: () => abaDRE(d), emprestimos: () => abaContratos(d, 'emprestimo'), financiamentos: () => abaContratos(d, 'financiamento'), parcelamentos: () => abaContratos(d, 'parcelamento'), notas: () => abaNotas(d), ir: () => { const p = pfAtual(); setTimeout(function () { try { window.IrpfDecl && window.IrpfDecl.render(document.getElementById('irpfRoot'), { fixa: { id: ST.pf, nome: p ? p.nome : '' }, rootId: 'irpfRoot', semGate: true, semBarra: true }); } catch (e) { console.warn(e); } }, 0); return '<div id="irpfRoot"></div>'; }, mercado: () => abaPesqTela(pqSeed(d), ST.mercadoVis || 'pesq') }[ST.aba] || (() => ''))();
  }
  // ── Entradas / Gastos ──
  function abaMov(d, tipo) {
    const ent = tipo === 'entradas', mes = fechMes(), itens = (d[tipo] || []).filter(x => x.data.slice(0, 7) === mes).sort((a, b) => a.data.localeCompare(b.data));
    const total = itens.reduce((a, x) => a + cents(x.valor), 0) / 100;
    const linhas = itens.map(x => '<tr>' + td(br(x.data)) + td(E(x.descricao)) + td(E(x.categoria || '')) + td(E(x.banco || '')) + td(R$(x.valor), 1) + td(x.extratoId ? '<span title="Veio do extrato">🏦</span>' : '') + '<td style="' + TD + ';text-align:right">' + B('✏️', "kcbmPf.movForm('" + tipo + "','" + x.id + "')") + ' ' + B('🗑', "kcbmPf.movExcluir('" + tipo + "','" + x.id + "')") + '</td></tr>');
    return '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px">' + navMes(mes, 'kcbmPf.mesLista') + '<div style="margin-left:auto">' + B(ent ? '+ Nova entrada' : '+ Novo gasto', "kcbmPf.movForm('" + tipo + "')", 'bp') + '</div></div>'
      + tabela([{ t: 'Data' }, { t: 'Descrição' }, { t: ent ? 'Tipo de receita' : 'Tipo de gasto' }, { t: 'Banco' }, { t: 'Valor', r: 1 }, { t: '' }, { t: '' }], linhas, ent ? 'Nenhuma entrada neste mês.' : 'Nenhum gasto neste mês.')
      + '<div style="text-align:right;font-weight:700;margin-top:8px">Total do mês: <span style="color:' + (ent ? 'var(--teal)' : '#dc2626') + '">' + R$(total) + '</span></div>';
  }
  // ── Extrato bancário ──
  // ── Bancos (cardzinhos do Extrato): símbolo, agência/conta (opcional) e saldo inicial. O PDF NÃO é guardado: só as linhas viram tabela. ──
  const BANCOS_TIPOS = [['caixa', 'Caixa Econômica'], ['bradesco', 'Bradesco'], ['bb', 'Banco do Brasil'], ['itau', 'Itaú'], ['santander', 'Santander'], ['nubank', 'Nubank'], ['inter', 'Inter'], ['c6', 'C6 Bank'], ['mercadopago', 'Mercado Pago'], ['brb', 'BRB'], ['digio', 'Digio'], ['next', 'Next'], ['picpay', 'PicPay'], ['sicoob', 'Sicoob'], ['sicredi', 'Sicredi'], ['btg', 'BTG Pactual'], ['xp', 'XP'], ['safra', 'Safra'], ['pagbank', 'PagBank'], ['neon', 'Neon'], ['original', 'Banco Original'], ['outro', 'Outro']];
  const bancoTipoDe = nome => { const n = String(nome || '').toLowerCase(); return /caixa/.test(n) ? 'caixa' : /bradesco/.test(n) ? 'bradesco' : /brasil|^bb$/.test(n) ? 'bb' : /ita[uú]/.test(n) ? 'itau' : /santander/.test(n) ? 'santander' : /nubank/.test(n) ? 'nubank' : /inter/.test(n) ? 'inter' : /c6/.test(n) ? 'c6' : /mercado *pago/.test(n) ? 'mercadopago' : /(^|[^a-z0-9])brb([^a-z0-9]|$)/.test(n) ? 'brb' : /digio/.test(n) ? 'digio' : /next/.test(n) ? 'next' : /picpay/.test(n) ? 'picpay' : /sicoob/.test(n) ? 'sicoob' : /sicredi/.test(n) ? 'sicredi' : /btg/.test(n) ? 'btg' : /(^|[^a-z0-9])xp([^a-z0-9]|$)/.test(n) ? 'xp' : /safra/.test(n) ? 'safra' : /pagbank|pagseguro/.test(n) ? 'pagbank' : /neon/.test(n) ? 'neon' : /original/.test(n) ? 'original' : 'outro'; };
  // logos que já têm forma/cor própria: no tema escuro a parte branca ao redor some (fica da cor do cartão)
  const LOGO_PROPRIO = ['brb', 'itau', 'inter', 'picpay', 'nubank', 'bradesco', 'digio', 'caixa'];
  const LOGOS_OFICIAIS = ['caixa', 'bradesco', 'bb', 'itau', 'santander', 'nubank', 'inter', 'c6', 'mercadopago', 'brb', 'digio', 'picpay', 'sicoob', 'sicredi', 'btg', 'xp', 'safra', 'pagbank', 'neon', 'original'];
  // Administrador do cartão (banco ou loja): o logo dele aparece no cartão; a bandeira (Visa/Master…) fica numa linha embaixo.
  // Bancos usam assets/bancos/<id>.png; lojas usam assets/emissores/<id>.png (troque o arquivo pelo logo oficial quando quiser).
  const EMISSORES = [['bradesco', 'Bradesco', 'b'], ['nubank', 'Nubank', 'b'], ['itau', 'Itaú', 'b'], ['santander', 'Santander', 'b'], ['bb', 'Banco do Brasil', 'b'], ['caixa', 'Caixa', 'b'], ['inter', 'Inter', 'b'], ['c6', 'C6 Bank', 'b'], ['mercadopago', 'Mercado Pago', 'b'], ['brb', 'BRB', 'b'], ['digio', 'Digio', 'b'], ['picpay', 'PicPay', 'b'], ['carrefour', 'Carrefour', 'e'], ['renner', 'Renner', 'e'], ['marisa', 'Marisa', 'e'], ['vestcasa', 'Vest Casa', 'e'], ['dmcard', 'DM Card', 'e'], ['maiscard', 'Cartão Mais', 'e'], ['dibs', 'Dibs', 'e'], ['negreiros', 'Mercado Negreiros', 'e'], ['fernando', 'Armarinhos Fernando', 'e'], ['amazon', 'Amazon', 'e'], ['infinitepay', 'InfinitePay', 'e'], ['capay', 'C&A Pay', 'e'], ['assai', 'Assaí', 'e'], ['extra', 'Extra', 'e'], ['besni', 'Besni', 'e'], ['torra', 'Torra', 'e'], ['americanas', 'Americanas', 'e'], ['outro', 'Outro', '']];
  const emissorDe = c => { if (!c) return ''; if (c.emissor) return c.emissor; const n = norm(c.nome || ''), pal = x => new RegExp('(^|[^a-z0-9])' + x + '([^a-z0-9]|$)').test(n); return /assai|passai/.test(n) ? 'assai' : /(^|[^a-z0-9])extra([^a-z0-9]|$)/.test(n) ? 'extra' : /besni/.test(n) ? 'besni' : /americanas/.test(n) ? 'americanas' : /torra/.test(n) ? 'torra' : /bradesco/.test(n) ? 'bradesco' : (/nubank/.test(n) || pal('nu')) ? 'nubank' : /itau/.test(n) ? 'itau' : /santander/.test(n) ? 'santander' : (/brasil/.test(n) || pal('bb')) ? 'bb' : /caixa/.test(n) ? 'caixa' : pal('inter') ? 'inter' : pal('c6') ? 'c6' : /mercado *pago/.test(n) ? 'mercadopago' : pal('brb') ? 'brb' : /digio/.test(n) ? 'digio' : /picpay/.test(n) ? 'picpay' : /carrefour/.test(n) ? 'carrefour' : /renner/.test(n) ? 'renner' : /marisa/.test(n) ? 'marisa' : /vest *casa/.test(n) ? 'vestcasa' : (pal('dm') || /dm *card/.test(n)) ? 'dmcard' : /mais/.test(n) ? 'maiscard' : /dibs/.test(n) ? 'dibs' : /negreiros/.test(n) ? 'negreiros' : /fernando/.test(n) ? 'fernando' : /amazon/.test(n) ? 'amazon' : /infinite *pay/.test(n) ? 'infinitepay' : /(^|[^a-z0-9])c *& *a([^a-z0-9]|$)/.test(n) ? 'capay' : ''; };
  const imagemDe = c => { if (!c) return ''; if (c.imagem) return c.imagem; const n = norm(c.nome || ''); if (emissorDe(c) === 'nubank' && /master/i.test(c.bandeira || '')) return 'assets/cartoes/nubank-mastercard.webp?v=1'; if (emissorDe(c) === 'caixa' && /visa/i.test(c.bandeira || '')) return 'assets/cartoes/caixa-visa.webp?v=1'; if (emissorDe(c) === 'brb' && /visa/i.test(c.bandeira || '')) return 'assets/cartoes/brb-visa.webp?v=2'; if (emissorDe(c) === 'digio' && /visa/i.test(c.bandeira || '')) return 'assets/cartoes/digio-visa.webp?v=2'; if (emissorDe(c) === 'amazon' && /master/i.test(c.bandeira || '')) return 'assets/cartoes/amazon-mastercard.webp?v=3'; if (emissorDe(c) === 'besni') return 'assets/cartoes/besni.webp?v=2'; if (emissorDe(c) === 'infinitepay') return 'assets/cartoes/infinitepay-mastercard.webp?v=1'; if (emissorDe(c) === 'capay') return 'assets/cartoes/capay.webp?v=1'; if (emissorDe(c) === 'negreiros') return 'assets/cartoes/negreiros.webp?v=4'; if (emissorDe(c) === 'vestcasa') return 'assets/cartoes/vestcasa.webp?v=7'; if (emissorDe(c) === 'fernando') return 'assets/cartoes/fernando.webp?v=1'; if (emissorDe(c) === 'dmcard') return 'assets/cartoes/dmcard.webp?v=2'; if (emissorDe(c) === 'renner') return 'assets/cartoes/renner.webp?v=1'; if (emissorDe(c) === 'marisa') return 'assets/cartoes/marisa.webp?v=1'; if (emissorDe(c) === 'dibs') return 'assets/cartoes/dibs.webp?v=1'; if (emissorDe(c) === 'maiscard') return 'assets/cartoes/maiscard.webp?v=4'; if (emissorDe(c) === 'carrefour') return 'assets/cartoes/carrefour.webp?v=3'; return /bradesco/.test(n) && /disney/.test(n) ? 'assets/cartoes/bradesco-disney.webp?v=5' : (/bradesco/.test(n) && /(^|[^a-z0-9])neo([^a-z0-9]|$)/.test(n) ? 'assets/cartoes/bradesco-neo.webp?v=5' : ''); };
  function emissorLogo(id, z) {
    z = z || 24; const e = EMISSORES.find(x => x[0] === id);
    if (!e || e[2] === '') return bancoLogo('outro', z);
    if (e[2] === 'b') return bancoLogo(id, z);
    if (id === 'fernando') return '<img src="assets/emissores/fernando.png?v=2" height="' + z + '" alt="' + E(e[1]) + '" style="flex:none;height:' + z + 'px;width:auto;border-radius:5px;background:#fff;padding:2px 4px">'; // logo largo (não é quadrado)
    if (['assai', 'extra', 'besni', 'torra', 'americanas'].includes(id)) return '<img src="assets/emissores/' + id + '.svg?v=2" width="' + z + '" height="' + z + '" alt="' + E(e[1]) + '" style="flex:none;border-radius:7px;object-fit:contain">';
    return '<img src="assets/emissores/' + id + '.png?v=2" width="' + z + '" height="' + z + '" alt="' + E(e[1]) + '" style="flex:none;border-radius:7px;background:#fff;object-fit:contain">';
  }
  function bancoLogo(tipo, z) {
    z = z || 34;
    if (LOGOS_OFICIAIS.indexOf(tipo) >= 0) return '<img class="' + (LOGO_PROPRIO.indexOf(tipo) >= 0 ? 'kpfLP' : '') + '" src="assets/bancos/' + tipo + '.svg?v=2" onerror="this.onerror=null;this.src=\'assets/bancos/' + tipo + '.png\'" width="' + z + '" height="' + z + '" alt="" style="flex:none;border-radius:9px;background:#fff;object-fit:contain">';
    const sv = (bg, inner) => '<svg width="' + z + '" height="' + z + '" viewBox="0 0 40 40" style="flex:none;border-radius:9px"><rect width="40" height="40" rx="9" fill="' + bg + '"/>' + inner + '</svg>';
    const txt = (t, c, fs) => '<text x="20" y="26" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="' + (fs || 15) + '" fill="' + (c || '#fff') + '">' + t + '</text>';
    if (tipo === 'caixa') return sv('#005CA9', '<path d="M9 9 L18 20 L9 31 L15 31 L21 23.5 L27 31 L33 31 L24 20 L33 9 L27 9 L21 16.5 L15 9 Z" fill="#fff"/><path d="M21 16.5 L27 9 L33 9 L24 20 L21 16.5Z" fill="#F7941D"/>');
    if (tipo === 'bradesco') return sv('#CC092F', '<rect x="8" y="12" width="24" height="17" rx="2" fill="#fff"/><path d="M8 12 L20 5 L32 12Z" fill="#fff"/><rect x="12" y="16" width="3" height="9" fill="#CC092F"/><rect x="18.5" y="16" width="3" height="9" fill="#CC092F"/><rect x="25" y="16" width="3" height="9" fill="#CC092F"/>');
    if (tipo === 'bb') return sv('#FCFC30', txt('BB', '#0038A8', 17));
    if (tipo === 'itau') return sv('#EC7000', txt('itaú', '#fff', 12));
    if (tipo === 'santander') return sv('#EC0000', txt('S', '#fff', 20));
    if (tipo === 'nubank') return sv('#8A05BE', txt('nu', '#fff', 17));
    if (tipo === 'inter') return sv('#FF7A00', txt('inter', '#fff', 11));
    if (tipo === 'c6') return sv('#242424', txt('C6', '#fff', 16));
    const mapa = { mercadopago: ['#009EE3', 'MP', '#fff', 16], brb: ['#0033A0', 'BRB', '#fff', 13], digio: ['#0A2A6B', 'digio', '#00D1FF', 10], next: ['#00FF5F', 'next', '#000', 12], picpay: ['#11C76F', 'Pic', '#fff', 13], sicoob: ['#003641', 'sicoob', '#7DB61C', 9], sicredi: ['#3FA110', 'Sic', '#fff', 14], btg: ['#001E50', 'BTG', '#fff', 13], xp: ['#000', 'XP', '#FFD400', 17], safra: ['#001A4D', 'Safra', '#fff', 10], pagbank: ['#1BB99A', 'Pag', '#fff', 13], neon: ['#00E5E5', 'neon', '#000', 11], original: ['#00A857', 'Orig', '#fff', 11] };
    if (mapa[tipo]) return sv(mapa[tipo][0], txt(mapa[tipo][1], mapa[tipo][2], mapa[tipo][3]));
    return sv('#52525B', '<path d="M8 16 L20 8 L32 16Z M10 18 H30 V20 H10Z M12 21 H15 V30 H12Z M18.5 21 H21.5 V30 H18.5Z M25 21 H28 V30 H25Z M9 31 H31 V33 H9Z" fill="#fff"/>');
  }
  // Cartão InfinitePay (pedido do dono 18/11/2026): criado uma vez só — Mastercard, limite R$ 500, fecha dia 21 e vence dia 26.
  function garantirInfinitePay(d) {
    if (d.infinitepaySemeado) return false; d.infinitepaySemeado = true; if (!Array.isArray(d.cartoes)) d.cartoes = [];
    if (!d.cartoes.some(c => /infinite *pay/.test(norm(c.nome || '')))) d.cartoes.push({ id: uid(), nome: 'InfinitePay', bandeira: 'Mastercard', cor: '', limite: 500, limiteCom: '', mesmoDia: false, fechamento: 21, vencimento: 26, emissor: 'infinitepay', imagem: '', taxaUso: false, taxaUsoValor: 0, anuidade: false, anuidadeValor: 0, taxaIgnorar: [] });
    return true;
  }
  // acha/cria bancos a partir do que já existe no extrato; semeia o Bradesco para quem já usa a Caixa (pedido do dono). Só roda uma vez por pessoa.
  function garantirBancos(d) {
    let mu = false; if (!Array.isArray(d.bancos)) { d.bancos = []; mu = true; }
    (d.extrato || []).forEach(l => {
      if (l.bancoId && d.bancos.some(b => b.id === l.bancoId)) return;
      const nome = (l.banco || '').trim() || 'Banco'; let b = d.bancos.find(x => norm(x.nome) === norm(nome));
      if (!b) { b = { id: uid(), tipo: bancoTipoDe(nome), nome, agencia: '', conta: '', saldoIni: 0, saldoIniData: '' }; d.bancos.push(b); }
      l.bancoId = b.id; mu = true;
    });
    if (!d.bancosSemeados) {
      d.bancosSemeados = true; mu = true;
      const cx = d.bancos.find(b => b.tipo === 'caixa');
      if (cx) {
        if (!cx.agencia && !cx.conta) { cx.agencia = '3053'; cx.conta = 'op. 3701 · 000599919528-0'; }
        if (!d.bancos.some(b => b.tipo === 'bradesco')) d.bancos.push({ id: uid(), tipo: 'bradesco', nome: 'Bradesco', agencia: '3980', conta: '613583-8', saldoIni: 0, saldoIniData: '' });
      }
    }
    return mu;
  }
  const saldoBanco = (d, b, mes) => { const fim = mes + '-31'; let s0 = cents(b.saldoIni || 0); (d.extrato || []).forEach(l => { if (l.bancoId === b.id && l.data <= fim && (!b.saldoIniData || l.data > b.saldoIniData)) s0 += cents(l.valor); }); return s0 / 100; };
  // Uma linha só, com setas para os lados (rolar). Guarda a posição para não voltar ao início ao redesenhar.
  function carrossel(id, html) {
    const seta = (lado, txt, dir) => '<button type="button" class="btn bo kpfSeta" aria-label="' + (dir < 0 ? 'Anterior' : 'Próximo') + '" style="position:absolute;' + lado + ':0;top:50%;transform:translateY(-50%);z-index:5;width:34px;height:34px;padding:0;border-radius:50%;font-size:20px;line-height:1;box-shadow:0 2px 10px rgba(0,0,0,.35)" onclick="kcbmPf.rolar(\'' + id + '\',' + dir + ')">' + txt + '</button>';
    return '<div style="position:relative">' + seta('left', '‹', -1) + '<div id="' + id + '" class="kpfCarr" onscroll="kcbmPf.scr(this)" style="display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x proximity;padding:4px 2px 10px;margin:0 46px">' + html + '</div>' + seta('right', '›', 1) + '</div>';
  }
  function restaurarCarrosseis() { try { const e = el(); if (!e) return; e.querySelectorAll('.kpfCarr').forEach(c => { const v = ST.scr[c.id]; if (v) { c.style.scrollBehavior = 'auto'; c.scrollLeft = v; c.style.scrollBehavior = ''; } }); } catch (x) {} }
  function abaBancos(d) {
    const mes = fechMes(), sel = ST.bancoSel || '';
    const cards = (d.bancos || []).map(b => {
      const ls = (d.extrato || []).filter(l => l.bancoId === b.id && l.data.slice(0, 7) === mes), ent = ls.filter(l => l.valor > 0).reduce((a, l) => a + cents(l.valor), 0) / 100, sai = ls.filter(l => l.valor < 0).reduce((a, l) => a + cents(l.valor), 0) / 100, pend = ls.filter(l => !l.baixa && !l.classe).length, ign = b.saldoIniData ? ls.filter(l => l.data <= b.saldoIniData) : [], tp = transfPendentes(d, b.id), on = sel === b.id, sd = saldoBanco(d, b, mes), sa = saldoBanco(d, b, somaMes(mes, -1));
      return '<div draggable="true" ondragstart="kcbmPf.arrastarIni(event,\'banco\',\'' + b.id + '\')" ondragend="kcbmPf.arrastarFim(event)" ondragover="kcbmPf.arrastarSobre(event,\'banco\')" ondrop="kcbmPf.soltar(event,\'banco\',\'' + b.id + '\')" onclick="kcbmPf.bancoSel(\'' + b.id + '\')" style="cursor:grab;min-width:230px;flex:0 0 270px;scroll-snap-align:start;position:relative;border:' + (on ? '3px solid var(--teal)' : '2px solid var(--border)') + ';border-radius:12px;padding:11px 13px;background:var(--white)"><div style="display:flex;align-items:center;gap:10px">' + bancoLogo(b.tipo, 34) + '<div style="flex:1;min-width:0"><b>' + E(b.nome) + '</b>' + ((b.agencia || b.conta) ? '<div style="font-size:11.5px;color:var(--slate)">' + (b.agencia ? 'Ag. ' + E(b.agencia) : '') + (b.agencia && b.conta ? ' · ' : '') + (b.conta ? 'Conta ' + E(b.conta) : '') + '</div>' : '') + '</div><span class="kpfEdit" onclick="event.stopPropagation()">' + B('✏️', "kcbmPf.bancoForm('" + b.id + "')", 'bo', 'Editar banco') + '</span></div>'
        + '<div style="font-size:12.5px;line-height:1.55;margin-top:6px">'
          + '<div style="display:flex;justify-content:space-between;gap:8px"><span>Saldo inicial <span style="color:var(--slate);font-size:11px">(' + ((b.saldoIniData && b.saldoIniData.slice(0, 7) === somaMes(mes, -1)) ? br(b.saldoIniData) : 'início de ' + mes.slice(5, 7) + '/' + mes.slice(0, 4)) + ')</span></span><b style="color:' + cor(sa) + '">' + R$(sa) + '</b></div>'
          + '<div style="display:flex;justify-content:space-between;gap:8px"><span>Entradas</span><b style="color:var(--teal)">' + R$(ent) + '</b></div>'
          + '<div style="display:flex;justify-content:space-between;gap:8px"><span>Saídas</span><b style="color:#dc2626">' + R$(sai) + '</b></div>'
          + '<div style="display:flex;justify-content:space-between;gap:8px;color:#b45309"><span>Lançamentos pendentes</span><b>' + pend + '</b></div>'
          + (ign.length ? '<div style="margin-top:3px;padding:3px 7px;border-radius:7px;background:#fde047;color:#422006;font-weight:700;font-size:11.5px" title="O saldo inicial vale até o fim da data dele; o que tem data igual ou anterior já é considerado dentro dele. Se o movimento foi feito DEPOIS de você informar o saldo, edite o banco e volte a data do saldo inicial para o dia anterior.">⚠ ' + ign.length + ' movimento(s) (' + R$(ign.reduce((a, l) => a + l.valor, 0)) + ') com data até ' + br(b.saldoIniData) + ' NÃO entram no saldo — editar o banco (✏️) se foram feitos depois do saldo</div>' : '')
          + (tp.length ? '<div style="margin-top:3px;padding:3px 7px;border-radius:7px;background:#fde047;color:#422006;font-weight:700;font-size:11.5px" title="Uma transferência saiu ou entrou em outro banco e ainda não foi conciliada aqui">↔ Transferência entre contas pendente: ' + tp.length + ' (' + R$(tp.reduce((a, l) => a + Math.abs(l.valor), 0)) + ')</div>' : '')
          + '<div style="display:flex;justify-content:space-between;gap:8px;border-top:1px solid var(--border);margin-top:3px;padding-top:3px"><span><b>Saldo corrente</b> <span style="color:var(--slate);font-size:11px">(' + mes.slice(5, 7) + '/' + mes.slice(0, 4) + ')</span></span><b style="color:' + cor(sd) + '">' + R$(sd) + '</b></div>'
        + '</div></div>';
    }).join('');
    return (cards ? carrossel('kpfCarBancos', cards) : '') + '<div style="margin:0 0 14px">' + B('Adicionar banco', 'kcbmPf.bancoForm()', 'bp') + '</div>'
      + ((d.bancos || []).length ? '<div style="font-size:12px;color:var(--slate);margin:-4px 0 10px">Clique no banco para ver o extrato dele no mês. ' + (sel ? '' : '<b>Nenhum selecionado: mostrando todos.</b> ') + (sel ? B('Ver todos', "kcbmPf.bancoSel('')") : '') + '</div>' : '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">Adicione o seu primeiro banco para importar extratos.</div>');
  }
  function abaExtrato(d) { return abaBancos(d) + abaExtratoLista(d); }
  // saldo da conta depois de cada linha do extrato (saldo inicial + lançamentos depois da data do saldo inicial, na ordem do extrato)
  function saldosCorrentes(d, sel) {
    const out = {}, bs = d.bancos || [];
    if (sel) { // um banco: saldo só dele
      const b = bs.find(x => x.id === sel); if (!b) return out; let s0 = cents(b.saldoIni || 0);
      (d.extrato || []).filter(l => l.bancoId === b.id).sort((a, c) => a.data.localeCompare(c.data) || (a.criado || 0) - (c.criado || 0)).forEach(l => { if (b.saldoIniData && l.data <= b.saldoIniData) { out[l.id] = null; return; } s0 += cents(l.valor); out[l.id] = s0 / 100; });
      return out;
    }
    // todos os bancos juntos: saldo consolidado (soma dos saldos iniciais + todas as linhas, na ordem em que aparecem)
    let s0 = bs.reduce((a, b) => a + cents(b.saldoIni || 0), 0);
    (d.extrato || []).slice().sort((a, c) => a.data.localeCompare(c.data) || (a.criado || 0) - (c.criado || 0)).forEach(l => {
      const b = bs.find(x => x.id === l.bancoId); if (b && b.saldoIniData && l.data <= b.saldoIniData) { out[l.id] = null; return; }
      if (!(l.classe && l.classe.tipo === 'transferencia')) s0 += cents(l.valor); // transferência entre contas suas não muda o saldo consolidado
      out[l.id] = s0 / 100;
    });
    return out;
  }
  function abaExtratoLista(d) {
    const mes = fechMes(), itens = (d.extrato || []).filter(x => x.data.slice(0, 7) === mes && (!ST.bancoSel || x.bancoId === ST.bancoSel)).sort((a, b) => a.data.localeCompare(b.data) || (a.criado || 0) - (b.criado || 0));
    const ent = itens.filter(x => x.valor > 0).reduce((a, x) => a + cents(x.valor), 0) / 100, sai = itens.filter(x => x.valor < 0).reduce((a, x) => a + cents(x.valor), 0) / 100;
    const sc = saldosCorrentes(d, ST.bancoSel || ''), mesAnt = somaMes(mes, -1);
    const antLin = (d.bancos || []).filter(b => !ST.bancoSel || b.id === ST.bancoSel).filter(b => Number(b.saldoIni) || (d.extrato || []).some(l => l.bancoId === b.id && l.data.slice(0, 7) <= mesAnt)).map(b => {
      const v = saldoBanco(d, b, mesAnt), rot = (b.saldoIniData && b.saldoIniData.slice(0, 7) === mesAnt) ? 'Saldo inicial em ' + br(b.saldoIniData) : 'Saldo anterior (fim de ' + rotMes(mesAnt) + ')';
      return '<tr style="background:rgba(127,127,127,.10);font-style:italic"><td style="' + TD + '"></td>' + td(br(mes + '-01')) + td(E(b.nome)) + td(rot) + td('') + '<td style="' + TD + ';text-align:right;white-space:nowrap;font-weight:700;color:' + cor(v) + '">' + R$(v) + '</td>' + td('') + td('') + '</tr>';
    });
    if (!ST.bancoSel && antLin.length > 1) { const tot = (d.bancos || []).reduce((a, b) => a + cents(saldoBanco(d, b, mesAnt)), 0) / 100; antLin.push('<tr style="background:rgba(127,127,127,.18);font-style:italic;font-weight:700"><td style="' + TD + '"></td>' + td(br(mes + '-01')) + td('Todos os bancos') + td('Saldo inicial juntos') + td('') + '<td style="' + TD + ';text-align:right;white-space:nowrap;color:' + cor(tot) + '">' + R$(tot) + '</td>' + td('') + td('') + '</tr>'); }
    const linhas = antLin.concat(itens.map(x => {
      const lanc = lancamentoTexto(x, x.banco), pend = !lanc;
      return '<tr>' + '<td style="' + TD + '">' + (pend ? '<input type="checkbox" class="kpfSelL" data-id="' + x.id + '">' : '') + '</td>' + td(br(x.data)) + td(E(x.banco || '')) + td(E(x.hist)) + '<td style="' + TD + ';text-align:right;white-space:nowrap;color:' + cor(x.valor) + '">' + R$(x.valor) + '</td>' + '<td style="' + TD + ';text-align:right;white-space:nowrap;font-weight:600;color:' + (sc[x.id] == null ? 'var(--slate)' : cor(sc[x.id])) + '">' + (sc[x.id] == null ? '' : R$(sc[x.id])) + '</td>'
        + td(pend ? '<span style="color:#b45309">— pendente —</span>' : '<span style="font-size:11.5px">' + E(lanc) + '</span>') + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + (pend ? B('Baixar / classificar', "kcbmPf.extratoBaixar('" + x.id + "')", 'bp') : B('↩ Desfazer', "kcbmPf.extratoDesfazer('" + x.id + "')")) + ' ' + B('🗑', "kcbmPf.extratoExcluir('" + x.id + "')") + '</td></tr>';
    }));
    return '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px">' + navMes(mes, 'kcbmPf.mesLista') + '<div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">' + B('📄 Importar extrato (PDF)', 'kcbmPf.importarPdf()', 'bp', 'Sobe o PDF do extrato; o site lê e você classifica') + B('± Ajuste', 'kcbmPf.extratoForm()', 'bo', 'Ajusta o saldo do banco (entrada ou saída). Gastos e receitas se lançam na Movimentação.') + B('⇄ Transferência entre contas', 'kcbmPf.extratoTransf()', 'bo', 'Passa dinheiro de um banco seu para outro (ex.: Bradesco → Caixa), lançando saída e entrada já amarradas') + B('⚡ Baixa automática', 'kcbmPf.baixaAuto()', 'bo', 'Dá baixa nas contas cujo valor e vencimento batem com a linha do extrato') + B('✔ Classificar selecionadas', 'kcbmPf.extratoLote()', 'bo', 'Classifica várias linhas pendentes de uma vez') + '</div></div>'
      + (d.bancos || []).filter(b => (!ST.bancoSel || b.id === ST.bancoSel) && transfPendentes(d, b.id).length).map(b => '<div style="border:1px solid #eab308;background:rgba(253,224,71,.18);border-radius:8px;padding:8px 12px;margin-bottom:8px;font-size:12.5px"><b>↔ Transferência entre contas pendente no ' + E(b.nome) + ':</b> ' + transfPendentes(d, b.id).map(l => R$(Math.abs(l.valor)) + ' em ' + br(l.data) + ' (' + (l.valor < 0 ? 'saiu d' : 'entrou n') + 'o ' + E(l.banco || '') + ')').join(' · ') + '. Localize a linha correspondente aqui e classifique como transferência entre contas (ou lance à mão).</div>').join('')
      + '<div style="font-size:12px;color:var(--slate);margin-bottom:8px">Cada linha do extrato forma um <b>lançamento contábil</b>: dar baixa numa conta a pagar/receber, ou classificar como gasto/entrada (com o tipo cadastrado). Valor positivo = entrada; negativo = saída.</div>'
      + tabela([{ t: '<input type="checkbox" onchange="document.querySelectorAll(\'.kpfSelL\').forEach(c=>c.checked=this.checked)" title="Marcar todas as pendentes">' }, { t: 'Data' }, { t: 'Banco' }, { t: 'Histórico' }, { t: 'Valor', r: 1 }, { t: 'Saldo', r: 1 }, { t: 'Lançamento contábil' }, { t: '' }], linhas, 'Nenhuma linha de extrato neste mês.')
      + '<div style="text-align:right;margin-top:8px;font-size:13px">Entradas <b style="color:var(--teal)">' + R$(ent) + '</b> · Saídas <b style="color:#dc2626">' + R$(sai) + '</b> · Resultado <b>' + R$(ent + sai) + '</b></div>';
  }
  // ── Baixa automática: linha do extrato que paga exatamente o valor de algo que vencia no dia (ou até 3 dias antes). Inclui faturas de cartão. ──
  function baixaAutomatica(dd) {
    let n = 0;
    (dd.extrato || []).slice().sort((a, b) => a.data.localeCompare(b.data)).forEach(l => {
      if (l.baixa || l.classe || !l.valor) return; const sai = l.valor < 0, tipo = sai ? 'pagar' : 'receber', alvo = cents(Math.abs(l.valor)), cand = [];
      (dd[tipo] || []).forEach(it => { if (it.forma === 'cartao') return; (it.parcelas || []).forEach(p => { if (!p.pago && cents(p.valor) === alvo) cand.push({ venc: p.venc, itens: [{ it, p }] }); }); });
      if (sai) (dd.cartoes || []).forEach(c => faturasDoCartao(dd, c.id).forEach(f => { if (f.aberto > 0.004 && cents(f.aberto) === alvo) cand.push({ venc: f.venc, itens: f.linhas.filter(x => !x.p.pago).map(x => ({ it: x.item, p: x.p })) }); }));
      let ok = cand.filter(c => c.venc === l.data); if (!ok.length) ok = cand.filter(c => c.venc < l.data && c.venc >= dataMaisDias(l.data, -3));
      if (ok.length !== 1) return;
      l.baixa = []; ok[0].itens.forEach(x => { x.p.pago = true; x.p.dataPago = l.data; x.p.extratoId = l.id; l.baixa.push({ tipo, itemId: x.it.id, n: x.p.n }); }); n++;
    });
    return n;
  }
  // ── Movimentação: tudo que vence no mês do topo (a pagar e a receber), com baixa; fatura de cartão em uma linha que abre e fecha ──
  // ── Acumulado: resultado por ano (5 anos, abre um novo a cada virada do calendário real) e movimento mês a mês ──
  // Conta cada parcela de conta a pagar/receber pela data de vencimento (compra no cartão entra na data da fatura) + entradas/gastos avulsos (inclui os classificados do extrato).
  function movimentosAno(d) {
    const out = [];
    [['pagar', 'fornecedor'], ['receber', 'cliente']].forEach(([tipo, campo]) => (d[tipo] || []).forEach(it => (it.parcelas || []).forEach(p => {
      if (!p.venc || it.quitaDivida) return; out.push({ data: p.venc, rec: tipo === 'receber', tipo: String(it.tipo || '').trim() || 'Sem tipo', porQuem: it.porQuem || '', nome: String(it[campo] || '') + (it.parcelado ? ' (' + p.n + '/' + it.n + ')' : '') + (it.forma === 'cartao' ? ' · cartão' : ''), valor: Number(p.valor) || 0, pago: !!p.pago });
    })));
    (d.entradas || []).forEach(x => { if (x.data) out.push({ data: x.data, rec: true, tipo: String(x.categoria || '').trim() || 'Sem tipo', nome: String(x.descricao || x.categoria || ''), valor: Math.abs(Number(x.valor) || 0), pago: true }); });
    (d.gastos || []).forEach(x => { if (x.data) out.push({ data: x.data, rec: false, tipo: String(x.categoria || '').trim() || 'Sem tipo', nome: String(x.descricao || x.categoria || ''), valor: Math.abs(Number(x.valor) || 0), pago: true }); });
    return out;
  }
  // ── DRE: receitas e gastos por TIPO, no mês do topo e acumulados (no ano até o mês, ou desde o início) ──
  // Conta pela data de vencimento, igual à aba Acumulado; compra no cartão entra pelo tipo da compra (não pelo pagamento da fatura).
  function abaDRE(d) {
    const ref = fechMes(), ano = ref.slice(0, 4), tudo = ST.dreModo === 'tudo';
    const mov = movimentosAno(d), ini = tudo ? '0000-00' : ano + '-01', fimMes = ref;
    const noMes = mov.filter(m => m.data.slice(0, 7) === ref), acum = mov.filter(m => { const k = m.data.slice(0, 7); return k >= ini && k <= fimMes; });
    const soma = (ls, rec) => ls.filter(m => m.rec === rec).reduce((a, m) => a + cents(m.valor), 0) / 100;
    const grupos = rec => { const g = {}; acum.filter(m => m.rec === rec).forEach(m => { (g[m.tipo] = g[m.tipo] || []).push(m); }); return Object.keys(g).map(t => ({ tipo: t, linhas: g[t].sort((a, b) => a.data.localeCompare(b.data)), acum: g[t].reduce((a, m) => a + cents(m.valor), 0) / 100, mes: g[t].filter(m => m.data.slice(0, 7) === ref).reduce((a, m) => a + cents(m.valor), 0) / 100 })).sort((a, b) => b.acum - a.acum); };
    const gr = grupos(true), gg = grupos(false), totRecA = soma(acum, true), totGasA = soma(acum, false), totRecM = soma(noMes, true), totGasM = soma(noMes, false);
    const pct = (v, base) => base > 0.004 ? (v / base * 100).toFixed(1).replace('.', ',') + '%' : '—';
    const linhaTipo = (g, rec) => {
      const k = (rec ? 'r|' : 'g|') + g.tipo, ab = !!ST.dreAberto[k], cor1 = rec ? 'var(--teal)' : '#dc2626';
      let h = '<tr style="cursor:pointer" onclick="kcbmPf.dreAbrir(\'' + k.replace(/'/g, "\\'") + '\')">' + td('<span style="font-size:11px">' + (ab ? '▼' : '▶') + '</span> ' + E(g.tipo)) + td('<span style="color:' + cor1 + '">' + R$(rec ? g.mes : -g.mes) + '</span>', 1) + td('<b style="color:' + cor1 + '">' + R$(rec ? g.acum : -g.acum) + '</b>', 1) + td('<span style="color:var(--slate)">' + pct(g.acum, rec ? totRecA : totRecA) + '</span>', 1) + '</tr>';
      if (ab) h += '<tr><td colspan="4" style="padding:0;background:rgba(127,127,127,.07)"><div style="padding:6px 12px 10px 30px"><table style="width:100%;border-collapse:collapse">' + g.linhas.map(m => '<tr>' + td(br(m.data)) + td(E(m.nome) + seloPorQuem({ porQuem: m.porQuem })) + td(m.pago ? (m.rec ? 'recebido' : 'pago') : '<span style="color:var(--slate)">em aberto</span>') + td(R$(rec ? m.valor : -m.valor), 1) + '</tr>').join('') + '</table></div></td></tr>';
      return h;
    };
    const sec = (titulo, cor1, total, totalM, lin) => '<tr style="background:rgba(127,127,127,.14)"><td style="' + TD + ';font-weight:800">' + titulo + '</td><td style="' + TD + ';text-align:right;font-weight:800;color:' + cor1 + '">' + R$(totalM) + '</td><td style="' + TD + ';text-align:right;font-weight:800;color:' + cor1 + '">' + R$(total) + '</td><td style="' + TD + '"></td></tr>' + lin;
    const resA = (cents(totRecA) - cents(totGasA)) / 100, resM = (cents(totRecM) - cents(totGasM)) / 100;
    const corpo = sec('RECEITAS', 'var(--teal)', totRecA, totRecM, gr.map(g => linhaTipo(g, true)).join('') || '<tr><td colspan="4" style="' + TD + ';color:var(--slate)">Nenhuma receita no período.</td></tr>')
      + sec('GASTOS', '#dc2626', -totGasA, -totGasM, gg.map(g => linhaTipo(g, false)).join('') || '<tr><td colspan="4" style="' + TD + ';color:var(--slate)">Nenhum gasto no período.</td></tr>')
      + '<tr style="background:rgba(127,127,127,.22)"><td style="' + TD + ';font-weight:800">RESULTADO (receitas − gastos)</td><td style="' + TD + ';text-align:right;font-weight:800;color:' + (resM < 0 ? '#dc2626' : '#16a34a') + '">' + R$(resM) + '</td><td style="' + TD + ';text-align:right;font-weight:800;color:' + (resA < 0 ? '#dc2626' : '#16a34a') + '">' + R$(resA) + '</td><td style="' + TD + ';text-align:right;color:var(--slate)">' + pct(resA, totRecA) + ' da receita</td></tr>';
    const chip = (k, t) => '<button class="btn ' + (ST.dreModo === k ? 'bp' : 'bo') + ' bsm" onclick="kcbmPf.dreModo(\'' + k + '\')">' + t + '</button>';
    const mesRot = MESES[+ref.slice(5, 7) - 1].replace(/^./, c => c.toUpperCase());
    return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px"><b style="font-size:1.1rem">DRE — até ' + mesRot + ' de ' + ref.slice(0, 4) + '</b>' + chip('ano', 'Acumulado no ano (jan a ' + ref.slice(5, 7) + ')') + chip('tudo', 'Desde o início') + '</div>'
      + '<div style="font-size:12px;color:var(--slate);margin-bottom:10px">Receitas e gastos por <b>tipo</b>. A coluna "No mês" é só o mês do topo; "Acumulado" soma ' + (tudo ? 'tudo desde o primeiro lançamento' : 'de janeiro até o mês do topo') + '. Conta pela data de vencimento. Clique no tipo para ver os lançamentos. Mude o mês pelas setas lá em cima.</div>'
      + '<div style="overflow:auto;border:1px solid var(--border);border-radius:8px"><table style="width:100%;border-collapse:collapse"><thead><tr><th style="' + TH + '">Tipo</th><th style="' + TH + ';text-align:right">No mês</th><th style="' + TH + ';text-align:right">Acumulado</th><th style="' + TH + ';text-align:right">% da receita</th></tr></thead><tbody>' + corpo + '</tbody></table></div>';
  }
  // ── Empréstimos, Financiamentos e Parcelamentos ──
  // Cada contrato gera lançamentos normais: as parcelas viram contas a pagar (1ª no vencimento escolhido, as outras mês a mês) e, no empréstimo, o dinheiro que entra vira uma conta a receber na data de entrada.
  // Por isso tudo aparece na Movimentação, no Saldo e na DRE, no mês certo.
  const icoG = sv => sv.replace('width="17" height="17"', 'width="24" height="24"');
  const CONTRATO = {
    emprestimo: { tit: 'Empréstimos', un: 'empréstimo', ic: icoG(ICO_EMP), ajuda: 'Dinheiro que você pegou emprestado. Ao adicionar, o valor recebido entra como receita na data informada e as parcelas viram contas a pagar nos meses seguintes.' },
    financiamento: { tit: 'Financiamentos', un: 'financiamento', ic: icoG(ICO_FIN), ajuda: 'Compras financiadas (carro, apartamento…). Escolha o tipo de gasto; cada parcela entra na Movimentação no mês certo.' },
    parcelamento: { tit: 'Parcelamentos', un: 'parcelamento', ic: icoG(ICO_PAR), ajuda: 'Dívidas ou compras que você parcelou (por exemplo, a fatura de um cartão). Cada parcela entra na Movimentação no mês certo.' }
  };
  const FORMAS_PAG = [['Boleto', 'Boleto'], ['Débito automático', 'Débito automático'], ['Pix', 'Pix'], ['Carnê', 'Carnê'], ['Outro', 'Outro']];
  function resumoContrato(d, c) {
    const it = (d.pagar || []).find(x => x.id === c.pagarId); if (!it) return null;
    const todos = [it].concat([c.jurosId, c.iofId].map(id => id && (d.pagar || []).find(x => x.id === id)).filter(Boolean)), ps = todos.reduce((a, x) => a.concat(x.parcelas || []), []);
    const pagas = (it.parcelas || []).filter(p => p.pago), abertas = ps.filter(p => !p.pago).sort((a, b) => a.venc.localeCompare(b.venc));
    return { it, n: (it.parcelas || []).length, pagas: pagas.length, aberto: abertas.reduce((a, p) => a + cents(p.valor), 0) / 100, prox: abertas[0] ? abertas[0].venc : '', total: ps.reduce((a, p) => a + cents(p.valor), 0) / 100, quitado: !abertas.length };
  }
  function abaContratos(d, tipo) {
    const cfg = CONTRATO[tipo], lista = (d.contratos || []).filter(c => c.tipo === tipo).map(c => ({ c, r: resumoContrato(d, c) })).filter(x => x.r);
    const emp = tipo === 'emprestimo', par = tipo === 'parcelamento', cols = [{ t: 'Credor' }].concat(emp ? [{ t: 'Recebido', r: 1 }, { t: 'Entrou em' }] : par ? [{ t: 'Dívida quitada', r: 1 }, { t: 'Juros + IOF', r: 1 }] : [{ t: 'Tipo' }]).concat([{ t: 'Total a pagar', r: 1 }, { t: 'Parcelas' }, { t: 'Em aberto', r: 1 }, { t: 'Próx. vencimento' }, { t: '' }]);
    const linhas = lista.sort((a, b) => (b.c.criado || 0) - (a.c.criado || 0)).map(({ c, r }) => '<tr>' + td('<b>' + E(c.credor) + '</b>' + (c.desc ? '<div style="font-size:11px;color:var(--slate)">' + E(c.desc) + '</div>' : ''))
      + (emp ? td('<span style="color:var(--teal)">' + R$(c.principal) + '</span>', 1) + td(br(c.dataEntrada) + (c.bancoId ? '<div style="font-size:11px;color:var(--slate)">' + E(((d.bancos || []).find(b => b.id === c.bancoId) || {}).nome || '') + '</div>' : '')) : par ? td(R$(c.divida || 0), 1) + td('<span style="color:#dc2626">' + R$((Number(c.juros) || 0) + (Number(c.iof) || 0)) + '</span>', 1) : td(E(c.tipoGasto || '')))
      + td(R$(r.total), 1) + td(r.pagas + '/' + r.n + (r.quitado ? ' <span style="color:var(--teal)">✔ quitado</span>' : '')) + td('<b style="color:' + (r.aberto > 0.004 ? '#dc2626' : 'var(--teal)') + '">' + R$(r.aberto) + '</b>', 1) + td(r.prox ? br(r.prox) : '—')
      + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + B('Parcelas', "kcbmPf.tituloVer('pagar','" + c.pagarId + "')") + ' ' + B('🗑', "kcbmPf.contratoExcluir('" + c.id + "')", 'bo', 'Excluir este ' + cfg.un) + '</td></tr>');
    const totAberto = lista.reduce((a, x) => a + cents(x.r.aberto), 0) / 100;
    return '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px"><b style="font-size:1.1rem">' + cfg.ic + ' ' + cfg.tit + '</b><span style="font-size:12.5px;color:var(--slate)">Em aberto: <b style="color:#dc2626">' + R$(totAberto) + '</b></span><div style="margin-left:auto">' + B('+ Adicionar ' + cfg.un, "kcbmPf.contratoForm('" + tipo + "')", 'bp') + '</div></div>'
      + '<div style="font-size:12px;color:var(--slate);margin-bottom:10px">' + cfg.ajuda + '</div>'
      + tabela(cols, linhas, 'Nenhum ' + cfg.un + ' cadastrado ainda. Clique em "+ Adicionar ' + cfg.un + '".');
  }
  function abaAcumulado(d) {
    const mov = movimentosAno(d), anoHoje = +hoje().slice(0, 4), ini = Math.min(2026, anoHoje, ...mov.map(m => +m.data.slice(0, 4)).filter(n => n > 1990)), fim = Math.max(anoHoje + 4, ...mov.map(m => +m.data.slice(0, 4)));
    let acum = 0, html = '';
    for (let ano = ini; ano <= fim; ano++) {
      const ms = mov.filter(m => +m.data.slice(0, 4) === ano), rec = ms.filter(m => m.rec).reduce((a, m) => a + cents(m.valor), 0) / 100, gas = ms.filter(m => !m.rec).reduce((a, m) => a + cents(m.valor), 0) / 100, res = (cents(rec) - cents(gas)) / 100;
      acum = (cents(acum) + cents(res)) / 100;
      const aberto = !!ST.acumAberto[ano];
      html += '<tr style="cursor:pointer;font-weight:600" onclick="kcbmPf.acumAbrir(\'' + ano + '\')">' + td('<span style="font-size:11px">' + (aberto ? '▼' : '▶') + '</span> <b>' + ano + '</b>')
        + td('<span style="color:var(--teal)">' + R$(rec) + '</span>', 1) + td('<span style="color:#dc2626">' + R$(-gas) + '</span>', 1) + td('<span style="color:' + cor(res) + '">' + R$(res) + '</span>', 1) + td('<b style="color:' + cor(acum) + '">' + R$(acum) + '</b>', 1) + '</tr>';
      if (aberto) {
        let det = '';
        for (let m = 1; m <= 12; m++) {
          const mes = ano + '-' + p2(m), li = ms.filter(x => x.data.slice(0, 7) === mes).sort((a, b) => a.data.localeCompare(b.data) || (a.rec === b.rec ? 0 : a.rec ? -1 : 1)); if (!li.length) continue;
          const r2 = li.filter(x => x.rec).reduce((a, x) => a + cents(x.valor), 0) / 100, g2 = li.filter(x => !x.rec).reduce((a, x) => a + cents(x.valor), 0) / 100;
          det += '<tr style="background:rgba(127,127,127,.12)"><td colspan="4" style="' + TD + ';font-weight:700">' + rotMes(mes) + '</td><td style="' + TD + ';text-align:right;white-space:nowrap">Receitas <b style="color:var(--teal)">' + R$(r2) + '</b> · Gastos <b style="color:#dc2626">' + R$(-g2) + '</b> · Resultado <b>' + R$((cents(r2) - cents(g2)) / 100) + '</b></td></tr>'
            + li.map(x => '<tr>' + td(br(x.data)) + td(x.rec ? '<span style="color:var(--teal)">Receita</span>' : '<span style="color:#dc2626">Gasto</span>') + td(E(x.nome) + seloPorQuem({ porQuem: x.porQuem })) + td(x.pago ? (x.rec ? 'recebido' : 'pago') : '<span style="color:var(--slate)">em aberto</span>') + td('<span style="color:' + (x.rec ? 'var(--teal)' : '#dc2626') + '">' + R$(x.rec ? x.valor : -x.valor) + '</span>', 1) + '</tr>').join('');
        }
        html += '<tr><td colspan="5" style="padding:0;background:rgba(127,127,127,.06)"><div style="padding:6px 12px 12px 30px">' + (det ? '<table style="width:100%;border-collapse:collapse"><tr><th style="' + TD + ';text-align:left">Data</th><th style="' + TD + ';text-align:left">Tipo</th><th style="' + TD + ';text-align:left">Quem pagou / a quem paguei</th><th style="' + TD + ';text-align:left">Situação</th><th style="' + TD + ';text-align:right">Valor</th></tr>' + det + '</table>' : '<div style="color:var(--slate);font-size:12.5px;padding:8px">Sem movimento neste ano.</div>') + '</div></td></tr>';
      }
    }
    return '<div style="font-size:12.5px;color:var(--slate);margin-bottom:10px">Resultado acumulado ano a ano (receitas − gastos). Clique no ano para ver o movimento mês a mês. Conta pela data de vencimento; compra no cartão entra na data da fatura. Um ano novo abre sozinho quando o calendário virar.</div>'
      + tabela([{ t: 'Ano' }, { t: 'Receitas', r: 1 }, { t: 'Gastos', r: 1 }, { t: 'Resultado do ano', r: 1 }, { t: 'Acumulado', r: 1 }], [html], '', true);
  }
  // ── Notas fiscais (NFC-e / NF-e): anexar, produtos, fornecedor, forma de pagamento e análise por produto ──
  const normP = s => norm(s).replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
  // Nomes padrão de produtos já vistos nas suas notas (a descrição da nota -> nome seu). O que você nomear na tela da nota tem prioridade.
  const NF_SEMENTE = {"abacx perola unidade": "Abacaxi", "achoc po 3 coracoe c": "Chocolate", "acucar ref barra 1kg": "Açúcar Barra", "acucar ref uniao 1kg": "Açúcar União", "acucar uniao pct 1k": "Açúcar União", "ag c gas crystal 500": "Água mineral com gás", "agua min c gas cryst": "Água mineral com gás", "agua san crfo 2l": "Água sanitária", "agua sanitaria olimp": "Água sanitária", "agua sanitaria rajja": "Água sanitária", "alface crespa crfo m": "Alface", "alho granel": "Alho", "amac conc downy bris": "Amaciante", "amac conc downy fres": "Amaciante", "amac plush elegance": "Amaciante", "amac tuff plus azul": "Amaciante", "arroz ag solit 5k": "Arroz Solito", "arroz branco crf cla": "Arroz Carrefour", "arroz tp1 camil 5kg": "Arroz Camil", "arroz tp1 crfo 5kg": "Arroz Carrefour", "azeit vde 80g": "Azeite", "azeite ev espanhol v": "Azeite", "bacon peca seara": "Bacon", "bala de gelatina mor": "Gelatina e balas", "bala de gelatina wum": "Gelatina e balas", "bala gela tubes mor": "Gelatina e balas", "bala gelat haribo me": "Gelatina e balas", "banana nanica crf kg": "Banana", "batat newbraz 1 5k": "Batata", "batata elma chips ru": "Batata", "batata monalisa crfo": "Batata", "beb lac polpa caroli": "Leite condensado / lácteos", "bebida lactea italac": "Leite condensado / lácteos", "bife vazio cg sw 1kg": "Carne bovina", "bis pir mrg 76 grama": "Biscoitos", "bisc ch piraque 85g": "Biscoitos", "bisc coco marilan 30": "Biscoitos", "bisc dc lt piraqu 85": "Biscoitos", "bisc rech red adria": "Biscoitos", "bisc tort adria cho": "Biscoitos", "biscoito recheado ne": "Biscoitos", "bisteca fatias cong": "Bisteca suína", "bolo decorado": "Outros", "bucha banho crf soft": "Esponja e utensílios de limpeza", "c mole bov bife kg": "Carne bovina", "cafe almof ext forte": "Café Extra Forte", "cafe almof pilao 500": "Café Pilão", "cafe t m pilao 500g": "Café Pilão", "cald sazon bac 32 5g": "Temperos", "carne moida frango c": "Frango (inteiro/passarinho)", "carne moida paleta": "Carne bovina", "carne moida patinho": "Carne bovina", "cebola crfo kg": "Cebola", "cebola granel kg": "Cebola", "cenoura crfo kg": "Cenoura", "chin ip an surf 0906": "Outros", "choc bis lacta ao le": "Chocolate", "choc tab nestle clas": "Chocolate", "choc tab rech nestle": "Chocolate", "choco biscuit 80g": "Biscoitos", "coador m 102 c 30": "Esponja e utensílios de limpeza", "coentro crfo mercado": "Coentro", "coxa fgo swift 1kg": "Coxa/sobrecoxa de frango", "cr trat skg coco 1k": "Shampoo e condicionador", "creme avela crf orig": "Chocolate", "creme leite uht pira": "Leite integral longa vida", "crm dent colgate tri": "Higiene pessoal", "deo rollon dove 50ml": "Higiene pessoal", "desod sanit past pat": "Higiene pessoal", "det po brilhan 2 2kg": "Sabão em pó / lava-roupas", "det ype 500ml": "Detergente", "deterg ype 500ml": "Detergente", "doce leite tra gota": "Leite condensado / lácteos", "empan fgo tekitos se": "Empanado de frango", "ervi quero lt 170g": "Milho/ervilha/seleta", "esc dental oralb ind": "Higiene pessoal", "escova sanitaria san": "Esponja e utensílios de limpeza", "esp bombril multl4p3": "Esponja e utensílios de limpeza", "esp m uso l4p3": "Esponja e utensílios de limpeza", "espag 5 adria 500g": "Macarrão espaguete", "fa mand tem yokg 400": "Farofa pronta", "far mil tem yokg 400": "Farofa pronta", "farofa pronta milho": "Farofa pronta", "farofa pronta yoki 4": "Farofa pronta", "feij carioca nene t1": "Feijão carioca Nenê", "feijao carioca da ca": "Feijão carioca Da Casa", "feijao carioca pante": "Feijão carioca Pantera", "fgo a pas swift 1 kg": "Frango (inteiro/passarinho)", "file de peito cong s": "Filé de peito de frango", "file merluza swift": "Filé de merluza", "file peito fgo resf": "Filé de peito de frango", "fuba mimoso yoki 500": "Fubá", "gelat sol fram 20g": "Gelatina e balas", "gelatina cereja 20g": "Gelatina e balas", "gelatina limao 20g": "Limão", "gelatina mor 20g": "Gelatina e balas", "gelatina po morango": "Gelatina e balas", "gelatina uva 20g": "Uva", "hamb ave bov per672g": "Hambúrguer", "hamb bov seara 672g": "Hambúrguer", "hamb perdi 672g": "Hambúrguer", "hamburguer texas bur": "Hambúrguer", "ket heinz 1 033kg": "Ketchup Heinz", "ketchup cepera": "Ketchup", "ketchup hemmer 750g": "Ketchup Hemmer", "ketchup trad topdown": "Ketchup", "la de aco lustro 6 u": "Esponja e utensílios de limpeza", "lasanha c ovos 500g": "Lasanha", "lava roupa po brilha": "Sabão em pó / lava-roupas", "lava roupa po conc t": "Sabão em pó / lava-roupas", "lava roupa po conc u": "Sabão em pó / lava-roupas", "leite l vida integra": "Leite integral longa vida", "leite uht int parmal": "Leite integral longa vida", "limao tahiti crf kg": "Limão", "limp deseng crf esse": "Desengordurante / limpeza", "ling cal cur perd kg": "Linguiça", "ling tipo calabresa": "Linguiça", "linguica calabr 500g": "Linguiça", "linguica de pernil": "Linguiça", "linguica toscana swi": "Linguiça", "lte ferm bob esponja": "Leite condensado / lácteos", "lte ferm chamyto tra": "Leite condensado / lácteos", "m lac crm lte m 200g": "Creme de leite", "mac inst express ren": "Macarrão instantâneo", "mac semola c ovo esp": "Macarrão espaguete", "mac semola c ovos pa": "Macarrão espaguete", "mac semola c ovos pe": "Macarrão espaguete", "macarrao inst carref": "Macarrão instantâneo", "maion hell quei 335g": "Maionese Hellmanns", "maionese hellmanns 5": "Maionese Hellmanns", "maionese quero 495g": "Maionese Quero", "maionese quero sc 20": "Maionese Quero", "marg qualy crem c s": "Margarina Qualy", "margarina qualy c sa": "Margarina Qualy", "md tubete cg sw 500g": "Carne bovina", "melancia premium crf": "Melancia", "milho fugini sache 1": "Milho/ervilha/seleta", "milho pipoca yoki 40": "Milho/ervilha/seleta", "milho quero lt 170g": "Milho/ervilha/seleta", "mist lac c m tp 395g": "Leite condensado / lácteos", "mistura creme de lei": "Leite condensado / lácteos", "mlh tmt trd qro 240g": "Molho de tomate Quero", "molho pimenta cala a": "Molhos (pimenta/mostarda)", "molho pimenta srirac": "Molhos (pimenta/mostarda)", "molho tom crf classi": "Molho de tomate Carrefour", "molho tomate hemmer": "Molho de tomate Hemmer", "molho tomate so frut": "Molho de tomate Sofrut", "monange cond boost c": "Shampoo e condicionador", "mostarda hellm 250g": "Molhos (pimenta/mostarda)", "oleo soja confiare": "Óleo de soja", "oleo soja vitaliv": "Óleo de soja", "oleo soya pet": "Óleo de soja", "oregano da terrinha": "Temperos", "oregano kitano 10g": "Temperos", "ovo codorna katayama": "Ovo de codorna", "ovo gde branco bulne": "Ovos brancos (dúzia)", "pack crm dent colgat": "Higiene pessoal", "packg cc ftlrn 2l": "Refrigerante", "packg ob 3d whitel": "Higiene pessoal", "papel higienico crf": "Papel higiênico", "papel toalha 2un 120": "Papel toalha", "papel toalha carrefo": "Papel toalha", "peito de frango desf": "Filé de peito de frango", "ph personal vip fd": "Papel higiênico", "pimentao verm estufa": "Pimentão", "pv cenoura 1kg": "Cenoura", "qa batata cong 1 5kg": "Batata congelada", "qa batata p qa 500g": "Batata", "qa oleo soja 900ml": "Óleo de soja", "qa toalha pap c 2": "Papel toalha", "qa uva clara 500g": "Uva", "queijo parmesao rala": "Queijo ralado", "queijo ralado mococa": "Queijo ralado", "ref maracu tang 18g": "Refresco em pó", "ref po tang uva 18g": "Uva", "ref tang moran 18g": "Refresco em pó", "refres po tang azul": "Refresco em pó", "refres po tang limao": "Limão", "refresco po frisco a": "Refresco em pó", "refresco po frisco c": "Refresco em pó", "refresco po frisco l": "Refresco em pó", "refresco po frisco m": "Refresco em pó", "refresco po frisco s": "Refresco em pó", "refresco po frisco t": "Refresco em pó", "refresco po frisco u": "Refresco em pó", "refri fanta 2l": "Refrigerante", "refri sukita 2l": "Refrigerante", "refrig coca cola ori": "Refrigerante", "refrig pepsi cola pe": "Refrigerante", "refrig sprite origin": "Refrigerante", "requeijao crem crf c": "Requeijão", "rosquinha chocolate": "Biscoitos", "rosquinha leite crf": "Biscoitos", "sab barra palmolive": "Sabonete", "sab barra ype fl mac": "Sabão em barra", "sab lux 85g orquid": "Sabonete", "sab lux 85g rosas": "Sabonete", "sab lux glice oleo d": "Sabonete", "sabao b min 800g 5un": "Sabão em barra", "sabao barra crf esse": "Sabão em barra", "sacola cinz 48x55": "Sacola plástica", "sacola plast valfilm": "Sacola plástica", "sal lebre pct 1k": "Sal refinado", "sal refinado 1kg": "Sal refinado", "sal rosa fino bombay": "Sal rosa fino", "salg cheetos elma ch": "Salgadinho", "salg fandangos elma": "Salgadinho", "sardinha ralada molh": "Sardinha", "sassami swift 1kg": "Sassami de frango", "seleta legumes quero": "Milho/ervilha/seleta", "sh 300ml cond 190ml": "Shampoo e condicionador", "sh monange quimica s": "Shampoo e condicionador", "sh cond skg coco 325": "Shampoo e condicionador", "sobrecoxa de frango": "Coxa/sobrecoxa de frango", "sorvete perfetto var": "Sorvete", "sprite orig 600ml": "Refrigerante", "tapioca crfo 500g": "Tapioca", "temperafacil nordest": "Temperos", "uva vitoria 500g": "Uva", "vela estrela c 4": "Outros", "vela palito esp rsa": "Outros"};
  const PQ_SEMENTE = [["Tomate", 1, "kg"], ["Farofa de milho", 400, "g"], ["Mostarda", 200, "g"], ["Abacaxi", 1, "un"], ["Alface", 1, "un"], ["Alho", 1, "kg"], ["Amaciante", 2, "L"], ["Arroz branco tipo 1", 5, "kg"], ["Azeite de oliva", 500, "ml"], ["Açúcar refinado", 1, "kg"], ["Bacon", 1, "kg"], ["Banana", 1, "kg"], ["Batata", 1, "kg"], ["Batata congelada", 1.5, "kg"], ["Biscoitos", 1, "un"], ["Bisteca suína", 1, "kg"], ["Café torrado e moído", 500, "g"], ["Carne bovina (moída/bife)", 1, "kg"], ["Cebola", 1, "kg"], ["Cenoura", 1, "kg"], ["Chocolate", 1, "un"], ["Coentro", 1, "un"], ["Coxa e sobrecoxa de frango", 1, "kg"], ["Creme de leite", 200, "g"], ["Creme dental", 90, "g"], ["Desengordurante", 500, "ml"], ["Detergente", 500, "ml"], ["Empanado de frango", 300, "g"], ["Esponja de limpeza", 1, "un"], ["Farofa pronta", 400, "g"], ["Feijão carioca", 1, "kg"], ["Filé de merluza", 1, "kg"], ["Filé de peito de frango", 1, "kg"], ["Frango inteiro", 1, "kg"], ["Fubá", 500, "g"], ["Gelatina em pó", 20, "g"], ["Hambúrguer", 672, "g"], ["Ketchup", 1, "kg"], ["Leite condensado", 395, "g"], ["Leite integral longa vida", 1, "L"], ["Limão", 1, "kg"], ["Linguiça (toscana/calabresa)", 1, "kg"], ["Macarrão espaguete", 500, "g"], ["Macarrão instantâneo", 80, "g"], ["Maionese", 500, "g"], ["Margarina", 500, "g"], ["Massa de lasanha", 500, "g"], ["Melancia", 1, "kg"], ["Milho, ervilha e seleta de legumes", 170, "g"], ["Molho de tomate", 340, "g"], ["Molhos e condimentos", 250, "g"], ["Ovo de codorna", 1, "un"], ["Ovos", 12, "un"], ["Papel higiênico", 12, "un"], ["Papel toalha", 2, "un"], ["Pimentão", 1, "kg"], ["Queijo ralado", 50, "g"], ["Refresco em pó", 18, "g"], ["Refrigerante", 2, "L"], ["Requeijão cremoso", 200, "g"], ["Sabonete", 85, "g"], ["Sabão em barra", 5, "un"], ["Sabão em pó", 1, "kg"], ["Sacola plástica", 1, "un"], ["Sal refinado", 1, "kg"], ["Sal rosa fino", 1, "kg"], ["Salgadinho", 1, "un"], ["Sardinha em lata", 125, "g"], ["Sassami de frango", 1, "kg"], ["Shampoo", 325, "ml"], ["Sorvete", 1, "un"], ["Tapioca", 500, "g"], ["Temperos", 1, "un"], ["Uva", 500, "g"], ["Água mineral", 500, "ml"], ["Água sanitária", 2, "L"], ["Óleo de soja", 900, "ml"]];
  const prodDe = (d, desc) => (d.produtos || {})[normP(desc)] || NF_SEMENTE[normP(desc)] || '';
  const num2 = v => Math.round((Number(v) || 0) * 100) / 100;
  // ── Produto/serviço por lançamento: cada lançamento tem descrição e pode ter mais de um tipo de gasto (it.itens = [{tipo, desc, valor, forn?}]) ──
  function linhasDeLanc(it) { if (it.itens && it.itens.length) return it.itens.map(l => ({ tipo: l.tipo || '', desc: l.desc || '', valor: Number(l.valor) || 0, forn: l.forn || '' })); if (it.desc) return [{ tipo: it.tipo || '', desc: it.desc, valor: Number(it.valor) || 0, forn: '' }]; return []; }
  function descConhecidas(d) { const s = new Set(); Object.values(d.produtos || {}).forEach(x => x && s.add(x)); (d.notas || []).forEach(n => (n.itens || []).forEach(i => { if (i.grupo) s.add(i.grupo); })); (d.pagar || []).forEach(it => linhasDeLanc(it).forEach(l => { if (l.desc) s.add(l.desc); })); return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR')); }
  function tipoDaDesc(d, desc) { const k = normP(desc); if (!k) return ''; let t = ''; (d.pagar || []).forEach(it => linhasDeLanc(it).forEach(l => { if (l.tipo && normP(l.desc) === k) t = l.tipo; })); return t || ((d.produtosTipo || {})[k]) || ''; }
  const dlDesc = d => '<datalist id="kpfDLD">' + descConhecidas(d).map(x => '<option value="' + E(x) + '">').join('') + '</datalist>';
  const optsTipoGasto = atual => '<option value="">— tipo de gasto —</option>' + tiposDe('gasto').map(t => '<option value="' + E(t.nome) + '"' + (t.nome === atual ? ' selected' : '') + '>' + E(t.nome) + '</option>').join('');
  const linhaLn = (l, forn) => '<div class="kpfLn" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px"><select class="lnT" style="' + IN + ';flex:1 1 130px;min-width:120px">' + optsTipoGasto(l.tipo) + '</select><input class="lnD" list="kpfDLD" autocomplete="off" placeholder="Produto ou serviço" value="' + E(l.desc || '') + '" style="' + IN + ';flex:2 1 160px;min-width:140px">' + (forn ? '<input class="lnF" list="kpfDL" autocomplete="off" placeholder="Vendedor / fornecedor" value="' + E(l.forn || '') + '" style="' + IN + ';flex:1 1 140px;min-width:120px">' : '') + '<input class="lnV" inputmode="decimal" placeholder="Valor" value="' + E(l.valor ? String(l.valor).replace('.', ',') : '') + '" style="' + IN + ';width:90px"><button type="button" class="btn bo bsm lnX" title="Tirar esta linha">🗑</button></div>';
  const lerLn = m => [...m.querySelectorAll('.kpfLn')].map(r => ({ tipo: r.querySelector('.lnT').value, desc: r.querySelector('.lnD').value.trim(), forn: r.querySelector('.lnF') ? r.querySelector('.lnF').value.trim() : '', valor: num(r.querySelector('.lnV').value) || 0 }));
  function ligaLn(m, d, forn) { const box = m.querySelector('#kpfLinhas'); if (!box) return; const add = m.querySelector('#kpfLnAdd'); if (add) add.onclick = () => { box.insertAdjacentHTML('beforeend', linhaLn({}, forn)); }; box.addEventListener('click', ev => { const x = ev.target.closest('.lnX'); if (x) x.closest('.kpfLn').remove(); }); box.addEventListener('change', ev => { if (!ev.target.classList.contains('lnD')) return; const r = ev.target.closest('.kpfLn'), t = r.querySelector('.lnT'); if (!t.value) t.value = tipoDaDesc(d, ev.target.value); }); }
  function nfLerXml(txt) {
    const doc = new DOMParser().parseFromString(txt, 'text/xml'); if (doc.getElementsByTagName('parsererror').length) return null;
    const inf = doc.getElementsByTagName('infNFe')[0]; if (!inf) return null;
    const t = (el, tag) => { const x = el && el.getElementsByTagName(tag)[0]; return x ? x.textContent.trim() : ''; };
    const emit = inf.getElementsByTagName('emit')[0], ide = inf.getElementsByTagName('ide')[0], tot = inf.getElementsByTagName('ICMSTot')[0];
    const itens = [].slice.call(inf.getElementsByTagName('det')).map(det => { const pr = det.getElementsByTagName('prod')[0]; return { desc: t(pr, 'xProd'), qtd: +t(pr, 'qCom') || 0, un: t(pr, 'uCom'), vu: +t(pr, 'vUnCom') || 0, vt: num2(+t(pr, 'vProd') || 0), grupo: '' }; });
    return { data: (t(ide, 'dhEmi') || t(ide, 'dEmi')).slice(0, 10), fornecedor: t(emit, 'xFant') || t(emit, 'xNome'), razao: t(emit, 'xNome'), numero: t(ide, 'nNF'), cnpj: t(emit, 'CNPJ'), chave: (inf.getAttribute('Id') || '').replace(/^NFe/, ''), desconto: num2(+t(tot, 'vDesc') || 0), total: +t(tot, 'vNF') || itens.reduce((a, x) => a + x.vt, 0), itens, origem: 'xml' };
  }
  async function nfLerPdf(buf) {
    if (typeof pdfjsLib === 'undefined') await new Promise(res => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
    if (typeof pdfjsLib === 'undefined') return null;
    try { pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; } catch (e) {}
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise, linhas = [];
    for (let pg = 1; pg <= pdf.numPages; pg++) { const tc = await (await pdf.getPage(pg)).getTextContent(), mapa = {};
      tc.items.forEach(i => { const y = Math.round(i.transform[5] / 3); (mapa[y] = mapa[y] || []).push({ x: i.transform[4], s: i.str }); });
      Object.keys(mapa).map(Number).sort((a, b) => b - a).forEach(y => linhas.push(mapa[y].sort((a, b) => a.x - b.x).map(i => i.s).join(' ').replace(/ +/g, ' ').trim())); }
    return nfDeLinhas(linhas.filter(Boolean), 'pdf');
  }
  async function nfLerImg(arq) {
    if (typeof Tesseract === 'undefined') await new Promise(res => { const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/tesseract.js/5.1.0/tesseract.min.js'; sc.onload = res; sc.onerror = res; document.head.appendChild(sc); });
    if (typeof Tesseract === 'undefined') return null;
    const r = await Tesseract.recognize(arq, 'por'), L = String(r.data.text || '').split('\n').map(x => x.replace(/ +/g, ' ').trim()).filter(Boolean);
    return nfDeLinhas(L, 'ocr');
  }
  function nfDeLinhas(L, origem) {
    const txt = L.join('\n'), mnum = s => +String(s).replace(/\./g, '').replace(',', '.') || 0;
    const sp = /V[Il1]\.?\s*Unit/i.test(txt) && /C[oó]digo:/i.test(txt);
    const md = (sp ? /Emiss[aã]o:\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(txt) : null) || /(\d{2})\/(\d{2})\/(\d{4})/.exec(txt), mt = /valor\s*a\s*pagar[^0-9\n]*([\d.]+,\d{2})/i.exec(txt) || /(?:valor\s*total|total\s*r\$)[^0-9\n]*([\d.]+,\d{2})/i.exec(txt), mc = /(\d{44})/.exec(txt.replace(/(\d) (?=\d)/g, '$1')), mcn = /(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/.exec(txt);
    const forn = (L.find(l => /[A-Za-zÀ-ú]{4}/.test(l) && !/danfe|nfc-?e|nota fiscal|documento auxiliar|cnpj|consumidor/i.test(l)) || '').slice(0, 80);
    const itens = [];
    if (sp) L.forEach((l, i) => { const a = /^(.+?)\s*\(C[oó]digo:?\s*[A-Za-z0-9]+\s*\)/i.exec(l), b = a && /Qtde\.?:?\s*([\d.,]+)\s*[—–-]?\s*UN:?\s*(\S+?)\s*[—–-]?\s*V[Il1]\.?\s*Unit\.?:?\s*([\d.,]+)\s+([\d.,]+)/i.exec(L[i + 1] || ''); if (b) itens.push({ desc: a[1].trim(), qtd: mnum(b[1]), un: b[2].replace(/\d+$/, '').toUpperCase(), vu: mnum(b[3]), vt: mnum(b[4]), grupo: '' }); });
    else L.forEach(l => { const m = /^(?:\d{1,14}\s+)?(.+?)\s+([\d.,]+)\s*(UN|UND|KG|LT|L|PC|PCT|CX|G|ML|FD|DZ|M)\s*(?:x|X)?\s*([\d.,]+)\s+([\d.,]+)$/.exec(l); if (m && /[A-Za-z]{3}/.test(m[1])) itens.push({ desc: m[1].trim(), qtd: mnum(m[2]), un: m[3].toUpperCase(), vu: mnum(m[4]), vt: mnum(m[5]), grupo: '' }); });
    return { data: md ? md[3] + '-' + md[2] + '-' + md[1] : '', fornecedor: forn, razao: forn, cnpj: mcn ? mcn[1].replace(/\D/g, '') : '', chave: (/chNFe=(\d{44})/.exec(txt) || mc || [])[1] || '', desconto: (/descontos?\s*r\$:?\s*([\d.]+,\d{2})/i.exec(txt) || [])[1] ? mnum(/descontos?\s*r\$:?\s*([\d.]+,\d{2})/i.exec(txt)[1]) : 0, total: mt ? mnum(mt[1]) : itens.reduce((a, x) => a + x.vt, 0), itens, origem };
  }
  const fmtCnpjNf = c => { const x = String(c || '').replace(/\D/g, ''); return x.length === 14 ? x.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : x; };
  const chaveForn = n => { const c = String(n.cnpj || '').replace(/\D/g, ''); return c.length === 14 ? 'c' + c : 'n' + normP(n.fornecedor || ''); };
  const nfNumero = n => n.numero || (/^d{44}$/.test(n.chave || '') ? String(parseInt(n.chave.slice(25, 34), 10)) : '');
  const nfRotPg = (d, n) => { const g = n.pg || {}; if (g.tipo === 'cartao') { const c = (d.cartoes || []).find(x => x.id === g.cartaoId); return '💳 ' + E(c ? c.nome : 'cartão'); } if (g.tipo === 'vinculo') return '🔗 vinculada a um lançamento'; if (g.tipo === 'extrato') return '🏦 extrato bancário'; if (g.tipo === 'dinheiro') return '💵 dinheiro / outro'; return '<span style="color:#dc2626">sem pagamento</span>'; };
  // ── Pesquisa de mercado: lista padrão (produto/marca × mercado) e lista do mês agrupada por mercado ──
  const pqUn = (q, u) => { const x = String(u || '').toLowerCase(), k = Number(q) || 0; if (!k) return null; if (x === 'kg') return { f: k, u: 'kg' }; if (x === 'g') return { f: k / 1000, u: 'kg' }; if (x === 'l' || x === 'lt') return { f: k, u: 'L' }; if (x === 'ml') return { f: k / 1000, u: 'L' }; return null; };
  const pqBase = d => { d.pesq = d.pesq || { mercados: [], produtos: [] }; d.pesq.mercados = d.pesq.mercados || []; d.pesq.produtos = d.pesq.produtos || []; return d.pesq; };
  const pqPorKg = (p, preco) => { const c = pqUn(p.qtd, p.un); return c && preco > 0 ? R$(preco / c.f) + '/' + c.u : ''; };
  const PQ_GRUPOS = ['Carnes, aves e peixes', 'Hortifruti', 'Mercearia', 'Laticínios, ovos e frios', 'Bebidas', 'Limpeza', 'Higiene pessoal'];
  const pqGrupoAuto = nm => { const x = norm(nm); if (/frango|carne|bisteca|bacon|lingui|hamburguer|empanado|merluza|sardinha|sassami|coxa|peixe|bovin|suin/.test(x)) return PQ_GRUPOS[0]; if (/abacaxi|alface|^alho|banana|^batata( inglesa| comum)?$|cebola|cenoura|coentro|limao|melancia|pimentao|^uva|^tomate/.test(x)) return PQ_GRUPOS[1]; if (/leite|creme de leite|requeij|queijo|margarina|^ovo|iogurte|manteiga/.test(x)) return PQ_GRUPOS[3]; if (/refriger|agua mineral|refresco|suco|cerveja/.test(x)) return PQ_GRUPOS[4]; if (/amaciante|desengord|detergente|esponja|sabao|agua sanitaria|papel toalha|sacola|desinf|limpa/.test(x)) return PQ_GRUPOS[5]; if (/creme dental|shampoo|sabonete|papel higien|desodor|condicion/.test(x)) return PQ_GRUPOS[6]; return PQ_GRUPOS[2]; };
  const pqGr = p => p.grupo || pqGrupoAuto(p.produto);
  const pqGrupos = P => (P.grupos && P.grupos.length) ? P.grupos : PQ_GRUPOS.map(n => ({ nome: n, cor: '' }));
  const pqGBg = (P, g) => { const c = ((pqGrupos(P).find(x => x.nome === g)) || {}).cor; return c ? 'color-mix(in srgb,' + c + ' 20%,var(--bg))' : 'var(--bg)'; };
  const pqOrd = P => P.produtos.slice().sort((a, b) => { const gl = pqGrupos(P).map(g => g.nome), ga = pqGr(a), gb = pqGr(b), ia = gl.indexOf(ga), ib = gl.indexOf(gb); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || ga.localeCompare(gb, 'pt-BR') || a.produto.localeCompare(b.produto, 'pt-BR') || (a.marca || '').localeCompare(b.marca || '', 'pt-BR'); });
  const pqAgora = t => { const x = t ? new Date(t) : new Date(), p2 = n => String(n).padStart(2, '0'); return p2(x.getDate()) + '/' + p2(x.getMonth() + 1) + '/' + x.getFullYear() + ' ' + p2(x.getHours()) + ':' + p2(x.getMinutes()); };
  // menor preço já pesquisado (em qualquer mercado) no momento em que o item entra na lista — fica guardado: pesquisas novas não mudam listas antigas
  const pqRef = (P, p) => { let b = null; (P.mercados || []).forEach(m => { const x = (p.precos || {})[m.id]; if (x && x.preco > 0 && (!b || x.preco < b.p)) b = { p: x.preco, m: m.nome, d: x.data }; }); return b; };
  const pqNomeP = p => p.produto + (p.marca ? ' ' + p.marca : '');
  const pqToks = s => normP(s).split(' ').filter(w => w.length > 2 && !/^(com|sem|para|tipo|pct|pacote|cx|caixa|und|unid|kg|ml|lt)$/.test(w));
  const pqSim = (a, b) => { const A = pqToks(a), B = pqToks(b); if (!A.length || !B.length) return 0; const bs = new Set(B); const inter = A.filter(w => bs.has(w) || B.some(v => v.length > 3 && (v.indexOf(w) === 0 || w.indexOf(v) === 0))).length; return inter / Math.min(A.length, B.length); };
  const pqListaTot = L => (L.itens || []).reduce((a, it) => a + (Number(it.qtd) || 0) * (Number(it.pu) || 0), 0);
  const pqSeed = d => { pqBase(d); return d; };
  function abaPesqTela(d, vis) {
    if (isMob()) vis = 'lista';
    const P = pqBase(d); P.listas = P.listas || []; const mes = ST.pesqMes || fechMes(); const mesBtn = '<input type="month" value="' + mes + '" onchange="kcbmPf.pesqMes(this.value)" style="' + IN + ';width:auto">';
    const topo = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px"><b style="font-size:1.1rem;display:inline-flex;align-items:center;gap:6px">' + icoG(ICO_MERC) + ' Mercado</b>' + B('Lista padrão (preços)', "kcbmPf.mercadoVis('pesq')", (vis === 'pesq' ? 'bp' : 'bo') + ' soDesk') + B('Lista de mercado do mês', "kcbmPf.mercadoVis('lista')", (vis === 'lista' ? 'bp' : 'bo') + ' soDesk') + '<div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">' + B('🤖 Pedir ao Claude para atualizar preços', 'kcbmPf.pesqPedir()', 'bp soDesk', 'Copia um pedido pronto, com todos os dados desta tela, para colar na conversa do Claude') + '</div></div>';
    const melhor = p => { let b = null; P.mercados.forEach(m => { const x = (p.precos || {})[m.id]; if (x && x.preco > 0 && (!b || x.preco < b.preco)) b = { id: m.id, preco: x.preco }; }); return b; };
    if (vis === 'pesq') {
      const comP = P.mercados.filter(m => P.produtos.some(q => (q.precos || {})[m.id] && q.precos[m.id].preco > 0)), semP = P.mercados.length - comP.length, MV = (ST.pesqTodosMerc || !comP.length) ? P.mercados : comP;
      const cab = [{ t: 'Produto' }, { t: 'Marca' }, { t: 'Embalagem' }].concat(MV.map(m => ({ t: E(m.nome), r: 1 }))).concat([{ t: '' }]), linhas = []; let gAtual = '';
      pqOrd(P).forEach(p => { const g = pqGr(p); if (g !== gAtual) { gAtual = g; linhas.push('<tr class="pqGrupo"><td colspan="' + cab.length + '" style="' + TD + ';position:static!important;max-width:none!important;font-weight:800;background:' + pqGBg(P, g) + '!important;border-left:4px solid ' + ((pqGrupos(P).find(x => x.nome === g) || {}).cor || 'var(--border)') + '">' + E(g) + '</td></tr>'); } const b = melhor(p);
        linhas.push('<tr>' + td('<b>' + E(p.produto) + '</b>') + td(E(p.marca || '—')) + td(E((p.qtd || '') + ' ' + (p.un || ''))) + MV.map(m => { const x = (p.precos || {})[m.id], vel = x && x.data && (new Date(hoje()) - new Date(x.data)) / 86400000 > 15; return '<td style="' + TD + ';text-align:right;white-space:nowrap;cursor:pointer" onclick="kcbmPf.pesqPreco(\'' + p.id + '\',\'' + m.id + '\')" title="Clique para informar/alterar o preço">' + (x && x.preco > 0 ? '<span style="font-weight:' + (b && b.id === m.id ? 800 : 400) + ';color:' + (b && b.id === m.id ? 'var(--teal)' : 'inherit') + '">' + R$(x.preco) + '</span><div style="font-size:10.5px;color:' + (vel ? '#dc2626' : 'var(--slate)') + '">' + br(x.data) + (vel ? ' · velho' : '') + (pqPorKg(p, x.preco) ? ' · ' + pqPorKg(p, x.preco) : '') + '</div>' : '<span style="color:var(--slate)">—</span>') + '</td>'; }).join('')
          + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + B('Marcas', "kcbmPf.pesqMarcas('" + p.id + "')", 'bo', 'Escolher até 5 marcas de preferência para este produto') + ' ' + B('✏️', "kcbmPf.pesqProdutoForm('" + p.id + "')", 'bo', 'Editar') + ' ' + B('🗑', "kcbmPf.pesqProdutoExcluir('" + p.id + "')") + '</td></tr>'); });
      return topo + '<style>#kpfPesq table th:nth-child(-n+3),#kpfPesq table td:nth-child(-n+3){position:sticky;background:var(--white);z-index:2}#kpfPesq table th:nth-child(1),#kpfPesq table td:nth-child(1){left:0;min-width:170px;max-width:170px}#kpfPesq table th:nth-child(2),#kpfPesq table td:nth-child(2){left:170px;min-width:90px;max-width:90px}#kpfPesq table th:nth-child(3),#kpfPesq table td:nth-child(3){left:260px;min-width:90px;max-width:90px;box-shadow:2px 0 0 var(--border)}#kpfPesq table thead th:nth-child(-n+3){z-index:5}</style><div id="kpfPesq"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">' + B('+ Produto / marca', "kcbmPf.pesqProdutoForm()", 'bp') + B('⚙ Grupos', 'kcbmPf.pesqGrupos()', 'bo', 'Criar, renomear, colorir ou excluir grupos de produtos') + B('+ Mercado', "kcbmPf.pesqMercadoForm()", 'bp') + B('Montar lista inicial', 'kcbmPf.pesqLista()', 'bp', 'Cria os itens padrão (sem marca) a partir das suas notas') + B('Trazer produtos das notas', 'kcbmPf.pesqTrazer()') + (semP > 0 || ST.pesqTodosMerc ? B(ST.pesqTodosMerc ? 'Ocultar mercados sem preço' : 'Mostrar mercados sem preço (' + semP + ')', 'kcbmPf.pesqVerTodos()') : '') + P.mercados.map(m => B('✏️ ' + E(m.nome), "kcbmPf.pesqMercadoForm('" + m.id + "')", 'bo', m.url || 'Editar mercado')).join('') + '</div>'
        + '<div style="font-size:12px;color:var(--slate);margin-bottom:8px">Produtos organizados por grupo. Clique no preço de um mercado para informar ou corrigir; o mais barato de cada linha fica em verde. Preço com mais de 15 dias aparece como "velho". Para ir ao mercado, monte uma lista na aba "Lista de mercado do mês".</div>'
        + tabela(cab, linhas, 'Nenhum produto ainda. Use "+ Produto / marca" ou "Montar lista inicial".') + '</div>';
    }
    // ── Lista de mercado do mês: várias listas por mês, carrinho com quantidade × preço da prateleira, e comparação com a nota ──
    const aberta = P.listas.find(l => l.id === ST.listaAberta);
    if (aberta) return topo + pqTelaLista(d, P, aberta);
    const doMes = P.listas.filter(l => l.mes === mes).sort((a, b) => (a.criado || 0) - (b.criado || 0));
    const cards = doMes.map(l => { const mc = P.mercados.find(m => m.id === l.mercadoId); return '<div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:180px"><b>' + E(l.nome || 'Lista') + '</b><div style="font-size:12px;color:var(--slate)">🏬 ' + E(mc ? mc.nome : 'mercado não definido') + ' · ' + (l.itens || []).length + ' item(ns) · criada em ' + pqAgora(l.criado) + ' · estimado <b>' + R$(pqListaTot(l)) + '</b>' + (l.nota ? ' · 🧾 nota comparada' : '') + (l.notaId ? ' · ✅ enviada para Notas' : '') + '</div></div>' + B('Abrir', "kcbmPf.listaAbrir('" + l.id + "')", 'bp') + B('🗑', "kcbmPf.listaExcluir('" + l.id + "')") + '</div>'; }).join('');
    return topo + '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">' + mesBtn + B('+ Nova lista', 'kcbmPf.listaNova()', 'bp') + '<span style="font-size:12px;color:var(--slate)">Pode ter mais de uma lista no mesmo mês (uma por mercado, por exemplo).</span></div>'
      + (cards ? '<div style="display:flex;flex-direction:column;gap:8px">' + cards + '</div>' : '<div style="padding:18px;color:var(--slate)">Nenhuma lista em ' + rotMes(mes) + '. Clique em "+ Nova lista", escolha o mercado e marque os produtos que quer levar.</div>');
  }
  function pqTelaLista(d, P, L) {
    const mc = P.mercados.find(m => m.id === L.mercadoId), tot = pqListaTot(L);
    const cab = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">' + B('← Listas', 'kcbmPf.listaFechar()') + '<input value="' + E(L.nome || '') + '" onchange="kcbmPf.listaRenomear(\'' + L.id + '\',this.value)" style="' + IN + ';flex:1 1 340px;min-width:260px;max-width:620px;font-weight:700;font-size:15px"> ' + sel('pqLM', [['', '— mercado —']].concat(P.mercados.map(m => [m.id, m.nome])), L.mercadoId || '', 'onchange="kcbmPf.listaMercado(\'' + L.id + '\',this.value)" style="width:auto"') + '<span style="font-size:12px;color:var(--slate)">' + rotMes(L.mes) + (L.criado ? ' · criada em ' + pqAgora(L.criado) : '') + '</span></div>'
      + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' + B('+ Produtos da lista padrão', "kcbmPf.listaAdd('" + L.id + "')", 'bp') + B('+ Item avulso', "kcbmPf.listaAvulso('" + L.id + "')") + B('🧾 Subir a nota fiscal da compra', "kcbmPf.listaNota('" + L.id + "')", 'bp') + '</div>';
    const itens = (L.itens || []).map(it => { const p = it.prodId && P.produtos.find(x => x.id === it.prodId), sug = p && p.precos && p.precos[L.mercadoId] && p.precos[L.mercadoId].preco > 0 ? p.precos[L.mercadoId].preco : 0, t = (Number(it.qtd) || 0) * (Number(it.pu) || 0);
      return '<div class="pqIt" data-iid="' + it.id + '" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 4px;border-bottom:1px solid var(--border)"><div style="flex:1 1 170px;min-width:150px"><b>' + E(it.nome) + '</b>' + (it.ref ? '<div style="font-size:11.5px;color:var(--slate)">Menor preço pesquisado: <b>' + R$(it.ref.p) + '</b> no <b>' + E(it.ref.m) + '</b> (' + br(it.ref.d) + ')</div><div class="pqCmp" data-ref="' + it.ref.p + '" style="font-size:11.5px;font-weight:700"></div>' : '<div style="font-size:11px;color:var(--slate)">sem preço pesquisado</div>') + '</div>'
        + '<label style="font-size:11px;color:var(--slate)">Qtd<br><input class="pqQ" value="' + E(it.qtd) + '" inputmode="decimal" oninput="kcbmPf.listaCalc()" onchange="kcbmPf.listaSalvaItem(\'' + L.id + '\',\'' + it.id + '\')" style="' + IN + ';width:64px;text-align:right"></label>'
        + '<label style="font-size:11px;color:var(--slate)">Unit. (R$)<br><input class="pqP" value="' + E(it.pu ? String(it.pu).replace('.', ',') : '') + '" placeholder="' + (sug ? String(sug).replace('.', ',') : '0,00') + '" inputmode="decimal" oninput="kcbmPf.listaCalc()" onchange="kcbmPf.listaSalvaItem(\'' + L.id + '\',\'' + it.id + '\')" style="' + IN + ';width:84px;text-align:right"></label>'
        + '<div style="min-width:84px;text-align:right"><div style="font-size:11px;color:var(--slate)">Total</div><b class="pqT">' + R$(t) + '</b></div>' + B('🗑', "kcbmPf.listaItemDel('" + L.id + "','" + it.id + "')") + '</div>'; }).join('');
    const barra = '<div id="pqBarra" style="position:sticky;bottom:0;background:var(--white);border:1px solid var(--border);border-radius:10px;padding:10px 14px;margin-top:10px;display:flex;justify-content:space-between;align-items:center;gap:10px;z-index:6;flex-wrap:wrap"><span>🛒 <b id="pqNIt">' + (L.itens || []).length + '</b> item(ns)</span><span style="font-size:13px">Menor preço pesquisado (total): <b id="pqRefTot">' + R$(0) + '</b></span><span style="font-size:13px">Diferença: <b id="pqDif">—</b></span><span>Total do carrinho: <b id="pqTotal" style="font-size:1.2rem">' + R$(tot) + '</b></span></div>';
    return cab + (itens || '<div style="padding:18px;color:var(--slate)">Lista vazia. Use "+ Produtos da lista padrão" para marcar o que quer levar.</div>') + barra + '<img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="kcbmPf.listaCalc()" style="display:none">' + (L.nota ? pqComparacao(d, P, L) : '');
  }
  function pqComparacao(d, P, L) {
    const N = L.nota, V = L.vinc || {}, usados = new Set(Object.values(V).filter(x => x >= 0)), opt = (sel0) => '<option value="-1">— não encontrei na nota —</option>' + (N.itens || []).map((x, i) => '<option value="' + i + '"' + (i === sel0 ? ' selected' : '') + '>' + E(x.desc) + ' (' + R$(x.vu) + ')</option>').join('');
    let dif = 0; const linhas = (L.itens || []).map(it => { const i = V[it.id] != null ? V[it.id] : -1, nx = i >= 0 ? N.itens[i] : null, pe = Number(it.pu) || 0, pn = nx ? nx.vu : 0, qd = Number(it.qtd) || 0, df = nx && pe ? (pn - pe) * qd : 0; dif += df;
      const st = !nx ? '<span style="color:#dc2626">não está na nota</span>' : !pe ? '<span style="color:var(--slate)">sem preço da etiqueta</span>' : Math.abs(pn - pe) < 0.005 ? '<span style="color:var(--teal)">✓ igual à etiqueta</span>' : pn > pe ? '<span style="color:#dc2626">⚠ nota mais cara ' + R$(df) + '</span>' : '<span style="color:var(--teal)">↓ nota mais barata ' + R$(df) + '</span>';
      return '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 4px;border-bottom:1px solid var(--border);font-size:12.5px"><div style="flex:1 1 150px;min-width:130px"><b>' + E(it.nome) + '</b><div style="color:var(--slate)">etiqueta ' + (pe ? R$(pe) : '—') + ' × ' + qd + '</div></div><select onchange="kcbmPf.listaVincula(\'' + L.id + '\',\'' + it.id + '\',this.value)" style="' + IN + ';max-width:230px">' + opt(i) + '</select><div style="min-width:120px;text-align:right">' + (nx ? 'nota ' + R$(pn) + '<br>' : '') + st + '</div></div>'; }).join('');
    const soltos = (N.itens || []).map((x, i) => usados.has(i) ? '' : '<div style="padding:4px 4px;font-size:12.5px;border-bottom:1px solid var(--border)">' + E(x.desc) + ' — ' + x.qtd + ' × ' + R$(x.vu) + ' = <b>' + R$(x.vt) + '</b></div>').join('');
    return '<div style="margin-top:18px;border-top:2px solid var(--ink);padding-top:10px"><div style="font-weight:800;margin-bottom:4px">🧾 Comparação com a nota — ' + E(N.fornecedor || '') + ' · ' + br(N.data) + '</div><div style="font-size:12px;color:var(--slate);margin-bottom:6px">Escolhi o que combinava sozinho. Onde errei, escolha na lista o item certo da nota.</div>' + linhas
      + '<div style="margin-top:8px;font-size:13px">Produtos na nota: <b>' + R$((N.itens || []).reduce((a, x) => a + x.vt, 0)) + '</b>' + (N.desconto ? ' · desconto ' + R$(N.desconto) : '') + ' · total pago <b>' + R$(N.total) + '</b> · carrinho que você marcou <b>' + R$(pqListaTot(L)) + '</b> · diferença de preço nos itens ligados: <b style="color:' + (dif > 0.004 ? '#dc2626' : 'var(--teal)') + '">' + R$(dif) + '</b></div>'
      + (soltos ? '<div style="margin-top:8px;font-weight:700;font-size:12.5px">Na nota e fora da lista</div>' + soltos : '')
      + '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">' + B(L.notaId ? '↻ Enviar de novo para Notas' : '➡ Enviar esta nota para a aba Notas (classificar e informar o pagamento)', "kcbmPf.listaEnviar('" + L.id + "')", 'bp') + B('Remover a nota desta lista', "kcbmPf.listaNotaTira('" + L.id + "')") + '</div></div>';
  }
  function abaNotas(d) {
    d.notas = d.notas || []; d.produtos = d.produtos || {};
    const vis = ST.notasVis || 'notas', anos = [...new Set(d.notas.map(n => (n.data || '').slice(0, 4)).filter(Boolean).concat([hoje().slice(0, 4)]))].sort().reverse(), ano = ST.notasAno && anos.indexOf(ST.notasAno) >= 0 ? ST.notasAno : anos[0];
    const topo = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px"><b style="font-size:1.1rem;display:inline-flex;align-items:center;gap:6px">' + icoG(ICO_NF) + ' Documentos</b>' + B('Notas', "kcbmPf.notasVis('notas')", vis === 'notas' ? 'bp' : 'bo') + B('Produtos e serviços do ano', "kcbmPf.notasVis('produtos')", vis === 'produtos' ? 'bp' : 'bo') + B('Pedidos', "kcbmPf.notasVis('pedidos')", vis === 'pedidos' ? 'bp' : 'bo') + sel('kpfNtAno', anos.map(a => [a, a]), ano, 'onchange="kcbmPf.notasAno(this.value)" style="width:auto"') + '<div style="margin-left:auto;display:flex;gap:6px">' + B('+ Novo pedido', 'kcbmPf.pedidoNovo()', 'bp') + B('+ Anexar nota fiscal', 'kcbmPf.notaAnexar()', 'bp') + '</div></div>';
    const doAno = d.notas.filter(n => (n.data || '').slice(0, 4) === ano).sort((a, b) => b.data.localeCompare(a.data));
    if (vis === 'pedidos') {
      const peds = (d.pagar || []).filter(it => it.pedido && (it.data || '').slice(0, 4) === ano).sort((a, b) => b.data.localeCompare(a.data)), linhas = [];
      peds.forEach(it => { const ab = !!(ST.pedAberto || {})[it.id], ls = linhasDeLanc(it); linhas.push('<tr style="cursor:pointer" onclick="kcbmPf.pedidoAbrir(\'' + it.id + '\')">' + td((ab ? '▼ ' : '▶ ') + br(it.data)) + td(E(it.fornecedor || '—')) + td(E(it.numero || '—')) + td(String(ls.length) + ' item(ns)') + td(R$(it.valor), 1) + td(it.forma === 'cartao' ? '💳 ' + E((((d.cartoes || []).find(c => c.id === it.cartaoId)) || {}).nome || 'cartão') : 'à vista / outro') + td(it.parcelado ? it.n + 'x' : '1x') + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + B('✏️', "kcbmPf.tituloEditar('pagar','" + it.id + "')", 'bo', 'Editar tipos e descrições') + ' ' + B('🗑', "kcbmPf.tituloExcluir('pagar','" + it.id + "')", 'bo', 'Excluir o pedido') + '</td></tr>');
        if (ab) linhas.push('<tr><td colspan="8" style="padding:0;background:rgba(127,127,127,.07)"><div style="padding:6px 12px 10px 30px"><table style="width:100%;border-collapse:collapse">' + ls.map(l => '<tr>' + td('<b>' + E(l.desc || '—') + '</b>') + td(E(l.forn || it.fornecedor || '')) + td(E(l.tipo || '—')) + td(R$(l.valor), 1) + '</tr>').join('') + '</table></div></td></tr>'); });
      return topo + '<div style="font-size:12px;color:var(--slate);margin-bottom:8px">Pedido = uma compra com vários itens, às vezes de vendedores diferentes (ex.: Amazon). Você informa o total, como pagou (cartão, parcelado...) e, para cada item, o produto/serviço, o vendedor e o tipo de gasto. Os itens entram em "Produtos e serviços do ano".</div>'
        + tabela([{ t: 'Data' }, { t: 'Loja' }, { t: 'Número' }, { t: 'Itens' }, { t: 'Total', r: 1 }, { t: 'Pagamento' }, { t: 'Parcelas' }, { t: '' }], linhas, 'Nenhum pedido neste ano. Clique em "+ Novo pedido".');
    }
    if (vis === 'notas') {
      const linhas = []; doAno.forEach(n => { const ab = !!(ST.notaAberta || {})[n.id]; linhas.push('<tr style="cursor:pointer" onclick="kcbmPf.notaAbrir(\'' + n.id + '\')">' + td((ab ? '▼ ' : '▶ ') + br(n.data)) + td(E(n.fornecedor || '—')) + td(E(nfNumero(n) || '—')) + td(String((n.itens || []).length) + ' item(ns)') + td(R$(n.total), 1) + td(nfRotPg(d, n)) + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + (n.pg && n.pg.tipo ? B('Pagamento', "kcbmPf.notaPagar('" + n.id + "')") : B('✔ Informar pagamento', "kcbmPf.notaPagar('" + n.id + "')", 'bp')) + ' ' + B('✏️', "kcbmPf.notaEditar('" + n.id + "')", 'bo', 'Editar produtos e dados') + ' ' + B('🗑', "kcbmPf.notaExcluir('" + n.id + "')", 'bo', 'Excluir a nota inteira') + '</td></tr>');
        if (ab) linhas.push('<tr><td colspan="7" style="padding:0;background:rgba(127,127,127,.07)"><div style="padding:6px 12px 10px 30px"><table style="width:100%;border-collapse:collapse">' + (n.itens || []).map((it, ix) => '<tr>' + td(E(it.desc) + (it.grupo ? ' <span style="color:var(--slate);font-size:11.5px">→ ' + E(it.grupo) + '</span>' : '')) + td(String(it.qtd) + ' ' + E(it.un || ''), 1) + td(R$(it.vu), 1) + td(R$(it.vt), 1) + '<td style="' + TD + ';text-align:right">' + B('🗑', "kcbmPf.notaItemExcluir('" + n.id + "'," + ix + ")", 'bo', 'Excluir só este produto') + '</td></tr>').join('') + '</table></div></td></tr>'); });
      return topo + '<div style="font-size:12px;color:var(--slate);margin-bottom:8px">Anexe o XML da nota (baixado do site da Fazenda) ou o PDF. Você confere os produtos, liga o fornecedor e diz como pagou: no cartão (a compra entra na fatura) ou vinculando a um lançamento que já existe.</div>'
        + tabela([{ t: 'Data' }, { t: 'Fornecedor' }, { t: 'Número' }, { t: 'Produtos' }, { t: 'Total', r: 1 }, { t: 'Pagamento' }, { t: '' }], linhas, 'Nenhuma nota neste ano. Clique em "Anexar nota fiscal".');
    }
    const q = normP(ST.notasBusca || ''), rows = []; doAno.forEach(n => (n.itens || []).forEach(it => { const nome = it.grupo || prodDe(d, it.desc) || it.desc; if (!q || normP(nome + ' ' + it.desc + ' ' + n.fornecedor).indexOf(q) >= 0) rows.push({ n, it, nome }); }));
    // compras e contas lançadas com descrição (Movimentação, cartão, pedidos): cada tipo/descrição vira uma linha desta lista
    (d.pagar || []).filter(x => (x.data || '').slice(0, 4) === ano).forEach(x => linhasDeLanc(x).forEach(l => { if (!l.desc) return; const forn = l.forn || x.fornecedor || ''; if (!q || normP(l.desc + ' ' + forn).indexOf(q) >= 0) rows.push({ n: { data: x.data, fornecedor: forn, numero: x.numero || '' }, it: { desc: l.desc, qtd: 1, un: '', vu: l.valor, vt: l.valor, tipo: l.tipo }, nome: l.desc }); }));
    const res = {}; rows.forEach(r => { const g = res[normP(r.nome)] = res[normP(r.nome)] || { nome: r.nome, qtd: 0, tot: 0, vezes: 0, forn: {} }; g.qtd += r.it.qtd; g.tot += r.it.vt; g.vezes++; const f = g.forn[r.n.fornecedor] = g.forn[r.n.fornecedor] || { q: 0, t: 0 }; f.q += r.it.qtd; f.t += r.it.vt; });
    const resL = Object.values(res).sort((a, b) => b.tot - a.tot).map(g => { const fs = Object.keys(g.forn).map(k => ({ k, pm: g.forn[k].q > 0 ? g.forn[k].t / g.forn[k].q : 0 })).filter(x => x.pm > 0).sort((a, b) => a.pm - b.pm); return '<tr>' + td('<b>' + E(g.nome) + '</b>') + td(String(g.vezes)) + td(String(Math.round(g.qtd * 1000) / 1000), 1) + td(R$(g.tot), 1) + td(g.qtd > 0 ? R$(g.tot / g.qtd) : '—', 1) + td(fs.length ? E(fs[0].k) + ' (' + R$(fs[0].pm) + ')' : '—') + '</tr>'; });
    const detL = rows.sort((a, b) => b.n.data.localeCompare(a.n.data)).map(r => '<tr>' + td(br(r.n.data)) + td('<b>' + E(r.nome) + '</b>' + (r.nome !== r.it.desc ? '<div style="font-size:11px;color:var(--slate)">' + E(r.it.desc) + '</div>' : '')) + td(String(r.it.qtd) + ' ' + E(r.it.un || ''), 1) + td(R$(r.it.vu), 1) + td(R$(r.it.vt), 1) + td(E(r.n.fornecedor)) + td(E(nfNumero(r.n) || '—')) + td(E(r.it.tipo || '—')) + '</tr>');
    return topo + '<div style="margin-bottom:10px">' + inp('kpfNtBusca', ST.notasBusca || '', 'text', 'placeholder="Buscar produto ou fornecedor (ex.: arroz)" oninput="kcbmPf.notasBusca(this.value)" style="max-width:360px"') + '</div>'
      + '<div style="font-weight:700;margin:6px 0">Resumo por produto ou serviço — ' + ano + '</div>' + tabela([{ t: 'Produto' }, { t: 'Compras' }, { t: 'Qtd total', r: 1 }, { t: 'Gasto total', r: 1 }, { t: 'Preço médio', r: 1 }, { t: 'Fornecedor mais barato' }], resL, 'Nenhum produto ou serviço neste ano.', 1)
      + '<div style="font-weight:700;margin:14px 0 6px">Todas as compras de produtos e serviços</div>' + tabela([{ t: 'Data' }, { t: 'Produto' }, { t: 'Qtd', r: 1 }, { t: 'Valor unit.', r: 1 }, { t: 'Valor total', r: 1 }, { t: 'Fornecedor' }, { t: 'Nº nota / pedido' }, { t: 'Tipo de gasto' }], detL, 'Nenhuma compra de produto ou serviço.');
  }
  function abaMovimentacao(d) {
    const mes = fechMes(), fl = ST.movFiltro || 'todos', rows = [];
    if (ST.movMesesRef !== mes) { ST.movMeses = null; ST.movMesesRef = mes; }
    const sel = ST.movMeses && ST.movMeses.length ? ST.movMeses.slice().sort() : [mes], conj = new Set(sel), mini = sel[0], trazer = !!ST.movAtras;
    // Data que manda no mês: a da BAIXA quando já foi pago/recebido; senão, o vencimento
    const dataEf = p => (p.pago && p.dataPago) ? p.dataPago : p.venc;
    const dataEfFat = f => { if (f.aberto > 0.004) return f.venc; const ds = (f.linhas || []).map(x => x.p.dataPago).filter(Boolean).sort(); return ds.length ? ds[ds.length - 1] : f.venc; };
    ['pagar', 'receber'].forEach(tipo => (d[tipo] || []).forEach(it => { if (it.forma === 'cartao') return; (it.parcelas || []).forEach(p => { const de = dataEf(p), vm = de.slice(0, 7); if (conj.has(vm) || (trazer && !p.pago && vm < mini)) rows.push({ tipo, venc: p.venc, ord: de, it, p, atras: !conj.has(vm) }); }); }));
    (d.cartoes || []).forEach(c => faturasDoCartao(d, c.id).forEach(f => { const de = dataEfFat(f), vm = de.slice(0, 7); if (conj.has(vm) || (trazer && f.aberto > 0.004 && vm < mini)) rows.push({ tipo: 'pagar', venc: f.venc, ord: de, fat: { c, f }, atras: !conj.has(vm) }); }));
    rows.sort((a, b) => (a.ord || a.venc).localeCompare(b.ord || b.venc));
    let aPagar = 0, aReceber = 0, pagoT = 0, recebT = 0;
    // Coluna Saldo (evolução): começa no saldo anterior da aba Saldo e soma cada linha na ordem da tabela; no fim bate com o "Saldo no fim do mês" da aba Saldo.
    // 31/12/2026 (pedido do dono): o saldo anterior é o dinheiro REAL das contas correntes no fim do mês anterior (saldo por caixa), não a projeção da aba Saldo.
    const ultK = sel[sel.length - 1], antBanco = (d.bancos || []).reduce((a, b) => a + cents(saldoBanco(d, b, somaMes(mini, -1))), 0);
    let sld = antBanco;
    const DT = 'width:100%;box-sizing:border-box;padding:2px 4px;font-size:11px;border-radius:5px;border:1px solid var(--border);background:var(--white);color:var(--ink)';
    const corS = v => v < 0 ? '#dc2626' : 'var(--teal)';
    const sdTd = dl => { sld += dl; return td('<span style="color:' + corS(sld) + ';font-weight:600">' + R$(sld / 100) + '</span>', 1); };
    // 31/12/2026 (pedido do dono): as pendências de meses anteriores (estimativa do que ainda deve entrar/sair) ficam na PRIMEIRA linha do mês e já entram no saldo do começo,
    // senão o mês parece no vermelho mesmo que o atrasado seja recebido. Só com "Tudo" (senão a conta não fecha). Se você trouxe as pendências para a tabela, elas já estão nas linhas.
    let pendLinha = '';
    if (fl === 'todos') {
      const fimU = fimMes(ultK), emTabela = p => trazer && !p.pago; let pend = 0;
      (d.receber || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.venc < mini + '-01' && !p.via && !emTabela(p) && (!p.pago || (p.dataPago && p.dataPago > fimU))) pend += cents(p.valor); }));
      (d.pagar || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.venc < mini + '-01' && !p.via && !emTabela(p) && (!p.pago || (p.dataPago && p.dataPago > fimU))) pend -= cents(p.valor); }));
      if (pend) { sld += pend; pendLinha = '<tr class="kpfRodape" style="background:rgba(127,127,127,.10)">' + td('') + td('') + td('') + td('') + td('Pendências de meses anteriores ainda em aberto (líquido) — já somadas no começo do mês') + td('') + td('<span style="color:' + corS(pend) + '">' + R$(pend / 100) + '</span>', 1) + td('<span style="color:' + corS(sld) + ';font-weight:700">' + R$(sld / 100) + '</span>', 1) + td('') + td('') + '</tr>'; }
    }
    const html = rows.filter(r => fl === 'todos' || r.tipo === fl).map(r => {
      const pag = r.tipo === 'pagar', badge = '<span style="font-size:11px;font-weight:700;padding:2px 7px;border-radius:99px;border:1px solid ' + (pag ? '#dc2626' : 'var(--teal)') + ';color:' + (pag ? '#dc2626' : 'var(--teal)') + '">' + (pag ? 'A pagar' : 'A receber') + '</span>';
      if (r.fat) {
        const c = r.fat.c; let f = r.fat.f; // compras já quitadas ANTES do saldo do banco (jaPagoAntes) não entram na tela: o dinheiro já saiu do saldo
        { const lh = f.linhas.filter(x => !x.p.jaPagoAntes); if (!lh.length) return ''; if (lh.length !== f.linhas.length) { const tot = lh.reduce((a, x) => a + cents(x.p.valor), 0), pg = lh.filter(x => x.p.pago).reduce((a, x) => a + cents(x.p.valor), 0); f = Object.assign({}, f, { linhas: lh, total: tot / 100, pago: pg / 100, aberto: (tot - pg) / 100, difBaixa: 0 }); } }
        const key = c.id + '|' + f.fatura, aberta = !!ST.movAberto[key], quit = f.aberto <= 0.004;
        const viaP = !!f.linhas.length && f.linhas.every(x => x.p.via);
        const fReal = Math.round((f.total + (quit ? (f.difBaixa || 0) : 0)) * 100) / 100; // 30/11/2026: valor real pago na baixa (diferença de centavos)
        if (quit) { if (!viaP) pagoT += fReal; } else aPagar += f.aberto;
        const sit = viaP ? '<span style="color:#a78bfa">quitada por parcelamento</span>' : quit ? '<span style="color:var(--teal)">paga</span>' : (r.atras ? '<span style="color:#dc2626">atrasada</span>' : 'em aberto');
        const acao = viaP ? '' : quit ? (f.linhas.some(x => x.p.baixaFatura) ? B('↩ Desfazer', "kcbmPf.faturaDesfazBaixa('" + c.id + "','" + f.fatura + "')") : '') : B('✔ Dar baixa', "kcbmPf.faturaBaixa('" + c.id + "','" + f.fatura + "')", 'bp');
        const dLin = E(JSON.stringify(f.linhas.map(x => [String(x.item.fornecedor || '') + ' ' + String(seloPorQuem(x.item) || '').replace(/<[^>]*>/g, ' ') + ' ' + br(x.item.data), String(x.item.tipo || ''), Math.round(x.p.valor * 100) / 100])));
        let h = '<tr data-venc="' + (f.venc || '') + '" data-lin="' + dLin + '" style="cursor:pointer' + (quit ? ';background:rgba(59,130,246,.16)' : '') + '" onclick="kcbmPf.movAbrir(\'' + key + '\')">' + '<td style="' + TD + ';width:26px;text-align:center" onclick="event.stopPropagation()"><input type="checkbox" class="kpfMovChk" data-v="' + cents(-(quit ? f.total : f.aberto)) + '" data-ab="' + (quit ? 0 : 1) + '" onclick="event.stopPropagation();kcbmPf.movSelCalc()"></td>' + td(br(f.venc)) + td(quit && r.ord !== f.venc ? br(r.ord) : (quit ? br(f.venc) : '')) + td(badge) + td('<span style="display:inline-flex;align-items:center;gap:6px"><span style="font-size:11px">' + (aberta ? '▼' : '▶') + '</span>' + emissorLogo(emissorDe(c), 20) + '<b>' + E(c.nome) + '</b> <span style="color:var(--slate);font-size:11.5px">fatura de ' + rotMes(f.fatura) + ' · <span class="kpfFatN">' + f.linhas.length + ' lançamento(s)</span></span></span>') + td('Cartão de crédito') + td('<span class="kpfFatV" style="color:#dc2626"' + (quit && f.difBaixa ? ' title="Fatura de ' + R$(f.total) + '; pago ' + R$(fReal) + ' (diferença ' + R$(f.difBaixa) + ')"' : '') + '>' + R$(-fReal) + '</span>', 1) + sdTd(-(cents(f.total) - f.linhas.filter(x => x.p.via).reduce((a, x) => a + cents(x.p.valor), 0))) + td(sit) + '<td style="' + TD + ';text-align:right;white-space:nowrap" onclick="event.stopPropagation()">' + acao + '</td></tr>';
        if (aberta) h += '<tr><td colspan="10" style="padding:0;background:rgba(127,127,127,.07)"><div style="padding:6px 12px 10px 38px"><table style="width:100%;border-collapse:collapse">' + f.linhas.map(x => '<tr>' + td(br(x.item.data)) + td(E(x.item.fornecedor) + seloPorQuem(x.item) + seloTransf(x.item)) + td(x.item.rec ? '↻ ' + recRot(x.item) : (x.item.parcelado ? x.p.n + '/' + x.item.n : 'à vista')) + td(E(x.item.tipo || '')) + td(R$(-x.p.valor), 1) + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + btnTransf(d, x) + B('✏️', "kcbmPf.tituloEditar('pagar','" + x.item.id + "'" + ',' + x.p.n + ")", 'bo', 'Editar esta compra') + ' ' + B('🗑', "kcbmPf.tituloExcluir('pagar','" + x.item.id + "'" + ',' + x.p.n + ")", 'bo', 'Excluir esta compra') + '</td></tr>').join('') + '</table></div></td></tr>';
        return h;
      }
      if (r.p && r.p.jaPagoAntes && r.p.pago) return '';
      const { it, p } = r, v = pag ? -p.valor : p.valor; if (p.pago) { if (!p.via) { if (pag) pagoT += p.valor; else recebT += p.valor; } } else if (pag) aPagar += p.valor; else aReceber += p.valor;
      const sit = p.via ? '<span style="color:#a78bfa">quitada por parcelamento</span>' : p.pago ? '<span style="color:var(--teal)">' + (pag ? 'paga' : 'recebida') + ' em ' + br(p.dataPago) + (p.extratoId ? ' · extrato' : '') + '</span>' : (r.atras ? '<span style="color:#dc2626">atrasada</span>' : 'em aberto');
      const acao = p.via ? '' : p.pago ? (p.extratoId ? '' : B('↩ Desfazer', "kcbmPf.parcelaDesfaz('" + r.tipo + "','" + it.id + "'," + p.n + ")")) : B(pag ? '✔ Pagar' : '✔ Receber', "kcbmPf.parcelaBaixa('" + r.tipo + "','" + it.id + "'," + p.n + ")", 'bp');
      return '<tr data-venc="' + (r.venc || '') + '"' + (p.pago ? ' style="background:' + (pag ? 'rgba(59,130,246,.16)' : 'rgba(34,197,94,.17)') + '"' : '') + '>' + '<td style="' + TD + ';width:26px;text-align:center" onclick="event.stopPropagation()"><input type="checkbox" class="kpfMovChk" data-v="' + cents(v) + '" data-ab="' + (p.pago ? 0 : 1) + '" onclick="event.stopPropagation();kcbmPf.movSelCalc()"></td>' + td(br(r.venc)) + td(p.pago && p.dataPago ? br(p.dataPago) : '') + td(badge) + td(E(it[pag ? 'fornecedor' : 'cliente']) + seloPorQuem(it) + (it.rec ? ' ↻' : '') + (it.parcelado ? ' <span style="color:var(--slate);font-size:11.5px">' + p.n + '/' + it.n + '</span>' : '')) + td(E(it.tipo || '')) + td('<span style="color:' + cor(v) + '">' + R$(v) + '</span>', 1) + sdTd(p.via ? 0 : (pag ? -cents(p.valor) : cents(p.valor))) + td(sit) + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + acao + ' ' + btnRepasse(d, { item: it, p }) + B('✏️', "kcbmPf.tituloEditar('" + r.tipo + "','" + it.id + "'" + ',' + p.n + ")", 'bo', 'Editar') + ' ' + B('Parcelas', "kcbmPf.tituloVer('" + r.tipo + "','" + it.id + "')") + (pag ? ' ' + B(ICO_UM, "kcbmPf.porQuemDefinir('" + r.tipo + "','" + it.id + "')") : '') + ' ' + B('🗑', "kcbmPf.tituloExcluir('" + r.tipo + "','" + it.id + "'" + ',' + p.n + ")") + '</td></tr>';
    });
    // Rodapé da evolução do saldo: só com "Tudo" (senão a conta não fecha). Soma o extrato do mês que não tem conta a pagar/receber ligada (classificado ou não: o dinheiro já passou no banco).
    if (fl === 'todos') {
      const rod = (txt, dl, forte) => { if (dl != null) sld += dl; return '<tr class="kpfRodape" style="background:rgba(127,127,127,.10);' + (forte ? 'font-weight:800' : '') + '">' + td('') + td('') + td('') + td('') + td(txt) + td('') + td(dl != null ? '<span style="color:' + corS(dl) + '">' + R$(dl / 100) + '</span>' : '', 1) + td('<span style="color:' + corS(sld) + ';font-weight:700">' + R$(sld / 100) + '</span>', 1) + td('') + td('') + '</tr>'; };
      let mvC = 0; (d.extrato || []).forEach(l => { if (!conj.has(String(l.data || '').slice(0, 7)) || (l.baixa && l.baixa.length)) return; const bk = (d.bancos || []).find(b => b.id === l.bancoId); if (bk && bk.saldoIniData && String(l.data) <= String(bk.saldoIniData)) return; mvC += cents(l.valor); });
      if (mvC) html.push(rod('Movimento de conta corrente do mês (extrato sem conta a pagar/receber ligada)', mvC));
      if (pendLinha) html.unshift(pendLinha); // pendências de meses anteriores: primeira linha do mês (calculada acima, já dentro do saldo)
      const linAba = saldoSerie(d).linhas.find(x => x.k === ultK);
      if (linAba) { const dif = cents(linAba.fim) - sld; if (Math.abs(dif) >= 1) html.push(rod('Diferença entre o que foi baixado nas contas e o que saiu/entrou no banco pelo extrato (conferir lançamentos e baixas)', dif)); }
      html.push(rod('Saldo no fim de ' + rotMes(ultK) + ' (caixa + o que ainda vence) — igual à aba Saldo', null, true));
    }
    const chip = (k, t) => '<button class="btn ' + (fl === k ? 'bp' : 'bo') + ' bsm" onclick="kcbmPf.movFiltro(\'' + k + '\')">' + t + '</button>';
    return '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">' + navMes(mes) + B('📅 ' + (ST.movMeses && ST.movMeses.length > 1 ? ST.movMeses.length + ' meses' : 'Meses / ano'), 'kcbmPf.movMesesAbrir()', (ST.movMeses && ST.movMeses.length > 1 ? 'bp' : 'bo') + ' soDesk') + '<button class="btn ' + (trazer ? 'bp' : 'bo') + ' bsm soDesk" title="Inclui o que venceu antes e ainda não foi pago" onclick="kcbmPf.movAtras()">' + (trazer ? '✓ ' : '') + 'Trazer pendências anteriores</button>' + chip('todos', 'Tudo') + chip('pagar', 'A pagar') + chip('receber', 'A receber') + '<div style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">' + B('+ Conta a pagar', "kcbmPf.tituloForm('pagar')", 'bp') + B('+ Conta a receber', "kcbmPf.tituloForm('receber')", 'bp') + '</div></div>'
      + '<div style="font-size:12px;color:var(--slate);margin-bottom:8px">' + (sel.length > 1 ? 'Mostrando: <b>' + sel.map(rotMes).join(', ') + '</b>. ' : 'Só o que vence em <b>' + rotMes(mes) + '</b> (pago ou não). ') + (trazer ? 'Com as pendências de meses anteriores. ' : 'Use o botão "Trazer pendências anteriores" para somar o que ficou sem pagar antes. ') + 'Compras no cartão aparecem somadas na fatura: clique na linha do cartão para abrir ou fechar o que compõe o valor. A baixa também é feita sozinha quando o extrato paga exatamente o valor no dia do vencimento.</div>'
      + tabela([{ t: '<input type="checkbox" title="Marcar todas as linhas" onclick="kcbmPf.movSelTodos(this)">' }, { t: 'Vencimento', f: '<div style="display:flex;flex-direction:column;gap:2px;min-width:118px"><input type="date" class="kpfFiltroIn" data-i="1de" title="Vencimento a partir de (clique para abrir o calendário)" oninput="kcbmPf.filtrar(this)" style="' + DT + '"><input type="date" class="kpfFiltroIn" data-i="1ate" title="Vencimento até" oninput="kcbmPf.filtrar(this)" style="' + DT + '"></div>' }, { t: 'Efetivação' }, { t: 'Movimento' }, { t: 'Descrição' }, { t: 'Tipo' }, { t: 'Valor', r: 1 }, { t: 'Saldo', r: 1, f: '<div title="Saldo anterior = dinheiro nas contas correntes no fim do mês anterior (Saldo por caixa). A coluna soma linha a linha a partir dele." style="font-size:11.5px;text-align:right;white-space:nowrap">anterior <b style="color:' + corS(antBanco) + '">' + R$(antBanco / 100) + '</b></div>' }, { t: 'Situação' }, { t: '<span id="kpfMovTot" style="font-weight:600;white-space:nowrap"></span><img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" onload="kcbmPf.movSelCalc()" style="display:none">', r: 1 }], html, 'Nada vence neste mês.')
      + '<div style="text-align:right;margin-top:8px;font-size:13px">A pagar <b style="color:#dc2626">' + R$(aPagar) + '</b> · Pago <b>' + R$(pagoT) + '</b> · A receber <b style="color:var(--teal)">' + R$(aReceber) + '</b> · Recebido <b>' + R$(recebT) + '</b></div>';
  }
  // ── Contas a pagar / receber ──
  function abaTitulos(d, tipo) {
    const pag = tipo === 'pagar', itens = (d[tipo] || []).slice().sort((a, b) => b.data.localeCompare(a.data));
    const linhas = itens.map(it => {
      const ps = it.parcelas || [], feitas = ps.filter(p => p.pago).length, forma = it.forma === 'cartao' ? (() => { const cc = d.cartoes.find(c => c.id === it.cartaoId) || {}; return '<span style="display:inline-flex;align-items:center;gap:6px">' + emissorLogo(emissorDe(cc), 20) + E(cc.nome || 'cartão') + '</span>'; })() : E({ avista: 'À vista / boleto', carne: 'Carnê', outro: 'Outro' }[it.forma] || '');
      const parc = it.rec ? '↻ todo mês, dia ' + it.diaVenc + (it.fim ? ' (até ' + rotMes(somaMes(it.fim, -1)) + ')' : '') : (it.parcelado ? it.n + 'x' : 'à vista');
      return '<tr>' + td(br(it.data)) + td(E(it[pag ? 'fornecedor' : 'cliente'])) + td(E(it.tipo || '')) + td(R$(it.valor), 1) + td(parc) + td(forma) + td(it.rec ? feitas + ' feitas · ' + (ps.length - feitas) + ' projetadas' : feitas + ' de ' + ps.length + ' ' + (pag ? 'pagas' : 'recebidas'))
        + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + B('Parcelas', "kcbmPf.tituloVer('" + tipo + "','" + it.id + "')") + ' ' + B('🗑', "kcbmPf.tituloExcluir('" + tipo + "','" + it.id + "')") + '</td></tr>';
    });
    return '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px"><div style="font-weight:700">' + (pag ? 'Compras a prazo e contas a pagar' : 'Receitas a prazo e contas a receber') + '</div><div style="margin-left:auto">' + B(pag ? '+ Registrar compra / conta' : '+ Registrar receita', "kcbmPf.tituloForm('" + tipo + "')", 'bp') + '</div></div>'
      + tabela([{ t: 'Data' }, { t: pag ? 'A quem pago' : 'De quem recebo' }, { t: pag ? 'Tipo de gasto' : 'Tipo de receita' }, { t: 'Valor', r: 1 }, { t: 'Parcelas / recorrência' }, { t: 'Forma' }, { t: 'Situação' }, { t: '' }], linhas, pag ? 'Nenhuma conta registrada.' : 'Nenhuma receita a receber registrada.');
  }
  // ── Cartões ──
  function abaCartoes(d) {
    const cards = d.cartoes.map(c => {
      const gr = gruposCartoes(d).find(g => g.membros.some(x => x.id === c.id)), unif = gr && gr.membros.length > 1, limG = Number(gr.mestre.limite) || 0, usado = unif ? grupoUso(d, gr, fechMes()) : limiteUsado(d, c.id, fechMes()), disp = limG - usado, sel2 = ST.cartaoSel === c.id, tm = temaCartao(c.cor);
      return '<div draggable="true" ondragstart="kcbmPf.arrastarIni(event,\'cartao\',\'' + c.id + '\')" ondragend="kcbmPf.arrastarFim(event)" ondragover="kcbmPf.arrastarSobre(event,\'cartao\')" ondrop="kcbmPf.soltar(event,\'cartao\',\'' + c.id + '\')" onclick="kcbmPf.cartaoSel(\'' + c.id + '\')" style="cursor:grab;min-width:215px;flex:0 0 245px;scroll-snap-align:start;padding-bottom:26px !important;border:' + (sel2 ? '3px' : '2px') + ' solid ' + (sel2 ? tm.sel : tm.borda) + ';border-radius:12px;padding:6px 12px 9px;background:' + tm.bg + ';color:' + tm.fg + ';position:relative"><div style="display:flex;justify-content:space-between;align-items:center"><b style="display:flex;align-items:center;gap:8px;' + (imagemDe(c) ? 'font-size:11px;font-weight:600' : '') + '">' + (imagemDe(c) ? '' : emissorLogo(emissorDe(c), 28)) + E(c.nome) + '</b><span class="kpfEdit" onclick="event.stopPropagation()">' + B('✏️', "kcbmPf.cartaoForm('" + c.id + "')") + '</span></div>'
        + (imagemDe(c) ? '<img src="' + imagemDe(c) + '" alt="" style="display:block;width:auto;max-width:62%;max-height:150px;height:auto;border-radius:7px;margin:3px 0 2px">' : '')
        + '<div style="font-size:11px;color:' + tm.mut + ';margin:3px 0">' + (c.mesmoDia ? 'vence no mesmo dia da compra, no mês seguinte' : 'fecha dia ' + (c.fechamento || '—') + ' · vence dia ' + (c.vencimento || '—')) + (!c.mesmoDia && c.fechamento >= 1 ? ' · melhor dia de compra: ' + (c.fechamento >= 31 ? 1 : +c.fechamento + 1) : '') + '</div><div style="font-size:11px;line-height:1.5">' + (unif ? '<span style="font-size:11px;color:' + tm.mut + '">Limite unificado: ' + gr.membros.map(x => E(x.nome)).join(' + ') + '</span><br>' : '') + 'Limite <b>' + R$(limG) + '</b><br>Em uso' + (unif ? ' (grupo)' : '') + ' em ' + fechMes().slice(5, 7) + '/' + fechMes().slice(0, 4) + ' <b style="color:' + tm.neg + '">' + R$(usado) + '</b><br>Disponível <b style="color:' + (disp < 0 ? tm.neg : tm.pos) + '">' + R$(disp) + '</b></div>' + (c.bandeira && !imagemDe(c) ? '<span title=\"' + E(c.bandeira) + '\" style=\"position:absolute;right:12px;bottom:10px;line-height:0\">' + bandeiraSvg(c.bandeira, 22) + '</span>' : '') + '</div>';
    }).join('');
    let det = ''; const c = d.cartoes.find(x => x.id === ST.cartaoSel);
    if (c) {
      const fats = faturasDoCartao(d, c.id), prox = fats.filter(f => f.aberto > 0.004)[0];
      const linhas = []; fats.forEach(f => {
        const ab = !!ST.movAberto['f|' + c.id + '|' + f.fatura];
        linhas.push('<tr style="' + (ST.mesFatura === f.fatura ? 'background:rgba(20,184,166,.12)' : '') + ';cursor:pointer" onclick="kcbmPf.faturaSel(\'' + f.fatura + '\')">' + td('<span style="display:inline-flex;align-items:center;gap:8px"><span onclick="event.stopPropagation()">' + B(ab ? '▼' : '▶', "kcbmPf.faturaAbrir('" + c.id + "','" + f.fatura + "')", 'bo', 'Ver as compras que formam esta fatura') + '</span><b>' + rotMes(f.fatura) + '</b></span>') + td(br(f.venc)) + td(R$(f.total), 1) + td(R$(f.pago), 1) + td('<b style="color:' + (f.aberto > 0.004 ? '#dc2626' : 'var(--teal)') + '">' + R$(f.aberto) + '</b>', 1) + '</tr>');
        if (ab) linhas.push('<tr><td colspan="5" style="padding:0;background:rgba(127,127,127,.07)"><div style="padding:6px 12px 10px 38px"><table style="width:100%;border-collapse:collapse"><tr><th style="' + TD + ';text-align:left">Data</th><th style="' + TD + ';text-align:left">Compra</th><th style="' + TD + ';text-align:left">Parcela</th><th style="' + TD + ';text-align:left">Tipo</th><th style="' + TD + ';text-align:right">Valor</th><th style="' + TD + '"></th></tr>'
          + f.linhas.map(x => '<tr>' + td(br(x.item.data)) + td(E(x.item.fornecedor) + seloPorQuem(x.item) + seloTransf(x.item)) + td(x.item.rec ? '↻ ' + recRot(x.item) : (x.item.parcelado ? x.p.n + '/' + x.item.n : 'à vista')) + td(E(x.item.tipo || '')) + td(R$(-x.p.valor), 1) + '<td style="' + TD + ';text-align:right;white-space:nowrap" onclick="event.stopPropagation()">' + btnTransf(d, x) + (x.p.pago ? '' : B('✏️', x.item.manual ? "kcbmPf.saldoCartaoEditar('" + x.item.id + "')" : "kcbmPf.tituloEditar('pagar','" + x.item.id + "'" + ',' + x.p.n + ")", 'bo', 'Editar')) + ' ' + B('🗑', "kcbmPf.tituloExcluir('pagar','" + x.item.id + "'" + ',' + x.p.n + ")", 'bo', 'Excluir') + '</td></tr>').join('')
          + '<tr style="font-weight:700"><td colspan="4" style="' + TD + ';text-align:right">Total da fatura</td><td style="' + TD + ';text-align:right;white-space:nowrap">' + R$(-f.total) + '</td><td style="' + TD + '"></td></tr></table></div></td></tr>');
      });
      const fs = fats.find(f => f.fatura === ST.mesFatura);
      const compras = fs ? tabela([{ t: 'Compra' }, { t: 'A quem pago' }, { t: 'Parcela' }, { t: 'Valor', r: 1 }, { t: 'Situação' }, { t: '' }], fs.linhas.map(x => '<tr>' + td(br(x.item.data)) + td(E(x.item.fornecedor) + seloPorQuem(x.item) + seloTransf(x.item)) + td(x.item.rec ? '↻ ' + recRot(x.item) : (x.item.parcelado ? x.p.n + '/' + x.item.n : 'à vista')) + td('<span style="color:' + cor(x.p.valor) + '">' + R$(x.p.valor) + '</span>', 1) + td(x.p.pago ? '<span style="color:var(--teal)">paga em ' + br(x.p.dataPago) + '</span>' : 'em aberto') + '<td style="' + TD + ';text-align:right;white-space:nowrap">' + btnTransf(d, x) + (x.p.pago ? '' : B('✏️', x.item.manual ? "kcbmPf.saldoCartaoEditar('" + x.item.id + "')" : "kcbmPf.tituloEditar('pagar','" + x.item.id + "'" + ',' + x.p.n + ")", 'bo', 'Editar')) + ' ' + B('🗑', "kcbmPf.tituloExcluir('pagar','" + x.item.id + "'" + ',' + x.p.n + ")", 'bo', 'Excluir') + '</td></tr>'), '') : '';
      det = '<div style="margin-top:16px"><div style="font-weight:700;margin-bottom:6px;display:flex;align-items:center;gap:8px">' + emissorLogo(emissorDe(c), 24) + 'Faturas — ' + E(c.nome) + ' ' + B('+ Saldo inicial', "kcbmPf.faturaManual('" + c.id + "')", 'bo', 'Informe quanto você já deve numa fatura que existe (ex.: a de novembro), sem detalhar as compras') + (prox ? ' <span style="font-weight:400;color:var(--slate)">· próxima a pagar: ' + rotMes(prox.fatura) + ', vence ' + br(prox.venc) + ', <b style="color:#dc2626">' + R$(prox.aberto) + '</b></span>' : '') + ' ' + B('+ Conta a pagar', "kcbmPf.tituloForm('pagar',{forma:'cartao',cartaoId:'" + c.id + "'})", 'bp', 'Lança uma compra neste cartão (aparece também na Movimentação)') + ' ' + B('+ Conta a receber', "kcbmPf.tituloForm('receber')", 'bp', 'Lança uma receita (aparece também na Movimentação)') + '</div>'
        + tabela([{ t: 'Fatura (fechamento)' }, { t: 'Vencimento' }, { t: 'Total', r: 1 }, { t: 'Pago', r: 1 }, { t: 'Em aberto', r: 1 }], linhas, 'Nenhuma compra neste cartão ainda.')
        + (fs ? '<div style="margin-top:12px;display:flex;align-items:center;gap:10px"><b>Compras da fatura de ' + rotMes(fs.fatura) + '</b>' + B('⚖ Ajustar fatura', "kcbmPf.faturaAjuste('" + c.id + "','" + fs.fatura + "')", 'bo', 'Informe o valor correto da fatura e o site lança a diferença como ajuste') + (fs.aberto > 0.004 ? B('✔ Dar baixa', "kcbmPf.faturaBaixa('" + c.id + "','" + fs.fatura + "')", 'bp', 'Marca a fatura inteira como paga na data que você informar') : '') + (fs.pago > 0.004 ? B('↩ Desfazer baixa', "kcbmPf.faturaDesfazBaixa('" + c.id + "','" + fs.fatura + "')", 'bo', 'Volta a fatura para em aberto (só as baixas feitas por aqui)') : '') + '</div>' + compras : '<div style="font-size:12px;color:var(--slate);margin-top:6px">Clique numa fatura para ver as compras dela e ajustar o valor.</div>') + '</div>';
    }
    const refM = fechMes(), gs = gruposCartoes(d), limTot = gs.reduce((a, g) => a + (Number(g.mestre.limite) || 0), 0), usoTot = gs.reduce((a, g) => a + grupoUso(d, g, refM), 0), fv = faturasQueVencemNoMes(d, refM), aPagar = fv.reduce((a, f) => a + f.aberto, 0), jaPago = fv.reduce((a, f) => a + f.pago, 0);
    const mini = (t, v, sub, cor) => '<div style="flex:1 1 170px;min-width:150px;border:1px solid var(--border);border-radius:10px;padding:9px 12px;background:var(--white)"><div style="font-size:11px;color:var(--slate);font-weight:600">' + t + '</div><div style="font-size:18px;font-weight:800;color:' + (cor || 'var(--ink)') + ';margin:2px 0">' + R$(v) + '</div><div style="font-size:11px;color:var(--slate)">' + sub + '</div></div>';
    const resumo = d.cartoes.length ? '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">' + mini('A pagar em ' + refM.slice(5, 7) + '/' + refM.slice(0, 4), aPagar, fv.length + ' fatura(s) vencendo' + (jaPago > 0.004 ? ' · já pago ' + R$(jaPago) : ''), aPagar > 0.004 ? '#dc2626' : '') + mini('Limite total', limTot, gs.length + ' limite(s)' + (gs.length < d.cartoes.length ? ' · unificados contam 1 vez' : '')) + mini('Em uso até ' + refM.slice(5, 7) + '/' + refM.slice(0, 4), usoTot, limTot ? Math.round(usoTot / limTot * 100) + '% do limite' : '') + mini('Disponível', limTot - usoTot, 'limite total − em uso', limTot - usoTot < 0 ? '#dc2626' : 'var(--teal)') + '</div>' : '';
    return resumo + '<div style="display:flex;align-items:center;margin-bottom:10px"><div style="font-weight:700">Cartões de crédito</div><div style="margin-left:auto">' + B('+ Novo cartão', 'kcbmPf.cartaoForm()', 'bp') + '</div></div>'
      + (cards ? carrossel('kpfCarCartoes', cards) : '<div style="color:var(--slate);padding:16px">Nenhum cartão cadastrado. Cadastre para escolher na compra parcelada ou recorrente.</div>') + det;
  }
  // ── Saldo a pagar / a receber (depois dos cartões): faturas que vencem no mês + contas fora do cartão ──
  // Saldo (31/12/2026): UMA conta só. Saldo no fim do mês = dinheiro nas contas correntes (saldo por caixa) + o que ainda vai receber − o que ainda vai pagar (contas e faturas), tudo até o fim do mês.
  // "Ainda" = vence até o fim do mês e não foi baixado até o fim do mês. Meses futuros: o caixa é o de hoje e acumula-se o que vence.
  function saldoSerie(d) {
    const B = fechMes(), mesMax = somaMes(B, 12), linhas = [];
    const caixaEm = mes => (d.bancos || []).reduce((a, b) => a + cents(saldoBanco(d, b, mes)), 0);
    const abertoAte = mes => {
      const fim = fimMes(mes); let r = 0, pg = 0, ft = 0; const aberta = p => p.venc <= fim && !p.via && !(p.pago && p.dataPago && p.dataPago <= fim);
      (d.receber || []).forEach(it => (it.parcelas || []).forEach(p => { if (aberta(p)) r += cents(p.valor); }));
      (d.pagar || []).forEach(it => (it.parcelas || []).forEach(p => { if (aberta(p)) { if (it.forma === 'cartao') ft += cents(p.valor); else pg += cents(p.valor); } }));
      return { r, pg, ft };
    };
    const ant0 = caixaEm(somaMes(B, -1)), a0 = abertoAte(somaMes(B, -1));
    let antFim = ant0 + a0.r - a0.pg - a0.ft;
    for (let k = B; k <= mesMax; k = somaMes(k, 1)) {
      const cx = caixaEm(k), a = abertoAte(k), fim = cx + a.r - a.pg - a.ft;
      linhas.push({ k, ant: antFim / 100, cx: cx / 100, r: a.r / 100, pg: a.pg / 100, ft: a.ft / 100, fim: fim / 100 }); antFim = fim;
    }
    return { linhas, mesIni: B, mesMax, m: B, ant0: ant0 / 100 };
  }
  function abaSaldo(d) {
    const SS = saldoSerie(d), { linhas, m } = SS; ST.mesSaldo = m;
    const L = linhas[0] || { cx: 0, r: 0, pg: 0, ft: 0, fim: 0 };
    const card = (t, v, c, sub, grande) => '<div class="sCard' + (grande ? ' sGrande' : '') + '" style="flex:0 1 ' + (grande ? 215 : 170) + 'px;min-width:140px;border:' + (grande ? '2px solid var(--ink)' : '1px solid var(--border)') + ';border-radius:10px;padding:8px 12px"><div style="font-size:11.5px;color:var(--slate)">' + t + '</div><div style="font-size:' + (grande ? '1.3rem' : '1.05rem') + ';font-weight:800;color:' + c + '">' + R$(v) + '</div>' + (sub ? '<div style="font-size:11px;color:var(--slate)">' + sub + '</div>' : '') + '</div>';
    const cabec = '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px"><b style="font-size:1.1rem" title="O mês vem da data lá em cima, no topo do site">' + rotMes(m) + '</b><div style="margin-left:auto">' + B('⚙ Saldos iniciais', 'kcbmPf.saldoIniForm()') + '</div></div>'
      + '<div style="font-size:12px;color:var(--slate);margin-bottom:12px">Uma conta só: <b>o que você tem nas contas correntes</b> (saldo de todos os bancos, com o extrato lançado) <b>+ o que ainda vai receber − o que ainda vai pagar</b> (contas e faturas de cartão) até o fim do mês. É o saldo que sobra no fim do mês, e o que vence depois entra nos meses seguintes. O saldo negativo da conta corrente já entra aqui como dívida: quando o dinheiro cair, ele abate.</div>';
    const cards = '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">'
      + card('Tenho nas contas', L.cx, L.cx < 0 ? '#dc2626' : 'var(--ink)', 'soma dos saldos dos bancos até o fim de ' + rotMes(m))
      + card('(+) Ainda a receber', L.r, 'var(--teal)', 'vence até o fim do mês e não foi recebido')
      + card('(−) Ainda a pagar', L.pg, '#dc2626', 'contas fora do cartão, não pagas')
      + card('(−) Faturas ainda abertas', L.ft, '#dc2626', 'faturas que vencem até o fim do mês')
      + card('Saldo no fim do mês', L.fim, L.fim < 0 ? '#dc2626' : '#16a34a', 'caixa + a receber − a pagar', true) + '</div>';
    const cor2 = v => '<span style="color:' + (v < 0 ? '#dc2626' : 'var(--teal)') + '">' + R$(v) + '</span>';
    const tab = tabela([{ t: 'Mês' }, { t: 'Nas contas', r: 1 }, { t: 'Ainda a receber', r: 1 }, { t: 'Ainda a pagar', r: 1 }, { t: 'Faturas abertas', r: 1 }, { t: 'Saldo no fim do mês', r: 1 }],
      linhas.slice(0, 13).map(x => '<tr' + (x.k === m ? ' style="font-weight:700;background:rgba(127,127,127,.12)"' : '') + '>' + td(rotMes(x.k)) + td(cor2(x.cx), 1) + td('<span style="color:var(--teal)">' + R$(x.r) + '</span>', 1) + td(R$(-x.pg), 1) + td(R$(-x.ft), 1) + td('<b>' + cor2(x.fim) + '</b>', 1)), '', 1);
    return cabec + cards + '<div class="soDesk"><div style="font-weight:700;margin:14px 0 4px">Como fica nos próximos meses</div><div style="font-size:11.5px;color:var(--slate);margin-bottom:6px">Os meses de frente usam o dinheiro que há hoje nas contas e vão somando o que vence (receitas, contas e faturas).</div>' + tab + '</div>';
  }

  // ── Saldo por caixa: só o que EFETIVAMENTE aconteceu (baixas dadas), mês a mês.
  // Começa com o saldo dos bancos (saldo inicial de cada um); depois soma o recebido e tira o que foi pago em contas e em faturas de cartão.
  function abaSaldoCaixa(d) {
    const bancos = d.bancos || [], ev = { rec: {}, pag: {}, fat: {}, mov: {} }, abre = {};
    const add = (tipo, data, v) => { const k = String(data || '').slice(0, 7); if (/^\d{4}-\d{2}$/.test(k)) ev[tipo][k] = (ev[tipo][k] || 0) + cents(v); };
    (d.receber || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.pago && p.dataPago) add('rec', p.dataPago, p.valor); }));
    (d.pagar || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.pago && p.dataPago && !p.via) add(it.forma === 'cartao' ? 'fat' : 'pag', p.dataPago, Number(p.valor) + Number(p.difBaixa || 0)); })); // difBaixa: diferença de centavos informada na baixa da fatura
    // movimento de conta corrente: linhas do extrato classificadas como gasto/entrada (sem baixa em conta a pagar/receber) — também aconteceu no banco
    (d.extrato || []).forEach(l => { if (l.baixa && l.baixa.length) return; /* 30/11/2026: entra também o que ainda não foi classificado (o dinheiro já passou no banco) — assim bate com a soma dos saldos das contas correntes */ const bk = bancos.find(b => b.id === l.bancoId); if (bk && bk.saldoIniData && String(l.data) <= String(bk.saldoIniData)) return; add('mov', l.data, l.valor); });
    // o saldo inicial de cada banco entra no mês seguinte à data do saldo (ou no 1º mês com movimento, se não tiver data)
    const meses = [].concat(Object.keys(ev.rec), Object.keys(ev.pag), Object.keys(ev.fat), Object.keys(ev.mov));
    bancos.forEach(b => { if (!Number(b.saldoIni)) return; const k = b.saldoIniData ? somaMes(b.saldoIniData.slice(0, 7), 1) : null; if (k) { abre[k] = (abre[k] || 0) + cents(b.saldoIni); meses.push(k); } });
    const semData = bancos.filter(b => Number(b.saldoIni) && !b.saldoIniData).reduce((a, b) => a + cents(b.saldoIni), 0);
    const mesIni = meses.length ? meses.reduce((x, y) => x < y ? x : y) : fechMes(); if (semData) abre[mesIni] = (abre[mesIni] || 0) + semData;
    const mesMax = somaMes(fechMes() > mesIni ? fechMes() : mesIni, LIMITE_MESES); let m = fechMes(); if (m < mesIni) m = mesIni; if (m > mesMax) m = mesMax;
    const linhas = []; let acum = 0;
    for (let k = mesIni; k <= somaMes(m, 12) && k <= mesMax; k = somaMes(k, 1)) {
      const ini = acum + (abre[k] || 0), r = ev.rec[k] || 0, pg = ev.pag[k] || 0, ft = ev.fat[k] || 0, mv = ev.mov[k] || 0; acum = ini + mv + r - pg - ft;
      linhas.push({ k, ant: ini / 100, mv: mv / 100, r: r / 100, pg: pg / 100, ft: ft / 100, fim: acum / 100 });
    }
    const L = linhas.find(x => x.k === m) || { ant: 0, mv: 0, r: 0, pg: 0, ft: 0, fim: 0 };
    const card = (t, v, c, sub, grande) => '<div class="sCard' + (grande ? ' sGrande' : '') + '" style="flex:0 1 ' + (grande ? 215 : 160) + 'px;min-width:140px;border:' + (grande ? '2px solid var(--ink)' : '1px solid var(--border)') + ';border-radius:10px;padding:8px 12px"><div style="font-size:11.5px;color:var(--slate)">' + t + '</div><div style="font-size:' + (grande ? '1.3rem' : '1.05rem') + ';font-weight:800;color:' + c + '">' + R$(v) + '</div>' + (sub ? '<div style="font-size:11px;color:var(--slate);margin-top:2px">' + sub + '</div>' : '') + '</div>';
    const cabec = '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px"><b style="font-size:1.1rem">' + rotMes(m) + '</b><div style="margin-left:auto">' + B('⚙ Saldo inicial dos bancos', "kcbmPf.aba('extrato')") + '</div></div>'
      + '<div style="font-size:12px;color:var(--slate);margin-bottom:12px">Só o que de fato aconteceu: o saldo dos bancos mais o que você deu baixa como recebido, menos o que deu baixa como pago em contas e em faturas de cartão, pela data da baixa. Entra também o movimento de conta corrente (o que você classificou no extrato). O saldo do fim do mês passa para o mês seguinte. Mude o mês pelas setas lá em cima.</div>';
    const cards = '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">'
      + card('Saldo anterior (bancos)', L.ant, L.ant < 0 ? '#dc2626' : 'var(--ink)', 'saldo dos bancos + o que sobrou do mês anterior')
      + card('(±) Movimento de conta corrente', L.mv, L.mv < 0 ? '#dc2626' : 'var(--teal)', 'o que você classificou no extrato (gasto/entrada) e não é conta a pagar/receber')
      + card('(+) Recebido no mês', L.r, 'var(--teal)', 'contas a receber com baixa no mês')
      + card('(−) Contas pagas', L.pg, '#dc2626', 'contas a pagar com baixa no mês')
      + card('(−) Faturas pagas', L.ft, '#dc2626', 'faturas de cartão com baixa no mês')
      + card('Saldo por caixa no fim do mês', L.fim, L.fim < 0 ? '#dc2626' : '#16a34a', 'passa para o mês seguinte', true) + '</div>';
    const tab = tabela([{ t: 'Mês' }, { t: 'Saldo anterior', r: 1 }, { t: 'Mov. conta corrente', r: 1 }, { t: 'Recebido', r: 1 }, { t: 'Contas pagas', r: 1 }, { t: 'Faturas pagas', r: 1 }, { t: 'Saldo no fim do mês', r: 1 }],
      linhas.filter(x => x.k >= m).slice(0, 13).map(x => '<tr' + (x.k === m ? ' style="font-weight:700;background:rgba(127,127,127,.12)"' : '') + '>' + td(rotMes(x.k)) + td(R$(x.ant), 1) + td('<span style="color:' + (x.mv < 0 ? '#dc2626' : 'var(--teal)') + '">' + R$(x.mv) + '</span>', 1) + td('<span style="color:var(--teal)">' + R$(x.r) + '</span>', 1) + td(R$(-x.pg), 1) + td(R$(-x.ft), 1) + td('<b style="color:' + (x.fim < 0 ? '#dc2626' : '#16a34a') + '">' + R$(x.fim) + '</b>', 1) + '</tr>'), 'Sem dados.', true);
    return cabec + cards + '<div style="font-weight:700;margin:14px 0 6px">Mês a mês (pelo que foi baixado)</div>' + tab;
  }
  // ── Efetivado: só o que de fato foi pago/recebido (pela data da baixa); o saldo passa para o mês seguinte ──
  function blocoEfetivado(d, m) {
    const ini = m + '-01', fim = m + '-31', ev = [];
    (d.pagar || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.pago && p.dataPago) ev.push({ k: it.forma === 'cartao' ? 'fat' : 'pag', data: p.dataPago, valor: Number(p.valor) || 0, it, p }); }));
    (d.receber || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.pago && p.dataPago) ev.push({ k: 'rec', data: p.dataPago, valor: Number(p.valor) || 0, it, p }); }));
    const soma = (k, f) => ev.filter(e => e.k === k && f(e.data)).reduce((a, e) => a + cents(e.valor), 0) / 100;
    const noMes = x => x >= ini && x <= fim, antes = x => x < ini;
    const fatM = soma('fat', noMes), pagM = soma('pag', noMes), recM = soma('rec', noMes);
    const ant = (cents(soma('rec', antes)) - cents(soma('pag', antes)) - cents(soma('fat', antes))) / 100, saldo = (cents(ant) + cents(recM) - cents(pagM) - cents(fatM)) / 100;
    const card = (t, v, c, sub) => '<div style="flex:1 1 220px;border:1px solid var(--border);border-radius:10px;padding:10px 14px"><div style="font-size:11.5px;color:var(--slate)">' + t + '</div><div style="font-size:1.15rem;font-weight:700;color:' + c + '">' + R$(v) + '</div>' + (sub ? '<div style="font-size:10.5px;color:var(--slate)">' + sub + '</div>' : '') + '</div>';
    // faturas pagas no mês (uma linha por cartão/fatura)
    const fg = {}; ev.filter(e => e.k === 'fat' && noMes(e.data)).forEach(e => { const key = e.it.cartaoId + '|' + (e.p.fatura || ''); const g = fg[key] = fg[key] || { cartao: (d.cartoes || []).find(c => c.id === e.it.cartaoId), fatura: e.p.fatura || '', venc: e.p.venc || '', data: e.data, valor: 0 }; g.valor += e.valor; if (e.data > g.data) g.data = e.data; });
    const fatLin = Object.values(fg).sort((a, b) => a.data.localeCompare(b.data)).map(g => '<tr>' + td('<span style="display:inline-flex;align-items:center;gap:6px">' + (g.cartao ? emissorLogo(emissorDe(g.cartao), 20) + E(g.cartao.nome) : 'Cartão') + '</span>') + td(g.fatura ? rotMes(g.fatura) : '') + td(br(g.venc)) + td(br(g.data)) + td(R$(g.valor), 1) + '</tr>');
    const bloco = (k, tit, total, quem, sinalPago) => {
      const lin = ev.filter(e => e.k === k && noMes(e.data)).sort((a, b) => a.data.localeCompare(b.data)).map(e => '<tr>' + td(br(e.data)) + td(E(e.it[quem]) + (k === 'pag' ? seloPorQuem(e.it) : '') + (e.it.rec ? ' <span title="recorrente">↻</span>' : '')) + td(e.it.rec ? recRot(it) : (e.it.parcelado ? e.p.n + '/' + e.it.n : 'à vista')) + td(R$(e.valor), 1) + '</tr>');
      return '<div style="flex:1 1 440px;min-width:300px"><div style="font-weight:700;margin-bottom:6px">' + tit + '</div>'
        + '<div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;margin-bottom:8px;font-size:13px;display:flex;justify-content:space-between"><span><b>Total ' + (sinalPago ? 'pago' : 'recebido') + ' no mês</b></span><b style="font-size:15px;color:' + (sinalPago ? '#dc2626' : 'var(--teal)') + '">' + R$(total) + '</b></div>'
        + tabela([{ t: sinalPago ? 'Pago em' : 'Recebido em' }, { t: sinalPago ? 'A quem pago' : 'De quem recebo' }, { t: 'Parcela' }, { t: 'Valor', r: 1 }], lin, sinalPago ? 'Nenhuma conta paga neste mês.' : 'Nada recebido neste mês.') + '</div>';
    };
    return '<div style="border-top:2px solid var(--border);margin:26px 0 10px;padding-top:14px"><div style="font-weight:800;font-size:1.05rem">✅ Efetivado — o que realmente foi pago e recebido</div><div style="font-size:12px;color:var(--slate);margin:2px 0 10px">Conta pela data em que a baixa foi dada. O saldo efetivado do fim do mês passa para o mês seguinte.</div></div>'
      + '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">' + card(CARTAO + ' Faturas pagas no mês', fatM, '#dc2626') + card('🧾 Contas pagas no mês', pagM, '#dc2626') + card('💰 Contas recebidas no mês', recM, 'var(--teal)') + card('⚖ Saldo efetivado (acumulado)', saldo, saldo < 0 ? '#dc2626' : '#16a34a', 'saldo anterior ' + R$(ant) + ' + recebido − pago − faturas') + '</div>'
      + '<div style="font-weight:700;margin-bottom:6px">' + CARTAO + ' Cartões de crédito — faturas pagas neste mês</div>' + tabela([{ t: 'Cartão' }, { t: 'Fatura' }, { t: 'Vencimento' }, { t: 'Pago em' }, { t: 'Valor pago', r: 1 }], fatLin, 'Nenhuma fatura paga neste mês.')
      + '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start;margin-top:16px">' + bloco('pag', '🧾 Contas pagas (fora do cartão)', pagM, 'fornecedor', true) + bloco('rec', '💰 Contas recebidas', recM, 'cliente', false) + '</div>';
  }


  // ───────────── ações ─────────────
  // ───────────── SIMULAÇÃO ─────────────
  // Uma simulação é uma CÓPIA dos dados reais de uma pessoa (chave kcbm_pf_sim_<id>) aberta como se fosse outra pessoa (id "sim_<id>").
  // Nada feito nela toca o real. Cada mudança é uma "operação" guardada na lista (kcbm_pf_simlista); "Aprovar" repete as operações no real, com cópia de segurança antes.
  const lerSims = () => { const v = lerChave('kcbm_pf_simlista', []); return Array.isArray(v) ? v : []; };
  const gravarSims = l => gravarChave('kcbm_pf_simlista', l);
  const ehSim = id => /^sim_/.test(String(id || ''));
  const simDeId = id => lerSims().find(s => 'sim_' + s.id === id);
  const clonar = o => JSON.parse(JSON.stringify(o));
  // Operação "parcelar fatura": a fatura é zerada por uma linha de ajuste negativa (as compras continuam visíveis) e o pagamento vira entrada + parcelas fora do cartão.
  function aplicarParcelarFatura(d, o) {
    const c = (d.cartoes || []).find(x => x.id === o.cartaoId); if (!c) return { erro: 'Cartão não encontrado.' };
    const f = faturasDoCartao(d, o.cartaoId).find(x => x.fatura === o.fatura); if (!f) return { erro: 'Fatura não encontrada.' };
    if (f.pago > 0 || f.aberto <= 0) return { erro: 'Esta fatura já tem baixa ou não tem nada em aberto.' };
    if (o.totalFatura != null && cents(f.aberto) !== cents(o.totalFatura)) return { erro: 'A fatura mudou desde a simulação (era ' + R$(o.totalFatura) + ', agora ' + R$(f.aberto) + ').' };
    if (!(o.entrada >= 0) || !(o.n >= 1) || !(o.parcela > 0)) return { erro: 'Informe a entrada, o nº de parcelas e o valor da parcela.' };
    if ((d.pagar || []).some(it => it.parcId === o.id)) return { erro: 'Esta operação já foi aplicada aqui.' };
    // Modelo do cartão: a fatura sai inteira (ajuste negativo); a ENTRADA é paga pelo banco no vencimento; cada PARCELA volta como compra no cartão,
    // dentro das próximas faturas (fev, mar, …). O limite só volta conforme cada parcela é paga.
    const dia = +f.venc.slice(8, 10), pag = [];
    for (let i = 0; i < o.n; i++) pag.push({ n: i + 1, fatura: somaMes(o.fatura, i + 1), venc: diaNoMes(somaMes(f.venc.slice(0, 7), i + 1), dia), valor: o.parcela, pago: false, dataPago: null });
    const totalParc = pag.reduce((a, p) => a + cents(p.valor), 0), total = (totalParc + cents(o.entrada)) / 100;
    d.pagar = d.pagar || [];
    d.pagar.push({ id: uid(), data: f.venc, fornecedor: 'Parcelamento da fatura', tipo: 'Ajuste', valor: -f.aberto, parcelado: false, n: 1, forma: 'cartao', cartaoId: c.id, ajuste: true, parcId: o.id, parcelas: [{ n: 1, fatura: o.fatura, venc: f.venc, valor: -f.aberto, pago: false, dataPago: null }] });
    if (o.entrada > 0) d.pagar.push({ id: uid(), data: f.venc, fornecedor: ('ENTRADA DO PARCELAMENTO DA FATURA ' + c.nome).toUpperCase(), tipo: 'Parcelamentos de Faturas de Cartões de Créditos', valor: o.entrada, parcelado: false, n: 1, forma: 'avista', cartaoId: null, venc1: f.venc, parcId: o.id, parcelas: [{ n: 1, venc: f.venc, valor: o.entrada, pago: false, dataPago: null }] });
    d.pagar.push({ id: uid(), data: f.venc, fornecedor: ('PARCELAMENTO DA FATURA ' + c.nome).toUpperCase(), tipo: 'Parcelamentos de Faturas de Cartões de Créditos', valor: totalParc / 100, parcelado: true, n: pag.length, forma: 'cartao', cartaoId: c.id, parcId: o.id, parcelas: pag });
    return { ok: true, total, juros: Math.round((cents(total) - cents(f.aberto))) / 100, fatura: f.aberto, venc: f.venc, cartao: c.nome };
  }
  // A simulação sempre parte dos dados REAIS de agora: copia o real e reaplica as operações da simulação (as já aprovadas já estão no real).
  function refazSim(sid) {
    const s = lerSims().find(x => x.id === sid); if (!s) return;
    const antigo = lerChave('kcbm_pf_sim_' + sid, null); if (antigo) gravarChave('kcbm_pf_bkp_sim_' + sid, antigo);
    const novo = clonar(lerDados(s.pfId)); const falhas = [];
    (s.ops || []).filter(o => !o.aprovada && o.ativa !== false).forEach(o => { const r = aplicarOp(novo, Object.assign({}, o, { totalFatura: null })); if (r.erro) falhas.push(r.erro); });
    ST.simSig = ST.simSig || {}; ST.simSig[sid] = JSON.stringify(lerDados(s.pfId)); gravarChave('kcbm_pf_sim_' + sid, novo); if (falhas.length) root.toast('Atenção: ' + falhas[0], 'err');
  }
  // ───────────── PDF DA PESSOA (relatório bonito: resumo, movimentação, contas e cartões, saldo 12 meses) ─────────────
  function relatorioPessoaHTML(d, pessoa, mes, op) {
    op = Object.assign({ ini: mes, resumo: true, mov: true, extrato: false, compras: false, saldos: true, evol: true }, op || {}); const ini = op.ini > mes ? mes : op.ini, mesesPer = []; for (let k = ini; k <= mes; k = somaMes(k, 1)) mesesPer.push(k); const perTxt = ini === mes ? rotMes(mes) : rotMes(ini) + ' a ' + rotMes(mes), emPer = dt => { const k = String(dt || '').slice(0, 7); return k >= ini && k <= mes; };
    const orig = S_().fechAtual; S_().fechAtual = () => mes; // as contas do app usam o "mês do topo": troca só durante a geração
    try {
      const num0 = v => Math.round((Number(v) || 0) * 100) / 100, cr = v => v < 0 ? '#c0392b' : '#1e8449', rs = v => '<span style="color:' + cr(v) + ';font-weight:700">' + R$(v) + '</span>';
      const fim = fimMes(mes), serie = saldoSerie(d).linhas, L0 = serie[0] || { cx: 0, r: 0, pg: 0, ft: 0, fim: 0 };
      const chipBand = b => { b = String(b || ''); if (/master/i.test(b)) return '<span class="bd"><svg width="26" height="16" viewBox="0 0 26 16"><circle cx="9" cy="8" r="7" fill="#eb001b"/><circle cx="17" cy="8" r="7" fill="#f79e1b" fill-opacity=".9"/></svg> Mastercard</span>'; if (/visa/i.test(b)) return '<span class="bd"><b style="font-style:italic;color:#1a1f71;font-size:14px;letter-spacing:.5px">VISA</b></span>'; if (/elo/i.test(b)) return '<span class="bd"><b style="color:#00a4e0">elo</b></span>'; if (/amex|american/i.test(b)) return '<span class="bd"><b style="color:#2e77bb">AMEX</b></span>'; return b ? '<span class="bd">' + E(b) + '</span>' : ''; };
      const cab = (tit, sub) => '<div class="cab"><div><div class="t1">' + tit + '</div><div class="t2">' + sub + '</div></div><div class="cabD"><b>' + E(pessoa.nome) + '</b><br>' + (pessoa.cpf ? 'CPF ' + E(fmtCpf(pessoa.cpf)) + '<br>' : '') + rotMes(mes) + '</div></div>';
      const kpi = (t, v, cor, sub, grande) => '<div class="kpi' + (grande ? ' kg' : '') + '"><div class="kt">' + t + '</div><div class="kv" style="color:' + cor + '">' + R$(v) + '</div><div class="ks">' + sub + '</div></div>';
      // ── vencimentos do mês (a pagar / a receber por data) ──
      // ainda NÃO pago / NÃO recebido, um item por linha, em ordem de data (até o fim do mês final; o que venceu antes vem marcado como atrasado)
      const aberto = { pagar: [], receber: [] }, iniMes = ini + '-01';
      ['pagar', 'receber'].forEach(tp => (d[tp] || []).forEach(it => { if (it.forma === 'cartao') return; (it.parcelas || []).forEach(p => { if (p.via || (p.pago && p.dataPago && p.dataPago <= fim) || p.venc > fim) return; aberto[tp].push({ dt: p.venc, n: (it.fornecedor || it.cliente || '') + (it.parcelado ? ' (' + p.n + '/' + it.n + ')' : '') + (it.rec ? ' ↻' : ''), tipo: it.tipo || '', v: p.valor }); }); }));
      (d.cartoes || []).forEach(c => faturasDoCartao(d, c.id).forEach(f => { if (f.venc > fim || f.aberto <= 0.004) return; aberto.pagar.push({ dt: f.venc, n: 'Fatura ' + c.nome, tipo: 'Cartão de crédito', v: f.aberto, card: c }); }));
      const tabVenc = (tp, cor) => { const ls = aberto[tp].sort((a, b) => a.dt.localeCompare(b.dt)); if (!ls.length) return '<div class="vz">Nada ' + (tp === 'pagar' ? 'a pagar' : 'a receber') + ' em aberto até o fim deste mês.</div>'; let ac = 0; return '<table><tr><th>Vencimento</th><th>O quê</th><th>Tipo</th><th class="r">Valor</th><th class="r">Acumulado</th></tr>' + ls.map(x => { ac += x.v; const atr = x.dt < iniMes; return '<tr' + (atr ? ' style="background:#fdecea"' : '') + '><td><b>' + br(x.dt) + '</b>' + (atr ? ' <span class="st" style="background:#c0392b">atrasado</span>' : '') + '</td><td>' + (x.card ? emissorLogo(emissorDe(x.card), 14) + ' ' : '') + E(x.n) + '</td><td>' + E(x.tipo) + '</td><td class="r"><b style="color:' + cor + '">' + R$(x.v) + '</b></td><td class="r">' + R$(ac) + '</td></tr>'; }).join('') + '<tr class="tt"><td colspan="3">Total ' + (tp === 'pagar' ? 'ainda não pago' : 'ainda não recebido') + '</td><td class="r" style="color:' + cor + '">' + R$(ac) + '</td><td></td></tr></table>'; };
      // ── limites ──
      const gs = gruposCartoes(d), limTot = gs.reduce((a, g) => a + (Number(g.mestre.limite) || 0), 0), usoTot = gs.reduce((a, g) => a + grupoUso(d, g, mes), 0), dispTot = limTot - usoTot, pct = limTot > 0 ? Math.min(100, Math.max(0, usoTot / limTot * 100)) : 0;
      const bar = (p, cor) => '<div class="barra"><div style="width:' + p.toFixed(1) + '%;background:' + (cor || '#2e86c1') + '"></div></div>';
      const p1 = '<div class="pg">' + cab('Resumo financeiro', 'Posição em ' + rotMes(mes))
        + '<div class="kpis">' + kpi('Saldo no fim do mês', L0.fim, cr(L0.fim), 'caixa + a receber − a pagar', true) + kpi('Tenho nas contas', L0.cx, cr(L0.cx), 'soma dos bancos') + kpi('Ainda a receber', L0.r, '#1e8449', 'até o fim do mês') + kpi('Ainda a pagar', L0.pg, '#c0392b', 'contas fora do cartão') + kpi('Faturas abertas', L0.ft, '#c0392b', 'cartões, até o fim do mês') + '</div>'
        + '<h3>Limite dos cartões</h3><div class="lim"><div class="limL"><div><span>Limite total</span><b>' + R$(limTot) + '</b></div><div><span>Em uso</span><b style="color:#c0392b">' + R$(usoTot) + '</b></div><div><span>Disponível</span><b style="color:' + cr(dispTot) + '">' + R$(dispTot) + '</b></div></div>' + bar(pct, pct > 85 ? '#c0392b' : pct > 60 ? '#e67e22' : '#2e86c1') + '<div class="ks">' + pct.toFixed(0) + '% do limite em uso (cartões com limite compartilhado contam uma vez só)</div></div>'
        + '</div>';
      // ── movimentação do mês ──
      const dataEf = p => (p.pago && p.dataPago) ? p.dataPago : p.venc, rows = [];
      ['pagar', 'receber'].forEach(tp => (d[tp] || []).forEach(it => { if (it.forma === 'cartao') return; (it.parcelas || []).forEach(p => { const de = dataEf(p); if (!emPer(de)) return; rows.push({ ord: de, venc: p.venc, mov: (it.fornecedor || it.cliente || '') + (it.parcelado ? ' (' + p.n + '/' + it.n + ')' : '') + (it.rec ? ' ↻' : ''), tipo: it.tipo || '', v: tp === 'pagar' ? -p.valor : p.valor, pago: !!p.pago, via: !!p.via, ef: p.pago ? p.dataPago : '', pg: tp === 'pagar' }); }); }));
      (d.cartoes || []).forEach(c => faturasDoCartao(d, c.id).forEach(f => { const quit = f.aberto <= 0.004, ds = (f.linhas || []).map(x => x.p.dataPago).filter(Boolean).sort(), de = quit && ds.length ? ds[ds.length - 1] : f.venc; if (!emPer(de)) return; rows.push({ ord: de, venc: f.venc, mov: 'Fatura ' + c.nome, tipo: 'Cartão de crédito', v: -f.total, pago: quit, via: false, ef: quit ? de : '', pg: true, card: c }); }));
      rows.sort((a, b) => a.ord.localeCompare(b.ord));
      let tp = 0, ta = 0, tr = 0, trr = 0; rows.forEach(r => { if (r.pg) { if (r.pago) tp += -r.v; else ta += -r.v; } else if (r.pago) trr += r.v; else tr += r.v; });
      let sld = (d.bancos || []).reduce((a, b) => a + cents(saldoBanco(d, b, somaMes(ini, -1))), 0);
      const celSd = () => '<td class="r"><b style="color:' + cr(sld) + '">' + R$(sld / 100) + '</b></td>';
      // 31/12/2026: pendências de meses anteriores = primeira linha do mês, já dentro do saldo do começo
      let pend = 0; (d.receber || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.venc < ini + '-01' && !p.via && (!p.pago || (p.dataPago && p.dataPago > fim))) pend += cents(p.valor); })); (d.pagar || []).forEach(it => (it.parcelas || []).forEach(p => { if (p.venc < ini + '-01' && !p.via && (!p.pago || (p.dataPago && p.dataPago > fim))) pend -= cents(p.valor); }));
      let pendMov = ''; if (pend) { sld += pend; pendMov = '<tr style="background:#e8eef6"><td colspan="4">Pendências de meses anteriores ainda em aberto (líquido) — já somadas no começo do mês</td><td class="r">' + rs(pend / 100) + '</td><td></td>' + celSd() + '</tr>'; }
      const linMov = rows.map(r => { sld += cents(r.v); return '<tr><td>' + br(r.venc) + '</td><td>' + (r.ef ? br(r.ef) : '') + '</td><td>' + (r.card ? emissorLogo(emissorDe(r.card), 16) + ' ' : '') + E(r.mov) + '</td><td>' + E(r.tipo) + '</td><td class="r">' + rs(r.v) + '</td><td>' + (r.via ? '<span class="st" style="background:#8e44ad">parcelada</span>' : r.pago ? '<span class="st" style="background:#2e86c1">' + (r.pg ? 'paga' : 'recebida') + '</span>' : '<span class="st" style="background:' + (r.pg ? '#c0392b' : '#1e8449') + '">' + (r.pg ? 'a pagar' : 'a receber') + '</span>') + '</td>' + celSd() + '</tr>'; }).join('');
      let rodMov = ''; const rod = (txt, dl, forte) => { if (dl) sld += dl; rodMov += '<tr style="background:#e8eef6;' + (forte ? 'font-weight:800' : '') + '"><td colspan="4">' + txt + '</td><td class="r">' + (dl ? rs(dl / 100) : '') + '</td><td></td><td class="r"><b style="color:' + cr(sld) + '">' + R$(sld / 100) + '</b></td></tr>'; };
      let mvC = 0; (d.extrato || []).forEach(l => { if (!emPer(l.data) || (l.baixa && l.baixa.length)) return; const bk = (d.bancos || []).find(b => b.id === l.bancoId); if (bk && bk.saldoIniData && String(l.data) <= String(bk.saldoIniData)) return; mvC += cents(l.valor); }); if (mvC) rod('Movimento de conta corrente do período (extrato sem conta a pagar/receber ligada)', mvC);
      { const dif = cents(L0.fim) - sld; if (Math.abs(dif) >= 1) rod('Diferença entre o que foi baixado nas contas e o que saiu/entrou no banco pelo extrato', dif); }
      rod('Saldo no fim de ' + rotMes(mes) + ' (caixa + o que ainda vence)', 0, true);
      const p2 = '<div class="pg">' + cab('Movimentação', 'Contas, recebimentos e faturas de cartão — ' + perTxt)
        + '<table class="mov"><tr><th>Venc.</th><th>Efetivação</th><th>Movimento</th><th>Tipo</th><th class="r">Valor</th><th>Situação</th><th class="r">Saldo</th></tr>' + (pendMov + linMov || '<tr><td colspan="7" class="vz">Nenhum movimento neste mês.</td></tr>') + rodMov + '</table>'
        + '<div class="tot"><span>A pagar <b style="color:#c0392b">' + R$(ta) + '</b></span><span>Pago <b>' + R$(tp) + '</b></span><span>A receber <b style="color:#1e8449">' + R$(tr) + '</b></span><span>Recebido <b>' + R$(trr) + '</b></span></div></div>';
      // ── contas correntes e cartões ──
      const bcs = (d.bancos || []).map(b => { const ls = (d.extrato || []).filter(l => l.bancoId === b.id && l.data.slice(0, 7) === mes && !(b.saldoIniData && l.data <= b.saldoIniData)), ent = ls.filter(l => l.valor > 0).reduce((a, l) => a + l.valor, 0), sai = ls.filter(l => l.valor < 0).reduce((a, l) => a + l.valor, 0), ant = saldoBanco(d, b, somaMes(mes, -1)), sd = saldoBanco(d, b, mes); return { b, ent, sai, ant, sd }; }).filter(x => x.sd || x.ent || x.sai || x.ant || /./.test(x.b.conta || ''));
      const cardB = x => '<div class="cc"><div class="ccH">' + bancoLogo(x.b.tipo, 28) + '<div><b>' + E(x.b.nome) + '</b>' + ((x.b.agencia || x.b.conta) ? '<div class="ks">' + (x.b.agencia ? 'Ag. ' + E(x.b.agencia) : '') + (x.b.conta ? ' · Conta ' + E(x.b.conta) : '') + '</div>' : '') + '</div></div><div class="cl"><span>Saldo anterior</span><b>' + R$(x.ant) + '</b></div><div class="cl"><span>Entradas</span><b style="color:#1e8449">' + R$(x.ent) + '</b></div><div class="cl"><span>Saídas</span><b style="color:#c0392b">' + R$(x.sai) + '</b></div><div class="cl fim"><span>Saldo no fim do mês</span><b style="color:' + cr(x.sd) + '">' + R$(x.sd) + '</b></div></div>';
      const totB = bcs.reduce((a, x) => a + x.sd, 0);
      const cardC = c => { const gr = gs.find(g => g.membros.some(m => m.id === c.id)), unif = gr && gr.membros.length > 1, lim = Number(gr.mestre.limite) || 0, uso = unif ? grupoUso(d, gr, mes) : limiteUsado(d, c.id, mes), fats = faturasDoCartao(d, c.id), fv = fats.find(f => f.venc.slice(0, 7) === mes), prox = fats.find(f => f.aberto > 0.004), im = imagemDe(c); return '<div class="cc cart"><div class="ccH">' + emissorLogo(emissorDe(c), 28) + '<div style="flex:1"><b>' + E(c.nome) + '</b><div class="ks">' + (c.mesmoDia ? 'vence no mesmo dia da compra' : 'fecha dia ' + (c.fechamento || '—') + ' · vence dia ' + (c.vencimento || '—')) + '</div></div>' + chipBand(c.bandeira) + '</div>' + (im ? '<img class="cimg" src="' + im + '" alt="">' : '') + '<div class="cl"><span>Limite' + (unif ? ' (compartilhado)' : '') + '</span><b>' + R$(lim) + '</b></div><div class="cl"><span>Em uso</span><b style="color:#c0392b">' + R$(uso) + '</b></div><div class="cl"><span>Disponível</span><b style="color:' + cr(lim - uso) + '">' + R$(lim - uso) + '</b></div>' + bar(lim > 0 ? Math.min(100, Math.max(0, uso / lim * 100)) : 0, '#2e86c1') + '<div class="cl fim"><span>Fatura que vence em ' + mes.slice(5, 7) + '/' + mes.slice(0, 4) + '</span><b>' + (fv ? R$(fv.total) + (fv.aberto <= 0.004 ? ' <span class="st" style="background:#2e86c1">paga</span>' : '') : '—') + '</b></div>' + (fv ? '<div class="ks">vence em ' + br(fv.venc) + (fv.aberto > 0.004 ? ' · em aberto ' + R$(fv.aberto) : '') + '</div>' : (prox ? '<div class="ks">próxima fatura em aberto: ' + br(prox.venc) + ' — ' + R$(prox.aberto) + '</div>' : '')) + '</div>'; };
      const p3 = '<div class="pg">' + cab('Contas correntes e cartões', 'Saldos e limites em ' + rotMes(mes))
        + '<h3>Contas correntes <span class="ks">— total ' + R$(totB) + '</span></h3><div class="grade">' + (bcs.map(cardB).join('') || '<div class="vz">Nenhuma conta corrente com movimento.</div>') + '</div>'
        + '<h3>Cartões de crédito</h3><div class="grade">' + ((d.cartoes || []).map(cardC).join('') || '<div class="vz">Nenhum cartão cadastrado.</div>') + '</div></div>';

      const p5 = '<div class="pg">' + cab('Extrato de cada conta corrente', perTxt) + ((d.bancos || []).map(b => { const ls = (d.extrato || []).filter(l => l.bancoId === b.id && emPer(l.data) && !(b.saldoIniData && l.data <= b.saldoIniData)).sort((a, c) => a.data.localeCompare(c.data) || (a.criado || 0) - (c.criado || 0)); if (!ls.length) return ''; let sd = saldoBanco(d, b, somaMes(ini, -1)); const lin = ls.map(l => { sd = Math.round((sd + l.valor) * 100) / 100; return '<tr><td>' + br(l.data) + '</td><td>' + E(l.hist || '') + '</td><td class="r">' + rs(l.valor) + '</td><td class="r">' + R$(sd) + '</td></tr>'; }).join(''); return '<h3 style="display:flex;align-items:center;gap:8px">' + bancoLogo(b.tipo, 22) + E(b.nome) + '</h3><table><tr><th>Data</th><th>Histórico</th><th class="r">Valor</th><th class="r">Saldo</th></tr>' + lin + '</table>'; }).join('') || '<div class="vz">Nenhum lançamento de extrato no período.</div>') + '</div>';
      const p6 = '<div class="pg">' + cab('Compras de cada cartão', 'Faturas que vencem em ' + perTxt) + ((d.cartoes || []).map(c => { const fs = faturasDoCartao(d, c.id).filter(f => emPer(f.venc)); if (!fs.length) return ''; return '<h3 style="display:flex;align-items:center;gap:8px">' + emissorLogo(emissorDe(c), 22) + E(c.nome) + ' ' + chipBand(c.bandeira) + '</h3>' + fs.map(f => '<div class="ks" style="margin:6px 0 2px"><b style="font-size:11.5px;color:#1f3a5f">Fatura com vencimento em ' + br(f.venc) + '</b> — total ' + R$(f.total) + (f.aberto <= 0.004 ? ' (paga)' : ' · em aberto ' + R$(f.aberto)) + '</div><table><tr><th>Data</th><th>Compra</th><th>Parcela</th><th>Tipo</th><th class="r">Valor</th></tr>' + f.linhas.slice().sort((a, b) => String(a.item.data).localeCompare(String(b.item.data))).map(x => '<tr><td>' + br(x.item.data) + '</td><td>' + E(x.item.fornecedor) + '</td><td>' + (x.item.rec ? '↻ mensal' : (x.item.parcelado ? x.p.n + '/' + x.item.n : 'à vista')) + '</td><td>' + E(x.item.tipo || '') + '</td><td class="r">' + R$(x.p.valor) + '</td></tr>').join('') + '</table>').join(''); }).join('') || '<div class="vz">Nenhuma fatura no período.</div>') + '</div>';
      // ── saldo 12 meses ──
      const s13 = serie.slice(0, 13), mx = Math.max(1, ...s13.map(x => Math.abs(x.fim))), W = 700, H = 200, bw = W / s13.length, zero = H / 2;
      const grafico = '<svg viewBox="0 0 ' + W + ' ' + (H + 22) + '" width="100%" style="margin:6px 0 10px"><line x1="0" y1="' + zero + '" x2="' + W + '" y2="' + zero + '" stroke="#999" stroke-width="1"/>' + s13.map((x, i) => { const h = Math.abs(x.fim) / mx * (H / 2 - 14), y = x.fim >= 0 ? zero - h : zero; return '<rect x="' + (i * bw + 8).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw - 16).toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" rx="3" fill="' + (x.fim >= 0 ? '#27ae60' : '#c0392b') + '"/><text x="' + (i * bw + bw / 2).toFixed(1) + '" y="' + (H + 14) + '" font-size="10" text-anchor="middle" fill="#555">' + MESES[+x.k.slice(5, 7) - 1].slice(0, 3) + '/' + x.k.slice(2, 4) + '</text>'; }).join('') + '</svg>';
      const linS = s13.map((x, i) => '<tr' + (i === 0 ? ' class="dest"' : '') + '><td><b>' + rotMes(x.k) + '</b></td><td class="r">' + rs(x.cx) + '</td><td class="r" style="color:#1e8449">' + R$(x.r) + '</td><td class="r">' + R$(-x.pg) + '</td><td class="r">' + R$(-x.ft) + '</td><td class="r">' + rs(x.fim) + '</td></tr>').join('');
      const menor = s13.reduce((a, x) => x.fim < a.fim ? x : a, s13[0]);
      const p4 = '<div class="pg">' + cab('Evolução do saldo — 12 meses', 'De ' + rotMes(s13[0].k) + ' a ' + rotMes(s13[s13.length - 1].k)) + grafico
        + '<table><tr><th>Mês</th><th class="r">Nas contas</th><th class="r">Ainda a receber</th><th class="r">Ainda a pagar</th><th class="r">Faturas abertas</th><th class="r">Saldo no fim do mês</th></tr>' + linS + '</table>'
        + '<div class="obs">Menor saldo no período: <b style="color:' + cr(menor.fim) + '">' + R$(menor.fim) + '</b> em ' + rotMes(menor.k) + '. Os meses à frente usam o dinheiro que há hoje nas contas e somam o que vence (receitas, contas e faturas).</div></div>';
      const css = '@page{size:A4;margin:12mm}*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;font-size:11.5px;color:#1c2833;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.pg{page-break-after:always;padding:2px}.pg:last-child{page-break-after:auto}.cab{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #1f3a5f;padding-bottom:8px;margin-bottom:14px}.t1{font-size:22px;font-weight:800;color:#1f3a5f}.t2{font-size:12px;color:#5d6d7e;margin-top:2px}.cabD{text-align:right;font-size:11px;line-height:1.5;color:#34495e}h3{font-size:13px;color:#1f3a5f;margin:16px 0 6px;padding-left:8px;border-left:4px solid #2e86c1}.kpis{display:flex;gap:8px;flex-wrap:wrap}.kpi{flex:1 1 120px;border:1px solid #d5dbe3;border-radius:10px;padding:8px 10px;background:#f8fafc}.kg{flex:1 1 190px;border:2px solid #1f3a5f;background:#eef3fa}.kt{font-size:10.5px;color:#5d6d7e;font-weight:700}.kv{font-size:17px;font-weight:800;margin:2px 0}.kg .kv{font-size:22px}.ks{font-size:10px;color:#7f8c8d;font-weight:400}.lim{border:1px solid #d5dbe3;border-radius:10px;padding:10px 12px;background:#fdfefe}.limL{display:flex;gap:24px;margin-bottom:6px}.limL span{display:block;font-size:10.5px;color:#5d6d7e}.limL b{font-size:16px}.barra{height:9px;background:#e5eaf0;border-radius:6px;overflow:hidden;margin:6px 0}.barra div{height:100%;border-radius:6px}.duas{display:flex;gap:16px}.duas>div{flex:1;min-width:0}table{width:100%;border-collapse:collapse;margin-top:4px}th{background:#1f3a5f;color:#fff;text-align:left;padding:5px 7px;font-size:10.5px}td{padding:4px 7px;border-bottom:1px solid #e3e8ee;vertical-align:middle}tr:nth-child(even) td{background:#e3e9f2}.r{text-align:right;white-space:nowrap}.tt td{font-weight:800;background:#e8eef6!important;border-top:2px solid #1f3a5f}.dest td{background:#fff3cd!important;font-weight:700}.vz{color:#7f8c8d;padding:8px;font-style:italic}.st{display:inline-block;color:#fff;font-size:9.5px;font-weight:700;padding:1px 7px;border-radius:99px}.tot{display:flex;gap:22px;justify-content:flex-end;margin-top:10px;font-size:12px}.grade{display:flex;flex-wrap:wrap;gap:10px}.cc{flex:1 1 30%;min-width:200px;max-width:49%;border:1px solid #d5dbe3;border-radius:10px;padding:9px 11px;background:#fff;page-break-inside:avoid}.ccH{display:flex;align-items:center;gap:8px;margin-bottom:6px}.ccH img{border-radius:6px}.cart{border-top:4px solid #2e86c1}.cl{display:flex;justify-content:space-between;padding:2px 0}.cl span{color:#5d6d7e}.fim{border-top:1px solid #d5dbe3;margin-top:3px;padding-top:4px;font-weight:700}.bd{display:inline-flex;align-items:center;gap:4px;border:1px solid #d5dbe3;border-radius:6px;padding:2px 6px;font-size:10px;background:#fff}.cimg{display:block;max-width:60%;max-height:70px;margin:2px 0 6px;border-radius:6px}.obs{margin-top:10px;padding:8px 10px;border-left:4px solid #e67e22;background:#fef5e7;font-size:11px}.rod{font-size:9px;color:#95a5a6;margin-top:10px}';
      return '<!doctype html><html><head><meta charset="utf-8"><base href="' + E(location.href) + '"><title>Fluxo PF — ' + E(pessoa.nome) + ' — ' + rotMes(mes) + '</title><style>' + css + '</style></head><body>' + (op.resumo ? p1 : '') + (op.mov ? p2 : '') + (op.saldos ? p3 : '') + (op.extrato ? p5 : '') + (op.compras ? p6 : '') + (op.evol ? p4 : '') + '<div class="rod">Fluxo PF · gerado em ' + new Date().toLocaleString('pt-BR') + '</div></body></html>';
    } finally { S_().fechAtual = orig; }
  }
  // Operação "empréstimo": entra o dinheiro (a receber na data) e saem as parcelas fixas (a pagar, todo mês no mesmo dia).
  function aplicarEmprestimo(d, o) {
    if (!(o.valor > 0) || !(o.n >= 1) || !(o.parcela > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(o.primeiroVenc || '') || !/^\d{4}-\d{2}-\d{2}$/.test(o.data || '')) return { erro: 'Informe valor, parcelas, valor da parcela e datas.' };
    if ((d.pagar || []).some(it => it.parcId === o.id)) return { erro: 'Esta operação já foi aplicada aqui.' };
    const dia = +o.primeiroVenc.slice(8, 10), pag = []; for (let i = 0; i < o.n; i++) pag.push({ n: i + 1, venc: diaNoMes(somaMes(o.primeiroVenc.slice(0, 7), i), dia), valor: o.parcela, pago: false, dataPago: null });
    const total = pag.reduce((a, p) => a + cents(p.valor), 0) / 100, nome = o.fornecedor || 'Empréstimo';
    d.receber = d.receber || []; d.pagar = d.pagar || [];
    d.receber.push({ id: uid(), data: o.data, cliente: nome, tipo: 'Empréstimos no PIX', valor: o.valor, parcelado: false, n: 1, forma: 'avista', cartaoId: null, venc1: o.data, parcId: o.id, desc: 'Empréstimo: entrada do dinheiro', parcelas: [{ n: 1, venc: o.data, valor: o.valor, pago: false, dataPago: null }] });
    d.pagar.push({ id: uid(), data: o.data, fornecedor: nome, tipo: 'Parcelamentos de Dívidas', valor: total, parcelado: true, n: o.n, forma: 'avista', cartaoId: null, venc1: o.primeiroVenc, parcId: o.id, desc: 'Empréstimo de ' + R$(o.valor) + ' em ' + o.n + 'x de ' + R$(o.parcela), parcelas: pag });
    return { ok: true, total, juros: Math.round(cents(total) - cents(o.valor)) / 100 };
  }
  const aplicarOp = (d, o) => o.tipo === 'emprestimo' ? aplicarEmprestimo(d, o) : aplicarParcelarFatura(d, o);
  const textoOp = (o, d) => o.tipo === 'emprestimo' ? 'Empréstimo ' + (o.fornecedor || '') + ': recebe ' + R$(o.valor) + ' em ' + br(o.data) + ' e paga ' + o.n + 'x de ' + R$(o.parcela) + ' (1ª em ' + br(o.primeiroVenc) + ') — total ' + R$(o.n * o.parcela) : textoOp0(o, d);
  const textoOp0 = (o, d) => { const c = ((d && d.cartoes) || []).find(x => x.id === o.cartaoId); return 'Parcelar a fatura do ' + (c ? c.nome : 'cartão') + ' (' + R$(o.totalFatura) + '): entrada de ' + R$(o.entrada) + ' + ' + o.n + ' parcela(s) de ' + R$(o.parcela) + ' — total ' + R$(o.entrada + o.n * o.parcela); };
  function faturasAbertasSim(d) { const out = []; (d.cartoes || []).forEach(c => faturasDoCartao(d, c.id).forEach(f => { if (f.aberto > 0 && !(f.pago > 0)) out.push({ cartao: c, ...f }); })); return out.sort((a, b) => a.venc.localeCompare(b.venc)); }
  function tabelaComparaSim(s) {
    const real = lerDados(s.pfId), sim = lerDados('sim_' + s.id), A = saldoSerie(real).linhas, Bz = saldoSerie(sim).linhas;
    const cor = v => '<span style="color:' + (v < 0 ? '#dc2626' : '#16a34a') + '">' + R$(v) + '</span>';
    const dif = v => '<b style="color:' + (v < 0 ? '#dc2626' : (v > 0 ? '#16a34a' : 'var(--slate)')) + '">' + (v > 0 ? '+' : '') + R$(v) + '</b>';
    let minR = Infinity, minS = Infinity; const lin = A.slice(0, 13).map((x, i) => { const y = Bz[i] || x, df = Math.round((y.fim - x.fim) * 100) / 100; minR = Math.min(minR, x.fim); minS = Math.min(minS, y.fim); return '<tr>' + td(rotMes(x.k)) + td(cor(x.fim), 1) + td(cor(y.fim), 1) + td(dif(df), 1) + '</tr>'; });
    const ops = (s.ops || []).map(o => '<li' + (o.ativa === false ? ' style="opacity:.55;text-decoration:line-through"' : '') + '>' + E(textoOp(o, real)) + (o.ativa === false ? ' <i>(desmarcada)</i>' : '') + (o.aprovada ? ' <i>(já aprovada no real)</i>' : '') + '</li>').join('');
    let custo = '';
    (s.ops || []).forEach(o => { if (o.ativa === false) return; if (o.tipo === 'emprestimo') { const tt = o.n * o.parcela, ex = Math.round((tt - o.valor) * 100) / 100; custo += '<div style="margin:3px 0">Custo do empréstimo: recebe <b>' + R$(o.valor) + '</b> e paga <b>' + R$(tt) + '</b> → <b style="color:#dc2626">' + R$(ex) + ' de juros e IOF</b> (' + (o.valor ? (ex / o.valor * 100).toFixed(1).replace('.', ',') : '0') + '% do valor).</div>'; return; } const total = o.entrada + o.n * o.parcela, ex = Math.round((total - o.totalFatura) * 100) / 100; custo += '<div style="margin:3px 0">Custo do parcelamento: paga <b>' + R$(total) + '</b> no lugar de <b>' + R$(o.totalFatura) + '</b> → <b style="color:#dc2626">' + R$(ex) + ' a mais</b> (' + (o.totalFatura ? (ex / o.totalFatura * 100).toFixed(1).replace('.', ',') : '0') + '%).</div>'; });
    const fimA = A[Math.min(12, A.length - 1)].fim, fimB = (Bz[Math.min(12, Bz.length - 1)] || {}).fim;
    return '<div style="font-size:12.5px;margin-bottom:8px"><b>O que esta simulação muda:</b><ul style="margin:4px 0 6px 18px">' + (ops || '<li>Ainda nada.</li>') + '</ul>' + custo + '<div style="margin-top:4px">Menor saldo no período: real <b>' + R$(minR) + '</b> · simulação <b>' + R$(minS) + '</b>. No fim de 12 meses: real <b>' + R$(fimA) + '</b> · simulação <b>' + R$(fimB) + '</b>.</div></div>'
      + tabela([{ t: 'Mês' }, { t: 'Saldo no fim do mês — REAL', r: 1 }, { t: 'Saldo no fim do mês — SIMULAÇÃO', r: 1 }, { t: 'Diferença', r: 1 }], lin, '', 1);
  }
  const itensDaOp = (d, o) => { const L = []; ['receber', 'pagar'].forEach(tp => (d[tp] || []).forEach(it => { if (it.parcId !== o.id || it.ajuste) return; (it.parcelas || []).forEach(p => L.push({ tp, it, p })); })); return L.sort((a, b) => a.p.venc.localeCompare(b.p.venc)); };
  const detalheOp = (d, o) => { const L = itensDaOp(d, o); if (!L.length) return ''; return '<details style="margin:2px 0 4px 22px"><summary style="cursor:pointer;color:var(--slate)">ver os ' + L.length + ' lançamentos desta mudança</summary><table style="margin-top:4px;font-size:11.5px;border-collapse:collapse">' + L.map(x => '<tr><td style="padding:1px 10px 1px 0">' + br(x.p.venc) + '</td><td style="padding:1px 10px 1px 0">' + E(x.it.fornecedor || x.it.cliente || '') + (x.it.parcelado ? ' ' + x.p.n + '/' + x.it.n : '') + '</td><td style="padding:1px 10px 1px 0;color:' + (x.tp === 'receber' ? '#16a34a' : '#dc2626') + '">' + (x.tp === 'receber' ? 'entra' : 'sai') + '</td><td style="text-align:right">' + R$(Math.abs(x.p.valor)) + '</td></tr>').join('') + '</table></details>'; };
  const soltosSim = (s, d) => { const real = lerDados(s.pfId), ids = new Set(); ['pagar', 'receber'].forEach(tp => (real[tp] || []).forEach(it => ids.add(it.id))); const L = []; ['pagar', 'receber'].forEach(tp => (d[tp] || []).forEach(it => { if (!ids.has(it.id) && !it.parcId) L.push({ tp, it }); })); return L; };
  const opsMarcar = (s, d) => ((s.ops || []).length || soltosSim(s, d).length) ? '<div style="flex-basis:100%;font-size:12px"><b>Mudanças desta simulação</b> (desmarque para tirar do cálculo; marque de novo para voltar):' + (s.ops || []).map(o => '<label style="display:flex;gap:7px;align-items:flex-start;margin:3px 0"><input type="checkbox" ' + (o.ativa === false ? '' : 'checked ') + (o.aprovada ? 'disabled ' : '') + 'onchange="kcbmPf.simOpToggle(\'' + o.id + '\',this.checked)" style="margin-top:2px"><span' + (o.ativa === false ? ' style="opacity:.55;text-decoration:line-through"' : '') + '>' + E(textoOp(o, d)) + (o.aprovada ? ' <i>(já aprovada no real)</i>' : '') + '</span></label>' + (o.ativa === false ? '' : detalheOp(d, o))).join('') + (soltosSim(s, d).length ? '<div style="margin-top:6px"><b>Outros lançamentos feitos só nesta simulação</b> (somem se o real mudar):' + soltosSim(s, d).map(x => '<div style="margin-left:22px">' + E(x.it.fornecedor || x.it.cliente || '') + ' — ' + (x.tp === 'receber' ? 'entra ' : 'sai ') + R$(x.it.valor) + (x.it.parcelado ? ' em ' + x.it.n + 'x' : '') + (x.it.tipo ? ' · ' + E(x.it.tipo) : '') + '</div>').join('') + '</div>' : '') + '</div>' : '';
  const bannerSim = () => { if (!ehSim(ST.pf)) return ''; const s = simDeId(ST.pf); if (!s) return ''; return '<div style="border:2px dashed #f59e0b;background:rgba(245,158,11,.12);border-radius:10px;padding:9px 12px;margin-bottom:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px;font-size:12.5px"><b>🧪 SIMULAÇÃO</b> — cópia dos dados reais. <b>Nada aqui muda o real</b> até você aprovar.</div>' + B('➕ Parcelar fatura', 'kcbmPf.simParcelarForm()', 'bp') + B('➕ Empréstimo', 'kcbmPf.simEmprestimoForm()', 'bo') + B('📊 Comparar com o real', "kcbmPf.simComparar('" + s.id + "')") + B('PDF', "kcbmPf.simPdf('" + s.id + "')", 'bo', 'PDF da simulação: o que ela muda e o saldo mês a mês, real × simulação') + B('✅ Aprovar no real', 'kcbmPf.simAprovar()', 'bo') + B('🗑 Descartar', "kcbmPf.simDescartar('" + s.id + "')", 'bo') + opsMarcar(s, dadosAtual()) + '</div>'; };
  const fechaModal = () => { const m = document.getElementById('kpfModal'); if (m) m.remove(); };

  const K = {
    tela(t) { ST.tela = t; ST.pf = null; render(); },
    exportar() { // backup de tudo do módulo (lista, cadastros universais e os dados de cada pessoa)
      const dados = {}; ['kcbm_pf_lista', 'kcbm_pf_tipos', 'kcbm_pf_terceiros', 'kcbm_pf_porquem', 'kcbm_pf_bandeiras'].forEach(k => { const v = lerChave(k, null); if (v != null) dados[k] = v; });
      lerLista().forEach(p => { const v = lerChave('kcbm_pf_' + p.id, null); if (v != null) dados['kcbm_pf_' + p.id] = v; });
      const blob = new Blob([JSON.stringify({ app: 'kcbm-pf', em: new Date().toISOString(), dados }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'pessoa-fisica-backup-' + hoje() + '.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      root.toast('Arquivo baixado (' + Object.keys(dados).length + ' itens).', 'ok');
    },
    novaPessoa() { modal('Nova pessoa física', formPessoa(null), m => { const f = lerFormPessoa(m); if (!f) return false; const l = lerLista(); const p = { id: uid(), criado: Date.now(), ...f }; l.push(p); gravarLista(l); gravarDados(p.id, novoDados()); K.abrir(p.id); root.toast('Pessoa cadastrada.', 'ok'); }); },
    editarPessoa(id) { const p = lerLista().find(x => x.id === id); if (!p) return; modal('Editar pessoa física', formPessoa(p), m => { const f = lerFormPessoa(m); if (!f) return false; gravarLista(lerLista().map(x => x.id === id ? Object.assign({}, x, f) : x)); render(); }); },
    excluirPessoa(id) { const p = lerLista().find(x => x.id === id); if (!p) return; if (!confirm('Excluir "' + p.nome + '" e TODOS os dados dela (contas, extrato, cartões)?\n\nNão dá para desfazer.')) return; if (prompt('Para confirmar, digite o nome da pessoa:') !== p.nome) { root.toast('Nome não confere — nada foi excluído.', 'err'); return; } gravarLista(lerLista().filter(x => x.id !== id)); render(); },
    abrir(id) { ST.pf = id; ST.tela = 'lista'; ST.aba = 'movimentacao'; ST.mesSaldo = null; ST.cartaoSel = null; ST.mesFatura = null; render(); },
    voltar() { ST.pf = null; ST.tela = 'lista'; render(); },
    // ── simulações ──
    simulacoes(pid) {
      const p = lerLista().find(x => x.id === pid); if (!p) return;
      const lista = lerSims().filter(s => s.pfId === pid && !s.descartada), s0 = lista.slice().sort((a, b) => (b.criado || 0) - (a.criado || 0))[0];
      modal('🧪 Simulação — ' + E(p.nome), s0 ? '<div style="font-size:12.5px;color:var(--slate);margin-bottom:12px">Cópia dos dados reais, sempre atualizada. Lá dentro você marca e desmarca o que quer manter na simulação; o real não é tocado.</div><div style="display:flex;gap:10px">' + B('Abrir', "kcbmPf.simAbrir('" + s0.id + "')", 'bp') + B('Comparar com o real', "kcbmPf.simComparar('" + s0.id + "')") + '</div>' : '<div style="font-size:12.5px;margin-bottom:8px">Nenhuma simulação ainda. Peça ao Claude para criar a que você quer testar.</div>', null, '', 480);
    },
    simAbrir(sid) { refazSim(sid); fechaModal(); ST.pf = 'sim_' + sid; ST.tela = 'lista'; ST.aba = 'cartoes'; ST.mesSaldo = null; ST.cartaoSel = null; ST.mesFatura = null; render(); },
    simComparar(sid) { const s = lerSims().find(x => x.id === sid); if (!s) return; if (ST.pf !== 'sim_' + sid) refazSim(sid); modal('📊 Real × Simulação — ' + E(s.nome), tabelaComparaSim(s), null, '', 760); },
    pdfPessoa(id) {
      const pes = lerLista().find(x => x.id === id); if (!pes) return; const mes0 = fechMes();
      const ck = (i, t, on, dica) => '<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;margin:5px 0"><input type="checkbox" id="' + i + '"' + (on ? ' checked' : '') + ' style="margin-top:3px"><span><b>' + t + '</b>' + (dica ? '<br><span style="font-size:11px;color:var(--slate)">' + dica + '</span>' : '') + '</span></label>';
      modal('PDF — ' + E(pes.nome), '<div style="display:flex;gap:10px">' + '<div style="flex:1">' + campo('Do mês', inp('kpfPdfIni', mes0, 'month')) + '</div><div style="flex:1">' + campo('Até o mês', inp('kpfPdfFim', mes0, 'month'), 'Resumo, saldos e evolução usam este mês.') + '</div></div>'
        + '<div style="font-weight:700;font-size:12px;margin:8px 0 2px">O que levar no PDF (cada parte começa numa página nova)</div>'
        + ck('kpfPdfRes', 'Resumo', 1, 'saldo, limites dos cartões, a pagar e a receber por data') + ck('kpfPdfMov', 'Movimentação do período', 1, 'contas, recebimentos e faturas') + ck('kpfPdfSal', 'Saldo de cada conta corrente e dos cartões', 1, 'limite, disponível, fatura do mês') + ck('kpfPdfExt', 'Extrato de cada conta corrente', 0, 'todos os lançamentos do período, por banco') + ck('kpfPdfCom', 'Compras de cada cartão', 0, 'lançamentos de cada fatura do período') + ck('kpfPdfEvo', 'Evolução do saldo — 12 meses à frente', 1, 'gráfico e tabela'), mm => {
        const g = i => !!(mm.querySelector('#' + i) || {}).checked, fim = val(mm, 'kpfPdfFim'), ini = val(mm, 'kpfPdfIni') || fim; if (!/^\d{4}-\d{2}$/.test(fim || '')) { root.toast('Escolha o mês.', 'err'); return false; }
        const op = { ini, resumo: g('kpfPdfRes'), mov: g('kpfPdfMov'), saldos: g('kpfPdfSal'), extrato: g('kpfPdfExt'), compras: g('kpfPdfCom'), evol: g('kpfPdfEvo') }; if (!Object.values(op).some(v => v === true)) { root.toast('Marque pelo menos uma parte.', 'err'); return false; }
        let doc; try { doc = relatorioPessoaHTML(lerDados(id), pes, fim, op); } catch (e) { root.toast('Não consegui montar o PDF: ' + e.message, 'err'); console.error(e); return false; }
        const w = window.open('', '_blank'); if (!w) { root.toast('O navegador bloqueou a janela. Permita pop-ups para este site.', 'err'); return false; }
        w.document.open(); w.document.write(doc.replace('</body>', '<script>window.onload=function(){setTimeout(function(){window.print()},600)}<\/script></body>')); w.document.close();
      }, 'Gerar PDF', 520);
    },
    simPdf(sid) {
      const s = lerSims().find(x => x.id === sid); if (!s) return; const real = lerDados(s.pfId), nomeP = (lerLista().find(x => x.id === s.pfId) || {}).nome || '';
      const doc = '<!doctype html><html><head><meta charset="utf-8"><title>Simulação — ' + E(s.nome) + '</title><style>body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111}h1{font-size:16px;margin:0 0 4px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:4px 6px;text-align:left}th{background:#e5e5e5}.s{font-size:10px;color:#555;margin-bottom:8px}</style></head><body><h1>Fluxo PF — Simulação: ' + E(s.nome) + '</h1><div class="s">' + E(nomeP) + ' · gerado em ' + new Date().toLocaleString('pt-BR') + ' · simulação, nada disto é real até ser aprovado</div>' + tabelaComparaSim(s).replace(/style="[^"]*"/g, '').replace(/<(button|input)[^>]*>/g, '') + '</body></html>';
      const w = window.open('', '_blank'); if (!w) { root.toast('O navegador bloqueou a janela. Permita pop-ups para este site.', 'err'); return; }
      w.document.open(); w.document.write(doc.replace('</body>', '<script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script></body>')); w.document.close();
    },
    simOpToggle(opId, on) { const s = simDeId(ST.pf); if (!s) return; gravarSims(lerSims().map(x => x.id === s.id ? Object.assign({}, x, { ops: (x.ops || []).map(o => o.id === opId ? Object.assign({}, o, { ativa: !!on }) : o) }) : x)); refazSim(s.id); render(); },
    simDescartar(sid) { const s = lerSims().find(x => x.id === sid); if (!s) return; if (!confirm('Descartar a simulação "' + s.nome + '"? O real não muda.')) return; gravarSims(lerSims().map(x => x.id === sid ? Object.assign({}, x, { descartada: true }) : x)); fechaModal(); if (ST.pf === 'sim_' + sid) ST.pf = null; render(); },
    simEmprestimoForm() {
      if (!ehSim(ST.pf)) return; const h = hoje();
      modal('Empréstimo (simulação)', campo('Quem empresta (ex.: Cartão Mais)', inp('kpfEmNome', 'Cartão Mais', 'text', 'maxlength="80"')) + campo('Valor que entra (R$)', inp('kpfEmVal', '', 'text', 'inputmode="decimal"')) + campo('Data em que o dinheiro entra', inp('kpfEmData', h, 'date')) + campo('Nº de parcelas', inp('kpfEmN', '6', 'number', 'min="1" max="120"')) + campo('Valor de cada parcela (R$)', inp('kpfEmPar', '', 'text', 'inputmode="decimal"'), 'Use o valor que a simulação do banco mostra.') + campo('Primeiro vencimento', inp('kpfEmV1', '', 'date'), 'As próximas vencem no mesmo dia, mês a mês.'), mm => {
        const o = { id: uid(), tipo: 'emprestimo', fornecedor: (val(mm, 'kpfEmNome') || '').trim() || 'Empréstimo', valor: num(val(mm, 'kpfEmVal')), data: val(mm, 'kpfEmData'), n: Math.floor(num(val(mm, 'kpfEmN'))), parcela: num(val(mm, 'kpfEmPar')), primeiroVenc: val(mm, 'kpfEmV1'), criado: Date.now() };
        const d2 = dadosAtual(), r = aplicarEmprestimo(d2, o); if (r.erro) { root.toast(r.erro, 'err'); return false; }
        gravarDados(ST.pf, d2); const s = simDeId(ST.pf); gravarSims(lerSims().map(x => x.id === s.id ? Object.assign({}, x, { ops: (x.ops || []).concat([o]) }) : x));
        render(); setTimeout(() => K.simComparar(s.id), 50);
      }, 'Aplicar na simulação', 520);
    },
    simParcelarForm() {
      if (!ehSim(ST.pf)) return; const d = dadosAtual(), fats = faturasAbertasSim(d);
      if (!fats.length) { root.toast('Não há fatura em aberto para parcelar.', 'err'); return; }
      const opts = fats.map(f => [f.cartao.id + '|' + f.fatura, f.cartao.nome + ' — vence ' + br(f.venc) + ' — ' + R$(f.aberto) + ' em aberto']);
      const m = modal('Parcelar fatura (simulação)', campo('Fatura', sel('kpfSpFat', opts, opts[0][0])) + campo('Entrada (R$) — paga no vencimento da fatura', inp('kpfSpEnt', '', 'text', 'inputmode="decimal"'), 'Se o parcelamento não tem entrada, deixe 0.') + campo('Nº de parcelas depois da entrada', inp('kpfSpN', '6', 'number', 'min="1" max="60"')) + campo('Valor de cada parcela (R$)', inp('kpfSpPar', '', 'text', 'inputmode="decimal"'), 'Use os valores que o banco mostra na fatura (Plano Fácil).') + '<div id="kpfSpPrev" style="font-size:12.5px;margin-top:6px"></div>', mm => {
        const [cid, fat] = String(val(mm, 'kpfSpFat') || '').split('|'), f = fats.find(x => x.cartao.id === cid && x.fatura === fat); if (!f) return false;
        const o = { id: uid(), tipo: 'parcelarFatura', cartaoId: cid, fatura: fat, totalFatura: f.aberto, entrada: num(val(mm, 'kpfSpEnt')), n: Math.floor(num(val(mm, 'kpfSpN'))), parcela: num(val(mm, 'kpfSpPar')), criado: Date.now() };
        const d2 = dadosAtual(), r = aplicarParcelarFatura(d2, o); if (r.erro) { root.toast(r.erro, 'err'); return false; }
        gravarDados(ST.pf, d2); const s = simDeId(ST.pf); gravarSims(lerSims().map(x => x.id === s.id ? Object.assign({}, x, { ops: (x.ops || []).concat([o]) }) : x));
        render(); setTimeout(() => K.simComparar(s.id), 50);
      }, 'Aplicar na simulação', 560);
      const prev = () => { const [cid, fat] = String(val(m, 'kpfSpFat') || '').split('|'), f = fats.find(x => x.cartao.id === cid && x.fatura === fat); if (!f) return; const ent = num(val(m, 'kpfSpEnt')), n = Math.floor(num(val(m, 'kpfSpN'))), pa = num(val(m, 'kpfSpPar')), tot = ent + n * pa, ex = Math.round((tot - f.aberto) * 100) / 100; m.querySelector('#kpfSpPrev').innerHTML = (pa > 0 && n >= 1) ? 'Total a pagar: <b>' + R$(tot) + '</b> · custo a mais: <b style="color:' + (ex > 0 ? '#dc2626' : '#16a34a') + '">' + R$(ex) + '</b> (' + (f.aberto ? (ex / f.aberto * 100).toFixed(1).replace('.', ',') : '0') + '%)' : ''; };
      ['kpfSpFat', 'kpfSpEnt', 'kpfSpN', 'kpfSpPar'].forEach(i => { const x = m.querySelector('#' + i); if (x) { x.oninput = prev; x.onchange = prev; } });
    },
    simAprovar() {
      const s = simDeId(ST.pf); if (!s) return; const ops = (s.ops || []).filter(o => !o.aprovada && o.ativa !== false);
      if (!ops.length) { root.toast('Esta simulação não tem mudanças novas para aprovar.', 'err'); return; }
      const real = lerDados(s.pfId);
      modal('✅ Aprovar no real', '<div style="font-size:13px;margin-bottom:8px">Isto vai <b>mudar os dados reais</b> de <b>' + E((lerLista().find(x => x.id === s.pfId) || {}).nome || '') + '</b>. Marque só o que você quer aprovar (nada vem marcado):</div><div style="margin:0 0 8px;font-size:12.5px">' + ops.map(o => '<label style="display:flex;gap:8px;align-items:flex-start;margin:6px 0"><input type="checkbox" data-opaprov="' + o.id + '" style="margin-top:2px"><span>' + E(textoOp(o, real)) + '</span></label>').join('') + '</div><div style="font-size:12px;color:var(--slate)">O que ficar desmarcado continua só na simulação. Antes de aplicar, o app guarda uma cópia de segurança dos dados reais. Se a fatura já mudou desde a simulação, nada é aplicado.</div>', mm => {
        const ids = [...mm.querySelectorAll('input[data-opaprov]:checked')].map(x => x.getAttribute('data-opaprov')); if (!ids.length) { root.toast('Marque pelo menos uma mudança para aprovar.', 'err'); return false; }
        const esc = ops.filter(o => ids.includes(o.id));
        const teste = clonar(real); for (const o of esc) { const r = aplicarOp(teste, o); if (r.erro) { root.toast('Não apliquei: ' + r.erro, 'err'); return false; } }
        gravarChave('kcbm_pf_bkp_aprov_' + s.pfId + '_' + Date.now(), clonar(real));
        gravarDados(s.pfId, teste);
        gravarSims(lerSims().map(x => x.id === s.id ? Object.assign({}, x, { ops: (x.ops || []).map(o => (o.ativa === false || o.aprovada || !ids.includes(o.id)) ? o : Object.assign({}, o, { aprovada: true, aprovadaEm: Date.now() })) }) : x));
        ST.pf = s.pfId; ST.aba = 'movimentacao'; render(); root.toast('Aprovado: a mudança agora vale no real.', 'ok');
      }, 'Aprovar o que marquei', 600);
    },
    aba(a) { ST.aba = a; ST.mesFatura = null; render(); },
    mesLista(n) { ST.mesLista = somaMes(ST.mesLista, n); render(); },
    mesSaldo(n) { ST.mesSaldo = somaMes(ST.mesSaldo || mesInicio(dadosAtual()), n); render(); },
    cartaoSel(id) { ST.cartaoSel = ST.cartaoSel === id ? null : id; ST.mesFatura = null; render(); },
    faturaSel(f) { ST.mesFatura = ST.mesFatura === f ? null : f; render(); },
    // ── tipos e terceiros (universais) ──
    tipoForm(id) {
      const t = id ? lerTipos().find(x => x.id === id) : null;
      modal(t ? 'Editar tipo' : 'Novo tipo de gasto / receita', campo('Nome', inp('kpfNomeT', t ? t.nome : '', 'text', 'maxlength="60"')) + campo('É um tipo de…', sel('kpfNatT', [['gasto', 'Gasto'], ['receita', 'Receita']], t ? t.natureza : 'gasto')), m => {
        const nome = (val(m, 'kpfNomeT') || '').trim(), nat = val(m, 'kpfNatT'); if (!nome) { root.toast('Informe o nome.', 'err'); return false; }
        const l = lerTipos(); if (l.some(x => x.id !== (t && t.id) && x.natureza === nat && norm(x.nome) === norm(nome))) { root.toast('Já existe esse tipo.', 'err'); return false; }
        if (t) { const x = l.find(y => y.id === t.id); if (x.nome !== nome) { lerLista().forEach(p => { const d = lerDados(p.id); let mu = false; ['pagar', 'receber'].forEach(k => d[k].forEach(it => { if (it.tipo === x.nome) { it.tipo = nome; mu = true; } })); ['entradas', 'gastos'].forEach(k => d[k].forEach(it => { if (it.categoria === x.nome) { it.categoria = nome; mu = true; } })); if (mu) gravarDados(p.id, d); }); } x.nome = nome; x.natureza = nat; } else l.push({ id: uid(), nome, natureza: nat });
        gravarChave('kcbm_pf_tipos', l); render();
      });
    },
    tipoExcluir(id) { const t = lerTipos().find(x => x.id === id); if (!t) return; if (!confirm('Excluir o tipo "' + t.nome + '"? Os lançamentos que já usam esse nome continuam com o texto.')) return; gravarChave('kcbm_pf_tipos', lerTipos().filter(x => x.id !== id)); render(); },
    porQuemForm(id) {
      const t = id ? lerPorQuem().find(x => x.id === id) : null;
      modal(t ? 'Editar nome' : 'Novo — por quem pago', campo('Nome', inp('kpfNomePQ', t ? t.nome : '', 'text', 'maxlength="80"'), 'Ex.: o nome de uma filha.'), m => {
        const nome = (val(m, 'kpfNomePQ') || '').trim(); if (!nome) { root.toast('Informe o nome.', 'err'); return false; }
        const l = lerPorQuem(); if (l.some(x => x.id !== (t && t.id) && norm(x.nome) === norm(nome))) { root.toast('Já existe esse nome.', 'err'); return false; }
        gravarChave('kcbm_pf_porquem', t ? l.map(x => x.id === t.id ? { id: t.id, nome } : x) : l.concat([{ id: uid(), nome }])); render();
      });
    },
    porQuemExcluir(id) { const t = lerPorQuem().find(x => x.id === id); if (!t) return; if (!confirm('Excluir "' + t.nome + '" da lista? Os lançamentos que já têm esse selinho continuam com ele.')) return; gravarChave('kcbm_pf_porquem', lerPorQuem().filter(x => x.id !== id)); render(); },
    porQuemDefinir(tipo, id) {
      const dd = dadosAtual(), it = (dd[tipo] || []).find(x => x.id === id); if (!it) return;
      modal('Por quem eu pago — ' + E(it[tipo === 'pagar' ? 'fornecedor' : 'cliente']), campo('Nome (deixe vazio para tirar o selinho)', inp('kpfPQ', it.porQuem || '', 'text', 'maxlength="80" list="kpfDLPQ" autocomplete="off"') + datalistPorQuem('kpfDLPQ'), 'Comece a digitar para puxar da lista; se for novo, entra na lista sozinho.'), m => {
        const nome = (val(m, 'kpfPQ') || '').trim(); const d2 = dadosAtual(), x = (d2[tipo] || []).find(y => y.id === id); if (!x) return false;
        if (nome) { x.porQuem = nome; registrarPorQuem(nome); } else delete x.porQuem;
        gravarDados(ST.pf, d2); render();
      });
    },
    tercForm(id) {
      const t = id ? lerTerceiros().find(x => x.id === id) : null;
      modal(t ? 'Editar cadastro' : 'Novo cadastro (a quem pago / de quem recebo)', campo('Nome', inp('kpfNomeF', t ? t.nome : '', 'text', 'maxlength="120"')) + campo('Tipo', sel('kpfTipoF', [['fornecedor', 'A quem pago'], ['cliente', 'De quem recebo'], ['ambos', 'Os dois']], t ? t.tipo : 'fornecedor')) + campo('CPF/CNPJ (opcional)', inp('kpfDocF', t ? t.doc : '', 'text', 'maxlength="20"')), m => {
        const nome = (val(m, 'kpfNomeF') || '').trim(); if (!nome) { root.toast('Informe o nome.', 'err'); return false; }
        const l = lerTerceiros(); if (l.some(x => x.id !== (t && t.id) && norm(x.nome) === norm(nome))) { root.toast('Já existe alguém com esse nome.', 'err'); return false; }
        const novo = { id: t ? t.id : uid(), nome, tipo: val(m, 'kpfTipoF'), doc: (val(m, 'kpfDocF') || '').trim() }; gravarChave('kcbm_pf_terceiros', t ? l.map(x => x.id === t.id ? novo : x) : l.concat([novo])); render();
      });
    },
    tercExcluir(id) { const t = lerTerceiros().find(x => x.id === id); if (!t) return; if (!confirm('Excluir "' + t.nome + '" do cadastro? Os lançamentos que já usam esse nome continuam com o texto.')) return; gravarChave('kcbm_pf_terceiros', lerTerceiros().filter(x => x.id !== id)); render(); },
    // ── saldos iniciais ──
    saldoIniForm() {
      const d = dadosAtual(); modal('Saldos iniciais', campo('Mês inicial', inp('kpfMesIni', mesInicio(d), 'month'), 'O saldo e o calendário começam neste mês. Sem definir, vale o Fechamento Atual (' + rotMes(fechMes()) + ').') + campo('Saldo inicial de contas a pagar (R$)', inp('kpfSIP', String(d.saldoIni.pagar || 0).replace('.', ','), 'text', 'inputmode="decimal"')) + campo('Saldo inicial de contas a receber (R$)', inp('kpfSIR', String(d.saldoIni.receber || 0).replace('.', ','), 'text', 'inputmode="decimal"')),
        m => { const mes = val(m, 'kpfMesIni'); if (!/^\d{4}-\d{2}$/.test(mes)) { root.toast('Escolha o mês inicial.', 'err'); return false; } const dd = dadosAtual(); dd.saldoIni = { mes, pagar: num(val(m, 'kpfSIP')), receber: num(val(m, 'kpfSIR')), definido: true }; gravarDados(ST.pf, dd); ST.mesSaldo = mes; render(); root.toast('Saldos iniciais salvos.', 'ok'); });
    },
    // ── entradas / gastos ──
    movForm(tipo, id) {
      const d = dadosAtual(), x = id ? d[tipo].find(y => y.id === id) : null, ent = tipo === 'entradas';
      modal((x ? 'Editar ' : 'Nova ') + (ent ? 'entrada' : 'gasto'), campo('Data', inp('kpfData', x ? x.data : hoje(), 'date')) + campo('Descrição', inp('kpfDesc', x ? x.descricao : '', 'text', 'maxlength="120"')) + campo(ent ? 'Tipo de receita' : 'Tipo de gasto', selTipo('kpfCat', ent ? 'receita' : 'gasto', x ? x.categoria : '')) + campo('Banco / conta', inp('kpfBanco', x ? x.banco : '', 'text', 'maxlength="60"')) + campo('Valor (R$)', inp('kpfValor', x ? String(x.valor).replace('.', ',') : '', 'text', 'inputmode="decimal"')),
        m => { const v = num(val(m, 'kpfValor')); if (!val(m, 'kpfData') || !(v > 0)) { root.toast('Informe a data e um valor maior que zero.', 'err'); return false; } const dd = dadosAtual(); const novo = { id: x ? x.id : uid(), data: val(m, 'kpfData'), descricao: (val(m, 'kpfDesc') || '').trim(), categoria: (val(m, 'kpfCat') || '').trim(), banco: (val(m, 'kpfBanco') || '').trim(), valor: v, extratoId: x ? x.extratoId : undefined }; dd[tipo] = x ? dd[tipo].map(y => y.id === x.id ? novo : y) : dd[tipo].concat([novo]); gravarDados(ST.pf, dd); ST.mesLista = novo.data.slice(0, 7); render(); });
    },
    movExcluir(tipo, id) { if (!confirm('Excluir este lançamento?')) return; const dd = dadosAtual(); const x = dd[tipo].find(y => y.id === id); dd[tipo] = dd[tipo].filter(y => y.id !== id); if (x && x.extratoId) dd.extrato = dd.extrato.map(l => l.id === x.extratoId ? Object.assign({}, l, { classe: null }) : l); gravarDados(ST.pf, dd); render(); },
    // ── extrato ──
    extratoTransf() {
      const d = dadosAtual(), bs = d.bancos || []; if (bs.length < 2) { root.toast('Cadastre pelo menos dois bancos (clique em "Adicionar banco") para lançar uma transferência entre contas.', 'err'); return; }
      const o0 = bs.some(b => b.id === ST.bancoSel) ? ST.bancoSel : bs[0].id, d0 = (bs.find(b => b.id !== o0) || bs[1]).id, lista = bs.map(b => [b.id, b.nome]);
      modal('Transferência entre contas', '<div style="font-size:12.5px;color:var(--slate);margin-bottom:8px">Lanço a <b>saída</b> no banco de origem e a <b>entrada</b> no banco de destino, já amarradas. Não muda o saldo total, só passa o dinheiro de uma conta para a outra.</div>'
        + campo('Data', inp('kpfTrData', hoje(), 'date')) + campo('Saiu de (banco de origem)', sel('kpfTrOri', lista, o0)) + campo('Entrou em (banco de destino)', sel('kpfTrDes', lista, d0)) + campo('Valor (R$)', inp('kpfTrVal', '', 'text', 'inputmode="decimal"')),
        m => {
          const v = num(val(m, 'kpfTrVal')), ori = val(m, 'kpfTrOri'), des = val(m, 'kpfTrDes'), data = val(m, 'kpfTrData');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(data || '') || !(v > 0)) { root.toast('Informe a data e um valor maior que zero.', 'err'); return false; }
          if (ori === des) { root.toast('O banco de origem e o de destino precisam ser diferentes.', 'err'); return false; }
          const dd = dadosAtual(), bo = dd.bancos.find(b => b.id === ori), bd = dd.bancos.find(b => b.id === des); if (!bo || !bd) return false;
          const ia = uid(), ib = uid(), t = Date.now();
          dd.extrato.push({ id: ia, criado: t, data, banco: bo.nome, bancoId: bo.id, hist: 'Transferência para ' + bd.nome, valor: -v, baixa: null, classe: { tipo: 'transferencia', contraBancoId: bd.id, contraBanco: bd.nome, categoria: 'Transferência entre contas', parId: ib } });
          dd.extrato.push({ id: ib, criado: t + 1, data, banco: bd.nome, bancoId: bd.id, hist: 'Transferência de ' + bo.nome, valor: v, baixa: null, classe: { tipo: 'transferencia', contraBancoId: bo.id, contraBanco: bo.nome, categoria: 'Transferência entre contas', parId: ia } });
          gravarDados(ST.pf, dd); render(); root.toast('Transferência lançada: ' + R$(v) + ' de ' + bo.nome + ' para ' + bd.nome + '.', 'ok');
        }, 'Lançar', 480);
    },
    extratoForm() {
      // 30/11/2026 (regra do dono): gasto/receita nasce SEMPRE na Movimentação (a baixa com banco lança no extrato sozinha).
      // No extrato à mão só existe AJUSTE: entrada (crédito) ou saída (débito), sem histórico. Ajusta o saldo do banco; não entra na DRE nem no Acumulado.
      const d0 = dadosAtual();
      modal('Ajuste no extrato bancário', '<div style="font-size:12px;color:var(--slate);margin-bottom:10px">Gastos e receitas se lançam na <b>Movimentação</b> (ao dar baixa, escolha o banco e a linha vem para cá sozinha). Aqui é só para <b>ajustar o saldo</b> do banco; não entra na DRE nem no Acumulado.</div>'
        + campo('Data', inp('kpfData', hoje(), 'date')) + (d0.bancos.length ? campo('Banco', sel('kpfBkSel', d0.bancos.map(b => [b.id, b.nome]), ST.bancoSel || d0.bancos[0].id)) : campo('Banco / conta', inp('kpfBanco', '', 'text', 'maxlength="60"')))
        + campo('Ajuste', sel('kpfTipo', [['ent', 'Entrada (crédito)'], ['sai', 'Saída (débito)']], 'sai')) + campo('Valor (R$)', inp('kpfValor', '', 'text', 'inputmode="decimal"')),
        m => { const v = num(val(m, 'kpfValor')); if (!val(m, 'kpfData') || !(v > 0)) { root.toast('Informe a data e um valor maior que zero.', 'err'); return false; }
          const dd = dadosAtual(), banco = ((dd.bancos.find(b => b.id === val(m, 'kpfBkSel')) || {}).nome || (val(m, 'kpfBanco') || '').trim());
          dd.extrato.push({ id: uid(), criado: Date.now(), data: val(m, 'kpfData'), banco, bancoId: val(m, 'kpfBkSel') || '', hist: 'Ajuste', valor: val(m, 'kpfTipo') === 'sai' ? -v : v, baixa: null, classe: { tipo: 'ajuste', categoria: 'Ajuste' } });
          gravarDados(ST.pf, dd); render(); root.toast('Ajuste lançado.', 'ok'); });
    },
    async importarPdf() {
      const d0 = dadosAtual(); if (!d0.bancos.length) { root.toast('Adicione um banco antes de importar o extrato.', 'err'); return; } const bk = d0.bancos.find(b => b.id === ST.bancoSel); if (!bk) { root.toast('Clique no cartão do banco (Caixa, Bradesco…) e depois importe o PDF dele.', 'err'); return; }
      const inpf = document.createElement('input'); inpf.type = 'file'; inpf.accept = 'application/pdf,.pdf';
      inpf.onchange = async () => {
        const f = inpf.files && inpf.files[0]; if (!f) return;
        if (typeof pdfjsLib === 'undefined' || typeof _lancctbParsearExtratoGenerico !== 'function') { root.toast('Leitor de PDF indisponível nesta página — recarregue (Ctrl+F5).', 'err'); return; }
        root.toast('Lendo o extrato…', 'info');
        let r = null; try { const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise; r = await _lancctbParsearExtratoGenerico(pdf); } catch (e) { console.warn('PF: leitura do PDF', e); }
        if (!r || !r.lancamentos || !r.lancamentos.length) { modal('Não consegui ler este extrato', '<div style="font-size:13px;line-height:1.6">O leitor só aceita o extrato quando o <b>saldo confere</b> linha a linha — e neste PDF não conferiu (ou o formato ainda não é reconhecido).<br><br>Nada foi importado. <b>Me envie o modelo desse banco (Caixa, Bradesco…)</b> que eu ajusto o leitor. Enquanto isso dá para lançar à mão.</div>', null); return; }
        const dd = dadosAtual(), ja = new Set(dd.extrato.filter(l => l.bancoId === bk.id).map(l => l.data + '|' + cents(l.valor) + '|' + norm(l.hist)));
        const novas = r.lancamentos.map(x => ({ data: x.data, hist: String(x.historico || '').trim(), valor: x.valor_entrada > 0 ? x.valor_entrada : -(x.valor_saida || 0) })).filter(x => x.valor);
        const repetidas = novas.filter(x => ja.has(x.data + '|' + cents(x.valor) + '|' + norm(x.hist))).length;
        const bancos = ['Caixa Econômica', 'Bradesco', 'Itaú', 'Banco do Brasil', 'Santander', 'Nubank', 'Inter', 'C6 Bank', 'Outro'];
        const ent = novas.filter(x => x.valor > 0).reduce((a, x) => a + cents(x.valor), 0) / 100, sai = novas.filter(x => x.valor < 0).reduce((a, x) => a + cents(x.valor), 0) / 100;
        const corpo = '<div style="font-size:12.5px;margin-bottom:8px"><b>' + novas.length + '</b> lançamento(s) lidos · Entradas <b style="color:var(--teal)">' + R$(ent) + '</b> · Saídas <b style="color:#dc2626">' + R$(sai) + '</b>' + (r.observacao ? '<br><span style="color:var(--teal)">' + E(r.observacao) + '</span>' : '') + (repetidas ? '<br><span style="color:#b45309">' + repetidas + ' já existem neste extrato (mesma data, valor e histórico) e não serão repetidos.</span>' : '') + '</div>'
          + '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:13px">' + bancoLogo(bk.tipo, 26) + 'Será importado em <b>' + E(bk.nome) + '</b> (o PDF não é guardado, só as linhas).</div>'
          + '<div style="max-height:240px;overflow:auto;border:1px solid var(--border);border-radius:8px">' + tabela([{ t: 'Data' }, { t: 'Histórico' }, { t: 'Valor', r: 1 }], novas.slice(0, 300).map(x => '<tr>' + td(br(x.data)) + td(E(x.hist)) + '<td style="' + TD + ';text-align:right;color:' + cor(x.valor) + '">' + R$(x.valor) + '</td></tr>'), '') + '</div>' + (novas.length > 300 ? '<div style="font-size:11px;color:var(--slate)">Mostrando as 300 primeiras; todas serão importadas.</div>' : '');
        modal('Importar extrato — conferir', corpo, m => {
          const banco = bk.nome;
          const d2 = dadosAtual(), ja2 = new Set(d2.extrato.filter(l => l.bancoId === bk.id).map(l => l.data + '|' + cents(l.valor) + '|' + norm(l.hist))); let n = 0;
          const dDias = (a, b) => Math.abs((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 86400000), usadas = new Set(); let casadas = 0;
          novas.forEach(x => { const k = x.data + '|' + cents(x.valor) + '|' + norm(x.hist); if (ja2.has(k)) return; ja2.add(k);
            const pb = d2.extrato.find(l => l.porBaixa && !l.histBanco && !usadas.has(l.id) && l.bancoId === bk.id && cents(l.valor) === cents(x.valor) && dDias(l.data, x.data) <= 3);
            if (pb) { usadas.add(pb.id); pb.histBanco = x.hist; casadas++; return; } // 30/11/2026: já lançada pela baixa da Movimentação
            d2.extrato.push({ id: uid(), criado: Date.now() + n, data: x.data, banco, bancoId: bk.id, hist: x.hist, valor: x.valor, baixa: null, classe: null }); n++; });
          const nb = baixaAutomatica(d2); gravarDados(ST.pf, d2); render(); root.toast(n + ' lançamento(s) importado(s)' + (casadas ? ' · ' + casadas + ' já estavam lançados pelas baixas da Movimentação (não repetidos)' : '') + (nb ? ' · ' + nb + ' baixa(s) automática(s)' : '') + '. O que sobrou: dê baixa numa conta da Movimentação ou lance como Ajuste.', 'ok');
        }, 'Importar', 720);
      };
      inpf.click();
    },
    extratoLote() {
      const ids = [...document.querySelectorAll('.kpfSelL:checked')].map(c => c.dataset.id); if (!ids.length) { root.toast('Marque as linhas pendentes que quer classificar.', 'err'); return; }
      const d = dadosAtual(), ls = d.extrato.filter(l => ids.indexOf(l.id) >= 0), temSai = ls.some(l => l.valor < 0), temEnt = ls.some(l => l.valor > 0);
      modal('Classificar ' + ls.length + ' linha(s)', '<div style="font-size:12.5px;margin-bottom:8px">Cada linha vira um gasto ou uma entrada, com o tipo escolhido, e forma o lançamento contábil.</div>' + (temSai ? campo('Saídas → tipo de gasto', selTipo('kpfTG', 'gasto', '')) : '') + (temEnt ? campo('Entradas → tipo de receita', selTipo('kpfTR', 'receita', '')) : ''), m => {
        const tg = (val(m, 'kpfTG') || '').trim(), tr = (val(m, 'kpfTR') || '').trim(); if ((temSai && !tg) || (temEnt && !tr)) { root.toast('Escolha o tipo.', 'err'); return false; }
        const d2 = dadosAtual(); let n = 0;
        ls.forEach(l0 => { const l = d2.extrato.find(x => x.id === l0.id); if (!l || l.baixa || l.classe) return; const cat = l.valor < 0 ? tg : tr; l.classe = { categoria: cat }; d2[l.valor < 0 ? 'gastos' : 'entradas'].push({ id: uid(), data: l.data, descricao: l.hist, categoria: cat, banco: l.banco, valor: Math.abs(l.valor), extratoId: l.id }); n++; });
        gravarDados(ST.pf, d2); render(); root.toast(n + ' linha(s) classificada(s).', 'ok');
      }, 'Classificar');
    },
    extratoExcluir(id) { { const l0 = dadosAtual().extrato.find(x => x.id === id); if (l0 && ((l0.baixa && l0.baixa.length) || l0.classe)) { root.toast('Esta linha do extrato já deu baixa (ou foi classificada). O site não exclui o que já foi pago ou recebido. Use ↩ Desfazer antes.', 'err'); return; } } if (!confirm('Excluir esta linha do extrato? (A baixa feita nela é desfeita.)')) return; K.extratoDesfazer(id, true); const dd = dadosAtual(); dd.extrato = dd.extrato.filter(l => l.id !== id); gravarDados(ST.pf, dd); render(); },
    extratoDesfazer(id, silencioso) {
      const dd = dadosAtual(), l = dd.extrato.find(x => x.id === id); if (!l) return;
      (l.baixa || []).forEach(b => { const it = (dd[b.tipo] || []).find(x => x.id === b.itemId); if (it) (it.parcelas || []).forEach(p => { if (p.n === b.n && p.extratoId === id) { p.pago = false; p.dataPago = null; delete p.extratoId; } }); });
      { const idsAj = (l.baixa || []).map(b => b.itemId).filter(i => { const it = (dd.pagar || []).find(x => x.id === i); return it && it.ajustePagto; }); if (idsAj.length) dd.pagar = dd.pagar.filter(x => idsAj.indexOf(x.id) < 0); }   // o ajuste criado junto com a baixa some ao desfazer
      if (l.classe && l.classe.tipo === 'transferencia') { const par = l.classe.parId && dd.extrato.find(x => x.id === l.classe.parId); if (par && par.classe) { if (par.classe.auto) par.classe = null; else par.classe.parId = null; } }
      else if (l.classe) { const lista = l.valor < 0 ? 'gastos' : 'entradas'; dd[lista] = dd[lista].filter(x => x.extratoId !== id); }
      if (l.porBaixa) dd.extrato = dd.extrato.filter(x => x.id !== id); else { l.baixa = null; l.classe = null; } gravarDados(ST.pf, dd); if (!silencioso) render();
    },
    extratoBaixar(id) {
      const dd = dadosAtual(), l = dd.extrato.find(x => x.id === id); if (!l) return;
      const sai = l.valor < 0, tipo = sai ? 'pagar' : 'receber', abs = Math.abs(l.valor);
      const pend = []; (dd[tipo] || []).forEach(it => (it.parcelas || []).forEach(p => { if (!p.pago) pend.push({ it, p }); })); pend.sort((a, b) => a.p.venc.localeCompare(b.p.venc));
      const linhas = pend.slice(0, 300).map((x, i) => '<label style="display:flex;gap:8px;align-items:center;padding:5px 6px;border-bottom:1px solid var(--border);font-size:12.5px;cursor:pointer"><input type="checkbox" class="kpfSelP" data-i="' + i + '" data-v="' + cents(x.p.valor) + '"> <span style="flex:1">' + br(x.p.venc) + ' · ' + E(x.it[sai ? 'fornecedor' : 'cliente']) + ' · ' + (x.it.rec ? recRot(it) : (x.it.parcelado ? x.p.n + '/' + x.it.n : 'à vista')) + (x.it.forma === 'cartao' ? ' · ' + CARTAO + ' fatura ' + x.p.fatura : '') + '</span><b>' + R$(x.p.valor) + '</b></label>').join('');
      const corpo = '<div style="font-size:12.5px;margin-bottom:8px"><b>' + br(l.data) + '</b> · ' + E(l.hist) + ' · <b style="color:' + cor(l.valor) + '">' + R$(l.valor) + '</b></div>'
        + '<div style="font-weight:600;font-size:12.5px;margin-bottom:4px">' + (sai ? 'Dar baixa em contas a pagar' : 'Dar baixa em contas a receber') + ' <span id="kpfSoma" style="font-weight:400;color:var(--slate)"></span></div><div style="max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:8px">' + (linhas || '<div style="padding:14px;color:var(--slate);font-size:12.5px">Nada em aberto.</div>') + '</div>'
        + '<div style="margin:12px 0 4px;font-weight:600;font-size:12.5px">…ou classificar direto como ' + (sai ? 'gasto' : 'entrada') + '</div>' + campo(sai ? 'Tipo de gasto' : 'Tipo de receita', selTipo('kpfCatC', sai ? 'gasto' : 'receita', ''), 'Escolha só se NÃO for dar baixa em uma conta acima.')
        + ((dd.bancos || []).length > 1 ? '<div style="margin:12px 0 4px;font-weight:600;font-size:12.5px">…ou é uma <b>transferência entre contas</b> suas</div>' + campo(sai ? 'Para qual banco foi?' : 'De qual banco veio?', sel('kpfTrBanco', [['', '— não é transferência —']].concat((dd.bancos || []).filter(b => b.id !== l.bancoId).map(b => [b.id, b.nome])), ''), 'Se a linha do outro banco já existir (mesma data e valor), as duas se amarram sozinhas. Se não, fica um aviso no outro banco até você conciliar lá.') : '');
      const m = modal('Baixar / classificar — extrato', corpo, mm => {
        const sel2 = [...mm.querySelectorAll('.kpfSelP:checked')].map(c => pend[+c.dataset.i]), cat = (val(mm, 'kpfCatC') || '').trim(), trB = (val(mm, 'kpfTrBanco') || '');
        const d2 = dadosAtual(), l2 = d2.extrato.find(x => x.id === id);
        if (sel2.length) {
          const soma = sel2.reduce((a, x) => a + cents(x.p.valor), 0);
          if (soma !== cents(abs) && !confirm('A soma marcada (' + R$(soma / 100) + ') é diferente do valor do extrato (' + R$(abs) + '). Dar baixa mesmo assim?')) return false;
          l2.baixa = []; sel2.forEach(x => { const it = d2[tipo].find(y => y.id === x.it.id); const p = it.parcelas.find(q => q.n === x.p.n); p.pago = true; p.dataPago = l2.data; p.extratoId = id; l2.baixa.push({ tipo, itemId: it.id, n: p.n }); });
          // 31/12/2026: pagamento de FATURA com valor diferente do cadastrado → a diferença vira "Ajuste de fatura" dentro da própria fatura (igual ao Dar baixa).
          if (tipo === 'pagar' && soma !== cents(abs)) {
            const its = sel2.map(x => d2.pagar.find(y => y.id === x.it.id)), fats = new Set(its.map(it => it && it.forma === 'cartao' ? it.cartaoId + '|' + (sel2.find(x => x.it.id === it.id).p.fatura) : 'x'));
            if (fats.size === 1 && !fats.has('x')) { const it0 = its[0], p0 = sel2[0].p, dif = (cents(abs) - soma) / 100;
              const aj = { id: uid(), data: l2.data, fornecedor: 'Ajuste de fatura (valor pago)', tipo: 'Ajuste', valor: dif, parcelado: false, n: 1, forma: 'cartao', cartaoId: it0.cartaoId, ajuste: true, ajustePagto: true, parcelas: [{ n: 1, fatura: p0.fatura, venc: p0.venc, valor: dif, pago: true, dataPago: l2.data, baixaFatura: true, extratoId: id }] };
              d2.pagar.push(aj); l2.baixa.push({ tipo: 'pagar', itemId: aj.id, n: 1 }); }
          }
        } else if (trB && !cat) {
          const ob = (d2.bancos || []).find(b => b.id === trB); if (!ob) { root.toast('Banco não encontrado.', 'err'); return false; }
          l2.classe = { tipo: 'transferencia', contraBancoId: ob.id, contraBanco: ob.nome, categoria: 'Transferência entre contas', parId: null }; parearTransferencias(d2);
          gravarDados(ST.pf, d2); render(); root.toast(l2.classe.parId ? 'Transferência amarrada com a linha do ' + ob.nome + '.' : 'Transferência registrada. Fica como aviso no ' + ob.nome + ' até você conciliar lá.', 'ok'); return;
        } else if (cat) { l2.classe = { categoria: cat }; d2[sai ? 'gastos' : 'entradas'].push({ id: uid(), data: l2.data, descricao: l2.hist, categoria: cat, banco: l2.banco, valor: abs, extratoId: id }); }
        else { root.toast('Marque o que está sendo pago/recebido ou escolha o tipo.', 'err'); return false; }
        gravarDados(ST.pf, d2); render(); root.toast('Lançamento contábil gerado.', 'ok');
      }, 'Gerar lançamento');
      const atual = () => { const s = [...m.querySelectorAll('.kpfSelP:checked')].reduce((a, c) => a + (+c.dataset.v), 0); m.querySelector('#kpfSoma').textContent = s ? '— marcado ' + R$(s / 100) + ' de ' + R$(abs) : ''; };
      m.querySelectorAll('.kpfSelP').forEach(c => c.onchange = atual);
    },
    // ── contas a pagar / receber ──
    tituloForm(tipo, pre) {
      pre = pre || {}; const d = dadosAtual(), pag = tipo === 'pagar', ped = !!pre.pedido;
      const corpo = campo('Data', inp('kpfData', hoje(), 'date')) + campo(ped ? 'Loja / marketplace (ex.: Amazon)' : (pag ? 'A quem pago' : 'De quem recebo'), inp('kpfQuem', '', 'text', 'maxlength="100" list="kpfDL" autocomplete="off"') + (ped ? '' : datalistTerc('kpfDL', pag ? 'fornecedor' : 'cliente')), 'Comece a digitar para puxar do cadastro; se for novo, ele entra no cadastro sozinho.') + (pag ? campo('Por quem eu pago (opcional)', inp('kpfPQ', '', 'text', 'maxlength="80" list="kpfDLPQ" autocomplete="off"') + datalistPorQuem('kpfDLPQ'), 'Se o gasto é de outra pessoa (ex.: filha). Aparece como selinho amarelo ao lado de a quem pago.') : '') + (ped ? campo('Número do pedido', inp('kpfNumPed', '', 'text', 'maxlength="40" placeholder="Ex.: 701-1234567-8901234"')) : '') + (ped ? '' : campo(pag ? 'Tipo de gasto' : 'Tipo de receita', selTipo('kpfTipoG', pag ? 'gasto' : 'receita', ''))) + (false ? campo('Descrição (produto ou serviço)', inp('kpfDesc', '', 'text', 'maxlength="100" list="kpfDLD" autocomplete="off" placeholder="Ex.: Fralda, Corte de cabelo, Brinquedo"') + dlDesc(d), 'Comece a digitar: puxo da lista de Produtos e serviços do ano. Entra nessa lista.') : '') + campo(ped ? 'Valor total do pedido (R$)' : 'Valor (R$)', inp('kpfValor', '', 'text', 'inputmode="decimal"'))
        + (false ? '<div style="margin:-2px 0 9px"><div id="kpfLinhas"></div><button type="button" id="kpfLnAdd" class="btn bo bsm">+ Mais um tipo de gasto</button><span style="font-size:11px;color:var(--slate);margin-left:8px">para dividir o valor em tipos/produtos diferentes (o 1º fica com o que sobrar)</span></div>' : '')
        + (ped ? '<div style="font-size:12px;font-weight:600;margin:2px 0 4px">Itens do pedido <span style="font-weight:400;color:var(--slate)">— produto/serviço, vendedor, tipo de gasto e valor de cada um (a soma tem que bater com o total)</span></div><div id="kpfLinhas">' + linhaLn({}, 1) + linhaLn({}, 1) + '</div><button type="button" id="kpfLnAdd" class="btn bo bsm" style="margin-bottom:9px">+ Item</button>' + dlDesc(d) + datalistTerc('kpfDL', 'fornecedor') : '')
        + campo('Forma de ' + (pag ? 'pagamento' : 'recebimento'), sel('kpfForma', (pag ? [['avista', 'À vista / boleto'], ['conta', 'Conta corrente (já saiu do banco)'], ['cartao', 'Cartão de crédito'], ['carne', 'Carnê'], ['outro', 'Outro']] : [['avista', 'À vista / boleto'], ['conta', 'Conta corrente (já entrou no banco)'], ['carne', 'Carnê'], ['outro', 'Outro']]), (pag && pre.forma) || 'avista'))
        + (pag ? '<div id="kpfCartaoBox" style="display:none">' + campo('Cartão', d.cartoes.length ? sel('kpfCartao', d.cartoes.map(c => [c.id, c.nome + (c.bandeira ? ' — ' + c.bandeira : '')]), (pre.cartaoId && d.cartoes.some(x => x.id === pre.cartaoId)) ? pre.cartaoId : d.cartoes[0].id) : '<div style="font-size:12px;color:#b45309">Nenhum cartão cadastrado — cadastre na aba Cartões de crédito.</div>') + '<div id="kpfFatBox">' + campo('Em qual fatura entra? (1º vencimento)', sel('kpfVencFat', [['', 'Automático']], ''), 'Escolha o vencimento da fatura. Se for parcelado, as demais parcelas vão nos meses seguintes.') + '</div></div>' : '')
        + '<div id="kpfContaBox" style="display:none">' + (d.bancos && d.bancos.length ? campo('Banco (conta corrente)', sel('kpfBanco', d.bancos.map(b => [b.id, b.nome]), (d.bancos.some(b => b.id === ST.ultBancoBaixa) ? ST.ultBancoBaixa : d.bancos[0].id)), 'Já lanço como pago e coloco a ' + (pag ? 'saída' : 'entrada') + ' no extrato deste banco, na data de cima. Entra no saldo do banco.') : '<div style="font-size:12px;color:#b45309;margin-bottom:9px">Nenhum banco cadastrado — cadastre na aba Extrato bancário.</div>') + '</div>'
        + campo('Repetir?', sel('kpfRep', [['nao', 'Não repete — só uma vez'], ['mensal', 'Todo mês'], ['anual', 'Todo ano'], ['semanal', 'Toda semana']], 'nao'), 'Escolha "Não repete" para lançar uma vez só.')
        + '<div id="kpfNaoRecBox">' + campo('Foi parcelado?', '<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="kpfParc"> Sim</label>') + '<div id="kpfParcBox" style="display:none">' + campo('Em quantas vezes?', inp('kpfN', '2', 'number', 'min="2" max="60"')) + '</div></div>'
        + '<div id="kpfVencBox">' + campo('<span id="kpfVencRot">Vencimento</span>', inp('kpfVenc1', '', 'date'), 'Vencimento é o dia em que a conta vence, ou seja, quando o dinheiro sai ou entra. Se deixar vazio, vale o mesmo dia da data lá em cima.') + '</div>';
      const m = modal(ped ? 'Registrar pedido' : (pag ? 'Registrar compra / conta a pagar' : 'Registrar receita a receber'), corpo, mm => {
        const v = num(val(mm, 'kpfValor')), quem = (val(mm, 'kpfQuem') || '').trim(), data = val(mm, 'kpfData'), repSel = val(mm, 'kpfRep') || 'nao', rec = repSel !== 'nao', parc = !rec && chk(mm, 'kpfParc'), n = parc ? Math.floor(num(val(mm, 'kpfN'))) : 1, forma = val(mm, 'kpfForma'), contaDireta = forma === 'conta';
        if (!data || !quem || !(v > 0)) { root.toast('Informe a data, ' + (pag ? 'a quem você paga' : 'de quem você recebe') + ' e o valor.', 'err'); return false; }
        if (contaDireta) { if (rec) { root.toast('Conta corrente é para o que já saiu do banco, uma vez só. Para repetir, use À vista / boleto.', 'err'); return false; } if (!val(mm, 'kpfBanco')) { root.toast('Escolha o banco.', 'err'); return false; } }
        if (parc && !(n >= 2)) { root.toast('Informe em quantas vezes (2 ou mais).', 'err'); return false; }
        const dd = dadosAtual(), cartaoId = (pag && forma === 'cartao') ? val(mm, 'kpfCartao') : null, cartao = cartaoId ? dd.cartoes.find(c => c.id === cartaoId) : null;
        if (pag && forma === 'cartao' && !cartao) { root.toast('Escolha o cartão de crédito.', 'err'); return false; }
        if (cartao && !cartao.mesmoDia && !(cartao.fechamento >= 1 && cartao.vencimento >= 1)) { root.toast('Este cartão ainda não tem fechamento e vencimento. Clique no lápis do cartão e preencha.', 'err'); return false; }
        const vencFat = (cartao && !rec) ? (val(mm, 'kpfVencFat') || '') : '';
        let linhasX = null, descX = '';
        if (ped) { linhasX = lerLn(mm).filter(l => l.desc || l.valor > 0 || l.tipo); if (!linhasX.length || linhasX.some(l => !l.desc || !(l.valor > 0))) { root.toast('Cada item do pedido precisa de produto/serviço e valor.', 'err'); return false; } const sm = linhasX.reduce((a, l) => a + l.valor, 0); if (Math.abs(sm - v) > 0.05) { root.toast('A soma dos itens (' + R$(sm) + ') é diferente do total do pedido (' + R$(v) + ').', 'err'); return false; } }
        else if (pag) { descX = (val(mm, 'kpfDesc') || '').trim(); const ex = lerLn(mm).filter(l => l.valor > 0 || l.desc || l.tipo); if (ex.length) { if (ex.some(l => !(l.valor > 0))) { root.toast('Informe o valor de cada tipo de gasto extra.', 'err'); return false; } const se = ex.reduce((a, l) => a + l.valor, 0); if (se >= v - 0.004) { root.toast('Os tipos extras (' + R$(se) + ') somam o total ou mais: sobra nada para o 1º tipo.', 'err'); return false; } linhasX = [{ tipo: (val(mm, 'kpfTipoG') || '').trim(), desc: descX, forn: '', valor: num2(v - se) }].concat(ex); } }
        const it = { id: uid(), data, [pag ? 'fornecedor' : 'cliente']: quem, tipo: ped ? (linhasX[0].tipo || '') : (val(mm, 'kpfTipoG') || '').trim(), valor: v, parcelado: contaDireta ? false : parc, n: contaDireta ? 1 : n, forma: contaDireta ? 'avista' : forma, cartaoId, venc1: contaDireta ? data : ((forma === 'cartao') ? '' : (val(mm, 'kpfVenc1') || '')) };
        if (ped) { it.pedido = true; it.desc = linhasX[0].desc; const np = (val(mm, 'kpfNumPed') || '').trim(); if (np) it.numero = np; } else if (descX) it.desc = descX; if (linhasX) { it.itens = linhasX; linhasX.forEach(l => { if (l.forn) registrarTerceiro(l.forn, 'fornecedor'); }); }
        if (rec) { const base = (forma === 'cartao' ? '' : it.venc1) || data; it.rec = true; it.freq = repSel; it.diaVenc = +base.slice(8, 10); it.inicio = cartao ? data.slice(0, 7) : base.slice(0, 7); if (repSel === 'semanal') it.inicioData = base; it.parcelas = []; estenderRecorrencia(it, cartao, somaMes(fechMes(), LIMITE_MESES)); } else { if (vencFat) it.vencFat = vencFat; it.parcelas = gerarParcelas(it, cartao); }
        const pq = pag ? (val(mm, 'kpfPQ') || '').trim() : ''; if (pq) { it.porQuem = pq; registrarPorQuem(pq); }
        let avisoSaldo = '';
        if (contaDireta) { const bk = (dd.bancos || []).find(b => b.id === val(mm, 'kpfBanco')); if (!bk) { root.toast('Banco não encontrado.', 'err'); return false; } const p1 = it.parcelas[0]; p1.pago = true; p1.dataPago = data; ST.ultBancoBaixa = bk.id; const l = { id: uid(), criado: Date.now(), data, banco: bk.nome, bancoId: bk.id, hist: quem + (it.tipo ? ' (' + it.tipo + ')' : ''), valor: pag ? -p1.valor : p1.valor, baixa: [{ tipo, itemId: it.id, n: p1.n }], classe: null, porBaixa: true }; dd.extrato = dd.extrato || []; dd.extrato.push(l); p1.extratoId = l.id; if (bk.saldoIniData && data <= bk.saldoIniData) avisoSaldo = ' ATENÇÃO: a data é até a do saldo inicial deste banco (' + br(bk.saldoIniData) + '), então o saldo dele não muda. Edite o banco se o saldo foi informado antes.'; }
        dd[tipo].push(it); registrarTerceiro(quem, pag ? 'fornecedor' : 'cliente'); gravarDados(ST.pf, dd); render(); root.toast(contaDireta ? 'Lançado como ' + (pag ? 'pago' : 'recebido') + ' e colocado no extrato do banco.' + avisoSaldo : (rec ? 'Repetição criada (' + recRot(it) + '): ' + it.parcelas.length + ' mês(es) projetado(s).' : 'Registrado: ' + it.parcelas.length + ' parcela(s) gerada(s).'), avisoSaldo ? 'err' : 'ok');
      }, 'Salvar', 620);
      ligaLn(m, d, ped); const dsc = m.querySelector('#kpfDesc'); if (dsc) dsc.onchange = () => { const t = m.querySelector('#kpfTipoG'); if (t && !t.value) { const x = tipoDaDesc(d, dsc.value); if (x) t.value = x; } };
      const atualizar = () => {
        const rp = val(m, 'kpfRep') || 'nao', rec = rp !== 'nao', cart = pag && val(m, 'kpfForma') === 'cartao', conta = val(m, 'kpfForma') === 'conta', parc = !rec && !conta && chk(m, 'kpfParc');
        const cxb = m.querySelector('#kpfContaBox'); if (cxb) cxb.style.display = conta ? '' : 'none'; if (conta) { const pc = m.querySelector('#kpfParc'); if (pc) pc.checked = false; }
        m.querySelector('#kpfNaoRecBox').style.display = (rec || conta) ? 'none' : ''; m.querySelector('#kpfParcBox').style.display = parc ? '' : 'none';
        const cb = m.querySelector('#kpfCartaoBox'); if (cb) cb.style.display = cart ? '' : 'none';
        m.querySelector('#kpfVencBox').style.display = (cart || conta) ? 'none' : '';
        m.querySelector('#kpfVencRot').textContent = rec ? 'Primeiro vencimento' : (parc ? 'Vencimento da 1ª parcela' : 'Vencimento');
      };
      const refazFat = () => { const sl = m.querySelector('#kpfVencFat'); if (!sl) return; const c = d.cartoes.find(x => x.id === val(m, 'kpfCartao')), atual = sl.value; sl.innerHTML = opcoesFatura(c, val(m, 'kpfData')).map(o => '<option value="' + o[0] + '"' + (o[0] === atual ? ' selected' : '') + '>' + E(o[1]) + '</option>').join(''); m.querySelector('#kpfFatBox').style.display = (val(m, 'kpfRep') || 'nao') === 'nao' ? '' : 'none'; };
      ['kpfRep', 'kpfParc', 'kpfForma'].forEach(i => { m.querySelector('#' + i).onchange = () => { atualizar(); refazFat(); }; }); atualizar();
      const cs = m.querySelector('#kpfCartao'); if (cs) cs.onchange = refazFat; m.querySelector('#kpfData').onchange = refazFat; refazFat();
    },
    tituloEditarRec(tipo, id, n) {
      const d = dadosAtual(), it = (d[tipo] || []).find(x => x.id === id), p = it && (it.parcelas || []).find(q => q.n === n); if (!it || !p) return;
      if (p.pago) { root.toast('Essa ocorrência já foi paga/recebida: o site não edita o que já foi pago ou recebido. Desfaça a baixa antes.', 'err'); return; }
      const pag = tipo === 'pagar', campoQ = pag ? 'fornecedor' : 'cliente', qual = it.freq === 'semanal' ? br(p.venc) : rotMes(p.mes || (p.venc || '').slice(0, 7));
      const corpo = '<div style="font-size:13px;line-height:1.55;margin-bottom:10px">Esta ' + (pag ? 'conta' : 'receita') + ' se repete (' + recRot(it) + '). Você está editando a ocorrência de <b>' + qual + '</b>. Ao continuar, eu pergunto se vale <b>só para ela</b> ou <b>para ela e as seguintes</b>. As anteriores nunca mudam.</div>'
        + campo(pag ? 'A quem pago' : 'De quem recebo', inp('kpfEQuem', it[campoQ] || '', 'text', 'maxlength="100" list="kpfDL" autocomplete="off"') + datalistTerc('kpfDL', pag ? 'fornecedor' : 'cliente'))
        + (pag ? campo('Por quem eu pago (opcional)', inp('kpfEPQ', it.porQuem || '', 'text', 'maxlength="80" list="kpfDLPQ" autocomplete="off"') + datalistPorQuem('kpfDLPQ')) : '')
        + campo(pag ? 'Tipo de gasto' : 'Tipo de receita', selTipo('kpfETipo', pag ? 'gasto' : 'receita', it.tipo || ''))
        + campo('Valor desta ocorrência (R$)', inp('kpfEValor', String(p.valor).replace('.', ','), 'text', 'inputmode="decimal"'));
      modal('Editar — ' + E(it[campoQ]), corpo, mm => {
        const quem = (val(mm, 'kpfEQuem') || '').trim(), pq = pag ? (val(mm, 'kpfEPQ') || '').trim() : '', tg = (val(mm, 'kpfETipo') || '').trim(), v = num(val(mm, 'kpfEValor'));
        if (!quem || !(v > 0)) { root.toast('Informe o nome e um valor maior que zero.', 'err'); return false; }
        const mudouV = cents(v) !== cents(p.valor), mudouO = quem !== (it[campoQ] || '') || tg !== (it.tipo || '') || (pag && pq !== (it.porQuem || ''));
        if (!mudouV && !mudouO) { root.toast('Nada foi alterado.', 'ok'); return; }
        ST.editRec = { tipo, id, n, quem, pq, tg, v };
        setTimeout(() => modal('Vale para quais meses?', '<div style="font-size:13.5px;line-height:1.6;margin-bottom:12px">Você mudou a ocorrência de <b>' + qual + '</b>' + (mudouV ? ' (valor ' + R$(p.valor) + ' → <b>' + R$(v) + '</b>)' : '') + '. O que fazer?</div><div style="display:flex;flex-direction:column;gap:8px">' + B('Só esta (' + qual + ')', "kcbmPf.editRecAplicar('so')", 'bp') + B('Esta e as seguintes (daqui para frente)', "kcbmPf.editRecAplicar('frente')", 'bp') + '</div><div style="font-size:11.5px;color:var(--slate);margin-top:10px">Os meses anteriores e o que já foi pago/recebido nunca são alterados.</div>', null, null, 460), 0);
      }, 'Continuar', 560);
    },
    editRecAplicar(esc) {
      const m0 = document.getElementById('kpfModal'); if (m0) m0.remove(); const X = ST.editRec; if (!X) return;
      const { tipo, id, n, quem, pq, tg, v } = X, pag = tipo === 'pagar', campoQ = pag ? 'fornecedor' : 'cliente';
      const dd = dadosAtual(), it = (dd[tipo] || []).find(x => x.id === id), p = it && (it.parcelas || []).find(q => q.n === n); if (!it || !p || p.pago) return;
      const mudouO = quem !== (it[campoQ] || '') || tg !== (it.tipo || '') || (pag && pq !== (it.porQuem || ''));
      const chave = q => it.freq === 'semanal' ? (q.dia || q.venc) : (q.mes || (q.venc || '').slice(0, 7)), k0 = chave(p), mes0 = p.mes || (p.venc || '').slice(0, 7);
      const campos = o => { o[campoQ] = quem; o.tipo = tg; if (pag) { if (pq) { o.porQuem = pq; registrarPorQuem(pq); } else delete o.porQuem; } };
      if (!mudouO) alterarValorParcela(it, n, v, esc === 'frente');   // só o valor: ela (e as próximas em aberto); nunca as anteriores
      else if (esc === 'frente') {   // nome/tipo mudam daqui para frente: a recorrência antiga termina antes deste mês e começa uma nova
        const novo = JSON.parse(JSON.stringify(it)); novo.id = uid(); campos(novo); novo.valor = v; novo.inicio = mes0;
        const mover = (it.parcelas || []).filter(q => !q.pago && chave(q) >= k0);
        novo.parcelas = mover.map(q => Object.assign({}, q, { valor: v })); novo.puladas = (it.puladas || []).filter(x => String(x) >= String(k0));
        it.parcelas = (it.parcelas || []).filter(q => !(!q.pago && chave(q) >= k0)); it.fim = mes0; it.puladas = (it.puladas || []).filter(x => String(x) < String(k0));
        dd[tipo].push(novo); if (!it.parcelas.length) dd[tipo] = dd[tipo].filter(x => x.id !== id);
      } else {   // só esta ocorrência com nome/tipo diferentes: vira um lançamento avulso e a ocorrência sai da recorrência
        const avulso = JSON.parse(JSON.stringify(it)); avulso.id = uid(); ['rec', 'freq', 'inicio', 'fim', 'puladas', 'diaVenc'].forEach(k => delete avulso[k]); campos(avulso);
        avulso.valor = v; avulso.parcelado = false; avulso.n = 1; avulso.data = p.venc || it.data; avulso.venc1 = p.venc || '';
        const q1 = { n: 1, venc: p.venc, valor: v, pago: false, dataPago: null }; if (p.fatura) q1.fatura = p.fatura; avulso.parcelas = [q1];
        it.puladas = (it.puladas || []).concat([it.freq === 'semanal' ? (p.dia || p.venc) : p.mes]); it.parcelas = it.parcelas.filter(q => q !== p); dd[tipo].push(avulso);
      }
      registrarTerceiro(quem, pag ? 'fornecedor' : 'cliente'); gravarDados(ST.pf, dd); render(); root.toast(esc === 'frente' ? 'Alterado para este mês e os seguintes. Os anteriores ficaram como estavam.' : 'Alterado só nesta ocorrência.', 'ok');
    },
    tituloEditar(tipo, id, n) {
      const d = dadosAtual(), it = (d[tipo] || []).find(x => x.id === id); if (!it) return; if (it.rec && n != null) { K.tituloEditarRec(tipo, id, n); return; } if ((it.parcelas || []).some(q => q.pago)) { root.toast('Já tem parcela paga/recebida. O site não edita o que já foi pago ou recebido. Para mudar o valor de uma ocorrência em aberto use o botão Parcelas; para mexer no resto, desfaça a baixa primeiro.', 'err'); return; } if (it.manual) { K.saldoCartaoEditar(id); return; }
      const pag = tipo === 'pagar', cartao = it.cartaoId ? d.cartoes.find(c => c.id === it.cartaoId) : null, temPago = (it.parcelas || []).some(p => p.pago), travaValor = !!(it.rec || temPago || it.fatiado);
      const mvAtual = it.vencFat || ((it.parcelas || [])[0] && (it.parcelas[0].venc || '').slice(0, 7)) || '';
      const corpo = campo('Data da compra / lançamento', inp('kpfEData', it.data || hoje(), 'date')) + campo(pag ? 'A quem pago' : 'De quem recebo', inp('kpfEQuem', it[pag ? 'fornecedor' : 'cliente'] || '', 'text', 'maxlength="100" list="kpfDL" autocomplete="off"') + datalistTerc('kpfDL', pag ? 'fornecedor' : 'cliente'))
        + (pag ? campo('Por quem eu pago (opcional)', inp('kpfEPQ', it.porQuem || '', 'text', 'maxlength="80" list="kpfDLPQ" autocomplete="off"') + datalistPorQuem('kpfDLPQ')) : '')
        + (it.pedido ? campo('Número do pedido', inp('kpfENum', it.numero || '', 'text', 'maxlength="40"')) : '') + (it.itens && it.itens.length ? '<div style="font-size:12px;font-weight:600;margin:2px 0 4px">Itens (tipo, produto/serviço' + (it.pedido ? ', vendedor' : '') + ' e valor)</div><div id="kpfLinhas">' + it.itens.map(l => linhaLn(l, !!it.pedido)).join('') + '</div>' + dlDesc(d) + (it.pedido ? datalistTerc('kpfDL', 'fornecedor') : '') + (travaValor ? '<div style="font-size:11px;color:var(--slate);margin-bottom:8px">Já há parcela baixada: dá para mudar tipo e descrição, mas não os valores.</div>' : '')
          : campo(pag ? 'Tipo de gasto' : 'Tipo de receita', selTipo('kpfETipo', pag ? 'gasto' : 'receita', it.tipo || '')) + (false ? campo('Descrição (produto ou serviço)', inp('kpfEDesc', it.desc || '', 'text', 'maxlength="100" list="kpfDLD" autocomplete="off"') + dlDesc(d)) : ''))
        + campo('Valor total (R$)', inp('kpfEValor', String(it.valor).replace('.', ','), 'text', 'inputmode="decimal"' + (travaValor ? ' disabled' : '')), travaValor ? (it.rec ? 'Em repetição: para mudar o valor de uma ocorrência use "Parcelas".' : (it.fatiado && !temPago) ? 'Esta compra foi dividida entre cartões: o valor e a fatura não mudam aqui. Use o botão Parcelas ou ⇄ Transferir.' : 'Já há parcela baixada: o valor e a fatura não podem mudar aqui. Desfaça a baixa antes.') : (it.parcelado ? 'Será dividido nas ' + it.n + ' parcelas.' : ''))
        + (cartao && !it.rec ? campo('Em qual fatura entra? (1º vencimento)', sel('kpfEFat', opcoesFatura(cartao, it.data).map((o, i) => o).filter(o => true), it.vencFat || ''), (temPago || it.fatiado) ? (temPago ? 'Já há parcela baixada: a fatura não pode mudar.' : 'Para mudar a fatura use ⇄ Transferir.') : 'Mude para jogar a compra em outra fatura. Hoje: ' + (mvAtual ? br(((it.parcelas || [])[0] || {}).venc) : '')) : '')
        + (!cartao && !it.rec && !it.parcelado ? campo('Vencimento', inp('kpfEVenc', ((it.parcelas || [])[0] || {}).venc || '', 'date' + (temPago ? '' : ''), temPago ? 'disabled' : '')) : '');
      const m = modal('Editar — ' + E(it[pag ? 'fornecedor' : 'cliente']), corpo, mm => {
        const quem = (val(mm, 'kpfEQuem') || '').trim(), data = val(mm, 'kpfEData'), v = num(val(mm, 'kpfEValor'));
        if (!quem || !data || (!travaValor && !(v > 0) && !(it.itens && it.itens.length))) { root.toast('Informe a data, o nome e um valor maior que zero.', 'err'); return false; }
        const dd = dadosAtual(), x = dd[tipo].find(y => y.id === id); if (!x) return false;
        x.data = data; x[pag ? 'fornecedor' : 'cliente'] = quem; if (x.taxaAuto) x.taxaEditada = true;
        if (x.pedido) { const np = (val(mm, 'kpfENum') || '').trim(); if (np) x.numero = np; else delete x.numero; }
        if (x.itens && x.itens.length) {
          const ln = lerLn(mm); if (ln.length !== x.itens.length) { root.toast('Não foi possível ler os itens. Feche e abra de novo.', 'err'); return false; }
          if (!travaValor) { if (ln.some(l => !(l.valor > 0))) { root.toast('Informe o valor de cada item.', 'err'); return false; } x.valor = num2(ln.reduce((a, l) => a + l.valor, 0)); }
          x.itens = x.itens.map((l, i) => Object.assign({}, l, { tipo: ln[i].tipo, desc: ln[i].desc, forn: x.pedido ? ln[i].forn : (l.forn || ''), valor: travaValor ? l.valor : ln[i].valor })); x.tipo = x.itens[0].tipo || ''; x.desc = x.itens[0].desc || '';
          x.itens.forEach(l => { if (l.forn) registrarTerceiro(l.forn, 'fornecedor'); });
        } else { x.tipo = (val(mm, 'kpfETipo') || '').trim(); if (pag && mm.querySelector('#kpfEDesc')) { const ds = (val(mm, 'kpfEDesc') || '').trim(); if (ds) x.desc = ds; else delete x.desc; } }
        if (pag) { const pq = (val(mm, 'kpfEPQ') || '').trim(); if (pq) { x.porQuem = pq; registrarPorQuem(pq); } else delete x.porQuem; }
        if (!travaValor) {
          if (!(x.itens && x.itens.length)) x.valor = v; const c = x.cartaoId ? dd.cartoes.find(k => k.id === x.cartaoId) : null;
          if (c) { const vf = val(mm, 'kpfEFat') || ''; if (vf) x.vencFat = vf; else delete x.vencFat; }
          else if (!x.parcelado) x.venc1 = val(mm, 'kpfEVenc') || '';
          x.parcelas = gerarParcelas(x, c);
        }
        registrarTerceiro(quem, pag ? 'fornecedor' : 'cliente'); gravarDados(ST.pf, dd); render(); root.toast('Alterado.', 'ok');
      }, 'Salvar', 560);
      const sf = m.querySelector('#kpfEFat'); if (sf) { sf.value = it.vencFat || ''; if (temPago || it.fatiado) sf.disabled = true; }
      if (it.itens && it.itens.length) { ligaLn(m, d, !!it.pedido); m.querySelectorAll('.lnX').forEach(b => { b.style.display = 'none'; }); if (travaValor) m.querySelectorAll('.lnV').forEach(i => { i.disabled = true; }); }
    },
    tituloVer(tipo, id) {
      const d = dadosAtual(), it = d[tipo].find(x => x.id === id); if (!it) return; const pag = tipo === 'pagar';
      const linhas = (it.parcelas || []).map(p => '<tr>' + td(it.rec ? (it.freq === 'semanal' ? br(p.venc) : rotMes(p.mes)) : p.n + '/' + (it.parcelado ? it.n : 1)) + td(br(p.venc) + (p.fatura ? ' <span style="color:var(--slate);font-size:11px">(fatura ' + p.fatura + ')</span>' : '')) + td(R$(p.valor), 1) + td(p.pago ? '<span style="color:var(--teal)">' + (pag ? 'paga' : 'recebida') + ' em ' + br(p.dataPago) + '</span>' : 'em aberto') + '<td style="' + TD + ';text-align:right">' + (p.pago ? '' : B('✏️ valor', "kcbmPf.parcelaValor('" + tipo + "','" + it.id + "'," + p.n + ")")) + '</td></tr>').join('');
      modal((pag ? 'Conta — ' : 'Receita — ') + E(it[pag ? 'fornecedor' : 'cliente']) + seloPorQuem(it), '<div style="font-size:12.5px;margin-bottom:8px">' + br(it.data) + ' · ' + R$(it.valor) + (it.rec ? (it.freq === 'anual' ? ' por ano' : it.freq === 'semanal' ? ' por semana' : ' por mês') : '') + ' · ' + E(it.tipo || '') + (it.rec ? ' · <b>recorrente</b> (' + (it.parcelas || []).length + ' mês(es) projetado(s))' : '') + '</div>' + (it.rec ? '<div style="margin-bottom:8px">' + B('⏹ Encerrar recorrência…', "kcbmPf.recEncerrar('" + tipo + "','" + it.id + "')") + '</div>' : '') + '<div style="max-height:360px;overflow:auto">' + tabela([{ t: it.rec ? (it.freq === 'semanal' ? 'Semana' : (it.freq === 'anual' ? 'Ano' : 'Mês')) : 'Parcela' }, { t: 'Vencimento' }, { t: 'Valor', r: 1 }, { t: 'Situação' }, { t: '' }], [linhas], '') + '</div><div style="font-size:11.5px;color:var(--slate);margin-top:8px">A baixa é feita na aba Extrato bancário (Baixar / classificar).</div>', null, null, 700);
    },
    parcelaValor(tipo, itemId, n) {
      const d = dadosAtual(), it = d[tipo].find(x => x.id === itemId); if (!it) return; const p = it.parcelas.find(q => q.n === n); if (!p) return;
      modal('Alterar valor — ' + (it.rec ? rotMes(p.mes) : 'parcela ' + n), campo('Novo valor (R$)', inp('kpfNovoV', String(p.valor).replace('.', ','), 'text', 'inputmode="decimal"')) + (it.rec || it.parcelas.length > 1 ? campo('Vale para…', sel('kpfEsc', [['frente', 'Este e os próximos (ainda em aberto)'], ['um', 'Só este']], it.rec ? 'frente' : 'um')) : ''), m => {
        const v = num(val(m, 'kpfNovoV')); if (!(v > 0)) { root.toast('Informe um valor maior que zero.', 'err'); return false; }
        const dd = dadosAtual(), it2 = dd[tipo].find(x => x.id === itemId); const k = alterarValorParcela(it2, n, v, val(m, 'kpfEsc') === 'frente'); gravarDados(ST.pf, dd); render(); root.toast(k + ' parcela(s) alterada(s).', 'ok'); K.tituloVer(tipo, itemId);
      });
    },
    recEncerrar(tipo, itemId) {
      const d = dadosAtual(), it = d[tipo].find(x => x.id === itemId); if (!it) return;
      modal('Encerrar recorrência', campo('Parar a partir de qual mês?', inp('kpfFimM', fechMes(), 'month'), 'As ocorrências em aberto desse mês em diante são retiradas. As já pagas/recebidas ficam.'), m => {
        const mes = val(m, 'kpfFimM'); if (!/^\d{4}-\d{2}$/.test(mes)) { root.toast('Escolha o mês.', 'err'); return false; }
        if (!confirm('Encerrar a recorrência a partir de ' + rotMes(mes) + '?')) return false;
        const dd = dadosAtual(), it2 = dd[tipo].find(x => x.id === itemId); const k = encerrarRecorrencia(it2, mes); gravarDados(ST.pf, dd); render(); root.toast('Recorrência encerrada (' + k + ' ocorrência(s) retirada(s)).', 'ok');
      });
    },
    excluirSo(tipo, id, n) {
      const m = document.getElementById('kpfModal'); if (m) m.remove();
      const dd = dadosAtual(), it = (dd[tipo] || []).find(x => x.id === id); if (!it) return; const p = (it.parcelas || []).find(q => q.n === n); if (!p) return;
      if (p.pago) { root.toast('Essa ocorrência já foi paga/recebida: o site não exclui o que já foi pago ou recebido. Desfaça a baixa antes.', 'err'); return; }
      it.puladas = (it.puladas || []).concat([it.freq === 'semanal' ? (p.dia || p.venc) : p.mes]);
      it.parcelas = it.parcelas.filter(q => q !== p); if (!it.parcelas.length) dd[tipo] = dd[tipo].filter(x => x.id !== id);
      gravarDados(ST.pf, dd); render(); root.toast('Só esta ocorrência foi excluída. As outras continuam.', 'ok');
    },
    excluirSeguintes(tipo, id, n) {
      const m = document.getElementById('kpfModal'); if (m) m.remove();
      const dd = dadosAtual(), it = (dd[tipo] || []).find(x => x.id === id); if (!it) return; const p = (it.parcelas || []).find(q => q.n === n); if (!p) return;
      const chave = q => it.freq === 'semanal' ? (q.dia || q.venc) : (q.mes || (q.venc || '').slice(0, 7)), k0 = chave(p), mes0 = (p.mes || (p.venc || '').slice(0, 7));
      if (p.pago) { root.toast('Essa ocorrência já foi paga/recebida: o site não exclui o que já foi pago ou recebido. Desfaça a baixa antes.', 'err'); return; }
      it.fim = mes0; it.parcelas = (it.parcelas || []).filter(q => q.pago || !(chave(q) >= k0));
      if (!it.parcelas.length) dd[tipo] = dd[tipo].filter(x => x.id !== id);
      gravarDados(ST.pf, dd); render(); root.toast('Esta e as seguintes foram excluídas. As anteriores e as que já foram pagas/recebidas continuam.', 'ok');
    },
    excluirTudo(tipo, id) { const m = document.getElementById('kpfModal'); if (m) m.remove(); K.tituloExcluir(tipo, id, null, true); },
    tituloExcluir(tipo, id, n, tudo) { const dd = dadosAtual(), it = dd[tipo].find(x => x.id === id); if (!it) return;
      if (it.rec && n != null && !tudo) { const p = (it.parcelas || []).find(q => q.n === n); if (p && p.pago) { root.toast('Essa ocorrência já foi paga/recebida: o site não exclui o que já foi pago ou recebido. Desfaça a baixa antes.', 'err'); return; } const qual = p ? (it.freq === 'semanal' ? br(p.venc) : rotMes(p.mes || (p.venc || '').slice(0, 7))) : '';
        modal('Excluir — ' + E(it[tipo === 'pagar' ? 'fornecedor' : 'cliente']), '<div style="font-size:13.5px;line-height:1.6;margin-bottom:12px">Este lançamento se repete (' + recRot(it) + '). O que você quer excluir?</div><div style="display:flex;flex-direction:column;gap:8px">' + B('Só esta (' + qual + ')', "kcbmPf.excluirSo('" + tipo + "','" + id + "'," + n + ")", 'bp') + B('Esta e todas as seguintes', "kcbmPf.excluirSeguintes('" + tipo + "','" + id + "'," + n + ")", 'bp') + B('Toda a recorrência (inclusive as anteriores)', "kcbmPf.excluirTudo('" + tipo + "','" + id + "')", 'bo') + '</div>', null, null, 460); return; } if (it.taxaAuto) { const cc = dd.cartoes.find(x => x.id === it.cartaoId); if (cc) cc.taxaIgnorar = (cc.taxaIgnorar || []).concat([it.taxaAuto + '|' + ((it.parcelas || [])[0] || {}).fatura]); } if ((it.parcelas || []).some(p => p.pago)) { root.toast('Já tem parcela paga/recebida. Por segurança o site NÃO exclui nem edita o que já foi pago ou recebido. Se precisar mexer, desfaça a baixa primeiro.', 'err'); return; } if (!confirm('Excluir este registro e todas as suas parcelas' + (it.rec ? ' (e a recorrência)' : '') + '?')) return; dd[tipo] = dd[tipo].filter(x => x.id !== id); dd.extrato.forEach(l => { l.baixa = (l.baixa || []).filter(b => b.itemId !== id); if (l.baixa && !l.baixa.length && !l.classe) l.baixa = null; }); gravarDados(ST.pf, dd); render(); },
    // ── cartões ──
    cartaoForm(id) {
      const d = dadosAtual(), c = id ? d.cartoes.find(x => x.id === id) : null, todas = BANDEIRAS.concat(lerBandeirasProprias().filter(b => BANDEIRAS.indexOf(b) < 0)), atualB = c ? c.bandeira : 'Mastercard';
      const m = modal(c ? 'Editar cartão' : 'Novo cartão de crédito', campo('Administrador do cartão (banco ou loja)', sel('kpfEmis', [['', '— escolha —']].concat(EMISSORES.map(x => [x[0], x[1]])), emissorDe(c)), 'O logo dele aparece no cartão.') + '<div id="kpfEmLogo" style="margin:-4px 0 8px"></div>' + campo('Nome do cartão', inp('kpfNomeC', c ? c.nome : '', 'text', 'maxlength="60" placeholder="Ex.: Nubank, Itaú Platinum"')) + campo('Imagem do cartão (opcional)', '<input type="hidden" id="kpfImg" value="' + E(c && c.imagem || '') + '"><div id="kpfImgPrev" style="margin-bottom:6px"></div><input type="file" id="kpfImgArq" accept="image/*" style="font-size:12px"> <button type="button" id="kpfImgTira" class="btn bo bsm">Remover</button>', 'Foto ou arte do cartão. Fica reduzida e guardada junto com o cartão.') + campo('Bandeira', sel('kpfBand', [['', 'Sem bandeira (cartão de loja)']].concat(todas.map(b => [b, b])).concat([['__outra', '➕ Outra bandeira (criar)…']]), (c && !c.bandeira) ? '' : (todas.indexOf(atualB) >= 0 ? atualB : 'Mastercard'))) + '<div id="kpfBandBox" style="display:none">' + campo('Nome da nova bandeira', inp('kpfBandN', '', 'text', 'maxlength="40"'), 'Fica salva na lista e aparece nos próximos cartões.') + '</div>' + campo('Cor do cartão', '<input type="hidden" id="kpfCor" value="' + E(c && c.cor || '') + '"><div id="kpfCores" style="display:grid;grid-template-columns:repeat(10,1fr);gap:6px">' + '<button type="button" data-cor="" title="Sem cor (branco)" style="height:26px;border-radius:6px;border:2px solid var(--border);background:var(--white);cursor:pointer;font-size:10px;color:var(--slate)">sem</button>' + CORES_CARTAO.map(x => '<button type="button" data-cor="' + x[1] + '" title="' + x[0] + '" style="height:26px;border-radius:6px;border:2px solid transparent;background:' + x[1] + ';cursor:pointer;color:' + (temaCartao(x[1]).fg) + ';font-size:13px;font-weight:700"></button>').join('') + '</div><div id="kpfCorNome" style="font-size:11px;color:var(--slate);margin-top:4px"></div>', 'Escolha uma das 30 cores. Em cores escuras a letra do cartão fica branca sozinha.') + campo('Limite (R$)', inp('kpfLim', c ? String(c.limite).replace('.', ',') : '', 'text', 'inputmode="decimal"')) + campo('Limite unificado com', sel('kpfLimCom', [['', 'Não — limite só deste cartão']].concat(d.cartoes.filter(x => (!c || x.id !== c.id) && !x.limiteCom).map(x => [x.id, x.nome])), c && c.limiteCom || ''), 'Se este cartão divide o limite com outro, escolha o cartão. O limite passa a valer uma vez só (o valor digitado acima é ignorado). Os vencimentos podem ser diferentes.') + campo('Taxa de uso (só quando usa)', '<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="kpfTUso"' + (c && c.taxaUso ? ' checked' : '') + '> Este cartão cobra uma taxa nos meses em que é usado</label>' + inp('kpfTUsoV', c && c.taxaUsoValor ? String(c.taxaUsoValor).replace('.', ',') : '', 'text', 'inputmode="decimal" placeholder="Valor da taxa (R$)"'), 'Em toda fatura com compras entra, sozinho, o lançamento "Taxa de Utilização de Cartão de Crédito".') + campo('Anuidade / mensalidade (quando NÃO usa)', '<label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="kpfAnu"' + (c && c.anuidade ? ' checked' : '') + '> Este cartão cobra anuidade nos meses sem uso</label>' + inp('kpfAnuV', c && c.anuidadeValor ? String(c.anuidadeValor).replace('.', ',') : '', 'text', 'inputmode="decimal" placeholder="Valor da anuidade (R$)"'), 'Em toda fatura SEM compras entra, sozinho, o lançamento "Anuidade de Cartão de Crédito", para você lembrar que vai cobrar. Pode marcar uma das duas, as duas ou nenhuma.') + campo('Vencimento da fatura', '<label style="display:flex;gap:8px;align-items:center;font-size:13px;cursor:pointer"><input type="checkbox" id="kpfMesmo"' + (c && c.mesmoDia ? ' checked' : '') + '> Cartão de loja SEM fechamento: cada compra vence no mesmo dia, no mês seguinte</label>', 'Ex.: compra dia 20/11 em 3x vence 20/12, 20/01 e 20/02. Não tem dia de fechamento nem de vencimento.') + '<div id="kpfFechBox">' + campo('Dia de fechamento da fatura', inp('kpfFech', c ? c.fechamento : '25', 'number', 'min="1" max="31"')) + campo('Dia de vencimento da fatura', inp('kpfVencC', c ? c.vencimento : '5', 'number', 'min="1" max="31"'), 'Compra feita até o dia do fechamento entra na fatura que fecha no mês; depois, na seguinte.') + '</div>',
        m2 => { const nome = (val(m2, 'kpfNomeC') || '').trim(), f = Math.floor(num(val(m2, 'kpfFech'))), v = Math.floor(num(val(m2, 'kpfVencC'))); let band = val(m2, 'kpfBand'); if (band === '__outra') { band = (val(m2, 'kpfBandN') || '').trim(); if (!band) { root.toast('Digite o nome da nova bandeira.', 'err'); return false; } const bp = lerBandeirasProprias(); if (BANDEIRAS.indexOf(band) < 0 && bp.indexOf(band) < 0) gravarChave('kcbm_pf_bandeiras', bp.concat([band])); }
          if (!nome) { root.toast('Informe o nome do cartão.', 'err'); return false; } if ((val(m2, 'kpfFech') && !(f >= 1 && f <= 31)) || (val(m2, 'kpfVencC') && !(v >= 1 && v <= 31))) { root.toast('Fechamento e vencimento são dias de 1 a 31 (ou deixe em branco para preencher depois).', 'err'); return false; } const dd = dadosAtual(); const novo = { id: c ? c.id : uid(), nome, bandeira: band, cor: val(m2, 'kpfCor') || '', limite: num(val(m2, 'kpfLim')), limiteCom: val(m2, 'kpfLimCom') || '', mesmoDia: chk(m2, 'kpfMesmo'), fechamento: (f >= 1 && !chk(m2, 'kpfMesmo')) ? f : 0, vencimento: (v >= 1 && !chk(m2, 'kpfMesmo')) ? v : 0, emissor: val(m2, 'kpfEmis') || '', imagem: val(m2, 'kpfImg') || '', taxaUso: chk(m2, 'kpfTUso') && num(val(m2, 'kpfTUsoV')) > 0, taxaUsoValor: num(val(m2, 'kpfTUsoV')) || 0, anuidade: chk(m2, 'kpfAnu') && num(val(m2, 'kpfAnuV')) > 0, anuidadeValor: num(val(m2, 'kpfAnuV')) || 0, taxaIgnorar: (c && c.taxaIgnorar) || [] }; dd.cartoes = c ? dd.cartoes.map(x => x.id === c.id ? novo : x) : dd.cartoes.concat([novo]); if (!c) ST.cartaoSel = novo.id; let refeitas = 0; if (c && (+c.fechamento !== +novo.fechamento || +c.vencimento !== +novo.vencimento || !!c.mesmoDia !== !!novo.mesmoDia)) refeitas = refazerFaturasDoCartao(dd, novo); gravarDados(ST.pf, dd); render(); if (refeitas) root.toast(refeitas + ' parcela(s) em aberto passaram para o vencimento novo do cartão.', 'ok'); });
      const mesmoAt = () => { m.querySelector('#kpfFechBox').style.display = chk(m, 'kpfMesmo') ? 'none' : ''; }; m.querySelector('#kpfMesmo').onchange = mesmoAt; mesmoAt();
      const at = () => { m.querySelector('#kpfBandBox').style.display = val(m, 'kpfBand') === '__outra' ? '' : 'none'; }; m.querySelector('#kpfBand').onchange = at; at();
      const prev = () => { const v = val(m, 'kpfImg') || imagemDe(c); m.querySelector('#kpfImgPrev').innerHTML = v ? '<img src="' + v + '" style="width:150px;border-radius:8px;display:block">' : ''; }; prev();
      m.querySelector('#kpfImgTira').onclick = () => { m.querySelector('#kpfImg').value = ''; m.querySelector('#kpfImgArq').value = ''; prev(); };
      m.querySelector('#kpfImgArq').onchange = ev => { const f = ev.target.files && ev.target.files[0]; if (!f) return; const url = URL.createObjectURL(f), im = new Image(); im.onload = () => { const W = 900, k = Math.min(1, W / im.width), cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); let out = cv.toDataURL('image/webp', 0.92); if (out.indexOf('image/webp') < 0) out = cv.toDataURL('image/jpeg', 0.92); URL.revokeObjectURL(url); m.querySelector('#kpfImg').value = out; prev(); }; im.onerror = () => root.toast('Não consegui ler essa imagem.', 'err'); im.src = url; };
      const em = () => { const v = val(m, 'kpfEmis'), x = EMISSORES.find(y => y[0] === v); m.querySelector('#kpfEmLogo').innerHTML = v ? emissorLogo(v, 40) : ''; const nm = m.querySelector('#kpfNomeC'); if (x && v !== 'outro' && (!nm.value.trim() || nm.dataset.auto === '1')) { nm.value = 'Cartão ' + x[1]; nm.dataset.auto = '1'; } };
      m.querySelector('#kpfNomeC').addEventListener('input', e => { e.target.dataset.auto = '0'; }); m.querySelector('#kpfEmis').onchange = em; m.querySelector('#kpfEmLogo').innerHTML = val(m, 'kpfEmis') ? emissorLogo(val(m, 'kpfEmis'), 40) : '';
      const marcarCor = () => { const v = val(m, 'kpfCor') || ''; m.querySelectorAll('#kpfCores button').forEach(b => { const on = (b.dataset.cor || '') === v; b.style.borderColor = on ? '#111827' : (b.dataset.cor ? 'transparent' : 'var(--border)'); b.style.boxShadow = on ? '0 0 0 2px #fff inset' : ''; b.textContent = on && b.dataset.cor ? '✓' : ''; }); const nm = CORES_CARTAO.find(x => x[1] === v); m.querySelector('#kpfCorNome').textContent = nm ? 'Cor escolhida: ' + nm[0] : 'Sem cor (branco)'; };
      m.querySelectorAll('#kpfCores button').forEach(b => { b.onclick = () => { m.querySelector('#kpfCor').value = b.dataset.cor || ''; marcarCor(); }; }); marcarCor();
    },
    refazerFaturas(cartaoId) { const dd = dadosAtual(), c = (dd.cartoes || []).find(x => x.id === cartaoId); if (!c) return; const k = refazerFaturasDoCartao(dd, c); if (k) { gravarDados(ST.pf, dd); render(); } root.toast(k ? k + ' parcela(s) em aberto passaram para o vencimento do cartão.' : 'Nada a ajustar: as faturas em aberto já seguem o vencimento do cartão.', 'ok'); },
    // Transferir um lançamento da fatura de um cartão para a de outro: só esta fatura, ou desta em diante (definitivo). Para voltar, repete-se escolhendo o cartão de origem.
    repasseForm(itemId, n) {
      const d = dadosAtual(), it = (d.pagar || []).find(x => x.id === itemId), p = it && (it.parcelas || []).find(q => q.n === n); if (!it || !p) return;
      const bl = bloqueioRepasse(it, p); if (bl) { root.toast(bl, 'err'); return; }
      const pes = lerLista().find(x => x.id === ST.pf) || { nome: 'Esta pessoa' }, outros = lerLista().filter(x => x.id !== ST.pf);
      if (!outros.length) { root.toast('Cadastre outra pessoa física para poder repassar.', 'err'); return; }
      const temProx = (it.parcelas || []).some(q => !q.pago && !q.repasse && String(q.venc) > String(p.venc));
      const corpo = '<div style="font-size:13px;line-height:1.55;margin-bottom:10px"><b>' + E(it.fornecedor) + '</b> · <b>' + R$(p.valor) + '</b>' + (it.rec ? ' · ↻ ' + recRot(it) : (it.parcelado ? ' · parcela ' + p.n + '/' + it.n : '')) + '<br>Vence em <b>' + br(p.venc) + '</b>' + (it.forma === 'cartao' ? ' (fatura de ' + rotMes(p.fatura) + ')' : '') + '. Hoje quem paga é <b>' + E(pes.nome) + '</b>.</div>'
        + campo('Quem vai pagar?', sel('kpfRpPessoa', outros.map(x => [x.id, x.nome]), outros[0].id))
        + campo('Vale para…', sel('kpfRpModo', [['so', 'Só esta cobrança']].concat(temProx ? [['frente', 'Esta e as seguintes em aberto']] : []), 'so'))
        + '<div id="kpfRpQtdBox" style="display:none">' + campo('Quantas cobranças no total? (vazio = todas as já previstas)', inp('kpfRpQtd', '', 'text', 'inputmode="numeric"')) + '</div>'
        + '<div id="kpfRpPrev" style="font-size:12.5px;line-height:1.55;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:rgba(127,127,127,.08)"></div>'
        + '<div style="font-size:11.5px;color:var(--slate);margin-top:8px">' + (it.forma === 'cartao' ? 'A fatura de ' + E(pes.nome) + ' fica menor (entra uma linha de crédito igual ao valor)' : 'Em ' + E(pes.nome) + ' entra uma linha de crédito igual ao valor') + ', e na pessoa escolhida nasce uma conta a pagar com o mesmo valor e vencimento. O que já foi pago nunca muda. Para voltar, use o botão ↩ na linha do repasse.</div>';
      const m = modal('Quem paga é outra pessoa', corpo, mm => {
        const destId = val(mm, 'kpfRpPessoa'), dest = lerLista().find(x => x.id === destId); if (!dest) return false;
        const dO = dadosAtual(), pl = planoRepasse(dO, itemId, n, val(mm, 'kpfRpModo') || 'so', val(mm, 'kpfRpQtd'));
        if (pl.erro) { root.toast(pl.erro, 'err'); return false; }
        if (pl.alvo.length > 1 && !confirm('Repassar ' + pl.alvo.length + ' cobranças de "' + (it.fornecedor || '') + '" (' + R$(pl.total) + ') para ' + dest.nome + '?\n\nO que já foi pago não muda. Dá para desfazer depois.')) return false;
        const dD = lerDados(destId); aplicarRepasse(dO, dD, pl, pes.id ? { id: ST.pf, nome: pes.nome } : { id: ST.pf, nome: pes.nome }, dest);
        gravarDados(ST.pf, dO); gravarDados(destId, dD); render(); root.toast('Repassado para ' + dest.nome + ': ' + R$(pl.total) + (pl.alvo.length > 1 ? ' em ' + pl.alvo.length + ' cobranças' : '') + '.', 'ok');
      }, 'Repassar', 520);
      const prev = m.querySelector('#kpfRpPrev'), box = m.querySelector('#kpfRpQtdBox');
      const atual = () => { const modo = val(m, 'kpfRpModo') || 'so'; box.style.display = modo === 'frente' ? '' : 'none'; const pl = planoRepasse(d, itemId, n, modo, val(m, 'kpfRpQtd')), dn = (lerLista().find(x => x.id === val(m, 'kpfRpPessoa')) || {}).nome || ''; prev.innerHTML = pl.erro ? '<span style="color:#b45309">' + E(pl.erro) + '</span>' : 'Vão para <b>' + E(dn) + '</b>: <b>' + pl.alvo.length + '</b> cobrança(s), total <b>' + R$(pl.total) + '</b> (de ' + br(pl.alvo[0].venc) + (pl.alvo.length > 1 ? ' até ' + br(pl.alvo[pl.alvo.length - 1].venc) : '') + ').'; };
      ['kpfRpPessoa', 'kpfRpModo', 'kpfRpQtd'].forEach(id => { const e = m.querySelector('#' + id); if (e) { e.addEventListener('change', atual); e.addEventListener('input', atual); } }); atual();
    },
    repasseDesfazer(rid) {
      const d = dadosAtual(), it = (d.pagar || []).find(x => x.repasse && x.repasse.id === rid); if (!it) { root.toast('Repasse não encontrado.', 'err'); return; }
      const cred = it.repasse.lado === 'credito', outroId = cred ? it.repasse.para : it.repasse.de; if (!outroId) { root.toast('Não achei a outra pessoa deste repasse.', 'err'); return; }
      if (!confirm('Desfazer este repasse? A cobrança volta a ser só de quem a tinha, e a conta a pagar criada na outra pessoa é apagada (se ainda não foi paga).')) return;
      const o = lerDados(outroId), dO = cred ? d : o, dD = cred ? o : d, er = desfazerRepasse(dO, dD, rid);
      if (er) { root.toast(er, 'err'); return; }
      gravarDados(ST.pf, d); gravarDados(outroId, o); render(); root.toast('Repasse desfeito.', 'ok');
    },
    transferirForm(itemId, n) {
      const d = dadosAtual(), it = (d.pagar || []).find(x => x.id === itemId), p = it && (it.parcelas || []).find(q => q.n === n); if (!it || !p) return;
      const bl = bloqueioTransf(it, p); if (bl) { root.toast(bl, 'err'); return; }
      const orig = (d.cartoes || []).find(c => c.id === it.cartaoId), outros = (d.cartoes || []).filter(c => c.id !== it.cartaoId);
      if (!orig || !outros.length) { root.toast('Cadastre outro cartão na aba Cartões de crédito para poder transferir.', 'err'); return; }
      const temProx = !!it.rec || (it.parcelas || []).some(q => !q.pago && +q.n > +p.n);
      const qual = it.rec ? (it.freq === 'semanal' ? br(p.venc) : rotMes(p.mes || String(p.venc || '').slice(0, 7))) : (it.parcelado ? 'parcela ' + p.n + '/' + it.n : 'esta compra');
      const volta = it.transf && outros.find(c => c.id === it.transf.deId);
      const corpo = '<div style="font-size:13px;line-height:1.55;margin-bottom:10px"><b>' + E(it.fornecedor) + '</b>' + seloPorQuem(it) + ' · <b>' + R$(p.valor) + '</b>' + (it.rec ? ' · ↻ ' + recRot(it) : (it.parcelado ? ' · parcela ' + p.n + '/' + it.n : '')) + '<br>Hoje está na fatura de <b>' + rotMes(p.fatura) + '</b> (vence ' + br(p.venc) + ') do cartão <b>' + E(orig.nome) + '</b>.' + (it.transf ? '<br><span style="color:var(--slate);font-size:12px">⇄ Já foi transferida do cartão ' + E(it.transf.de) + (it.transf.em ? ' em ' + br(it.transf.em) : '') + '.</span>' : '') + '</div>'
        + campo('Para qual cartão?', sel('kpfTrCartao', outros.map(c => [c.id, c.nome + (c.bandeira ? ' — ' + c.bandeira : '')]), volta ? volta.id : outros[0].id))
        + campo('Em qual fatura entra? (vencimento)', '<div id="kpfTrFatBox"></div>', 'Mostra o que a fatura já tem. Fatura já paga não pode receber.')
        + campo('Vale para…', sel('kpfTrModo', [['so', 'Só esta (' + qual + ') — as outras ficam como estão']].concat(temProx ? [['frente', it.rec ? 'Esta e todas as seguintes — passa a ser neste cartão (definitivo)' : 'Esta e as parcelas seguintes em aberto']] : []), 'so'))
        + '<div id="kpfTrPrev" style="font-size:12.5px;line-height:1.55;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:rgba(127,127,127,.08)"></div>'
        + '<div style="font-size:11.5px;color:var(--slate);margin-top:8px">O que já foi pago nunca muda. Para voltar depois, abra a cobrança no outro cartão, clique em ⇄ e escolha este cartão a partir do mês que quiser.</div>';
      const m = modal('Transferir para outro cartão', corpo, mm => {
        const dd = dadosAtual(), pl = planoTransferencia(dd, itemId, n, val(mm, 'kpfTrCartao'), val(mm, 'kpfTrFat') || '', val(mm, 'kpfTrModo') || 'so');
        if (pl.erro) { root.toast(pl.erro, 'err'); return false; }
        if (pl.alvo.length > 1 && !confirm('Passar ' + pl.alvo.length + ' lançamentos de "' + (pl.it.fornecedor || '') + '" para o cartão ' + pl.dest.nome + ', a partir de ' + qual + '?\n\nO que já foi pago não muda. Para voltar, é só repetir a transferência escolhendo o cartão ' + pl.orig.nome + '.')) return false;
        const a0 = pl.alvo[0]; aplicarTransferencia(dd, pl); sincronizarTaxasCartao(dd); gravarDados(ST.pf, dd); render();
        root.toast('Transferido para ' + pl.dest.nome + ': fatura de ' + rotMes(a0.fatura) + ' (vence ' + br(a0.venc) + ')' + (pl.alvo.length > 1 ? ' — ' + pl.alvo.length + ' lançamentos' : '') + '.', 'ok');
      }, 'Transferir', 560);
      const fatBox = m.querySelector('#kpfTrFatBox'), prevBox = m.querySelector('#kpfTrPrev');
      const atualizaPrev = () => {
        const pl = planoTransferencia(d, itemId, n, val(m, 'kpfTrCartao'), val(m, 'kpfTrFat') || '', val(m, 'kpfTrModo') || 'so');
        if (pl.erro) { prevBox.innerHTML = '<span style="color:#b45309">' + E(pl.erro) + '</span>'; return; }
        const a0 = pl.alvo[0], aN = pl.alvo[pl.alvo.length - 1], k = pl.alvo.length;
        prevBox.innerHTML = 'Vai para o cartão <b>' + E(pl.dest.nome) + '</b>, na fatura de <b>' + rotMes(a0.fatura) + '</b> (vence <b>' + br(a0.venc) + '</b>)' + '.' + (k > 1 ? (it.rec ? '<br>As próximas cobranças também passam para este cartão (' + (k - 1) + ' já previstas, até ' + br(aN.venc) + '); as futuras entram nele sozinhas.' : '<br>As outras ' + (k - 1) + ' parcelas seguem no mesmo cartão, mês a mês, até ' + br(aN.venc) + '.') : (it.rec && pl.modo === 'frente' ? '<br>As futuras entram nele sozinhas.' : ''));
      };
      const montaFat = () => {
        const dest = outros.find(c => c.id === val(m, 'kpfTrCartao')); if (!dest) { fatBox.innerHTML = ''; prevBox.innerHTML = ''; return; }
        if (!cartaoPronto(dest)) { fatBox.innerHTML = '<div style="font-size:12px;color:#b45309">Este cartão ainda não tem fechamento e vencimento. Clique no lápis do cartão e preencha.</div>'; atualizaPrev(); return; }
        const ops = opcoesDestino(d, it, p, dest), mNat = naturalNoCartao(it, p, dest).venc.slice(0, 7), ok = ops.find(o => !o.off && (o.v === '' || o.v >= mNat));
        fatBox.innerHTML = '<select id="kpfTrFat" style="' + IN + '">' + ops.map(o => '<option value="' + E(o.v) + '"' + (o.off ? ' disabled' : '') + '>' + E(o.t) + '</option>').join('') + '</select>';
        const sf = fatBox.querySelector('#kpfTrFat'); if (ok) sf.value = ok.v; sf.onchange = atualizaPrev; atualizaPrev();
      };
      m.querySelector('#kpfTrCartao').onchange = montaFat; m.querySelector('#kpfTrModo').onchange = atualizaPrev; montaFat();
    },
    faturaBaixa(cartaoId, fatura) {
      const d = dadosAtual(), c = (d.cartoes || []).find(x => x.id === cartaoId), bancos = d.bancos || [], padrao = bancos.some(b => b.id === ST.ultBancoBaixa) ? ST.ultBancoBaixa : (bancos.length === 1 ? bancos[0].id : '');
      let tot = 0; (d.pagar || []).forEach(it => { if (it.forma !== 'cartao' || it.cartaoId !== cartaoId) return; (it.parcelas || []).forEach(p => { if (p.fatura === fatura && !p.pago) tot += cents(p.valor); }); });
      if (!tot) { root.toast('Essa fatura não tem nada em aberto.', 'err'); return; }
      const nomeC = c ? c.nome : 'Cartão', hist = 'Pagamento fatura ' + nomeC + ' ' + rotMes(fatura);
      const corpo = '<div style="font-size:13px;margin-bottom:8px"><b>' + E(nomeC) + '</b> — fatura de ' + rotMes(fatura) + ' — <b>' + R$(tot / 100) + '</b></div>'
        + campo('Data do pagamento da fatura', inp('kpfBxData', hoje(), 'date'))
        + campo('Valor pago (real)', inp('kpfBxReal', String((tot / 100).toFixed(2)).replace('.', ','), 'text', 'inputmode="decimal"'), 'Se pagou um valor diferente do da fatura (juros, encargos, compra que faltou lançar), digite o valor real: a diferença entra como uma linha de "Ajuste de fatura" dentro desta mesma fatura, já paga junto. Dá para desfazer a baixa e o ajuste some.')
        + campo('Fonte pagadora (de onde saiu o dinheiro)', sel('kpfBxBanco', [['', 'Dinheiro / outro (só marcar como paga)']].concat(bancos.map(b => [b.id, 'Banco: ' + b.nome])), padrao), 'Escolhendo um banco, eu lanço a saída no extrato dele com o histórico "' + E(hist) + '". Isso entra no saldo do banco e na conciliação.');
      modal('Dar baixa — fatura do cartão', corpo, mm => {
        const v = val(mm, 'kpfBxData'), bid = val(mm, 'kpfBxBanco'); if (!/^\d{4}-\d{2}-\d{2}$/.test(v || '')) { root.toast('Informe a data.', 'err'); return false; }
        const dd = dadosAtual(), baixa = []; let soma = 0, n = 0; const ps = [];
        (dd.pagar || []).forEach(it => { if (it.forma !== 'cartao' || it.cartaoId !== cartaoId) return; (it.parcelas || []).forEach(p => { if (p.fatura === fatura && !p.pago) { p.pago = true; p.dataPago = v; p.baixaFatura = true; ps.push(p); baixa.push({ tipo: 'pagar', itemId: it.id, n: p.n }); soma += cents(p.valor); n++; } }); });
        if (!n) { root.toast('Essa fatura não tem nada em aberto.', 'err'); return; }
        // 31/12/2026: se o valor pago é diferente do da fatura, a diferença vira uma linha de AJUSTE dentro da própria fatura (já paga junto), assim a fatura fica igual ao que saiu do banco.
        { const real = cents(num(val(mm, 'kpfBxReal')) || soma / 100), dif = real - soma; if (real > 0 && dif && ps.length) {
          const aj = { id: uid(), data: v, fornecedor: 'Ajuste de fatura (valor pago)', tipo: 'Ajuste', valor: dif / 100, parcelado: false, n: 1, forma: 'cartao', cartaoId, ajuste: true, ajustePagto: true, parcelas: [{ n: 1, fatura, venc: ps[0].venc, valor: dif / 100, pago: true, dataPago: v, baixaFatura: true }] };
          dd.pagar.push(aj); baixa.push({ tipo: 'pagar', itemId: aj.id, n: 1 }); ps.push(aj.parcelas[0]); soma = real; } }
        const bk = bid && (dd.banco || dd.bancos || []).find(b => b.id === bid);
        if (bk) { ST.ultBancoBaixa = bid; const l = { id: uid(), criado: Date.now(), data: v, banco: bk.nome, bancoId: bk.id, hist, valor: -soma / 100, baixa, classe: null, porBaixa: true }; dd.extrato = dd.extrato || []; dd.extrato.push(l); ps.forEach(p => { p.extratoId = l.id; }); }
        gravarDados(ST.pf, dd); render(); root.toast(bk ? 'Fatura paga e lançada no extrato de ' + bk.nome + '.' : 'Fatura paga em ' + v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4) + '.', 'ok');
      }, 'Confirmar', 480);
    },
    faturaDesfazBaixa(cartaoId, fatura) {
      if (!confirm('Desfazer a baixa desta fatura? As parcelas pagas por aqui voltam para "em aberto" (e a saída lançada no extrato, se houver, é removida).')) return;
      const d0 = dadosAtual(), ids = {}; (d0.pagar || []).forEach(it => { if (it.forma !== 'cartao' || it.cartaoId !== cartaoId) return; (it.parcelas || []).forEach(p => { if (p.fatura === fatura && p.pago && p.baixaFatura && p.extratoId) ids[p.extratoId] = 1; }); });
      Object.keys(ids).forEach(id => { const l0 = (dadosAtual().extrato || []).find(x => x.id === id); if (l0 && l0.porBaixa) K.extratoDesfazer(id, true); });
      const dd = dadosAtual(); let n = 0;
      dd.pagar = (dd.pagar || []).filter(it => !(it.ajustePagto && it.cartaoId === cartaoId && (it.parcelas || [])[0] && it.parcelas[0].fatura === fatura));   // o ajuste criado na baixa some junto
      (dd.pagar || []).forEach(it => { if (it.forma !== 'cartao' || it.cartaoId !== cartaoId) return; (it.parcelas || []).forEach(p => { if (p.fatura === fatura && p.baixaFatura && (p.pago || Object.keys(ids).length)) { p.pago = false; p.dataPago = null; delete p.baixaFatura; delete p.extratoId; delete p.difBaixa; n++; } }); });
      if (!n) { root.toast('Não há baixa feita por aqui para desfazer (pagamentos vindos do extrato se desfazem no extrato).', 'err'); return; }
      gravarDados(ST.pf, dd); render();
    },
    filtrar(inp) { const t = inp.closest('table'); if (!t) return; const sg = t.getAttribute('data-sig'); (FILTROS[sg] = FILTROS[sg] || {})[inp.getAttribute('data-i')] = inp.value; aplicarFiltroTabela(t); },
    scr(c) { ST.scr[c.id] = c.scrollLeft; },
    faturaAbrir(cid, f) { const k = 'f|' + cid + '|' + f; ST.movAberto[k] = !ST.movAberto[k]; render(); },
    arrastarIni(ev, tipo, id) { ST.drag = { tipo, id }; try { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', id); } catch (x) {} const e = ev.currentTarget; setTimeout(() => { if (e) e.style.opacity = '.45'; }, 0); },
    arrastarFim(ev) { ev.currentTarget.style.opacity = ''; document.querySelectorAll('.kpfAlvo').forEach(x => { x.style.outline = ''; x.classList.remove('kpfAlvo'); }); },
    arrastarSobre(ev, tipo) { if (!ST.drag || ST.drag.tipo !== tipo) return; ev.preventDefault(); const e = ev.currentTarget; if (!e.classList.contains('kpfAlvo')) { document.querySelectorAll('.kpfAlvo').forEach(x => { x.style.outline = ''; x.classList.remove('kpfAlvo'); }); e.classList.add('kpfAlvo'); e.style.outline = '3px dashed var(--teal)'; } },
    soltar(ev, tipo, alvoId) {
      ev.preventDefault(); const dr = ST.drag; ST.drag = null; if (!dr || dr.tipo !== tipo || dr.id === alvoId) return;
      const dd = dadosAtual(), arr = tipo === 'cartao' ? dd.cartoes : dd.bancos; if (!arr) return; const i = arr.findIndex(x => x.id === dr.id), j = arr.findIndex(x => x.id === alvoId); if (i < 0 || j < 0) return;
      const [x] = arr.splice(i, 1); arr.splice(j, 0, x); gravarDados(ST.pf, dd); render();
    },
    rolar(id, dir) { const c = document.getElementById(id); if (c) c.scrollBy({ left: dir * 300, behavior: 'smooth' }); },
    dreAbrir(k) { ST.dreAberto[k] = !ST.dreAberto[k]; render(); },
    dreModo(m) { ST.dreModo = m; render(); },
    contratoForm(tipo) {
      if (tipo === 'parcelamento') { K.contratoFormParc(); return; }
      const d = dadosAtual(), cfg = CONTRATO[tipo], emp = tipo === 'emprestimo';
      const bancosOpts = [['', '— não informar —']].concat((d.bancos || []).map(b => [b.id, b.nome]));
      const corpo = campo(emp ? 'De quem peguei emprestado' : (tipo === 'financiamento' ? 'Credor / instituição' : 'Credor / descrição'), inp('kpfCtCred', '', 'text', 'maxlength="100" list="kpfDLC" autocomplete="off"') + (emp ? datalistCred('kpfDLC', d) : datalistTerc('kpfDLC', 'fornecedor')), emp ? 'Escolha um dos seus cartões de crédito ou contas correntes (as parcelas vão para a fatura do cartão), ou digite o nome de quem emprestou.' : 'Comece a digitar para puxar do cadastro; se for novo, ele entra no cadastro sozinho.')
        + (tipo !== 'emprestimo' ? campo('Descrição (opcional)', inp('kpfCtDesc', '', 'text', 'maxlength="100" placeholder="Ex.: Honda Civic, apartamento…"')) : '')
        + (emp ? campo('Valor recebido (R$)', inp('kpfCtPrinc', '', 'text', 'inputmode="decimal"'), 'O dinheiro que entrou na sua conta.') + campo('Dia em que entra na conta corrente', inp('kpfCtEntrada', hoje(), 'date')) + campo('Onde entra (conta corrente)', sel('kpfCtBanco', bancosOpts, '')) + campo('Tipo de receita', selTipo('kpfCtTipoRec', 'receita', ''), 'Como o valor recebido aparece nas suas receitas.') : '')
        + campo(emp ? 'Total a pagar (R$)' : 'Valor total (R$)', inp('kpfCtTotal', '', 'text', 'inputmode="decimal"'), emp ? 'Com juros: é o valor somado de todas as parcelas.' : 'É dividido igualmente nas parcelas.')
        + campo(tipo === 'financiamento' ? 'Tipo do financiamento (tipo de gasto)' : 'Tipo de gasto das parcelas', selTipo('kpfCtTipoGasto', 'gasto', ''), tipo === 'financiamento' ? 'Escolha um tipo de gasto cadastrado, por exemplo "Financiamento de carro".' : 'Se deixar em branco, usa "' + (emp ? 'Empréstimo' : 'Parcelamento') + '".')
        + campo('Quantas parcelas', inp('kpfCtN', '12', 'number', 'min="1" max="480"'))
        + campo('Vencimento da 1ª parcela', inp('kpfCtV1', '', 'date'), 'As demais vencem nos meses seguintes, no mesmo dia.')
        + '<div id="kpfFormaBox">' + campo('Forma de pagamento', sel('kpfCtForma', FORMAS_PAG, 'Boleto')) + '</div>';
      const mo = modal('Adicionar ' + cfg.un, corpo, mm => {
        const credor = (val(mm, 'kpfCtCred') || '').trim(), total = num(val(mm, 'kpfCtTotal')), n = Math.floor(num(val(mm, 'kpfCtN'))), v1 = val(mm, 'kpfCtV1'), principal = emp ? num(val(mm, 'kpfCtPrinc')) : 0, entrada = emp ? val(mm, 'kpfCtEntrada') : '';
        if (!credor || !(total > 0) || !(n >= 1) || !v1) { root.toast('Informe ' + (emp ? 'de quem pegou, o total a pagar, ' : 'o credor, o valor total, ') + 'quantas parcelas e o vencimento da 1ª.', 'err'); return false; }
        if (emp && (!(principal > 0) || !entrada)) { root.toast('Informe o valor recebido e o dia em que ele entra na conta.', 'err'); return false; }
        const tipoRec = emp ? (val(mm, 'kpfCtTipoRec') || '').trim() : '', tipoGasto = (val(mm, 'kpfCtTipoGasto') || '').trim() || (emp ? 'Empréstimo' : 'Parcelamento'), formaTxt = val(mm, 'kpfCtForma') || 'Boleto';
        if (tipo === 'financiamento' && !(val(mm, 'kpfCtTipoGasto') || '').trim()) { root.toast('Escolha o tipo do financiamento (tipo de gasto).', 'err'); return false; }
        const dd = dadosAtual(); dd.contratos = dd.contratos || []; const cid = uid();
        const cartaoCt = emp ? ((dd.cartoes || []).find(c => norm(c.nome) === norm(credor)) || null) : null, base = { parcelado: n > 1, n, cartaoId: cartaoCt ? cartaoCt.id : null, forma: cartaoCt ? 'cartao' : (formaTxt === 'Carnê' ? 'carne' : 'avista'), contratoId: cid, contratoTipo: tipo };
        const pagar = Object.assign({ id: uid(), data: emp ? entrada : v1, fornecedor: credor, tipo: tipoGasto, valor: total, venc1: v1 }, base); if (cartaoCt) pagar.vencFat = v1.slice(0, 7); pagar.parcelas = gerarParcelas(pagar, cartaoCt);
        const c = { id: cid, tipo, credor, desc: (val(mm, 'kpfCtDesc') || '').trim(), total, n, venc1: v1, tipoGasto, formaTxt: cartaoCt ? 'Cartão ' + cartaoCt.nome : formaTxt, cartaoId: cartaoCt ? cartaoCt.id : null, principal, dataEntrada: entrada, bancoId: emp ? (val(mm, 'kpfCtBanco') || '') : '', tipoReceita: tipoRec, pagarId: pagar.id, criado: Date.now() };
        dd.pagar.push(pagar);
        if (emp) { const rec = { id: uid(), data: entrada, cliente: credor, tipo: tipoRec, valor: principal, parcelado: false, n: 1, cartaoId: null, forma: 'avista', venc1: entrada, contratoId: cid, contratoTipo: tipo }; rec.parcelas = gerarParcelas(rec, null); dd.receber.push(rec); c.receberId = rec.id; }
        dd.contratos.push(c); registrarTerceiro(credor, 'ambos'); gravarDados(ST.pf, dd); render(); root.toast(cfg.un.charAt(0).toUpperCase() + cfg.un.slice(1) + ' criado: ' + n + ' parcela(s) em contas a pagar' + (emp ? ' e o valor recebido em contas a receber' : '') + '.', 'ok');
      }, 'Salvar', 620); K.ligaCred(mo, 'kpfCtCred', emp);
    },
    ligaCred(m, id, on) { if (!on || !m) return; const d = dadosAtual(), inp = m.querySelector('#' + id), box = m.querySelector('#kpfFormaBox'); if (!inp || !box) return;
      const fn = () => { const hit = (d.cartoes || []).some(c => norm(c.nome) === norm((inp.value || '').trim())); box.style.display = hit ? 'none' : ''; }; inp.addEventListener('input', fn); inp.addEventListener('change', fn); fn(); },
    // Parcelamento: quita (anula) dívidas já lançadas — faturas de cartão, impostos, contas — e gera as parcelas + juros + IOF como despesas novas.
    contratoFormParc() {
      const d = dadosAtual(), dividas = [];
      (d.cartoes || []).forEach(c => faturasDoCartao(d, c.id).filter(f => f.aberto > 0.004).forEach(f => dividas.push({ k: 'F|' + c.id + '|' + f.fatura, v: f.aberto, t: c.nome + ' — fatura de ' + rotMes(f.fatura) + ' (vence ' + br(f.venc) + ')', o: f.venc })));
      (d.pagar || []).forEach(it => { if (it.forma === 'cartao' || it.contratoTipo === 'parcelamento' && it.quitaDivida === undefined && false) return; (it.parcelas || []).forEach(p => { if (!p.pago) dividas.push({ k: 'P|' + it.id + '|' + p.n, v: p.valor, t: it.fornecedor + ' — ' + (it.tipo || 'conta') + ' (vence ' + br(p.venc) + ')', o: p.venc }); }); });
      dividas.sort((a, b) => a.o.localeCompare(b.o));
      const tipos = tiposDe('gasto'), acha = re => (tipos.find(t => re.test(norm(t.nome))) || {}).nome || '';
      const lista = dividas.length ? '<div style="max-height:230px;overflow:auto;border:1px solid var(--border);border-radius:8px">' + dividas.map(x => '<label style="display:flex;gap:8px;align-items:center;padding:5px 8px;border-bottom:1px solid var(--border);font-size:12.5px;cursor:pointer"><input type="checkbox" class="kpfPcSel" data-k="' + E(x.k) + '" data-v="' + cents(x.v) + '"> <span style="flex:1">' + E(x.t) + '</span><b>' + R$(x.v) + '</b></label>').join('') + '</div>' : '<div style="padding:10px;color:var(--slate);font-size:12.5px">Nenhuma dívida em aberto para quitar.</div>';
      const corpo = campo('A quem pago (credor do parcelamento)', inp('kpfPcCred', '', 'text', 'maxlength="100" list="kpfDLC" autocomplete="off"') + datalistCred('kpfDLC', d), 'Escolha um dos seus cartões de crédito ou contas correntes (as parcelas vão para a fatura do cartão), ou digite o nome do credor.')
        + campo('Parcelamento do quê?', inp('kpfPcDesc', '', 'text', 'maxlength="100" placeholder="Ex.: faturas do cartão, DARF, IPTU…"'))
        + campo('Dívidas que este parcelamento quita <span id="kpfPcSoma" style="font-weight:400"></span>', lista, 'Marque tudo o que entra no parcelamento. Essas linhas deixam de contar na conta (ficam na Movimentação, marcadas como "quitada por parcelamento").')
        + campo('Valor total do parcelamento (R$)', inp('kpfPcTotal', '', 'text', 'inputmode="decimal"'), 'Soma de todas as parcelas, com juros e IOF.')
        + campo('IOF (R$)', inp('kpfPcIof', '', 'text', 'inputmode="decimal" placeholder="0,00"')) + '<div id="kpfPcJuros" style="font-size:12.5px;margin:-4px 0 10px;color:var(--slate)"></div>'
        + campo('Tipo de gasto das parcelas (a dívida paga)', selTipo('kpfPcTipoP', 'gasto', acha(/^(?!.*(juros|iof)).*parcelamento/)), 'Se deixar em branco, usa "Parcelamento".')
        + campo('Tipo de gasto dos juros', selTipo('kpfPcTipoJ', 'gasto', acha(/juros.*parcel|juros/)), 'Ex.: "Juros sobre parcelamentos". Se deixar em branco, usa "Juros sobre parcelamento".')
        + campo('Tipo de gasto do IOF', selTipo('kpfPcTipoI', 'gasto', acha(/iof/)), 'Se deixar em branco, usa "IOF".')
        + campo('Quantas parcelas', inp('kpfPcN', '12', 'number', 'min="1" max="480"')) + campo('Vencimento da 1ª parcela', inp('kpfPcV1', '', 'date'), 'As demais vencem nos meses seguintes, no mesmo dia.')
        + campo('Data do parcelamento', inp('kpfPcData', hoje(), 'date'), 'As dívidas marcadas ficam quitadas nesta data.') + '<div id="kpfFormaBox">' + campo('Forma de pagamento', sel('kpfPcForma', FORMAS_PAG, 'Boleto')) + '</div>';
      const m = modal('Adicionar parcelamento', corpo, mm => {
        const credor = (val(mm, 'kpfPcCred') || '').trim(), total = num(val(mm, 'kpfPcTotal')), iof = num(val(mm, 'kpfPcIof')) || 0, n = Math.floor(num(val(mm, 'kpfPcN'))), v1 = val(mm, 'kpfPcV1'), dataP = val(mm, 'kpfPcData') || hoje();
        const sel2 = [...mm.querySelectorAll('.kpfPcSel:checked')].map(c => c.dataset.k), divida = [...mm.querySelectorAll('.kpfPcSel:checked')].reduce((a, c) => a + (+c.dataset.v), 0) / 100;
        if (!credor || !(total > 0) || !(n >= 1) || !v1) { root.toast('Informe o credor, o valor total, quantas parcelas e o vencimento da 1ª.', 'err'); return false; }
        if (!sel2.length) { root.toast('Marque pelo menos uma dívida que este parcelamento quita.', 'err'); return false; }
        const juros = Math.round((total - divida - iof) * 100) / 100;
        if (juros < -0.005) { root.toast('O total (' + R$(total) + ') é menor que a dívida quitada (' + R$(divida) + ') mais o IOF.', 'err'); return false; }
        const tP = (val(mm, 'kpfPcTipoP') || '').trim() || 'Parcelamento', tJ = (val(mm, 'kpfPcTipoJ') || '').trim() || 'Juros sobre parcelamento', tI = (val(mm, 'kpfPcTipoI') || '').trim() || 'IOF', formaTxt = val(mm, 'kpfPcForma') || 'Boleto';
        const dd = dadosAtual(); dd.contratos = dd.contratos || []; const cid = uid(), cartaoPc = (dd.cartoes || []).find(c => norm(c.nome) === norm(credor)) || null, forma = cartaoPc ? 'cartao' : (formaTxt === 'Carnê' ? 'carne' : 'avista');
        // 1) quita (anula) as dívidas marcadas
        sel2.forEach(k => { const [t, a, b] = k.split('|'); const marca = p => { if (p.pago) return; p.pago = true; p.dataPago = dataP; p.via = 'parcelamento'; p.parcelamentoId = cid; };
          if (t === 'F') { const f = faturasDoCartao(dd, a).find(x => x.fatura === b); if (f) f.linhas.forEach(x => marca(x.p)); } else { const it = dd.pagar.find(x => x.id === a), p = it && (it.parcelas || []).find(q => q.n === +b); if (p) marca(p); } });
        // 2) as parcelas novas: a parte da dívida (não conta como despesa nova), os juros e o IOF (despesas novas)
        const mk = (valor, tipo, parte, quita) => { const it = { id: uid(), data: dataP, fornecedor: credor, tipo, valor, parcelado: n > 1, n, cartaoId: cartaoPc ? cartaoPc.id : null, forma, venc1: v1, contratoId: cid, contratoTipo: 'parcelamento', parte }; if (cartaoPc) it.vencFat = v1.slice(0, 7); if (quita) it.quitaDivida = true; it.parcelas = gerarParcelas(it, cartaoPc); dd.pagar.push(it); return it.id; };
        const pagarId = mk(divida, tP, 'principal', true), jurosId = juros > 0.004 ? mk(juros, tJ, 'juros', false) : '', iofId = iof > 0.004 ? mk(iof, tI, 'iof', false) : '';
        dd.contratos.push({ id: cid, tipo: 'parcelamento', credor, desc: (val(mm, 'kpfPcDesc') || '').trim(), total, n, venc1: v1, divida, iof, juros: Math.max(0, juros), tipoGasto: tP, tipoJuros: tJ, tipoIof: tI, formaTxt: cartaoPc ? 'Cartão ' + cartaoPc.nome : formaTxt, cartaoId: cartaoPc ? cartaoPc.id : null, dataParc: dataP, pagarId, jurosId, iofId, criado: Date.now() });
        registrarTerceiro(credor, 'fornecedor'); gravarDados(ST.pf, dd); render(); root.toast('Parcelamento criado: ' + sel2.length + ' dívida(s) quitada(s), ' + n + ' parcela(s)' + (juros > 0.004 ? ' + juros de ' + R$(juros) : '') + (iof > 0.004 ? ' + IOF de ' + R$(iof) : '') + '.', 'ok');
      }, 'Salvar', 660); K.ligaCred(m, 'kpfPcCred', true);
      const atual = () => { const divida = [...m.querySelectorAll('.kpfPcSel:checked')].reduce((a, c) => a + (+c.dataset.v), 0) / 100, total = num(val(m, 'kpfPcTotal')) || 0, iof = num(val(m, 'kpfPcIof')) || 0, juros = total - divida - iof;
        m.querySelector('#kpfPcSoma').textContent = divida ? '— marcado ' + R$(divida) : '';
        m.querySelector('#kpfPcJuros').innerHTML = total > 0 ? 'Dívida quitada <b>' + R$(divida) + '</b> + IOF <b>' + R$(iof) + '</b> + juros <b style="color:' + (juros < -0.005 ? '#dc2626' : 'var(--ink)') + '">' + R$(Math.max(juros, 0)) + '</b> = total <b>' + R$(total) + '</b>' + (juros < -0.005 ? ' <span style="color:#dc2626">(o total está menor que a dívida + IOF)</span>' : '') : ''; };
      m.querySelectorAll('.kpfPcSel').forEach(c => c.onchange = atual); ['kpfPcTotal', 'kpfPcIof'].forEach(i => { m.querySelector('#' + i).oninput = atual; });
    },
    contratoExcluir(id) {
      const dd = dadosAtual(), c = (dd.contratos || []).find(x => x.id === id); if (!c) return;
      const ids = [c.pagarId, c.jurosId, c.iofId].filter(Boolean), itens = dd.pagar.filter(x => ids.indexOf(x.id) >= 0).concat((dd.receber || []).filter(x => x.id === c.receberId));
      if (itens.some(it => (it.parcelas || []).some(p => p.pago))) { root.toast('Já tem parcela paga/recebida. O site não exclui o que já foi pago ou recebido. Desfaça a baixa primeiro.', 'err'); return; }
      if (!confirm('Excluir este ' + CONTRATO[c.tipo].un + ' (' + c.credor + ') e todas as parcelas?' + (c.tipo === 'parcelamento' ? ' As dívidas que ele quitou voltam a ficar em aberto.' : '') + ' Isso não pode ser desfeito.')) return;
      dd.pagar.forEach(x => (x.parcelas || []).forEach(p => { if (p.parcelamentoId === id) { p.pago = false; p.dataPago = null; delete p.via; delete p.parcelamentoId; } }));
      dd.pagar = dd.pagar.filter(x => ids.indexOf(x.id) < 0); dd.receber = (dd.receber || []).filter(x => x.id !== c.receberId); dd.contratos = dd.contratos.filter(x => x.id !== id);
      gravarDados(ST.pf, dd); render(); root.toast('Excluído.', 'ok');
    },
    acumAbrir(k) { ST.acumAberto[k] = !ST.acumAberto[k]; render(); },
    movAbrir(key) { ST.movAberto[key] = !ST.movAberto[key]; render(); },
    notaAbrir(id) { ST.notaAberta = ST.notaAberta || {}; ST.notaAberta[id] = !ST.notaAberta[id]; render(); },
    notaItemExcluir(id, ix) { const d = dadosAtual(), n = (d.notas || []).find(x => x.id === id), it = n && n.itens[ix]; if (!it) return; if (!confirm('Excluir só o produto "' + it.desc + '" (' + R$(it.vt) + ') desta nota? O total da nota (' + R$(n.total) + ') e o pagamento não mudam.')) return; n.itens.splice(ix, 1); gravarDados(ST.pf, d); render(); },
    listaAbrir(id) { ST.listaAberta = id; const d = dadosAtual(), P = pqBase(d), L = (P.listas || []).find(x => x.id === id); if (L) { let mu = false; (L.itens || []).forEach(it => { if (it.ref === undefined) { const pr = it.prodId && P.produtos.find(x => x.id === it.prodId); it.ref = pr ? pqRef(P, pr) : null; mu = true; } }); if (mu) gravarDados(ST.pf, d); } render(); setTimeout(() => K.listaCalc(), 30); },
    listaFechar() { ST.listaAberta = null; render(); },
    listaNova() { const d = dadosAtual(), P = pqBase(d); P.listas = P.listas || []; const mes = ST.pesqMes || fechMes();
      modal('Nova lista de mercado — ' + rotMes(mes), campo('Nome da lista', inp('kpfLNome', 'Compra de ' + rotMes(mes).split(' de ')[0].toLowerCase() + ' — ' + pqAgora(), 'text', 'maxlength="80"')) + campo('Mercado', sel('kpfLMerc', [['', '— escolha depois —']].concat(P.mercados.map(m => [m.id, m.nome])), '')), mm => { const L = { id: uid(), mes, nome: (val(mm, 'kpfLNome') || '').trim() || 'Lista — ' + pqAgora(), mercadoId: val(mm, 'kpfLMerc') || '', itens: [], criado: Date.now() }; P.listas.push(L); gravarDados(ST.pf, d); ST.listaAberta = L.id; render(); }, 'Criar', 440); },
    listaExcluir(id) { const d = dadosAtual(), P = pqBase(d), L = (P.listas || []).find(x => x.id === id); if (!L || !confirm('Excluir a lista "' + L.nome + '" (' + (L.itens || []).length + ' itens)?' + (L.notaId ? ' A nota já enviada para a aba Notas NÃO é apagada.' : ''))) return; P.listas = P.listas.filter(x => x.id !== id); gravarDados(ST.pf, d); render(); },
    listaRenomear(id, v) { const d = dadosAtual(), L = (pqBase(d).listas || []).find(x => x.id === id); if (!L) return; L.nome = (v || '').trim() || L.nome; gravarDados(ST.pf, d); },
    listaMercado(id, v) { const d = dadosAtual(), L = (pqBase(d).listas || []).find(x => x.id === id); if (!L) return; L.mercadoId = v; gravarDados(ST.pf, d); render(); },
    listaAdd(id) { const d = dadosAtual(), P = pqBase(d), L = (P.listas || []).find(x => x.id === id); if (!L) return; const ja = new Set((L.itens || []).map(i => i.prodId));
      let gA = ''; const corpo = '<input id="kpfLBusca" placeholder="Buscar produto…" style="' + IN + ';margin-bottom:8px"><div id="kpfLLista" style="max-height:52vh;overflow:auto;border:1px solid var(--border);border-radius:8px">' + pqOrd(P).map(p => { const g = pqGr(p); let h = ''; if (g !== gA) { gA = g; h = '<div class="pqGH" style="padding:5px 8px;font-weight:800;background:' + pqGBg(P, g) + '">' + E(g) + '</div>'; } return h + '<label class="pqLI" data-t="' + E(normP(pqNomeP(p))) + '" style="display:flex;gap:8px;align-items:center;padding:6px 8px;border-bottom:1px solid var(--border);font-size:13px;cursor:pointer"><input type="checkbox" class="pqCk" data-p="' + p.id + '"' + (ja.has(p.id) ? ' disabled checked' : '') + '> <span style="flex:1">' + E(pqNomeP(p)) + ' <span style="color:var(--slate);font-size:11.5px">' + E((p.qtd || '') + ' ' + (p.un || '')) + '</span></span></label>'; }).join('') + '</div>';
      const m = modal('Adicionar produtos à lista', corpo, mm => { const novos = [...mm.querySelectorAll('.pqCk:checked:not(:disabled)')].map(c => c.dataset.p); const d2 = dadosAtual(), L2 = (pqBase(d2).listas || []).find(x => x.id === id); novos.forEach(pid => { const p = pqBase(d2).produtos.find(x => x.id === pid); if (p) L2.itens.push({ id: uid(), prodId: pid, nome: pqNomeP(p), qtd: 1, pu: 0, ref: pqRef(pqBase(d2), p) }); }); gravarDados(ST.pf, d2); render(); }, 'Adicionar', 560);
      m.querySelector('#kpfLBusca').oninput = ev => { const q = normP(ev.target.value); m.querySelectorAll('.pqLI').forEach(l => { l.style.display = !q || l.dataset.t.indexOf(q) >= 0 ? '' : 'none'; }); }; },
    listaAvulso(id) { modal('Item avulso', campo('Produto', inp('kpfLAv', '', 'text', 'maxlength="80" placeholder="Ex.: Pilha AA"')), mm => { const nm = (val(mm, 'kpfLAv') || '').trim(); if (!nm) return false; const d = dadosAtual(), P = pqBase(d), L = (P.listas || []).find(x => x.id === id); let pr = P.produtos.find(x => norm(x.produto) === norm(nm) && !x.marca); if (!pr) { pr = { id: uid(), produto: nm, grupo: '', marca: '', qtd: 0, un: 'un', precos: {}, compra: {} }; P.produtos.push(pr); } L.itens.push({ id: uid(), prodId: pr.id, nome: pqNomeP(pr), qtd: 1, pu: 0, ref: pqRef(P, pr) }); gravarDados(ST.pf, d); render(); root.toast('"' + nm + '" entrou na lista e também na lista padrão (grupo automático; mude no ✏️ de lá).', 'ok'); }, 'Adicionar', 400); },
    listaItemDel(lid, iid) { const d = dadosAtual(), L = (pqBase(d).listas || []).find(x => x.id === lid); if (!L) return; L.itens = L.itens.filter(i => i.id !== iid); if (L.vinc) delete L.vinc[iid]; gravarDados(ST.pf, d); render(); },
    listaCalc() { let t = 0, n = 0, rt = 0, df = 0, tem = 0; document.querySelectorAll('.pqIt').forEach(r => { const q = num(r.querySelector('.pqQ').value) || 0, p = num(r.querySelector('.pqP').value) || 0; r.querySelector('.pqT').textContent = R$(q * p); t += q * p; n++; const cm = r.querySelector('.pqCmp'); if (cm) { const rf = +cm.dataset.ref; rt += q * rf; if (p) { df += q * (p - rf); tem++; } if (!p) cm.innerHTML = ''; else if (p > rf * 1.005) cm.innerHTML = '<span style="color:#dc2626">⚠ ' + Math.round((p / rf - 1) * 100) + '% acima do menor preço (' + R$(p - rf) + ' a mais por unidade)</span>'; else cm.innerHTML = '<span style="color:var(--teal)">✓ no menor preço pesquisado ou abaixo</span>'; } }); const e = document.getElementById('pqTotal'); if (e) e.textContent = R$(t); const er = document.getElementById('pqRefTot'); if (er) er.textContent = R$(rt); const ed = document.getElementById('pqDif'); if (ed) ed.innerHTML = !tem ? '—' : Math.abs(df) < 0.005 ? '<span style="color:var(--teal)">R$ 0,00 — igual ao menor preço</span>' : df > 0 ? '<span style="color:#dc2626">+' + R$(df) + ' · você pagou a mais</span>' : '<span style="color:var(--teal)">−' + R$(-df) + ' · você pagou a menos</span>'; const e2 = document.getElementById('pqNIt'); if (e2) e2.textContent = n; },
    listaSalvaItem(lid, iid) { const d = dadosAtual(), L = (pqBase(d).listas || []).find(x => x.id === lid), it = L && L.itens.find(i => i.id === iid), r = document.querySelector('.pqIt[data-iid="' + iid + '"]'); if (!it || !r) return; it.qtd = num(r.querySelector('.pqQ').value) || 0; it.pu = num(r.querySelector('.pqP').value) || 0; gravarDados(ST.pf, d); },
    listaNota(id) {
      const fi = document.createElement('input'); fi.type = 'file'; fi.accept = '.xml,.pdf,image/*'; fi.onchange = async () => { const f = fi.files && fi.files[0]; if (!f) return; let n = null;
        try { if (/\.xml$/i.test(f.name)) n = nfLerXml(await f.text()); else if (/\.pdf$/i.test(f.name)) n = await nfLerPdf(await f.arrayBuffer()); else { root.toast('Lendo a imagem (OCR)…', 'ok'); n = await nfLerImg(f); } } catch (e) { console.warn('nota', e); }
        if (!n || !(n.itens || []).length) { root.toast('Não consegui ler os produtos dessa nota. Anexe o XML ou o PDF (ou me mande o modelo).', 'err'); return; }
        const d = dadosAtual(), P = pqBase(d), L = (P.listas || []).find(x => x.id === id); if (!L) return; L.nota = n; L.vinc = {}; const usados = new Set();
        (L.itens || []).forEach(it => { let best = -1, bs = 0.5; n.itens.forEach((x, i) => { if (usados.has(i)) return; const sc = Math.max(pqSim(it.nome, x.desc), pqSim(it.nome, prodDe(d, x.desc) || '')); if (sc > bs) { bs = sc; best = i; } }); if (best >= 0) { usados.add(best); L.vinc[it.id] = best; } });
        gravarDados(ST.pf, d); render(); root.toast('Nota lida: ' + n.itens.length + ' itens. Confira a comparação abaixo da lista.', 'ok'); }; fi.click();
    },
    listaVincula(lid, iid, v) { const d = dadosAtual(), L = (pqBase(d).listas || []).find(x => x.id === lid); if (!L) return; L.vinc = L.vinc || {}; const i = +v; Object.keys(L.vinc).forEach(k => { if (i >= 0 && L.vinc[k] === i && k !== iid) delete L.vinc[k]; }); if (i >= 0) L.vinc[iid] = i; else delete L.vinc[iid]; gravarDados(ST.pf, d); render(); },
    listaNotaTira(id) { const d = dadosAtual(), L = (pqBase(d).listas || []).find(x => x.id === id); if (!L || !confirm('Remover a nota desta lista? (A nota já enviada para a aba Notas não é apagada.)')) return; delete L.nota; delete L.vinc; gravarDados(ST.pf, d); render(); },
    listaEnviar(id) { const d = dadosAtual(), P = pqBase(d), L = (P.listas || []).find(x => x.id === id); if (!L || !L.nota) return; const mc = P.mercados.find(m => m.id === L.mercadoId), N = L.nota;
      if (L.notaId && (d.notas || []).some(x => x.id === L.notaId) && !confirm('Esta lista já enviou a nota para a aba Notas. Enviar outra cópia?')) return;
      ST.listaAberta = null; ST.notasVis = 'notas'; K.aba('notas'); K.notaEditar(null, { data: N.data, fornecedor: N.fornecedor || (mc ? mc.nome : ''), razao: N.razao, cnpj: N.cnpj, chave: '', total: N.total, desconto: N.desconto || 0, itens: N.itens.map(x => Object.assign({}, x)), origem: N.origem, listaId: L.id }); },
    pesqMarcas(id) { const d = dadosAtual(), P = pqBase(d), p = P.produtos.find(x => x.id === id); if (!p) return; const ja = P.produtos.filter(x => norm(x.produto) === norm(p.produto) && x.marca).map(x => x.marca);
      modal('Marcas de preferência — ' + p.produto, '<div style="font-size:12.5px;margin-bottom:8px">Digite até <b>5 marcas</b>, separadas por vírgula. Cada marca vira uma linha na lista (' + E(p.produto) + ' — marca) e a pesquisa de preço passa a ser feita nessas marcas. Sem marca, a pesquisa pega o mais barato de qualquer marca.</div>' + campo('Marcas', inp('kpfPqMarcas', ja.join(', '), 'text', 'placeholder="Ex.: Camil, Tio João, Namorado"')), mm => {
        const ms = [...new Set((val(mm, 'kpfPqMarcas') || '').split(',').map(x => x.trim()).filter(Boolean))].slice(0, 5); if (!ms.length) { root.toast('Digite pelo menos uma marca.', 'err'); return false; }
        let n = 0; ms.forEach(mr => { if (!P.produtos.some(x => norm(x.produto) === norm(p.produto) && norm(x.marca || '') === norm(mr))) { P.produtos.push({ id: uid(), produto: p.produto, grupo: p.grupo || '', marca: mr, qtd: p.qtd, un: p.un, precos: {}, compra: {} }); n++; } });
        if (!p.marca && n && confirm('Remover a linha "' + p.produto + '" sem marca, já que agora há marcas escolhidas? (Os preços dela se perdem.)')) P.produtos = P.produtos.filter(x => x.id !== p.id);
        gravarDados(ST.pf, d); render(); root.toast(n + ' marca(s) adicionada(s). Peça ao Claude para pesquisar os preços delas.', 'ok'); }, 'Salvar', 480); },
    pesqGrupos() { const d = dadosAtual(), P = pqBase(d), gl = pqGrupos(P).map(g => ({ nome: g.nome, cor: g.cor || '' }));
      const lin = g => '<div class="pqGE" data-old="' + E(g.nome) + '" style="display:flex;gap:6px;align-items:center;margin-bottom:6px"><input class="pqGN" value="' + E(g.nome) + '" placeholder="Nome do grupo" style="' + IN + ';flex:1"><input type="color" class="pqGC" value="' + (g.cor || '#888888') + '" title="Cor do grupo" style="width:38px;height:34px;padding:0;border:1px solid var(--border);border-radius:6px;background:transparent"><label style="font-size:11px;white-space:nowrap"><input type="checkbox" class="pqGS"' + (g.cor ? '' : ' checked') + '> sem cor</label><button type="button" class="btn bo bsm pqGX" title="Excluir grupo">🗑</button></div>';
      const m = modal('Grupos de produtos', '<div style="font-size:12.5px;margin-bottom:8px">Renomeie, escolha a cor, crie ou exclua grupos. Os produtos de um grupo excluído vão para "Outros".</div><div id="pqGL">' + gl.map(lin).join('') + '</div><button type="button" class="btn bp bsm" id="pqGAdd">+ Novo grupo</button>', mm => {
        const rows = [...mm.querySelectorAll('.pqGE')].map(r => ({ old: r.dataset.old, nome: r.querySelector('.pqGN').value.trim(), cor: r.querySelector('.pqGS').checked ? '' : r.querySelector('.pqGC').value })), nomes = rows.map(r => norm(r.nome));
        if (rows.some(r => !r.nome) || new Set(nomes).size !== nomes.length) { root.toast('Cada grupo precisa de um nome diferente.', 'err'); return false; }
        const d2 = dadosAtual(), P2 = pqBase(d2); P2.produtos.forEach(p => { p.grupo = pqGr(p); });
        const mapa = {}; rows.forEach(r => { if (r.old) mapa[r.old] = r.nome; }); const apagados = gl.filter(g => !(g.nome in mapa));
        const orfaos = P2.produtos.filter(p => apagados.some(g => g.nome === p.grupo)); if (orfaos.length && !confirm(orfaos.length + ' produto(s) dos grupos excluídos vão para "Outros". Continuar?')) return false;
        let lista = rows.map(r => ({ nome: r.nome, cor: r.cor })); if (orfaos.length && !lista.some(g => norm(g.nome) === 'outros')) lista.push({ nome: 'Outros', cor: '' });
        P2.produtos.forEach(p => { if (mapa[p.grupo]) p.grupo = mapa[p.grupo]; else if (apagados.some(g => g.nome === p.grupo)) p.grupo = (lista.find(g => norm(g.nome) === 'outros') || {}).nome; });
        P2.grupos = lista; gravarDados(ST.pf, d2); render(); root.toast('Grupos salvos.', 'ok'); }, 'Salvar', 520);
      const lig = () => { m.querySelectorAll('.pqGX').forEach(b => { b.onclick = () => b.closest('.pqGE').remove(); }); m.querySelectorAll('.pqGC').forEach(c => { c.oninput = () => { c.closest('.pqGE').querySelector('.pqGS').checked = false; }; }); };
      m.querySelector('#pqGAdd').onclick = () => { m.querySelector('#pqGL').insertAdjacentHTML('beforeend', lin({ nome: '', cor: '' })); lig(); const ns = m.querySelectorAll('.pqGN'); ns[ns.length - 1].focus(); }; lig(); },
    pesqVerTodos() { ST.pesqTodosMerc = !ST.pesqTodosMerc; render(); },
    pesqMes(v) { if (v) { ST.pesqMes = v; render(); } },
    pesqEscolha(pid, mid) { const d = dadosAtual(), p = pqBase(d).produtos.find(x => x.id === pid); if (!p) return; const mes = ST.pesqMes || fechMes(); p.compra = p.compra || {}; if (mid) p.compra[mes] = { mercado: mid, qtd: (p.compra[mes] || {}).qtd || 1 }; else delete p.compra[mes]; gravarDados(ST.pf, d); render(); },
    pesqQtd(pid, v) { const d = dadosAtual(), p = pqBase(d).produtos.find(x => x.id === pid), mes = ST.pesqMes || fechMes(); if (!p || !(p.compra || {})[mes]) return; p.compra[mes].qtd = num(v) || 1; gravarDados(ST.pf, d); render(); },
    pesqPreco(pid, mid) { const d = dadosAtual(), P = pqBase(d), p = P.produtos.find(x => x.id === pid), mc = P.mercados.find(x => x.id === mid); if (!p || !mc) return; const x = (p.precos || {})[mid] || {};
      modal('Preço — ' + p.produto + (p.marca ? ' ' + p.marca : '') + ' no ' + mc.nome, campo('Preço da embalagem (R$)', inp('kpfPqPreco', x.preco ? String(x.preco).replace('.', ',') : '', 'text', 'inputmode="decimal"'), 'Deixe vazio para limpar.') + campo('Data da pesquisa', inp('kpfPqData', x.data || hoje(), 'date')), mm => { const v = num(val(mm, 'kpfPqPreco')); p.precos = p.precos || {}; if (v > 0) p.precos[mid] = { preco: v, data: val(mm, 'kpfPqData') || hoje() }; else delete p.precos[mid]; gravarDados(ST.pf, d); render(); }, 'Salvar', 420); },
    pesqProdutoForm(id) { const d = dadosAtual(), P = pqBase(d), p = id ? P.produtos.find(x => x.id === id) : null;
      modal(p ? 'Editar produto' : 'Novo produto / marca', campo('Produto', inp('kpfPqNome', p ? p.produto : '', 'text', 'maxlength="80" placeholder="Ex.: Arroz"')) + campo('Marca (opcional)', inp('kpfPqMarca', p ? p.marca : '', 'text', 'maxlength="60" placeholder="Ex.: Camil"')) + campo('Grupo', sel('kpfPqGr', [['', '(automático)']].concat(pqGrupos(P).map(g => [g.nome, g.nome])), p ? (p.grupo || '') : ''), 'Organiza a lista (carnes, mercearia, limpeza…).') + '<div style="display:flex;gap:10px"><div style="flex:1">' + campo('Quantidade da embalagem', inp('kpfPqQtd', p ? p.qtd : '', 'text', 'inputmode="decimal" placeholder="5"')) + '</div><div style="flex:1">' + campo('Unidade', sel('kpfPqUn', [['kg', 'kg'], ['g', 'g'], ['L', 'L'], ['ml', 'ml'], ['un', 'unidade']], p ? p.un : 'kg')) + '</div></div>', mm => { const nome = (val(mm, 'kpfPqNome') || '').trim(); if (!nome) { root.toast('Informe o produto.', 'err'); return false; } const o = { produto: nome, grupo: val(mm, 'kpfPqGr') || '', marca: (val(mm, 'kpfPqMarca') || '').trim(), qtd: num(val(mm, 'kpfPqQtd')) || 0, un: val(mm, 'kpfPqUn') }; if (p) Object.assign(p, o); else P.produtos.push(Object.assign({ id: uid(), precos: {}, compra: {} }, o)); gravarDados(ST.pf, d); render(); }, 'Salvar', 460); },
    pesqProdutoExcluir(id) { const d = dadosAtual(), P = pqBase(d), p = P.produtos.find(x => x.id === id); if (!p || !confirm('Excluir "' + p.produto + (p.marca ? ' ' + p.marca : '') + '" da lista (com os preços pesquisados)?')) return; P.produtos = P.produtos.filter(x => x.id !== id); gravarDados(ST.pf, d); render(); },
    pesqMercadoForm(id) { const d = dadosAtual(), P = pqBase(d), m0 = id ? P.mercados.find(x => x.id === id) : null;
      modal(m0 ? 'Editar mercado' : 'Novo mercado', campo('Nome do mercado', inp('kpfPqMNome', m0 ? m0.nome : '', 'text', 'maxlength="60"')) + campo('Link do site (para o Claude pesquisar os preços)', inp('kpfPqMUrl', m0 ? m0.url : '', 'text', 'placeholder="https://…"')) + campo('Loja / cidade em que você compra', inp('kpfPqMLoja', m0 ? m0.loja : '', 'text', 'maxlength="80" placeholder="Ex.: Assaí Cidade Tiradentes (São Paulo)"'), 'Alguns sites só mostram o preço depois de escolher a loja. O Claude usa esta informação para escolher a loja certa.'), mm => { const nome = (val(mm, 'kpfPqMNome') || '').trim(); if (!nome) { root.toast('Informe o nome.', 'err'); return false; } const lj = (val(mm, 'kpfPqMLoja') || '').trim(); if (m0) { m0.nome = nome; m0.url = (val(mm, 'kpfPqMUrl') || '').trim(); m0.loja = lj; } else P.mercados.push({ id: uid(), nome, url: (val(mm, 'kpfPqMUrl') || '').trim(), loja: lj }); gravarDados(ST.pf, d); render(); }, 'Salvar', 460); },
    pesqLista() { const d = dadosAtual(), P = pqBase(d); let n = 0; [['Assaí', 'https://www.assai.com.br/ofertas/sao-paulo/assai-cidade-tiradentes', 'Assaí Cidade Tiradentes (São Paulo)'], ['Negreiros', 'https://www.supermercadosnegreiros.com.br/', ''], ['Bem Barato', 'https://grupobembarato.com.br/ofertas/', 'Folheto de ofertas da semana (só itens em promoção)'], ['Carrefour', 'https://mercado.carrefour.com.br/', 'Loja online — busca: /busca/produto (o preço pode variar com o CEP/loja: informe o seu)'], ['Extra Mercado', 'https://www.extramercado.com.br/', 'Loja online — busca: /busca?terms=produto (região São Paulo Capital e Grande SP)']].forEach(([nm, url, lj]) => { if (!P.mercados.some(m => norm(m.nome) === norm(nm))) P.mercados.push({ id: uid(), nome: nm, url, loja: lj }); }); PQ_SEMENTE.forEach(([g, q, u]) => { if (!P.produtos.some(p => norm(p.produto) === norm(g) && !p.marca)) { P.produtos.push({ id: uid(), produto: g, marca: '', qtd: q, un: u, precos: {}, compra: {} }); n++; } }); gravarDados(ST.pf, d); render(); root.toast(n ? n + ' itens da lista inicial adicionados (sem marca). Agora escolha as marcas.' : 'A lista inicial já está montada.', n ? 'ok' : 'err'); },
    pesqTrazer() { const d = dadosAtual(), P = pqBase(d); d.produtos = d.produtos || {}; const nomes = [...new Set(Object.values(d.produtos).filter(Boolean))]; let n = 0; nomes.forEach(nm => { if (!P.produtos.some(p => norm(p.produto) === norm(nm))) { P.produtos.push({ id: uid(), produto: nm, marca: '', qtd: 0, un: 'un', precos: {}, compra: {} }); n++; } }); gravarDados(ST.pf, d); render(); root.toast(n ? n + ' produto(s) trazido(s) das notas. Edite para informar marca e embalagem.' : 'Nenhum produto novo nas notas (dê nome aos produtos na tela da nota: coluna "Produto").', n ? 'ok' : 'err'); },
    pesqPedir() { const d = dadosAtual(), P = pqBase(d), p = (lerLista() || []).find(x => x.id === ST.pf) || {};
      const txt = '[FLUXO PF — app de FLUXO DE CAIXA de pessoa física (pasta C:\\fluxo-pf, site kleydsoncontador-svg.github.io/fluxo-pf). NÃO é o JJR nem o KCBM.]\n'
        + 'Aba: Notas fiscais > Pesquisa de mercado (lista padrão). Pessoa: ' + (p.nome || ST.pf) + ' (id ' + ST.pf + ').\n'
        + 'PEDIDO: pesquise os preços atuais dos produtos abaixo nos sites dos mercados abaixo e preencha a lista padrão direto no site, ao vivo (navegador embutido, já logado), com a data de hoje. Preço = valor da embalagem informada. Produto COM marca: pesquise exatamente aquela marca. Produto SEM marca (marca "qualquer"): use o mais barato do tamanho certo, de qualquer marca. Se um mercado não tiver o produto ou eu não conseguir ler o preço, deixe vazio e me avise. Não altere mais nada.\n'
        + 'MERCADOS (id | nome | link | loja em que compro — o site pode exigir escolher estado/cidade/loja para mostrar preço):\n' + (P.mercados.map(m => '- ' + m.id + ' | ' + m.nome + ' | ' + (m.url || 'sem link') + ' | loja: ' + (m.loja || 'não informada')).join('\n') || '(nenhum cadastrado)')
        + '\nPRODUTOS (id | produto | marca | embalagem):\n' + (P.produtos.map(x => '- ' + x.id + ' | ' + x.produto + ' | ' + (x.marca || 'qualquer') + ' | ' + (x.qtd || '') + ' ' + (x.un || '')).join('\n') || '(nenhum cadastrado)')
        + '\nDADOS: gravar em dados.pesq.produtos[].precos[idDoMercado] = {preco, data} na chave kcbm_pf_' + ST.pf + '.';
      const copiar = () => { try { return navigator.clipboard.writeText(txt); } catch (e) { return Promise.reject(e); } };
      copiar().then(() => root.toast('Pedido copiado! Cole na conversa do Claude (Fluxo PF) e envie.', 'ok'), () => { modal('Copie este pedido e cole no Claude', '<textarea readonly style="width:100%;height:300px;' + IN + '">' + E(txt) + '</textarea>', null, null, 640); });
    },
    mercadoVis(v) { ST.mercadoVis = v; ST.listaAberta = null; render(); },
    notasVis(v) { ST.notasVis = v; render(); },
    pedidoNovo() { K.tituloForm('pagar', { pedido: true, forma: 'cartao' }); },
    pedidoAbrir(id) { ST.pedAberto = ST.pedAberto || {}; ST.pedAberto[id] = !ST.pedAberto[id]; render(); },
    notasAno(a) { ST.notasAno = a; render(); },
    notasBusca(v) { ST.notasBusca = v; clearTimeout(ST.ntT); ST.ntT = setTimeout(() => { const el0 = document.getElementById('kpfNtBusca'), pos = el0 ? el0.selectionStart : 0; render(); const e2 = document.getElementById('kpfNtBusca'); if (e2) { e2.focus(); try { e2.setSelectionRange(pos, pos); } catch (e) {} } }, 350); },
    notaAnexar() {
      const fi = document.createElement('input'); fi.type = 'file'; fi.accept = '.xml,.pdf,image/*'; fi.onchange = async () => {
        const f = fi.files && fi.files[0]; if (!f) return; let n = null;
        try { if (/\.xml$/i.test(f.name)) n = nfLerXml(await f.text()); else if (/\.pdf$/i.test(f.name)) n = await nfLerPdf(await f.arrayBuffer()); else { root.toast('Lendo a imagem (OCR)… pode levar alguns segundos.', 'ok'); n = await nfLerImg(f); if (!n || !(n.itens || []).length) root.toast('Não consegui ler os produtos da imagem. Confira e complete na tela; me mande esse modelo para eu aprender.', 'err'); } } catch (e) { console.warn('nota', e); }
        if (!n) n = { data: hoje(), fornecedor: '', cnpj: '', chave: '', total: 0, itens: [], origem: 'manual' };
        if (n.chave && (dadosAtual().notas || []).some(x => x.chave === n.chave)) { root.toast('Esta nota já foi anexada.', 'err'); return; }
        K.notaEditar(null, n); }; fi.click();
    },
    notaEditar(id, novaN) {
      const d = dadosAtual(); d.notas = d.notas || []; d.produtos = d.produtos || {}; d.produtosTipo = d.produtosTipo || {};
      const n = novaN || d.notas.find(x => x.id === id); if (!n) return;
      d.fornCnpj = d.fornCnpj || {}; d.fornRegra = d.fornRegra || {}; const cn0 = String(n.cnpj || '').replace(/\D/g, ''), reconhecido = !!(novaN && cn0 && d.fornCnpj[cn0]); if (reconhecido) { n.razao = n.razao || n.fornecedor; n.fornecedor = d.fornCnpj[cn0]; }
      const rg0 = novaN ? d.fornRegra[chaveForn(n)] : null; if (rg0) (n.itens || []).forEach(it => { if (!it.tipo && !d.produtosTipo[normP(it.desc)] && rg0.tipo) it.tipo = rg0.tipo; if (!it.grupo && rg0.produto) it.grupo = rg0.produto; });
      const optsTp = it => '<option value="">(padrão da nota)</option>' + tiposDe('gasto').map(t => '<option value="' + E(t.nome) + '"' + (t.nome === (it.tipo || d.produtosTipo[normP(it.desc)] || '') ? ' selected' : '') + '>' + E(t.nome) + '</option>').join('');
      const linha = it => '<tr class="kpfNfIt"><td><input class="nfD" value="' + E(it.desc || '') + '" style="' + IN + '"></td><td><input class="nfG" list="kpfDLP" value="' + E(it.grupo || prodDe(d, it.desc) || '') + '" placeholder="Ex.: Arroz" style="' + IN + '"></td><td><select class="nfTp" style="' + IN + ';min-width:130px">' + optsTp(it) + '</select></td><td style="text-align:center"><input type="checkbox" class="nfR" title="Marque para lembrar este tipo de gasto para este produto nas próximas notas (sem marcar, vale só para esta nota)"></td><td><input class="nfQ" value="' + E(it.qtd || '') + '" inputmode="decimal" style="' + IN + ';width:62px"></td><td><input class="nfU" value="' + E(it.un || '') + '" style="' + IN + ';width:48px"></td><td><input class="nfV" value="' + E(it.vu ? String(it.vu).replace('.', ',') : '') + '" inputmode="decimal" style="' + IN + ';width:76px"></td><td><input class="nfT" value="' + E(it.vt ? String(it.vt).replace('.', ',') : '') + '" inputmode="decimal" style="' + IN + ';width:80px"></td><td><button type="button" class="btn bo bsm nfX">🗑</button></td></tr>';
      const conhecidos = '<datalist id="kpfDLP">' + [...new Set(Object.values(d.produtos).filter(Boolean))].sort().map(x => '<option value="' + E(x) + '">').join('') + '</datalist>';
      const corpo = campo('Fornecedor (nome na nota)', inp('kpfNfForn', n.fornecedor || '', 'text', 'maxlength="100" list="kpfDLF" autocomplete="off"') + datalistTerc('kpfDLF', 'fornecedor'), 'Se já estiver no cadastro, escolha na lista para amarrar. Se for novo, ele entra no cadastro sozinho.') + '<div id="kpfNfFornInfo" style="font-size:11.5px;margin:-4px 0 8px"></div>'
        + campo('Número da nota', inp('kpfNfNum', nfNumero(n), 'text', 'maxlength="20" inputmode="numeric"')) + campo('CNPJ do estabelecimento', inp('kpfNfCnpj', fmtCnpjNf(n.cnpj), 'text', 'inputmode="numeric" maxlength="18"')) + '<div style="display:flex;gap:10px;flex-wrap:wrap"><div style="flex:1;min-width:150px">' + campo('Data da emissão (compra)', inp('kpfNfData', n.data || hoje(), 'date')) + '</div><div style="flex:1;min-width:120px">' + campo('Desconto (R$)', inp('kpfNfDesc', n.desconto ? String(n.desconto).replace('.', ',') : '', 'text', 'inputmode="decimal" placeholder="0,00"')) + '</div><div style="flex:1;min-width:150px">' + campo('Total a pagar (R$) — já com desconto', inp('kpfNfTot', n.total ? String(n.total).replace('.', ',') : '', 'text', 'inputmode="decimal"')) + '</div></div><div id="kpfNfConta" style="font-size:11.5px;margin:-4px 0 8px;color:var(--slate)"></div>'
        + '<div style="border:1px dashed var(--border);border-radius:8px;padding:8px 10px;margin:4px 0 8px"><div style="font-size:12px;font-weight:600;margin-bottom:4px">Para TODOS os itens desta nota (e dos próximos deste fornecedor)</div><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end"><div style="flex:1;min-width:160px">' + campo('Tipo de gasto', '<select id="kpfNfTodosTp" style="' + IN + '">' + optsTp({ tipo: ((d.fornRegra || {})[chaveForn(n)] || {}).tipo || '' }) + '</select>') + '</div><div style="flex:1;min-width:160px">' + campo('Produto (seu nome)', inp('kpfNfTodosPr', ((d.fornRegra || {})[chaveForn(n)] || {}).produto || '', 'text', 'maxlength="60" placeholder="Ex.: Brinquedos"')) + '</div><label style="font-size:12px;display:flex;gap:6px;align-items:center;margin-bottom:12px"><input type="checkbox" id="kpfNfLembra"' + (((d.fornRegra || {})[chaveForn(n)]) ? ' checked' : '') + '> lembrar para este fornecedor</label></div></div>'
        + '<div style="font-size:12px;font-weight:600;margin:6px 0 4px">Produtos <span style="font-weight:400;color:var(--slate)">— em "Produto" dê o nome que quer ver nos relatórios (ex.: "Arroz"); eu guardo para as próximas notas.</span></div><div style="overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th align="left">Descrição na nota</th><th align="left">Produto (seu nome)</th><th align="left">Tipo de gasto</th><th>Regra</th><th>Qtd</th><th>Un.</th><th>Unit.</th><th>Total</th><th></th></tr></thead><tbody id="kpfNfBody">' + (n.itens || []).map(linha).join('') + '</tbody></table></div><div style="margin-top:6px">' + B('+ Produto', '', 'bo') + '</div>' + conhecidos;
      const m = modal(novaN ? 'Nova nota fiscal' : 'Editar nota fiscal', corpo, mm => {
        const forn = (val(mm, 'kpfNfForn') || '').trim(), data = val(mm, 'kpfNfData'), total = num(val(mm, 'kpfNfTot'));
        const itens = [...mm.querySelectorAll('.kpfNfIt')].map(r => ({ desc: r.querySelector('.nfD').value.trim(), grupo: r.querySelector('.nfG').value.trim(), tipo: r.querySelector('.nfTp').value, regra: r.querySelector('.nfR').checked, qtd: num(r.querySelector('.nfQ').value) || 0, un: r.querySelector('.nfU').value.trim(), vu: num(r.querySelector('.nfV').value) || 0, vt: num(r.querySelector('.nfT').value) || 0 })).filter(x => x.desc || x.vt);
        if (!forn || !data || !(total > 0)) { root.toast('Informe o fornecedor, a data e o total da nota.', 'err'); return false; }
        itens.forEach(it => { if (!it.vt && it.qtd && it.vu) it.vt = num2(it.qtd * it.vu); if (!it.vu && it.qtd && it.vt) it.vu = num2(it.vt / it.qtd); if (it.grupo) d.produtos[normP(it.desc)] = it.grupo; if (it.regra && it.tipo) d.produtosTipo[normP(it.desc)] = it.tipo; delete it.regra; });
        const desc = num(val(mm, 'kpfNfDesc')) || 0, todosTp = val(mm, 'kpfNfTodosTp') || '', todosPr = (val(mm, 'kpfNfTodosPr') || '').trim();
        itens.forEach(it => { if (todosTp && !it.tipo) it.tipo = todosTp; if (todosPr && !it.grupo) { it.grupo = todosPr; d.produtos[normP(it.desc)] = todosPr; } });
        const soma = num2(itens.reduce((a, x) => a + x.vt, 0)); if (itens.length && Math.abs(soma - desc - total) > 0.05 && !confirm('Produtos (' + R$(soma) + ') − desconto (' + R$(desc) + ') = ' + R$(soma - desc) + ', diferente do total a pagar (' + R$(total) + '). Salvar mesmo assim?')) return false;
        const nn = Object.assign(n, { fornecedor: forn, numero: (val(mm, 'kpfNfNum') || '').trim(), cnpj: (val(mm, 'kpfNfCnpj') || '').replace(/\D/g, ''), data, total, desconto: desc, itens }); { const ck = chaveForn(nn); d.fornRegra = d.fornRegra || {}; if (chk(mm, 'kpfNfLembra') && (todosTp || todosPr)) d.fornRegra[ck] = { tipo: todosTp, produto: todosPr }; else if (!chk(mm, 'kpfNfLembra')) delete d.fornRegra[ck]; } if (nn.cnpj.length === 14) { d.fornCnpj = d.fornCnpj || {}; d.fornCnpj[nn.cnpj] = forn; } if (!nn.id) { nn.id = uid(); nn.criado = Date.now(); d.notas.push(nn); } if (nn.listaId) { const Ls = ((d.pesq || {}).listas || []).find(x => x.id === nn.listaId); if (Ls) Ls.notaId = nn.id; }
        registrarTerceiro(forn, 'fornecedor'); gravarDados(ST.pf, d); render(); root.toast('Nota salva. Agora informe como foi paga.', 'ok');
      }, 'Salvar', 1040);
      const bind = () => { m.querySelectorAll('.nfX').forEach(b => b.onclick = () => b.closest('tr').remove()); };
      const bAdd = [...m.querySelectorAll('button')].find(b => b.textContent === '+ Produto'); if (bAdd) bAdd.onclick = () => { m.querySelector('#kpfNfBody').insertAdjacentHTML('beforeend', linha({})); bind(); };
      m.querySelector('#kpfNfBody').addEventListener('change', ev => { const r = ev.target.closest('tr'); if (!r) return; if (ev.target.classList.contains('nfD')) { const g = r.querySelector('.nfG'); if (!g.value) g.value = prodDe(d, ev.target.value); const t = r.querySelector('.nfTp'); if (!t.value) t.value = d.produtosTipo[normP(ev.target.value)] || ''; } });
      const inf = () => { const v = norm(val(m, 'kpfNfForn')); m.querySelector('#kpfNfFornInfo').innerHTML = !v ? '' : reconhecido && norm(n.fornecedor) === v ? '<span style="color:var(--teal)">✓ reconhecido pelo CNPJ (nome que você já tinha dado a esse estabelecimento)</span>' : (lerTerceiros().some(t => norm(t.nome) === v) ? '<span style="color:var(--teal)">✓ já está no cadastro de fornecedores</span>' : '<span style="color:var(--slate)">novo fornecedor — será criado ao salvar</span>'); };
      m.querySelector('#kpfNfForn').oninput = inf; inf(); bind();
      const conta = () => { const soma = [...m.querySelectorAll('.nfT')].reduce((a, i) => a + (num(i.value) || 0), 0), ds = num(val(m, 'kpfNfDesc')) || 0, tt = num(val(m, 'kpfNfTot')) || 0; m.querySelector('#kpfNfConta').innerHTML = 'Produtos ' + R$(soma) + (ds ? ' − desconto ' + R$(ds) : '') + ' = <b>' + R$(soma - ds) + '</b>' + (tt && Math.abs(soma - ds - tt) > 0.05 ? ' <span style="color:#dc2626">(diferente do total a pagar ' + R$(tt) + ')</span>' : ' <span style="color:var(--teal)">✓ confere</span>'); };
      ['kpfNfDesc', 'kpfNfTot'].forEach(i => { m.querySelector('#' + i).oninput = conta; }); m.querySelector('#kpfNfBody').addEventListener('input', conta); conta();
      m.querySelector('#kpfNfTodosTp').onchange = () => { const v = val(m, 'kpfNfTodosTp'); if (v) m.querySelectorAll('.nfTp').forEach(s2 => { s2.value = v; }); };
      m.querySelector('#kpfNfTodosPr').oninput = () => { const v = (val(m, 'kpfNfTodosPr') || '').trim(); if (v) m.querySelectorAll('.nfG').forEach(g => { g.value = v; }); };
    },
    notaExcluir(id) { const d = dadosAtual(), n = (d.notas || []).find(x => x.id === id); if (!n) return;
      // compras que a PRÓPRIA nota criou no cartão (não as que só foram vinculadas a um lançamento que já existia): saem junto com a nota
      const g = n.pg || {}, criadas = (!g.ref && Array.isArray(g.pagarIds)) ? (d.pagar || []).filter(x => g.pagarIds.indexOf(x.id) >= 0 && x.notaId === id) : [];
      if (criadas.some(x => (x.parcelas || []).some(p => p.pago))) { root.toast('A compra lançada no cartão por esta nota já tem parcela paga. O site não exclui o que já foi pago: desfaça a baixa antes de excluir a nota.', 'err'); return; }
      const totC = criadas.reduce((a, x) => a + (x.valor || 0), 0);
      if (!confirm('Excluir esta nota (' + n.fornecedor + ', ' + R$(n.total) + ')?' + (criadas.length ? '\n\nA compra lançada no cartão por ela (' + R$(totC) + (criadas[0].n > 1 ? ' em ' + criadas[0].n + ' parcelas' : '') + ') também será EXCLUÍDA da fatura.' : '\n\nO lançamento no cartão ou no extrato, se existir, NÃO é apagado: só deixa de estar ligado à nota.'))) return;
      const ids = criadas.map(x => x.id); d.pagar = (d.pagar || []).filter(x => ids.indexOf(x.id) < 0);
      (d.pagar || []).forEach(x => { if (x.notaId === id) delete x.notaId; }); (d.extrato || []).forEach(x => { if (x.notaId === id) delete x.notaId; }); d.notas = d.notas.filter(x => x.id !== id); gravarDados(ST.pf, d); render(); root.toast(criadas.length ? 'Nota e compra no cartão excluídas.' : 'Nota excluída.', 'ok'); },
    notaPagar(id) {
      const d = dadosAtual(), n = (d.notas || []).find(x => x.id === id); if (!n) return;
      const cand = []; (d.pagar || []).forEach(it => { if (it.taxaAuto) return; const v = (it.parcelas || []).reduce((a, p) => a + p.valor, 0); if (Math.abs(v - n.total) <= 0.02 || Math.abs(it.valor - n.total) <= 0.02) cand.push({ k: 'P|' + it.id, o: Math.abs(new Date(it.data) - new Date(n.data)), t: br(it.data) + ' — ' + E(it.fornecedor || '') + (it.forma === 'cartao' ? ' (' + E(((d.cartoes || []).find(c => c.id === it.cartaoId) || {}).nome || 'cartão') + ')' : ' (conta a pagar)') + ' — ' + R$(it.valor) + (it.notaId && it.notaId !== id ? ' · já ligada a outra nota' : '') }); });
      (d.extrato || []).forEach(l => { if (Math.abs(Math.abs(l.valor) - n.total) <= 0.02) cand.push({ k: 'E|' + l.id, o: Math.abs(new Date(l.data) - new Date(n.data)), t: br(l.data) + ' — extrato ' + E(l.banco || '') + ': ' + E((l.hist || '').slice(0, 50)) + ' — ' + R$(l.valor) + (l.notaId && l.notaId !== id ? ' · já ligada a outra nota' : '') }); });
      cand.sort((a, b) => a.o - b.o);
      const lista = cand.length ? '<div style="max-height:200px;overflow:auto;border:1px solid var(--border);border-radius:8px">' + cand.map((x, i) => '<label style="display:flex;gap:8px;align-items:center;padding:6px 8px;border-bottom:1px solid var(--border);font-size:12.5px;cursor:pointer"><input type="radio" name="kpfNpV" value="' + E(x.k) + '"' + (i === 0 && n.pg && n.pg.ref === x.k ? ' checked' : '') + '> <span>' + x.t + '</span></label>').join('') + '</div>' : '<div style="padding:8px;color:var(--slate);font-size:12.5px">Nenhum lançamento com o valor ' + R$(n.total) + ' encontrado.</div>';
      const tipoGasto = (tiposDe('gasto').find(t => /aliment|mercado/.test(norm(t.nome))) || {}).nome || '';
      const corpo = '<div style="font-size:13px;margin-bottom:8px"><b>' + E(n.fornecedor) + '</b> · ' + br(n.data) + ' · <b>' + R$(n.total) + '</b></div>'
        + campo('Como foi paga?', sel('kpfNpTipo', [['cartao', '💳 Cartão de crédito — lançar a compra na fatura'], ['vinc', '🔗 Vincular a um lançamento que já existe (cartão, conta ou extrato)'], ['dinheiro', '💵 Dinheiro / outro (só registrar)']], (n.pg && n.pg.tipo === 'cartao') ? 'cartao' : 'cartao'))
        + '<div id="kpfNpCartao">' + campo('Cartão', sel('kpfNpCard', (d.cartoes || []).map(c => [c.id, c.nome]), n.pg && n.pg.cartaoId || '')) + campo('Parcelas', inp('kpfNpN', '1', 'number', 'min="1" max="48"')) + campo('Tipo de gasto padrão (para os produtos sem tipo)', selTipo('kpfNpTipoG', 'gasto', tipoGasto), 'Na tela principal a compra fica nesse tipo (ex.: Alimentação). Produtos com outro tipo (ex.: Confraternização) viram uma despesa separada, na mesma fatura. Os produtos aparecem detalhados só aqui.') + '</div>'
        + '<div id="kpfNpVinc" style="display:none">' + campo('Lançamentos com o mesmo valor', lista, 'Escolha o lançamento que corresponde a esta nota.') + '</div>';
      const m = modal('Pagamento da nota', corpo, mm => {
        const tp = val(mm, 'kpfNpTipo'), dd = dadosAtual(), nn = (dd.notas || []).find(x => x.id === id); if (!nn) return;
        if (tp === 'cartao') { const cart = (dd.cartoes || []).find(c => c.id === val(mm, 'kpfNpCard')); if (!cart) { root.toast('Escolha o cartão.', 'err'); return false; } if (!cart.mesmoDia && !(cart.fechamento >= 1 && cart.vencimento >= 1)) { root.toast('Este cartão não tem fechamento e vencimento. Edite o cartão primeiro.', 'err'); return false; }
          const nP = Math.max(1, Math.floor(num(val(mm, 'kpfNpN'))) || 1), tg = (val(mm, 'kpfNpTipoG') || '').trim();
          const grp = {}; (nn.itens || []).forEach(x => { const t = x.tipo || tg; grp[t] = num2((grp[t] || 0) + x.vt); }); let somaG = num2(Object.keys(grp).reduce((a, k) => a + grp[k], 0)); if (nn.desconto > 0 && somaG > 0) { Object.keys(grp).forEach(k => { grp[k] = num2(grp[k] * (1 - nn.desconto / somaG)); }); somaG = num2(Object.keys(grp).reduce((a, k) => a + grp[k], 0)); }
          if (!Object.keys(grp).length) grp[tg] = nn.total; else { const dif = num2(nn.total - somaG), maior = Object.keys(grp).sort((a, b) => grp[b] - grp[a])[0]; if (Math.abs(dif) > 0.004) grp[maior] = num2(grp[maior] + dif); }
          const ids = []; Object.keys(grp).forEach(t => { const it = { id: uid(), data: nn.data, fornecedor: nn.fornecedor, tipo: t, valor: grp[t], parcelado: nP > 1, n: nP, forma: 'cartao', cartaoId: cart.id, venc1: '', notaId: nn.id }; it.parcelas = gerarParcelas(it, cart); dd.pagar.push(it); ids.push(it.id); });
          nn.pg = { tipo: 'cartao', cartaoId: cart.id, pagarId: ids[0], pagarIds: ids }; }
        else if (tp === 'vinc') { const r = (mm.querySelector('input[name=kpfNpV]:checked') || {}).value; if (!r) { root.toast('Escolha o lançamento.', 'err'); return false; } const [k, rid] = r.split('|');
          if (k === 'P') { const it = dd.pagar.find(x => x.id === rid); if (it) { it.notaId = nn.id; nn.pg = { tipo: it.forma === 'cartao' ? 'cartao' : 'vinculo', cartaoId: it.cartaoId || '', pagarId: rid, ref: r }; } } else { const l = dd.extrato.find(x => x.id === rid); if (l) { l.notaId = nn.id; nn.pg = { tipo: 'extrato', extratoId: rid, ref: r }; } } }
        else nn.pg = { tipo: 'dinheiro' };
        gravarDados(ST.pf, dd); render(); root.toast('Pagamento da nota registrado.', 'ok');
      }, 'Salvar', 620);
      const at = () => { const t = val(m, 'kpfNpTipo'); m.querySelector('#kpfNpCartao').style.display = t === 'cartao' ? '' : 'none'; m.querySelector('#kpfNpVinc').style.display = t === 'vinc' ? '' : 'none'; }; m.querySelector('#kpfNpTipo').onchange = at; at();
    },
    movSelTodos(box) { document.querySelectorAll('.kpfMovChk').forEach(c => { const tr = c.closest('tr'); if (!tr || tr.style.display !== 'none') c.checked = box.checked; }); K.movSelCalc(); },
    movSelCalc() {
      const el0 = document.getElementById('kpfMovTot'); if (!el0) return;
      const todas = [...document.querySelectorAll('.kpfMovChk')].filter(c => { const tr = c.closest('tr'); return !tr || tr.style.display !== 'none'; }), marc = todas.filter(c => c.checked);
      const base = marc.length ? marc : todas.filter(c => c.dataset.ab === '1'), t = base.reduce((a, c) => a + (+c.dataset.v), 0) / 100;
      el0.innerHTML = (marc.length ? '☑ ' + marc.length + ' selecionada(s): ' : 'Em aberto (receber − pagar): ') + '<span style="color:' + (t < 0 ? '#dc2626' : 'var(--teal)') + '">' + R$(t) + '</span>';
    },
    movFiltro(f) { ST.movFiltro = f; render(); },
    movAtras() { ST.movAtras = !ST.movAtras; render(); },
    movMesesAbrir() {
      const mes = fechMes(); let ano = +mes.slice(0, 4); const sel = new Set(ST.movMeses && ST.movMeses.length ? ST.movMeses : [mes]);
      const m = modal('Escolher meses', '<div id="kpfMM"></div>', () => { const v = [...sel].sort(); if (!v.length) { root.toast('Marque pelo menos um mês.', 'err'); return false; } ST.movMeses = v.length === 1 && v[0] === mes ? null : v; ST.movMesesRef = mes; render(); }, 'Aplicar', 420);
      const NM = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      const desenha = () => { const cx = m.querySelector('#kpfMM'); const ms = i => ano + '-' + String(i + 1).padStart(2, '0'); const todos = NM.every((_, i) => sel.has(ms(i)));
        cx.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;gap:14px;margin-bottom:10px"><button class="btn bo bsm" id="kpfMMa">‹</button><b style="font-size:1.1rem">' + ano + '</b><button class="btn bo bsm" id="kpfMMp">›</button></div>'
          + '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px">' + NM.map((n, i) => '<button class="btn ' + (sel.has(ms(i)) ? 'bp' : 'bo') + '" data-m="' + ms(i) + '">' + n + '</button>').join('') + '</div>'
          + '<div style="display:flex;gap:6px;margin-top:10px;flex-wrap:wrap"><button class="btn ' + (todos ? 'bp' : 'bo') + ' bsm" id="kpfMMt">' + (todos ? '✓ ' : '') + 'Ano inteiro</button><button class="btn bo bsm" id="kpfMMl">Só o mês do topo</button></div><div style="font-size:11.5px;color:var(--slate);margin-top:8px">Clique nos meses para marcar ou desmarcar. Pode misturar meses de anos diferentes.</div>';
        cx.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { sel.has(b.dataset.m) ? sel.delete(b.dataset.m) : sel.add(b.dataset.m); desenha(); });
        cx.querySelector('#kpfMMa').onclick = () => { ano--; desenha(); }; cx.querySelector('#kpfMMp').onclick = () => { ano++; desenha(); };
        cx.querySelector('#kpfMMt').onclick = () => { NM.forEach((_, i) => todos ? sel.delete(ms(i)) : sel.add(ms(i))); desenha(); };
        cx.querySelector('#kpfMMl').onclick = () => { sel.clear(); sel.add(mes); ano = +mes.slice(0, 4); desenha(); }; };
      desenha();
    },
    parcelaBaixa(tipo, itemId, n) {
      const d = dadosAtual(), it = (d[tipo] || []).find(x => x.id === itemId), p = it && it.parcelas.find(q => q.n === n); if (!p || p.pago) return;
      const pag = tipo === 'pagar', quem = it[pag ? 'fornecedor' : 'cliente'], bancos = d.bancos || [], padrao = bancos.some(b => b.id === ST.ultBancoBaixa) ? ST.ultBancoBaixa : (bancos.length === 1 ? bancos[0].id : '');
      const corpo = '<div style="font-size:13px;margin-bottom:8px"><b>' + E(quem) + '</b>' + (it.tipo ? ' (' + E(it.tipo) + ')' : '') + ' — <b>' + R$(p.valor) + '</b></div>'
        + campo('Data em que foi ' + (pag ? 'paga' : 'recebida'), inp('kpfBxData', hoje(), 'date'))
        + campo(pag ? 'Fonte pagadora (de onde saiu o dinheiro)' : 'Onde o dinheiro entrou', sel('kpfBxBanco', [['', 'Dinheiro / outro (só marcar como ' + (pag ? 'pago' : 'recebido') + ')']].concat(bancos.map(b => [b.id, 'Banco: ' + b.nome])), padrao), 'Escolhendo um banco, eu lanço no extrato dele (' + (pag ? 'saída' : 'entrada') + ') com o histórico "' + E(quem) + (it.tipo ? ' (' + E(it.tipo) + ')' : '') + '". Isso entra no saldo do banco e na conciliação.');
      modal((pag ? 'Dar baixa — pagamento' : 'Dar baixa — recebimento'), corpo, mm => {
        const data = val(mm, 'kpfBxData'), bid = val(mm, 'kpfBxBanco'); if (!/^\d{4}-\d{2}-\d{2}$/.test(data || '')) { root.toast('Informe a data.', 'err'); return false; }
        const dd = dadosAtual(), it2 = (dd[tipo] || []).find(x => x.id === itemId), p2 = it2 && it2.parcelas.find(q => q.n === n); if (!p2 || p2.pago) return;
        p2.pago = true; p2.dataPago = data; p2.baixaManual = true;
        if (bid) { const bk = (dd.bancos || []).find(b => b.id === bid); if (bk) { ST.ultBancoBaixa = bid; const hist = String(quem).trim() + (it2.tipo ? ' (' + it2.tipo + ')' : ''), l = { id: uid(), criado: Date.now(), data, banco: bk.nome, bancoId: bk.id, hist, valor: pag ? -p2.valor : p2.valor, baixa: [{ tipo, itemId, n }], classe: null, porBaixa: true }; dd.extrato = dd.extrato || []; dd.extrato.push(l); p2.extratoId = l.id; delete p2.baixaManual; } }
        gravarDados(ST.pf, dd); render(); root.toast(bid ? 'Baixa dada e lançada no extrato do banco.' : 'Baixa dada.', 'ok');
      }, 'Confirmar', 480);
    },
    parcelaDesfaz(tipo, itemId, n) {
      const dd = dadosAtual(), it = dd[tipo].find(x => x.id === itemId), p = it && it.parcelas.find(q => q.n === n); if (p && p.pago && p.extratoId) { const l0 = (dd.extrato || []).find(x => x.id === p.extratoId); if (l0 && l0.porBaixa) { K.extratoDesfazer(l0.id, true); render(); } return; } if (!p || !p.pago) return; p.pago = false; p.dataPago = null; delete p.baixaManual; gravarDados(ST.pf, dd); render();
    },
    baixaAuto() { const dd = dadosAtual(), n = baixaAutomatica(dd); if (n) { gravarDados(ST.pf, dd); render(); } root.toast(n ? n + ' linha(s) do extrato baixaram contas sozinhas.' : 'Nenhuma linha pendente bate exatamente com um vencimento.', n ? 'ok' : 'info'); },
    bancoSel(id) { ST.bancoSel = id || ''; render(); },
    bancoForm(id) {
      const d = dadosAtual(), b = id ? d.bancos.find(x => x.id === id) : null;
      const m = modal(b ? 'Editar banco' : 'Adicionar banco', campo('Banco', sel('kpfBkTipo', BANCOS_TIPOS, b ? b.tipo : 'caixa')) + '<div id="kpfBkLogo" style="margin:-4px 0 8px"></div>' + campo('Nome (como aparece no cartão)', inp('kpfBkNome', b ? b.nome : 'Caixa Econômica', 'text', 'maxlength="60"')) + campo('Agência (opcional)', inp('kpfBkAg', b ? b.agencia : '', 'text', 'maxlength="20"')) + campo('Conta (opcional)', inp('kpfBkCc', b ? b.conta : '', 'text', 'maxlength="40"')) + campo('Saldo inicial (R$)', inp('kpfBkSi', b ? String(b.saldoIni || 0).replace('.', ',') : '0', 'text', 'inputmode="decimal"'), 'Quanto havia na conta na data abaixo. O saldo do cartão = saldo inicial + os lançamentos do extrato depois dessa data.') + campo('Data do saldo inicial', inp('kpfBkSd', b ? b.saldoIniData : '', 'date'), 'Deixe em branco para somar todos os lançamentos do extrato.')
        + (b ? '<div style="margin-top:10px">' + B('🗑 Excluir este banco', "kcbmPf.bancoExcluir('" + b.id + "')") + '</div>' : ''), mm => {
        const nome = (val(mm, 'kpfBkNome') || '').trim(); if (!nome) { root.toast('Informe o nome do banco.', 'err'); return false; }
        const dd = dadosAtual(), novo = { id: b ? b.id : uid(), tipo: val(mm, 'kpfBkTipo') || 'outro', nome, agencia: (val(mm, 'kpfBkAg') || '').trim(), conta: (val(mm, 'kpfBkCc') || '').trim(), saldoIni: num(val(mm, 'kpfBkSi')) || 0, saldoIniData: val(mm, 'kpfBkSd') || '' };
        dd.bancos = b ? dd.bancos.map(x => x.id === b.id ? novo : x) : dd.bancos.concat([novo]); dd.extrato.forEach(l => { if (b && l.bancoId === b.id) l.banco = nome; }); if (!b) ST.bancoSel = novo.id; gravarDados(ST.pf, dd); render();
      });
      const lg = () => { m.querySelector('#kpfBkLogo').innerHTML = bancoLogo(val(m, 'kpfBkTipo'), 44); }; lg();
      m.querySelector('#kpfBkTipo').onchange = () => { lg(); if (!b) { const t = BANCOS_TIPOS.find(x => x[0] === val(m, 'kpfBkTipo')); if (t && t[0] !== 'outro') m.querySelector('#kpfBkNome').value = t[1]; } };
    },
    bancoExcluir(id) {
      const dd = dadosAtual(), n = dd.extrato.filter(l => l.bancoId === id).length;
      if (n) { root.toast('Este banco tem ' + n + ' lançamento(s) no extrato. Exclua os lançamentos antes (nada é apagado por engano).', 'err'); return; }
      if (!confirm('Excluir este banco?')) return; dd.bancos = dd.bancos.filter(b => b.id !== id); if (ST.bancoSel === id) ST.bancoSel = ''; gravarDados(ST.pf, dd); document.getElementById('kpfX') && document.getElementById('kpfX').click(); render();
    },
    saldoCartaoEditar(itemId) {
      const d0 = dadosAtual(), it = d0.pagar.find(x => x.id === itemId); if (!it || !it.parcelas || !it.parcelas[0]) return; if (it.parcelas.some(q => q.pago)) { root.toast('Essa fatura já foi paga. O site não edita o que já foi pago ou recebido. Desfaça a baixa primeiro.', 'err'); return; } const p0 = it.parcelas[0], c0 = d0.cartoes.find(x => x.id === it.cartaoId); if (!c0) return;
      modal('Editar saldo inicial — ' + E(c0.nome), campo('Mês do vencimento', inp('kpfFmMes', p0.fatura, 'month'), 'Vence dia ' + c0.vencimento + ' desse mês.') + campo('Saldo inicial (R$)', inp('kpfFmVal', String(p0.valor).replace('.', ','), 'text', 'inputmode="decimal"')), m => {
        const mes = val(m, 'kpfFmMes'), v = num(val(m, 'kpfFmVal')); if (!/^\d{4}-\d{2}$/.test(mes || '') || !(v > 0)) { root.toast('Informe o mês e um valor maior que zero.', 'err'); return false; }
        const dd = dadosAtual(), it2 = dd.pagar.find(x => x.id === itemId); if (!it2) return; const p = it2.parcelas[0]; it2.valor = v; p.valor = v; p.fatura = mes; p.venc = diaNoMes(mes, +c0.vencimento); gravarDados(ST.pf, dd); ST.mesFatura = mes; render(); root.toast('Saldo inicial atualizado.', 'ok');
      }, 'Salvar');
    },
    faturaManual(cartaoId) {
      const c0 = dadosAtual().cartoes.find(x => x.id === cartaoId); if (!c0) return;
      modal('Saldo inicial — ' + E(c0.nome), campo('Mês do vencimento', inp('kpfFmMes', fechMes(), 'month'), 'Vence dia ' + c0.vencimento + ' desse mês.') + campo('Saldo inicial (R$)', inp('kpfFmVal', '', 'text', 'inputmode="decimal" placeholder="0,00"'), 'Entra como um total só, sem detalhar as compras. Se a fatura desse mês já existir, o saldo é somado a ela. Depois você pode editar ou excluir na linha.'), m => {
        const mes = val(m, 'kpfFmMes'), v = num(val(m, 'kpfFmVal'));
        if (!/^\d{4}-\d{2}$/.test(mes || '') || !(v > 0)) { root.toast('Informe o mês e um valor maior que zero.', 'err'); return false; }
        const dd = dadosAtual(), fd = c0.mesmoDia ? { fatura: mes, venc: diaNoMes(mes, +c0.vencimento || 1) } : fatDoVenc(c0, mes), venc = fd.venc;   // a fatura é o mês do FECHAMENTO (quando vence antes de fechar, é o mês anterior ao do vencimento)
        dd.pagar.push({ id: uid(), data: hoje(), fornecedor: 'Saldo inicial', tipo: 'Saldo inicial', valor: v, parcelado: false, n: 1, forma: 'cartao', cartaoId, manual: true, parcelas: [{ n: 1, fatura: fd.fatura, venc, valor: v, pago: false, dataPago: null }] });
        gravarDados(ST.pf, dd); ST.mesFatura = fd.fatura; render(); root.toast('Saldo inicial de ' + rotMes(mes) + ' registrado.', 'ok');
      }, 'Salvar');
    },
    faturaAjuste(cartaoId, fatura) {
      const d = dadosAtual(), f = faturasDoCartao(d, cartaoId).find(x => x.fatura === fatura); if (!f) return;
      modal('Ajustar fatura — ' + rotMes(fatura), '<div style="font-size:12.5px;margin-bottom:8px">Total lançado hoje: <b>' + R$(f.total) + '</b></div>' + campo('Valor correto da fatura (R$)', inp('kpfFatC', String(f.total).replace('.', ','), 'text', 'inputmode="decimal"'), 'O site lança a diferença (para mais ou para menos) como “Ajuste de fatura”, dentro desta fatura.'), m => {
        const v = num(val(m, 'kpfFatC')); const dd = dadosAtual(), aj = ajusteDeFatura(dd, cartaoId, fatura, v); if (!aj) { root.toast('O valor é igual ao total lançado — nada a ajustar.', 'info'); return false; }
        if (!confirm('Lançar um ajuste de ' + R$(aj.valor) + ' nesta fatura (de ' + R$(f.total) + ' para ' + R$(v) + ')?')) return false; dd.pagar.push(aj); gravarDados(ST.pf, dd); render(); root.toast('Ajuste lançado.', 'ok');
      }, 'Ajustar');
    }
  };
  root.kcbmPf = K;
  // Simulação sempre acompanha o real: se o real mudou (ex.: você lançou algo lá), a cópia é refeita antes de desenhar a tela.
  function sincronizarSim() { try { if (!ehSim(ST.pf)) return; const sid = String(ST.pf).slice(4), s = lerSims().find(x => x.id === sid); if (!s) return; const sig = JSON.stringify(lerDados(s.pfId)); ST.simSig = ST.simSig || {}; if (ST.simSig[sid] === sig) return; ST.simSig[sid] = sig; refazSim(sid); } catch (e) { console.warn('sync sim', e); } }
  function render() { if (!el()) return; sincronizarSim(); if (ST.pf) telaPessoa(); else if (ST.tela === 'tipos') telaTipos(); else if (ST.tela === 'terceiros') telaTerceiros(); else if (ST.tela === 'porquem') telaPorQuem(); else telaLista(); rotularTabelas(); aplicarFiltros(); restaurarCarrosseis(); }

  // ───────────── início no Fluxo PF (app próprio) ─────────────
  root.pfRender = render;
  root.pfIrParaLista = () => { ST.pf = null; ST.tela = 'lista'; render(); };
})(window);
