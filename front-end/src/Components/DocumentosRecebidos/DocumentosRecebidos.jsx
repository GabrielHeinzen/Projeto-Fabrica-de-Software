import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../Toast/ToastProvider';
import logoIcon from '../../assets/IconeContabilidade.jpeg';
import './DocumentosRecebidos.css';

const getApiBaseUrl = () => {
    const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
    return baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
};

// Fixa horário em 12h para evitar que diferenças de fuso movam a data um dia para trás
const formatarData = (dataStr) => {
    if (!dataStr) return '—';
    const data = new Date(`${dataStr.slice(0, 10)}T12:00:00`);
    return data.toLocaleDateString('pt-BR');
};

function opcoesDosFiltros(documentos) {
    const empresas = new Map();
    const meses = new Set();
    for (const doc of documentos) {
        empresas.set(doc.chaveEmpresa, doc.rotuloEmpresa);
        if (doc.mes) meses.add(doc.mes);
    }
    return {
        empresas: [...empresas].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR', { numeric: true })),
        meses: [...meses].sort().reverse(),
    };
}

function filtrarDocumentos(documentos, empresa, mes) {
    return documentos.filter(doc =>
        (!empresa || doc.chaveEmpresa === empresa) && (!mes || doc.mes === mes)
    );
}

