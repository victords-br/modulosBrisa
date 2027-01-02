document.addEventListener('DOMContentLoaded', async () => {
    const hasEscalaPage = !!document.getElementById('formEscala') || !!document.getElementById('listaEscalas');

    if (!hasEscalaPage) {
        return;
    }

    if (typeof window.supabaseClient === 'undefined') {
        console.error('Erro crítico: supabaseClient não foi inicializado.');
        return;
    }

    let usuarioLogado = null;
    let escalaEditandoId = null;
    let setorUsuario = '';

    const filtroData = document.getElementById('filtroData');
    const filtroLinha = document.getElementById('filtroLinha');
    const filtroCodigoEscala = document.getElementById('filtroCodigoEscala');
    const formEscala = document.getElementById('formEscala');
    const modalEscala = document.getElementById('modalEscala');
    const formEscalaOperacional = document.getElementById('formEscalaOperacional');
    const modalEscalaOperacional = document.getElementById('modalEscalaOperacional');
    const formReplicarEscala = document.getElementById('formReplicarEscala');
    const modalReplicarEscala = document.getElementById('modalReplicarEscala');
    const modalCarregarGrade = document.getElementById('modalCarregarGrade');
    const gradeEscalaOperacional = document.getElementById('gradeEscalaOperacional');
    const gradeData = document.getElementById('gradeData');
    const gradeLinha = document.getElementById('gradeLinha');
    const gradeCarro = document.getElementById('gradeCarro');
    const gradeTipoDia = document.getElementById('gradeTipoDia');
    const gradeTipoDiaAviso = document.getElementById('gradeTipoDiaAviso');
    const gradePreview = document.getElementById('gradePreview');
    const btnConfirmarGrade = document.getElementById('btnConfirmarGrade');
    const listaEscalas = document.getElementById('listaEscalas');
    const btnGerarPdfEscala = document.getElementById('btnGerarPdfEscala');
    const btnLiberarEscala = document.getElementById('btnLiberarEscala');
    const statusLiberacaoEscala = document.getElementById('statusLiberacaoEscala');
    const btnMotoristasLivres = document.getElementById('btnMotoristasLivres');
    const modalMotoristasLivres = document.getElementById('modalMotoristasLivres');
    const listaMotoristasLivres = document.getElementById('listaMotoristasLivres');
    const avisoMotoristasLivres = document.getElementById('avisoMotoristasLivres');
    const relatorioFolgaInicio = document.getElementById('relatorioFolgaInicio');
    const relatorioFolgaFim = document.getElementById('relatorioFolgaFim');
    const relatorioFolgasAviso = document.getElementById('relatorioFolgasAviso');
    const relatorioFolgasPrevia = document.getElementById('relatorioFolgasPrevia');
    const btnPreviaRelatorioFolgas = document.getElementById('btnPreviaRelatorioFolgas');
    const btnGerarPdfRelatorioFolgas = document.getElementById('btnGerarPdfRelatorioFolgas');
    const relatorioFolgaTipos = document.getElementById('relatorioFolgaTipos');
    const linhaPadraoEscala = document.getElementById('linhaPadraoEscala');
    const tabelaPadraoEscala = document.getElementById('tabelaPadraoEscala');
    const gerarEscalasInicio = document.getElementById('gerarEscalasInicio');
    const gerarEscalasFim = document.getElementById('gerarEscalasFim');
    const gerarEscalasAviso = document.getElementById('gerarEscalasAviso');
    const btnConfirmarGerarEscalas = document.getElementById('btnConfirmarGerarEscalas');
    const calendarioData = document.getElementById('calendarioData');
    const calendarioTipo = document.getElementById('calendarioTipo');
    const calendarioObs = document.getElementById('calendarioObs');
    const calendarioAviso = document.getElementById('calendarioAviso');
    const calendarioLista = document.getElementById('calendarioLista');
    const btnSalvarCalendario = document.getElementById('btnSalvarCalendario');
    let relatorioFolgasDados = null;
    let escalasCarregadas = [];
    let linhasCarregadas = [];
    let carrosCarregados = [];
    let filtrosCarregados = null;
    let motoristasCarregados = [];
    let escalasOperacionaisCarregadas = [];
    let regrasFolgaCarregadas = [];
    let folgaConfigCarregadas = [];
    let revezamentoFolgaCarregadas = [];
    let jornadasTipoDiaCarregadas = [];
    let folgasCarregadas = [];
    let folgasPeriodoPorEscala = new Map();
    let folgasPeriodoServidorOk = false;
    const ROTULO_GRUPO_FOLGA = { revezamento: 'Revezamento 3x3', dom_dia: 'Domingo + dia fixo', sab_dom: 'Sábado + domingo', sab_dia: 'Sábado + dia fixo' };
    const ROTULO_TIPO_DIA_OPERACAO = { 1: 'Dias úteis', 2: 'Sábado', 3: 'Domingo / Feriado' };
    let folgasDiaCarregadas = [];
    let erroFolgasDia = null;
    let substituicoesCarregadas = [];

    if (listaEscalas) {
        listaEscalas.addEventListener('click', event => {
            const botao = event.target.closest('button[data-acao-escala]');
            const acaoFolga = event.target.closest('button[data-acao-folga]');
            const acaoBranco = event.target.closest('button[data-acao-branco]');
            if (botao?.dataset.acaoEscala === 'editar') {
                window.editarEscala(botao.dataset.id);
            } else if (botao?.dataset.acaoEscala === 'excluir') {
                window.excluirEscala(botao.dataset.id);
            } else if (botao?.dataset.acaoEscala === 'editar-operacional') {
                editarEscalaOperacional(botao.dataset.id);
            } else if (botao?.dataset.acaoEscala === 'trocar-titular') {
                abrirTrocarTitular(botao.dataset.id);
            } else if (acaoFolga?.dataset.acaoFolga === 'excluir') {
                excluirExcecaoFolga(acaoFolga.dataset.id);
            } else if (botao?.dataset.acaoSubstituicao === 'excluir') {
                excluirSubstituicao(botao.dataset.id);
            } else if (acaoBranco?.dataset.acaoBranco === 'restaurar') {
                restaurarDiaEmBranco(acaoBranco);
            }
        });
        listaEscalas.addEventListener('submit', async event => {
            const formFolga = event.target.closest('form[data-form-folga]');
            const formSubstituicao = event.target.closest('form[data-form-substituicao]');
            if (!formFolga && !formSubstituicao) return;
            event.preventDefault();
            const form = formFolga || formSubstituicao;
            const escalaId = form.dataset.formFolga || form.dataset.formSubstituicao;
            const dateInput = form.querySelector('input[type="date"]');
            const escala = escalasOperacionaisCarregadas.find(item => item.id === escalaId);
            if (!dateInput.value || !escala || dateInput.value < escala.inicio_vigencia || (escala.fim_vigencia && dateInput.value > escala.fim_vigencia)) {
                alert('A data informada deve estar dentro da vigência da escala.');
                return;
            }
            const isSubstituicao = Boolean(formSubstituicao);
            const substitutoInformado = form.querySelector('select').value;
            if (isSubstituicao && substitutoInformado === '__BRANCO__') {
                const confirmar = window.confirm(
                    `Deseja deixar a escala ${escala.codigo} EM BRANCO em ${formatarData(dateInput.value)}?\n\n` +
                    'As viagens deste dia ficarão sem motorista definido (sem substituto).'
                );
                if (!confirmar) {
                    return;
                }
                await window.supabaseClient
                    .from('substituicoes_escalas')
                    .delete()
                    .eq('escala_operacional_id', escalaId)
                    .eq('data_substituicao', dateInput.value);
                const { error: erroMarcar } = await window.supabaseClient
                    .from('escalas_dias_em_branco')
                    .upsert(
                        { escala_operacional_id: escalaId, data_escala: dateInput.value, user_id: usuarioLogado.id },
                        { onConflict: 'escala_operacional_id,data_escala' }
                    );
                if (erroMarcar) {
                    alert(`Não foi possível deixar a escala em branco: ${erroMarcar.message}`);
                    return;
                }
                const { error: erroBranco } = await window.supabaseClient.rpc('aplicar_dia_em_branco', {
                    p_escala_operacional_id: escalaId,
                    p_data: dateInput.value
                });
                if (erroBranco) {
                    alert(`Não foi possível deixar a escala em branco: ${erroBranco.message}`);
                    return;
                }
                await carregarEscalas();
                return;
            }
            if (isSubstituicao && (await escalaEstaEmFolga(escalaId, dateInput.value))) {
                if (substitutoInformado !== escala.motorista_substituto_fixo_id) {
                    const fixo = escala.motorista_substituto_fixo_id
                        ? motoristasCarregados.find(item => item.id === escala.motorista_substituto_fixo_id)
                        : null;
                    const escolhido = motoristasCarregados.find(item => item.id === substitutoInformado);
                    const fixoNome = fixo ? fixo.nome : 'nenhum substituto fixo cadastrado';
                    const confirmar = window.confirm(
                        `Esta é uma data de FOLGA da escala ${escala.codigo}.\n\n` +
                        `O substituto fixo configurado é ${fixoNome}, mas você escolheu ${escolhido ? escolhido.nome : substitutoInformado}.\n\n` +
                        'Deseja FORÇAR esta substituição mesmo assim?'
                    );
                    if (!confirmar) {
                        return;
                    }
                }
            }
            const valores = isSubstituicao
                ? {
                    escala_operacional_id: escalaId,
                    data_substituicao: dateInput.value,
                    motorista_substituto_id: substitutoInformado,
                    user_id: usuarioLogado.id
                }
                : {
                    escala_operacional_id: escalaId,
                    data_folga: dateInput.value,
                    tipo: form.querySelector('select').value,
                    user_id: usuarioLogado.id
                };
            const tabela = isSubstituicao ? 'substituicoes_escalas' : 'folgas_escalas';
            const conflito = isSubstituicao
                ? 'escala_operacional_id,data_substituicao'
                : 'escala_operacional_id,data_folga';
            const selectSubFeriado = form.querySelector('[data-campo-substituto-feriado] select');
            const destinoFeriado = !isSubstituicao && valores.tipo === 'feriado';
            const motoristaAlvo = isSubstituicao ? substitutoInformado : (destinoFeriado ? selectSubFeriado?.value : null);
            if (destinoFeriado && !motoristaAlvo) {
                alert('Selecione o motorista substituto para a folga de feriado.');
                return;
            }
            if (destinoFeriado) {
                const { error: erroFeriado } = await window.supabaseClient
                    .from('folgas_escalas')
                    .upsert(valores, { onConflict: 'escala_operacional_id,data_folga' });
                if (erroFeriado) {
                    alert(`Não foi possível registrar a folga de feriado: ${erroFeriado.message}`);
                    return;
                }
            }

            if (motoristaAlvo && motoristaAlvo !== '__BRANCO__') {
                const conflitosAlocacao = escalasCarregadas.filter(item =>
                    item.data_escala === dateInput.value
                    && item.escala_operacional_id
                    && item.escala_operacional_id !== escalaId
                    && !item.escala_em_branco
                    && (item.motorista_substituto_id || item.motorista_id) === motoristaAlvo
                );
                if (conflitosAlocacao.length) {
                    const idsOrigem = [...new Set(conflitosAlocacao.map(item => item.escala_operacional_id))];
                    const codigosOrigem = idsOrigem
                        .map(id => escalasOperacionaisCarregadas.find(item => item.id === id)?.codigo || 'outra escala')
                        .join(', ');
                    const dataBr = formatarData(dateInput.value);
                    const confirmar = window.confirm(
                        `Este motorista já está escalado na(s) escala(s) ${codigosOrigem} em ${dataBr}.\n\n` +
                        `Ao confirmar, ele será movido para a escala ${escala.codigo} nesta data e a(s) escala(s) ${codigosOrigem} ficará(ão) EM BRANCO nesse dia.\n\nDeseja continuar?`
                    );
                    if (!confirmar) {
                        return;
                    }
                    const { error: erroRealocar } = await window.supabaseClient.rpc('realocar_motorista_escala', {
                        p_escala_destino_id: escalaId,
                        p_data: dateInput.value,
                        p_motorista_id: motoristaAlvo
                    });
                    if (erroRealocar) {
                        alert(`Não foi possível realocar o motorista: ${erroRealocar.message}`);
                        return;
                    }
                    for (const idOrigem of idsOrigem) {
                        await window.supabaseClient
                            .from('escalas_dias_em_branco')
                            .upsert(
                                { escala_operacional_id: idOrigem, data_escala: dateInput.value, user_id: usuarioLogado.id },
                                { onConflict: 'escala_operacional_id,data_escala' }
                            );
                        await window.supabaseClient.rpc('aplicar_dia_em_branco', {
                            p_escala_operacional_id: idOrigem,
                            p_data: dateInput.value
                        });
                    }
                    await carregarEscalas();
                    return;
                }
            }

            if (isSubstituicao) {
                await window.supabaseClient
                    .from('escalas_dias_em_branco')
                    .delete()
                    .eq('escala_operacional_id', escalaId)
                    .eq('data_escala', dateInput.value);
            }
            const { error } = await window.supabaseClient.from(tabela).upsert(valores, { onConflict: conflito });
            if (error) {
                alert(`Não foi possível registrar ${isSubstituicao ? 'a substituição' : 'a exceção'}: ${error.message}`);
                return;
            }
            if (isSubstituicao) {
                await window.supabaseClient
                    .from('escalas_trabalho')
                    .update({ escala_em_branco: false })
                    .eq('escala_operacional_id', escalaId)
                    .eq('data_escala', dateInput.value);
            } else if (destinoFeriado) {
                const { error: erroSubFeriado } = await window.supabaseClient
                    .from('substituicoes_escalas')
                    .upsert(
                        {
                            escala_operacional_id: escalaId,
                            data_substituicao: dateInput.value,
                            motorista_substituto_id: motoristaAlvo,
                            user_id: usuarioLogado.id
                        },
                        { onConflict: 'escala_operacional_id,data_substituicao' }
                    );
                if (erroSubFeriado) {
                    await window.supabaseClient
                        .from('escalas_dias_em_branco')
                        .upsert(
                            { escala_operacional_id: escalaId, data_escala: dateInput.value, user_id: usuarioLogado.id },
                            { onConflict: 'escala_operacional_id,data_escala' }
                        );
                    await window.supabaseClient.rpc('aplicar_dia_em_branco', {
                        p_escala_operacional_id: escalaId,
                        p_data: dateInput.value
                    });
                    alert(`O substituto informado não está disponível em ${formatarData(dateInput.value)} (de folga ou já alocado). O feriado foi registrado e o dia ficará EM BRANCO; ajuste o substituto depois.`);
                }
            }
            await carregarEscalas();
        });
    }

    if (listaEscalas) {
        listaEscalas.addEventListener('change', event => {
            const tipo = event.target.closest('select[data-tipo-excecao]');
            if (!tipo) return;
            const campo = tipo.closest('form')?.querySelector('[data-campo-substituto-feriado]');
            if (campo) campo.classList.toggle('d-none', tipo.value !== 'feriado');
        });
    }

    async function restaurarDiaEmBranco(botao) {
        const escalaId = botao.dataset.id;
        const form = botao.closest('form');
        const dateInput = form ? form.querySelector('input[type="date"]') : null;
        const escala = escalasOperacionaisCarregadas.find(item => item.id === escalaId);
        if (!dateInput || !dateInput.value || !escala) {
            alert('Informe a data para restaurar o titular.');
            return;
        }
        const dataBr = formatarData(dateInput.value);
        if (!window.confirm(`Restaurar o titular na escala ${escala.codigo} em ${dataBr}? A marcação de "em branco" será removida.`)) {
            return;
        }
        await window.supabaseClient
            .from('escalas_dias_em_branco')
            .delete()
            .eq('escala_operacional_id', escalaId)
            .eq('data_escala', dateInput.value);
        await window.supabaseClient
            .from('substituicoes_escalas')
            .delete()
            .eq('escala_operacional_id', escalaId)
            .eq('data_substituicao', dateInput.value);
        const { error } = await window.supabaseClient
            .from('escalas_trabalho')
            .update({ escala_em_branco: false })
            .eq('escala_operacional_id', escalaId)
            .eq('data_escala', dateInput.value);
        if (error) {
            alert(`Não foi possível restaurar o titular: ${error.message}`);
            return;
        }
        await carregarEscalas();
    }

    function abrirTrocarTitular(id) {
        if (!['Administração', 'Operacional', 'TI'].includes(setorUsuario)) {
            alert('Seu setor não tem permissão para trocar titulares.');
            return;
        }
        const escala = escalasOperacionaisCarregadas.find(item => item.id === id);
        if (!escala) return;
        document.getElementById('trocarTitularOrigemId').value = escala.id;
        document.getElementById('trocarTitularOrigemCodigo').textContent = escala.codigo;
        const select = document.getElementById('trocarTitularDestinoId');
        select.innerHTML = '<option value="">Selecione a escala...</option>' + escalasOperacionaisCarregadas
            .filter(item => item.id !== escala.id)
            .map(item => {
                const nome = motoristasCarregados.find(m => m.id === item.motorista_titular_id)?.nome || 'sem titular';
                return `<option value="${escaparHtml(item.id)}">${escaparHtml(item.codigo)} — ${escaparHtml(nome)}</option>`;
            }).join('');
        bootstrap.Modal.getOrCreateInstance(document.getElementById('modalTrocarTitular')).show();
    }

    document.getElementById('formTrocarTitular')?.addEventListener('submit', async event => {
        event.preventDefault();
        const origemId = document.getElementById('trocarTitularOrigemId').value;
        const destinoId = document.getElementById('trocarTitularDestinoId').value;
        if (!origemId || !destinoId) {
            alert('Selecione a escala para trocar os titulares.');
            return;
        }
        const origem = escalasOperacionaisCarregadas.find(item => item.id === origemId);
        const destino = escalasOperacionaisCarregadas.find(item => item.id === destinoId);
        const nomeOrigem = motoristasCarregados.find(m => m.id === origem?.motorista_titular_id)?.nome || 'sem titular';
        const nomeDestino = motoristasCarregados.find(m => m.id === destino?.motorista_titular_id)?.nome || 'sem titular';
        const confirmar = window.confirm(
            `Trocar os titulares entre ${origem?.codigo} (${nomeOrigem}) e ${destino?.codigo} (${nomeDestino})?\n\n` +
            'As viagens de hoje em diante serão reatribuídas ao novo titular de cada escala. O histórico anterior é preservado.'
        );
        if (!confirmar) return;
        const submit = document.querySelector('#formTrocarTitular button[type="submit"]');
        submit.disabled = true;
        try {
            const { error } = await window.supabaseClient.rpc('trocar_titulares_escalas', {
                p_escala_a: origemId,
                p_escala_b: destinoId
            });
            if (error) throw error;
            bootstrap.Modal.getInstance(document.getElementById('modalTrocarTitular'))?.hide();
            await carregarEscalasOperacionais();
            await carregarEscalas();
        } catch (error) {
            alert(`Não foi possível trocar os titulares: ${error.message}`);
        } finally {
            submit.disabled = false;
        }
    });

    function abrirMotoristasLivres() {
        if (!listaMotoristasLivres) return;
        bootstrap.Modal.getOrCreateInstance(modalMotoristasLivres).show();
        carregarMotoristasLivres();
    }

    async function carregarMotoristasLivres() {
        const dataIso = filtroData?.value || '';
        if (!dataIso) {
            avisoMotoristasLivres.textContent = 'Selecione uma data no filtro (campo Data) para listar os motoristas sem escala.';
            listaMotoristasLivres.innerHTML = '';
            return;
        }
        avisoMotoristasLivres.textContent = 'Carregando...';
        listaMotoristasLivres.innerHTML = '';

        const { data: viagens, error: erroViagens } = await window.supabaseClient
            .from('escalas_trabalho')
            .select('motorista_id, motorista_substituto_id, escala_em_branco')
            .eq('data_escala', dataIso);
        if (erroViagens) {
            avisoMotoristasLivres.textContent = `Não foi possível carregar as viagens: ${erroViagens.message}`;
            return;
        }
        const idsEscalados = new Set();
        (viagens || []).forEach(viagem => {
            if (!viagem.escala_em_branco && viagem.motorista_id) idsEscalados.add(viagem.motorista_id);
            if (viagem.motorista_substituto_id) idsEscalados.add(viagem.motorista_substituto_id);
        });
        const { data: substituicoesData } = await window.supabaseClient
            .from('substituicoes_escalas')
            .select('motorista_substituto_id')
            .eq('data_substituicao', dataIso);
        (substituicoesData || []).forEach(sub => {
            if (sub.motorista_substituto_id) idsEscalados.add(sub.motorista_substituto_id);
        });
        const idsFolga = new Set((folgasDiaCarregadas || []).map(f => f.motorista_titular_id).filter(Boolean));

        const { data: afastamentos, error: erroAfast } = await window.supabaseClient
            .from('afastamentos_funcionarios')
            .select('funcionario_id, data_inicio, data_fim')
            .lte('data_inicio', dataIso)
            .or(`data_fim.is.null,data_fim.gte.${dataIso}`);
        if (erroAfast) {
            avisoMotoristasLivres.textContent = `Não foi possível carregar os afastamentos: ${erroAfast.message}`;
            return;
        }
        const idsAfastados = new Set((afastamentos || []).map(a => a.funcionario_id).filter(Boolean));

        const ehMotorista = m => String(m.cargos?.nome || '').trim().toLocaleLowerCase('pt-BR').includes('motorista');
        let motoristas = motoristasCarregados.filter(ehMotorista);
        const notas = [];
        if (!motoristas.length && motoristasCarregados.length) {
            motoristas = motoristasCarregados.slice();
            notas.push('nenhum funcionário com cargo de motorista, exibindo todos os ativos');
        }
        if (erroFolgasDia) notas.push('não foi possível confirmar as folgas do dia');

        const livres = motoristas
            .filter(m => !idsEscalados.has(m.id) && !idsFolga.has(m.id) && !idsAfastados.has(m.id))
            .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));

        const dataBr = formatarData(dataIso);
        const sufixo = notas.length ? ` (${notas.join('; ')})` : '';
        if (!livres.length) {
            avisoMotoristasLivres.textContent = `Nenhum motorista sem escala em ${dataBr}${sufixo}.`;
            return;
        }
        avisoMotoristasLivres.textContent = `${livres.length} motorista(s) sem escala (sem viagem, sem folga e sem afastamento) em ${dataBr}${sufixo}.`;
        listaMotoristasLivres.innerHTML = `<div class="table-responsive"><table class="table table-sm align-middle mb-0"><thead><tr><th>Nome</th><th>Matrícula</th><th>Cargo</th></tr></thead><tbody>${livres.map(m => `<tr><td>${escaparHtml(m.nome || '-')}</td><td>${escaparHtml(m.matricula || '-')}</td><td>${escaparHtml(m.cargos?.nome || '-')}</td></tr>`).join('')}</tbody></table></div>`;
    }

    if (btnMotoristasLivres) btnMotoristasLivres.addEventListener('click', abrirMotoristasLivres);

    function resetarFormularioEscalaOperacional() {
        formEscalaOperacional.reset();
        document.querySelectorAll('#motoristaSubstitutoFixoEscala option').forEach(option => {
            option.disabled = false;
        });
        document.getElementById('escalaOperacionalIdEdicao').value = '';
        document.getElementById('tituloModalEscalaOperacional').textContent = 'Nova escala operacional';
        formEscalaOperacional.querySelector('button[type="submit"]').textContent = 'Salvar escala';
        document.getElementById('linhaPadraoEscala').value = '';
        document.getElementById('tabelaPadraoEscala').value = '';
        ['jornadaUtilInicio','jornadaUtilFim','jornadaSabInicio','jornadaSabFim','jornadaDomInicio','jornadaDomFim'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
        alternarCamposGrupoFolga();
        preencherRevezamentoFolga('');
    }

    function editarEscalaOperacional(id) {
        if (!['Administração', 'Operacional', 'TI'].includes(setorUsuario)) {
            alert('Seu setor não tem permissão para alterar escalas.');
            return;
        }
        const escala = escalasOperacionaisCarregadas.find(item => item.id === id);
        if (!escala) return;
        document.getElementById('escalaOperacionalIdEdicao').value = escala.id;
        document.getElementById('codigoEscalaOperacional').value = escala.codigo;
        document.getElementById('motoristaTitularEscala').value = escala.motorista_titular_id;
        document.getElementById('motoristaSubstitutoFixoEscala').value = escala.motorista_substituto_fixo_id || '';
        document.getElementById('motoristaTitularEscala').dispatchEvent(new Event('change'));
        document.getElementById('regraFolgaEscala').value = escala.regra_folga_id || '';
        preencherCamposGrupoFolga(escala.id);
        preencherRevezamentoFolga(escala.id);
        document.getElementById('inicioVigenciaEscala').value = escala.inicio_vigencia;
        document.getElementById('fimVigenciaEscala').value = escala.fim_vigencia || '';
        document.getElementById('localBaseEscala').value = escala.local_base || '';
        document.getElementById('linhaPadraoEscala').value = escala.linha_id || '';
        document.getElementById('tabelaPadraoEscala').value = escala.tabela || '';
        preencherJornadasTipoDia(escala.id);
        document.getElementById('observacaoEscala').value = escala.observacao || '';
        document.getElementById('tituloModalEscalaOperacional').textContent = `Editar escala ${escala.codigo}`;
        formEscalaOperacional.querySelector('button[type="submit"]').textContent = 'Atualizar escala';
        bootstrap.Modal.getOrCreateInstance(modalEscalaOperacional).show();
    }

    document.getElementById('grupoFolgaEscala')?.addEventListener('change', () => {
        const grupoEl = document.getElementById('grupoFolgaEscala');
        const vigenciaEl = document.getElementById('vigenciaGrupoEscala');
        if (grupoEl?.value && vigenciaEl && !vigenciaEl.value) {
            vigenciaEl.value = document.getElementById('inicioVigenciaEscala').value || '';
        }
        alternarCamposGrupoFolga();
    });

    if (formEscalaOperacional) {
        formEscalaOperacional.addEventListener('submit', async event => {
            event.preventDefault();
            const codigo = document.getElementById('codigoEscalaOperacional').value.trim().toUpperCase();
            const inicio = document.getElementById('inicioVigenciaEscala').value;
            const fim = document.getElementById('fimVigenciaEscala').value || null;
            if (!/^\d{4}\.\d{2}[A-Z]?$/.test(codigo)) {
                alert('Use o formato 0022.01 ou 0022.01A para o código.');
                return;
            }
            if (fim && fim < inicio) {
                alert('O fim da vigência não pode ser anterior ao início.');
                return;
            }

            const id = document.getElementById('escalaOperacionalIdEdicao').value;
            const payload = {
                codigo,
                motorista_titular_id: document.getElementById('motoristaTitularEscala').value || null,
                motorista_substituto_fixo_id: document.getElementById('motoristaSubstitutoFixoEscala').value || null,
                regra_folga_id: document.getElementById('regraFolgaEscala').value || null,
                linha_id: document.getElementById('linhaPadraoEscala').value || null,
                tabela: document.getElementById('tabelaPadraoEscala').value ? Number(document.getElementById('tabelaPadraoEscala').value) : null,
                inicio_vigencia: inicio,
                fim_vigencia: fim,
                local_base: document.getElementById('localBaseEscala').value.trim() || null,
                observacao: document.getElementById('observacaoEscala').value.trim() || null
            };
            const submit = formEscalaOperacional.querySelector('button[type="submit"]');
            submit.disabled = true;
            try {
                const request = id
                    ? window.supabaseClient.from('escalas_operacionais').update(payload).eq('id', id).select('id').single()
                    : window.supabaseClient.from('escalas_operacionais').insert({ ...payload, user_id: usuarioLogado.id }).select('id').single();
                const { data: escalaSalva, error } = await request;
                if (error) throw error;
                await salvarGrupoFolga(escalaSalva.id);
                await salvarRevezamentoFolga(escalaSalva.id);
                await salvarJornadasTipoDia(escalaSalva.id);
                bootstrap.Modal.getInstance(modalEscalaOperacional)?.hide();
                resetarFormularioEscalaOperacional();
                await carregarFolgaConfig();
                await carregarRevezamentoFolga();
                await carregarEscalasOperacionais();
                await carregarEscalas();
            } catch (error) {
                alert(`Não foi possível salvar a escala: ${error.message}`);
            } finally {
                submit.disabled = false;
            }
        });
    }

    function alternarCamposGrupoFolga() {
        const grupo = document.getElementById('grupoFolgaEscala')?.value || '';
        const visivel = {
            dia_fixo: ['revezamento', 'dom_dia', 'sab_dia'].includes(grupo),
            equipe: grupo === 'revezamento',
            ancora: grupo === 'revezamento',
            vigencia: Boolean(grupo)
        };
        document.querySelectorAll('#formEscalaOperacional [data-grupo-campo]').forEach(campo => {
            campo.classList.toggle('d-none', !visivel[campo.dataset.grupoCampo]);
        });
        const campoRegraAntiga = document.getElementById('campoRegraFolgaEscala');
        if (campoRegraAntiga) campoRegraAntiga.classList.toggle('d-none', Boolean(grupo));
    }

    function preencherCamposGrupoFolga(escalaId) {
        const config = [...folgaConfigCarregadas]
            .filter(item => item.escala_operacional_id === escalaId)
            .sort((a, b) => (a.data_inicio < b.data_inicio ? 1 : -1))[0];
        document.getElementById('grupoFolgaEscala').value = config?.grupo || '';
        document.getElementById('diaFixoFolgaEscala').value = config?.dia_fixo ?? '';
        document.getElementById('equipeFolgaEscala').value = config?.equipe || '';
        document.getElementById('ancoraFolgaEscala').value = config?.data_ancora || '';
        document.getElementById('vigenciaGrupoEscala').value = config?.data_inicio || '';
        alternarCamposGrupoFolga();
    }

    async function carregarJornadasTipoDia() {
        const { data, error } = await window.supabaseClient
            .from('escala_operacional_jornadas')
            .select('escala_operacional_id, tipo_dia_id, hora_inicio, hora_fim');
        if (error) {
            console.warn('Jornadas por tipo ainda nao disponiveis:', error.message);
            jornadasTipoDiaCarregadas = [];
            return;
        }
        jornadasTipoDiaCarregadas = data || [];
    }

    function preencherJornadasTipoDia(escalaId) {
        const porTipo = new Map(jornadasTipoDiaCarregadas
            .filter(j => j.escala_operacional_id === escalaId)
            .map(j => [Number(j.tipo_dia_id), j]));
        const mapa = { 1: ['jornadaUtilInicio','jornadaUtilFim'], 2: ['jornadaSabInicio','jornadaSabFim'], 3: ['jornadaDomInicio','jornadaDomFim'] };
        Object.entries(mapa).forEach(([tipo, [iniId, fimId]]) => {
            const reg = porTipo.get(Number(tipo));
            document.getElementById(iniId).value = reg?.hora_inicio ? String(reg.hora_inicio).slice(0, 5) : '';
            document.getElementById(fimId).value = reg?.hora_fim ? String(reg.hora_fim).slice(0, 5) : '';
        });
    }

    async function salvarJornadasTipoDia(escalaId) {
        const registros = [
            { tipo_dia_id: 1, ini: 'jornadaUtilInicio', fim: 'jornadaUtilFim' },
            { tipo_dia_id: 2, ini: 'jornadaSabInicio', fim: 'jornadaSabFim' },
            { tipo_dia_id: 3, ini: 'jornadaDomInicio', fim: 'jornadaDomFim' }
        ].map(({ tipo_dia_id, ini, fim }) => {
            const horaInicio = document.getElementById(ini).value || null;
            const horaFim = document.getElementById(fim).value || null;
            if (!horaInicio && !horaFim) return null;
            return { escala_operacional_id: escalaId, tipo_dia_id, hora_inicio: horaInicio, hora_fim: horaFim, user_id: usuarioLogado.id };
        }).filter(Boolean);

        const { error: erroLimpeza } = await window.supabaseClient
            .from('escala_operacional_jornadas')
            .delete()
            .eq('escala_operacional_id', escalaId);
        if (erroLimpeza) throw erroLimpeza;
        if (!registros.length) return;
        const { error } = await window.supabaseClient.from('escala_operacional_jornadas').insert(registros);
        if (error) throw error;
    }

    async function salvarGrupoFolga(escalaId) {
        const grupo = document.getElementById('grupoFolgaEscala').value;
        const dataInicio = document.getElementById('vigenciaGrupoEscala').value;
        if (grupo && !dataInicio) {
            throw new Error('Preencha o campo "Vigência do grupo" (a data a partir de quando o rodízio de folga vale).');
        }
        const { error: erroLimpeza } = await window.supabaseClient
            .from('escala_folga_config')
            .delete()
            .eq('escala_operacional_id', escalaId);
        if (erroLimpeza) throw erroLimpeza;
        if (!grupo) return;
        const payload = {
            escala_operacional_id: escalaId,
            grupo,
            dia_fixo: document.getElementById('diaFixoFolgaEscala').value || null,
            equipe: document.getElementById('equipeFolgaEscala').value || null,
            data_ancora: document.getElementById('ancoraFolgaEscala').value || null,
            data_inicio: dataInicio,
            data_fim: null,
            user_id: usuarioLogado.id
        };
        const { error } = await window.supabaseClient.from('escala_folga_config').insert(payload);
        if (error) throw error;
    }

    async function excluirExcecaoFolga(id) {
        if (!['Administração', 'Operacional', 'TI'].includes(setorUsuario)) return;
        if (!window.confirm('Remover esta exceção? O ciclo padrão voltará a determinar o dia.')) return;
        const { error } = await window.supabaseClient.from('folgas_escalas').delete().eq('id', id);
        if (error) {
            alert(`Não foi possível remover a exceção: ${error.message}`);
            return;
        }
        await carregarEscalas();
    }

    async function excluirSubstituicao(id) {
        if (!['Administração', 'Operacional', 'TI'].includes(setorUsuario)) return;
        if (!window.confirm('Remover esta substituição? Nas folgas, a cobertura voltará ao substituto fixo ou ficará em branco se ele estiver indisponível.')) return;
        const { error } = await window.supabaseClient.from('substituicoes_escalas').delete().eq('id', id);
        if (error) {
            alert(`Não foi possível remover a substituição: ${error.message}`);
            return;
        }
        await carregarEscalas();
    }

    async function iniciarEscala() {
        const context = await window.requireModuleAccess('escala');
        if (!context) {
            return;
        }

        usuarioLogado = context.session.user;
        setorUsuario = context.sector;
        const nomeUsuario = context.profile.nome || usuarioLogado.email;
        document.getElementById('infoUsuario').textContent = `${nomeUsuario} - ${setorUsuario}`;

        await carregarLinhas();
        await carregarCarros();
        await carregarMotoristas();
        await carregarRegrasFolga();
        await carregarFolgaConfig();
        await carregarRevezamentoFolga();
        await carregarJornadasTipoDia();
        await carregarEscalasOperacionais();
        await carregarEscalas();
    }

    async function carregarLinhas() {
        const { data, error } = await window.supabaseClient
            .from('linhas')
            .select('id, nome')
            .order('nome');

        const selectLinha = document.getElementById('escalaLinhaId');
        const filtroLinhaSelect = document.getElementById('filtroLinha');

        if (error) {
            console.error('Erro ao buscar linhas:', error);
            return;
        }

        linhasCarregadas = data || [];

        if (selectLinha) {
            selectLinha.innerHTML = '<option value="" selected>Selecione a linha...</option>' + data.map(linha =>
                `<option value="${linha.id}">${escaparHtml(linha.nome)}</option>`
            ).join('');
        }

        if (filtroLinhaSelect) {
            filtroLinhaSelect.innerHTML = '<option value="">Todas as Linhas</option>';
            filtroLinhaSelect.innerHTML += data.map(linha =>
                `<option value="${linha.id}">${escaparHtml(linha.nome)}</option>`
            ).join('');
        }

        const selectLinhaPadrao = document.getElementById('linhaPadraoEscala');
        if (selectLinhaPadrao) {
            const valorAtual = selectLinhaPadrao.value;
            selectLinhaPadrao.innerHTML = '<option value="">Selecione a linha...</option>' + data.map(linha =>
                `<option value="${linha.id}">${escaparHtml(linha.nome)}</option>`
            ).join('');
            if (valorAtual) selectLinhaPadrao.value = valorAtual;
        }
    }

    async function carregarCarros() {
        const { data, error } = await window.supabaseClient
            .from('carros')
            .select('id, numero_ordem, modelo')
            .order('numero_ordem');

        const selectCarro = document.getElementById('escalaCarroId');

        if (error) {
            console.error('Erro ao buscar carros:', error);
            return;
        }

        carrosCarregados = data || [];

        if (selectCarro) {
            selectCarro.innerHTML = '<option value="" selected>Selecione o carro...</option>' + data.map(carro => {
                const label = carro.modelo ? `${carro.numero_ordem} - ${carro.modelo}` : carro.numero_ordem;
                return `<option value="${carro.id}">${escaparHtml(label)}</option>`;
            }).join('');
        }
    }

    async function carregarMotoristas() {
        const { data, error } = await window.supabaseClient
            .from('funcionarios')
            .select('id, nome, matricula, funcao, cargo_id, cargos(nome)')
            .eq('ativo', true)            .order('nome');

        const selectMotorista = document.getElementById('escalaMotoristaId');

        if (error) {
            console.error('Erro ao buscar funcionários:', error);
            return;
        }

        motoristasCarregados = data || [];
        if (selectMotorista) {
            selectMotorista.innerHTML = '<option value="" selected>Selecione o motorista...</option>' + motoristasCarregados.map(motorista =>
                `<option value="${motorista.id}">${escaparHtml(motorista.nome)} (${escaparHtml(motorista.matricula)})</option>`
            ).join('');
        }

        const selectTitular = document.getElementById('motoristaTitularEscala');
        const opcoesMotoristas = motoristasCarregados.map(motorista =>
            `<option value="${motorista.id}">${escaparHtml(motorista.nome)} (${escaparHtml(motorista.matricula)})</option>`
        ).join('');
        if (selectTitular) selectTitular.innerHTML = '<option value="">Selecione o motorista...</option>' + opcoesMotoristas;

        const selectSubstitutoFixo = document.getElementById('motoristaSubstitutoFixoEscala');
        if (selectSubstitutoFixo) {
            selectSubstitutoFixo.innerHTML = '<option value="">Selecione o substituto...</option>' + opcoesMotoristas;
            selectTitular?.addEventListener('change', () => {
                const titularId = selectTitular.value;
                [...selectSubstitutoFixo.options].forEach(option => {
                    option.disabled = Boolean(titularId && option.value === titularId);
                    if (option.value === titularId && option.selected) selectSubstitutoFixo.value = '';
                });
            });
        }
    }

    async function carregarRegrasFolga() {
        const { data, error } = await window.supabaseClient
            .from('regras_folga_escalas')
            .select('id, codigo, nome, padrao_ciclo, ativa')
            .order('codigo');
        if (error) {
            console.error('Erro ao carregar regras de folga:', error);
            return;
        }
        regrasFolgaCarregadas = data || [];
        const select = document.getElementById('regraFolgaEscala');
        if (select) select.innerHTML = '<option value="">Sem regra automática</option>' + regrasFolgaCarregadas.map(regra =>
            `<option value="${regra.id}" ${regra.ativa ? '' : 'disabled'}>${escaparHtml(regra.codigo)} — ${escaparHtml(regra.nome)}${regra.ativa ? '' : ' (inativa)'}</option>`
        ).join('');
    }

    async function carregarFolgaConfig() {
        const { data, error } = await window.supabaseClient
            .from('escala_folga_config')
            .select('id, escala_operacional_id, grupo, dia_fixo, equipe, data_ancora, data_inicio, data_fim')
            .order('data_inicio');
        if (error) {
            console.error('Erro ao carregar configuracao de folga 5x2:', error);
            return;
        }
        folgaConfigCarregadas = data || [];
    }

    async function carregarRevezamentoFolga() {
        const { data, error } = await window.supabaseClient
            .from('escalas_revezamento_folga')
            .select('id, escala_operacional_id, dia_semana, escala_substituta_id');
        if (error) {
            console.error('Erro ao carregar revezamento de folgas:', error);
            return;
        }
        revezamentoFolgaCarregadas = data || [];
    }

    function preencherRevezamentoFolga(escalaId) {
        const opcoes = escalasOperacionaisCarregadas
            .filter(item => item.id !== escalaId)
            .map(item => `<option value="${item.id}">${escaparHtml(item.codigo)}</option>`)
            .join('');
        document.querySelectorAll('#formEscalaOperacional select[data-revez-dia]').forEach(select => {
            select.innerHTML = '<option value="">-</option>' + opcoes;
        });
        if (!escalaId) return;
        revezamentoFolgaCarregadas
            .filter(item => item.escala_operacional_id === escalaId)
            .forEach(item => {
                const select = document.querySelector(`#formEscalaOperacional select[data-revez-dia="${item.dia_semana}"]`);
                if (select) select.value = item.escala_substituta_id;
            });
    }

    async function salvarRevezamentoFolga(escalaId) {
        const { error: erroLimpeza } = await window.supabaseClient
            .from('escalas_revezamento_folga')
            .delete()
            .eq('escala_operacional_id', escalaId);
        if (erroLimpeza) throw erroLimpeza;
        const registros = [];
        document.querySelectorAll('#formEscalaOperacional select[data-revez-dia]').forEach(select => {
            if (select.value) {
                registros.push({
                    escala_operacional_id: escalaId,
                    dia_semana: Number(select.dataset.revezDia),
                    escala_substituta_id: select.value,
                    user_id: usuarioLogado.id
                });
            }
        });
        if (!registros.length) return;
        const { error } = await window.supabaseClient.from('escalas_revezamento_folga').insert(registros);
        if (error) throw error;
    }

    async function carregarEscalasOperacionais() {
        const { data, error } = await window.supabaseClient
            .from('escalas_operacionais')
            .select('id, codigo, motorista_titular_id, motorista_substituto_fixo_id, regra_folga_id, inicio_vigencia, fim_vigencia, local_base, observacao, linha_id, tabela, tipo_dia_operacao, hora_inicio_jornada, hora_fim_jornada')
            .order('codigo');
        if (error) {
            console.error('Erro ao carregar escalas operacionais:', error);
            if (listaEscalas) {
                listaEscalas.innerHTML = `<div class="alert alert-danger">Não foi possível carregar as escalas por código. Confira se as migrações escalas_operacionais.sql, escalas_substituto_fixo.sql e escalas_folgas_automaticas.sql foram aplicadas: ${escaparHtml(error.message)}</div>`;
            }
            return;
        }
        escalasOperacionaisCarregadas = data || [];
        const select = document.getElementById('escalaOperacionalId');
        if (select) {
            select.innerHTML = '<option value="">Sem escala vinculada (registro antigo)</option>' + escalasOperacionaisCarregadas.map(escala =>
                `<option value="${escala.id}">${escaparHtml(escala.codigo)}</option>`
            ).join('');
        }
        if (gradeEscalaOperacional) {
            const tipoSelecionado = gradeTipoDia ? Number(gradeTipoDia.value) : null;
            const escalasDoTipo = tipoSelecionado
                ? escalasOperacionaisCarregadas.filter(e => !e.tipo_dia_operacao || e.tipo_dia_operacao === tipoSelecionado)
                : escalasOperacionaisCarregadas;
            const valorAtual = gradeEscalaOperacional.value;
            gradeEscalaOperacional.innerHTML = '<option value="">Selecione a escala...</option>' + escalasDoTipo.map(escala =>
                `<option value="${escala.id}">${escaparHtml(escala.codigo)} · ${escaparHtml(escala.local_base || 'sem local-base')}</option>`
            ).join('');
            if (valorAtual && escalasDoTipo.some(e => e.id === valorAtual)) gradeEscalaOperacional.value = valorAtual;
        }
        if (gradeLinha) {
            gradeLinha.innerHTML = '<option value="">Selecione a linha...</option>' + linhasCarregadas.map(linha =>
                `<option value="${linha.id}">${escaparHtml(linha.nome)}</option>`
            ).join('');
        }
        if (gradeCarro) {
            gradeCarro.innerHTML = '<option value="">Todas as tabelas</option>';
        }
    }

    function formatarData(dataIso) {
        if (!dataIso) return '-';
        const data = new Date(dataIso + 'T00:00:00');
        return isNaN(data.getTime()) ? dataIso : data.toLocaleDateString('pt-BR');
    }

    async function escalaEstaEmFolga(escalaId, dataIso) {
        const escala = escalasOperacionaisCarregadas.find(item => item.id === escalaId);
        if (!escala || !dataIso || dataIso < escala.inicio_vigencia || (escala.fim_vigencia && dataIso > escala.fim_vigencia)) {
            return false;
        }

        try {
            const { data: ehFolga, error } = await window.supabaseClient.rpc('escala_dia_eh_folga', {
                p_escala_operacional_id: escalaId,
                p_data: dataIso
            });
            if (!error) return Boolean(ehFolga);
        } catch (erroRpc) {
            console.warn('Consulta de folga via RPC falhou; usando cálculo local.', erroRpc);
        }

        const excecao = folgasCarregadas.find(item =>
            item.escala_operacional_id === escalaId && item.data_folga === dataIso
        );
        if (excecao) return ['folga', 'feriado'].includes(excecao.tipo);

        const regra = regrasFolgaCarregadas.find(item => item.id === escala.regra_folga_id);
        if (!regra?.padrao_ciclo) return false;

        const inicio = Date.parse(`${escala.inicio_vigencia}T00:00:00Z`);
        const data = Date.parse(`${dataIso}T00:00:00Z`);
        const diasDesdeInicio = Math.floor((data - inicio) / 86400000);
        return regra.padrao_ciclo[diasDesdeInicio % regra.padrao_ciclo.length] === 'F';
    }

    async function atualizarAvisoFolga() {
        const aviso = document.getElementById('avisoFolgaEscala');
        if (!aviso) return;
        const escalaId = document.getElementById('escalaOperacionalId')?.value;
        const data = document.getElementById('escalaData')?.value;
        const escala = escalasOperacionaisCarregadas.find(item => item.id === escalaId);
        if (!escalaId || !data || !(await escalaEstaEmFolga(escalaId, data))) {
            aviso.textContent = '';
            aviso.className = 'form-text';
            return;
        }

        const substituto = motoristasCarregados.find(item => item.id === escala.motorista_substituto_fixo_id);
        aviso.textContent = substituto
            ? `Folga prevista. ${substituto.nome} cobrirá se estiver livre; se estiver em outra escala no dia, a viagem ficará como "Escala em branco".`
            : 'Folga prevista sem substituto fixo. A cobertura ficará como "Escala em branco" até ser definida.';
        aviso.className = substituto ? 'form-text text-warning-emphasis' : 'form-text text-danger';
    }

    function formatarHora(hora) {
        if (!hora) return '-';

        const valor = String(hora).trim();
        const formato12Horas = valor.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);

        if (formato12Horas) {
            let horaNumerica = Number(formato12Horas[1]) % 12;
            if (formato12Horas[3].toUpperCase() === 'PM') horaNumerica += 12;
            return `${String(horaNumerica).padStart(2, '0')}:${formato12Horas[2]}`;
        }

        const formato24Horas = valor.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
        if (formato24Horas) {
            return `${formato24Horas[1].padStart(2, '0')}:${formato24Horas[2]}`;
        }

        return valor.substring(0, 5);
    }

    function configurarCampoHora(campo) {
        campo.addEventListener('input', () => {
            const digitos = campo.value.replace(/\D/g, '').slice(0, 4);
            campo.value = digitos.length > 2
                ? `${digitos.slice(0, 2)}:${digitos.slice(2)}`
                : digitos;
        });
    }

    function terminaNoDiaSeguinte(horaInicio, horaFim) {
        return Boolean(horaInicio && horaFim && formatarHora(horaFim) < formatarHora(horaInicio));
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

    async function gerarPdfEscala() {
        const dataSelecionada = filtroData?.value || '';
        const linhaSelecionada = filtroLinha?.value || '';

        if (!dataSelecionada) {
            alert('Selecione uma data e aplique o filtro antes de gerar o PDF.');
            return;
        }
        const codigoSelecionado = filtroCodigoEscala?.value.trim().toLocaleUpperCase('pt-BR') || '';
        if (!filtrosCarregados || filtrosCarregados.data !== dataSelecionada || filtrosCarregados.linha !== linhaSelecionada || filtrosCarregados.codigo !== codigoSelecionado) {
            alert('Aplique os filtros selecionados antes de gerar o PDF.');
            return;
        }

        if (escalasCarregadas.length === 0 && folgasDiaCarregadas.length === 0) {
            alert('Não há escalas para a data selecionada.');
            return;
        }

        const afastadosPdf = await obterAfastadosNaEscala();
        if (afastadosPdf.length) {
            const nomes = [...new Set(afastadosPdf.map(item => item.funcionario_nome))].join(', ');
            if (!window.confirm(`Atenção: há funcionário(s) afastado(s)/desativado(s) escalado(s) (${nomes}). O PDF será gerado com a vaga em branco. Deseja continuar?`)) {
                return;
            }
        }

        const paginaImpressao = window.open(`escala-impressao.html?v=${Date.now()}`, '_blank');
        if (!paginaImpressao) {
            alert('Permita a abertura de janelas pop-up para gerar o PDF.');
            return;
        }

        const motoristas = new Set(escalasCarregadas
            .filter(item => !item.escala_em_branco)
            .map(item => item.motorista_substituto?.id || item.motorista_id || item.funcionarios?.nome));
        const escalaOperacionalPorId = new Map(escalasOperacionaisCarregadas.map(escala => [escala.id, escala]));
        const gruposPorChave = new Map();
        [...escalasCarregadas]
            .sort((a, b) => (a.hora_inicio || '').localeCompare(b.hora_inicio || ''))
            .forEach(item => {
                const opId = item.escala_operacional_id || null;
                const chave = opId ? `op:${opId}` : `sem:${item.motorista_id || item.funcionarios?.nome || 'sem'}`;
                if (!gruposPorChave.has(chave)) {
                    const operacional = opId ? escalaOperacionalPorId.get(opId) : null;
                    gruposPorChave.set(chave, {
                        codigo: operacional?.codigo || 'Sem código',
                        titular: item.funcionarios?.nome || 'Motorista removido',
                        matricula: item.funcionarios?.matricula || '-',
                        localBase: operacional?.local_base || '',
                        jornada: operacional ? textoJornadasEscala(operacional) : '',
                        legado: !operacional,
                        substituto: '',
                        viagens: []
                    });
                }
                const grupo = gruposPorChave.get(chave);
                if (!item.escala_em_branco && item.motorista_substituto) {
                    grupo.substituto = item.motorista_substituto.nome;
                }
                const maisUmDia = terminaNoDiaSeguinte(item.hora_inicio, item.hora_fim);
                grupo.viagens.push({
                    data: formatarData(item.data_escala),
                    horario: `${formatarHora(item.hora_inicio)} - ${formatarHora(item.hora_fim)}${maisUmDia ? ' (+1 dia)' : ''}`,
                    sentido: item.sentido || '',
                    linha: item.linhas?.nome || 'Linha removida',
                    motorista: item.escala_em_branco
                        ? 'Escala em branco'
                        : item.motorista_substituto
                        ? item.motorista_substituto.nome
                        : item.funcionarios?.nome || 'Motorista removido',
                    carro: `${item.carros?.numero_ordem || 'Carro removido'}${item.carros?.modelo ? ` · ${item.carros.modelo}` : ''}`,
                    trajeto: `${item.local_inicio || 'Não informado'} - ${item.local_final || 'Não informado'}`
                });
            });
        const gruposOrdenados = [...gruposPorChave.values()].sort((a, b) =>
            (a.legado ? 'zzz' : a.codigo).localeCompare(b.legado ? 'zzz' : b.codigo, 'pt-BR', { numeric: true, sensitivity: 'base' }));
        const nomeLinha = linhaSelecionada
            ? filtroLinha.options[filtroLinha.selectedIndex]?.text || 'Linha selecionada'
            : 'Todas as linhas';
        const dadosImpressao = {
            data: formatarData(dataSelecionada),
            linha: nomeLinha,
            turnos: escalasCarregadas.filter(item => !item.escala_em_branco).length,
            motoristas: motoristas.size,
            folgas: folgasDiaCarregadas.length,
            geradoEm: new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
            grupos: gruposOrdenados,
            folgas: [...folgasDiaCarregadas]
                .sort((a, b) => (a.local_base || '').localeCompare(b.local_base || '', 'pt-BR')
                    || a.motorista_nome.localeCompare(b.motorista_nome, 'pt-BR'))
                .map(item => ({
                    local: item.local_base || 'Local não informado',
                    codigo: item.codigo,
                    motorista: item.motorista_nome,
                    matricula: item.matricula || '-',
                    substituto: item.substituto_disponivel ? item.substituto_nome : '',
                    situacao: item.substituto_disponivel
                        ? 'Substituto disponível'
                        : 'Escala em branco'
                }))
        };

        const mensagemImpressao = { tipo: 'ESCALA_PARA_IMPRESSAO', dados: dadosImpressao };
        const enviarDados = event => {
            if (event.origin !== window.location.origin || event.source !== paginaImpressao) return;

            if (event.data?.tipo === 'ESCALA_IMPRESSAO_PRONTA') {
                paginaImpressao.postMessage(mensagemImpressao, window.location.origin);
            } else if (event.data?.tipo === 'ESCALA_IMPRESSAO_RECEBIDA') {
                window.removeEventListener('message', enviarDados);
                window.clearInterval(intervaloEnvio);
            }
        };

        window.addEventListener('message', enviarDados);
        const intervaloEnvio = window.setInterval(() => {
            if (paginaImpressao.closed) {
                window.removeEventListener('message', enviarDados);
                window.clearInterval(intervaloEnvio);
                return;
            }
            paginaImpressao.postMessage(mensagemImpressao, window.location.origin);
        }, 500);
        paginaImpressao.addEventListener('beforeunload', () => {
            window.removeEventListener('message', enviarDados);
            window.clearInterval(intervaloEnvio);
        }, { once: true });
    }

    function primeiroUltimoDiaMes() {
        const hoje = new Date();
        const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        return { inicio: iso(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), fim: iso(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0)) };
    }

    function ehCodigoCompensacao(codigo) {
        return /COMP/i.test(String(codigo || ''));
    }

    function ehCodigoFolga(codigo, nome) {
        return /FOLGA/i.test(String(codigo || '')) || /FOLGA/i.test(String(nome || ''));
    }

    function rotuloTipoFolga(tipo) {
        return tipo === 'feriado' ? 'feriado' : (tipo === 'compensacao' ? 'comp.' : '');
    }

    function datasFolgaTexto(datas) {
        return datas.map(d => {
            const rot = rotuloTipoFolga(d.tipo);
            return `${formatarData(d.data)}${rot ? ` (${rot})` : ''}`;
        }).join(', ');
    }

    let tiposFolgaDisponiveis = null;

    async function preencherTiposFolgaRelatorio() {
        if (!relatorioFolgaTipos) return;
        if (!tiposFolgaDisponiveis) {
            const { data, error } = await window.supabaseClient.from('jornada_frequencias').select('codigo, nome').order('codigo');
            if (error) {
                console.error('Erro ao carregar os tipos de folga:', error);
                tiposFolgaDisponiveis = [];
            } else {
                tiposFolgaDisponiveis = data || [];
            }
        }
        if (relatorioFolgaTipos.options.length) return;
        const relevantes = tiposFolgaDisponiveis.filter(t => ehCodigoFolga(t.codigo, t.nome) || ehCodigoCompensacao(t.codigo));
        const lista = relevantes.length ? relevantes : tiposFolgaDisponiveis;
        relatorioFolgaTipos.innerHTML = lista.map(t => `<option value="${escaparHtml(t.codigo)}" selected>${escaparHtml(t.codigo)}${t.nome ? ` - ${escaparHtml(t.nome)}` : ''}</option>`).join('');
    }

    async function montarRelatorioFolgas(inicio, fim) {
        if (!inicio || !fim) return { erro: 'Informe a data inicial e a data final.' };
        if (inicio > fim) return { erro: 'A data inicial não pode ser maior que a data final.' };
        const tiposSelecionados = relatorioFolgaTipos ? [...relatorioFolgaTipos.selectedOptions].map(o => o.value) : [];
        let query = window.supabaseClient
            .from('jornadas')
            .select('data_jornada, frequencia_codigo, funcionarios!inner(nome, matricula, cargos(nome))')
            .gte('data_jornada', inicio)
            .lte('data_jornada', fim);
        if (tiposSelecionados.length) query = query.in('frequencia_codigo', tiposSelecionados);
        const { data, error } = await query;
        if (error) {
            console.error('Erro ao carregar as folgas do ponto:', error);
            return { erro: `Não foi possível carregar as folgas do ponto: ${error.message}` };
        }
        const { data: feriados } = await window.supabaseClient.from('feriados').select('data').gte('data', inicio).lte('data', fim);
        const datasFeriado = new Set((feriados || []).map(f => f.data));
        const mapa = new Map();
        (data || []).forEach(item => {
            const func = item.funcionarios;
            if (!func) return;
            const cargo = func.cargos?.nome || '';
            const chave = `${func.nome}|${func.matricula}`;
            if (!mapa.has(chave)) {
                mapa.set(chave, { nome: func.nome, matricula: func.matricula, ehMotorista: /motorista/i.test(cargo), datas: [], normal: 0, feriado: 0, compensacao: 0 });
            }
            const codigo = item.frequencia_codigo || '';
            const tipo = ehCodigoCompensacao(codigo) ? 'compensacao' : (datasFeriado.has(item.data_jornada) ? 'feriado' : 'normal');
            const reg = mapa.get(chave);
            reg[tipo] += 1;
            reg.datas.push({ data: item.data_jornada, tipo });
        });
        const todos = [...mapa.values()];
        let funcionarios = todos.filter(f => f.ehMotorista);
        const fallback = funcionarios.length === 0 && todos.length > 0;
        if (fallback) funcionarios = todos;
        funcionarios = funcionarios
            .map(f => ({ ...f, datas: f.datas.sort((a, b) => a.data.localeCompare(b.data)) }))
            .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
        return { inicio, fim, funcionarios, fallback };
    }

    function renderPreviaRelatorioFolgas(rel) {
        if (rel.erro) {
            relatorioFolgasPrevia.innerHTML = `<p class="text-danger small mb-0">${escaparHtml(rel.erro)}</p>`;
            relatorioFolgasAviso.textContent = '';
            btnGerarPdfRelatorioFolgas.disabled = true;
            relatorioFolgasDados = null;
            return;
        }
        relatorioFolgasDados = rel;
        const totalFolgas = rel.funcionarios.reduce((s, f) => s + f.datas.length, 0);
        const totalFeriado = rel.funcionarios.reduce((s, f) => s + f.feriado, 0);
        const totalComp = rel.funcionarios.reduce((s, f) => s + f.compensacao, 0);
        relatorioFolgasAviso.textContent = `${rel.funcionarios.length} funcionário(s) · ${totalFolgas} folga(s) entre ${formatarData(rel.inicio)} e ${formatarData(rel.fim)} (feriado: ${totalFeriado} · comp.: ${totalComp}).${rel.fallback ? ' Nenhum com cargo de motorista — exibindo todos.' : ''}`;
        if (!rel.funcionarios.length) {
            relatorioFolgasPrevia.innerHTML = '<p class="text-muted small mb-0">Nenhuma folga encontrada no período.</p>';
            btnGerarPdfRelatorioFolgas.disabled = true;
            return;
        }
        relatorioFolgasPrevia.innerHTML = `<table class="table table-sm align-middle mb-0">
            <thead><tr><th>Funcionário</th><th>Matrícula</th><th class="text-center">Qtd</th><th class="text-center">Feriado</th><th class="text-center">Comp.</th><th>Datas</th></tr></thead>
            <tbody>${rel.funcionarios.map(f => `<tr><td>${escaparHtml(f.nome)}</td><td>${escaparHtml(f.matricula)}</td><td class="text-center fw-bold">${f.datas.length}</td><td class="text-center">${f.feriado}</td><td class="text-center">${f.compensacao}</td><td>${escaparHtml(datasFolgaTexto(f.datas))}</td></tr>`).join('')}</tbody>
        </table>`;
        btnGerarPdfRelatorioFolgas.disabled = false;
    }

    async function previsualizarRelatorioFolgas() {
        relatorioFolgasPrevia.innerHTML = '<p class="text-muted small mb-0">Carregando...</p>';
        btnGerarPdfRelatorioFolgas.disabled = true;
        await preencherTiposFolgaRelatorio();
        const rel = await montarRelatorioFolgas(relatorioFolgaInicio?.value, relatorioFolgaFim?.value);
        renderPreviaRelatorioFolgas(rel);
    }

    function gerarPdfRelatorioFolgas() {
        if (!relatorioFolgasDados) return;
        const rel = relatorioFolgasDados;
        const totalFolgas = rel.funcionarios.reduce((s, f) => s + f.datas.length, 0);
        const totalFeriado = rel.funcionarios.reduce((s, f) => s + f.feriado, 0);
        const totalComp = rel.funcionarios.reduce((s, f) => s + f.compensacao, 0);
        const tiposTexto = relatorioFolgaTipos ? [...relatorioFolgaTipos.selectedOptions].map(o => o.textContent).join(', ') : 'Todos';
        const linhas = rel.funcionarios.map(f => `<tr><td>${escaparHtml(f.nome)}</td><td>${escaparHtml(f.matricula)}</td><td class="qtd">${f.datas.length}</td><td class="qtd">${f.feriado}</td><td class="qtd">${f.compensacao}</td><td>${escaparHtml(datasFolgaTexto(f.datas))}</td></tr>`).join('');
        const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de folgas</title><style>
            body { font-family: Arial, Helvetica, sans-serif; color: #23332f; margin: 32px; }
            h1 { color: #172f2a; font-size: 22px; margin: 0 0 4px; }
            .marca { color: #285f55; font-size: 12px; font-weight: 700; letter-spacing: 1.4px; text-transform: uppercase; }
            .sub { color: #64736f; font-size: 13px; margin: 0 0 18px; }
            table { width: 100%; border-collapse: collapse; }
            th { background: #285f55; color: #fff; font-size: 11px; text-transform: uppercase; letter-spacing: .5px; padding: 9px; text-align: left; }
            td { padding: 8px 9px; border-bottom: 1px solid #e3e9e6; font-size: 12px; vertical-align: top; }
            tbody tr:nth-child(even) { background: #f6f8f7; }
            td.qtd { text-align: center; font-weight: 700; }
            .rodape { margin-top: 16px; padding-top: 10px; border-top: 1px solid #dce5e1; color: #74817d; font-size: 10px; display: flex; justify-content: space-between; }
            @page { size: A4 portrait; margin: 15mm; }
            @media print { th { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
        </style></head><body>
            <div class="marca">Brisa Transporte</div>
            <h1>Relatório de folgas por funcionário</h1>
            <p class="sub">Período de ${escaparHtml(formatarData(rel.inicio))} a ${escaparHtml(formatarData(rel.fim))} · ${rel.funcionarios.length} funcionário(s) · ${totalFolgas} folga(s) (feriado: ${totalFeriado} · comp.: ${totalComp})</p>
            <p class="sub">Tipos: ${escaparHtml(tiposTexto)}</p>
            <table><thead><tr><th>Funcionário</th><th>Matrícula</th><th>Qtd</th><th>Feriado</th><th>Comp.</th><th>Datas das folgas</th></tr></thead><tbody>${linhas}</tbody></table>
            <div class="rodape"><span>Documento operacional · Brisa Transporte</span><span>Gerado em ${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></div>
            <script>window.onload = () => window.print();<\/script>
        </body></html>`;
        const janela = window.open('', '_blank');
        if (!janela) {
            alert('Permita a abertura de janelas pop-up para gerar o PDF.');
            return;
        }
        janela.document.open();
        janela.document.write(html);
        janela.document.close();
    }

    function iniciaisDoNome(nome) {
        return nome.split(/\s+/).filter(Boolean).slice(0, 2).map(parte => parte[0]).join('').toLocaleUpperCase('pt-BR') || '?';
    }

    async function carregarEscalas() {
        escalasCarregadas = [];
        filtrosCarregados = null;

        const codigoFiltro = filtroCodigoEscala?.value.trim().toLocaleUpperCase('pt-BR') || '';
        const escalasVisiveis = codigoFiltro
            ? escalasOperacionaisCarregadas.filter(escala => escala.codigo.toLocaleUpperCase('pt-BR').includes(codigoFiltro))
            : escalasOperacionaisCarregadas;
        const idsEscalasVisiveis = escalasVisiveis.map(escala => escala.id);
        const motoristaPorId = new Map(motoristasCarregados.map(motorista => [motorista.id, motorista]));

        let query = window.supabaseClient
            .from('escalas_trabalho')
            .select('*, linhas(nome), carros(numero_ordem, modelo)');

        if (filtroData && filtroData.value) {
            query = query.eq('data_escala', filtroData.value);
        }

        if (filtroLinha && filtroLinha.value) {
            query = query.eq('linha_id', filtroLinha.value);
        }

        if (codigoFiltro) {
            if (idsEscalasVisiveis.length === 0) {
                escalasCarregadas = [];
            } else {
                query = query.in('escala_operacional_id', idsEscalasVisiveis);
            }
        }

        let data = [];
        if (!codigoFiltro || idsEscalasVisiveis.length > 0) {
            const resultado = await query
                .order('data_escala', { ascending: false })
                .order('hora_inicio', { ascending: true });
            if (resultado.error) {
                console.error('Erro ao buscar viagens da escala:', resultado.error);
                listaEscalas.innerHTML = `<div class="alert alert-danger">Não foi possível carregar as viagens: ${escaparHtml(resultado.error.message)}</div>`;
                return;
            }
            data = resultado.data || [];
        }

        substituicoesCarregadas = [];
        if (idsEscalasVisiveis.length) {
            const resultadoSubstituicoes = await window.supabaseClient
                .from('substituicoes_escalas')
                .select('id, escala_operacional_id, data_substituicao, motorista_substituto_id, observacao')
                .in('escala_operacional_id', idsEscalasVisiveis);
            if (resultadoSubstituicoes.error) {
                console.error('Erro ao carregar substituições:', resultadoSubstituicoes.error);
                listaEscalas.innerHTML = `<div class="alert alert-danger">Não foi possível carregar as substituições por dia: ${escaparHtml(resultadoSubstituicoes.error.message)}</div>`;
                return;
            }
            substituicoesCarregadas = resultadoSubstituicoes.data || [];
        }

        const substituicaoPorEscalaData = new Map(substituicoesCarregadas.map(item => [
            `${item.escala_operacional_id}:${item.data_substituicao}`,
            item
        ]));
        data.forEach(item => {
            item.funcionarios = motoristaPorId.get(item.motorista_id) || null;
            const substituicao = substituicaoPorEscalaData.get(`${item.escala_operacional_id}:${item.data_escala}`);
            item.substituto_previsto_id = item.motorista_substituto_id || substituicao?.motorista_substituto_id || null;
            item.motorista_substituto = motoristaPorId.get(item.substituto_previsto_id) || null;
        });

        escalasCarregadas = data || [];
        filtrosCarregados = {
            data: filtroData?.value || '',
            linha: filtroLinha?.value || '',
            codigo: codigoFiltro
        };

        await atualizarStatusLiberacao();

        if (!listaEscalas) return;

        folgasCarregadas = [];
        const idsTodasEscalas = escalasOperacionaisCarregadas.map(escala => escala.id);
        if (idsTodasEscalas.length) {
            const resultadoFolgas = await window.supabaseClient
                .from('folgas_escalas')
                .select('id, escala_operacional_id, data_folga, tipo, observacao')
                .in('escala_operacional_id', idsTodasEscalas);
            if (resultadoFolgas.error) {
                console.error('Erro ao carregar exceções de folga:', resultadoFolgas.error);
                listaEscalas.innerHTML = `<div class="alert alert-danger">Não foi possível carregar as exceções de folga: ${escaparHtml(resultadoFolgas.error.message)}</div>`;
                return;
            }
            folgasCarregadas = resultadoFolgas.data || [];
        }

        const hojeFolga = new Date();
        const inicioFolga = new Date(Date.UTC(hojeFolga.getFullYear(), hojeFolga.getMonth(), hojeFolga.getDate()));
        const fimFolga = new Date(inicioFolga.getTime() + 55 * 86400000);
        const { data: folgasPeriodo, error: erroFolgasPeriodo } = await window.supabaseClient.rpc('escalas_folgas_periodo', {
            p_inicio: inicioFolga.toISOString().slice(0, 10),
            p_fim: fimFolga.toISOString().slice(0, 10)
        });
        folgasPeriodoPorEscala = new Map();
        folgasPeriodoServidorOk = !erroFolgasPeriodo;
        if (folgasPeriodoServidorOk) {
            (folgasPeriodo || []).forEach(item => {
                if (!folgasPeriodoPorEscala.has(item.escala_operacional_id)) folgasPeriodoPorEscala.set(item.escala_operacional_id, []);
                folgasPeriodoPorEscala.get(item.escala_operacional_id).push(item.data_folga);
            });
        }

        folgasDiaCarregadas = [];
        erroFolgasDia = null;
        if (filtroData?.value) {
            const resultadoFolgasDia = await window.supabaseClient.rpc('listar_folgas_operacionais', {
                p_data: filtroData.value
            });
            if (resultadoFolgasDia.error) {
                console.error('Erro ao carregar folgas automáticas:', resultadoFolgasDia.error);
                erroFolgasDia = resultadoFolgasDia.error.message;
            } else {
                folgasDiaCarregadas = resultadoFolgasDia.data || [];
            }
        }

        const podeAlterar = ['Administração', 'Operacional', 'TI'].includes(setorUsuario);
        const regraPorId = new Map(regrasFolgaCarregadas.map(regra => [regra.id, regra]));
        const folgaConfigPorEscala = new Map();
        folgaConfigCarregadas.forEach(cfg => {
            const atual = folgaConfigPorEscala.get(cfg.escala_operacional_id);
            if (!atual || cfg.data_inicio > atual.data_inicio) folgaConfigPorEscala.set(cfg.escala_operacional_id, cfg);
        });
        const folgasPorEscala = new Map();
        folgasCarregadas.forEach(folga => {
            if (!folgasPorEscala.has(folga.escala_operacional_id)) folgasPorEscala.set(folga.escala_operacional_id, new Map());
            folgasPorEscala.get(folga.escala_operacional_id).set(folga.data_folga, folga);
        });

        function gerarDatasFolga(escala) {
            const excecoes = folgasPorEscala.get(escala.id) || new Map();
            if (folgasPeriodoServidorOk) {
                return (folgasPeriodoPorEscala.get(escala.id) || [])
                    .map(dataIso => ({ data: dataIso, excecao: excecoes.get(dataIso) }));
            }
            const regra = regraPorId.get(escala.regra_folga_id);
            if (!regra) return [];
            const hoje = new Date();
            const inicio = new Date(Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()));
            const ancora = new Date(`${escala.inicio_vigencia}T00:00:00Z`);
            const fimVigencia = escala.fim_vigencia ? new Date(`${escala.fim_vigencia}T00:00:00Z`) : null;
            const padrao = regra.padrao_ciclo;
            const datas = [];
            for (let offset = 0; offset < 56; offset += 1) {
                const dia = new Date(inicio.getTime() + offset * 86400000);
                const dataIso = dia.toISOString().slice(0, 10);
                if (dia < ancora || (fimVigencia && dia > fimVigencia)) continue;
                const cicloOffset = Math.floor((dia.getTime() - ancora.getTime()) / 86400000) % padrao.length;
                const excecao = excecoes.get(dataIso);
                const folga = excecao ? excecao.tipo === 'folga' : padrao[cicloOffset] === 'F';
                if (folga) datas.push({ data: dataIso, excecao });
            }
            return datas;
        }

        function renderizarTabelaViagens(viagens, nomeGrupo) {
            if (!viagens.length) {
                return '<div class="escala-vazia">Nenhuma viagem vinculada a esta escala no período selecionado.</div>';
            }
            const linhas = viagens.map(item => {
                const linhaNome = item.linhas?.nome || 'Linha removida';
                const carroNome = item.carros?.numero_ordem || 'Carro removido';
                const modeloCarro = item.carros?.modelo;
                const substituto = item.motorista_substituto?.nome;
                const substitutoAusente = Boolean(item.substituto_previsto_id) && !substituto;
                const titularNome = item.funcionarios?.nome;
                const escalaEmBranco = Boolean(item.escala_em_branco);
                const motoristaDoDia = escalaEmBranco ? null : (substituto || titularNome);
                const etiqueta = escalaEmBranco
                    ? '<span class="badge text-bg-danger ms-1">Escala em branco</span>'
                    : (substitutoAusente
                        ? '<span class="badge text-bg-warning">SEM SUBSTITUTO</span>'
                        : (substituto ? `<span class="badge text-bg-warning ms-1">Substituto de ${escaparHtml(titularNome || 'titular')}</span>` : ''));
                const maisUmDia = terminaNoDiaSeguinte(item.hora_inicio, item.hora_fim);
                const acoes = podeAlterar ? `<div class="escala-acoes">
                        <button class="btn btn-sm btn-outline-primary" type="button" data-acao-escala="editar" data-id="${escaparHtml(item.id)}" aria-label="Editar viagem de ${escaparHtml(nomeGrupo)}">Editar</button>
                        <button class="btn btn-sm btn-outline-danger" type="button" data-acao-escala="excluir" data-id="${escaparHtml(item.id)}" aria-label="Excluir viagem de ${escaparHtml(nomeGrupo)}">Excluir</button>
                    </div>` : '';
                return `<tr>
                    <td class="text-nowrap">${escaparHtml(formatarData(item.data_escala))}</td>
                    <td class="text-nowrap escala-tabela-hora">${escaparHtml(formatarHora(item.hora_inicio))}<span aria-hidden="true">–</span>${escaparHtml(formatarHora(item.hora_fim))}${maisUmDia ? ' <small>(+1)</small>' : ''}</td>
                    <td>${escaparHtml(linhaNome)}</td>
                    <td>${item.sentido ? `<span class="escala-sentido">${escaparHtml(item.sentido)}</span>` : '<span class="text-muted">—</span>'}</td>
                    <td>${substitutoAusente ? '' : escaparHtml(motoristaDoDia || 'Não definido')}${etiqueta}</td>
                    <td class="text-nowrap">${escaparHtml(carroNome)}${modeloCarro ? ` · ${escaparHtml(modeloCarro)}` : ''}</td>
                    <td>${escaparHtml(item.local_inicio || '—')} <span aria-hidden="true">→</span> ${escaparHtml(item.local_final || '—')}</td>
                    <td class="text-end">${acoes}</td>
                </tr>`;
            }).join('');
            return `<div class="table-responsive escala-tabela-wrap"><table class="table escala-tabela align-middle mb-0">
                <thead><tr><th>Data</th><th>Horário</th><th>Linha</th><th>Sentido</th><th>Motorista</th><th>Carro</th><th>Trajeto</th><th class="text-end">Ações</th></tr></thead>
                <tbody>${linhas}</tbody></table></div>`;
        }

        function renderizarPainelFolgas() {
            if (!filtroData?.value) {
                return `<section class="folgas-dia-painel">
                    <div><h3>Folgas do dia</h3><p>Selecione uma data para reunir os motoristas de folga por local-base.</p></div>
                </section>`;
            }

            if (erroFolgasDia) {
                return `<section class="folgas-dia-painel folgas-dia-erro">
                    <div><h3>Folgas do dia · ${escaparHtml(formatarData(filtroData.value))}</h3>
                    <p>Não foi possível carregar a lista automática. Confira se <code>escalas_folgas_automaticas.sql</code> foi aplicada.</p></div>
                </section>`;
            }

            const locais = new Map();
            folgasDiaCarregadas.forEach(item => {
                const local = item.local_base?.trim() || 'Local não informado';
                if (!locais.has(local)) locais.set(local, []);
                locais.get(local).push(item);
            });

            const conteudo = locais.size
                ? [...locais.entries()].map(([local, itens]) => `
                    <article class="folgas-dia-local">
                        <h4>${escaparHtml(local)}</h4>
                        <ul>${itens.map(item => {
                            const status = item.substituto_disponivel
                                ? `<span class="folga-status-ok">Substituto disponível · ${escaparHtml(item.substituto_nome)}</span>`
                                : '<span class="folga-status-vazia">Escala em branco</span>';
                            return `<li><div><strong>${escaparHtml(item.codigo)}</strong><span>${escaparHtml(item.motorista_nome)} · Matrícula ${escaparHtml(item.matricula || '-')}</span></div>${status}</li>`;
                        }).join('')}</ul>
                    </article>`).join('')
                : '<p class="folgas-dia-sem-registros">Nenhum motorista está de folga nesta data.</p>';

            return `<section class="folgas-dia-painel">
                <header><div><h3>Folgas do dia · ${escaparHtml(formatarData(filtroData.value))}</h3>
                <p>${folgasDiaCarregadas.length} motorista(s) agrupado(s) por local-base</p></div></header>
                <div class="folgas-dia-locais">${conteudo}</div>
            </section>`;
        }

        const viagensPorEscala = new Map();
        const viagensSemEscala = [];
        data.forEach(item => {
            if (item.escala_operacional_id) {
                if (!viagensPorEscala.has(item.escala_operacional_id)) viagensPorEscala.set(item.escala_operacional_id, []);
                viagensPorEscala.get(item.escala_operacional_id).push(item);
            } else {
                viagensSemEscala.push(item);
            }
        });

        const gruposDeEscala = escalasVisiveis.map(escala => {
            const titular = motoristaPorId.get(escala.motorista_titular_id);
            const regra = regraPorId.get(escala.regra_folga_id);
            const viagens = viagensPorEscala.get(escala.id) || [];
            const diasFolga = gerarDatasFolga(escala);
            const excecoesEscala = folgasCarregadas.filter(item => item.escala_operacional_id === escala.id);
            const campoFolga = podeAlterar ? `
                <form class="row g-2 align-items-end mt-2" data-form-folga="${escaparHtml(escala.id)}">
                    <div class="col-sm-3"><label class="form-label small" for="dataFolga-${escaparHtml(escala.id)}">Exceção de calendário</label><input class="form-control form-control-sm" id="dataFolga-${escaparHtml(escala.id)}" type="date" required></div>
                    <div class="col-sm-3"><label class="form-label small" for="tipoFolga-${escaparHtml(escala.id)}">Tipo</label><select class="form-select form-select-sm" id="tipoFolga-${escaparHtml(escala.id)}" data-tipo-excecao><option value="folga">Folga adicional</option><option value="feriado">Folga de feriado</option><option value="trabalho">Trabalhar (substitui folga do ciclo)</option></select></div>
                    <div class="col-sm-4 d-none" data-campo-substituto-feriado><label class="form-label small" for="substitutoFeriado-${escaparHtml(escala.id)}">Substituto no feriado</label><select class="form-select form-select-sm" id="substitutoFeriado-${escaparHtml(escala.id)}"><option value="">Selecione o motorista...</option>${motoristasCarregados.map(m => `<option value="${escaparHtml(m.id)}">${escaparHtml(m.nome)} (${escaparHtml(m.matricula)})</option>`).join('')}</select></div>
                    <div class="col-sm-2"><button class="btn btn-sm btn-outline-primary" type="submit">Registrar exceção</button></div>
                </form>` : '';
            const listaFolgas = diasFolga.length
                ? diasFolga.map(item => `<span class="badge text-bg-light me-1 mb-1">${escaparHtml(formatarData(item.data))}</span>`).join('')
                : '<span class="small text-muted">Sem folgas previstas nos próximos 56 dias.</span>';
            const listaExcecoes = excecoesEscala.length
                ? excecoesEscala.map(item => `<span class="badge text-bg-warning me-1 mb-1">${item.tipo === 'folga' ? 'Folga' : 'Trabalho'} · ${escaparHtml(formatarData(item.data_folga))}${item.observacao ? ` · ${escaparHtml(item.observacao)}` : ''}${podeAlterar ? ` <button type="button" class="btn-close ms-1" aria-label="Remover exceção de ${escaparHtml(formatarData(item.data_folga))}" data-acao-folga="excluir" data-id="${escaparHtml(item.id)}"></button>` : ''}</span>`).join('')
                : '<span class="small text-muted">Nenhuma exceção cadastrada.</span>';
            const substituicoesEscala = substituicoesCarregadas.filter(item => item.escala_operacional_id === escala.id);
            const listaSubstituicoes = substituicoesEscala.length
                ? substituicoesEscala.map(item => {
                    const substituto = motoristaPorId.get(item.motorista_substituto_id);
                    return `<span class="badge text-bg-info me-1 mb-1">${escaparHtml(formatarData(item.data_substituicao))} · ${escaparHtml(substituto?.nome || 'Motorista não encontrado')}${podeAlterar ? ` <button type="button" class="btn-close ms-1" aria-label="Remover substituição de ${escaparHtml(formatarData(item.data_substituicao))}" data-acao-substituicao="excluir" data-id="${escaparHtml(item.id)}"></button>` : ''}</span>`;
                }).join('')
                : '<span class="small text-muted">Nenhuma substituição registrada.</span>';
            const campoSubstituicao = podeAlterar ? `
                <form class="row g-2 align-items-end mt-2" data-form-substituicao="${escaparHtml(escala.id)}">
                    <div class="col-sm-3"><label class="form-label small" for="dataSubstituicao-${escaparHtml(escala.id)}">Data</label><input class="form-control form-control-sm" id="dataSubstituicao-${escaparHtml(escala.id)}" type="date" required></div>
                    <div class="col-sm-4"><label class="form-label small" for="motoristaSubstituto-${escaparHtml(escala.id)}">Substituto do dia</label><select class="form-select form-select-sm" id="motoristaSubstituto-${escaparHtml(escala.id)}" required><option value="">Selecione o motorista...</option><option value="__BRANCO__">Deixar em branco (sem substituto)</option>${motoristasCarregados.map(motorista => `<option value="${escaparHtml(motorista.id)}">${escaparHtml(motorista.nome)} (${escaparHtml(motorista.matricula)})</option>`).join('')}</select></div>
                    <div class="col-sm-5"><div class="d-flex gap-2"><button class="btn btn-sm btn-outline-primary" type="submit">Registrar substituto</button><button class="btn btn-sm btn-outline-secondary" type="button" data-acao-branco="restaurar" data-id="${escaparHtml(escala.id)}">Restaurar titular</button></div></div>
                </form>` : '';
            return `<section class="escala-grupo-motorista">
                <header class="escala-grupo-cabecalho">
                    <div class="escala-motorista-identidade"><span class="escala-avatar" aria-hidden="true">${escaparHtml(iniciaisDoNome(escala.codigo))}</span><div>
                        <h3>${escaparHtml(escala.codigo)}</h3>
                        <span>Titular: ${escaparHtml(titular?.nome || 'Motorista não encontrado')} · Matrícula ${escaparHtml(titular?.matricula || '-')}</span>
                        ${escala.motorista_substituto_fixo_id ? `<div class="small text-muted">Substituto fixo nas folgas: ${escaparHtml(motoristaPorId.get(escala.motorista_substituto_fixo_id)?.nome || 'Motorista não encontrado')}</div>` : ''}
                        ${escala.local_base ? `<div class="small text-muted">Local-base: ${escaparHtml(escala.local_base)}</div>` : ''}
                        ${(escala.hora_inicio_jornada || escala.hora_fim_jornada || jornadasTipoDiaCarregadas.some(j => j.escala_operacional_id === escala.id)) ? `<div class="small text-muted">Jornada: ${escaparHtml(textoJornadasEscala(escala))}</div>` : (escala.tipo_dia_operacao ? `<div class="small text-muted">Operação: ${escaparHtml(ROTULO_TIPO_DIA_OPERACAO[escala.tipo_dia_operacao] || '')}</div>` : '')}
                    </div></div>
                    <div class="d-flex align-items-center gap-2"><span class="escala-contagem">${viagens.length} ${viagens.length === 1 ? 'viagem' : 'viagens'}</span>
                        ${podeAlterar ? `<button class="btn btn-sm btn-outline-primary" type="button" data-acao-escala="editar-operacional" data-id="${escaparHtml(escala.id)}">Editar escala</button>` : ''}
                        ${podeAlterar ? `<button class="btn btn-sm btn-outline-secondary" type="button" data-acao-escala="trocar-titular" data-id="${escaparHtml(escala.id)}">Trocar titular</button>` : ''}
                    </div>
                </header>
                <details class="escala-admin">
                    <summary>
                        <span class="escala-admin-resumo">Gerenciar folgas e substituições</span>
                        <span class="escala-admin-badges">${diasFolga.length} folga(s) · ${excecoesEscala.length} exceção(ões) · ${substituicoesEscala.length} substituição(ões)</span>
                    </summary>
                    <div class="escala-admin-corpo">
                        <div class="escala-admin-secao">
                            <div class="escala-admin-secao-titulo">Folgas previstas <span class="escala-admin-secao-nota">${(() => { const cfg = folgaConfigPorEscala.get(escala.id); if (cfg) return `${escaparHtml(ROTULO_GRUPO_FOLGA[cfg.grupo] || 'Folga 5x2')} · 5x2`; return regra ? `${escaparHtml(regra.nome)} (${escaparHtml(regra.padrao_ciclo)})` : 'sem regra automática'; })()} · próximos 56 dias</span></div>
                            <div class="escala-admin-chips">${listaFolgas}</div>
                        </div>
                        <div class="escala-admin-secao">
                            <div class="escala-admin-secao-titulo">Exceções de calendário</div>
                            <div class="escala-admin-chips">${listaExcecoes}</div>
                            ${campoFolga}
                        </div>
                        <div class="escala-admin-secao">
                            <div class="escala-admin-secao-titulo">Substituições por data</div>
                            <div class="escala-admin-chips">${listaSubstituicoes}</div>
                            ${campoSubstituicao}
                        </div>
                    </div>
                </details>
                ${renderizarTabelaViagens(viagens, escala.codigo)}
            </section>`;
        });

        const gruposLegados = new Map();
        viagensSemEscala.forEach(item => {
            const nome = item.funcionarios?.nome || 'Motorista removido';
            const key = item.motorista_id || nome;
            if (!gruposLegados.has(key)) gruposLegados.set(key, { nome, matricula: item.funcionarios?.matricula || '-', viagens: [] });
            gruposLegados.get(key).viagens.push(item);
        });
        const listaLegados = [...gruposLegados.values()].map(grupo => `
            <section class="escala-grupo-motorista">
                <header class="escala-grupo-cabecalho"><div class="escala-motorista-identidade"><span class="escala-avatar" aria-hidden="true">${escaparHtml(iniciaisDoNome(grupo.nome))}</span><div><h3>Sem código · ${escaparHtml(grupo.nome)}</h3><span>Matrícula ${escaparHtml(grupo.matricula)} · viagem legada ainda não vinculada</span></div></div><span class="escala-contagem">${grupo.viagens.length} ${grupo.viagens.length === 1 ? 'viagem' : 'viagens'}</span></header>
                <div class="escala-turnos">${grupo.viagens.map(item => renderizarTabelaViagens([item], grupo.nome)).join('')}</div>
            </section>`).join('');

        const gruposHtml = [...gruposDeEscala, listaLegados].filter(Boolean).join('')
            || '<div class="escala-vazia">Nenhuma escala ou viagem encontrada para esses filtros.</div>';
        listaEscalas.innerHTML = renderizarPainelFolgas() + gruposHtml;
        await verificarAfastadosNaEscala();
    }

    async function obterAfastadosNaEscala() {
        const idsEscalas = [...new Set(escalasCarregadas.map(item => item.escala_operacional_id).filter(Boolean))];
        if (!idsEscalas.length) return [];
        const { data, error } = await window.supabaseClient.rpc('listar_afastados_na_escala', { p_escala_ids: idsEscalas });
        if (error) {
            console.error('Erro ao consultar afastados na escala:', error);
            return [];
        }
        return data || [];
    }

    async function verificarAfastadosNaEscala() {
        const afastados = await obterAfastadosNaEscala();
        const anterior = document.getElementById('avisoAfastadosEscala');
        if (anterior) anterior.remove();
        if (!afastados.length || !listaEscalas) return;
        const lista = afastados.map(item => {
            const nome = escaparHtml(item.funcionario_nome || 'Funcionário');
            const data = formatarData(item.data_escala);
            const motivo = item.motivo === 'INATIVO' ? 'desativado' : 'afastado';
            return `<li><strong>${nome}</strong> — escala <strong>${escaparHtml(item.escala_codigo || 'sem código')}</strong> em ${data} (${motivo}).</li>`;
        }).join('');
        const aviso = document.createElement('div');
        aviso.id = 'avisoAfastadosEscala';
        aviso.className = 'alert alert-warning d-flex align-items-start gap-2';
        aviso.setAttribute('role', 'alert');
        aviso.innerHTML = `<div><strong>Atenção:</strong> há funcionário(s) afastado(s)/desativado(s) escalado(s) na escala. A vaga abaixo aparece como <em>Escala em branco</em> e deve ser substituída:<ul class="mb-0">${lista}</ul></div>`;
        listaEscalas.prepend(aviso);
    }

    function resetarFormulario() {
        if (formEscala) {
            formEscala.reset();
            document.getElementById('escalaMotoristaId').disabled = false;
        }

        escalaEditandoId = null;

        const tituloModal = document.getElementById('tituloModalEscala');
        const btnSalvar = formEscala ? formEscala.querySelector('button[type="submit"]') : null;

        if (tituloModal) {
            tituloModal.textContent = 'Nova Escala de Trabalho';
        }

        if (btnSalvar) {
            btnSalvar.textContent = 'Salvar Escala';
        }
    }

    if (formEscala) {
        configurarCampoHora(document.getElementById('escalaInicio'));
        configurarCampoHora(document.getElementById('escalaFim'));
        const selectEscalaOperacional = document.getElementById('escalaOperacionalId');
        const selectMotorista = document.getElementById('escalaMotoristaId');
        selectEscalaOperacional.addEventListener('change', () => {
            const escala = escalasOperacionaisCarregadas.find(item => item.id === selectEscalaOperacional.value);
            if (escala) selectMotorista.value = escala.motorista_titular_id;
            selectMotorista.disabled = Boolean(escala);
            atualizarAvisoFolga();
        });
        document.getElementById('escalaData').addEventListener('change', atualizarAvisoFolga);

        formEscala.addEventListener('submit', async (event) => {
            event.preventDefault();
            const escalaSelecionada = escalasOperacionaisCarregadas.find(item =>
                item.id === document.getElementById('escalaOperacionalId').value
            );

            const dados = {
                data_escala: document.getElementById('escalaData').value,
                linha_id: document.getElementById('escalaLinhaId').value,
                carro_id: document.getElementById('escalaCarroId').value,
                motorista_id: escalaSelecionada?.motorista_titular_id || document.getElementById('escalaMotoristaId').value,
                escala_operacional_id: escalaSelecionada?.id || null,
                hora_inicio: document.getElementById('escalaInicio').value,
                hora_fim: document.getElementById('escalaFim').value,
                local_inicio: document.getElementById('escalaLocalInicio').value.trim() || null,
                local_final: document.getElementById('escalaLocalFinal').value.trim() || null,
            };

            if (!dados.data_escala || !dados.linha_id || !dados.carro_id || !dados.motorista_id || !dados.hora_inicio || !dados.hora_fim) {
                alert('Preencha todos os campos obrigatórios antes de salvar.');
                return;
            }

            const formatoHora24h = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
            if (!formatoHora24h.test(dados.hora_inicio) || !formatoHora24h.test(dados.hora_fim)) {
                alert('Informe os horários no formato de 24 horas, entre 00:00 e 23:59.');
                return;
            }

            const [inicioHora, inicioMinuto] = dados.hora_inicio.split(':').map(Number);
            const [fimHora, fimMinuto] = dados.hora_fim.split(':').map(Number);
            const inicioMinutos = (inicioHora * 60) + inicioMinuto;
            const fimMinutos = (fimHora * 60) + fimMinuto;

            if (fimMinutos === inicioMinutos) {
                alert('A hora final deve ser diferente da hora inicial.');
                return;
            }

            const dadosEscala = {
                ...dados,
                linha_id: Number(dados.linha_id)
            };

            const { data: afastadoNaData, error: erroAfastadoData } = await window.supabaseClient.rpc('funcionario_afastado_em_data', {
                p_funcionario_id: dados.motorista_id,
                p_data: dados.data_escala
            });
            if (!erroAfastadoData && afastadoNaData === true) {
                alert('Este funcionário está afastado ou desativado nesta data e não pode ser escalado. Substitua-o ou ajuste o afastamento antes de salvar.');
                return;
            }

            let result;

            if (escalaEditandoId) {
                result = await window.supabaseClient
                    .from('escalas_trabalho')
                    .update(dadosEscala)
                    .eq('id', escalaEditandoId);
            } else {
                result = await window.supabaseClient
                    .from('escalas_trabalho')
                    .insert({ ...dadosEscala, user_id: usuarioLogado.id });
            }

            if (result.error) {
                alert('Erro ao salvar escala: ' + result.error.message);
                return;
            }

            const modalInstance = bootstrap.Modal.getInstance(modalEscala);
            if (modalInstance) {
                modalInstance.hide();
            }

            resetarFormulario();
            await carregarEscalas();
        });
    }

    window.editarEscala = async function(id) {
        if (!['Administração', 'Operacional', 'TI'].includes(setorUsuario)) {
            alert('Seu setor não tem permissão para alterar escalas.');
            return;
        }

        const { data, error } = await window.supabaseClient
            .from('escalas_trabalho')
            .select('*')
            .eq('id', id)
            .single();

        if (error) {
            console.error('Erro ao carregar escala para edição:', error);
            alert('Não foi possível carregar esta escala. Você só pode editar escalas criadas por você.');
            return;
        }

        escalaEditandoId = id;

        document.getElementById('escalaData').value = data.data_escala;
        document.getElementById('escalaLinhaId').value = data.linha_id || '';
        document.getElementById('escalaCarroId').value = data.carro_id || '';
        document.getElementById('escalaOperacionalId').value = data.escala_operacional_id || '';
        document.getElementById('escalaMotoristaId').value = data.motorista_id || '';
        document.getElementById('escalaMotoristaId').disabled = Boolean(data.escala_operacional_id);
        document.getElementById('escalaInicio').value = data.hora_inicio ? formatarHora(data.hora_inicio) : '';
        document.getElementById('escalaFim').value = data.hora_fim ? formatarHora(data.hora_fim) : '';
        document.getElementById('escalaLocalInicio').value = data.local_inicio || '';
        document.getElementById('escalaLocalFinal').value = data.local_final || '';

        const tituloModal = document.getElementById('tituloModalEscala');
        const btnSalvar = formEscala ? formEscala.querySelector('button[type="submit"]') : null;

        if (tituloModal) {
            tituloModal.textContent = 'Editar Escala de Trabalho';
        }

        if (btnSalvar) {
            btnSalvar.textContent = 'Atualizar Escala';
        }

        const modalInstance = bootstrap.Modal.getOrCreateInstance(modalEscala);
        modalInstance.show();
    };

    window.excluirEscala = async function(id) {
        if (!['Administração', 'Operacional', 'TI'].includes(setorUsuario)) {
            alert('Seu setor não tem permissão para excluir escalas.');
            return;
        }

        const confirmar = window.confirm('Deseja excluir esta escala?');
        if (!confirmar) {
            return;
        }

        const { error } = await window.supabaseClient
            .from('escalas_trabalho')
            .delete()
            .eq('id', id);

        if (error) {
            alert('Erro ao excluir escala: ' + error.message);
            return;
        }

        await carregarEscalas();
    };

    if (formReplicarEscala) {
        formReplicarEscala.addEventListener('submit', async event => {
            event.preventDefault();

            const dataOrigem = document.getElementById('dataOrigemReplicar').value;
            const dataDestino = document.getElementById('dataDestinoReplicar').value;
            const button = document.getElementById('btnConfirmarReplicacao');

            if (!dataOrigem || !dataDestino) {
                alert('Selecione as datas de origem e destino.');
                return;
            }

            if (dataOrigem === dataDestino) {
                alert('A data de destino precisa ser diferente da data de origem.');
                return;
            }

            button.disabled = true;
            button.textContent = 'Copiando...';

            try {
                const campos = 'linha_id, carro_id, motorista_id, escala_operacional_id, motorista_substituto_id, hora_inicio, hora_fim, local_inicio, local_final';
                const { data: escalasOrigem, error: erroOrigem } = await window.supabaseClient
                    .from('escalas_trabalho')
                    .select(campos)
                    .eq('data_escala', dataOrigem);

                if (erroOrigem) throw erroOrigem;
                if (!escalasOrigem || escalasOrigem.length === 0) {
                    alert('Não há escalas cadastradas na data de origem.');
                    return;
                }

                const { data: escalasDestino, error: erroDestino } = await window.supabaseClient
                    .from('escalas_trabalho')
                    .select(campos)
                    .eq('data_escala', dataDestino);

                if (erroDestino) throw erroDestino;

                if (escalasDestino && escalasDestino.length > 0) {
                    alert(`A data ${dataDestino} já possui escala cadastrada (${escalasDestino.length} viagem(ns)).\nPara evitar replicar por cima, a replicação foi cancelada. Exclua a escala existente ou escolha outra data de destino.`);
                    return;
                }

                const chaveEscala = escala => JSON.stringify([
                    escala.linha_id,
                    escala.carro_id,
                    escala.motorista_id,
                    escala.escala_operacional_id,
                    escala.motorista_substituto_id,
                    escala.hora_inicio,
                    escala.hora_fim,
                    escala.local_inicio,
                    escala.local_final
                ]);
                const chavesDestino = new Set((escalasDestino || []).map(chaveEscala));
                const paraInserir = escalasOrigem
                    .filter(escala => !chavesDestino.has(chaveEscala(escala)))
                    .map(escala => ({
                        ...escala,
                        data_escala: dataDestino,
                        user_id: usuarioLogado.id
                    }));
                const ignoradas = escalasOrigem.length - paraInserir.length;
                let inseridas = 0;
                const conflitos = [];

                if (paraInserir.length > 0) {
                    for (const escala of paraInserir) {
                        const { error: erroLinha } = await window.supabaseClient
                            .from('escalas_trabalho')
                            .insert(escala);
                        if (erroLinha) {
                            conflitos.push({
                                linha: escala.linha_id,
                                hora: escala.hora_inicio,
                                motivo: erroLinha.message
                            });
                        } else {
                            inseridas += 1;
                        }
                    }
                }

                const modalInstance = bootstrap.Modal.getInstance(modalReplicarEscala);
                if (modalInstance) modalInstance.hide();

                if (filtroData) filtroData.value = dataDestino;
                if (filtroLinha) filtroLinha.value = '';
                await carregarEscalas();
                let mensagem = `${inseridas} escala(s) replicada(s). ${ignoradas} duplicata(s) ignorada(s).`;
                if (conflitos.length) {
                    const porMotivo = {};
                    conflitos.forEach(item => {
                        const m = item.motivo || 'motivo nao informado';
                        porMotivo[m] = (porMotivo[m] || 0) + 1;
                    });
                    const resumo = Object.entries(porMotivo).map(([m, q]) => `${q}x: ${m}`).join('\n');
                    mensagem += `\n${conflitos.length} não replicada(s):\n${resumo}`;
                }
                alert(mensagem);
                formReplicarEscala.reset();
            } catch (error) {
                alert('Erro ao replicar escalas: ' + error.message);
            } finally {
                button.disabled = false;
                button.textContent = 'Replicar escalas';
            }
        });
    }

    const btnFiltrarEscala = document.getElementById('btnFiltrarEscala');
    if (btnFiltrarEscala) {
        btnFiltrarEscala.addEventListener('click', carregarEscalas);
    }

    if (btnGerarPdfEscala) {
        btnGerarPdfEscala.addEventListener('click', gerarPdfEscala);
    }
    if (btnPreviaRelatorioFolgas) {
        btnPreviaRelatorioFolgas.addEventListener('click', previsualizarRelatorioFolgas);
    }
    if (btnGerarPdfRelatorioFolgas) {
        btnGerarPdfRelatorioFolgas.addEventListener('click', gerarPdfRelatorioFolgas);
    }
    const modalRelatorioFolgasEl = document.getElementById('modalRelatorioFolgas');
    if (modalRelatorioFolgasEl) {
        modalRelatorioFolgasEl.addEventListener('show.bs.modal', () => {
            if (!relatorioFolgaInicio.value && !relatorioFolgaFim.value) {
                const { inicio, fim } = primeiroUltimoDiaMes();
                relatorioFolgaInicio.value = inicio;
                relatorioFolgaFim.value = fim;
            }
            preencherTiposFolgaRelatorio();
        });
    }

    const modalGerarEscalasEl = document.getElementById('modalGerarEscalas');
    if (modalGerarEscalasEl) {
        modalGerarEscalasEl.addEventListener('show.bs.modal', () => {
            const base = filtroData?.value || primeiroUltimoDiaMes().inicio;
            if (gerarEscalasInicio && !gerarEscalasInicio.value) gerarEscalasInicio.value = base;
            if (gerarEscalasFim && !gerarEscalasFim.value) gerarEscalasFim.value = base;
            if (gerarEscalasAviso) {
                const prontas = escalasOperacionaisCarregadas.filter(e => e.linha_id && e.tabela).length;
                gerarEscalasAviso.textContent = `${prontas} de ${escalasOperacionaisCarregadas.length} escala(s) com linha e tabela configuradas.`;
            }
        });
    }
    if (btnConfirmarGerarEscalas) {
        btnConfirmarGerarEscalas.addEventListener('click', async () => {
            const inicio = gerarEscalasInicio?.value;
            const fim = gerarEscalasFim?.value;
            if (!inicio || !fim) { alert('Informe o período.'); return; }
            if (inicio > fim) { alert('A data inicial não pode ser maior que a final.'); return; }
            if (!window.confirm('As viagens do período serão apagadas e recriadas pela grade. Continuar?')) return;
            btnConfirmarGerarEscalas.disabled = true;
            btnConfirmarGerarEscalas.textContent = 'Gerando...';
            const { data, error } = await window.supabaseClient.rpc('gerar_escalas_periodo', { p_inicio: inicio, p_fim: fim, p_escala_ids: null });
            btnConfirmarGerarEscalas.disabled = false;
            btnConfirmarGerarEscalas.textContent = 'Gerar escalas';
            if (error) { alert('Erro ao gerar escalas: ' + error.message); return; }
            const resumo = data || [];
            const total = resumo.reduce((s, r) => s + Number(r.inseridas || 0), 0);
            bootstrap.Modal.getInstance(modalGerarEscalasEl)?.hide();
            if (filtroData) filtroData.value = inicio;
            await carregarEscalas();
            const linhas = resumo.map(r => `${r.codigo}: ${r.inseridas}`).join('\n');
            alert(`${resumo.length} escala(s) processada(s), ${total} viagem(ns) gerada(s).\n\n${linhas}`);
        });
    }

    const botaoNovaEscalaOperacional = document.querySelector('[data-bs-target="#modalEscalaOperacional"]');
    if (botaoNovaEscalaOperacional) {
        botaoNovaEscalaOperacional.addEventListener('click', resetarFormularioEscalaOperacional);
    }

    async function carregarCalendario() {
        if (!calendarioLista) return;
        if (calendarioTipo && !calendarioTipo.options.length) {
            calendarioTipo.innerHTML = '<option value="1">Dias úteis</option><option value="2">Sábado</option><option value="3">Domingo / Feriado</option>';
        }
        calendarioLista.innerHTML = '<p class="text-muted small mb-0">Carregando...</p>';
        const { data, error } = await window.supabaseClient
            .from('calendario_operacional')
            .select('data, tipo_dia_id, observacao')
            .order('data', { ascending: false });
        if (error) {
            calendarioLista.innerHTML = `<p class="text-danger small mb-0">Não foi possível carregar: ${escaparHtml(error.message)}</p>`;
            if (calendarioAviso) calendarioAviso.textContent = '';
            return;
        }
        const registros = data || [];
        if (calendarioAviso) calendarioAviso.textContent = `${registros.length} data(s) com tipo definido manualmente.`;
        if (!registros.length) {
            calendarioLista.innerHTML = '<p class="text-muted small mb-0">Nenhuma sobreposição cadastrada.</p>';
            return;
        }
        calendarioLista.innerHTML = `<table class="table table-sm align-middle mb-0">
            <thead><tr><th>Data</th><th>Tipo</th><th>Observação</th><th></th></tr></thead>
            <tbody>${registros.map(r => `<tr><td>${escaparHtml(formatarData(r.data))}</td><td>${escaparHtml(TIPOS_DIA_GRADE[r.tipo_dia_id] || r.tipo_dia_id)}</td><td>${escaparHtml(r.observacao || '-')}</td><td class="text-end"><button class="btn btn-outline-danger btn-sm" type="button" data-remover-calendario="${escaparHtml(r.data)}">Remover</button></td></tr>`).join('')}</tbody>
        </table>`;
    }

    async function salvarCalendario() {
        if (!calendarioData?.value) { alert('Informe a data.'); return; }
        const payload = {
            data: calendarioData.value,
            tipo_dia_id: Number(calendarioTipo?.value) || 1,
            observacao: calendarioObs?.value.trim() || null,
            user_id: usuarioLogado?.id
        };
        btnSalvarCalendario.disabled = true;
        const { error } = await window.supabaseClient
            .from('calendario_operacional')
            .upsert(payload, { onConflict: 'data' });
        btnSalvarCalendario.disabled = false;
        if (error) { alert('Erro ao salvar: ' + error.message); return; }
        calendarioObs.value = '';
        await carregarCalendario();
    }

    if (calendarioLista) {
        calendarioLista.addEventListener('click', async event => {
            const botao = event.target.closest('[data-remover-calendario]');
            if (!botao) return;
            if (!window.confirm(`Remover o tipo definido para ${formatarData(botao.dataset.removerCalendario)}?`)) return;
            const { error } = await window.supabaseClient
                .from('calendario_operacional')
                .delete()
                .eq('data', botao.dataset.removerCalendario);
            if (error) { alert('Erro ao remover: ' + error.message); return; }
            await carregarCalendario();
        });
    }
    if (btnSalvarCalendario) btnSalvarCalendario.addEventListener('click', salvarCalendario);
    const modalCalendarioEl = document.getElementById('modalCalendario');
    if (modalCalendarioEl) modalCalendarioEl.addEventListener('show.bs.modal', carregarCalendario);

    const botaoNovaEscala = document.querySelector('[data-bs-target="#modalEscala"]');
    if (botaoNovaEscala) {
        botaoNovaEscala.addEventListener('click', resetarFormulario);
    }

    const TIPOS_DIA_GRADE = { 1: 'Dias úteis', 2: 'Sábado', 3: 'Domingo' };
    function tipoDiaPorData(dataIso) {
        const dia = new Date(`${dataIso}T00:00:00`).getDay();
        return dia === 0 ? 3 : (dia === 6 ? 2 : 1);
    }

    function textoJornadasEscala(escala) {
        const rotulos = { 1: 'Úteis', 2: 'Sáb', 3: 'Dom/Fer' };
        const linhas = (jornadasTipoDiaCarregadas || [])
            .filter(j => j.escala_operacional_id === escala.id)
            .sort((a, b) => Number(a.tipo_dia_id) - Number(b.tipo_dia_id))
            .map(j => `${rotulos[j.tipo_dia_id] || j.tipo_dia_id} ${j.hora_inicio ? String(j.hora_inicio).slice(0, 5) : '--:--'}-${j.hora_fim ? String(j.hora_fim).slice(0, 5) : '--:--'}`);
        if (linhas.length) return linhas.join(' · ');
        if (escala.hora_inicio_jornada || escala.hora_fim_jornada) {
            return `${escala.hora_inicio_jornada ? String(escala.hora_inicio_jornada).slice(0, 5) : '--:--'} às ${escala.hora_fim_jornada ? String(escala.hora_fim_jornada).slice(0, 5) : '--:--'}`;
        }
        return '';
    }

    let trechosGrade = [];

    async function carregarTrechosGrade() {
        if (!gradePreview) return;
        const linhaId = gradeLinha?.value;
        const dataIso = gradeData?.value;
        if (!linhaId || !dataIso) {
            trechosGrade = [];
            if (gradeCarro) gradeCarro.innerHTML = '<option value="">Todas as tabelas</option>';
            gradePreview.innerHTML = '<p class="text-muted small mb-0">Selecione a linha e a data para carregar os trechos da grade.</p>';
            if (btnConfirmarGrade) btnConfirmarGrade.disabled = true;
            return;
        }
        const tipoDia = Number(gradeTipoDia?.value) || tipoDiaPorData(dataIso);
        if (gradeTipoDiaAviso) {
            gradeTipoDiaAviso.textContent = `Tipo de dia selecionado: ${TIPOS_DIA_GRADE[tipoDia]}.`;
        }
        gradePreview.innerHTML = '<p class="text-muted small mb-0">Carregando trechos da grade...</p>';
        const { data, error } = await window.supabaseClient
            .from('horarios_operacao')
            .select('id, tabela, ida_volta, horario_saida, horario_chegada, local_saida, local_chegada, distancia_km')
            .eq('linha_id', Number(linhaId))
            .eq('tipo_dia_id', tipoDia)
            .order('tabela')
            .order('horario_saida');
        if (error) {
            gradePreview.innerHTML = `<p class="text-danger small mb-0">Não foi possível carregar a grade: ${escaparHtml(error.message)}</p>`;
            if (btnConfirmarGrade) btnConfirmarGrade.disabled = true;
            return;
        }
        const todosTrechos = data || [];
        if (gradeCarro) {
            const tabelasDisponiveis = [...new Set(todosTrechos.map(t => Number(t.tabela)))].sort((a, b) => a - b);
            const selecaoAtual = gradeCarro.value;
            gradeCarro.innerHTML = '<option value="">Todas as tabelas</option>' + tabelasDisponiveis.map(t => `<option value="${t}">Tabela ${t}</option>`).join('');
            if (tabelasDisponiveis.includes(Number(selecaoAtual))) gradeCarro.value = selecaoAtual;
        }
        const tabelaSelecionada = gradeCarro?.value ? Number(gradeCarro.value) : null;
        let filtrados = tabelaSelecionada === null ? todosTrechos : todosTrechos.filter(t => Number(t.tabela) === tabelaSelecionada);
        const escalaSel = escalasOperacionaisCarregadas.find(e => e.id === gradeEscalaOperacional?.value);
        if (escalaSel) {
            const tipoParaFiltro = Number(gradeTipoDia?.value) || tipoDia;
            const janela = jornadasTipoDiaCarregadas.find(j => j.escala_operacional_id === escalaSel.id && Number(j.tipo_dia_id) === tipoParaFiltro);
            const iniJan = janela?.hora_inicio || escalaSel.hora_inicio_jornada;
            const fimJan = janela?.hora_fim || escalaSel.hora_fim_jornada;
            if (iniJan || fimJan) {
                const ini = iniJan || '00:00:00';
                const fim = fimJan || '23:59:59';
                filtrados = filtrados.filter(t => String(t.horario_saida) >= ini && String(t.horario_saida) <= fim);
            }
        }
        trechosGrade = filtrados;
        if (!trechosGrade.length) {
            gradePreview.innerHTML = '<p class="text-muted small mb-0">Nenhum trecho encontrado para essa combinação.</p>';
            if (btnConfirmarGrade) btnConfirmarGrade.disabled = true;
            return;
        }
        gradePreview.innerHTML = `<div class="table-responsive"><table class="table table-sm align-middle mb-0"><thead><tr><th>Tabela</th><th>Sentido</th><th>Saída</th><th>Chegada</th><th>Local saída</th><th>Local chegada</th></tr></thead><tbody>${trechosGrade.map(t => `<tr><td>${escaparHtml(String(t.tabela ?? '-'))}</td><td>${escaparHtml(t.ida_volta || '-')}</td><td>${escaparHtml(formatarHora(t.horario_saida))}</td><td>${escaparHtml(formatarHora(t.horario_chegada))}</td><td>${escaparHtml(t.local_saida || '-')}</td><td>${escaparHtml(t.local_chegada || '-')}</td></tr>`).join('')}</tbody></table></div>`;
        if (btnConfirmarGrade) btnConfirmarGrade.disabled = false;
    }

    if (gradeLinha) gradeLinha.addEventListener('change', carregarTrechosGrade);
    if (gradeData) gradeData.addEventListener('change', () => {
        if (gradeTipoDia && gradeData.value) gradeTipoDia.value = String(tipoDiaPorData(gradeData.value));
        carregarTrechosGrade();
    });
    if (gradeTipoDia) gradeTipoDia.addEventListener('change', () => { carregarEscalasOperacionais(); carregarTrechosGrade(); });
    if (gradeCarro) gradeCarro.addEventListener('change', carregarTrechosGrade);

    const botaoCarregarGrade = document.querySelector('[data-bs-target="#modalCarregarGrade"]');
    if (botaoCarregarGrade) {
        botaoCarregarGrade.addEventListener('click', () => {
            if (gradeData && !gradeData.value && filtroData?.value) gradeData.value = filtroData.value;
            if (gradeTipoDia && gradeData?.value) gradeTipoDia.value = String(tipoDiaPorData(gradeData.value));
            trechosGrade = [];
            if (gradePreview) gradePreview.innerHTML = '<p class="text-muted small mb-0">Selecione linha e data para carregar os trechos da grade.</p>';
            if (btnConfirmarGrade) btnConfirmarGrade.disabled = true;
        });
    }

    if (btnConfirmarGrade) {
        btnConfirmarGrade.addEventListener('click', async () => {
            const escalaId = gradeEscalaOperacional?.value;
            const dataIso = gradeData?.value;
            if (!escalaId || !dataIso || !trechosGrade.length) {
                alert('Selecione a escala, a data e confirme os trechos da grade.');
                return;
            }
            const escala = escalasOperacionaisCarregadas.find(item => item.id === escalaId);
            if (!escala) {
                alert('Escala operacional inválida.');
                return;
            }
            if (dataIso < escala.inicio_vigencia || (escala.fim_vigencia && dataIso > escala.fim_vigencia)) {
                alert('A data deve estar dentro da vigência da escala.');
                return;
            }
            const linhaId = Number(gradeLinha?.value);
            const carroPorTabela = new Map(carrosCarregados.map(c => [Number(c.numero_ordem), c.id]));
            btnConfirmarGrade.disabled = true;
            btnConfirmarGrade.textContent = 'Importando...';
            let inseridas = 0;
            const conflitos = [];
            for (const trecho of trechosGrade) {
                const carroDoTrecho = carroPorTabela.get(Number(trecho.tabela)) || null;
                const payload = {
                    data_escala: dataIso,
                    linha_id: linhaId,
                    carro_id: carroDoTrecho,
                    motorista_id: escala.motorista_titular_id,
                    escala_operacional_id: escala.id,
                    hora_inicio: formatarHora(trecho.horario_saida),
                    hora_fim: formatarHora(trecho.horario_chegada),
                    local_inicio: trecho.local_saida || null,
                    local_final: trecho.local_chegada || null,
                    sentido: trecho.ida_volta || null,
                    user_id: usuarioLogado.id
                };
                const { error } = await window.supabaseClient.from('escalas_trabalho').insert(payload);
                if (error) {
                    conflitos.push(`${formatarHora(trecho.horario_saida)} (${error.message})`);
                } else {
                    inseridas += 1;
                }
            }
            btnConfirmarGrade.disabled = false;
            btnConfirmarGrade.textContent = 'Importar viagens';
            const modalInstance = bootstrap.Modal.getInstance(modalCarregarGrade);
            if (modalInstance) modalInstance.hide();
            if (filtroData) filtroData.value = dataIso;
            await carregarEscalas();
            let mensagem = `${inseridas} viagem(ns) importada(s) da grade.`;
            if (conflitos.length) {
                mensagem += `\n${conflitos.length} não importada(s) por folga/choque de motorista: ${conflitos.join('; ')}.`;
            }
            alert(mensagem);
        });
    }

    async function atualizarStatusLiberacao() {
        if (!btnLiberarEscala || !statusLiberacaoEscala) return;
        const data = filtroData?.value || '';
        const definir = (texto, classe, acao, habilitado) => {
            statusLiberacaoEscala.textContent = texto;
            statusLiberacaoEscala.className = `badge ${classe}`;
            btnLiberarEscala.textContent = acao;
            btnLiberarEscala.disabled = !habilitado;
        };
        if (!data) {
            btnLiberarEscala.dataset.liberada = '0';
            definir('Selecione uma data', 'text-bg-secondary', 'Liberar escalas', false);
            return;
        }
        const hoje = new Date();
        const hojeIso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
        if (data < hojeIso) {
            btnLiberarEscala.dataset.liberada = '0';
            definir('Data passada — já visível', 'text-bg-success', 'Liberar escalas', false);
            return;
        }
        btnLiberarEscala.disabled = true;
        const { data: registro } = await window.supabaseClient
            .from('escala_liberacoes')
            .select('data_escala')
            .eq('data_escala', data)
            .maybeSingle();
        const liberada = !!registro;
        btnLiberarEscala.dataset.liberada = liberada ? '1' : '0';
        definir(liberada ? 'Liberada para o motorista' : 'Não liberada',
            liberada ? 'text-bg-success' : 'text-bg-warning',
            liberada ? 'Revogar liberação' : 'Liberar escalas', true);
    }

    if (btnLiberarEscala) {
        btnLiberarEscala.addEventListener('click', async () => {
            const data = filtroData?.value;
            if (!data) return;
            const liberada = btnLiberarEscala.dataset.liberada === '1';
            const pergunta = liberada
                ? `Revogar a liberação da escala de ${formatarData(data)}? O motorista deixará de ver este dia.`
                : `Liberar a escala de ${formatarData(data)} para consulta dos motoristas?`;
            if (!window.confirm(pergunta)) return;
            btnLiberarEscala.disabled = true;
            const { error } = await window.supabaseClient.rpc(liberada ? 'revogar_escala_data' : 'liberar_escala_data', { p_data: data });
            if (error) {
                alert(`Não foi possível ${liberada ? 'revogar' : 'liberar'} a escala: ${error.message}`);
                await atualizarStatusLiberacao();
                return;
            }
            await atualizarStatusLiberacao();
        });
    }

    iniciarEscala();
});
