// Indicadores gerenciais (Administração/TI) e auditoria exclusiva para Financeiro.
// As RPCs de indicadores permanecem protegidas no backend para Administração e TI.
// Fonte de dados: RPC public.obter_indicadores_consolidados(p_data_inicio, p_data_fim).

document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.supabaseClient === 'undefined') {
        console.error('Erro crítico: supabaseClient não foi inicializado.');
        return;
    }

    const context = await window.requireModuleAccess('indicadores');
    if (!context) {
        return;
    }
    const auditoriaSomente = context.sector === 'Financeiro';

    const infoUsuario = document.getElementById('infoUsuario');
    if (infoUsuario) {
        infoUsuario.textContent = `${context.profile.nome || context.session.user.email} - ${context.sector}`;
    }

    const elDataInicio = document.getElementById('dataInicio');
    const elDataFim = document.getElementById('dataFim');
    const elLinha = document.getElementById('linhaIndicador');
    const elSelo = document.getElementById('seloPeriodo');
    const elStatus = document.getElementById('statusIndicadores');
    const elAviso = document.getElementById('avisoIndicadores');
    const btnAuditoria = document.getElementById('btnAuditoria');
    const painelAuditoria = document.getElementById('painelAuditoria');
    const statusAuditoria = document.getElementById('statusAuditoria');
    const resumoAuditoria = document.getElementById('resumoAuditoria');
    const alertaAuditoria = document.getElementById('alertaAuditoria');
    const listaPendenciasAuditoria = document.getElementById('listaPendenciasAuditoria');
    const diasSemGradeAuditoria = document.getElementById('diasSemGradeAuditoria');
    const modelosMistosAuditoria = document.getElementById('modelosMistosAuditoria');

    if (auditoriaSomente) {
        document.body.classList.add('auditoria-financeiro');
        document.querySelector('.dashboard-conteudo h2').textContent = 'Auditoria da Grade Operacional';
        document.querySelector('.dashboard-conteudo p.text-muted').textContent = 'Conferência e correção de pendências dos lançamentos por linha e horário.';
        elSelo.hidden = true;
        elLinha.parentElement.hidden = true;
        elLinha.closest('.card')?.querySelector('.small.text-muted.mt-2')?.setAttribute('hidden', '');
        document.querySelector('.metodologia-panel').hidden = true;
        document.getElementById('painelIndicadores').hidden = true;
    } else {
        const linkPainelLinhas = document.getElementById('linkPainelLinhas');
        if (linkPainelLinhas) linkPainelLinhas.hidden = false;
    }

    const graficos = {};
    let carregando = false;
    let auditoriaCarregando = false;
    let chaveAuditoriaCarregada = '';
    let subsidioValor = 0;
    let subsidioSomado = false;
    let ultimoResumo = null;

    // ------------------------------------------------------------------ formatadores
    const fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
    const fmtDec = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const fmtMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

    const dataParaInput = (d) => {
        const ano = d.getFullYear();
        const mes = String(d.getMonth() + 1).padStart(2, '0');
        const dia = String(d.getDate()).padStart(2, '0');
        return `${ano}-${mes}-${dia}`;
    };

    const dataInputParaBR = (iso) => {
        if (!iso) return '';
        const [a, m, d] = iso.split('-');
        return `${d}/${m}/${a}`;
    };

    const escaparHtml = (valor) => String(valor ?? '').replace(/[&<>"']/g, caractere => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[caractere]);

    async function carregarLinhasFiltro() {
        const { data, error } = await window.supabaseClient
            .from('linhas')
            .select('id, nome')
            .order('nome');
        if (error) throw error;

        (data || []).forEach(linha => {
            const opcao = document.createElement('option');
            opcao.value = String(linha.id);
            opcao.textContent = linha.nome;
            elLinha.appendChild(opcao);
        });

        const linhaUrl = parametrosPagina.get('linha_id');
        if (linhaUrl && [...elLinha.options].some(opcao => opcao.value === linhaUrl)) {
            elLinha.value = linhaUrl;
        }
    }

    async function carregarSubsidio() {
        const { data, error } = await window.supabaseClient.rpc('obter_subsidio');
        if (error) {
            console.warn('Não foi possível carregar o subsídio (execute supabase/indicadores_subsidio.sql).', error);
            return;
        }
        subsidioValor = Number(data?.valor || 0);
        subsidioSomado = data?.somar_no_total === true;
    }

    // ------------------------------------------------------------------ inicialização do período
    const hoje = new Date();
    const primeiroDiaMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
    const parametrosPagina = new URLSearchParams(window.location.search);
    const inicioUrl = parametrosPagina.get('inicio');
    const fimUrl = parametrosPagina.get('fim');
    if (/^\d{4}-\d{2}-\d{2}$/.test(inicioUrl || '')
        && /^\d{4}-\d{2}-\d{2}$/.test(fimUrl || '')
        && fimUrl >= inicioUrl) {
        elDataInicio.value = inicioUrl;
        elDataFim.value = fimUrl;
    } else {
        elDataInicio.value = dataParaInput(primeiroDiaMes);
        elDataFim.value = dataParaInput(hoje);
    }

    // ------------------------------------------------------------------ carga de dados
    async function carregar(inicio, fim, linhaId = elLinha.value || null) {
        if (carregando) return;
        carregando = true;
        elStatus.textContent = 'Carregando indicadores...';
        elAviso.hidden = true;
        document.getElementById('painelIndicadores').hidden = true;

        let data;
        let error;
        try {
            ({ data, error } = await window.supabaseClient.rpc('obter_indicadores_consolidados_por_linha', {
                p_data_inicio: inicio,
                p_data_fim: fim,
                p_linha_id: linhaId ? Number(linhaId) : null
            }));
            if (error?.code === 'PGRST202' && /obter_indicadores_consolidados_por_linha/.test(error.message || '') && !linhaId) {
                ({ data, error } = await window.supabaseClient.rpc('obter_indicadores_consolidados', {
                    p_data_inicio: inicio,
                    p_data_fim: fim
                }));
                if (error?.code === 'PGRST202' && /obter_indicadores_consolidados/.test(error.message || '')) {
                    ({ data, error } = await window.supabaseClient.rpc('obter_indicadores_financeiros', {
                        p_data_inicio: inicio, p_data_fim: fim
                    }));
                }
            }
            if (!error && (data?.fonte !== 'financeiro_v1' || data.conferencia?.totais_consistentes !== true)) {
                throw new Error('Os totais da fonte financeira não passaram na conferência.');
            }
        } catch (falha) {
            console.error('Falha inesperada ao consultar indicadores:', falha);
            error = falha;
        } finally {
            carregando = false;
        }

        if (error) {
            console.error('Falha ao carregar indicadores:', error);
            let mensagem = 'Não foi possível carregar e validar os indicadores. Confira a implantação de financeiro_fonte_unica.sql no Supabase.';
            if (error.code === 'PGRST202' && linhaId) {
                mensagem = 'O filtro por linha ainda não foi ativado no Supabase. Execute a versão atualizada de supabase/financeiro_fonte_unica.sql e atualize o schema cache da API.';
            } else if (error.code === 'PGRST202' || /obter_indicadores_financeiros/i.test(error.message || '')) {
                mensagem = 'A RPC dos indicadores não foi encontrada no Supabase. Execute o arquivo supabase/indicadores_financeiros.sql no SQL Editor do projeto. Depois, recarregue esta página; se o erro persistir, atualize o schema cache da API no Supabase.';
            } else if (error.code === '42501' || /Administra/i.test(error.message || '')) {
                mensagem = 'Apenas os setores Administração e TI podem visualizar os indicadores.';
            }
            elAviso.textContent = mensagem;
            elAviso.hidden = false;
            elStatus.textContent = '';
            return;
        }

        renderizar(data || {}, linhaId);
    }

    function renderizar(dados, linhaId = null) {
        const resumo = dados.resumo || {};
        const porLinha = Array.isArray(dados.por_linha) ? dados.por_linha : [];
        const porHora = Array.isArray(dados.por_hora) ? dados.por_hora : [];
        const periodo = dados.periodo || {};

        const temRegistros = dados.fonte === 'financeiro_v1'
            ? Number(dados.conferencia?.incluidos || 0) > 0 : Number(resumo.viagens || 0) > 0;
        document.getElementById('painelIndicadores').hidden = !temRegistros;
        const nomeLinha = linhaId ? elLinha.selectedOptions[0]?.textContent : null;
        elSelo.textContent = `${periodo.inicio
            ? `Período: ${dataInputParaBR(periodo.inicio)} a ${dataInputParaBR(periodo.fim)}`
            : 'Período: —'}${nomeLinha ? ` · Linha: ${nomeLinha}` : ' · Todas as linhas'}`;
        elStatus.textContent = '';
        const avisos = [];
        if (dados.fonte !== 'financeiro_v1') {
            avisos.push('Fonte única ainda não ativada. Estes indicadores usam as regras anteriores e podem divergir da listagem. Execute financeiro_fonte_unica.sql e atualize a página.');
        } else {
            elStatus.textContent = `Fonte única: financeiro_v1. ${fmtInt.format(dados.conferencia?.substituidos || 0)} registro(s) substituído(s) nos totais.`;
            if (Number(dados.conferencia?.pendentes || 0) > 0) {
                avisos.push(`${fmtInt.format(dados.conferencia.pendentes)} registro(s) antigo(s) com correspondência pendente foram preservados nos totais. Os resultados exigem revisão e podem conter sobreposição.`);
            }
            if (Number(resumo.km_pendente || 0) > 0) {
                avisos.push(`${fmtInt.format(resumo.km_pendente)} registro(s) histórico(s) sem KM informado. Os passageiros e valores foram preservados, mas a realização e as métricas por KM precisam de conferência.`);
            }
        }
        elAviso.textContent = avisos.join(' ');
        elAviso.hidden = avisos.length === 0;

        if (!temRegistros) {
            elAviso.textContent = ['Nenhum registro incluído no período selecionado.', ...avisos].join(' ');
            elAviso.hidden = false;
            ['kpis', 'insights'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = '';
            });
            Object.values(graficos).forEach(g => g && g.destroy());
            return;
        }

        renderizarKpis(resumo);
        renderizarInsights(resumo, porLinha, porHora);
    }

    // ------------------------------------------------------------------ KPIs
    function kpiCard(rotulo, valor, detalhe, destaque, idExtra) {
        return `
            <div class="col-6 col-md-4 col-xl-3">
                <div class="card h-100 p-3 card-modern kpi-card${destaque ? ' kpi-destaque' : ''}"${idExtra ? ` id="${idExtra}"` : ''}>
                    <span class="kpi-rotulo">${rotulo}</span>
                    <span class="kpi-valor">${valor}</span>
                    <span class="kpi-detalhe">${detalhe || ''}</span>
                </div>
            </div>`;
    }

    function cardSubsidio() {
        const ativo = subsidioSomado;
        return `
            <div class="col-6 col-md-4 col-xl-3">
                <div class="card h-100 p-3 card-modern kpi-card kpi-subsidio">
                    <span class="kpi-rotulo d-flex justify-content-between align-items-center">
                        Subsídio da prefeitura
                        <button type="button" class="btn-editar-subsidio" id="btnEditarSubsidio" title="Editar subsídio" aria-label="Editar subsídio">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16"><path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293zm-9.761 5.175-.106.106-1.528 3.821 3.821-1.528.106-.106A.5.5 0 0 1 5 12.5V12h-.5a.5.5 0 0 1-.5-.5V11h-.5a.5.5 0 0 1-.468-.325"/></svg>
                        </button>
                    </span>
                    <span class="kpi-valor">${fmtMoeda.format(subsidioValor)}</span>
                    <span class="kpi-detalhe">
                        <button type="button" class="btn-subsidio-toggle ${ativo ? 'ativo' : ''}" id="btnSomarSubsidio">
                            ${ativo ? 'Somado ao Total financeiro ✓' : 'Somar ao Total financeiro'}
                        </button>
                    </span>
                </div>
            </div>`;
    }

    function renderizarKpis(r) {
        const subsidio = subsidioSomado ? subsidioValor : 0;
        const receitaTotal = Number(r.receita || 0) + subsidio;
        const rsKmTotal = Number(r.km || 0) > 0 ? receitaTotal / Number(r.km) : 0;
        const detalheFinanceiro = subsidio > 0
            ? `${fmtMoeda.format(r.receita)} + ${fmtMoeda.format(subsidio)} subsídio`
            : `${fmtMoeda.format(r.ticket_medio)} por passageiro`;
        const alvo = document.getElementById('kpis');
        alvo.innerHTML = [
            kpiCard(r.improdutivas !== undefined ? 'Viagens realizadas' : 'Viagens lançadas', fmtInt.format(r.viagens), `${fmtInt.format(r.linhas)} linhas`),
            kpiCard('Passageiros', fmtInt.format(r.passageiros), `${fmtDec.format(r.media_passageiros_viagem)} por viagem${r.improdutivas !== undefined ? ' com KM informado' : ''}`),
            kpiCard('Gratuidade', `${fmtDec.format(r.pct_gratuidade)}%`, `${fmtInt.format(r.gratuidade)} passageiros`),
            kpiCard('KM rodado', fmtDec.format(r.km), `${fmtDec.format(r.km_medio_viagem)} km por viagem`),
            kpiCard('Total financeiro', fmtMoeda.format(receitaTotal), detalheFinanceiro, subsidio > 0),
            kpiCard('Aproveitamento geral', fmtDec.format(r.passageiros_por_km), 'passageiros por KM', true),
            kpiCard('R$/KM', fmtMoeda.format(rsKmTotal), subsidio > 0 ? 'inclui subsídio' : 'R$ por KM'),
            kpiCard('Total por passageiro', fmtMoeda.format(r.ticket_medio), 'inclui gratuidades e valores de garagem/excesso'),
            cardSubsidio(),
            ...(r.improdutivas !== undefined ? [
                kpiCard('Viagens improdutivas', fmtInt.format(r.improdutivas), `${fmtDec.format(r.km_improdutivo)} km realizados sem passageiros`),
                kpiCard('Não realizadas', fmtInt.format(r.nao_realizadas), 'KM zero, com justificativa registrada'),
                kpiCard('KM histórico a conferir', fmtInt.format(r.km_pendente), 'não classificados automaticamente como não realizadas')
            ] : [])
        ].join('');
        ultimoResumo = r;
    }

    // ------------------------------------------------------------------ textos (respostas às perguntas)
    function renderizarInsights(r, porLinha, porHora) {
        const alvo = document.getElementById('insights');
        const blocos = [];

        // 1) Melhor aproveitamento (passageiros por KM)
        const ordenadoPorAproveitamento = [...porLinha]
            .filter(l => Number(l.passageiros_por_km) > 0)
            .sort((a, b) => Number(b.passageiros_por_km) - Number(a.passageiros_por_km));
        if (ordenadoPorAproveitamento.length) {
            const l = ordenadoPorAproveitamento[0];
            blocos.push({
                titulo: 'Melhor aproveitamento',
                cor: 'success',
                texto: `A linha <strong>${l.linha}</strong> tem o melhor aproveitamento, com <strong>${fmtDec.format(l.passageiros_por_km)}</strong> passageiros por KM. No período transportou ${fmtInt.format(l.passageiros)} passageiros em ${fmtInt.format(l.viagens)} viagens.`
            });
        }

        // 2) Maior porcentagem de gratuidade
        const ordenadoGratuidade = [...porLinha]
            .filter(l => Number(l.passageiros) > 0)
            .sort((a, b) => Number(b.pct_gratuidade) - Number(a.pct_gratuidade));
        if (ordenadoGratuidade.length) {
            const l = ordenadoGratuidade[0];
            blocos.push({
                titulo: 'Maior gratuidade',
                cor: 'warning',
                texto: `A linha <strong>${l.linha}</strong> tem a maior porcentagem de gratuidade: <strong>${fmtDec.format(l.pct_gratuidade)}%</strong> dos passageiros (${fmtInt.format(l.gratuidade)} de ${fmtInt.format(l.passageiros)}).`
            });
        }

        // 3) Linha que precisa de aumento de demanda (menor média de passageiros por viagem)
        const ordenadoDemanda = [...porLinha]
            .filter(l => Number(l.viagens) > 0)
            .sort((a, b) => Number(a.media_passageiros_viagem) - Number(b.media_passageiros_viagem));
        if (ordenadoDemanda.length) {
            const l = ordenadoDemanda[0];
            blocos.push({
                titulo: 'Possível baixa demanda',
                cor: 'primary',
                texto: `A linha <strong>${l.linha}</strong> tem a menor média do período: <strong>${fmtDec.format(l.media_passageiros_viagem)}</strong> passageiros por viagem e ${fmtDec.format(l.passageiros_por_km)} passageiros por KM. Vale investigar a ocupação e a oferta antes de decidir por ações ou mudanças de serviço.`
            });
        }

        // 4) Horários com menor aproveitamento
        const ordenadoHoras = [...porHora]
            .filter(h => Number(h.viagens) > 0)
            .sort((a, b) => Number(a.passageiros_por_km) - Number(b.passageiros_por_km));
        if (ordenadoHoras.length) {
            const piores = ordenadoHoras.slice(0, 3);
            const lista = piores.map(h => `${String(h.hora).padStart(2, '0')}h (${fmtDec.format(h.passageiros_por_km)} pax/km)`).join(', ');
            blocos.push({
                titulo: 'Horários de menor aproveitamento',
                cor: 'danger',
                texto: `Os horários com menor aproveitamento de passageiros são: <strong>${lista}</strong>.`
            });
        }

        alvo.innerHTML = blocos.map(b => `
            <div class="col-12 col-xl-6">
                <div class="insight-card insight-${b.cor}">
                    <span class="insight-titulo">${b.titulo}</span>
                    <p class="insight-texto mb-0">${b.texto}</p>
                </div>
            </div>`).join('');
    }

    // ------------------------------------------------------------------ gráficos
    const CORES = {
        principal: '#2c5364',
        destaque: '#4facfe',
        verde: '#3c8175',
        ambar: '#d99b28',
        vermelho: '#c8543b',
        cinza: '#9db2bd'
    };

    function criarGrafico(id, config) {
        const el = document.getElementById(id);
        if (!el) return;
        if (graficos[id]) {
            graficos[id].destroy();
        }
        const movimentoReduzido = window.matchMedia
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        config.options = {
            ...config.options,
            animation: {
                duration: movimentoReduzido ? 0 : 550,
                easing: 'easeOutQuart'
            }
        };
        graficos[id] = new Chart(el.getContext('2d'), config);
    }

    function desenharRanking(porLinha) {
        const dados = [...porLinha]
            .filter(l => Number(l.passageiros_por_km) > 0)
            .sort((a, b) => Number(b.passageiros_por_km) - Number(a.passageiros_por_km))
            .slice(0, 10);

        criarGrafico('graficoRanking', {
            type: 'bar',
            data: {
                labels: dados.map(l => l.linha),
                datasets: [{
                    label: 'Passageiros por KM',
                    data: dados.map(l => Number(l.passageiros_por_km)),
                    backgroundColor: dados.map((_, i) => (i === 0 ? CORES.destaque : CORES.principal)),
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: (ctx) => {
                                const l = dados[ctx.dataIndex];
                                return `${fmtInt.format(l.passageiros)} pax · ${fmtDec.format(l.km)} km`;
                            }
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: true, title: { display: true, text: 'pax / km' } }
                }
            }
        });
    }

    function desenharComposicao(composicao, resumo) {
        const valores = [
            Number(composicao.comum || 0),
            Number(composicao.motorista || 0),
            Number(composicao.escolar || 0),
            Number(composicao.vt || 0),
            Number(composicao.gratuidade || 0)
        ];
        criarGrafico('graficoComposicao', {
            type: 'doughnut',
            data: {
                labels: ['Comum', 'Motorista', 'Escolar', 'VT', 'Gratuidade'],
                datasets: [{
                    data: valores,
                    backgroundColor: [CORES.principal, CORES.destaque, CORES.verde, CORES.ambar, CORES.vermelho],
                    borderWidth: 1
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { position: 'bottom' },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const total = resumo.passageiros || 0;
                                const pct = total > 0 ? (ctx.parsed / total) * 100 : 0;
                                return `${ctx.label}: ${fmtInt.format(ctx.parsed)} (${fmtDec.format(pct)}%)`;
                            }
                        }
                    }
                }
            }
        });
    }

    function desenharGratuidade(porLinha) {
        const dados = [...porLinha]
            .filter(l => Number(l.passageiros) > 0)
            .sort((a, b) => Number(b.pct_gratuidade) - Number(a.pct_gratuidade))
            .slice(0, 10);

        criarGrafico('graficoGratuidade', {
            type: 'bar',
            data: {
                labels: dados.map(l => l.linha),
                datasets: [{
                    label: '% de gratuidade',
                    data: dados.map(l => Number(l.pct_gratuidade)),
                    backgroundColor: dados.map((_, i) => (i === 0 ? CORES.vermelho : CORES.ambar)),
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: (ctx) => {
                                const l = dados[ctx.dataIndex];
                                return `${fmtInt.format(l.gratuidade)} gratuidades de ${fmtInt.format(l.passageiros)} pax`;
                            }
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: true, title: { display: true, text: '%' } }
                }
            }
        });
    }

    function desenharDemanda(porLinha) {
        const dados = [...porLinha]
            .filter(l => Number(l.viagens) > 0)
            .sort((a, b) => Number(a.media_passageiros_viagem) - Number(b.media_passageiros_viagem))
            .slice(0, 10);

        criarGrafico('graficoDemanda', {
            type: 'bar',
            data: {
                labels: dados.map(l => l.linha),
                datasets: [{
                    label: 'Média de passageiros por viagem',
                    data: dados.map(l => Number(l.media_passageiros_viagem)),
                    backgroundColor: dados.map((_, i) => (i === 0 ? CORES.vermelho : CORES.verde)),
                    borderRadius: 6
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: (ctx) => {
                                const l = dados[ctx.dataIndex];
                                return `${fmtInt.format(l.viagens)} viagens · ${fmtDec.format(l.passageiros_por_km)} pax/km`;
                            }
                        }
                    }
                },
                scales: {
                    x: { beginAtZero: true, title: { display: true, text: 'passageiros / viagem' } }
                }
            }
        });
    }

    function desenharHorarios(porHora) {
        const dados = [...porHora]
            .filter(h => h.hora !== null && h.hora !== undefined)
            .sort((a, b) => Number(a.hora) - Number(b.hora));

        criarGrafico('graficoHorarios', {
            type: 'line',
            data: {
                labels: dados.map(h => `${String(h.hora).padStart(2, '0')}:00`),
                datasets: [{
                    label: 'Passageiros por KM',
                    data: dados.map(h => Number(h.passageiros_por_km)),
                    borderColor: CORES.destaque,
                    backgroundColor: 'rgba(79, 172, 254, 0.18)',
                    fill: true,
                    tension: 0.3,
                    pointRadius: 3,
                    pointBackgroundColor: CORES.principal
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            afterLabel: (ctx) => {
                                const h = dados[ctx.dataIndex];
                                return `${fmtInt.format(h.passageiros)} pax · ${fmtInt.format(h.viagens)} viagens`;
                            }
                        }
                    }
                },
                scales: {
                    y: { beginAtZero: true, title: { display: true, text: 'pax / km' } },
                    x: { title: { display: true, text: 'hora do dia' } }
                }
            }
        });
    }

    // ------------------------------------------------------------------ mapa de calor
    function desenharMapaCalor(porLinhaHora) {
        const alvo = document.getElementById('mapaCalor');
        const registros = porLinhaHora.filter(r => r.hora !== null && r.hora !== undefined);
        if (!registros.length) {
            alvo.innerHTML = '<p class="text-muted small mb-0">Sem dados suficientes para o mapa de calor.</p>';
            return;
        }

        const horas = [...new Set(registros.map(r => r.hora))].sort((a, b) => a - b);

        const totaisPorLinha = new Map();
        registros.forEach(r => {
            totaisPorLinha.set(r.linha_id, (totaisPorLinha.get(r.linha_id) || 0) + Number(r.passageiros || 0));
        });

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
                if (v === undefined) {
                    return '<td class="heatmap-celula heatmap-vazia">·</td>';
                }
                const alpha = maximo > 0 ? Math.max(0.08, v / maximo) : 0;
                const texto = alpha > 0.55 ? '#ffffff' : '#1f3330';
                return `<td class="heatmap-celula" style="background: rgba(44, 83, 100, ${alpha.toFixed(2)}); color:${texto};" title="${v} passageiros">${fmtInt.format(v)}</td>`;
            }).join('');
            return `<tr><th class="heatmap-linha-col">${nome}</th>${celulas}</tr>`;
        }).join('');

        alvo.innerHTML = `<table class="table table-sm heatmap-tabela mb-0"><thead>${cabecalho}</thead><tbody>${corpo}</tbody></table>`;
    }

    // ------------------------------------------------------------------ auditoria da grade
    function cardResumoAuditoria(rotulo, valor, classe) {
        return `<div class="col-6 col-md-4 col-xl-2">
            <div class="auditoria-numero ${classe || ''}">
                <span>${rotulo}</span><strong>${fmtInt.format(Number(valor || 0))}</strong>
            </div>
        </div>`;
    }

    function renderizarAuditoria(resultado) {
        const resumo = resultado.resumo || {};
        const pendencias = Array.isArray(resultado.pendencias) ? resultado.pendencias : [];
        const diasSemGrade = Array.isArray(resultado.dias_sem_grade) ? resultado.dias_sem_grade : [];
        const modelosMistos = Array.isArray(resultado.modelos_mistos) ? resultado.modelos_mistos : [];
        const naoRealizadas = Array.isArray(resultado.nao_realizadas) ? resultado.nao_realizadas : [];
        const totalAcao = Number(resumo.sem_lancamento || 0) + Number(resumo.lancados_vazios || 0);
        const totalRevisao = Number(resumo.revisar_legado || 0);
        const totalPendencias = totalAcao + totalRevisao;

        document.getElementById('badgeAuditoria').textContent = totalPendencias
            ? `${fmtInt.format(totalPendencias)} para conferir`
            : 'Sem pendências na grade';
        resumoAuditoria.innerHTML = [
            cardResumoAuditoria('Horários esperados', resumo.horarios_esperados),
            cardResumoAuditoria('Com informação', resumo.preenchidos, 'auditoria-ok'),
            cardResumoAuditoria('Sem lançamento', resumo.sem_lancamento, 'auditoria-pendente'),
            cardResumoAuditoria('Lançados vazios', resumo.lancados_vazios, 'auditoria-pendente'),
            cardResumoAuditoria('Revisar legado', resumo.revisar_legado, 'auditoria-revisao'),
            cardResumoAuditoria('Dias sem grade', resumo.dias_sem_grade, 'auditoria-neutro'),
            cardResumoAuditoria('Não realizadas', naoRealizadas.length, 'auditoria-neutro')
        ].join('');

        alertaAuditoria.className = `alert mb-3 ${totalAcao ? 'alert-warning' : totalRevisao ? 'alert-info' : 'alert-success'}`;
        if (totalAcao) {
            alertaAuditoria.textContent = `A auditoria encontrou ${fmtInt.format(resumo.sem_lancamento || 0)} horário(s) sem lançamento e ${fmtInt.format(resumo.lancados_vazios || 0)} lançamento(s) vazio(s). Abra a data e a linha para conferir os campos e corrigir apenas o que estiver pendente.`;
        } else if (totalRevisao) {
            alertaAuditoria.textContent = `Não há pendências simples, mas ${fmtInt.format(totalRevisao)} horário(s) têm correspondência ambígua com lançamentos antigos. Revise antes de criar novos registros para evitar duplicidade.`;
        } else if (Number(resumo.horarios_esperados || 0) === 0) {
            alertaAuditoria.textContent = 'Não há horários de grade cadastrados para este período. A auditoria não consegue avaliar viagens esperadas sem a grade correspondente.';
        } else {
            alertaAuditoria.textContent = 'Todos os horários da grade cadastrada para as datas auditáveis têm informação ou justificativa de não realização. Dias sem grade estão listados separadamente e não foram tratados como pendências.';
        }
        alertaAuditoria.hidden = false;

        if (!pendencias.length) {
            listaPendenciasAuditoria.innerHTML = '';
        } else {
            const grupos = new Map();
            pendencias.forEach(item => {
                const chave = `${item.data}|${item.linha_id}`;
                if (!grupos.has(chave)) {
                    grupos.set(chave, { data: item.data, linhaId: item.linha_id, linha: item.linha, itens: [] });
                }
                grupos.get(chave).itens.push(item);
            });

            listaPendenciasAuditoria.innerHTML = [...grupos.values()].map(grupo => {
                const faltando = grupo.itens.filter(item => item.status === 'SEM LANÇAMENTO').length;
                const vazios = grupo.itens.filter(item => item.status === 'LANÇADO VAZIO').length;
                const revisar = grupo.itens.filter(item => item.status === 'REVISAR LEGADO').length;
                const lista = grupo.itens.map(item => {
                    const statusClasse = item.status === 'SEM LANÇAMENTO'
                        ? 'text-bg-danger'
                        : item.status === 'LANÇADO VAZIO' ? 'text-bg-warning' : 'text-bg-secondary';
                    const horario = item.hora_chegada
                        ? `${item.hora_saida}–${item.hora_chegada}`
                        : item.hora_saida;
                    return `<li>
                        <span><strong>${escaparHtml(horario)}</strong> · Carro ${escaparHtml(item.tabela)} · ${escaparHtml(item.ida_volta)}</span>
                        <span class="badge ${statusClasse}">${escaparHtml(item.status)}</span>
                    </li>`;
                }).join('');
                const podeCorrigir = revisar === 0;
                const link = podeCorrigir
                    ? `<a class="btn btn-sm btn-outline-primary" href="dashboard.html?data=${encodeURIComponent(grupo.data)}&amp;linha_id=${encodeURIComponent(grupo.linhaId)}&amp;auditoria=1&amp;periodo_inicio=${encodeURIComponent(elDataInicio.value)}&amp;periodo_fim=${encodeURIComponent(elDataFim.value)}">Abrir para corrigir</a>`
                    : '<span class="small text-muted">Revise os horários antigos antes de lançar.</span>';
                const contagens = [
                    faltando ? `${fmtInt.format(faltando)} sem lançamento` : '',
                    vazios ? `${fmtInt.format(vazios)} vazios` : '',
                    revisar ? `${fmtInt.format(revisar)} para revisão` : ''
                ].filter(Boolean).join(' · ');

                return `<article class="auditoria-grupo">
                    <div class="auditoria-grupo-cabecalho">
                        <div><strong>${dataInputParaBR(grupo.data)} · ${escaparHtml(grupo.linha)}</strong><small>${contagens}</small></div>
                        ${link}
                    </div>
                    <ul>${lista}</ul>
                </article>`;
            }).join('');
        }

        diasSemGradeAuditoria.innerHTML = diasSemGrade.length
            ? `<div class="alert alert-light border small mt-3 mb-0"><strong>Dias fora da auditoria:</strong> não há grade cadastrada para ${diasSemGrade.length === 1 ? 'este dia' : 'estes dias'} (${diasSemGrade.map(d => dataInputParaBR(d.data)).join(', ')}). Nenhum horário foi classificado como faltante nessas datas.</div>`
            : '';

        modelosMistosAuditoria.innerHTML = modelosMistos.length
            ? `<div class="alert alert-info small mt-3 mb-0"><strong>Atenção a lançamentos de modelos diferentes:</strong> ${modelosMistos.map(item => `${dataInputParaBR(item.data)} · ${escaparHtml(item.linha)} (${item.lancamentos_grade} da grade, ${item.lancamentos_legados} antigos)`).join('; ')}. A correspondência antiga é feita pela hora de saída; confira antes de corrigir qualquer horário listado para revisão.</div>`
            : '';
        if (naoRealizadas.length) {
            modelosMistosAuditoria.insertAdjacentHTML('beforeend', `<div class="alert alert-light border small mt-3"><strong>Não realizadas, justificadas:</strong><ul class="mb-0">${naoRealizadas.map(item =>
                `<li>${dataInputParaBR(item.data)} · ${escaparHtml(item.linha)} · ${escaparHtml(item.hora_saida)}: ${escaparHtml(item.justificativa)}</li>`
            ).join('')}</ul></div>`);
        }
    }

    async function carregarAuditoria(forcarAtualizacao = false) {
        const inicio = elDataInicio.value;
        const fim = elDataFim.value;
        const chave = `${inicio}|${fim}`;
        if (!inicio || !fim || fim < inicio) {
            statusAuditoria.textContent = 'Selecione um período válido antes de executar a auditoria.';
            return;
        }
        if (auditoriaCarregando || (!forcarAtualizacao && chaveAuditoriaCarregada === chave)) return;

        auditoriaCarregando = true;
        statusAuditoria.textContent = 'Comparando a grade com os lançamentos...';
        resumoAuditoria.innerHTML = '';
        alertaAuditoria.hidden = true;
        listaPendenciasAuditoria.innerHTML = '';
        diasSemGradeAuditoria.innerHTML = '';
        modelosMistosAuditoria.innerHTML = '';

        let data;
        let error;
        try {
            ({ data, error } = await window.supabaseClient.rpc('auditar_viagens_com_situacao', {
                p_data_inicio: inicio,
                p_data_fim: fim
            }));
            if (error?.code === 'PGRST202' && /auditar_viagens_com_situacao/.test(error.message || '')) {
                ({ data, error } = await window.supabaseClient.rpc('auditar_lancamentos_financeiros', {
                    p_data_inicio: inicio, p_data_fim: fim
                }));
            }
        } catch (falha) {
            error = falha;
        } finally {
            auditoriaCarregando = false;
        }

        if (error) {
            console.error('Falha na auditoria da grade:', error);
            document.getElementById('badgeAuditoria').textContent = 'Auditoria indisponível';
            alertaAuditoria.className = 'alert alert-danger mb-3';
            alertaAuditoria.textContent = error.code === 'PGRST202'
                ? 'A função de auditoria ainda não está no Supabase. Execute a versão atualizada de supabase/indicadores_financeiros.sql no SQL Editor e atualize o schema cache.'
                : `Não foi possível executar a auditoria: ${error.message || 'erro de comunicação com o Supabase'}`;
            alertaAuditoria.hidden = false;
            statusAuditoria.textContent = '';
            return;
        }

        chaveAuditoriaCarregada = chave;
        renderizarAuditoria(data || {});
        statusAuditoria.textContent = `Auditoria atualizada para ${dataInputParaBR(inicio)} a ${dataInputParaBR(fim)}.`;
    }

    // ------------------------------------------------------------------ eventos
    btnAuditoria.addEventListener('click', async () => {
        const abrir = painelAuditoria.hidden;
        painelAuditoria.hidden = !abrir;
        btnAuditoria.setAttribute('aria-expanded', String(abrir));
        if (abrir) {
            await carregarAuditoria();
        }
    });

    document.getElementById('btnAplicar').addEventListener('click', async () => {
        const inicio = elDataInicio.value;
        const fim = elDataFim.value;
        if (!inicio || !fim) {
            window.alert('Informe a data inicial e a data final.');
            return;
        }
        if (fim < inicio) {
            window.alert('A data final não pode ser anterior à data inicial.');
            return;
        }
        chaveAuditoriaCarregada = '';
        document.getElementById('badgeAuditoria').textContent = 'Conferir período';
        if (auditoriaSomente) {
            await carregarAuditoria(true);
            return;
        }
        if (!painelAuditoria.hidden) {
            carregarAuditoria(true);
        }
        carregar(inicio, fim, elLinha.value || null);
    });

    if (!auditoriaSomente) {
        document.addEventListener('click', (event) => {
            if (event.target.closest('#btnEditarSubsidio')) {
                document.getElementById('campoSubsidio').value = subsidioValor || '';
                document.getElementById('campoSomarSubsidio').checked = subsidioSomado;
                document.getElementById('statusSubsidio').textContent = '';
                bootstrap.Modal.getOrCreateInstance(document.getElementById('modalSubsidio')).show();
                return;
            }
            if (event.target.closest('#btnSomarSubsidio')) {
                subsidioSomado = !subsidioSomado;
                salvarSubsidio(subsidioValor, subsidioSomado, true);
                return;
            }
            if (event.target.closest('#btnSalvarSubsidio')) {
                const valor = Number(document.getElementById('campoSubsidio').value || 0);
                const somar = document.getElementById('campoSomarSubsidio').checked;
                if (!(valor >= 0)) {
                    document.getElementById('statusSubsidio').textContent = 'Informe um valor válido, igual ou maior que zero.';
                    return;
                }
                salvarSubsidio(valor, somar, false);
            }
        });
        try {
            await carregarSubsidio();
        } catch (error) {
            console.error('Falha ao carregar o subsídio:', error);
        }
    }

    async function salvarSubsidio(valor, somar, silencioso) {
        const statusEl = document.getElementById('statusSubsidio');
        const botaoSalvar = document.getElementById('btnSalvarSubsidio');
        if (statusEl) statusEl.textContent = 'Salvando...';
        if (botaoSalvar) botaoSalvar.disabled = true;
        const { error } = await window.supabaseClient.rpc('salvar_subsidio', {
            p_valor: valor,
            p_somar: somar
        });
        if (botaoSalvar) botaoSalvar.disabled = false;
        if (error) {
            if (statusEl) statusEl.textContent = 'Não foi possível salvar (confira supabase/indicadores_subsidio.sql).';
            return;
        }
        subsidioValor = valor;
        subsidioSomado = somar;
        if (ultimoResumo) renderizarKpis(ultimoResumo);
        if (statusEl) statusEl.textContent = 'Subsídio salvo.';
        if (!silencioso) {
            const modal = bootstrap.Modal.getInstance(document.getElementById('modalSubsidio'));
            if (modal) modal.hide();
        }
    }

    if (!auditoriaSomente) {
        try {
            await carregarLinhasFiltro();
        } catch (error) {
            console.error('Falha ao carregar linhas do filtro:', error);
        }
        await carregar(elDataInicio.value, elDataFim.value, elLinha.value || null);
    }
    if (auditoriaSomente || parametrosPagina.get('abrir_auditoria') === '1') {
        painelAuditoria.hidden = false;
        btnAuditoria.setAttribute('aria-expanded', 'true');
        await carregarAuditoria();
    }
});
