document.addEventListener('DOMContentLoaded', async () => {
    if (!window.supabaseClient) {
        console.error('Supabase não foi inicializado.');
        return;
    }

    const list = document.getElementById('listaEscalaMotorista');
    const summary = document.getElementById('resumoEscala');
    const message = document.getElementById('mensagemMotorista');
    const startInput = document.getElementById('dataInicioMotorista');
    const endInput = document.getElementById('dataFimMotorista');
    const cpfInput = document.getElementById('cpfMotorista');
    const accessForm = document.getElementById('formAcessoMotorista');
    const areaEscala = document.getElementById('areaEscalaMotorista');
    const nomeMotorista = document.getElementById('motoristaNome');
    const btnNovaConsulta = document.getElementById('btnNovaConsultaMotorista');

    let cpfConsulta = '';

    function apenasDigitos(valor) {
        return String(valor || '').replace(/\D/g, '');
    }

    function mostrarMensagem(texto, tipo) {
        message.textContent = texto;
        message.className = `alert alert-${tipo}`;
        message.classList.remove('d-none');
    }

    function esconderMensagem() {
        message.classList.add('d-none');
        message.textContent = '';
    }

    cpfInput.addEventListener('input', (e) => {
        const d = apenasDigitos(e.target.value).slice(0, 11);
        if (d.length > 9) e.target.value = `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
        else if (d.length > 6) e.target.value = `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
        else if (d.length > 3) e.target.value = `${d.slice(0, 3)}.${d.slice(3)}`;
        else e.target.value = d;
    });

    btnNovaConsulta.addEventListener('click', () => {
        cpfConsulta = '';
        cpfInput.value = '';
        nomeMotorista.textContent = 'Consulta de escala';
        areaEscala.classList.add('d-none');
        btnNovaConsulta.classList.add('d-none');
        accessForm.classList.remove('d-none');
        cpfInput.focus();
    });

    function formatDateInput(date) {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    const today = new Date();
    const nextWeek = new Date(today);
    nextWeek.setDate(nextWeek.getDate() + 7);
    startInput.value = formatDateInput(today);
    endInput.value = formatDateInput(nextWeek);

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, character => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character]);
    }

    function formatDay(dateString) {
        const date = new Date(`${dateString}T00:00:00`);
        return date.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    }

    function horaCurta(valor) {
        return String(valor || '').slice(0, 5);
    }

    function renderSchedule(rows) {
        const folgasCount = rows.filter(row => row.tipo_registro === 'folga').length;
        const viagensCount = rows.length - folgasCount;
        summary.textContent = `${viagensCount} viagem(ns) · ${folgasCount} folga(s) no período`;
        if (rows.length === 0) {
            list.innerHTML = '<div class="motorista-vazio"><h2 class="h5">Nenhuma escala neste período</h2><p class="text-muted mb-0">Altere as datas para consultar outro período.</p></div>';
            return;
        }

        const groups = new Map();
        rows.forEach(row => {
            if (!groups.has(row.data_escala)) groups.set(row.data_escala, []);
            groups.get(row.data_escala).push(row);
        });

        list.innerHTML = Array.from(groups.entries()).map(([date, shifts]) => {
            const viagens = shifts
                .filter(shift => shift.tipo_registro !== 'folga')
                .sort((a, b) => String(a.hora_inicio || '').localeCompare(String(b.hora_inicio || '')));
            const folgas = shifts.filter(shift => shift.tipo_registro === 'folga');

            let card;
            if (viagens.length === 0) {
                const folga = folgas[0] || {};
                card = `<article class="motorista-card motorista-card-folga">
                    <span class="motorista-folga-icone" aria-hidden="true">🌴</span>
                    <div>
                        <div class="motorista-folga-titulo">Folga</div>
                        <div class="motorista-folga-desc">Dia de descanso</div>
                        <div class="motorista-detalhe">${folga.codigo_escala ? `Escala ${escapeHtml(folga.codigo_escala)}` : ''}${folga.local_base ? `${folga.codigo_escala ? ' · ' : ''}Local-base: ${escapeHtml(folga.local_base)}` : ''}${(folga.jornada_inicio || folga.jornada_fim) ? `${(folga.codigo_escala || folga.local_base) ? ' · ' : ''}Jornada da escala: ${escapeHtml(horaCurta(folga.jornada_inicio) || '--:--')} às ${escapeHtml(horaCurta(folga.jornada_fim) || '--:--')}` : ''}</div>
                    </div>
                </article>`;
            } else {
                const jornadaIni = horaCurta(viagens[0].jornada_inicio);
                const jornadaFim = horaCurta(viagens[0].jornada_fim);
                const primeira = jornadaIni || horaCurta(viagens[0].hora_inicio) || '--:--';
                const ultima = jornadaFim || horaCurta(viagens[viagens.length - 1].hora_fim) || '--:--';
                const codigo = (viagens.find(v => v.codigo_escala) || {}).codigo_escala || '';
                const numerosLinha = [...new Set(viagens
                    .map(v => (String(v.linha_nome || '').match(/^\d+/) || [])[0])
                    .filter(Boolean))];
                const detalhes = viagens.map(v => `
                    <div class="motorista-viagem">
                        <div class="motorista-viagem-hora">${escapeHtml(horaCurta(v.hora_inicio))} – ${escapeHtml(horaCurta(v.hora_fim))}</div>
                        <div>
                            <div class="motorista-linha">${escapeHtml(v.linha_nome || 'Linha não informada')}${v.em_substituicao ? ' · substituição' : ''}</div>
                            <div class="motorista-detalhe">Carro ${escapeHtml(v.numero_ordem || 'não informado')}${v.modelo ? ` · ${escapeHtml(v.modelo)}` : ''}</div>
                            ${(v.local_inicio || v.local_final) ? `<div class="motorista-trajeto"><span>Início: ${escapeHtml(v.local_inicio || '—')}</span><span>Final: ${escapeHtml(v.local_final || '—')}</span></div>` : ''}
                        </div>
                    </div>`).join('');
                card = `<article class="motorista-card motorista-card-turno">
                    <button type="button" class="motorista-card-cabecalho" aria-expanded="false">
                        <div class="motorista-card-hora">${primeira} – ${ultima}</div>
                        <div>
                            <div class="motorista-linha">${numerosLinha.length ? `Linhas ${escapeHtml(numerosLinha.join(', '))}` : 'Linha não informada'}</div>
                            <div class="motorista-detalhe">${codigo ? `Escala ${escapeHtml(codigo)} · ` : ''}${viagens.length} ${viagens.length === 1 ? 'viagem' : 'viagens'}</div>
                            ${(jornadaIni || jornadaFim) ? `<div class="motorista-jornada">Jornada da escala: ${jornadaIni || '--:--'} às ${jornadaFim || '--:--'}</div>` : ''}
                        </div>
                        <span class="motorista-chevron" aria-hidden="true"></span>
                    </button>
                    <div class="motorista-viagens" hidden>${detalhes}</div>
                </article>`;
            }
            return `<section class="motorista-dia"><h2>${escapeHtml(formatDay(date))}</h2>${card}</section>`;
        }).join('');
    }

    async function loadSchedule(event) {
        if (event) event.preventDefault();
        esconderMensagem();

        if (!startInput.value || !endInput.value || endInput.value < startInput.value) {
            mostrarMensagem('Informe um período válido.', 'warning');
            return;
        }

        list.innerHTML = '<div class="text-center text-muted py-5">Carregando escala...</div>';
        summary.textContent = '';

        const { data, error } = await window.supabaseClient.rpc('escalas_motorista_por_cpf', {
            p_cpf: cpfConsulta,
            p_data_inicio: startInput.value,
            p_data_fim: endInput.value
        });

        if (error) {
            list.innerHTML = '';
            const msg = error.message || '';
            mostrarMensagem(/CPF/i.test(msg)
                ? 'CPF não encontrado. Confira o número digitado ou procure o setor de TI.'
                : 'Não foi possível carregar a escala. Tente novamente.', 'danger');
            return;
        }

        const nome = (data && data.length) ? data[0].funcionario_nome : '';
        if (nome) nomeMotorista.textContent = nome;
        renderSchedule(data || []);
    }

    accessForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        esconderMensagem();

        const cpf = apenasDigitos(cpfInput.value);
        if (cpf.length !== 11) {
            mostrarMensagem('Informe um CPF com 11 dígitos.', 'warning');
            return;
        }

        cpfConsulta = cpf;
        areaEscala.classList.remove('d-none');
        btnNovaConsulta.classList.remove('d-none');
        accessForm.classList.add('d-none');
        await loadSchedule();
    });

    document.getElementById('formFiltroMotorista').addEventListener('submit', loadSchedule);

    list.addEventListener('click', (event) => {
        const cabecalho = event.target.closest('.motorista-card-cabecalho');
        if (!cabecalho) return;
        const expandido = cabecalho.getAttribute('aria-expanded') === 'true';
        cabecalho.setAttribute('aria-expanded', String(!expandido));
        const viagens = cabecalho.parentElement.querySelector('.motorista-viagens');
        if (viagens) viagens.hidden = expandido;
        cabecalho.parentElement.classList.toggle('motorista-card-aberto', !expandido);
    });
});
