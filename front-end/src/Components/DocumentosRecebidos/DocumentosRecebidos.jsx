import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FiEye, FiRefreshCw, FiTrash2, FiClock, FiX } from 'react-icons/fi';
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

const situacoes = {
    RECEBIDO: 'Recebido',
    LIXEIRA: 'Na lixeira',
    INDISPONIVEL: 'Indisponível',
    SEM_ANEXO: 'Sem anexo',
};

function filtrarDocumentos(documentos, empresa, mes, situacao) {
    return documentos.filter(doc =>
        (!empresa || doc.chaveEmpresa === empresa) && (!mes || doc.mes === mes) &&
        (!situacao || doc.estado === situacao)
    );
}

const titulos = {
    ENVIO: 'Documento enviado',
    REENVIO: 'Documento reenviado',
    SEM_ANEXO: 'Registro sem anexo',
    EXCLUSAO: 'Movido para a lixeira',
    LIXEIRA: 'Arquivo na lixeira',
    RESTAURADO: 'Arquivo restaurado',
};

function Movimento({ item }) {
    const externo = ['LIXEIRA', 'RESTAURADO'].includes(item.evento);
    const data = item.data?.includes('T')
        ? new Date(item.data).toLocaleString('pt-BR', {
            dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
        })
        : formatarData(item.data);
    return (
        <li data-evento={item.evento}>
            <strong>{titulos[item.evento]}</strong>
            <p>{externo ? 'Google Drive' : item.autor || 'Responsável não registrado'}
                {' · '}{externo && 'Detectado em '}<time dateTime={item.data || undefined}>{data}</time>
            </p>
            {(item.arquivo || item.anterior || item.evento === 'REENVIO') && (
                <details>
                    <summary>Detalhes</summary>
                    {item.anterior && <p>Anterior · {item.anterior}</p>}
                    {item.arquivo && <p>{item.evento === 'REENVIO' ? 'Novo' : 'Arquivo'} · {item.arquivo}</p>}
                    {item.evento === 'REENVIO' && <p>{item.confirmado
                        ? 'Anexo anterior encaminhado à lixeira.'
                        : 'A ida do anexo anterior para a lixeira não foi confirmada.'}</p>}
                </details>
            )}
        </li>
    );
}

function Historico({ doc, fechar }) {
    const modal = useRef(null);
    const [itens, setItens] = useState(null);
    const [erro, setErro] = useState('');
    const [tentativa, setTentativa] = useState(0);

    useEffect(() => {
        const janela = modal.current;
        janela.showModal();
        return () => janela.close();
    }, []);

    useEffect(() => {
        const controle = new AbortController();
        async function consultar() {
            try {
                const token = JSON.parse(localStorage.getItem('authUser') || '{}')?.token;
                const resposta = await fetch(getApiBaseUrl() + '/documentos-recebidos/' + doc.id + '/historico', {
                    headers: { Authorization: 'Bearer ' + token },
                    signal: controle.signal,
                });
                const dados = await resposta.json();
                if (!resposta.ok || !Array.isArray(dados)) throw new Error();
                if (!controle.signal.aborted) setItens(dados);
            } catch {
                if (!controle.signal.aborted) setErro('Não foi possível carregar o histórico.');
            }
        }
        consultar();
        return () => controle.abort();
    }, [doc.id, tentativa]);

    return (
        <dialog ref={modal} className="recebidos-historico" aria-labelledby="titulo-historico"
            onCancel={e => { e.preventDefault(); fechar(); }}>
            <header>
                <h2 id="titulo-historico">Histórico de movimentações</h2>
                <button type="button" aria-label="Fechar histórico" onClick={fechar}><FiX aria-hidden="true" /></button>
            </header>
            <p>{[doc.documento, doc.rotuloEmpresa, doc.competencia].filter(Boolean).join(' · ')}</p>
            {erro ? <div role="alert">{erro} <button type="button"
                onClick={() => { setErro(''); setTentativa(n => n + 1); }}>Tentar novamente</button></div>
                : !itens ? <p role="status">Carregando histórico…</p>
                : !itens.length ? <p role="status">Nenhuma movimentação registrada.</p>
                : <ol>{itens.map((item, i) => <Movimento key={i} item={item} />)}</ol>}
        </dialog>
    );
}