function DocumentosRecebidos({ userName = 'Usuario', onLogout, onNavigate }) {
    const { showToast } = useToast();
    const [documentos, setDocumentos] = useState([]);
    const [empresa, setEmpresa] = useState('');
    const [mes, setMes] = useState('');
    const [carregando, setCarregando] = useState(true);
    const [falha, setFalha] = useState(false);
    const opcoes = useMemo(() => opcoesDosFiltros(documentos), [documentos]);
    const filtrados = filtrarDocumentos(documentos, empresa, mes);

    const dialogo = useRef(null);
    const [alvo, setAlvo] = useState(null);
    const [movendo, setMovendo] = useState(false);

    const atualizarEstado = (id, estado) => {
        setDocumentos(lista => lista.map(doc => doc.id === id ? { ...doc, estado } : doc));
    };

    const excluir = async () => {
        if (!alvo || movendo) return;
        setMovendo(true);
        try {
            const token = JSON.parse(localStorage.getItem('authUser') || '{}')?.token;
            const resposta = await fetch(`${getApiBaseUrl()}/documentos-recebidos/${alvo.id}/lixeira`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ confirmar: true }),
            });
            const dados = await resposta.json().catch(() => ({}));
            if (resposta.ok && dados.estado === 'LIXEIRA') {
                atualizarEstado(alvo.id, dados.estado);
                showToast(dados.mensagem, dados.aviso ? 'info' : 'success');
            } else {
                showToast(dados.mensagem || 'Não foi possível confirmar a exclusão.', 'error');
            }
        } catch {
            showToast('Conexão interrompida. Confira o Drive antes de tentar novamente.', 'error');
        } finally {
            dialogo.current?.close();
            setMovendo(false);
        }
    };

    const visualizar = async (id) => {
        const aba = window.open('about:blank', '_blank');
        if (!aba) return showToast('Permita abrir uma nova aba para visualizar o arquivo.', 'error');
        aba.opener = null;
        try {
            const token = JSON.parse(localStorage.getItem('authUser') || '{}')?.token;
            const resposta = await fetch(`${getApiBaseUrl()}/documentos-recebidos/${id}/arquivo`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            if (resposta.status === 410 || resposta.status === 404) {
                const { estado } = await resposta.json().catch(() => ({}));
                if (estado === 'LIXEIRA' || estado === 'INDISPONIVEL') {
                    aba.close();
                    atualizarEstado(id, estado);
                    showToast(estado === 'LIXEIRA'
                        ? 'Arquivo na lixeira do Drive. Restaure-o no Drive e tente novamente.'
                        : 'Arquivo não localizado ou sem acesso. Confira a conta e as permissões do Drive.', 'error');
                    return;
                }
            }
            const tipo = resposta.headers.get('content-type')?.split(';')[0];
            if (!resposta.ok || !['application/pdf', 'image/jpeg'].includes(tipo)) {
                throw new Error();
            }
            const url = URL.createObjectURL(await resposta.blob());
            aba.location.replace(url);
            atualizarEstado(id, 'RECEBIDO');
            setTimeout(() => URL.revokeObjectURL(url), 120000);
        } catch {
            aba.close();
            showToast('Arquivo indisponível ou acesso negado.', 'error');
        }
    };

    // useCallback estabiliza a referência da função para o useEffect não entrar em loop
    const carregarDocumentos = useCallback(async () => {
        setFalha(false);
        setCarregando(true);
        try {
            const token = JSON.parse(localStorage.getItem('authUser') || '{}')?.token;
            if (!token) throw new Error('Sessão expirada');
            const apiBaseUrl = getApiBaseUrl();
            const resposta = await fetch(`${apiBaseUrl}/documentos-recebidos`, {
                headers: { Authorization: `Bearer ${token}` }
            });

            const dados = await resposta.json().catch(() => []);
            if (!resposta.ok) { setFalha(true); setDocumentos([]); showToast(dados.mensagem || 'Erro ao buscar documentos.', 'error'); return; }

             // Normaliza os campos retornados pela API para o padrão do componente
            const documentosFormatados = Array.isArray(dados) ? dados.map((doc) => ({
                id: doc.id_envio,
                chaveEmpresa: String(doc.id_cliente ?? doc.razao_social),
                rotuloEmpresa: doc.id_cliente == null ? doc.razao_social : `${doc.razao_social} (${doc.id_cliente})`,
                mes: doc.mes_referencia?.slice(0, 7),
                documento: doc.documento,
                arquivo: doc.nome_arquivo,
                noDrive: Number(doc.no_drive) === 1,
                competencia: doc.mes_referencia?.slice(0, 7).split('-').reverse().join('/'),
                estado: doc.estado || 'RECEBIDO',
                data: doc.data_envio

            })) : [];

            setDocumentos(documentosFormatados);
        } catch (erro) {
            setFalha(true);
            console.error('Erro ao conectar para buscar documentos:', erro);
        } finally {
            setCarregando(false);
        }
    }, [showToast]);

    useEffect(() => { carregarDocumentos(); }, [carregarDocumentos]);

    return (

        <div className="empresa-page">
            {/* Sidebar de navegação */}
            <aside className="empresa-sidebar">
               {/* ... estrutura idêntica aos demais componentes ... */}
                <div className="empresa-brand">
                    <div className="empresa-logo">
                        <img src={logoIcon} alt="C2R Contabilidade" />
                    </div>
                    <div>
                        <strong>C2R Contabilidade</strong>
                        <span>Portal Contábil</span>
                    </div>
                </div>

                <nav className="empresa-nav">
                    <button type="button" className="empresa-nav-item is-active" onClick={() => onNavigate && onNavigate('dashboard')}>Dashboard</button>
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('empresas')}>Minhas Empresas</button>
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('usuarios')}>Usuários</button>
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('documentos')}>Documentos</button>
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('anexo')}>Anexo de Documentos</button>
                    <button type="button" className="empresa-nav-item is-active" onClick={() => onNavigate && onNavigate('recebidos')}>Documentos Recebidos
                    </button>
                </nav>
            </aside>

            <div className="empresa-content">
                <header className="empresa-topbar">
                    <div className="empresa-breadcrumb"></div>
                    <div className="empresa-user">
                        <span className="empresa-user-name">{userName}</span>
                        {onLogout && (
                            <button type="button" className="empresa-logout" onClick={onLogout}>Sair</button>
                        )}
                    </div>
                </header>

                <section className="empresa-hero">
                    <div>
                        <span className="empresa-kicker">Gestão de documentos</span>
                        <h1>Documentos recebidos</h1>
                        <p>Visualize todos os arquivos enviados pelas empresas.</p>
                    </div>

                    <div className="empresa-hero-badge">
                        <span>Total de documentos</span>
                        <strong>{documentos.length}</strong>
                    </div>
                </section>

                <div className="empresa-grid">
                    <section className="empresa-card">
                        <div className="empresa-card-header">
                            <h2>Documentos Recebidos</h2>
                            <span className="empresa-badge" aria-live="polite">
                                {filtrados.length} {filtrados.length === 1 ? 'registro' : 'registros'}
                            </span>
                        </div>

                        <div className="recebidos-filtros">
                            <label>Competência
                                <select value={mes} onChange={e => setMes(e.target.value)}>
                                    <option value="">Todas as competências</option>
                                    {opcoes.meses.map(valor => (
                                        <option key={valor} value={valor}>{valor.split('-').reverse().join('/')}</option>
                                    ))}
                                </select>
                            </label>
                            <label>Empresa
                                <select value={empresa} onChange={e => setEmpresa(e.target.value)}>
                                    <option value="">Todas as empresas</option>
                                    {opcoes.empresas.map(([id, nome]) => (
                                        <option key={id} value={id}>{nome}</option>
                                    ))}
                                </select>
                            </label>
                            <button type="button" disabled={!mes && !empresa}
                                onClick={() => { setMes(''); setEmpresa(''); }}>
                                Limpar filtros
                            </button>
                        </div>
                        {carregando ? <p role="status">Carregando documentos…</p>
                            : falha ? <p role="alert">Não foi possível carregar os documentos.</p>
                            : !filtrados.length && (
                                <p role="status">{documentos.length
                                    ? 'Nenhum documento encontrado para os filtros selecionados.'
                                    : 'Ainda não há documentos recebidos.'}</p>
                            )}
                        <ul className="empresa-doc-list">
                            {filtrados.map((doc) => (
                                <li key={doc.id}>
                                    <div>
                                        <strong>{doc.documento}</strong>

                                        <span>Empresa: {doc.rotuloEmpresa}</span>

                                        <span>Arquivo: {doc.arquivo}</span>
                                        {doc.competencia && <span>Competência: {doc.competencia}</span>}

                                        <span>Enviado em: {formatarData(doc.data)}</span>
                                    </div>

                                    <div className="empresa-doc-actions recebidos-acoes">
                                        <span className="empresa-status">
                                            {doc.estado === 'LIXEIRA' ? 'Na lixeira do Drive'
                                                : doc.estado === 'INDISPONIVEL' ? 'Indisponível' : 'Recebido'}
                                        </span>

                                        <button type="button" onClick={() => visualizar(doc.id)}
                                            className="empresa-primary"
                                        >
                                            {doc.estado === 'RECEBIDO' ? 'Visualizar' : 'Verificar novamente'}
                                        </button>
                                        {doc.noDrive && doc.estado === 'RECEBIDO' && (
                                            <button type="button" className="recebidos-excluir"
                                                onClick={() => {
                                                    setAlvo(doc);
                                                    dialogo.current.showModal();
                                                }}>
                                                Excluir
                                            </button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                        <dialog ref={dialogo} className="recebidos-confirmacao"
                            aria-labelledby="titulo-lixeira" onClose={() => setAlvo(null)}
                            onCancel={e => { if (movendo) e.preventDefault(); }}>
                            <h2 id="titulo-lixeira">Mover anexo para a lixeira?</h2>
                            <p><strong>{alvo?.documento} · {alvo?.competencia}</strong><br />
                                {alvo?.rotuloEmpresa}<br />{alvo?.arquivo}</p>
                            <p>O arquivo irá para a lixeira do Google Drive. Se for o último envio válido,
                                a obrigação voltará a ficar pendente. A restauração é feita pelo Drive.</p>
                            <div>
                                <button type="button" disabled={movendo}
                                    onClick={() => dialogo.current.close()}>Cancelar</button>
                                <button type="button" disabled={movendo} onClick={excluir}>
                                    {movendo ? 'Movendo…' : 'Mover para a lixeira'}
                                </button>
                            </div>
                        </dialog>
                    </section>
                </div>
            </div>
        </div>
    );
}

export default DocumentosRecebidos;