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

    const graficos = {};
    const fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
    const fmtDec = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
    const fmtMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
    const CORES = { principal: '#2c5364', destaque: '#4facfe', verde: '#3c8175', ambar: '#d99b28', vermelho: '#c8543b' };

    const dataParaInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dataInputParaBR = (iso) => iso ? iso.split('-').reverse().join('/') : '';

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
        if (erroHorariosReceita) {
            console.error('Não foi possível carregar receita por horário:', erroHorariosReceita);
            elAviso.textContent = 'Os demais dados foram carregados, mas a receita por horário depende da implantação de supabase/linhas_relatorio_horarios.sql.';
            elAviso.hidden = false;
        } else {
            elAviso.hidden = true;
        }
        elStatus.textContent = `Fonte única: financeiro_v1 · ${fmtInt.format((dadosAtuais.linhas || []).length)} linha(s).`;

        const selecaoAtual = elLinha.value;
        elLinha.innerHTML = (dadosAtuais.linhas || []).map(l =>
            `<option value="${l.linha_id}">${l.linha}</option>`).join('');
        if (selecaoAtual && [...elLinha.options].some(o => o.value === selecaoAtual)) {
            elLinha.value = selecaoAtual;
        }
        renderizar();
    }

    function renderizar() {
        const lista = dadosAtuais?.linhas || [];
        const l = lista.find(x => String(x.linha_id) === elLinha.value);
        elSelo.textContent = `Período: ${dataInputParaBR(elDataInicio.value)} a ${dataInputParaBR(elDataFim.value)}`;
        if (!l) {
            document.getElementById('kpisLinha').innerHTML = '<p class="text-muted">Nenhum dado para esta linha no período.</p>';
            document.getElementById('tabelaHorarios').innerHTML = '';
            document.getElementById('insightReceitaTitulo').textContent = 'Sem dados';
            document.getElementById('insightReceitaValor').textContent = '—';
            document.getElementById('insightReceitaDetalhe').textContent = 'Selecione uma linha com receita';
            Object.values(graficos).forEach(g => g && g.destroy());
            return;
        }

        const totalPassageiros = lista.reduce((soma, x) => soma + Number(x.passageiros), 0);
        const totalReceita = lista.reduce((soma, x) => soma + Number(x.receita), 0);
        const totalKm = lista.reduce((soma, x) => soma + Number(x.km), 0);
        const ranking = lista.filter(x => Number(x.viagens) > 0)
            .slice()
            .sort((a, b) => Number(b.media_passageiros_viagem) - Number(a.media_passageiros_viagem));
        const posicao = ranking.findIndex(x => String(x.linha_id) === String(l.linha_id)) + 1;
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
            ['Ranking por passageiros/viagem', `${posicao}º`, `${fmtDec.format(l.media_passageiros_viagem)} por viagem · de ${ranking.length} linha(s)`, true],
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

        const porHora = (dadosHorariosReceita[String(l.linha_id)] || l.por_hora || [])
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

        document.getElementById('tabelaHorarios').innerHTML = porHora.map(h => {
            const km = Number(h.km);
            const ipk = km > 0 ? Number(h.passageiros) / km : 0;
            const temReceita = h.receita !== undefined && h.receita !== null;
            const receita = temReceita ? Number(h.receita) : null;
            const receitaPorKm = receita !== null && km > 0 ? receita / km : null;
            return `<tr><td>${String(h.hora).padStart(2, '0')}h</td><td class="text-end">${fmtInt.format(h.passageiros)}</td><td class="text-end">${fmtDec.format(km)}</td><td class="text-end">${fmtDec.format(ipk)}</td><td class="text-end">${receita !== null ? fmtMoeda.format(receita) : '—'}</td><td class="text-end">${receitaPorKm !== null ? fmtMoeda.format(receitaPorKm) : '—'}</td></tr>`;
        }).join('');

        const obs = dadosAtuais?.observacoes?.[l.linha_id];
        elObs.value = obs?.texto || '';
        elStatusObs.textContent = obs?.atualizado_em ? `Atualizado em ${new Date(obs.atualizado_em).toLocaleString('pt-BR')}` : '';
    }

    document.getElementById('btnAplicar').addEventListener('click', carregar);
    elLinha.addEventListener('change', renderizar);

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