function DocumentosRecebidos({ admin, userName = 'Usuario', onLogout, onNavigate }) {
    const { showToast } = useToast();
    const [documentos, setDocumentos] = useState([]);
    const [empresa, setEmpresa] = useState('');
    const [mes, setMes] = useState('');
    const [situacao, setSituacao] = useState('');
    const [carregando, setCarregando] = useState(true);
    const [falha, setFalha] = useState(false);
    const opcoes = useMemo(() => opcoesDosFiltros(documentos), [documentos]);
    const filtrados = filtrarDocumentos(documentos, empresa, mes, situacao);

    const [historico, setHistorico] = useState(null);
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
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('dashboard')}>Dashboard</button>
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('empresas')}>Minhas Empresas</button>
                    {admin && (<button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('usuarios')}>Usuários</button>)}
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('documentos')}>Documentos</button>
                    <button type="button" className="empresa-nav-item" onClick={() => onNavigate && onNavigate('anexo')}>Anexo de Documentos</button>
                    <button type="button" className="empresa-nav-item is-active" onClick={() => onNavigate && onNavigate('recebidos')}>Documentos Recebidos
                    </button>
                </nav>
            </aside>

            <div className="empresa-content recebidos-pagina">
                <header className="empresa-topbar">
                    <div className="empresa-breadcrumb"></div>
                    <div className="empresa-user">
                        <button type="button" className="empresa-user-name meu-perfil-abrir" title="Meu perfil"
              onClick={() => onNavigate?.('perfil')}>{userName}</button>
                        {onLogout && (
                            <button type="button" className="empresa-logout" onClick={onLogout}>Sair</button>
                        )}
                    </div>
                </header>

                <section className="empresa-hero">
                    <div>
                        <span className="empresa-kicker">Gestão de documentos</span>
                        <h1>Documentos recebidos</h1>
                        <p>Consulte os envios por empresa, competência e situação.</p>
                    </div>

                    <div className="empresa-hero-badge">
                        <span>Total de documentos</span>
                        <strong>{documentos.length}</strong>
                    </div>
                </section>

                <section className="empresa-card recebidos-card" aria-label="Consulta de documentos">
                    <div className="empresa-card-header">
                        <h2>Filtros</h2>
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
                        <label>Situação
                            <select value={situacao} onChange={e => setSituacao(e.target.value)}>
                                <option value="">Todas as situações</option>
                                <option value="RECEBIDO">Recebidos</option>
                                <option value="LIXEIRA">Na lixeira</option>
                                <option value="INDISPONIVEL">Indisponíveis</option>
                                <option value="SEM_ANEXO">Sem anexo</option>
                            </select>
                        </label>
                        <button type="button" disabled={!mes && !empresa && !situacao}
                            onClick={() => { setMes(''); setEmpresa(''); setSituacao(''); }}>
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
                    {!carregando && !falha && filtrados.length > 0 && (
                        <table className="recebidos-tabela" aria-label="Documentos recebidos">
                            <thead>
                                <tr>
                                    <th scope="col">Obrigação</th>
                                    <th scope="col">Empresa</th>
                                    <th scope="col">Competência</th>
                                    <th scope="col">Enviado em</th>
                                    <th scope="col">Situação</th>
                                    <th scope="col">Ações</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filtrados.map(doc => {
                                    const recebido = doc.estado === 'RECEBIDO';
                                    const acao = recebido ? 'Visualizar' : 'Verificar novamente';
                                    const contexto = [doc.documento, doc.rotuloEmpresa, doc.competencia].join(' · ');
                                    return (
                                        <tr key={doc.id}>
                                            <th scope="row">
                                                {doc.documento}
                                                {doc.arquivo && <span className="recebidos-arquivo" title={doc.arquivo}>{doc.arquivo}</span>}
                                            </th>
                                            <td>{doc.rotuloEmpresa}</td>
                                            <td data-label="Competência">{doc.competencia || '—'}</td>
                                            <td data-label="Enviado em">{formatarData(doc.data)}</td>
                                            <td><span className="recebidos-estado" data-estado={doc.estado}>
                                                {situacoes[doc.estado] || 'Indisponível'}
                                            </span></td>
                                            <td>
                                                <div className="recebidos-acoes">
                                                    {doc.estado !== 'SEM_ANEXO' && (
                                                        <button type="button" title={acao} aria-label={acao + ' · ' + contexto}
                                                            onClick={() => visualizar(doc.id)}>
                                                            {recebido ? <FiEye aria-hidden="true" /> : <FiRefreshCw aria-hidden="true" />}
                                                        </button>
                                                    )}
                                                    <button type="button" className="recebidos-relogio" title="Consultar histórico"
                                                        aria-label={'Consultar histórico · ' + contexto} onClick={() => setHistorico(doc)}>
                                                        <FiClock aria-hidden="true" />
                                                    </button>
                                                    {doc.noDrive && recebido && (
                                                        <button type="button" className="recebidos-excluir" title="Mover para a lixeira"
                                                            aria-label={'Mover para a lixeira · ' + contexto}
                                                            onClick={() => {
                                                                setAlvo(doc);
                                                                dialogo.current.showModal();
                                                            }}>
                                                            <FiTrash2 aria-hidden="true" />
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                    {historico && <Historico doc={historico} fechar={() => setHistorico(null)} />}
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
    );
}

export default DocumentosRecebidos;