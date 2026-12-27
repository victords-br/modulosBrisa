// Painel central de Substituições: apenas lista/consulta todas as substituições por data.
// O cadastro continua no painel "Gerenciar folgas e substituições" de cada escala.

document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.supabaseClient === 'undefined') {
        console.error('Erro critico: supabaseClient nao foi inicializado.');
        return;
    }

    const context = await window.requireModuleAccess('substituicoes');
    if (!context) return;

    const infoUsuario = document.getElementById('infoUsuario');
    if (infoUsuario) {
        infoUsuario.textContent = `${context.profile?.nome || context.session.user.email} - ${context.sector}`;
    }

    const elMensagem = document.getElementById('mensagemSubstituicoes');
    const corpo = document.getElementById('corpoSubstituicoes');
    const elVazio = document.getElementById('vazioSubstituicoes');
    const filtroCodigo = document.getElementById('filtroCodigoSubst');
    const filtroDe = document.getElementById('filtroDeSubst');
    const filtroAte = document.getElementById('filtroAteSubst');
    const filtroSubstituto = document.getElementById('filtroSubstitutoSubst');

    let escalas = [];
    let funcionarios = [];
    let substituicoes = [];

    const escapar = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const dataBr = (iso) => iso ? iso.split('-').reverse().join('/') : '—';

    function mostrarMensagem(texto, tipo = 'danger') {
        if (!elMensagem) return;
        elMensagem.className = `alert alert-${tipo}`;
        elMensagem.textContent = texto;
        elMensagem.classList.remove('d-none');
    }

    async function carregarBase() {
        const [resEscalas, resFuncionarios, resSubstituicoes] = await Promise.all([
            window.supabaseClient.from('escalas_operacionais').select('id, codigo, local_base, motorista_titular_id').order('codigo'),
            window.supabaseClient.from('funcionarios').select('id, nome, matricula'),
            window.supabaseClient.from('substituicoes_escalas')
                .select('id, escala_operacional_id, data_substituicao, motorista_substituto_id, observacao')
                .order('data_substituicao', { ascending: false })
        ]);

        const erro = resEscalas.error || resFuncionarios.error || resSubstituicoes.error;
        if (erro) {
            mostrarMensagem('Não foi possível carregar as substituições: ' + erro.message +
                ' (confirme se as migrações de escalas foram aplicadas).');
            return;
        }

        escalas = resEscalas.data || [];
        funcionarios = resFuncionarios.data || [];
        substituicoes = resSubstituicoes.data || [];

        const opcoes = funcionarios
            .slice()
            .sort((a, b) => a.nome.localeCompare(b.nome))
            .map(f => `<option value="${f.id}">${escapar(f.nome)}</option>`).join('');
        if (filtroSubstituto) filtroSubstituto.innerHTML = '<option value="">Todos</option>' + opcoes;

        renderizar();
    }

    function renderizar() {
        const escalaPorId = new Map(escalas.map(e => [e.id, e]));
        const funcPorId = new Map(funcionarios.map(f => [f.id, f]));

        const codigoFiltro = filtroCodigo.value.trim().toLocaleUpperCase('pt-BR');
        const de = filtroDe.value;
        const ate = filtroAte.value;
        const subFiltro = filtroSubstituto.value;

        const lista = substituicoes.filter(s => {
            const escala = escalaPorId.get(s.escala_operacional_id);
            if (codigoFiltro && !(escala?.codigo || '').toLocaleUpperCase('pt-BR').includes(codigoFiltro)) return false;
            if (de && s.data_substituicao < de) return false;
            if (ate && s.data_substituicao > ate) return false;
            if (subFiltro && s.motorista_substituto_id !== subFiltro) return false;
            return true;
        });

        corpo.innerHTML = '';
        if (!lista.length) {
            elVazio.hidden = false;
            return;
        }
        elVazio.hidden = true;

        lista.forEach(s => {
            const escala = escalaPorId.get(s.escala_operacional_id);
            const titular = funcPorId.get(escala?.motorista_titular_id);
            const substituto = funcPorId.get(s.motorista_substituto_id);
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${dataBr(s.data_substituicao)}</td>
                <td>${escapar(escala?.codigo || '—')}</td>
                <td>${escapar(escala?.local_base || '—')}</td>
                <td>${escapar(titular?.nome || '—')}</td>
                <td>${escapar(substituto?.nome || '—')}</td>
                <td>${escapar(substituto?.matricula || '—')}</td>
                <td>${escapar(s.observacao || '')}</td>`;
            corpo.appendChild(tr);
        });
    }

    document.getElementById('btnFiltrarSubst')?.addEventListener('click', renderizar);
    [filtroCodigo, de, ate].forEach(el => el?.addEventListener('change', renderizar));

    await carregarBase();
});
