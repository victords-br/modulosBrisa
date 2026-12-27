// Painel de Afastamentos: atestado, suspensao, afastamento e desativacao.
// Enquanto afastado/inativo, o funcionario nao entra na escala (vaga em branco),
// inclusive quando a escala for replicada.

document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.supabaseClient === 'undefined') {
        console.error('Erro critico: supabaseClient nao foi inicializado.');
        return;
    }

    const context = await window.requireModuleAccess('afastamentos');
    if (!context) return;

    const infoUsuario = document.getElementById('infoUsuario');
    if (infoUsuario) {
        infoUsuario.textContent = `${context.profile?.nome || context.session.user.email} - ${context.sector}`;
    }

    const elMensagem = document.getElementById('mensagemAfastamentos');
    const corpo = document.getElementById('corpoAfastamentos');
    const elVazio = document.getElementById('vazioAfastamentos');
    const elFiltroTipo = document.getElementById('filtroTipoAfast');
    const elFiltroStatus = document.getElementById('filtroStatusAfast');
    const elFiltroFunc = document.getElementById('filtroFuncAfast');

    const modalEl = document.getElementById('modalAfastamento');
    const modal = modalEl ? new bootstrap.Modal(modalEl) : null;
    const form = document.getElementById('formAfastamento');
    const elTitulo = document.getElementById('tituloModalAfast');
    const elId = document.getElementById('afastId');
    const elFunc = document.getElementById('afastFuncionario');
    const elTipo = document.getElementById('afastTipo');
    const elInicio = document.getElementById('afastInicio');
    const elFim = document.getElementById('afastFim');
    const elObs = document.getElementById('afastObservacao');
    const elSubstituto = document.getElementById('afastSubstituto');

    const TIPOS = { ATESTADO: 'Atestado médico', SUSPENSAO: 'Suspensão', AFASTAMENTO: 'Afastamento', DESATIVACAO: 'Desativação' };

    let funcionarios = [];
    let afastamentos = [];

    const dataHoje = () => new Date().toISOString().slice(0, 10);
    const escapar = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const dataBr = (iso) => iso ? iso.split('-').reverse().join('/') : '—';

    function mostrarMensagem(texto, tipo = 'success') {
        if (!elMensagem) return;
        elMensagem.className = `alert alert-${tipo}`;
        elMensagem.textContent = texto;
        elMensagem.classList.remove('d-none');
        setTimeout(() => elMensagem.classList.add('d-none'), 5000);
    }

    async function carregarFuncionarios() {
        const { data, error } = await window.supabaseClient
            .from('funcionarios')
            .select('id, nome, matricula, ativo')
            .order('nome');
        if (error) {
            mostrarMensagem('Erro ao carregar funcionários: ' + error.message, 'danger');
            return;
        }
        funcionarios = data || [];
        const opcoes = funcionarios.map(f => `<option value="${f.id}">${escapar(f.nome)}${f.ativo === false ? ' (inativo)' : ''}</option>`).join('');
        if (elFiltroFunc) elFiltroFunc.innerHTML = '<option value="">Todos</option>' + opcoes;
        if (elFunc) elFunc.innerHTML = '<option value="">Selecione...</option>' + opcoes;
        if (elSubstituto) elSubstituto.innerHTML = '<option value="">Sem substituto (deixa em branco)</option>' + opcoes;
    }

    function statusDo(a) {
        if (a.data_fim && a.data_fim < dataHoje()) return 'encerrado';
        return 'vigente';
    }

    async function carregarAfastamentos() {
        const { data, error } = await window.supabaseClient
            .from('afastamentos_funcionarios')
            .select('id, funcionario_id, substituto_id, tipo, data_inicio, data_fim, observacao, funcionarios!afastamentos_funcionarios_funcionario_id_fkey(nome, matricula)')
            .order('data_inicio', { ascending: false });
        if (error) {
            corpo.innerHTML = `<tr><td colspan="8" class="text-danger p-3">Não foi possível carregar. Confirme se afastamentos_funcionarios.sql foi aplicado: ${escapar(error.message)}</td></tr>`;
            return;
        }
        afastamentos = data || [];
        renderizar();
    }

    function renderizar() {
        const tipoFiltro = elFiltroTipo.value;
        const statusFiltro = elFiltroStatus.value;
        const funcFiltro = elFiltroFunc.value;

        const lista = afastamentos.filter(a => {
            if (tipoFiltro && a.tipo !== tipoFiltro) return false;
            if (funcFiltro && a.funcionario_id !== funcFiltro) return false;
            const st = statusDo(a);
            if (statusFiltro === 'ativos' && st !== 'vigente') return false;
            if (statusFiltro === 'encerrados' && st !== 'encerrado') return false;
            return true;
        });

        corpo.innerHTML = '';
        if (!lista.length) {
            elVazio.hidden = false;
            return;
        }
        elVazio.hidden = true;

        lista.forEach(a => {
            const st = statusDo(a);
            const badge = st === 'vigente'
                ? '<span class="badge text-bg-warning">Vigente</span>'
                : '<span class="badge text-bg-secondary">Encerrado</span>';
            const fim = a.data_fim ? dataBr(a.data_fim) : 'em aberto';
            const substitutoNome = a.substituto_id ? (funcionarios.find(f => f.id === a.substituto_id)?.nome || '—') : '—';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${escapar(a.funcionarios?.nome || '—')}</td>
                <td>${escapar(a.funcionarios?.matricula || '—')}</td>
                <td>${TIPOS[a.tipo] || a.tipo}</td>
                <td>${dataBr(a.data_inicio)}</td>
                <td>${fim}</td>
                <td>${badge}</td>
                <td>${escapar(substitutoNome)}</td>
                <td>${escapar(a.observacao || '')}</td>
                <td class="text-nowrap">
                    <div class="d-inline-flex gap-1 flex-nowrap">
                        <button class="btn btn-sm btn-outline-primary" data-editar="${a.id}">Editar</button>
                        ${st === 'vigente' ? `<button class="btn btn-sm btn-outline-danger" data-encerrar="${a.id}">Encerrar</button>` : ''}
                    </div>
                </td>`;
            corpo.appendChild(tr);
        });
    }

    function abrirNovo() {
        form.reset();
        elId.value = '';
        elInicio.value = dataHoje();
        elTitulo.textContent = 'Novo afastamento';
        modal?.show();
    }

    document.getElementById('btnNovoAfastamento')?.addEventListener('click', abrirNovo);

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const registro = {
            funcionario_id: elFunc.value,
            tipo: elTipo.value,
            data_inicio: elInicio.value,
            data_fim: elFim.value || null,
            substituto_id: elSubstituto?.value || null,
            observacao: elObs.value || null
        };
        if (!registro.funcionario_id || !registro.data_inicio) return;
        const id = elId.value;
        let afastamentoId = id;
        let error = null;
        if (id) {
            const res = await window.supabaseClient.from('afastamentos_funcionarios').update(registro).eq('id', id);
            error = res.error;
        } else {
            const res = await window.supabaseClient.from('afastamentos_funcionarios').insert({ ...registro, created_by: context.session.user.id }).select('id').single();
            error = res.error;
            afastamentoId = res.data?.id;
        }
        if (error) {
            mostrarMensagem('Não foi possível salvar o afastamento: ' + error.message, 'danger');
            return;
        }
        modal?.hide();
        let msg = 'Afastamento salvo com sucesso.';
        if (afastamentoId && registro.substituto_id) {
            const { data: resultado, error: erroSubst } = await window.supabaseClient.rpc('aplicar_substituto_afastamento', { p_afastamento_id: afastamentoId });
            if (erroSubst) {
                msg = 'Afastamento salvo, mas falhou ao gerar substituições: ' + erroSubst.message;
            } else if (resultado && resultado.gerou) {
                const pulados = Array.isArray(resultado.pulados) ? resultado.pulados : [];
                msg = `Afastamento salvo. Substituições geradas: ${resultado.criados}.`;
                if (pulados.length) {
                    msg += ` Dias não cobertos (substituto indisponível): ${pulados.join(', ')}.`;
                } else if ((resultado.criados || 0) === 0) {
                    msg += ' Nenhum dia coberto (verifique vigência e escalas onde o afastado é titular).';
                }
            } else if (resultado && resultado.motivo === 'sem-data-fim') {
                msg = 'Afastamento salvo. Para gerar as substituições automaticamente, informe a data de Fim.';
            }
        }
        mostrarMensagem(msg);
        await carregarAfastamentos();
    });

    corpo?.addEventListener('click', async (e) => {
        const editar = e.target.closest('[data-editar]');
        if (editar) {
            const a = afastamentos.find(x => x.id === editar.dataset.editar);
            if (!a) return;
            elId.value = a.id;
            elFunc.value = a.funcionario_id;
            elTipo.value = a.tipo;
            elInicio.value = a.data_inicio;
            elFim.value = a.data_fim || '';
            if (elSubstituto) elSubstituto.value = a.substituto_id || '';
            elObs.value = a.observacao || '';
            elTitulo.textContent = 'Editar afastamento';
            modal?.show();
            return;
        }
        const encerrar = e.target.closest('[data-encerrar]');
        if (encerrar) {
            if (!window.confirm('Encerrar este afastamento hoje? O funcionário volta a poder ser escalado a partir de amanhã.')) return;
            const { error } = await window.supabaseClient
                .from('afastamentos_funcionarios')
                .update({ data_fim: dataHoje() })
                .eq('id', encerrar.dataset.encerrar);
            if (error) {
                mostrarMensagem('Não foi possível encerrar: ' + error.message, 'danger');
                return;
            }
            mostrarMensagem('Afastamento encerrado.');
            await carregarAfastamentos();
        }
    });

    document.getElementById('btnFiltrarAfast')?.addEventListener('click', renderizar);

    await carregarFuncionarios();
    await carregarAfastamentos();
});
