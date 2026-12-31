// Controle de Ponto — digitação da jornada do motorista/cobrador.
// Dados: jornadas (cabeçalho do dia) + jornada_marcacoes (desenvolvimento).
// Acesso: Administração, Operacional e TI (definido em accessControl.js).

document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.supabaseClient === 'undefined') {
        console.error('Erro crítico: supabaseClient não foi inicializado.');
        return;
    }

    const context = await window.requireModuleAccess('jornada');
    if (!context) return;

    const infoUsuario = document.getElementById('infoUsuario');
    if (infoUsuario) {
        infoUsuario.textContent = `${context.profile.nome || context.session.user.email} - ${context.sector}`;
    }

    const elAviso = document.getElementById('avisoJornada');
    const elFiltroFuncionario = document.getElementById('filtroFuncionario');
    const elDataInicio = document.getElementById('filtroDataInicio');
    const elDataFim = document.getElementById('filtroDataFim');
    const elPainel = document.getElementById('painelEdicao');
    const elTitulo = document.getElementById('tituloEdicao');
    const elStatus = document.getElementById('statusJornada');
    const corpo = document.getElementById('corpoJornadas');

    const elJornadaId = document.getElementById('jornadaId');
    const elCampoFuncionario = document.getElementById('campoFuncionario');
    const elCampoData = document.getElementById('campoData');
    const elCampoLinha = document.getElementById('campoLinha');
    const elCampoFrequencia = document.getElementById('campoFrequencia');
    const elCarroInicial = document.getElementById('campoCarroInicial');
    const elLocalInicial = document.getElementById('campoLocalInicial');
    const elHoraInicial = document.getElementById('campoHoraInicial');
    const elCarroFinal = document.getElementById('campoCarroFinal');
    const elLocalFinal = document.getElementById('campoLocalFinal');
    const elHoraFinal = document.getElementById('campoHoraFinal');
    const elObservacao = document.getElementById('campoObservacao');
    const elCampoFeriado = document.getElementById('campoFeriado');
    const elCampoRegime = document.getElementById('campoRegime');
    const elIntervaloInicio = document.getElementById('campoIntervaloInicio');
    const elIntervaloFim = document.getElementById('campoIntervaloFim');
    const elPrevIntervalo = document.getElementById('previaIntervalo');

    let funcionarios = [];
    let linhas = [];
    let carros = [];
    let frequencias = [];
    let jornadas = [];
    let marcacoesTemp = [];
    let cargos = [];
    let setores = [];
    let feriados = new Set();
    let horaInicioNoturno = '22:00';
    let horaFimNoturno = '05:00';
    let dataCorteRegime = '2026-12-16';
    let minutosJornadaPadrao = 440;
    let minutosJornadaNova = 504;
    let divisorVigencias = [];
    const fmtMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

    const dataParaInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const hoje = new Date();
    elDataInicio.value = dataParaInput(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
    elDataFim.value = dataParaInput(hoje);

    function tipoDiaPorData(dataIso) {
        const dow = new Date(`${dataIso}T00:00:00`).getDay();
        if (dow === 0) return 3;
        if (dow === 6) return 2;
        return 1;
    }

    function ehDomingo(dataIso) {
        return !!dataIso && new Date(`${dataIso}T00:00:00`).getDay() === 0;
    }

    function ehFeriado(dataIso) {
        return !!dataIso && feriados.has(dataIso);
    }

    // Feriado que caia no domingo segue a regra de domingo (nao conta como feriado).
    function aplicaRegraFeriado(dataIso) {
        return ehFeriado(dataIso) && !ehDomingo(dataIso);
    }

    function ehCompensacao(j) {
        return !!j && String(j.frequencia_codigo || '').trim().toUpperCase() === 'COMP';
    }

    function fatorExtraJornada(j) {
        return 1.6;
    }

    function minutosNoturnos(inicio, fim) {
        if (!inicio || !fim) return 0;
        const [hi, mi] = inicio.split(':').map(Number);
        const [hf, mf] = fim.split(':').map(Number);
        const ini = hi * 60 + mi;
        let fimMin = hf * 60 + mf;
        if (fimMin <= ini) fimMin += 24 * 60;
        const [ni, nmi] = horaInicioNoturno.split(':').map(Number);
        const [nf, nmf] = horaFimNoturno.split(':').map(Number);
        const inicioN = ni * 60 + nmi;
        const fimN = nf * 60 + nmf;
        let total = 0;
        for (let m = ini; m < fimMin; m++) {
            const minDia = m % 1440;
            const dentro = inicioN <= fimN
                ? (minDia >= inicioN && minDia < fimN)
                : (minDia >= inicioN || minDia < fimN);
            if (dentro) total++;
        }
        return total;
    }

    function mostrarAviso(msg) {
        elAviso.textContent = msg;
        elAviso.hidden = !msg;
    }

    function minutosParaHora(min) {
        if (min === null || min === undefined) return '—';
        const sinal = min < 0 ? '\u2212' : '';
        const abs = Math.abs(min);
        return `${sinal}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
    }

    function minutosNegativosJornada(j) {
        if (!j) return null;
        const limite = Number(j.limite_extra_min) || limiteJornadaPorData(j.data_jornada);
        if (ehCompensacao(j)) return -limite;
        if (j.minutos_trabalhados == null) return null;
        const saldo = Number(j.minutos_trabalhados) - limite;
        return saldo < 0 ? saldo : 0;
    }

    async function carregarFeriados() {
        const { data } = await window.supabaseClient.from('feriados').select('data');
        feriados = new Set((data || []).map(f => f.data));
    }

    async function carregarConfigJornada() {
        const { data } = await window.supabaseClient.from('configuracao_jornada').select('hora_inicio_noturno, hora_fim_noturno, data_corte_regime, minutos_jornada_padrao, minutos_jornada_nova').eq('id', 1).maybeSingle();
        if (data) {
            if (data.hora_inicio_noturno) horaInicioNoturno = data.hora_inicio_noturno.slice(0, 5);
            if (data.hora_fim_noturno) horaFimNoturno = data.hora_fim_noturno.slice(0, 5);
            if (data.data_corte_regime) dataCorteRegime = data.data_corte_regime;
            if (data.minutos_jornada_padrao) minutosJornadaPadrao = Number(data.minutos_jornada_padrao);
            if (data.minutos_jornada_nova) minutosJornadaNova = Number(data.minutos_jornada_nova);
        }
        const { data: vigencias } = await window.supabaseClient.from('cargos_divisor_vigencia').select('cargo_id, divisor, data_inicio');
        divisorVigencias = vigencias || [];
    }

    function limiteJornadaPorData(dataIso) {
        if (!dataIso) return minutosJornadaPadrao;
        return dataIso < dataCorteRegime ? minutosJornadaPadrao : minutosJornadaNova;
    }

    function divisorCargoEmData(cargo, dataIso) {
        if (!cargo) return 0;
        const base = Number(cargo.divisor) || 0;
        if (!dataIso || !cargo.id) return base;
        const vigencia = divisorVigencias
            .filter(v => v.cargo_id === cargo.id && v.data_inicio <= dataIso)
            .sort((a, b) => String(b.data_inicio).localeCompare(String(a.data_inicio)))[0];
        return vigencia ? Number(vigencia.divisor) : base;
    }

    function valorHoraCargo(cargo, dataIso) {
        const d = divisorCargoEmData(cargo, dataIso);
        return (cargo && d > 0) ? Number(cargo.salario) / d : 0;
    }

    function valorHoraJornada(j) {
        if (!j) return 0;
        const snap = Number(j.valor_hora_aplicado);
        if (snap > 0) return snap;
        return valorHoraCargo(j.funcionarios && j.funcionarios.cargos, j.data_jornada);
    }

    function dataMenosUmDia(iso) {
        const [a, m, d] = String(iso).split('-').map(Number);
        const dt = new Date(a, m - 1, d - 1);
        return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    }

    function divisorCargoAtual(cargo) {
        const hojeIso = dataParaInput(hoje);
        const base = Number(cargo && cargo.divisor) || 0;
        const atual = divisorCargoEmData(cargo, hojeIso) || base;
        let anterior = null, anteriorFim = null;
        if (cargo && cargo.id) {
            const lista = divisorVigencias
                .filter(v => v.cargo_id === cargo.id && v.data_inicio <= hojeIso)
                .sort((x, y) => String(y.data_inicio).localeCompare(String(x.data_inicio)));
            if (lista.length >= 1 && atual !== base) {
                anterior = base;
                anteriorFim = dataMenosUmDia(lista[0].data_inicio);
            }
        }
        return { atual, anterior, anteriorFim };
    }

    function vigenciaInicioAtual(cargo) {
        const hojeIso = dataParaInput(hoje);
        const lista = divisorVigencias
            .filter(v => cargo && v.cargo_id === cargo.id && v.data_inicio <= hojeIso)
            .sort((x, y) => String(y.data_inicio).localeCompare(String(x.data_inicio)));
        return lista.length ? lista[0].data_inicio : hojeIso;
    }

    function renderVigenciasCargo(cargo) {
        const el = document.getElementById('cargoVigencias');
        if (!el) return;
        if (!cargo) { el.innerHTML = ''; return; }
        const lista = divisorVigencias
            .filter(v => v.cargo_id === cargo.id)
            .sort((a, b) => String(b.data_inicio).localeCompare(String(a.data_inicio)));
        if (!lista.length) {
            el.innerHTML = `<div class="small text-muted">Histórico de vigências: nenhum registro. O divisor base do cargo (${cargo.divisor}) é usado até a primeira vigência.</div>`;
            return;
        }
        const itens = lista.map(v => `<li><strong>${formatarDataBr(v.data_inicio)}</strong> → divisor ${v.divisor}</li>`).join('');
        el.innerHTML = `<div class="small text-muted mb-1">Histórico de vigências (mais recente primeiro):</div><ul class="small mb-0 ps-3">${itens}</ul>`;
    }

    async function carregarBasicos() {
        const [resFunc, resLinhas, resCarros, resFreq] = await Promise.all([
            window.supabaseClient.from('funcionarios').select('id, nome, matricula').eq('ativo', true).order('nome'),
            window.supabaseClient.from('linhas').select('id, nome').order('nome'),
            window.supabaseClient.from('carros').select('id, numero_ordem, modelo').order('numero_ordem'),
            window.supabaseClient.from('jornada_frequencias').select('codigo, nome').order('codigo')
        ]);
        funcionarios = resFunc.data || [];
        linhas = resLinhas.data || [];
        carros = resCarros.data || [];
        frequencias = resFreq.data || [];

        const optFunc = funcionarios.map(f => `<option value="${f.id}">${f.nome}${f.matricula ? ` (${f.matricula})` : ''}</option>`).join('');
        elFiltroFuncionario.innerHTML = `<option value="">Todos</option>${optFunc}`;
        elCampoFuncionario.innerHTML = `<option value="">Selecione...</option>${optFunc}`;

        elCampoLinha.innerHTML = '<option value="">—</option>' + linhas.map(l => `<option value="${l.id}">${l.nome}</option>`).join('');
        elCampoFrequencia.innerHTML = frequencias.map(f => `<option value="${f.codigo}">${f.codigo} - ${f.nome}</option>`).join('');

        const optCarro = '<option value="">—</option>' + carros.map(c => {
            const label = c.modelo ? `${c.numero_ordem} - ${c.modelo}` : c.numero_ordem;
            return `<option value="${c.id}">${label}</option>`;
        }).join('');
        elCarroInicial.innerHTML = optCarro;
        elCarroFinal.innerHTML = optCarro;
    }

    function linhaMarcacaoHtml(m) {
        const optCarro = '<option value="">—</option>' + carros.map(c => {
            const label = c.modelo ? `${c.numero_ordem} - ${c.modelo}` : c.numero_ordem;
            return `<option value="${c.id}"${c.id === m.carro_id ? ' selected' : ''}>${label}</option>`;
        }).join('');
        const sentidoAtual = (m.sentido || '').toUpperCase();
        return `<div class="row g-2 mb-2 align-items-end marcacao-linha">
            <div class="col-md-3"><select class="form-select form-select-sm marcacao-carro">${optCarro}</select></div>
            <div class="col-md-2"><select class="form-select form-select-sm marcacao-sentido">
                <option value="">—</option>
                <option value="IDA"${sentidoAtual === 'IDA' ? ' selected' : ''}>IDA</option>
                <option value="VOLTA"${sentidoAtual === 'VOLTA' ? ' selected' : ''}>VOLTA</option>
            </select></div>
            <div class="col-md-4"><input class="form-control form-control-sm marcacao-local" type="text" placeholder="Local" value="${m.local || ''}"></div>
            <div class="col-md-2"><input class="form-control form-control-sm marcacao-hora" type="time" value="${m.hora || ''}"></div>
            <div class="col-md-1"><button class="btn btn-outline-danger btn-sm w-100" type="button" data-remover-marcacao>&times;</button></div>
        </div>`;
    }

    function renderizarMarcacoes() {
        document.getElementById('linhasMarcacoes').innerHTML = marcacoesTemp.map(linhaMarcacaoHtml).join('');
    }

    function coletarMarcacoes() {
        return [...document.querySelectorAll('.marcacao-linha')].map(div => ({
            carro_id: div.querySelector('.marcacao-carro').value || null,
            sentido: div.querySelector('.marcacao-sentido').value || null,
            local: div.querySelector('.marcacao-local').value.trim() || null,
            hora: div.querySelector('.marcacao-hora').value || null
        })).filter(m => m.carro_id || m.sentido || m.local || m.hora);
    }

    function abrirNovaJornada() {
        elJornadaId.value = '';
        elTitulo.textContent = 'Nova jornada';
        elCampoFuncionario.value = elFiltroFuncionario.value || '';
        elCampoData.value = dataParaInput(new Date());
        elCampoLinha.value = '';
        elCampoFrequencia.value = 'DT';
        elCarroInicial.value = '';
        elLocalInicial.value = '';
        elHoraInicial.value = '';
        elCarroFinal.value = '';
        elLocalFinal.value = '';
        elHoraFinal.value = '';
        elObservacao.value = '';
        elIntervaloInicio.value = '';
        elIntervaloFim.value = '';
        elCampoFeriado.checked = ehFeriado(elCampoData.value);
        elCampoRegime.value = '';
        marcacoesTemp = [];
        renderizarMarcacoes();
        elPainel.hidden = false;
        atualizarPrevia();
    }

    async function editarJornada(id) {
        const j = jornadas.find(x => x.id === id);
        if (!j) return;
        const { data: marc } = await window.supabaseClient
            .from('jornada_marcacoes').select('carro_id, sentido, local, hora').eq('jornada_id', id).order('ordem');
        elJornadaId.value = j.id;
        elTitulo.textContent = 'Editar jornada';
        elCampoFuncionario.value = j.funcionario_id || '';
        elCampoData.value = j.data_jornada || '';
        elCampoLinha.value = j.linha_id || '';
        elCampoFrequencia.value = j.frequencia_codigo || 'DT';
        elCarroInicial.value = j.carro_inicial_id || '';
        elLocalInicial.value = j.local_inicial || '';
        elHoraInicial.value = j.hora_inicial || '';
        elCarroFinal.value = j.carro_final_id || '';
        elLocalFinal.value = j.local_final || '';
        elHoraFinal.value = j.hora_final || '';
        elObservacao.value = j.observacao || '';
        elIntervaloInicio.value = j.intervalo_inicio || '';
        elIntervaloFim.value = j.intervalo_fim || '';
        elCampoFeriado.checked = !!j.feriado;
        elCampoRegime.value = j.limite_extra_min ? String(j.limite_extra_min) : '';
        marcacoesTemp = (marc || []).map(m => ({ carro_id: m.carro_id, sentido: m.sentido, local: m.local, hora: m.hora }));
        renderizarMarcacoes();
        elPainel.hidden = false;
        atualizarPrevia();
    }

    function calcularMinutos(horaIni, horaFim) {
        if (!horaIni || !horaFim) return null;
        const [hi, mi] = horaIni.split(':').map(Number);
        const [hf, mf] = horaFim.split(':').map(Number);
        let ini = hi * 60 + mi;
        let fim = hf * 60 + mf;
        if (fim <= ini) fim += 24 * 60;
        return fim - ini;
    }

    function atualizarPrevia() {
        let total = calcularMinutos(elHoraInicial.value, elHoraFinal.value);
        const intervalo = calcularMinutos(elIntervaloInicio.value, elIntervaloFim.value);
        let noturno = minutosNoturnos(elHoraInicial.value, elHoraFinal.value);
        if (total !== null && intervalo !== null) {
            total = Math.max(0, total - intervalo);
            noturno = Math.max(0, noturno - minutosNoturnos(elIntervaloInicio.value, elIntervaloFim.value));
        }
        document.getElementById('previaTht').textContent = minutosParaHora(total);
        const limiteExtra = Number(elCampoRegime.value) || limiteJornadaPorData(elCampoData.value);
        document.getElementById('previaThe').textContent = total === null ? '—' : minutosParaHora(Math.max(0, total - limiteExtra));
        document.getElementById('previaNoturno').textContent = total === null ? '—' : minutosParaHora(noturno);
        elPrevIntervalo.textContent = minutosParaHora(intervalo);
        document.getElementById('previaFator').textContent = '×1,6 (60%)';
    }

    async function carregarGrade() {
        const linhaId = elCampoLinha.value;
        const dataJornada = elCampoData.value;
        if (!linhaId || !dataJornada) {
            elStatus.textContent = 'Selecione a linha e a data para carregar a grade.';
            return;
        }
        elStatus.textContent = 'Carregando grade...';
        const tipoDia = tipoDiaPorData(dataJornada);
        const { data, error } = await window.supabaseClient.from('horarios_operacao')
            .select('tabela, ida_volta, horario_saida, local_saida')
            .eq('linha_id', Number(linhaId))
            .eq('tipo_dia_id', tipoDia)
            .order('horario_saida');
        if (error) {
            elStatus.textContent = `Erro ao carregar a grade: ${error.message}`;
            return;
        }
        if (!data || !data.length) {
            elStatus.textContent = 'Não há grade cadastrada para esta linha e tipo de dia.';
            return;
        }
        const carroPorOrdem = new Map(carros.map(c => [String(c.numero_ordem), c.id]));
        marcacoesTemp = data.map(t => ({
            carro_id: carroPorOrdem.get(String(t.tabela)) || null,
            sentido: t.ida_volta,
            local: t.local_saida,
            hora: (t.horario_saida || '').slice(0, 5)
        }));
        renderizarMarcacoes();
        elStatus.textContent = `${data.length} trechos da grade carregados. Ajuste se necessário.`;
        atualizarPrevia();
    }

    async function carregarJornadas() {
        const funcionarioId = elFiltroFuncionario.value;
        const tamanhoPagina = 1000;
        let todas = [];
        let pagina = 0;
        while (true) {
            let query = window.supabaseClient
                .from('jornadas')
                .select('id, funcionario_id, linha_id, data_jornada, frequencia_codigo, carro_inicial_id, local_inicial, hora_inicial, carro_final_id, local_final, hora_final, intervalo_inicio, intervalo_fim, minutos_trabalhados, minutos_extras, minutos_noturnos, observacao, feriado, limite_extra_min, divisor_aplicado, valor_hora_aplicado, salario_aplicado, funcionarios(nome, matricula, setores(nome), cargos(id, salario, divisor)), linhas(nome)')
                .gte('data_jornada', elDataInicio.value)
                .lte('data_jornada', elDataFim.value)
                .order('data_jornada', { ascending: false })
                .order('id', { ascending: true })
                .range(pagina * tamanhoPagina, pagina * tamanhoPagina + tamanhoPagina - 1);
            if (funcionarioId) query = query.eq('funcionario_id', funcionarioId);

            const { data, error } = await query;
            if (error) {
                mostrarAviso('Não foi possível carregar as jornadas. Confira se jornada_ponto.sql foi aplicado.');
                return;
            }
            todas = todas.concat(data || []);
            if (!data || data.length < tamanhoPagina) break;
            pagina++;
        }
        mostrarAviso('');
        jornadas = todas;
        document.getElementById('corpoJornadas').innerHTML = jornadas.map(j => `
            <tr>
                <td>${j.data_jornada || ''}</td>
                <td>${j.funcionarios ? `${j.funcionarios.nome}${j.funcionarios.matricula ? ` (${j.funcionarios.matricula})` : ''}` : '—'}</td>
                <td>${j.linhas ? j.linhas.nome : '—'}</td>
                <td>${j.frequencia_codigo || '—'}</td>
                <td>${j.hora_inicial || '—'}</td>
                <td>${j.hora_final || '—'}</td>
                <td class="text-end">${minutosParaHora(j.minutos_trabalhados)}</td>
                <td class="text-end">${minutosParaHora(j.minutos_extras)}</td>
                <td class="text-end">${minutosParaHora(j.minutos_noturnos)}</td>
                <td class="text-end">${vhJornada(j) > 0 ? fmtMoeda.format(vhJornada(j) * fatorExtraJornada(j)) : '—'}${Number(j.valor_hora_aplicado) > 0 ? ` <span class="text-muted" title="Valor congelado no lançamento (divisor ${j.divisor_aplicado || '—'})" aria-label="Valor congelado">&#128274;</span>` : ''}</td>
                <td class="text-end">${vhJornada(j) > 0 ? fmtMoeda.format((Number(j.minutos_extras) || 0) / 60 * vhJornada(j) * fatorExtraJornada(j)) : '—'}</td>
                <td class="text-end">
                    <button class="btn btn-outline-primary btn-sm" type="button" data-editar="${j.id}">Editar</button>
                    <button class="btn btn-outline-danger btn-sm" type="button" data-excluir="${j.id}">Excluir</button>
                </td>
            </tr>`).join('');
    }

    async function salvarJornada() {
        const funcionarioId = elCampoFuncionario.value;
        const dataJornada = elCampoData.value;
        if (!funcionarioId || !dataJornada) {
            elStatus.textContent = 'Informe motorista/cobrador e data.';
            return;
        }
        elStatus.textContent = 'Salvando...';
        const registro = {
            funcionario_id: funcionarioId,
            data_jornada: dataJornada,
            linha_id: elCampoLinha.value || null,
            frequencia_codigo: elCampoFrequencia.value || null,
            carro_inicial_id: elCarroInicial.value || null,
            local_inicial: elLocalInicial.value.trim() || null,
            hora_inicial: elHoraInicial.value || null,
            carro_final_id: elCarroFinal.value || null,
            local_final: elLocalFinal.value.trim() || null,
            hora_final: elHoraFinal.value || null,
            intervalo_inicio: elIntervaloInicio.value || null,
            intervalo_fim: elIntervaloFim.value || null,
            feriado: elCampoFeriado.checked,
            limite_extra_min: Number(elCampoRegime.value) || null,
            observacao: elObservacao.value.trim() || null
        };

        const idAtual = elJornadaId.value;
        let jornadaId = idAtual;
        if (idAtual) {
            const { error } = await window.supabaseClient.from('jornadas').update(registro).eq('id', idAtual);
            if (error) { elStatus.textContent = `Erro: ${error.message}`; return; }
        } else {
            const { data, error } = await window.supabaseClient.from('jornadas')
                .insert({ ...registro, user_id: context.session.user.id, setor_id: context.profile.setor_id })
                .select('id').single();
            if (error) { elStatus.textContent = `Erro: ${error.message}`; return; }
            jornadaId = data.id;
        }

        await window.supabaseClient.from('jornada_marcacoes').delete().eq('jornada_id', jornadaId);
        const marcacoes = coletarMarcacoes();
        if (marcacoes.length) {
            const { error } = await window.supabaseClient.from('jornada_marcacoes')
                .insert(marcacoes.map((m, i) => ({ ...m, jornada_id: jornadaId, ordem: i + 1 })));
            if (error) { elStatus.textContent = `Erro nas marcações: ${error.message}`; return; }
        }

        elStatus.textContent = 'Jornada salva.';
        elPainel.hidden = true;
        await carregarJornadas();
    }

    async function excluirJornada(id) {
        if (!window.confirm('Excluir esta jornada e suas marcações?')) return;
        const { error } = await window.supabaseClient.from('jornadas').delete().eq('id', id);
        if (error) { mostrarAviso(`Não foi possível excluir: ${error.message}`); return; }
        await carregarJornadas();
    }

    function exportarCsv() {
        const cabecalho = ['Data', 'Motorista/Cobrador', 'Linha', 'Frequencia', 'Carro inicial', 'Local inicial', 'Hora inicial', 'Carro final', 'Local final', 'Hora final', 'Inicio intervalo', 'Fim intervalo', 'Intervalo', 'THT', 'Extras', 'Horas negativas', 'Noturno', 'Valor hora', 'Valor hora extra', 'Total a pagar (horas extras)', 'Feriado', 'Adicional feriado (R$)', 'Observacao'];
        const linhasCsv = jornadas.map(j => [
            j.data_jornada,
            j.funcionarios ? j.funcionarios.nome : '',
            j.linhas ? j.linhas.nome : '',
            j.frequencia_codigo || '',
            (carros.find(c => c.id === j.carro_inicial_id) || {}).numero_ordem || '',
            j.local_inicial || '',
            j.hora_inicial || '',
            (carros.find(c => c.id === j.carro_final_id) || {}).numero_ordem || '',
            j.local_final || '',
            j.hora_final || '',
            j.intervalo_inicio || '',
            j.intervalo_fim || '',
            minutosParaHora(calcularMinutos(j.intervalo_inicio, j.intervalo_fim)),
            minutosParaHora(j.minutos_trabalhados),
            minutosParaHora(j.minutos_extras),
            minutosParaHora(Math.abs(Number(minutosNegativosJornada(j)) || 0)),
            minutosParaHora(j.minutos_noturnos),
            vhJornada(j) > 0 ? vhJornada(j).toFixed(2).replace('.', ',') : '',
            vhJornada(j) > 0 ? (vhJornada(j) * fatorExtraJornada(j)).toFixed(2).replace('.', ',') : '',
            vhJornada(j) > 0 ? ((Number(j.minutos_extras) || 0) / 60 * vhJornada(j) * fatorExtraJornada(j)).toFixed(2).replace('.', ',') : '',
            aplicaRegraFeriado(j.data_jornada) ? 'Sim' : 'Nao',
            (aplicaRegraFeriado(j.data_jornada) && Number(j.minutos_trabalhados) > 0 && vhJornada(j) > 0) ? ((Number(j.limite_extra_min) || limiteJornadaPorData(j.data_jornada)) / 60 * vhJornada(j)).toFixed(2).replace('.', ',') : '',
            j.observacao || ''
        ]);
        const csv = [cabecalho, ...linhasCsv].map(l =>
            l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `jornadas_${elDataInicio.value}_${elDataFim.value}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    function exportarResumo() {
        if (!jornadas.length) {
            mostrarAviso('Nenhuma jornada para gerar o resumo. Aplique o filtro e clique em Filtrar.');
            return;
        }
        const porFuncionario = new Map();
        jornadas.forEach(j => {
            const chave = j.funcionario_id || 'sem';
            if (!porFuncionario.has(chave)) {
                porFuncionario.set(chave, {
                    nome: j.funcionarios ? j.funcionarios.nome : '—',
                    matricula: j.funcionarios ? j.funcionarios.matricula : '',
                    setor: (j.funcionarios && j.funcionarios.setores) ? j.funcionarios.setores.nome : '',
                    cargo: (j.funcionarios && j.funcionarios.cargos) ? j.funcionarios.cargos : null,
                    vhRef: 0,
                    salarioRef: 0,
                    dataRef: '',
                    minutosTrabalhados: 0,
                    minutosExtrasPos: 0,
                    minutosExtrasNeg: 0,
                    minutosCompensacao: 0,
                    minutosExtrasFeriado: 0,
                    minutosFeriadoBase: 0,
                    minutosNoturnos: 0,
                    valorNoturno: 0,
                    valorExtras: 0,
                    valorExtrasPos: 0,
                    valorExtrasNeg: 0,
                    valorFeriadoBase: 0,
                    valorExtrasFeriado: 0,
                    domingos: 0,
                    feriados: 0,
                    datasFeriadoTrabalhado: new Set()
                });
            }
            const f = porFuncionario.get(chave);
            const dow = new Date(`${j.data_jornada}T00:00:00`).getDay();
            const vh = valorHoraJornada(j);
            if (!f.dataRef || j.data_jornada > f.dataRef) { f.dataRef = j.data_jornada; f.vhRef = vh; f.salarioRef = Number(j.salario_aplicado) || (f.cargo ? Number(f.cargo.salario) : 0); }
            f.minutosTrabalhados += Number(j.minutos_trabalhados) || 0;
            f.minutosNoturnos += Number(j.minutos_noturnos) || 0;
            f.valorNoturno += (Number(j.minutos_noturnos) || 0) / 60 * vh * 0.2;
            if (ehCompensacao(j)) {
                const minComp = Number(j.limite_extra_min) || limiteJornadaPorData(j.data_jornada);
                f.minutosExtrasNeg += minComp;
                f.minutosCompensacao += minComp;
                f.valorExtrasNeg += minComp / 60 * vh * 1.6;
            } else if (j.minutos_trabalhados != null) {
                const limite = Number(j.limite_extra_min) || limiteJornadaPorData(j.data_jornada);
                const saldo = Number(j.minutos_trabalhados) - limite;
                const feriado = aplicaRegraFeriado(j.data_jornada);
                if (saldo > 0) {
                    if (feriado) { f.minutosExtrasFeriado += saldo; f.valorExtrasFeriado += saldo / 60 * vh * 1.6; }
                    else { f.minutosExtrasPos += saldo; f.valorExtrasPos += saldo / 60 * vh * 1.6; }
                } else if (saldo < 0 && !feriado) {
                    f.minutosExtrasNeg += -saldo;
                    f.valorExtrasNeg += -saldo / 60 * vh * 1.6;
                }
                if (feriado) {
                    f.feriados++;
                    f.datasFeriadoTrabalhado.add(j.data_jornada);
                    if ((Number(j.minutos_trabalhados) || 0) > 0) { f.minutosFeriadoBase += limite; f.valorFeriadoBase += limite / 60 * vh; }
                } else if (dow === 0) {
                    f.domingos++;
                }
            }
        });
        const cabecalho = ['Funcionario', 'Matricula', 'Setor', 'Horas trabalhadas', 'Horas extras', 'Horas negativas', 'Saldo (h)', 'Domingos trabalhados', 'Feriados trabalhados', 'Valor da hora (R$)', 'Salario base (R$)', 'Adicional noturno (R$)', 'Feriado (R$)', 'Valor hora extra (R$)', 'Total a pagar (R$)'];
        const num = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
        const linhas = [...porFuncionario.values()]
            .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
            .map(f => {
                const vh = f.vhRef || 0;
                const salario = Number(f.salarioRef) || 0;
                const saldoMinutos = f.minutosExtrasPos + f.minutosExtrasFeriado - f.minutosExtrasNeg;
                const valorHoraExtraNormal = Math.max(0, f.valorExtrasPos - f.valorExtrasNeg);
                const valorFeriado = f.valorFeriadoBase + f.valorExtrasFeriado;
                const total = salario + f.valorNoturno + valorHoraExtraNormal + valorFeriado;
                return [
                    f.nome,
                    f.matricula || '',
                    f.setor || '',
                    minutosParaHora(f.minutosTrabalhados),
                    minutosParaHora(f.minutosExtrasPos + f.minutosExtrasFeriado),
                    minutosParaHora(f.minutosExtrasNeg),
                    minutosParaHora(saldoMinutos),
                    f.domingos,
                    f.feriados,
                    vh ? num(vh) : '',
                    f.cargo ? num(salario) : '',
                    num(f.valorNoturno),
                    num(valorFeriado),
                    num(valorHoraExtraNormal),
                    num(total)
                ];
            });
        const titulo = `Resumo de Ponto por Motorista - Periodo: ${formatarDataBr(elDataInicio.value)} a ${formatarDataBr(elDataFim.value)}`;
        const csv = [titulo, ...[cabecalho, ...linhas].map(l =>
            l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')), notaRodapeRegime()].join('\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `resumo_motoristas_${elDataInicio.value}_${elDataFim.value}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    const formatarDataBr = (iso) => {
        if (!iso) return '';
        const [a, m, d] = iso.split('-');
        return `${d}/${m}/${a}`;
    };

    function notaRodapeRegime() {
        const ini = elDataInicio.value;
        const fim = elDataFim.value;
        const cruza = ini && fim && ini < dataCorteRegime && fim >= dataCorteRegime;
        if (cruza) {
            return `Nota: valores congelados na data de cada lancamento (nao sao recalculados por reajustes futuros). Regime antigo ate ${dataMenosUmDia(dataCorteRegime)}: jornada diaria ${minutosParaHora(minutosJornadaPadrao)}. Regime atual a partir de ${formatarDataBr(dataCorteRegime)}: jornada diaria ${minutosParaHora(minutosJornadaNova)} (divisor por vigencia).`;
        }
        return `Nota: valores congelados na data de cada lancamento (nao sao recalculados por reajustes futuros). Regime aplicado no periodo: jornada diaria ${minutosParaHora(limiteJornadaPorData(fim))}.`;
    }

    function exportarFolha() {
        if (!jornadas.length) {
            mostrarAviso('Nenhuma jornada para gerar a folha. Aplique o filtro e clique em Filtrar.');
            return;
        }
        const porFuncionario = new Map();
        jornadas.forEach(j => {
            const chave = j.funcionario_id || 'sem';
            if (!porFuncionario.has(chave)) {
                porFuncionario.set(chave, {
                    nome: j.funcionarios ? j.funcionarios.nome : '—',
                    cargo: (j.funcionarios && j.funcionarios.cargos) ? j.funcionarios.cargos : null,
                    vhRef: 0,
                    dataRef: '',
                    minutosTrabalhados: 0,
                    minutosExtrasPos: 0,
                    minutosExtrasNeg: 0,
                    minutosCompensacao: 0,
                    minutosExtrasFeriado: 0,
                    minutosFeriadoBase: 0,
                    minutosNoturnos: 0,
                    valorNoturno: 0,
                    valorExtrasPos: 0,
                    valorExtrasNeg: 0,
                    valorExtrasFeriado: 0,
                    valorFeriadoBase: 0,
                    valorCompensacao: 0
                });
            }
            const f = porFuncionario.get(chave);
            const vh = valorHoraJornada(j);
            if (!f.dataRef || j.data_jornada > f.dataRef) { f.dataRef = j.data_jornada; f.vhRef = vh; }
            f.minutosTrabalhados += Number(j.minutos_trabalhados) || 0;
            f.minutosNoturnos += Number(j.minutos_noturnos) || 0;
            f.valorNoturno += (Number(j.minutos_noturnos) || 0) / 60 * vh * 0.2;
            if (ehCompensacao(j)) {
                const minComp = Number(j.limite_extra_min) || limiteJornadaPorData(j.data_jornada);
                f.minutosExtrasNeg += minComp;
                f.minutosCompensacao += minComp;
                f.valorExtrasNeg += minComp / 60 * vh * 1.6;
                f.valorCompensacao += minComp / 60 * vh * 1.6;
            } else if (j.minutos_trabalhados != null) {
                const limite = Number(j.limite_extra_min) || limiteJornadaPorData(j.data_jornada);
                const saldo = Number(j.minutos_trabalhados) - limite;
                const feriado = aplicaRegraFeriado(j.data_jornada);
                if (saldo > 0) {
                    if (feriado) { f.minutosExtrasFeriado += saldo; f.valorExtrasFeriado += saldo / 60 * vh * 1.6; }
                    else { f.minutosExtrasPos += saldo; f.valorExtrasPos += saldo / 60 * vh * 1.6; }
                } else if (saldo < 0 && !feriado) {
                    f.minutosExtrasNeg += -saldo;
                    f.valorExtrasNeg += -saldo / 60 * vh * 1.6;
                }
                if (feriado && (Number(j.minutos_trabalhados) || 0) > 0) { f.minutosFeriadoBase += limite; f.valorFeriadoBase += limite / 60 * vh; }
            }
        });
        const cabecalho = ['Funcionario', 'Horas trabalhadas', 'Valor da hora', 'Adicional noturno', 'Valor hora extra (R$)', 'Feriado (R$)', 'Compensação (R$)', 'Valor Negativo', 'Total hora extra a pagar', 'PIX'];
        const num = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
        const linhas = [...porFuncionario.values()]
            .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''))
            .map(f => {
                const vh = f.vhRef || 0;
                const valorHoraExtraNormal = f.valorExtrasPos;
                const valorFeriado = f.valorFeriadoBase + f.valorExtrasFeriado;
                const valorCompensacao = f.valorCompensacao;
                const valorFaltas = Math.max(0, f.valorExtrasNeg - f.valorCompensacao);
                const total = f.valorNoturno + valorHoraExtraNormal + valorFeriado - valorCompensacao - valorFaltas;
                return [
                    f.nome,
                    minutosParaHora(f.minutosTrabalhados),
                    vh ? num(vh) : '',
                    num(f.valorNoturno),
                    num(valorHoraExtraNormal),
                    num(valorFeriado),
                    num(valorCompensacao),
                    num(valorFaltas),
                    num(total),
                    ''
                ];
            });
        const titulo = `Folha de Ponto - Periodo: ${formatarDataBr(elDataInicio.value)} a ${formatarDataBr(elDataFim.value)}`;
        const csv = [titulo, ...[cabecalho, ...linhas].map(l =>
            l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')), notaRodapeRegime()].join('\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `folha_${elDataInicio.value}_${elDataFim.value}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    function exportarCartao() {
        if (!jornadas.length) {
            mostrarAviso('Nenhuma jornada para gerar o cartão. Aplique o filtro e clique em Filtrar.');
            return;
        }
        const diasSemana = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
        const logoUrl = new URL('assets/img/logo-brisa.svg', window.location.href).href;
        const porFuncionario = new Map();
        [...jornadas].sort((a, b) => (a.data_jornada || '').localeCompare(b.data_jornada || '')).forEach(j => {
            const chave = j.funcionario_id || 'sem';
            if (!porFuncionario.has(chave)) {
                porFuncionario.set(chave, {
                    nome: j.funcionarios ? j.funcionarios.nome : '—',
                    matricula: j.funcionarios ? j.funcionarios.matricula : '',
                    dias: []
                });
            }
            porFuncionario.get(chave).dias.push(j);
        });

        const secoes = [...porFuncionario.values()].map(f => {
            const linhas = f.dias.map(j => {
                const dow = new Date(`${j.data_jornada}T00:00:00`).getDay();
                const intIni = j.intervalo_inicio || '';
                const intFim = j.intervalo_fim || '';
                const intervalo = intIni && intFim ? `${intIni} - ${intFim} (${minutosParaHora(calcularMinutos(intIni, intFim))})` : '—';
                return `<tr>
                <td>${formatarDataBr(j.data_jornada)}</td>
                <td>${diasSemana[dow] || ''}</td>
                <td>${j.linhas ? j.linhas.nome : '—'}</td>
                <td>${j.frequencia_codigo || ''}</td>
                <td>${j.hora_inicial || ''}</td>
                <td>${j.hora_final || ''}</td>
                <td>${intervalo}</td>
                <td>${minutosParaHora(j.minutos_trabalhados)}</td>
                <td>${minutosParaHora(j.minutos_extras)}</td>
                <td>${minutosParaHora(j.minutos_noturnos)}</td>
                <td class="assinatura"></td>
            </tr>`;
            }).join('');
            return `<section class="cartao">
            <div class="cartao-marca">
                <img src="${logoUrl}" alt="Brisa Transporte">
                <span>Brisa Transporte</span>
            </div>
            <div class="cartao-topo">
                <h2>Ficha de Controle de Jornada de Trabalho</h2>
                <div class="cartao-ident">
                    <span><strong>Funcionário:</strong> ${f.nome}${f.matricula ? ` (${f.matricula})` : ''}</span>
                    <span><strong>Período:</strong> ${formatarDataBr(elDataInicio.value)} a ${formatarDataBr(elDataFim.value)}</span>
                </div>
            </div>
            <table>
                <thead><tr>
                    <th>Data</th><th>Dia</th><th>Linha</th><th>Freq.</th>
                    <th>Início</th><th>Fim</th><th>Intervalo</th>
                    <th>T.H.T</th><th>Extras</th><th>Noturno</th><th>Assinatura</th>
                </tr></thead>
                <tbody>${linhas}</tbody>
            </table>
            <div class="cartao-assinaturas">
                <div>Assinatura do Motorista/Cobrador</div>
                <div>Assinatura do Responsável</div>
            </div>
        </section>`;
        }).join('');

        const janela = window.open('', '_blank');
        if (!janela) {
            mostrarAviso('Não foi possível abrir a janela de impressão. Verifique o bloqueador de pop-ups.');
            return;
        }
        janela.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
        <title>Cartão de Ponto ${formatarDataBr(elDataInicio.value)} a ${formatarDataBr(elDataFim.value)}</title>
        <style>
            * { box-sizing: border-box; }
            body { font-family: Arial, Helvetica, sans-serif; margin: 24px; color: #1b1b1b; }
            .cartao { page-break-after: always; margin-bottom: 32px; }
            .cartao-marca { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
            .cartao-marca img { height: 42px; width: auto; border-radius: 6px; }
            .cartao-marca span { font-size: 18px; font-weight: bold; color: #0b5fa5; }
            .cartao h2 { font-size: 16px; margin: 0 0 8px; text-transform: uppercase; }
            .cartao-ident { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 12px; margin-bottom: 8px; border-bottom: 1px solid #333; padding-bottom: 8px; }
            table { width: 100%; border-collapse: collapse; font-size: 11px; }
            th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; }
            th { background: #f0f0f0; }
            td.assinatura { min-width: 120px; height: 28px; }
            .cartao-assinaturas { display: flex; justify-content: space-around; margin-top: 36px; gap: 24px; }
            .cartao-assinaturas div { border-top: 1px solid #333; padding-top: 6px; font-size: 11px; flex: 1; text-align: center; }
            @media print { .no-print { display: none; } }
        </style></head><body>
        <div class="no-print" style="margin-bottom:16px"><button onclick="window.print()">Imprimir / Salvar PDF</button></div>
        ${secoes}
        </body></html>`);
        janela.document.close();
        setTimeout(() => { try { janela.focus(); } catch (e) { /* ignora */ } }, 200);
    }

    document.getElementById('linhasMarcacoes').addEventListener('click', e => {
        if (e.target.closest('[data-remover-marcacao]')) {
            e.target.closest('.marcacao-linha').remove();
        }
    });
    document.getElementById('btnAdicionarMarcacao').addEventListener('click', () => {
        document.getElementById('linhasMarcacoes').insertAdjacentHTML('beforeend', linhaMarcacaoHtml({}));
    });
    document.getElementById('btnCarregarGrade').addEventListener('click', carregarGrade);
    elHoraInicial.addEventListener('change', atualizarPrevia);
    elHoraFinal.addEventListener('change', atualizarPrevia);
    elIntervaloInicio.addEventListener('change', atualizarPrevia);
    elIntervaloFim.addEventListener('change', atualizarPrevia);
    elCampoData.addEventListener('change', () => {
        elCampoFeriado.checked = ehFeriado(elCampoData.value);
        atualizarPrevia();
    });
    elCampoFeriado.addEventListener('change', atualizarPrevia);
    elCampoRegime.addEventListener('change', atualizarPrevia);
    document.getElementById('btnNovaJornada').addEventListener('click', abrirNovaJornada);
    document.getElementById('btnCancelarJornada').addEventListener('click', () => { elPainel.hidden = true; });
    document.getElementById('btnSalvarJornada').addEventListener('click', salvarJornada);
    document.getElementById('btnFiltrar').addEventListener('click', carregarJornadas);
    document.getElementById('btnExportar').addEventListener('click', exportarCsv);
    document.getElementById('btnCartao').addEventListener('click', exportarCartao);
    document.getElementById('btnResumo').addEventListener('click', exportarResumo);
    document.getElementById('btnFolha').addEventListener('click', exportarFolha);
    corpo.addEventListener('click', e => {
        const editar = e.target.closest('[data-editar]');
        const excluir = e.target.closest('[data-excluir]');
        if (editar) editarJornada(editar.dataset.editar);
        else if (excluir) excluirJornada(excluir.dataset.excluir);
    });

    // ---------- Abas de cadastro ----------
    const abas = { funcionarios: 'abaFuncionarios', cargos: 'abaCargos', setores: 'abaSetores' };
    function trocarAba(aba) {
        document.querySelectorAll('#abasJornada [data-aba]').forEach(b => b.classList.toggle('active', b.dataset.aba === aba));
        document.getElementById('abaPonto').classList.toggle('d-none', aba !== 'ponto');
        Object.entries(abas).forEach(([k, id]) => document.getElementById(id).classList.toggle('d-none', k !== aba));
    }
    document.getElementById('abasJornada').addEventListener('click', e => {
        const b = e.target.closest('[data-aba]');
        if (b) trocarAba(b.dataset.aba);
    });

    const valorHora = (c) => valorHoraCargo(c, dataParaInput(hoje));
    const vhJornada = (j) => valorHoraJornada(j);
    async function carregarCargos() {
        const { data } = await window.supabaseClient.from('cargos').select('id, nome, salario, divisor').order('nome');
        cargos = data || [];
        const opt = '<option value="">—</option>' + cargos.map(c => `<option value="${c.id}">${c.nome}</option>`).join('');
        const elCargo = document.getElementById('funcCargo');
        if (elCargo) elCargo.innerHTML = opt;
        document.getElementById('listaCargos').innerHTML = cargos.map(c => {
            const dv = divisorCargoAtual(c);
            const nota = dv.anterior ? `<div class="small text-muted">era ${dv.anterior}${dv.anteriorFim ? ` até ${dv.anteriorFim}` : ''}</div>` : '';
            return `<tr>
            <td>${c.nome}</td>
            <td class="text-end">${fmtMoeda.format(Number(c.salario))}</td>
            <td class="text-end">${dv.atual}${nota}</td>
            <td class="text-end">${fmtMoeda.format(valorHora(c))}</td>
            <td class="text-end">${fmtMoeda.format(valorHora(c) * 1.2)}</td>
            <td class="text-end">${fmtMoeda.format(valorHora(c) * 1.6)}</td>
            <td class="text-end">
                <button class="btn btn-outline-primary btn-sm" type="button" data-editar-cargo="${c.id}">Editar</button>
                <button class="btn btn-outline-danger btn-sm" type="button" data-excluir-cargo="${c.id}">Excluir</button>
            </td></tr>`;
        }).join('');
    }

    async function carregarSetores() {
        const { data } = await window.supabaseClient.from('setores').select('id, nome').order('nome');
        setores = data || [];
        const opt = '<option value="">—</option>' + setores.map(s => `<option value="${s.id}">${s.nome}</option>`).join('');
        const elSetor = document.getElementById('funcSetor');
        if (elSetor) elSetor.innerHTML = opt;
        document.getElementById('listaSetores').innerHTML = setores.map(s => `<tr>
            <td>${s.nome}</td>
            <td class="text-end">
                <button class="btn btn-outline-primary btn-sm" type="button" data-editar-setor="${s.id}">Editar</button>
                <button class="btn btn-outline-danger btn-sm" type="button" data-excluir-setor="${s.id}">Excluir</button>
            </td></tr>`).join('');
    }

    async function carregarFuncionarios() {
        const mostrarInativos = document.getElementById('chkInativosFunc')?.checked;
        let consulta = window.supabaseClient
            .from('funcionarios')
            .select('id, nome, matricula, cpf, rg, endereco, telefone, deficiente, ativo, cargo_id, setor_id, cargos(id, nome, salario, divisor), setores(nome)')
            .order('ativo', { ascending: false })
            .order('nome');
        if (!mostrarInativos) consulta = consulta.eq('ativo', true);
        const { data, error } = await consulta;
        if (error) { mostrarAviso(`Funcionários: ${error.message}`); return; }
        const lista = data || [];
        document.getElementById('listaFuncionarios').innerHTML = lista.map(f => `<tr>
            <td>${f.matricula || '—'}</td>
            <td>${f.nome}${f.ativo ? '' : ' <span class="badge text-bg-secondary">Inativo</span>'}</td>
            <td>${f.cargos ? f.cargos.nome : '—'}</td>
            <td>${f.setores ? f.setores.nome : '—'}</td>
            <td>${f.cpf || '—'}</td>
            <td>${f.telefone || '—'}</td>
            <td>${f.deficiente ? 'Sim' : '—'}</td>
            <td class="text-end">${f.cargos ? fmtMoeda.format(valorHora(f.cargos)) : '—'}</td>
            <td class="text-end">
                <div class="d-inline-flex gap-1 justify-content-end flex-nowrap">
                    <button class="btn btn-outline-primary btn-sm" type="button" data-editar-func="${f.id}">Editar</button>
                    ${f.ativo
                        ? `<button class="btn btn-outline-danger btn-sm" type="button" data-desativar-func="${f.id}">Desativar</button>`
                        : `<button class="btn btn-outline-success btn-sm" type="button" data-reativar-func="${f.id}">Reativar</button>`}
                </div>
            </td></tr>`).join('');
    }

    function abrirFuncionario(f) {
        document.getElementById('painelFuncionario').hidden = false;
        document.getElementById('funcId').value = f ? f.id : '';
        document.getElementById('funcMatricula').value = f ? (f.matricula || '') : '';
        document.getElementById('funcNome').value = f ? (f.nome || '') : '';
        document.getElementById('funcCargo').value = f ? (f.cargo_id || '') : '';
        document.getElementById('funcSetor').value = f ? (f.setor_id || '') : '';
        document.getElementById('funcCpf').value = f ? (f.cpf || '') : '';
        document.getElementById('funcRg').value = f ? (f.rg || '') : '';
        document.getElementById('funcTelefone').value = f ? (f.telefone || '') : '';
        document.getElementById('funcEndereco').value = f ? (f.endereco || '') : '';
        document.getElementById('funcDeficiente').checked = f ? !!f.deficiente : false;
        const infoFunc = document.getElementById('funcDivisorInfo');
        if (infoFunc) {
            const cargoId = document.getElementById('funcCargo').value;
            const cargoSel = cargos.find(x => String(x.id) === String(cargoId));
            if (cargoSel) {
                const dv = divisorCargoAtual(cargoSel);
                infoFunc.innerHTML = `Cargo: <strong>${cargoSel.nome}</strong> · salário ${fmtMoeda.format(Number(cargoSel.salario))} · valor-hora vigente ${fmtMoeda.format(valorHoraCargo(cargoSel, dataParaInput(hoje)))}${dv.anterior ? ` (divisor ${dv.atual}; era ${dv.anterior})` : ` (divisor ${dv.atual})`}.`;
            } else {
                infoFunc.textContent = '';
            }
        }
        document.getElementById('statusFuncionario').textContent = '';
    }

    async function salvarFuncionario() {
        const status = document.getElementById('statusFuncionario');
        const nome = document.getElementById('funcNome').value.trim();
        const matricula = document.getElementById('funcMatricula').value.trim();
        if (!nome || !matricula) { status.textContent = 'Informe matrícula e nome.'; return; }
        const registro = {
            matricula, nome,
            cpf: document.getElementById('funcCpf').value.trim() || null,
            rg: document.getElementById('funcRg').value.trim() || null,
            telefone: document.getElementById('funcTelefone').value.trim() || null,
            endereco: document.getElementById('funcEndereco').value.trim() || null,
            deficiente: document.getElementById('funcDeficiente').checked,
            cargo_id: document.getElementById('funcCargo').value || null,
            setor_id: document.getElementById('funcSetor').value || null
        };
        status.textContent = 'Salvando...';
        const id = document.getElementById('funcId').value;
        const { error } = id
            ? await window.supabaseClient.from('funcionarios').update(registro).eq('id', id)
            : await window.supabaseClient.from('funcionarios').insert(registro);
        if (error) { status.textContent = `Erro: ${error.message}`; return; }
        document.getElementById('painelFuncionario').hidden = true;
        await carregarBasicos();
        await carregarFuncionarios();
    }

    async function carregarTudo() { await Promise.all([carregarFuncionarios(), carregarCargos(), carregarSetores()]); }

    document.getElementById('btnNovoFuncionario').addEventListener('click', () => abrirFuncionario(null));
    document.getElementById('btnCancelarFuncionario').addEventListener('click', () => { document.getElementById('painelFuncionario').hidden = true; });
    document.getElementById('btnSalvarFuncionario').addEventListener('click', salvarFuncionario);
    document.getElementById('chkInativosFunc')?.addEventListener('change', carregarFuncionarios);
    document.getElementById('listaFuncionarios').addEventListener('click', async e => {
        const ed = e.target.closest('[data-editar-func]');
        const desativar = e.target.closest('[data-desativar-func]');
        const reativar = e.target.closest('[data-reativar-func]');
        if (ed) {
            const { data } = await window.supabaseClient.from('funcionarios').select('*').eq('id', ed.dataset.editarFunc).single();
            if (data) abrirFuncionario(data);
        } else if (desativar) {
            const hoje = new Date();
            const isoHoje = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
            const dataDesativacao = window.prompt('Data da desativação (AAAA-MM-DD):', isoHoje);
            if (dataDesativacao === null) return;
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dataDesativacao)) { mostrarAviso('Data inválida. Use o formato AAAA-MM-DD.'); return; }
            const { error } = await window.supabaseClient.from('funcionarios').update({ ativo: false }).eq('id', desativar.dataset.desativarFunc);
            if (error) { mostrarAviso(`Não foi possível desativar: ${error.message}`); return; }
            const { error: erroAfast } = await window.supabaseClient.from('afastamentos_funcionarios').insert({
                funcionario_id: desativar.dataset.desativarFunc,
                tipo: 'DESATIVACAO',
                data_inicio: dataDesativacao
            });
            if (erroAfast) { mostrarAviso(`Desativado, mas não foi possível registrar a data: ${erroAfast.message}`); return; }
            await carregarFuncionarios();
        } else if (reativar) {
            const { error } = await window.supabaseClient.from('funcionarios').update({ ativo: true }).eq('id', reativar.dataset.reativarFunc);
            if (error) { mostrarAviso(`Não foi possível reativar: ${error.message}`); return; }
            const hoje = new Date();
            const isoHoje = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
            await window.supabaseClient.from('afastamentos_funcionarios')
                .update({ data_fim: isoHoje })
                .eq('funcionario_id', reativar.dataset.reativarFunc)
                .eq('tipo', 'DESATIVACAO')
                .is('data_fim', null);
            await carregarFuncionarios();
        }
    });

    document.getElementById('btnNovoCargo').addEventListener('click', () => {
        document.getElementById('painelCargo').hidden = false;
        document.getElementById('cargoId').value = '';
        document.getElementById('cargoNome').value = '';
        document.getElementById('cargoSalario').value = '';
        document.getElementById('cargoDivisor').value = 220;
        document.getElementById('cargoDivisorData').value = dataParaInput(hoje);
        const infoNovo = document.getElementById('cargoDivisorInfo');
        if (infoNovo) infoNovo.textContent = 'Define o divisor vigente a partir da data informada.';
        renderVigenciasCargo(null);
        document.getElementById('statusCargo').textContent = '';
    });
    document.getElementById('btnCancelarCargo').addEventListener('click', () => { document.getElementById('painelCargo').hidden = true; });
    document.getElementById('btnSalvarCargo').addEventListener('click', async () => {
        const status = document.getElementById('statusCargo');
        const nome = document.getElementById('cargoNome').value.trim();
        if (!nome) { status.textContent = 'Informe o nome do cargo.'; return; }
        const registro = {
            nome,
            salario: Number(document.getElementById('cargoSalario').value) || 0
        };
        const divisor = Number(document.getElementById('cargoDivisor').value) || 220;
        const divisorData = document.getElementById('cargoDivisorData').value || dataParaInput(hoje);
        status.textContent = 'Salvando...';
        const id = document.getElementById('cargoId').value;
        let cargoId = id;
        if (id) {
            const { error } = await window.supabaseClient.from('cargos').update(registro).eq('id', id);
            if (error) { status.textContent = `Erro: ${error.message}`; return; }
        } else {
            const { data: novo, error } = await window.supabaseClient.from('cargos').insert({ ...registro, divisor }).select('id').single();
            if (error) { status.textContent = `Erro: ${error.message}`; return; }
            cargoId = novo.id;
        }
        const { error: erroVig } = await window.supabaseClient
            .from('cargos_divisor_vigencia')
            .upsert({ cargo_id: Number(cargoId), divisor, data_inicio: divisorData }, { onConflict: 'cargo_id,data_inicio' });
        if (erroVig) { status.textContent = `Erro na vigência: ${erroVig.message}`; return; }
        await carregarConfigJornada();
        document.getElementById('painelCargo').hidden = true;
        await carregarCargos();
        await carregarFuncionarios();
    });
    document.getElementById('listaCargos').addEventListener('click', async e => {
        const ed = e.target.closest('[data-editar-cargo]');
        const ex = e.target.closest('[data-excluir-cargo]');
        if (ed) {
            const c = cargos.find(x => String(x.id) === ed.dataset.editarCargo);
            if (c) {
                document.getElementById('painelCargo').hidden = false;
                document.getElementById('cargoId').value = c.id;
                document.getElementById('cargoNome').value = c.nome;
                document.getElementById('cargoSalario').value = c.salario;
                document.getElementById('cargoDivisor').value = c.divisor;
                const infoEl = document.getElementById('cargoDivisorInfo');
                const dv = divisorCargoAtual(c);
                document.getElementById('cargoDivisorData').value = vigenciaInicioAtual(c);
                if (dv.anterior) document.getElementById('cargoDivisor').value = dv.atual;
                if (infoEl) infoEl.innerHTML = `Vigente hoje: <strong>${dv.atual}</strong>${dv.anterior ? ` (antes: ${dv.anterior})` : ''}. Salvar cria/atualiza a vigência na data informada.`;
                renderVigenciasCargo(c);
                document.getElementById('statusCargo').textContent = '';
            }
        } else if (ex && window.confirm('Excluir este cargo?')) {
            const { error } = await window.supabaseClient.from('cargos').delete().eq('id', ex.dataset.excluirCargo);
            if (error) { mostrarAviso(`Não foi possível excluir: ${error.message}`); return; }
            await carregarCargos();
        }
    });

    document.getElementById('btnNovoSetor').addEventListener('click', () => {
        document.getElementById('painelSetor').hidden = false;
        document.getElementById('setorId').value = '';
        document.getElementById('setorNome').value = '';
        document.getElementById('statusSetor').textContent = '';
    });
    document.getElementById('btnCancelarSetor').addEventListener('click', () => { document.getElementById('painelSetor').hidden = true; });
    document.getElementById('btnSalvarSetor').addEventListener('click', async () => {
        const status = document.getElementById('statusSetor');
        const nome = document.getElementById('setorNome').value.trim();
        if (!nome) { status.textContent = 'Informe o nome do setor.'; return; }
        status.textContent = 'Salvando...';
        const id = document.getElementById('setorId').value;
        const { error } = id
            ? await window.supabaseClient.from('setores').update({ nome }).eq('id', id)
            : await window.supabaseClient.from('setores').insert({ nome });
        if (error) { status.textContent = `Erro: ${error.message}`; return; }
        document.getElementById('painelSetor').hidden = true;
        await carregarSetores();
    });
    document.getElementById('listaSetores').addEventListener('click', async e => {
        const ed = e.target.closest('[data-editar-setor]');
        const ex = e.target.closest('[data-excluir-setor]');
        if (ed) {
            const s = setores.find(x => String(x.id) === ed.dataset.editarSetor);
            if (s) {
                document.getElementById('painelSetor').hidden = false;
                document.getElementById('setorId').value = s.id;
                document.getElementById('setorNome').value = s.nome;
                document.getElementById('statusSetor').textContent = '';
            }
        } else if (ex && window.confirm('Excluir este setor?')) {
            const { error } = await window.supabaseClient.from('setores').delete().eq('id', ex.dataset.excluirSetor);
            if (error) { mostrarAviso(`Não foi possível excluir: ${error.message}`); return; }
            await carregarSetores();
        }
    });

    await carregarFeriados();
    await carregarConfigJornada();
    await carregarBasicos();
    await carregarJornadas();
    await carregarTudo();
});