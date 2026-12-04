document.addEventListener('DOMContentLoaded', () => {
    if (typeof window.supabaseClient === 'undefined') {
        console.error("Erro crítico: supabaseClient não foi inicializado.");
        return;
    }

    // Variáveis do sistema
    let usuarioLogado = null;
    let setorUsuario = '';
let idLancamentoEdicao = null;
    let trechosLancamento = [];
    let sequenciaCarregamentoViagens = 0;
    let sequenciaCarregamentoTabela = 0;
    let consultaTabela = null;
    let carregandoTabela = false;
    let tarifasLancamento = null;
    let modoEdicaoEscalaAntiga = false;
    let modoCorrecaoAuditoria = false;
    let lancamentosCarregados = [];

    const NOMES_TIPO_DIA = { 1: 'Úteis', 2: 'Sábado', 3: 'Domingo' };
    const TIPOS_DIA_POR_DIA_SEMANA = { 0: 3, 6: 2 };
    const ROTULOS_GRATUIDADE = [
        { campo: 'qtd_idoso', rotulo: 'IDOSO', idFormulario: 'vIdoso' },
        { campo: 'qtd_pne', rotulo: 'PNE', idFormulario: 'vPne' },
        { campo: 'qtd_pne_ac', rotulo: 'PNE AC', idFormulario: 'vPneAc' },
        { campo: 'qtd_policia', rotulo: 'POLÍCIA', idFormulario: 'vPolicia' },
        { campo: 'qtd_correio', rotulo: 'CORREIO', idFormulario: 'vCorreio' },
        { campo: 'qtd_func', rotulo: 'FUNC', idFormulario: 'vFunc' }
    ];
    const CAMPOS_GRATUIDADE = ROTULOS_GRATUIDADE.map(item => item.campo);

    // Detalhamento da gratuidade por categoria está DESATIVADO por enquanto.
    // O total é digitado em um único campo (gratuidade_total). Mantido para uso futuro.
    const EXIBIR_GRATUIDADE_DETALHADA = false;

    function tipoDiaPorData(dataIso) {
        const diaSemana = new Date(`${dataIso}T00:00:00`).getDay();
        return TIPOS_DIA_POR_DIA_SEMANA[diaSemana] || 1;
    }

    // ==========================================
    // 1. INICIALIZAÇÃO E VERIFICAÇÃO DE PERFIL
    // ==========================================
    async function iniciarSistema() {
        const context = await window.requireModuleAccess('financeiro');
        if (!context) {
            return;
        }

        usuarioLogado = context.session.user;
        setorUsuario = context.sector;
        document.getElementById('infoUsuario').textContent = `${context.profile.nome || usuarioLogado.email} - ${setorUsuario}`;
        configurarTela(setorUsuario);

        await carregarLinhas();
        await carregarTarifas();
        const parametros = new URLSearchParams(window.location.search);
        const dataAuditoria = parametros.get('data');
        const linhaAuditoria = parametros.get('linha_id');
        if (parametros.get('auditoria') === '1'
            && ['Administração', 'Financeiro', 'TI'].includes(setorUsuario)
            && /^\d{4}-\d{2}-\d{2}$/.test(dataAuditoria || '')
            && linhaAuditoria
            && [...document.getElementById('linha').options].some(option => option.value === linhaAuditoria)) {
            modoCorrecaoAuditoria = true;
            document.getElementById('dataOp').value = dataAuditoria;
            document.getElementById('linha').value = linhaAuditoria;
            document.getElementById('tituloPagina').textContent = 'Corrigir pendências da auditoria';
            document.getElementById('bannerModoAuditoria').hidden = false;
            const periodoInicio = parametros.get('periodo_inicio');
            const periodoFim = parametros.get('periodo_fim');
            const voltarAuditoria = document.getElementById('linkVoltarAuditoria');
            if (/^\d{4}-\d{2}-\d{2}$/.test(periodoInicio || '')
                && /^\d{4}-\d{2}-\d{2}$/.test(periodoFim || '')
                && periodoFim >= periodoInicio) {
                voltarAuditoria.href = `indicadores.html?inicio=${encodeURIComponent(periodoInicio)}&fim=${encodeURIComponent(periodoFim)}&abrir_auditoria=1`;
            }
            await carregarViagensLancamento();
        }
        if (setorUsuario === 'Operacional') {
            window.mostrarAba('tabela');
        }
    }

    // ==========================================
    // CARREGAR AS TARIFAS (PARA O INDICADOR R$ / KM)
    // ==========================================
    async function carregarTarifas() {
        if (setorUsuario === 'Operacional') return;

        const { data, error } = await window.supabaseClient.rpc('obter_tarifas_lancamento_publico');
        if (error) {
            console.error('Não foi possível carregar as tarifas. Execute a migração horarios_operacao.sql no SQL Editor.', error);
            return;
        }
        if (data) {
            tarifasLancamento = {
                comum: Number(data.comum || 0),
                escolar: Number(data.escolar || 0),
                vt: Number(data.vt || 0),
                pagantes: Number(data.pagantes || 0)
            };
        }
    }

    // ==========================================
    // 2. CARREGAR AS LINHAS DO BANCO NOS SELECTS
    // ==========================================
    async function carregarLinhas() {
        const { data, error } = await window.supabaseClient.from('linhas').select('id, nome').order('nome');
        const selectLinha = document.getElementById('linha');
        const filtroLinha = document.getElementById('filtroLinha');
        
        if (error) {
            console.error("Erro ao buscar linhas:", error);
            return;
        }

        if (data) {
            if (selectLinha) {
                selectLinha.innerHTML = '<option value="" selected disabled>Selecione uma linha...</option>';
                data.forEach(linha => {
                    selectLinha.innerHTML += `<option value="${linha.id}">${linha.nome}</option>`;
                });
            }

            if (filtroLinha) {
                filtroLinha.innerHTML = '<option value="" selected>Todas as Linhas</option>';
                data.forEach(linha => {
                    filtroLinha.innerHTML += `<option value="${linha.id}">${linha.nome}</option>`;
                });
            }
        }
    }

    function escaparHtml(valor) {
        return String(valor ?? '').replace(/[&<>"']/g, caractere => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[caractere]);
    }

    function formatarHoraLancamento(hora) {
        return hora ? String(hora).slice(0, 5) : '--:--';
    }

    function calcularValoresViagem(linhaViagem) {
        const detalhe = document.querySelector(`#listaViagens tr[data-detalhe-de="${linhaViagem.dataset.horarioOperacaoId}"]`);
        const escopo = detalhe ? [linhaViagem, detalhe] : [linhaViagem];
        const valores = {};
        escopo.forEach(elemento => {
            [...elemento.querySelectorAll('[data-campo]')].forEach(campo => {
                valores[campo.dataset.campo] = campo.dataset.campo === 'justificativa_nao_realizada'
                    ? campo.value.trim() : Number(campo.value || 0);
            });
        });
        valores.confirmar_sem_passageiros = linhaViagem.querySelector('[data-confirmar-improdutiva]')?.checked === true;
        return valores;
    }

    function linhaViagemAlterada(linha) {
        const confirmacao = linha.querySelector('[data-confirmar-improdutiva]');
        return linha.querySelector('[data-auditoria-confirmar]')?.checked
            || (confirmacao && confirmacao.checked !== (confirmacao.dataset.originalChecked === 'true'))
            || [...linha.querySelectorAll('[data-campo]')].some(campo =>
                campo.dataset.campo === 'justificativa_nao_realizada'
                    ? campo.value.trim() !== (campo.dataset.originalValue || '').trim()
                    : Number(campo.value || 0) !== Number(campo.dataset.originalValue || 0));
    }

    function mostrarEdicaoEscalaAntiga(lancamentoSelecionado) {
        const lista = document.getElementById('listaViagens');
        const camposLegado = document.getElementById('camposLancamentoLegado');
        const status = document.getElementById('statusViagens');
        const registros = lancamentosCarregados
            .filter(item => !item.horario_operacao_id && (item.escala_id || item.hora_inicio || item.hora_fim))
            .reduce((itens, item) => {
                if (!itens.some(atual => atual.id === item.id)) itens.push(item);
                return itens;
            }, []);
        if (!registros.some(item => item.id === lancamentoSelecionado.id)) {
            registros.push(lancamentoSelecionado);
        }
        registros.sort((a, b) => String(a.hora_inicio || '').localeCompare(String(b.hora_inicio || '')));

        const entrada = (campo, valor, hora) => `<input class="form-control form-control-sm" type="number" step="0.01" data-campo="${campo}" value="${Number(valor || 0)}" aria-label="${campo} do horário ${escaparHtml(hora)}">`;
        const quantidade = (campo, valor, hora) => `<input class="form-control form-control-sm" type="number" min="0" step="1" data-campo="${campo}" value="${Number(valor || 0)}" aria-label="${campo} do horário ${escaparHtml(hora)}">`;
        const grat = (campo, valor, hora) => `<input class="form-control form-control-sm" type="number" min="0" step="1" style="width:5.5rem" data-campo="${campo}" value="${Number(valor || 0)}" aria-label="${campo} do horário ${escaparHtml(hora)}">`;

        modoEdicaoEscalaAntiga = true;
        lista.innerHTML = `<div class="table-responsive"><table class="table table-sm table-bordered align-middle mb-0">
            <thead class="table-light"><tr>
                <th>Horário original da escala</th><th>Motorista (qtd.)</th><th>Excesso (R$)</th>
                <th>Comum (R$)</th><th>Escolar (R$)</th><th>VT (R$)</th><th>Gratuidade</th><th>KM</th>
            </tr></thead><tbody>${registros.map(lancamento => {
                const hora = `${formatarHoraLancamento(lancamento.hora_inicio)} - ${formatarHoraLancamento(lancamento.hora_fim)}`;
                const camposGratuidade = ROTULOS_GRATUIDADE.map(({ campo, rotulo }) =>
                    `<div class="me-2 mb-1"><label class="form-label small mb-0 d-block">${rotulo}</label>${grat(campo, lancamento[campo], hora)}</div>`
                ).join('');
                return `<tr data-lancamento-antigo-id="${escaparHtml(lancamento.id)}">
                    <td class="text-nowrap">${escaparHtml(hora)}</td>
                    <td>${quantidade('quantidade_motorista', lancamento.quantidade_motorista, hora)}</td>
                    <td>${entrada('valor_excesso', lancamento.valor_excesso, hora)}</td>
                    <td>${entrada('comum', lancamento.comum, hora)}</td>
                    <td>${entrada('escolar', lancamento.escolar, hora)}</td>
                    <td>${entrada('vt', lancamento.vt, hora)}</td>
                    <td>
                        ${quantidade('gratuidade_total', lancamento.gratuidade_total, hora)}
                        ${EXIBIR_GRATUIDADE_DETALHADA ? `<div class="d-flex flex-wrap align-items-center mt-1">${camposGratuidade}<div class="mb-1"><label class="form-label small mb-0 d-block">TOTAL</label><span class="badge text-bg-primary" data-gratuidade-antigo-total>0</span></div></div>` : ''}
                    </td>
                    <td>${entrada('km_rodado', lancamento.km_rodado, hora)}</td>
                </tr>`;
            }).join('')}</tbody></table></div>`;
        if (EXIBIR_GRATUIDADE_DETALHADA) {
            [...lista.querySelectorAll('tr[data-lancamento-antigo-id]')].forEach(linha => {
                const total = CAMPOS_GRATUIDADE.reduce((soma, campo) => {
                    const campoInput = linha.querySelector(`[data-campo="${campo}"]`);
                    return soma + Number(campoInput ? campoInput.value : 0);
                }, 0);
                const badge = linha.querySelector('[data-gratuidade-antigo-total]');
                if (badge) badge.textContent = total;
            });
            if (!lista.dataset.gratuidadeAntigaAcoes) {
                lista.addEventListener('input', event => {
                    if (!CAMPOS_GRATUIDADE.includes(event.target.dataset.campo)) return;
                    const linha = event.target.closest('tr[data-lancamento-antigo-id]');
                    if (!linha) return;
                    const total = CAMPOS_GRATUIDADE.reduce((soma, campo) => {
                        const campoInput = linha.querySelector(`[data-campo="${campo}"]`);
                        return soma + Number(campoInput ? campoInput.value : 0);
                    }, 0);
                    const badge = linha.querySelector('[data-gratuidade-antigo-total]');
                    if (badge) badge.textContent = total;
                });
                lista.dataset.gratuidadeAntigaAcoes = 'true';
            }
        }
        camposLegado.style.display = 'none';
        document.getElementById('kmRodado').required = false;
        document.getElementById('btnSalvarLancamento').textContent = 'Atualizar Lançamento';
        status.textContent = `Editando ${registros.length} horário(s) já lançados na escala para esta data e linha. Os registros serão atualizados individualmente, sem redistribuição para os trechos novos.`;
    }

    function atualizarResumoTrecho(linhaViagem) {
        const detalhe = document.querySelector(`#listaViagens tr[data-detalhe-de="${linhaViagem.dataset.horarioOperacaoId}"]`);
        if (!detalhe) return;

        const valores = calcularValoresViagem(linhaViagem);
        const tarifas = tarifasLancamento || { comum: 0, escolar: 0, vt: 0, pagantes: 0 };
        const total = valores.quantidade_comum * tarifas.comum
            + valores.quantidade_escolar * tarifas.escolar
            + valores.quantidade_vt * tarifas.vt
            + valores.quantidade_motorista * tarifas.pagantes
            + valores.valor_excesso;
        const km = valores.km_rodado;
        const rsPorKm = km > 0 ? total / km : 0;
        const cor = (tarifas.vt || 0) > 0 ? (rsPorKm >= tarifas.vt ? 'text-success' : 'text-danger') : '';

        const resumo = detalhe.querySelector('[data-resumo-trecho]');
        resumo.innerHTML = `Total do trecho: <strong>R$ ${total.toFixed(2)}</strong>`
            + ` &middot; KM: ${km.toFixed(2)}`
            + ` &middot; <span class="${cor}">R$ / km: <strong>R$ ${rsPorKm.toFixed(2)}</strong></span>`;

        const totalGratuidade = Number(valores.gratuidade_total || 0);
        const totalPassageiros = Number(valores.quantidade_motorista || 0)
            + Number(valores.quantidade_comum || 0)
            + Number(valores.quantidade_escolar || 0)
            + Number(valores.quantidade_vt || 0)
            + totalGratuidade;
        const totalTrecho = linhaViagem.querySelector('[data-gratuidade-total]');
        if (totalTrecho) totalTrecho.textContent = totalGratuidade;
        const totalPassageirosEl = linhaViagem.querySelector('[data-total-passageiro]');
        if (totalPassageirosEl) totalPassageirosEl.textContent = totalPassageiros;
        const justificativa = linhaViagem.querySelector('[data-justificativa-container]');
        const confirmacao = linhaViagem.querySelector('[data-confirmacao-container]');
        const situacao = linhaViagem.querySelector('[data-situacao-trecho]');
        if (justificativa) justificativa.hidden = km !== 0;
        if (confirmacao) confirmacao.hidden = km <= 0 || totalPassageiros > 0;
        if (situacao) {
            situacao.textContent = km === 0 ? 'Não realizada: justifique abaixo'
                : totalPassageiros === 0 ? 'Sem passageiros: confirme a realização' : 'Realizada';
        }
    }

    async function carregarViagensLancamento() {
        const lista = document.getElementById('listaViagens');
        const status = document.getElementById('statusViagens');
        const dataOp = document.getElementById('dataOp').value;
        const linhaId = document.getElementById('linha').value;
        const sequencia = ++sequenciaCarregamentoViagens;
        const botaoSalvar = document.getElementById('btnSalvarLancamento');
        trechosLancamento = [];
        lancamentosCarregados = [];

        if (!lista || !dataOp || !linhaId) {
            if (lista) lista.innerHTML = '';
            if (botaoSalvar) botaoSalvar.disabled = false;
            if (status) status.textContent = 'Selecione a data e a linha para carregar os trechos da grade operacional.';
            return;
        }

        const tipoDiaId = tipoDiaPorData(dataOp);
        lista.innerHTML = '';
        if (botaoSalvar) botaoSalvar.disabled = true;
        if (status) status.textContent = 'Carregando trechos da grade...';
        const [resultadoHorarios, resultadoLancamentos] = await Promise.all([
            window.supabaseClient.from('horarios_operacao')
                .select('id, tabela, ida_volta, horario_saida, horario_chegada, local_saida, local_chegada, distancia_km')
                .eq('linha_id', Number(linhaId))
                .eq('tipo_dia_id', tipoDiaId)
                .order('horario_saida'),
            window.supabaseClient.rpc('listar_lancamentos_dashboard', {
                p_linha_id: Number(linhaId),
                p_data_inicio: dataOp,
                p_data_fim: dataOp
            })
        ]);

        if (sequencia !== sequenciaCarregamentoViagens) return;
        if (resultadoHorarios.error) {
            console.error('Erro ao carregar a grade operacional:', resultadoHorarios.error);
            document.getElementById('camposLancamentoLegado').style.display = 'none';
            if (status) status.textContent = 'Não foi possível carregar os trechos da grade. Execute a migração horarios_operacao.sql no SQL Editor.';
            return;
        }
        if (resultadoLancamentos.error) {
            console.error('Erro ao carregar lançamentos por viagem:', resultadoLancamentos.error);
            document.getElementById('camposLancamentoLegado').style.display = 'none';
            if (status) status.textContent = 'Não foi possível conferir os lançamentos existentes. Atualize a tela e tente novamente.';
            return;
        }

        lancamentosCarregados = resultadoLancamentos.data || [];
        const lancamentosPorTrecho = new Map(lancamentosCarregados
            .filter(item => item.horario_operacao_id)
            .map(item => [String(item.horario_operacao_id), item]));
        trechosLancamento = resultadoHorarios.data || [];
        const trechosPorSaida = new Map();
        trechosLancamento.forEach(trecho => {
            const hora = formatarHoraLancamento(trecho.horario_saida);
            trechosPorSaida.set(hora, (trechosPorSaida.get(hora) || 0) + 1);
        });
        const legadosPorSaida = new Map();
        lancamentosCarregados.filter(item => !item.horario_operacao_id && item.hora_inicio).forEach(item => {
            const hora = formatarHoraLancamento(item.hora_inicio);
            if (!legadosPorSaida.has(hora)) legadosPorSaida.set(hora, []);
            legadosPorSaida.get(hora).push(item);
        });

        if (setorUsuario === 'Operacional') {
            trechosLancamento = [];
            lista.innerHTML = '';
            document.getElementById('camposLancamentoLegado').style.display = 'block';
            document.getElementById('kmRodado').required = true;
            if (botaoSalvar) botaoSalvar.disabled = false;
            if (status) status.textContent = 'Use os campos operacionais para complementar o lançamento.';
            return;
        }

        const nomeTipoDia = NOMES_TIPO_DIA[tipoDiaId] || 'Úteis';

        if (trechosLancamento.length === 0) {
            lista.innerHTML = '';
            document.getElementById('camposLancamentoLegado').style.display = 'block';
            document.getElementById('kmRodado').required = true;
            document.getElementById('btnSalvarLancamento').textContent = 'Salvar Lançamento';
            if (botaoSalvar) botaoSalvar.disabled = false;
            if (status) status.textContent = `Não há trechos cadastrados na grade para esta linha no dia ${nomeTipoDia}. Use os campos abaixo.`;
            return;
        }

        document.getElementById('camposLancamentoLegado').style.display = 'none';
        document.getElementById('kmRodado').required = false;
        document.getElementById('btnSalvarLancamento').textContent = 'Salvar trechos alterados ou confirmados';
        if (botaoSalvar) botaoSalvar.disabled = false;
        if (status) status.textContent = modoCorrecaoAuditoria
            ? `${trechosLancamento.length} trechos da grade carregados (${nomeTipoDia}). Altere os dados pendentes ou marque explicitamente uma viagem sem passageiros; somente essas linhas serão gravadas.`
            : `${trechosLancamento.length} trechos da grade (${nomeTipoDia}). O KM previsto é uma sugestão: confirme cada viagem sem passageiros. KM zero exige justificativa. Somente trechos alterados ou confirmados serão gravados.`;
        lista.innerHTML = `<div class="table-responsive"><table class="table table-sm table-bordered align-middle mb-0">
            <thead class="table-light"><tr>${modoCorrecaoAuditoria ? '<th>Incluir</th>' : ''}
                <th>Carro</th><th>Sentido</th><th>Saída - Chegada</th><th>Rota</th>
                <th>Motorista (qtd.)</th><th>Excesso (R$)</th>
                <th>Comum (qtd.)</th><th>Escolar (qtd.)</th><th>VT (qtd.)</th>
                <th>Gratuidade</th><th>Total Passageiro</th><th>KM realizado / Situação</th>
            </tr></thead><tbody>${trechosLancamento.map(trecho => {
                const id = String(trecho.id);
                const horaSaida = formatarHoraLancamento(trecho.horario_saida);
                const legadosNoHorario = legadosPorSaida.get(horaSaida) || [];
                const lancamento = lancamentosPorTrecho.get(id)
                    || (trechosPorSaida.get(horaSaida) === 1 && legadosNoHorario.length === 1 ? legadosNoHorario[0] : {})
                    || {};
                const kmValor = lancamento.km_rodado != null ? lancamento.km_rodado : trecho.distancia_km;
                const entrada = (campo, valor) => {
                    const inicial = Number(valor || 0);
                    return `<input class="form-control form-control-sm" type="number" min="0" step="0.01" data-campo="${campo}" data-original-value="${inicial}" value="${inicial}" aria-label="${campo} do trecho ${horaSaida}">`;
                };
                const quantidade = (campo, valor) => {
                    const inicial = Number(valor || 0);
                    return `<input class="form-control form-control-sm" type="number" min="0" step="1" data-campo="${campo}" data-original-value="${inicial}" value="${inicial}" aria-label="${campo} do trecho ${horaSaida}">`;
                };
                const gratInput = (campo, valor) => {
                    const inicial = Number(valor || 0);
                    return `<input class="form-control form-control-sm" type="number" min="0" step="1" style="width:5.5rem" data-campo="${campo}" data-original-value="${inicial}" value="${inicial}" aria-label="${campo} do trecho ${horaSaida}">`;
                };
                const sentido = trecho.ida_volta === 'IDA' ? 'primary' : 'secondary';
                const camposGratuidade = ROTULOS_GRATUIDADE.map(({ campo, rotulo }) =>
                    `<div class="me-3"><label class="form-label small mb-0">${rotulo}</label>${gratInput(campo, lancamento[campo])}</div>`
                ).join('');
                return `<tr class="trecho-linha" role="button" style="cursor:pointer" title="Clique para ver o R$ / km" data-horario-operacao-id="${escaparHtml(id)}" data-lancamento-id="${escaparHtml(lancamento.id || '')}">
                    ${modoCorrecaoAuditoria ? `<td><input class="form-check-input" type="checkbox" data-auditoria-confirmar aria-label="Incluir horário ${horaSaida} na correção"></td>` : ''}
                    <th class="text-nowrap">Carro ${escaparHtml(trecho.tabela)}</th>
                    <td><span class="badge text-bg-${sentido}">${escaparHtml(trecho.ida_volta)}</span></td>
                    <td class="text-nowrap">${escaparHtml(formatarHoraLancamento(trecho.horario_saida))} - ${escaparHtml(formatarHoraLancamento(trecho.horario_chegada))}</td>
                    <td class="small">${escaparHtml(trecho.local_saida || '')} &rarr; ${escaparHtml(trecho.local_chegada || '')}</td>
                    <td>${quantidade('quantidade_motorista', lancamento.quantidade_motorista)}</td>
                    <td>${entrada('valor_excesso', lancamento.valor_excesso)}</td>
                    <td>${quantidade('quantidade_comum', lancamento.quantidade_comum)}</td>
                    <td>${quantidade('quantidade_escolar', lancamento.quantidade_escolar)}</td>
                    <td>${quantidade('quantidade_vt', lancamento.quantidade_vt)}</td>
                    <td>${quantidade('gratuidade_total', lancamento.gratuidade_total)}</td>
                    <td><span class="badge text-bg-secondary" data-total-passageiro>0</span></td>
                    <td style="min-width:15rem">
                        ${entrada('km_rodado', kmValor)}
                        <small class="d-block text-muted">Previsto na rota: ${Number(trecho.distancia_km || 0).toFixed(2)} km</small>
                        <small class="d-block" data-situacao-trecho></small>
                        <label class="small mt-1" data-confirmacao-container>
                            <input type="checkbox" class="form-check-input" data-confirmar-improdutiva
                                data-original-checked="${lancamento.situacao_viagem === 'improdutiva'}"
                                ${lancamento.situacao_viagem === 'improdutiva' ? 'checked' : ''}>
                            Confirmo: realizada sem passageiros
                        </label>
                        <label class="small mt-1" data-justificativa-container hidden>
                            Motivo da não realização
                            <textarea class="form-control form-control-sm" rows="2" maxlength="1000"
                                data-campo="justificativa_nao_realizada"
                                data-original-value="${escaparHtml(lancamento.justificativa_nao_realizada || '')}"
                                aria-label="Justificativa do trecho ${horaSaida}">${escaparHtml(lancamento.justificativa_nao_realizada || '')}</textarea>
                        </label>
                    </td>
                </tr>
                <tr data-detalhe-de="${escaparHtml(id)}" class="table-light" style="display:none"><td colspan="${modoCorrecaoAuditoria ? 13 : 12}">
                    <div class="small text-muted mb-2" data-resumo-trecho></div>
                    ${EXIBIR_GRATUIDADE_DETALHADA ? `<div class="d-flex flex-wrap align-items-end">${camposGratuidade}<div class="me-3"><label class="form-label small mb-0 d-block">TOTAL GRATUIDADE</label><span class="badge text-bg-primary" data-gratuidade-detalhe-total>0</span></div></div>` : ''}
                </td></tr>`;
            }).join('')}</tbody></table></div>`;

        [...lista.querySelectorAll('tr[data-horario-operacao-id]')].forEach(atualizarResumoTrecho);

        if (!lista.dataset.trechoAcoes) {
            lista.addEventListener('click', event => {
                if (event.target.closest('input, textarea, select, button, a, label')) return;
                const linhaViagem = event.target.closest('tr[data-horario-operacao-id]');
                if (!linhaViagem) return;
                const detalhe = document.querySelector(`#listaViagens tr[data-detalhe-de="${linhaViagem.dataset.horarioOperacaoId}"]`);
                if (!detalhe) return;
                const abrir = detalhe.style.display === 'none';
                detalhe.style.display = abrir ? '' : 'none';
            });
            lista.addEventListener('input', event => {
                const linhaDetalhe = event.target.closest('tr[data-detalhe-de]');
                const linhaViagem = event.target.closest('tr[data-horario-operacao-id]')
                    || (linhaDetalhe ? document.querySelector(`#listaViagens tr[data-horario-operacao-id="${linhaDetalhe.dataset.detalheDe}"]`) : null);
                if (linhaViagem) atualizarResumoTrecho(linhaViagem);
            });
            lista.dataset.trechoAcoes = 'true';
        }
    }

    // ==========================================
    // 3. CONTROLE DE PERMISSÕES NA TELA
    // ==========================================
    function configurarTela(setor) {
        const camposFin = document.getElementById('camposFinanceiros');
        const camposBilhetagem = document.getElementById('camposBilhetagem');
        const camposGratuidade = document.getElementById('camposGratuidade');
        const linkTabela = document.getElementById('linkTabela');
        const linkLancamento = document.getElementById('linkLancamento');
        const linkIndicadores = document.getElementById('linkIndicadores');
        const operacional = setor === 'Operacional';

        if (linkIndicadores) linkIndicadores.style.display = ['Administração', 'TI'].includes(setor) ? 'block' : 'none';
        if(linkTabela) linkTabela.style.display = 'block';
        if (linkLancamento) linkLancamento.style.display = operacional ? 'none' : '';

        if (['Administração', 'Financeiro', 'TI'].includes(setor)) {
            if(camposFin) camposFin.style.display = 'block';
            if (linkTabela) {
                const rotulo = linkTabela.querySelector('.rotulo');
                if (rotulo) rotulo.textContent = 'Ver Todos';
            }
        } else {
            if(camposFin) camposFin.style.display = 'none';
            if (linkTabela) {
                const rotulo = linkTabela.querySelector('.rotulo');
                if (rotulo) rotulo.textContent = 'Todos os Lançamentos';
            }
        }

        if (camposBilhetagem) {
            camposBilhetagem.style.display = operacional ? 'none' : '';
        }

        if (camposGratuidade) {
            camposGratuidade.style.display = operacional ? 'none' : '';
        }

        const botaoSalvar = document.querySelector('#formLancamento button[type="submit"]');
        if (botaoSalvar) {
            botaoSalvar.textContent = operacional ? 'Salvar Complementação' : 'Salvar Lançamento';
        }

        const campoData = document.getElementById('dataOp');
        if (campoData) {
            campoData.readOnly = operacional;
        }

        const cardReceita = document.getElementById('cardResumoReceita');
        if (cardReceita) {
            cardReceita.style.display = ['Administração', 'Financeiro', 'TI'].includes(setor) ? '' : 'none';
        }

        if (operacional) {
            const cabecalho = document.querySelector('#abaTabela thead');
            if (cabecalho) {
                cabecalho.innerHTML = '<tr><th>Data</th><th>Linha</th><th>Total Passageiros</th><th>Gratuidade</th><th>KM</th><th>Viagens</th></tr>';
            }
        }
    }

    // ==========================================
    // 4. NAVEGAÇÃO ENTRE ABAS
    // ==========================================
    window.mostrarAba = function(aba) {
        const linkLanc = document.getElementById('linkLancamento');
        const linkTab = document.getElementById('linkTabela');
        const painelFiltro = document.getElementById('painelFiltroSidebar');
        const cardsResumo = document.getElementById('cardsResumoLancamentos');
        document.body.classList.toggle('dashboard-tabela', aba !== 'lancamento');

        if (aba === 'lancamento') {
            document.getElementById('abaLancamento').style.display = 'block';
            document.getElementById('abaTabela').style.display = 'none';
            if (painelFiltro) painelFiltro.style.display = 'none';
            if (cardsResumo) cardsResumo.style.display = 'none';
            document.getElementById('tituloPagina').textContent = idLancamentoEdicao ? 'Editando Lançamento' : 'Novo Lançamento';
            linkLanc.classList.add('active');
            linkTab.classList.remove('active');
        } else {
            document.getElementById('abaLancamento').style.display = 'none';
            document.getElementById('abaTabela').style.display = 'flex';
            if (painelFiltro) painelFiltro.style.display = 'grid';
            if (cardsResumo) cardsResumo.style.display = '';
            
            document.getElementById('tituloPagina').textContent = 
                (['Administração', 'Financeiro', 'TI'].includes(setorUsuario)) 
                ? 'Todos os Lançamentos' 
                : 'Todos os Lançamentos';

            linkTab.classList.add('active');
            linkLanc.classList.remove('active');
            carregarTabela();
        }
    };

    // ==========================================
    // 5. LOGOUT
    // ==========================================
    window.logout = async function() {
        await window.supabaseClient.auth.signOut();
        localStorage.clear();
        window.location.href = 'index.html';
    };

    // ==========================================
    // 6. FORMULÁRIO (SALVAR E EDITAR)
    // ==========================================
    const formLancamento = document.getElementById('formLancamento');
    if (formLancamento) {
        document.getElementById('dataOp').addEventListener('change', carregarViagensLancamento);
        document.getElementById('linha').addEventListener('change', carregarViagensLancamento);

        formLancamento.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btnSubmit = e.target.querySelector('button[type="submit"]');
            btnSubmit.disabled = true;

            const vGaragem = document.getElementById('vGaragem').value || 0;
            const vExcesso = document.getElementById('vExcesso').value || 0;
            const comum = document.getElementById('vComum').value || 0;
            const escolar = document.getElementById('vEscolar').value || 0;
            const vt = document.getElementById('vVt').value || 0;
            const linhaId = document.getElementById('linha').value;

            if(!linhaId) {
                alert("Por favor, selecione uma linha.");
                btnSubmit.disabled = false;
                return;
            }

            // Envia os dados para o banco
            const dadosLancamento = {
                data_op: document.getElementById('dataOp').value,
                linha_id: parseInt(linhaId), 
                quantidade_motorista: parseInt(vGaragem || 0, 10),
                valor_excesso: parseFloat(vExcesso),
                comum: parseFloat(comum),
                escolar: parseFloat(escolar),
                vt: parseFloat(vt),
                km_rodado: parseFloat(document.getElementById('kmRodado').value)
            };

            ROTULOS_GRATUIDADE.forEach(({ campo, idFormulario }) => {
                const input = document.getElementById(idFormulario);
                dadosLancamento[campo] = input ? parseInt(input.value || 0, 10) : 0;
            });
            const campoGratuidadeTotal = document.getElementById('vGratuidadeTotal');
            dadosLancamento.gratuidade_total = campoGratuidadeTotal ? parseInt(campoGratuidadeTotal.value || 0, 10) : 0;

            const operacional = setorUsuario === 'Operacional';
            if (operacional && !idLancamentoEdicao) {
                alert('O setor Operacional só pode completar lançamentos existentes.');
                btnSubmit.disabled = false;
                return;
            }

            let error;
            if (modoEdicaoEscalaAntiga) {
                const linhasAntigas = [...document.querySelectorAll('#listaViagens tr[data-lancamento-antigo-id]')];
                for (const linhaAntiga of linhasAntigas) {
                    const valores = Object.fromEntries([...linhaAntiga.querySelectorAll('[data-campo]')]
                        .map(campo => [campo.dataset.campo, Number(campo.value || 0)]));
                    const resultado = await window.supabaseClient.rpc('salvar_lancamento', {
                        p_lancamento_id: linhaAntiga.dataset.lancamentoAntigoId,
                        p_dados: {
                            data_op: document.getElementById('dataOp').value,
                            linha_id: parseInt(linhaId, 10),
                            quantidade_motorista: valores.quantidade_motorista,
                            valor_excesso: valores.valor_excesso,
                            comum: valores.comum,
                            escolar: valores.escolar,
                            vt: valores.vt,
                            km_rodado: valores.km_rodado,
                            gratuidade_total: valores.gratuidade_total || 0,
                            ...Object.fromEntries(CAMPOS_GRATUIDADE.map(campo => [campo, valores[campo] || 0]))
                        }
                    });
                    if (resultado.error) {
                        error = resultado.error;
                        break;
                    }
                }
            } else if (trechosLancamento.length) {
                const linhasViagem = [...document.querySelectorAll('#listaViagens tbody tr[data-horario-operacao-id]')];
                const linhasParaSalvar = linhasViagem.filter(linhaViagemAlterada);
                if (linhasParaSalvar.length === 0) {
                    alert('Nenhum trecho foi alterado ou confirmado. Preencha as viagens realizadas ou confirme individualmente as viagens sem passageiros.');
                    btnSubmit.disabled = false;
                    return;
                }
                const viagens = linhasParaSalvar.map(linhaViagem => ({
                    horario_operacao_id: Number(linhaViagem.dataset.horarioOperacaoId),
                    ...calcularValoresViagem(linhaViagem)
                }));
                for (const [indice, viagem] of viagens.entries()) {
                    const passageiros = viagem.quantidade_motorista + viagem.quantidade_comum
                        + viagem.quantidade_escolar + viagem.quantidade_vt + viagem.gratuidade_total;
                    let mensagem = '';
                    if (!linhasParaSalvar[indice].querySelector('[data-campo="km_rodado"]').value.trim()) {
                        mensagem = 'Informe o KM realizado. Use zero, com justificativa, se a viagem não foi realizada.';
                    } else if (viagem.km_rodado === 0 && !viagem.justificativa_nao_realizada) {
                        mensagem = 'KM zero: informe o motivo da não realização.';
                    } else if (viagem.km_rodado === 0 && (passageiros > 0 || viagem.valor_excesso > 0)) {
                        mensagem = 'Há passageiros ou valores neste trecho. Confira o KM antes de declarar a viagem como não realizada.';
                    } else if (viagem.km_rodado > 0 && passageiros === 0 && !viagem.confirmar_sem_passageiros) {
                        mensagem = 'Confirme individualmente que esta viagem sem passageiros foi realizada.';
                    }
                    if (mensagem) {
                        linhasParaSalvar[indice].scrollIntoView({ block: 'center' });
                        alert(mensagem);
                        btnSubmit.disabled = false;
                        return;
                    }
                }
                try {
                    ({ error } = await window.supabaseClient.rpc('salvar_viagens_com_situacao', {
                        p_data_op: dadosLancamento.data_op,
                        p_linha_id: dadosLancamento.linha_id,
                        p_viagens: viagens
                    }));
                } catch (falha) {
                    error = falha;
                }
            } else {
                ({ error } = await window.supabaseClient.rpc('salvar_lancamento', {
                    p_lancamento_id: idLancamentoEdicao,
                    p_dados: dadosLancamento
                }));
            }

            btnSubmit.disabled = false;

            if (error) {
                alert(error.code === 'PGRST202' && /salvar_viagens_com_situacao/.test(error.message || '')
                    ? 'Execute financeiro_situacao_viagens.sql antes de salvar a confirmação e a justificativa das viagens.'
                    : 'Erro ao salvar: ' + error.message);
            } else {
                const msg = document.getElementById('msgSucesso');
                msg.textContent = idLancamentoEdicao ? 'Lançamento atualizado!' : 'Lançamento criado!';
                msg.style.display = 'block';
                setTimeout(() => msg.style.display = 'none', 3000);

                if (modoCorrecaoAuditoria && trechosLancamento.length) {
                    msg.textContent = 'Trechos alterados pela auditoria salvos.';
                    await carregarViagensLancamento();
                    return;
                }
                
                formLancamento.reset();
                idLancamentoEdicao = null;
                modoEdicaoEscalaAntiga = false;
                document.getElementById('dataOp').readOnly = setorUsuario === 'Operacional';
                document.getElementById('linha').disabled = false;
                await carregarViagensLancamento();
                document.getElementById('tituloPagina').textContent = 'Novo Lançamento';
                btnSubmit.textContent = 'Salvar Lançamento';
                
                if (document.getElementById('abaTabela').style.display === 'block') {
                    carregarTabela();
                } else {
                    window.mostrarAba('lancamento');
                }
            }
        });
    }

    // ==========================================
    // 7. CARREGAR TABELA (COM JOIN NA TABELA LINHAS E FILTRO DE DATAS)
    // ==========================================
    function situacaoViagemHtml(item) {
        const situacoes = {
            realizada: ['success', 'Realizada'],
            improdutiva: ['warning', 'Realizada sem passageiros'],
            nao_realizada: ['secondary', 'Não realizada'],
            km_nao_informado: ['warning', 'KM histórico a conferir']
        };
        const situacao = situacoes[item.situacao_viagem];
        if (!situacao) return '';
        const justificativa = item.situacao_viagem === 'nao_realizada' && item.justificativa_nao_realizada
            ? `<small class="d-block text-break" style="white-space:normal">${escaparHtml(item.justificativa_nao_realizada)}</small>` : '';
        return `<br><span class="badge text-bg-${situacao[0]}">${situacao[1]}</span>${justificativa}`;
    }

    async function buscarTodosLancamentos(parametros, carregamento) {
        const tamanhoPagina = 500;
        const registros = [];
        const ids = new Set();
        let totalEsperado = null;

        // O limite da API pode cortar um dia. Agrupar somente depois de buscar tudo.
        while (true) {
            const { data, error, count } = await window.supabaseClient
                .rpc('listar_lancamentos_dashboard', parametros, { count: 'exact' })
                .range(registros.length, registros.length + tamanhoPagina - 1);
            if (carregamento !== sequenciaCarregamentoTabela) return null;
            if (error) throw error;
            if (!Array.isArray(data)) throw new Error('Resposta inválida na consulta de lançamentos.');
            if (typeof count === 'number') {
                if (totalEsperado !== null && totalEsperado !== count) {
                    throw new Error('Os lançamentos mudaram durante a consulta. Filtre novamente.');
                }
                totalEsperado = count;
            }
            for (const item of data) {
                if (ids.has(item.id)) {
                    throw new Error('A paginação retornou registros repetidos. Confira a atualização da consulta SQL e filtre novamente.');
                }
                ids.add(item.id);
                registros.push(item);
            }
            if (totalEsperado !== null && registros.length === totalEsperado) return registros;
            if (data.length === 0) {
                if (totalEsperado !== null && registros.length !== totalEsperado) {
                    throw new Error('A consulta terminou antes de carregar todos os lançamentos.');
                }
                return registros;
            }
        }
    }

    function dataLocalIso(data) {
        return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
    }

    function deslocarDataTabela(dataIso, dias) {
        const data = new Date(`${dataIso}T12:00:00`);
        data.setDate(data.getDate() + dias);
        return dataLocalIso(data);
    }

    function descreverPeriodoTabela(consulta) {
        const formatar = data => data.split('-').reverse().join('/');
        const inicio = consulta.inicio ? formatar(consulta.inicio) : 'o início do histórico';
        const fim = consulta.fim ? formatar(consulta.fim) : 'o fim do histórico';
        return `Totais dos dias carregados: de ${inicio} até ${fim}.`
            + (consulta.incremental && !consulta.temMais ? ' Não há lançamentos anteriores para esta consulta.' : '');
    }

    async function carregarTabela(carregarMais = false) {
        if (carregarMais && (carregandoTabela || !consultaTabela?.temMais)) return;
        const carregamento = ++sequenciaCarregamentoTabela;
        const operacional = setorUsuario === 'Operacional';
        // "Carregar mais" usa a consulta aplicada, mesmo se houver filtros ainda não enviados.
        const anterior = carregarMais ? consultaTabela : null;
        const linhaFiltroId = anterior ? anterior.linhaId : document.getElementById('filtroLinha').value;
        const dataInicio = anterior ? '' : document.getElementById('filtroDataInicio').value;
        const dataFim = anterior ? '' : document.getElementById('filtroDataFim').value;
        const incremental = !dataInicio && !dataFim;
        const fimConsulta = anterior ? deslocarDataTabela(anterior.inicio, -1)
            : incremental ? dataLocalIso(new Date()) : dataFim || null;
        const inicioConsulta = incremental ? deslocarDataTabela(fimConsulta, -9) : dataInicio || null;
        const tbody = document.getElementById('tabelaCorpo');
        if(!tbody) return;

        const botaoMais = document.getElementById('btnCarregarMaisDias');
        const statusPeriodo = document.getElementById('statusPeriodoTabela');
        const rolagemTabela = document.querySelector('#abaTabela > .table-responsive');
        const posicaoRolagem = rolagemTabela?.scrollTop || 0;
        const detalhesAbertos = carregarMais
            ? [...tbody.querySelectorAll('tr[id]')].filter(linha => linha.style.display !== 'none').map(linha => linha.id)
            : [];
        carregandoTabela = true;
        if (!carregarMais) consultaTabela = null;
        if (botaoMais) {
            botaoMais.hidden = !carregarMais;
            botaoMais.disabled = true;
            botaoMais.textContent = 'Carregando...';
        }
        if (statusPeriodo) statusPeriodo.textContent = 'Carregando os lançamentos do período...';
        const colspanTabela = operacional ? 6 : 14;
        if (!carregarMais) {
            ['resumoGratuidade', 'resumoPassageiros', 'resumoReceita'].forEach(id => {
                const elemento = document.getElementById(id);
                if (elemento) elemento.textContent = '...';
            });
            tbody.innerHTML = `<tr><td colspan="${colspanTabela}" role="status">Carregando todos os lançamentos do período...</td></tr>`;
        }
        let data;
        let consolidado = null;
        let temMais = false;
        try {
            if (dataInicio && dataFim && dataInicio > dataFim) {
                throw new Error('A data inicial não pode ser posterior à data final.');
            }
            const parametrosConsolidados = {
                p_linha_id: linhaFiltroId ? Number(linhaFiltroId) : null,
                p_data_inicio: inicioConsulta,
                p_data_fim: anterior ? anterior.fim : fimConsulta
            };
            const resposta = await window.supabaseClient.rpc('consultar_lancamentos_consolidados', parametrosConsolidados);
            if (carregamento !== sequenciaCarregamentoTabela) return;
            const fonteNaoInstalada = resposta.error?.code === 'PGRST202'
                && /consultar_lancamentos_consolidados/.test(resposta.error.message || '');
            if (resposta.error && !fonteNaoInstalada) throw resposta.error;
            if (!resposta.error) {
                consolidado = resposta.data;
                if (consolidado?.fonte !== 'financeiro_v1'
                    || !Array.isArray(consolidado.registros)
                    || !Array.isArray(consolidado.por_data_linha)
                    || !consolidado.resumo
                    || consolidado.conferencia?.totais_consistentes !== true) {
                    throw new Error('Não foi possível validar os totais da fonte financeira.');
                }
                data = consolidado.registros;
                temMais = incremental && consolidado.tem_anteriores === true;
            } else {
                // Compatibilidade explicita enquanto a migracao aditiva nao foi ativada.
                if (anterior?.consolidado) {
                    throw new Error('A fonte financeira mudou. Atualize a consulta antes de carregar mais dias.');
                }
                data = await buscarTodosLancamentos({
                    p_linha_id: linhaFiltroId ? Number(linhaFiltroId) : null,
                    p_data_inicio: inicioConsulta,
                    p_data_fim: fimConsulta
                }, carregamento);
            }
            if (carregamento !== sequenciaCarregamentoTabela || data === null) return;
            if (incremental && !consolidado) {
                // Busca apenas um registro para detectar histórico anterior, inclusive após intervalos vazios.
                const proximos = await window.supabaseClient.rpc('listar_lancamentos_dashboard', {
                    p_linha_id: linhaFiltroId ? Number(linhaFiltroId) : null,
                    p_data_inicio: null,
                    p_data_fim: deslocarDataTabela(inicioConsulta, -1)
                }).range(0, 0);
                if (carregamento !== sequenciaCarregamentoTabela) return;
                if (proximos.error) throw proximos.error;
                if (!Array.isArray(proximos.data)) throw new Error('Resposta inválida na consulta do histórico.');
                temMais = proximos.data.length > 0;
            }
            if (anterior && !consolidado) data = anterior.data.concat(data);
        } catch (error) {
            if (carregamento !== sequenciaCarregamentoTabela) return;
            console.error('Erro ao carregar todos os lançamentos:', error);
            if (carregarMais) {
                if (statusPeriodo) statusPeriodo.textContent = `${descreverPeriodoTabela(anterior)} Não foi possível carregar mais dias. Tente novamente.`;
                return;
            }
            tbody.innerHTML = `<tr><td colspan="${colspanTabela}"><div class="alert alert-danger mb-0" role="alert">Não foi possível carregar a consulta completa. Os totais não foram calculados. ${escaparHtml(error.message || 'Tente filtrar novamente.')}</div></td></tr>`;
            if (statusPeriodo) statusPeriodo.textContent = 'Consulta não carregada. Confira os filtros e tente novamente.';
            ['resumoGratuidade', 'resumoPassageiros', 'resumoReceita'].forEach(id => {
                const elemento = document.getElementById(id);
                if (elemento) elemento.textContent = '-';
            });
            return;
        } finally {
            if (carregamento === sequenciaCarregamentoTabela) {
                carregandoTabela = false;
                if (botaoMais) {
                    botaoMais.disabled = false;
                    botaoMais.textContent = 'Carregar mais dias';
                }
            }
        }
        if (carregamento !== sequenciaCarregamentoTabela || data === null) return;
        consultaTabela = {
            linhaId: linhaFiltroId, inicio: inicioConsulta, fim: anterior ? anterior.fim : fimConsulta,
            incremental, temMais, data, consolidado
        };
        if (botaoMais) botaoMais.hidden = !temMais;
        if (statusPeriodo) statusPeriodo.textContent = descreverPeriodoTabela(consultaTabela);
        tbody.innerHTML = '';

        if (data) {
            const chaveDataLinha = item => `${item.data_op}:${item.linha_id}`;
            const gruposComGradeNova = new Set(
                data.filter(item => item.horario_operacao_id).map(chaveDataLinha)
            );
            const lancamentosVisiveis = consolidado
                ? data.filter(item => item.incluido_totais === true)
                : data.filter(item => item.horario_operacao_id || !gruposComGradeNova.has(chaveDataLinha(item)));
            const antigosOcultos = data.length - lancamentosVisiveis.length;

            if (!consolidado) {
                tbody.insertAdjacentHTML('beforeend', `<tr><td colspan="${colspanTabela}"><div class="alert alert-warning mb-2 py-2">Fonte única ainda não ativada. Esta consulta usa as regras anteriores e pode divergir dos Indicadores. Execute financeiro_fonte_unica.sql e atualize a página.</div></td></tr>`);
            } else if (consolidado.conferencia.pendentes > 0) {
                tbody.insertAdjacentHTML('beforeend', `<tr><td colspan="${colspanTabela}"><div class="alert alert-warning mb-2 py-2">${Number(consolidado.conferencia.pendentes)} registro(s) antigo(s) com correspondência pendente. Foram preservados nos totais; os resultados exigem revisão e podem conter sobreposição.</div></td></tr>`);
            }
            if (Number(consolidado?.resumo.km_pendente || 0) > 0) {
                tbody.insertAdjacentHTML('beforeend', `<tr><td colspan="${colspanTabela}"><div class="alert alert-warning py-2 mb-2">${Number(consolidado.resumo.km_pendente)} registro(s) antigo(s) sem KM informado. Não foram classificados como viagens não realizadas. Seus passageiros e valores foram preservados; confira o KM para interpretar os indicadores.</div></td></tr>`);
            }
            if (antigosOcultos > 0) {
                const aviso = document.createElement('tr');
                aviso.innerHTML = `<td colspan="${operacional ? 6 : 14}">
                    <div class="alert alert-info mb-2 py-2">
                        ${antigosOcultos} lançamento(s) antigo(s) omitido(s) dos totais ${consolidado ? 'por correspondência única de data, linha e saída com a grade' : 'pela regra anterior de data e linha'}. O histórico continua preservado.
                    </div>
                </td>`;
                tbody.appendChild(aviso);
                if (consolidado) {
                    const omitidos = data.filter(item => !item.incluido_totais).map(item =>
                        `<li>${escaparHtml(item.data_op)} · ${escaparHtml(item.linhas?.nome || 'Linha não informada')} · ${escaparHtml(item.hora_inicio || '')} · ID ${escaparHtml(item.id)}</li>`
                    ).join('');
                    tbody.insertAdjacentHTML('beforeend', `<tr><td colspan="${colspanTabela}" class="text-start"><details><summary>Conferir registros substituídos nos totais</summary><ul class="small">${omitidos}</ul></details></td></tr>`);
                }
            }

            const grupos = new Map();
            lancamentosVisiveis.forEach(item => {
                const chave = chaveDataLinha(item);
                if (!grupos.has(chave)) grupos.set(chave, []);
                grupos.get(chave).push(item);
            });

            const resumoConsulta = document.createElement('tr');
            resumoConsulta.innerHTML = `<td colspan="${colspanTabela}" class="small text-muted" role="status">${data.length} registro(s) carregado(s); ${antigosOcultos} antigo(s) omitido(s); ${lancamentosVisiveis.length} registro(s) visível(is) em ${grupos.size} grupo(s) de data e linha.${consolidado ? ` ${Number(consolidado.resumo.viagens)} viagem(ns) ${consolidado.resumo.improdutivas !== undefined ? `realizada(s), incluindo ${Number(consolidado.resumo.improdutivas)} sem passageiros; ${Number(consolidado.resumo.nao_realizadas)} não realizada(s) justificada(s)` : 'com informação'}. Fonte única: financeiro_v1.` : ''} Clique no nome da linha para ver as viagens.</td>`;
            tbody.appendChild(resumoConsulta);
            if (data.length === 0) {
                tbody.insertAdjacentHTML('beforeend', `<tr><td colspan="${colspanTabela}">Nenhum lançamento nos dias carregados.</td></tr>`);
            }

            const moeda = valor => `R$ ${Number(valor || 0).toFixed(2)}`;
            const numero = (itens, campo) => itens.reduce((total, item) => total + Number(item[campo] || 0), 0);

            const totalGratuidadeFiltro = consolidado ? Number(consolidado.resumo.gratuidade) : numero(lancamentosVisiveis, 'gratuidade_total');
            const totalPassageirosFiltro = consolidado ? Number(consolidado.resumo.passageiros) : numero(lancamentosVisiveis, 'quantidade_motorista')
                + numero(lancamentosVisiveis, 'quantidade_comum')
                + numero(lancamentosVisiveis, 'quantidade_escolar')
                + numero(lancamentosVisiveis, 'quantidade_vt')
                + totalGratuidadeFiltro;
            const elResumoGratuidade = document.getElementById('resumoGratuidade');
            const elResumoPassageiros = document.getElementById('resumoPassageiros');
            const elResumoReceita = document.getElementById('resumoReceita');
            if (elResumoGratuidade) elResumoGratuidade.textContent = totalGratuidadeFiltro;
            if (elResumoPassageiros) elResumoPassageiros.textContent = totalPassageirosFiltro;
            if (elResumoReceita) {
                elResumoReceita.textContent = (consolidado ? Number(consolidado.resumo.receita || 0) : numero(lancamentosVisiveis, 'valor_total'))
                    .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
            }

            const totaisPorGrupo = new Map((consolidado?.por_data_linha || [])
                .map(item => [chaveDataLinha(item), item]));
            [...grupos.values()].forEach((itens, indice) => {
                const primeiro = itens[0];
                const totaisGrupo = totaisPorGrupo.get(chaveDataLinha(primeiro));
                const numeroGrupo = campo => totaisGrupo
                    ? Number(totaisGrupo[campo] || 0) : numero(itens, campo);
                const nomeDaLinha = escaparHtml(primeiro.linhas?.nome || 'Linha Excluída');
                const dataFormatada = new Date(primeiro.data_op + 'T00:00:00').toLocaleDateString('pt-BR');
                const colspan = operacional ? 6 : 14;
                const botaoDetalhes = `<button class="btn btn-sm btn-outline-secondary" type="button" data-expandir="detalhes-${indice}" aria-expanded="false">${itens.length} registro(s)</button>`;
                const nomeClicavel = `<button class="btn btn-link p-0 text-start" type="button" data-expandir="detalhes-${indice}" aria-expanded="false">${nomeDaLinha}</button>`;
                let linhaResumo;

                const totalGrupo = numeroGrupo('valor_total');
                const kmGrupo = numeroGrupo('km_rodado');
                const rsPorKm = totaisGrupo ? Number(totaisGrupo.receita_por_km || 0) : kmGrupo > 0 ? totalGrupo / kmGrupo : 0;
                const tarifaVtReferencia = !operacional && tarifasLancamento ? tarifasLancamento.vt : null;
                const corRsPorKm = tarifaVtReferencia !== null
                    ? (rsPorKm >= tarifaVtReferencia ? 'fw-bold text-success' : 'fw-bold text-danger')
                    : '';
                const gratuidadeGrupo = numeroGrupo('gratuidade_total');
                const totalPassageirosGrupo = totaisGrupo ? Number(totaisGrupo.total_passageiros) : numero(itens, 'quantidade_motorista')
                    + numero(itens, 'quantidade_comum')
                    + numero(itens, 'quantidade_escolar')
                    + numero(itens, 'quantidade_vt')
                    + gratuidadeGrupo;
                const gratuidadeCelula = EXIBIR_GRATUIDADE_DETALHADA
                    ? `<button class="btn btn-sm btn-link p-0 text-decoration-none" type="button" data-expandir="gratuid-${indice}" aria-expanded="false"><span class="badge text-bg-secondary">${gratuidadeGrupo}</span> <span data-gratuidade-sinal>+</span></button>`
                    : `<span class="badge text-bg-secondary">${gratuidadeGrupo}</span>`;

                if (operacional) {
                    linhaResumo = `<tr>
                        <td>${dataFormatada}</td><td>${nomeClicavel}</td>
                        <td><span class="badge text-bg-secondary">${totalPassageirosGrupo}</span></td>
                        <td><span class="badge text-bg-secondary">${gratuidadeGrupo}</span></td>
                        <td>${kmGrupo.toFixed(2)} km</td><td>${botaoDetalhes}</td>
                    </tr>`;
                } else {
                    linhaResumo = `<tr>
                        <td>${dataFormatada}</td><td>${nomeClicavel}</td>
                        <td>${numeroGrupo('quantidade_motorista')}</td>
                        <td>${moeda(numeroGrupo('valor_garagem'))}</td>
                        <td>${moeda(numeroGrupo('valor_excesso'))}</td><td>${moeda(numeroGrupo('comum'))}</td>
                        <td>${moeda(numeroGrupo('escolar'))}</td>
                        <td>${moeda(numeroGrupo('vt'))}</td>
                        <td class="text-nowrap">${gratuidadeCelula}</td>
                        <td><span class="badge text-bg-secondary">${totalPassageirosGrupo}</span></td>
                        <td>${kmGrupo.toFixed(2)} km</td>
                        <td class="fw-bold text-success">${moeda(totalGrupo)}</td>
                        <td class="${corRsPorKm}">${moeda(rsPorKm)}</td><td>${botaoDetalhes}</td>
                    </tr>`;
                }

                const detalhesGratuidade = ROTULOS_GRATUIDADE
                    .map(({ campo, rotulo }) => `<span class="me-3">${rotulo}: <strong>${numero(itens, campo)}</strong></span>`)
                    .join('');
                const gratuidadeResumo = (operacional || !EXIBIR_GRATUIDADE_DETALHADA)
                    ? ''
                    : `<tr id="gratuid-${indice}" class="table-light" style="display:none"><td colspan="${colspan}"><div class="small d-flex flex-wrap">${detalhesGratuidade}<span class="fw-bold text-primary">TOTAL GRATUIDADE: ${gratuidadeGrupo}</span></div></td></tr>`;

                const detalhes = itens.map((item, itemIndice) => {
                    const horario = `${formatarHoraLancamento(item.hora_inicio)} - ${formatarHoraLancamento(item.hora_fim)}`;
                    const carro = escaparHtml(item.tabela ?? '—');
                    const sentido = escaparHtml(item.ida_volta ?? '—');
                    const kmItem = Number(item.km_rodado || 0);
                    const rsPorKmItem = consolidado ? Number(item.receita_por_km || 0) : kmItem > 0 ? Number(item.valor_total || 0) / kmItem : 0;
                    const pendenciaItem = item.pendencia_conciliacao
                        ? '<br><span class="badge text-bg-warning">Revisar correspondência</span>' : '';
                    const corItem = tarifaVtReferencia !== null
                        ? (rsPorKmItem >= tarifaVtReferencia ? 'text-success' : 'text-danger')
                        : '';
                    const botaoEditar = (!operacional && ['Administração', 'Financeiro', 'TI'].includes(setorUsuario))
                        ? `<button class="btn btn-sm btn-outline-primary" type="button" data-editar-lancamento="${escaparHtml(item.id)}">Editar</button>`
                        : '';
                    if (operacional) {
                        const totalPassageirosOperacional = consolidado ? Number(item.total_passageiros) : Number(item.quantidade_motorista || 0)
                            + Number(item.quantidade_comum || 0)
                            + Number(item.quantidade_escolar || 0)
                            + Number(item.quantidade_vt || 0)
                            + Number(item.gratuidade_total || 0);
                        return `<tr><td>${escaparHtml(horario)}${pendenciaItem}${situacaoViagemHtml(item)}</td><td>${carro}</td><td>${sentido}</td>
                            <td>${Number(item.quantidade_comum || 0)}</td><td>${Number(item.quantidade_escolar || 0)}</td><td>${Number(item.quantidade_vt || 0)}</td>
                            <td>${Number(item.gratuidade_total || 0)}</td><td><span class="badge text-bg-secondary">${totalPassageirosOperacional}</span></td>
                            <td>${kmItem.toFixed(2)} km</td></tr>`;
                    }
                    const gratItemId = `gratuid-item-${indice}-${itemIndice}`;
                    const gratItemTotal = Number(item.gratuidade_total || 0);
                    const totalPassageirosItem = consolidado ? Number(item.total_passageiros) : Number(item.quantidade_motorista || 0)
                        + Number(item.quantidade_comum || 0)
                        + Number(item.quantidade_escolar || 0)
                        + Number(item.quantidade_vt || 0)
                        + gratItemTotal;
                    const gratItemCelula = EXIBIR_GRATUIDADE_DETALHADA
                        ? `<button class="btn btn-sm btn-link p-0 text-decoration-none" type="button" data-expandir="${gratItemId}" aria-expanded="false"><span class="badge text-bg-secondary">${gratItemTotal}</span> <span data-gratuidade-sinal>+</span></button>`
                        : `<span class="badge text-bg-secondary">${gratItemTotal}</span>`;
                    const gratItemDetalhe = ROTULOS_GRATUIDADE
                        .map(({ campo, rotulo }) => `<span class="me-3">${rotulo}: <strong>${Number(item[campo] || 0)}</strong></span>`)
                        .join('');
                    const gratItemLinha = EXIBIR_GRATUIDADE_DETALHADA
                        ? `<tr id="${gratItemId}" class="table-light" style="display:none"><td colspan="17"><div class="small d-flex flex-wrap">${gratItemDetalhe}<span class="fw-bold text-primary">TOTAL GRATUIDADE: ${gratItemTotal}</span></div></td></tr>`
                        : '';
                    return `<tr>
                        <td>${escaparHtml(horario)}${pendenciaItem}${situacaoViagemHtml(item)}</td><td>${carro}</td><td>${sentido}</td>
                        <td>${Number(item.quantidade_motorista || 0)}</td><td>${moeda(item.valor_garagem)}</td>
                        <td>${moeda(item.valor_excesso)}</td><td>${Number(item.quantidade_comum || 0)}</td><td>${moeda(item.comum)}</td>
                        <td>${Number(item.quantidade_escolar || 0)}</td><td>${moeda(item.escolar)}</td>
                        <td>${Number(item.quantidade_vt || 0)}</td><td>${moeda(item.vt)}</td>
                        <td class="text-nowrap">${gratItemCelula}</td>
                        <td><span class="badge text-bg-secondary">${totalPassageirosItem}</span></td>
                        <td>${kmItem.toFixed(2)} km</td><td class="${corItem}">${moeda(rsPorKmItem)}</td><td>${botaoEditar}</td>
                    </tr>
                    ${gratItemLinha}`;
                }).join('');
                const cabecalhoDetalhes = operacional
                    ? '<tr><th>Horário</th><th>Carro</th><th>Sentido</th><th>Comum</th><th>Escolar</th><th>VT</th><th>Gratuidade</th><th>Total Passageiro</th><th>KM</th></tr>'
                    : '<tr><th>Horário</th><th>Carro</th><th>Sentido</th><th>Motorista (qtd.)</th><th>Pagantes (R$)</th><th>Excesso</th><th>Comum qtd.</th><th>Comum R$</th><th>Escolar qtd.</th><th>Escolar R$</th><th>VT qtd.</th><th>VT R$</th><th>Gratuidade</th><th>Total Passageiro</th><th>KM</th><th>R$ / km</th><th>Ações</th></tr>';
                tbody.insertAdjacentHTML('beforeend', `${linhaResumo}${gratuidadeResumo}<tr id="detalhes-${indice}" class="table-light" style="display:none"><td colspan="${colspan}"><div class="table-responsive"><table class="table table-sm table-bordered align-middle mb-0"><thead>${cabecalhoDetalhes}</thead><tbody>${detalhes}</tbody></table></div></td></tr>`);
            });

            if (!tbody.dataset.acoesDetalhes) {
                tbody.addEventListener('click', event => {
                    const expandir = event.target.closest('button[data-expandir]');
                    if (expandir) {
                        const linhaDetalhes = document.getElementById(expandir.dataset.expandir);
                        const aberto = linhaDetalhes.style.display !== 'none';
                        linhaDetalhes.style.display = aberto ? 'none' : '';
                        expandir.setAttribute('aria-expanded', String(!aberto));
                        const sinal = expandir.querySelector('[data-gratuidade-sinal]');
                        if (sinal) sinal.textContent = aberto ? '+' : '−';
                    }
                    const editar = event.target.closest('button[data-editar-lancamento]');
                    if (editar) window.prepararEdicao(editar.dataset.editarLancamento);
                });
                tbody.dataset.acoesDetalhes = 'true';
            }
        } else {
            ['resumoGratuidade', 'resumoPassageiros'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.textContent = '0';
            });
            const elReceita = document.getElementById('resumoReceita');
            if (elReceita) elReceita.textContent = 'R$ 0,00';
        }
        detalhesAbertos.forEach(id => {
            const detalhe = document.getElementById(id);
            if (detalhe) detalhe.style.display = '';
            tbody.querySelectorAll(`button[data-expandir="${id}"]`).forEach(botao => {
                botao.setAttribute('aria-expanded', 'true');
                const sinal = botao.querySelector('[data-gratuidade-sinal]');
                if (sinal) sinal.textContent = '−';
            });
        });
        if (rolagemTabela) rolagemTabela.scrollTop = carregarMais ? posicaoRolagem : 0;
    }

    // ==========================================
    // 8. PREPARAR EDIÇÃO
    // ==========================================
    window.prepararEdicao = async function(id) {
        if (!['Administração', 'Financeiro', 'TI'].includes(setorUsuario)) {
            alert('Seu setor não tem permissão para editar lançamentos.');
            return;
        }

        modoEdicaoEscalaAntiga = false;
        const { data, error } = await window.supabaseClient.rpc('obter_lancamento_edicao', {
            p_lancamento_id: id
        });
        
        if (data) {
            idLancamentoEdicao = id;
            
            document.getElementById('dataOp').value = data.data_op;
            document.getElementById('linha').value = data.linha_id; // Seleciona o ID correto no select
            await carregarViagensLancamento();
            if (!data.horario_operacao_id && (data.escala_id || data.hora_inicio || data.hora_fim)) {
                trechosLancamento = [];
                document.getElementById('dataOp').readOnly = true;
                document.getElementById('linha').disabled = true;
                mostrarEdicaoEscalaAntiga(data);
            } else if (!data.horario_operacao_id) {
                trechosLancamento = [];
                document.getElementById('listaViagens').innerHTML = '';
                document.getElementById('camposLancamentoLegado').style.display = 'block';
                document.getElementById('kmRodado').required = true;
                document.getElementById('btnSalvarLancamento').textContent = 'Atualizar Lançamento';
            }
            document.getElementById('vGaragem').value = data.quantidade_motorista;
            document.getElementById('vExcesso').value = data.valor_excesso;
            document.getElementById('vComum').value = data.comum || 0;
            document.getElementById('vEscolar').value = data.escolar || 0;
            document.getElementById('vVt').value = data.vt || 0;
            document.getElementById('kmRodado').value = data.km_rodado;
            ROTULOS_GRATUIDADE.forEach(({ campo, idFormulario }) => {
                const input = document.getElementById(idFormulario);
                if (input) input.value = Number(data[campo] || 0);
            });
            const campoGratuidadeTotal = document.getElementById('vGratuidadeTotal');
            if (campoGratuidadeTotal) campoGratuidadeTotal.value = Number(data.gratuidade_total || 0);

            document.getElementById('tituloPagina').textContent = 'Editando Lançamento';
            document.querySelector('#formLancamento button[type="submit"]').textContent = 'Atualizar Lançamento';

            window.mostrarAba('lancamento');
        } else if (error) {
            alert('Não foi possível carregar o lançamento para edição. Verifique a permissão no banco de dados.');
        }
    };

    // Navegação das abas sem handlers JavaScript inline no HTML.
    document.querySelectorAll('[data-aba]').forEach(link => {
        link.addEventListener('click', event => {
            event.preventDefault();
            window.mostrarAba(link.dataset.aba);
        });
    });

    // Event listeners para os botões de filtro na tabela
    const btnCarregarMaisDias = document.getElementById('btnCarregarMaisDias');
    if (btnCarregarMaisDias) {
        btnCarregarMaisDias.addEventListener('click', () => carregarTabela(true));
    }

    const btnFiltrar = document.getElementById('btnFiltrar');
    if (btnFiltrar) {
        btnFiltrar.addEventListener('click', () => {
            carregarTabela();
        });
    }

    const btnLimparFiltro = document.getElementById('btnLimparFiltro');
    if (btnLimparFiltro) {
        btnLimparFiltro.addEventListener('click', () => {
            document.getElementById('filtroLinha').value = '';
            document.getElementById('filtroDataInicio').value = '';
            document.getElementById('filtroDataFim').value = '';
            carregarTabela();
        });
    }

    iniciarSistema();
});
