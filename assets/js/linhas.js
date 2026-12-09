// Painel de Linhas (linha por linha) — exclusivo para Administração e TI.
// Fonte de dados: RPC public.obter_relatorio_linhas(data_inicio, data_fim).

document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.supabaseClient === 'undefined') {
        console.error('Erro crítico: supabaseClient não foi inicializado.');
        return;
    }

    const context = await window.requireModuleAccess('linhas');
    if (!context) return;

    const infoUsuario = document.getElementById('infoUsuario');
    if (infoUsuario) {
        infoUsuario.textContent = `${context.profile.nome || context.session.user.email} - ${context.sector}`;
    }

    const elLinha = document.getElementById('linhaSelecionada');
    const elDataInicio = document.getElementById('dataInicio');
    const elDataFim = document.getElementById('dataFim');
    const elSelo = document.getElementById('seloPeriodo');
    const elStatus = document.getElementById('statusLinhas');
    const elAviso = document.getElementById('avisoLinhas');
    const elObs = document.getElementById('observacaoLinha');
    const elStatusObs = document.getElementById('statusObservacao');
    const elGradeDetalhada = document.getElementById('gradeDetalhada');
    const elStatusGradeDetalhada = document.getElementById('statusGradeDetalhada');

    const graficos = {};
    const fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
    const fmtDec = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
    const fmtMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
    const CORES = { principal: '#2c5364', destaque: '#4facfe', verde: '#3c8175', ambar: '#d99b28', vermelho: '#c8543b' };

    const dataParaInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dataInputParaBR = (iso) => iso ? iso.split('-').reverse().join('/') : '';
    const escaparTexto = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    const hoje = new Date();
    const parametros = new URLSearchParams(window.location.search);
    elDataInicio.value = parametros.get('inicio') || dataParaInput(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
    elDataFim.value = parametros.get('fim') || dataParaInput(hoje);

    function criarGrafico(id, config) {
        const el = document.getElementById(id);
        if (!el) return;
        if (graficos[id]) graficos[id].destroy();
        graficos[id] = new Chart(el.getContext('2d'), config);
    }

    let dadosAtuais = null;
    let dadosHorariosReceita = {};
    let dadosComparativo = null;
    let registrosGrade = [];

    async function carregar() {
        const inicio = elDataInicio.value;
        const fim = elDataFim.value;
        if (!inicio || !fim || fim < inicio) {
            elAviso.textContent = 'Informe um período válido (data final igual ou maior que a inicial).';
            elAviso.hidden = false;
            return;
        }
        elStatus.textContent = 'Carregando...';
        const { data, error } = await window.supabaseClient.rpc('obter_relatorio_linhas', {
            p_data_inicio: inicio, p_data_fim: fim
        });
        if (error) {
            elStatus.textContent = '';
            elAviso.textContent = error.code === '42501'
                ? 'Apenas os setores Administração e TI podem acessar o painel de linhas.'
                : 'Não foi possível carregar o painel. Confira a implantação de supabase/linhas_relatorio.sql.';
            elAviso.hidden = false;
            return;
        }
        dadosAtuais = data || { linhas: [], observacoes: {} };
        const { data: horariosReceita, error: erroHorariosReceita } = await window.supabaseClient.rpc('obter_relatorio_linhas_horarios', {
            p_data_inicio: inicio, p_data_fim: fim
        });
        dadosHorariosReceita = erroHorariosReceita ? {} : (horariosReceita || {});
        const { data: comparativoData } = await window.supabaseClient.rpc('obter_indicadores_consolidados_por_linha', {
            p_data_inicio: inicio, p_data_fim: fim, p_linha_id: null
        });
        dadosComparativo = comparativoData || null;
        try {
            registrosGrade = await carregarRegistrosGrade();
        } catch (erroGrade) {
            console.error('Não foi possível carregar a grade detalhada:', erroGrade);
            registrosGrade = [];
        }
        if (erroHorariosReceita) {
            console.error('Não foi possível carregar receita por horário:', erroHorariosReceita);
            elAviso.textContent = 'Os demais dados foram carregados, mas a receita por horário depende da implantação de supabase/linhas_relatorio_horarios.sql.';
            elAviso.hidden = false;
        } else {
            elAviso.hidden = true;
        }
        elStatus.textContent = `Fonte única: financeiro_v1 · ${fmtInt.format((dadosAtuais.linhas || []).length)} linha(s).`;

        const selecaoAtual = elLinha.value;
        elLinha.innerHTML = '<option value="">Todas as linhas</option>'
            + (dadosAtuais.linhas || []).map(l =>
                `<option value="${l.linha_id}">${l.linha}</option>`).join('');
        if (selecaoAtual && [...elLinha.options].some(o => o.value === selecaoAtual)) {
            elLinha.value = selecaoAtual;
        }
        renderizar();
        renderizarComparativo();
    }

    function consolidarLinhas(lista) {
        const soma = (campo) => lista.reduce((s, x) => s + Number(x[campo] || 0), 0);
        const passageiros = soma('passageiros');
        const gratuidade = soma('gratuidade');
        const km = soma('km');
        const receita = soma('receita');
        const viagens = soma('viagens');
        return {
            linha_id: null,
            linha: 'Todas as linhas',
            passageiros, gratuidade, km, receita, viagens,
            media_passageiros_viagem: viagens > 0 ? passageiros / viagens : 0,
            pct_gratuidade: passageiros > 0 ? gratuidade * 100 / passageiros : 0,
            receita_por_km: km > 0 ? receita / km : 0,
            ipk: km > 0 ? passageiros / km : 0,
            motorista: soma('motorista'), comum: soma('comum'), escolar: soma('escolar'),
            vt: soma('vt'), valor_city: soma('valor_city'),
            valor_garagem: soma('valor_garagem'), valor_excesso: soma('valor_excesso')
        };
    }

    function renderizar() {
        const lista = dadosAtuais?.linhas || [];
        const todas = !elLinha.value;
        const l = todas
            ? (lista.length ? consolidarLinhas(lista) : null)
            : lista.find(x => String(x.linha_id) === elLinha.value);
        elSelo.textContent = `Período: ${dataInputParaBR(elDataInicio.value)} a ${dataInputParaBR(elDataFim.value)}${todas ? ' · Todas as linhas' : ''}`;
        renderizarGradeDetalhada();
        if (!l) {
            document.getElementById('kpisLinha').innerHTML = '<p class="text-muted">Nenhum dado para esta linha no período.</p>';
            document.getElementById('insightReceitaTitulo').textContent = 'Sem dados';
            document.getElementById('insightReceitaValor').textContent = '—';
            document.getElementById('insightReceitaDetalhe').textContent = 'Selecione uma linha com receita';
            ['graficoReceita', 'graficoCategorias', 'graficoHorarios'].forEach(id => {
                if (graficos[id]) { graficos[id].destroy(); delete graficos[id]; }
            });
            return;
        }

        const totalPassageiros = lista.reduce((soma, x) => soma + Number(x.passageiros), 0);
        const totalReceita = lista.reduce((soma, x) => soma + Number(x.receita), 0);
        const totalKm = lista.reduce((soma, x) => soma + Number(x.km), 0);
        const ranking = lista.filter(x => Number(x.viagens) > 0)
            .slice()
            .sort((a, b) => Number(b.media_passageiros_viagem) - Number(a.media_passageiros_viagem));
        const posicao = todas ? 0 : ranking.findIndex(x => String(x.linha_id) === String(l.linha_id)) + 1;
        const pctPassageiros = totalPassageiros > 0 ? Number(l.passageiros) * 100 / totalPassageiros : 0;
        const pctReceita = totalReceita > 0 ? Number(l.receita) * 100 / totalReceita : 0;
        const pctKm = totalKm > 0 ? Number(l.km) * 100 / totalKm : 0;

        document.getElementById('kpisLinha').innerHTML = [
            ['Passageiros', fmtInt.format(l.passageiros), `${fmtDec.format(l.media_passageiros_viagem)} por viagem`],
            ['Gratuidade', `${fmtDec.format(l.pct_gratuidade)}%`, `${fmtInt.format(l.gratuidade)} passageiros`],
            ['KM rodado', fmtDec.format(l.km), `${fmtInt.format(l.viagens)} viagens com KM`],
            ['Receita total', fmtMoeda.format(l.receita), 'receita acumulada no período'],
            ['Receita por KM', fmtMoeda.format(l.receita_por_km), 'receita ÷ KM rodado'],
            ['Passageiros por KM (IPK)', fmtDec.format(l.ipk), 'passageiros ÷ KM rodado'],
            [todas ? 'Linhas no período' : 'Ranking por passageiros/viagem',
                todas ? fmtInt.format(ranking.length) : `${posicao}º`,
                todas ? `${fmtInt.format(l.viagens)} viagens · ranking por média` : `${fmtDec.format(l.media_passageiros_viagem)} por viagem · de ${ranking.length} linha(s)`, true],
            ['Representatividade', `${fmtDec.format(pctPassageiros)}%`, `${fmtDec.format(pctReceita)}% da receita · ${fmtDec.format(pctKm)}% do KM`]
        ].map(([rotulo, valor, detalhe, destaque]) => `
            <div class="col-6 col-md-4 col-xl-3">
                <div class="card h-100 p-3 card-modern kpi-card${destaque ? ' kpi-destaque' : ''}">
                    <span class="kpi-rotulo">${rotulo}</span>
                    <span class="kpi-valor">${valor}</span>
                    <span class="kpi-detalhe">${detalhe}</span>
                </div>
            </div>`).join('');

        const categoriasReceita = [
            { nome: 'SIT (city)', valor: Number(l.valor_city), cor: CORES.principal },
            { nome: 'Garagem', valor: Number(l.valor_garagem), cor: CORES.destaque },
            { nome: 'Excesso', valor: Number(l.valor_excesso), cor: CORES.ambar }
        ];
        const totalReceitaCategorias = categoriasReceita.reduce((soma, categoria) => soma + categoria.valor, 0);
        const principalCategoria = categoriasReceita.reduce((maior, categoria) => categoria.valor > maior.valor ? categoria : maior, categoriasReceita[0]);
        document.getElementById('insightReceitaTitulo').textContent = totalReceitaCategorias > 0 ? principalCategoria.nome : 'Sem receita';
        document.getElementById('insightReceitaValor').textContent = totalReceitaCategorias > 0
            ? `${fmtDec.format(principalCategoria.valor * 100 / totalReceitaCategorias)}%`
            : '—';
        document.getElementById('insightReceitaDetalhe').textContent = totalReceitaCategorias > 0
            ? `${fmtMoeda.format(principalCategoria.valor)} da receita`
            : 'Não há valores no período';

        criarGrafico('graficoReceita', {
            type: 'doughnut',
            data: {
                labels: categoriasReceita.map(categoria => categoria.nome),
                datasets: [{
                    data: categoriasReceita.map(categoria => categoria.valor),
                    backgroundColor: categoriasReceita.map(categoria => categoria.cor),
                    borderColor: '#ffffff',
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                plugins: {
                    legend: { position: 'bottom' },
                    tooltip: { callbacks: { label: (c) => `${c.label}: ${fmtMoeda.format(c.parsed)}` } }
                }
            }
        });

        criarGrafico('graficoCategorias', {
            type: 'bar',
            data: {
                labels: ['Motorista', 'Comum', 'Escolar', 'VT', 'Gratuidade'],
                datasets: [{ label: 'Passageiros', data: [Number(l.motorista), Number(l.comum), Number(l.escolar), Number(l.vt), Number(l.gratuidade)], backgroundColor: [CORES.destaque, CORES.principal, CORES.verde, CORES.ambar, CORES.vermelho], borderRadius: 6 }]
            },
            options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
        });

        const porHora = (todas
            ? (Array.isArray(dadosComparativo?.por_hora) ? dadosComparativo.por_hora : [])
            : (dadosHorariosReceita[String(l.linha_id)] || l.por_hora || []))
            .slice()
            .sort((a, b) => a.hora - b.hora);
        criarGrafico('graficoHorarios', {
            type: 'line',
            data: {
                labels: porHora.map(h => `${String(h.hora).padStart(2, '0')}h`),
                datasets: [{
                    label: 'Passageiros',
                    data: porHora.map(h => Number(h.passageiros)),
                    borderColor: CORES.principal,
                    backgroundColor: 'rgba(44,83,100,0.12)',
                    borderWidth: 2.5,
                    fill: true,
                    tension: 0.3,
                    pointBackgroundColor: CORES.principal,
                    pointRadius: 3
                }]
            },
            options: { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
        });

        const obs = todas ? null : dadosAtuais?.observacoes?.[l.linha_id];
        elObs.value = obs?.texto || '';
        elObs.disabled = todas;
        document.getElementById('btnSalvarObservacao').disabled = todas;
        elStatusObs.textContent = todas
            ? 'Selecione uma linha específica para registrar observações.'
            : (obs?.atualizado_em ? `Atualizado em ${new Date(obs.atualizado_em).toLocaleString('pt-BR')}` : '');
    }

    function renderizarComparativo() {
        const porLinha = Array.isArray(dadosComparativo?.por_linha) ? dadosComparativo.por_linha : [];
        const porLinhaHora = Array.isArray(dadosComparativo?.por_linha_hora) ? dadosComparativo.por_linha_hora : [];

        const ranking = [...porLinha].filter(l => Number(l.passageiros_por_km) > 0)
            .sort((a, b) => Number(b.passageiros_por_km) - Number(a.passageiros_por_km)).slice(0, 10);
        criarGrafico('graficoRanking', {
            type: 'bar',
            data: {
                labels: ranking.map(l => l.linha),
                datasets: [{ label: 'Passageiros por KM', data: ranking.map(l => Number(l.passageiros_por_km)), backgroundColor: ranking.map((_, i) => (i === 0 ? CORES.destaque : CORES.principal)), borderRadius: 6, maxBarThickness: 26 }]
            },
            options: {
                indexAxis: 'y',
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => ` ${fmtDec.format(ctx.parsed.x)} pax/km`, afterLabel: (ctx) => `${fmtInt.format(ranking[ctx.dataIndex].passageiros)} pax · ${fmtDec.format(ranking[ctx.dataIndex].km)} km` } }
                },
                scales: {
                    x: { beginAtZero: true, grid: { color: 'rgba(44,83,100,0.08)' }, title: { display: true, text: 'passageiros por km' } },
                    y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 10 } } }
                }
            }
        });

        const receitaKm = [...porLinha].filter(l => Number(l.receita_por_km) > 0)
            .sort((a, b) => Number(b.receita_por_km) - Number(a.receita_por_km)).slice(0, 10);
        criarGrafico('graficoReceitaKm', {
            type: 'bar',
            data: {
                labels: receitaKm.map(l => l.linha),
                datasets: [{ label: 'Receita por KM', data: receitaKm.map(l => Number(l.receita_por_km)), backgroundColor: receitaKm.map((_, i) => (i === 0 ? CORES.verde : 'rgba(60,129,117,0.72)')), borderRadius: 6, maxBarThickness: 26 }]
            },
            options: {
                indexAxis: 'y',
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => ` ${fmtMoeda.format(ctx.parsed.x)}/km`, afterLabel: (ctx) => `Receita ${fmtMoeda.format(receitaKm[ctx.dataIndex].receita)} · ${fmtDec.format(receitaKm[ctx.dataIndex].km)} km` } }
                },
                scales: {
                    x: { beginAtZero: true, grid: { color: 'rgba(44,83,100,0.08)' }, title: { display: true, text: 'R$ por km' } },
                    y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 10 } } }
                }
            }
        });

        const gratuidade = [...porLinha].filter(l => Number(l.passageiros) > 0)
            .sort((a, b) => Number(b.pct_gratuidade) - Number(a.pct_gratuidade)).slice(0, 10);
        criarGrafico('graficoGratuidade', {
            type: 'bar',
            data: {
                labels: gratuidade.map(l => l.linha),
                datasets: [{ label: '% de gratuidade', data: gratuidade.map(l => Number(l.pct_gratuidade)), backgroundColor: gratuidade.map((_, i) => (i === 0 ? CORES.vermelho : CORES.ambar)), borderRadius: 6, maxBarThickness: 22 }]
            },
            options: {
                indexAxis: 'y',
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => ` ${fmtDec.format(ctx.parsed.x)}%`, afterLabel: (ctx) => `${fmtInt.format(gratuidade[ctx.dataIndex].gratuidade)} gratuidades de ${fmtInt.format(gratuidade[ctx.dataIndex].passageiros)} pax` } }
                },
                scales: {
                    x: { beginAtZero: true, grid: { color: 'rgba(44,83,100,0.08)' }, title: { display: true, text: '%' } },
                    y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 10 } } }
                }
            }
        });

        const demanda = [...porLinha].filter(l => Number(l.viagens) > 0)
            .sort((a, b) => Number(a.media_passageiros_viagem) - Number(b.media_passageiros_viagem)).slice(0, 10);
        const alvoDemanda = document.getElementById('listaDemanda');
        if (!demanda.length) {
            alvoDemanda.innerHTML = '<p class="text-muted small mb-0">Sem dados suficientes para o comparativo.</p>';
        } else {
            const maxDemanda = Math.max(...demanda.map(l => Number(l.media_passageiros_viagem)), 1);
            alvoDemanda.innerHTML = demanda.map((l, i) => {
                const valor = Number(l.media_passageiros_viagem);
                const pct = Math.max(4, (valor / maxDemanda) * 100);
                const destaque = i === 0;
                return `<div class="rank-item${destaque ? ' rank-item-alerta' : ''}">
                    <span class="rank-pos">${i + 1}º</span>
                    <div class="rank-corpo">
                        <div class="rank-topo">
                            <span class="rank-nome" title="${escaparTexto(l.linha)}">${escaparTexto(l.linha)}</span>
                            <span class="rank-valor">${fmtDec.format(valor)} <small>pax/viagem</small></span>
                        </div>
                        <div class="rank-barra"><span style="width:${pct.toFixed(1)}%"></span></div>
                        <div class="rank-rodape">${fmtInt.format(l.viagens)} viagens · ${fmtDec.format(l.passageiros_por_km)} pax/km · ${fmtInt.format(l.passageiros)} pax</div>
                    </div>
                </div>`;
            }).join('');
        }

        const alvo = document.getElementById('mapaCalor');
        const linhaSelecionada = elLinha.value ? String(elLinha.value) : null;
        const registros = porLinhaHora
            .filter(r => r.hora !== null && r.hora !== undefined)
            .filter(r => !linhaSelecionada || String(r.linha_id) === linhaSelecionada);
        if (!registros.length) {
            alvo.innerHTML = '<p class="text-muted small mb-0">Sem dados suficientes para o mapa de calor.</p>';
            return;
        }
        const horas = [...new Set(registros.map(r => r.hora))].sort((a, b) => a - b);
        const totaisPorLinha = new Map();
        registros.forEach(r => totaisPorLinha.set(r.linha_id, (totaisPorLinha.get(r.linha_id) || 0) + Number(r.passageiros || 0)));
        const linhas = [...new Map(registros.map(r => [r.linha_id, r.linha])).entries()]
            .sort((a, b) => (totaisPorLinha.get(b[0]) || 0) - (totaisPorLinha.get(a[0]) || 0));
        const valores = new Map();
        let maximo = 0;
        registros.forEach(r => {
            const v = Number(r.passageiros || 0);
            valores.set(`${r.linha_id}|${r.hora}`, v);
            if (v > maximo) maximo = v;
        });
        const cabecalho = `<tr><th class="heatmap-linha-col">Linha</th>${horas.map(h => `<th>${String(h).padStart(2, '0')}h</th>`).join('')}</tr>`;
        const corpo = linhas.map(([linhaId, nome]) => {
            const celulas = horas.map(h => {
                const v = valores.get(`${linhaId}|${h}`);
                if (v === undefined) return '<td class="heatmap-celula heatmap-vazia">·</td>';
                const alpha = maximo > 0 ? Math.max(0.08, v / maximo) : 0;
                const texto = alpha > 0.55 ? '#ffffff' : '#1f3330';
                return `<td class="heatmap-celula" style="background: rgba(44, 83, 100, ${alpha.toFixed(2)}); color:${texto};" title="${v} passageiros">${fmtInt.format(v)}</td>`;
            }).join('');
            return `<tr><th class="heatmap-linha-col">${nome}</th>${celulas}</tr>`;
        }).join('');
        alvo.innerHTML = `<table class="table table-sm heatmap-tabela mb-0"><thead>${cabecalho}</thead><tbody>${corpo}</tbody></table>`;
    }

    async function carregarRegistrosGrade() {
        const parametros = {
            p_linha_id: elLinha.value ? Number(elLinha.value) : null,
            p_data_inicio: elDataInicio.value,
            p_data_fim: elDataFim.value
        };
        const tamanhoPagina = 500;
        const registros = [];
        const ids = new Set();
        while (true) {
            const { data, error } = await window.supabaseClient
                .rpc('listar_lancamentos_dashboard', parametros)
                .range(registros.length, registros.length + tamanhoPagina - 1);
            if (error) throw error;
            if (!Array.isArray(data)) throw new Error('Resposta inválida na consulta de lançamentos.');
            for (const item of data) {
                if (ids.has(item.id)) continue;
                ids.add(item.id);
                registros.push(item);
            }
            if (data.length < tamanhoPagina) return registros;
        }
    }

    const fmtHora = (v) => (v ? String(v).substring(0, 5) : '—');
    const num = (v) => Number(v || 0);

    const SITUACOES_VIAGEM = {
        realizada: ['success', 'Realizada'],
        improdutiva: ['warning', 'Realizada sem passageiros'],
        nao_realizada: ['secondary', 'Não realizada'],
        km_nao_informado: ['warning', 'KM histórico a conferir']
    };

    function situacaoViagemHtmlLinha(item) {
        const situacao = SITUACOES_VIAGEM[item.situacao_viagem];
        if (!situacao) return '';
        let icone = '';
        if (item.situacao_viagem === 'nao_realizada' && item.justificativa_nao_realizada) {
            const texto = escaparTexto(item.justificativa_nao_realizada);
            icone = ` <button type="button" class="btn-justificativa" data-justificativa="${texto}" title="Ver justificativa da não realização" aria-label="Ver justificativa"><svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" fill="currentColor" viewBox="0 0 16 16"><path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14m0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16"/><path d="m8.93 6.588-2.29.287-.082.38.45.083c.294.07.352.176.288.469l-.738 3.468c-.194.897.105 1.319.808 1.319.545 0 1.178-.252 1.465-.598l.088-.416c-.2.176-.492.246-.686.246-.275 0-.375-.193-.304-.533zM9 4.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0"/></svg></button>`;
        }
        return `<br><span class="badge text-bg-${situacao[0]}">${situacao[1]}</span>${icone}`;
    }

    function renderizarGradeDetalhada() {
        if (!elGradeDetalhada) return;
        const selecionada = elLinha.value ? String(elLinha.value) : null;
        const base = selecionada ? registrosGrade.filter(r => String(r.linha_id) === selecionada) : registrosGrade;
        const qtdLinhas = [...new Set(base.map(r => r.linha_id))].length;
        if (elStatusGradeDetalhada) {
            elStatusGradeDetalhada.textContent = `${fmtInt.format(base.length)} viagem(ns) · ${fmtInt.format(qtdLinhas)} linha(s)`;
        }
        if (!base.length) {
            elGradeDetalhada.innerHTML = '<p class="text-muted small mb-0">Nenhuma viagem lançada no período.</p>';
            return;
        }
        const porLinha = new Map();
        for (const r of base) {
            const chave = String(r.linha_id);
            if (!porLinha.has(chave)) {
                porLinha.set(chave, { nome: (r.linhas && r.linhas.nome) || `Linha ${r.linha_id}`, datas: new Map() });
            }
            const grupo = porLinha.get(chave);
            if (!grupo.datas.has(r.data_op)) grupo.datas.set(r.data_op, []);
            grupo.datas.get(r.data_op).push(r);
        }
        const blocos = [...porLinha.values()]
            .sort((a, b) => a.nome.localeCompare(b.nome))
            .map(grupo => {
                const datasOrdenadas = [...grupo.datas.entries()].sort((a, b) => String(b[0]).localeCompare(String(a[0])));
                const datasHtml = datasOrdenadas.map(([data, itens]) => {
                    const linhasHtml = itens
                        .slice()
                        .sort((a, b) => String(a.hora_inicio).localeCompare(String(b.hora_inicio)))
                        .map(item => {
                            const km = num(item.km_rodado);
                            const receita = num(item.valor_total);
                            const rsKm = km > 0 ? receita / km : 0;
                            const totalPax = num(item.quantidade_motorista) + num(item.quantidade_comum) + num(item.quantidade_escolar) + num(item.quantidade_vt) + num(item.gratuidade_total);
                            return `<tr>
                                <td class="text-nowrap">${escaparTexto(fmtHora(item.hora_inicio))} - ${escaparTexto(fmtHora(item.hora_fim))}${situacaoViagemHtmlLinha(item)}</td>
                                <td>${escaparTexto(item.tabela ?? '—')}</td>
                                <td>${escaparTexto(item.ida_volta ?? '—')}</td>
                                <td>${fmtInt.format(num(item.quantidade_motorista))}</td>
                                <td>${fmtMoeda.format(num(item.valor_garagem))}</td>
                                <td>${fmtMoeda.format(num(item.valor_excesso))}</td>
                                <td>${fmtInt.format(num(item.quantidade_comum))}</td>
                                <td>${fmtMoeda.format(num(item.comum))}</td>
                                <td>${fmtInt.format(num(item.quantidade_escolar))}</td>
                                <td>${fmtMoeda.format(num(item.escolar))}</td>
                                <td>${fmtInt.format(num(item.quantidade_vt))}</td>
                                <td>${fmtMoeda.format(num(item.vt))}</td>
                                <td><span class="badge text-bg-secondary">${fmtInt.format(num(item.gratuidade_total))}</span></td>
                                <td><span class="badge text-bg-secondary">${fmtInt.format(totalPax)}</span></td>
                                <td class="text-nowrap">${fmtDec.format(km)} km</td>
                                <td class="text-nowrap fw-bold text-success">${fmtMoeda.format(receita)}</td>
                                <td class="text-nowrap">${fmtMoeda.format(rsKm)}</td>
                            </tr>`;
                        }).join('');
                    const totalPaxDia = itens.reduce((s, i) => s + num(i.quantidade_motorista) + num(i.quantidade_comum) + num(i.quantidade_escolar) + num(i.quantidade_vt) + num(i.gratuidade_total), 0);
                    const receitaDia = itens.reduce((s, i) => s + num(i.valor_total), 0);
                    return `<details class="grade-detalhada-data">
                        <summary>
                            <span class="grade-detalhada-data-titulo">${dataInputParaBR(data)}</span>
                            <span class="grade-detalhada-data-meta">${fmtInt.format(itens.length)} viagem(ns) · ${fmtInt.format(totalPaxDia)} pax · ${fmtMoeda.format(receitaDia)}</span>
                        </summary>
                        <div class="table-responsive">
                            <table class="table table-sm table-bordered align-middle mb-0 grade-detalhada-tabela">
                                <thead><tr><th>Horário</th><th>Carro</th><th>Sentido</th><th>Motorista (qtd.)</th><th>Pagantes (R$)</th><th>Excesso</th><th>Comum qtd.</th><th>Comum R$</th><th>Escolar qtd.</th><th>Escolar R$</th><th>VT qtd.</th><th>VT R$</th><th>Gratuidade</th><th>Total Passageiro</th><th>KM</th><th>Total R$</th><th>R$ / km</th></tr></thead>
                                <tbody>${linhasHtml}</tbody>
                            </table>
                        </div>
                    </details>`;
                }).join('');
                return `<details class="grade-detalhada-linha">
                    <summary>
                        <span class="grade-detalhada-linha-titulo">${escaparTexto(grupo.nome)}</span>
                        <span class="grade-detalhada-linha-meta">${fmtInt.format(grupo.datas.size)} dia(s)</span>
                    </summary>
                    <div class="grade-detalhada-datas">${datasHtml}</div>
                </details>`;
            }).join('');
        elGradeDetalhada.innerHTML = blocos;
        const primeiraLinha = elGradeDetalhada.querySelector('.grade-detalhada-linha');
        if (primeiraLinha) primeiraLinha.open = true;
    }

    document.getElementById('btnAplicar').addEventListener('click', carregar);
    elLinha.addEventListener('change', renderizar);
    elLinha.addEventListener('change', renderizarGradeDetalhada);

    document.addEventListener('click', (event) => {
        const botao = event.target.closest('.btn-justificativa');
        if (!botao) return;
        const texto = botao.getAttribute('data-justificativa') || 'Sem justificativa registrada.';
        document.getElementById('modalJustificativaTexto').textContent = texto;
        const modal = bootstrap.Modal.getOrCreateInstance(document.getElementById('modalJustificativa'));
        modal.show();
    });

    document.getElementById('btnSalvarObservacao').addEventListener('click', async () => {
        const linhaId = Number(elLinha.value);
        if (!linhaId) return;
        elStatusObs.textContent = 'Salvando...';
        const { error } = await window.supabaseClient.rpc('salvar_observacao_linha', {
            p_linha_id: linhaId,
            p_data_inicio: elDataInicio.value,
            p_data_fim: elDataFim.value,
            p_texto: elObs.value
        });
        if (error) {
            elStatusObs.textContent = 'Não foi possível salvar a observação.';
            return;
        }
        elStatusObs.textContent = 'Observação salva.';
    });

    await carregar();
});