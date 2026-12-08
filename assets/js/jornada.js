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
    const elIntervaloInicio = document.getElementById('campoIntervaloInicio');
    const elIntervaloFim = document.getElementById('campoIntervaloFim');
    const elPrevIntervalo = document.getElementById('previaIntervalo');

    let funcionarios = [];
    let linhas = [];
    let carros = [];
    let frequencias = [];
    let jornadas = [];
    let marcacoesTemp = [];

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

    function minutosNoturnos(inicio, fim) {
        if (!inicio || !fim) return 0;
        const [hi, mi] = inicio.split(':').map(Number);
        const [hf, mf] = fim.split(':').map(Number);
        const ini = hi * 60 + mi;
        let fimMin = hf * 60 + mf;
        if (fimMin <= ini) fimMin += 24 * 60;
        let total = 0;
        for (let m = ini; m < fimMin; m++) {
            const h = Math.floor((m % 1440) / 60);
            if (h >= 22 || h < 5) total++;
        }
        return total;
    }

    function mostrarAviso(msg) {
        elAviso.textContent = msg;
        elAviso.hidden = !msg;
    }

    function minutosParaHora(min) {
        if (min === null || min === undefined) return '—';
        const sinal = min < 0 ? '-' : '';
        const abs = Math.abs(min);
        return `${sinal}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
    }

    async function carregarBasicos() {
        const [resFunc, resLinhas, resCarros, resFreq] = await Promise.all([
            window.supabaseClient.from('funcionarios').select('id, nome, matricula').order('nome'),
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
        document.getElementById('previaThe').textContent = total === null ? '—' : minutosParaHora(Math.max(0, total - 440));
        document.getElementById('previaNoturno').textContent = total === null ? '—' : minutosParaHora(noturno);
        elPrevIntervalo.textContent = minutosParaHora(intervalo);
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
        let query = window.supabaseClient
            .from('jornadas')
            .select('id, funcionario_id, linha_id, data_jornada, frequencia_codigo, carro_inicial_id, local_inicial, hora_inicial, carro_final_id, local_final, hora_final, intervalo_inicio, intervalo_fim, minutos_trabalhados, minutos_extras, minutos_noturnos, observacao, funcionarios(nome, matricula), linhas(nome)')
            .gte('data_jornada', elDataInicio.value)
            .lte('data_jornada', elDataFim.value)
            .order('data_jornada', { ascending: false });
        if (funcionarioId) query = query.eq('funcionario_id', funcionarioId);

        const { data, error } = await query;
        if (error) {
            mostrarAviso('Não foi possível carregar as jornadas. Confira se jornada_ponto.sql foi aplicado.');
            return;
        }
        mostrarAviso('');
        jornadas = data || [];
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
        const cabecalho = ['Data', 'Motorista/Cobrador', 'Linha', 'Frequencia', 'Carro inicial', 'Local inicial', 'Hora inicial', 'Carro final', 'Local final', 'Hora final', 'Inicio intervalo', 'Fim intervalo', 'Intervalo', 'THT', 'Extras', 'Noturno', 'Observacao'];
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
            minutosParaHora(j.minutos_noturnos),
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

    const formatarDataBr = (iso) => {
        if (!iso) return '';
        const [a, m, d] = iso.split('-');
        return `${d}/${m}/${a}`;
    };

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
    document.getElementById('btnNovaJornada').addEventListener('click', abrirNovaJornada);
    document.getElementById('btnCancelarJornada').addEventListener('click', () => { elPainel.hidden = true; });
    document.getElementById('btnSalvarJornada').addEventListener('click', salvarJornada);
    document.getElementById('btnFiltrar').addEventListener('click', carregarJornadas);
    document.getElementById('btnExportar').addEventListener('click', exportarCsv);
    document.getElementById('btnCartao').addEventListener('click', exportarCartao);
    corpo.addEventListener('click', e => {
        const editar = e.target.closest('[data-editar]');
        const excluir = e.target.closest('[data-excluir]');
        if (editar) editarJornada(editar.dataset.editar);
        else if (excluir) excluirJornada(excluir.dataset.excluir);
    });

    await carregarBasicos();
    await carregarJornadas();
});