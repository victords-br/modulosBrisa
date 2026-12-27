// Inicializa a conexão
function inicializarSupabase() {
    const SUPABASE_URL = 'https://tbhpyhzbegahcxwfjjev.supabase.co';
    const SUPABASE_ANON_KEY = 'sb_publishable_Imlo2eJULp-_qEtMFj4PbQ_L_nV5K1k';

    if (typeof supabase !== 'undefined' && supabase.createClient) {
        window.supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
            auth: {
                persistSession: true,
                autoRefreshToken: true,
                storage: window.sessionStorage
            }
        });
        console.log('Supabase conectado com sucesso!');
    } else {
        console.error('Erro: SDK do Supabase não carregou. Verifique a tag <script> no HTML.');
    }
}

window.logout = async function() {
    if (window.supabaseClient && window.supabaseClient.auth) {
        try {
            await window.supabaseClient.auth.signOut();
        } catch (error) {
            console.warn('Falha ao encerrar sessão no Supabase:', error);
        }
    }

    try {
        localStorage.clear();
        sessionStorage.clear();
    } catch (error) {
        console.warn('Não foi possível limpar storage local:', error);
    }

    window.location.href = 'index.html';
};

// Executa imediatamente
inicializarSupabase();

// Encerra a sessao apos 30 minutos sem interacao do usuario.
const INATIVIDADE_MINUTOS = 30;
let temporizadorInatividade = null;

function reiniciarTemporizadorInatividade() {
    if (temporizadorInatividade) clearTimeout(temporizadorInatividade);
    temporizadorInatividade = setTimeout(async () => {
        if (!window.supabaseClient || !window.supabaseClient.auth) return;
        const { data: { session } } = await window.supabaseClient.auth.getSession();
        if (session) {
            window.alert('Sua sessão foi encerrada por inatividade. Faça login novamente.');
            window.logout();
        }
    }, INATIVIDADE_MINUTOS * 60 * 1000);
}

function ativarControleInatividade() {
    if (window.location.pathname.includes('login.html')) return;
    ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart', 'click'].forEach(evento =>
        window.addEventListener(evento, reiniciarTemporizadorInatividade, { passive: true })
    );
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) reiniciarTemporizadorInatividade();
    });
    reiniciarTemporizadorInatividade();
}

window.addEventListener('load', ativarControleInatividade);