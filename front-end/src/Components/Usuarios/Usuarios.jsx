import { Atividade, FiltroAtividade } from '../Atividade';
import { useCallback, useEffect, useMemo, useState } from 'react';
import logoIcon from '../../assets/IconeContabilidade.jpeg';
import '../CadastroEmpresa/CadastroEmpresa.css';
import '../MinhasEmpresas/MinhasEmpresas.css';
import './Usuarios.css';
import { useToast } from '../Toast/ToastProvider';

function authHeaders() {
  const token = JSON.parse(localStorage.getItem('authUser') || '{}')?.token;
  return { Authorization: `Bearer ${token || ''}` };
}

const buildIniciais = (nome) => {
  if (!nome) {
    return 'U';
  }

  const partes = nome.trim().split(/\s+/);
  const primeira = partes[0]?.[0] || '';
  const ultima = partes.length > 1 ? partes[partes.length - 1]?.[0] || '' : '';

  return `${primeira}${ultima}`.toUpperCase() || 'U';
};

const formatTexto = (valor) => valor || 'Nao informado';
const normalizeId = (value) => {
  if (value === null || value === undefined) {
    return null;
  }

  const texto = String(value).trim();
  return texto.length > 0 ? texto : null;
};
const getUsuarioId = (usuario) => normalizeId(
  usuario?.id_contador ?? usuario?.id ?? usuario?.idContador
);
const getApiBaseUrl = () => {
  const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
  return baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
};
const buildEditForm = (usuario) => ({
  nome: usuario.nome || '',
  email: usuario.email || '',
  telefone: usuario.telefone || '',
  perfil: usuario.perfil
});

const initialForm = {
  perfil: 'FUNCIONARIO',
  nome: '',
  email: '',
  senha: '',
  telefone: ''
};

function Usuarios({ meuId, userName = 'Usuario', onLogout, onNavigate }) {
  const [usuarios, setUsuarios] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [erro, setErro] = useState('');
  const [formData, setFormData] = useState(initialForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [savingId, setSavingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [usuarioParaExcluir, setUsuarioParaExcluir] = useState(null);
  const [showCadastroModal, setShowCadastroModal] = useState(false);
  const { showToast } = useToast();
  const [situacao, setSituacao] = useState('ativos');
  const visiveis = usuarios.filter(item => situacao === 'todos' ||
    (Number(item.cadastro_ativo ?? 1) === 1) === (situacao === 'ativos'));

  const carregarUsuarios = useCallback(async () => {
    const apiBaseUrl = getApiBaseUrl();

    setIsLoading(true);
    setErro('');

    try {
      const resposta = await fetch(`${apiBaseUrl}/contador`, { headers: authHeaders() });

      if (!resposta.ok) {
        throw new Error('Falha ao carregar usuarios');
      }

      const dados = await resposta.json();
      setUsuarios(Array.isArray(dados) ? dados : []);
    } catch (err) {
      console.log(err);
      setErro('Nao foi possivel carregar os usuarios agora.');
      showToast('Nao foi possivel carregar os usuarios agora.', 'error', {
        title: 'Erro'
      });
    } finally {
      setIsLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    carregarUsuarios();
  }, [carregarUsuarios]);

  const handleChange = (field) => (event) => {
    setFormData((prev) => ({
      ...prev,
      [field]: event.target.value
    }));
  };

  const handleClear = () => {
    setFormData(initialForm);
  };

  const handleEditStart = (usuario) => {
    const usuarioId = getUsuarioId(usuario);

    if (!usuarioId) {
      showToast('Contador sem identificador.', 'warning', {
        title: 'Atencao'
      });
      return;
    }

    setEditingId(usuarioId);
    setEditForm(buildEditForm(usuario));
  };

  const handleEditCancel = () => {
    setEditingId(null);
    setEditForm(null);
  };

  const handleEditChange = (field) => (event) => {
    setEditForm((prev) => ({
      ...prev,
      [field]: event.target.value
    }));
  };

  const handleUpdate = async (usuarioId) => {
    if (!editForm) {
      return;
    }

    if (!editForm.nome || !editForm.email) {
      showToast('Preencha os campos obrigatorios.', 'warning', {
        title: 'Atencao'
      });
      return;
    }

    const apiBaseUrl = getApiBaseUrl();
    const payload = {
      nome: editForm.nome,
      email: editForm.email,
      telefone: editForm.telefone,
      perfil: editForm.perfil
    };

    const anterior = usuarios.find(u => getUsuarioId(u) === usuarioId);
    if (anterior?.perfil !== editForm.perfil && !window.confirm(
      editForm.perfil === 'ADMIN'
        ? 'Conceder a ' + editForm.nome + ' permissão para gerenciar usuários e excluir empresas?'
        : 'Retirar as permissões administrativas de ' + editForm.nome + '?'
    )) return;

    setSavingId(usuarioId);

    try {
      const resposta = await fetch(`${apiBaseUrl}/contador/${usuarioId}`, {
        method: 'PUT',
        headers: {
          ...authHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const dados = await resposta.json().catch(() => ({}));

      if (!resposta.ok || !dados.sucesso) {
        showToast(dados.mensagem || 'Erro ao atualizar contador', 'error', {
          title: 'Erro'
        });
        return;
      }

      setUsuarios((prev) => prev.map((usuario) => (
        getUsuarioId(usuario) === usuarioId
          ? {
            ...usuario,
            nome: editForm.nome,
            email: editForm.email,
            perfil: editForm.perfil,
            telefone: editForm.telefone
          }
          : usuario
      )));

      handleEditCancel();
      showToast('Contador atualizado com sucesso.', 'success', {
        title: 'Sucesso'
      });
    } catch (err) {
      console.log(err);
      showToast('Erro ao conectar com backend', 'error', {
        title: 'Erro'
      });
    } finally {
      setSavingId(null);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    if (!formData.nome || !formData.email || !formData.senha) {
      showToast('Preencha os campos obrigatorios.', 'warning', {
        title: 'Atencao'
      });
      return;
    }

    const apiBaseUrl = getApiBaseUrl();

    if (formData.perfil === 'ADMIN' && !window.confirm('Criar uma conta com permissão para gerenciar usuários e excluir empresas?')) return;
    setIsSubmitting(true);

    try {
      const resposta = await fetch(`${apiBaseUrl}/register`, {
        method: 'POST',
        headers: {
          ...authHeaders(),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          nome: formData.nome,
          email: formData.email,
          perfil: formData.perfil,
          senha: formData.senha,
          telefone: formData.telefone
        })
      });

      const dados = await resposta.json().catch(() => ({}));

      if (resposta.ok && dados.sucesso) {
        showToast('Contador cadastrado com sucesso.', 'success', {
          title: 'Sucesso'
        });
        setFormData(initialForm);
        setShowCadastroModal(false);
        carregarUsuarios();
      } else {
        showToast(dados.mensagem || 'Erro ao cadastrar contador', 'error', {
          title: 'Erro'
        });
      }
    } catch (err) {
      console.log(err);
      showToast('Erro ao conectar com backend', 'error', {
        title: 'Erro'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteRequest = (usuario) => {
    const usuarioId = getUsuarioId(usuario);

    if (!usuarioId) {
      showToast('Contador sem identificador.', 'warning', {
        title: 'Atencao'
      });
      return;
    }

    setUsuarioParaExcluir(usuario);
  };

  const handleDeleteCancel = () => {
    if (deletingId) {
      return;
    }

    setUsuarioParaExcluir(null);
  };

  const handleDelete = async (usuario) => {
    const usuarioId = getUsuarioId(usuario);

    if (!usuarioId) {
      showToast('Contador sem identificador.', 'warning', {
        title: 'Atencao'
      });
      return false;
    }

    const apiBaseUrl = getApiBaseUrl();

    setDeletingId(usuarioId);

    try {
      const resposta = await fetch(`${apiBaseUrl}/contador/${usuarioId}`, {
        method: 'DELETE',
        headers: authHeaders()
      });

      const dados = await resposta.json().catch(() => ({}));

      if (!resposta.ok || !dados.sucesso) {
        showToast(dados.mensagem || 'Erro ao excluir contador', 'error', {
          title: 'Erro'
        });
        return false;
      }

      setUsuarios((prev) => prev.filter((item) => getUsuarioId(item) !== usuarioId));

      if (editingId === usuarioId) {
        handleEditCancel();
      }

      showToast('Contador excluido com sucesso.', 'success', {
        title: 'Sucesso'
      });
      return true;
    } catch (err) {
      console.log(err);
      showToast('Erro ao conectar com backend', 'error', {
        title: 'Erro'
      });
      return false;
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!usuarioParaExcluir) {
      return;
    }

    const sucesso = await handleDelete(usuarioParaExcluir);

    if (sucesso) {
      setUsuarioParaExcluir(null);
    }
  };

  const resumo = useMemo(() => {
    const total = usuarios.length;
    const comTelefone = usuarios.filter((item) => item.telefone).length;

    return {
      total,
      comTelefone
    };
  }, [usuarios]);

  return (
    <div className="empresa-page">
      <aside className="empresa-sidebar">
        <div className="empresa-brand">
          <div className="empresa-logo">
            <img src={logoIcon} alt="C2R Contabilidade" />
          </div>
          <div>
            <strong>C2R Contabilidade</strong>
            <span>Portal Contabil</span>
          </div>
        </div>

        <nav className="empresa-nav">
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate('dashboard')}>Dashboard</button>
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate('empresas')}
          >
            Minhas Empresas
          </button>

          <button type="button" className="empresa-nav-item is-active">Usuarios</button>
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate('documentos')}
          >
            Documentos
          </button>
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate('anexo')}
          >
            Anexo de Documentos
          </button>
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate('recebidos')}
          >
            Documentos Recebidos
          </button>
        </nav>
      </aside>

      <div className="empresa-content">
        <header className="empresa-topbar">
          <div></div>
          
          <div className="empresa-user">
            <button type="button" className="empresa-user-name meu-perfil-abrir" title="Meu perfil"
              onClick={() => onNavigate?.('perfil')}>{userName}</button>
            {onLogout && (
              <button type="button" className="empresa-logout" onClick={onLogout}>
                Sair
              </button>
            )}
          </div>
        </header>

        <section className="empresa-hero">
          <div>
            <span className="empresa-kicker">Gestao de usuarios</span>
            <h1>Usuarios cadastrados</h1>
            <p>Consulte todos os contadores cadastrados e acompanhe os dados principais.</p>
          </div>
          <div className="empresa-hero-badge">
            <span>Total cadastrados</span>
            <strong>{resumo.total}</strong>
            <span>Com telefone: {resumo.comTelefone}</span>
          </div>
        </section>

        <div className="empresa-grid usuarios-grid">
          <section className="empresa-card empresa-card--list">
            <div className="empresa-card-header">
              <h2>Lista de contadores</h2>
              <div className="empresa-info-banner">
                <span className="empresa-info-icon">ℹ️</span>
                <span>
                  O e-mail e a senha cadastrados serão utilizados para acessar o sistema.
                </span>
              </div>
              <div className="empresa-card-actions">
                <FiltroAtividade valor={situacao} mudar={setSituacao} bloqueado={Boolean(editingId)} />
                <span className="empresa-badge">{visiveis.length} usuários</span>
                <button
                  type="button"
                  className="empresa-secondary"
                  onClick={carregarUsuarios}
                  disabled={isLoading}
                >
                  {isLoading ? 'Atualizando...' : 'Atualizar lista'}
                </button>
                <button
                  type="button"
                  className="empresa-primary"
                  onClick={() => setShowCadastroModal(true)}
                >
                  + Cadastrar usuário
                </button>
              </div>
            </div>

            {isLoading ? (
              <div className="empresa-empty">Carregando usuarios...</div>
            ) : erro ? (
              <div className="empresa-empty empresa-empty--error">{erro}</div>
            ) : visiveis.length === 0 ? (
              <div className="empresa-empty">Nenhum usuário nesta situação.</div>
            ) : (
              <ul className="empresa-list">
                {visiveis.map((usuario) => {
                  const usuarioId = getUsuarioId(usuario);
                  const proprio = usuarioId === String(meuId);
                  const ativo = Number(usuario.cadastro_ativo ?? 1) === 1;
                  const isEditing = editingId === usuarioId;
                  const isSaving = savingId === usuarioId;
                  const isDeleting = deletingId === usuarioId;
                  const editDisabled = Boolean(editingId && editingId !== usuarioId);
                  const deleteDisabled = Boolean(deletingId && deletingId !== usuarioId);

                  return (
                    <li key={usuarioId || usuario.email} className="empresa-list-item">
                      <div className="usuarios-list-top">
                        <div className="usuarios-list-header">
                          <div className="usuarios-avatar" aria-hidden="true">
                            {buildIniciais(usuario.nome)}
                          </div>
                          <div>
                            <strong>{formatTexto(usuario.nome)}</strong>
                            <span className="perfil-etiqueta">{usuario.perfil === 'ADMIN' ? 'Administrador' : 'Funcionário'}</span>
                            <span className="empresa-list-subtitle">{formatTexto(usuario.email)}</span>
                          </div>
                        </div>
                        <div className="empresa-list-actions">
                          <Atividade id={usuarioId} nome={usuario.nome} ativo={ativo}
                            permitido={!proprio} bloqueado={Boolean(editingId || deletingId)}
                            atualizar={() => carregarUsuarios()} />
                          <button
                            type="button"
                            className="empresa-secondary empresa-action-button"
                            onClick={() => proprio ? onNavigate('perfil') : handleEditStart(usuario)}
                            disabled={!ativo || editDisabled || isEditing || isDeleting}
                          >
                            {proprio ? 'Meu perfil' : isEditing ? 'Editando' : 'Editar'}
                          </button>
                          <button
                            type="button"
                            className="empresa-danger empresa-action-button"
                            onClick={() => handleDeleteRequest(usuario)}
                            disabled={proprio || isDeleting || isSaving || deleteDisabled}
                          >
                            {isDeleting ? 'Excluindo...' : 'Excluir'}
                          </button>
                        </div>
                      </div>

                      <div className="empresa-list-meta">
                        <div className="usuarios-telefone">
                          <span>Telefone</span>
                          <strong className="usuarios-telefone__value">
                            {formatTexto(usuario.telefone)}
                          </strong>
                        </div>
                      </div>

                      {isEditing && editForm && (
                        <div className="empresa-edit">
                          <div className="empresa-edit-grid">
                            <label className="empresa-field">
                              <span>Nome *</span>
                              <input
                                type="text"
                                value={editForm.nome}
                                onChange={handleEditChange('nome')}
                                required
                              />
                            </label>
                            <label className="empresa-field">
                              <span>Email *</span>
                              <input
                                type="email"
                                value={editForm.email}
                                onChange={handleEditChange('email')}
                                required
                              />
                            </label>
                            <label className="empresa-field">
                              <span>Telefone</span>
                              <input
                                type="tel"
                                value={editForm.telefone}
                                onChange={handleEditChange('telefone')}
                              />
                            </label>
                            <label className="empresa-field">
                              <span>Perfil de acesso</span>
                              <select className="perfil-selecao" value={editForm.perfil} onChange={handleEditChange('perfil')}>
                                <option value="FUNCIONARIO">Funcionário</option>
                                <option value="ADMIN">Administrador</option>
                              </select>
                            </label>
                          </div>
                          <div className="empresa-edit-actions">
                            <button
                              type="button"
                              className="empresa-primary empresa-action-button"
                              onClick={() => handleUpdate(usuarioId)}
                              disabled={isSaving || isDeleting}
                            >
                              {isSaving ? 'Salvando...' : 'Salvar alteracoes'}
                            </button>
                            <button
                              type="button"
                              className="empresa-secondary empresa-action-button"
                              onClick={handleEditCancel}
                              disabled={isSaving || isDeleting}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/*
          <form className="empresa-card empresa-card--form" onSubmit={handleSubmit}>
            <div className="empresa-card-header">
              <h2>Novo contador</h2>
              <span className="empresa-badge">Cadastro</span>
            </div>

            <label className="empresa-field">
              <span>Nome *</span>
              <input
                type="text"
                placeholder="Digite o nome do contador"
                value={formData.nome}
                onChange={handleChange('nome')}
                required
              />
            </label>

            <label className="empresa-field">
              <span>Email *</span>
              <input
                type="email"
                placeholder="nome@contabilidade.com"
                value={formData.email}
                onChange={handleChange('email')}
                required
              />
            </label>

            <label className="empresa-field">
              <span>Telefone</span>
              <input
                type="tel"
                placeholder="(00) 00000-0000"
                value={formData.telefone}
                onChange={handleChange('telefone')}
              />
            </label>

            <label className="empresa-field">
                <span>Perfil de acesso</span>
                <select className="perfil-selecao" value={formData.perfil} onChange={handleChange('perfil')}>
                  <option value="FUNCIONARIO">Funcionário</option>
                  <option value="ADMIN">Administrador</option>
                </select>
              </label>

            <label className="empresa-field">
                <span>Senha *</span>
              <input
                type="password"
                placeholder="Defina uma senha"
                value={formData.senha}
                onChange={handleChange('senha')}
                required
              />
            </label>

            <div className="empresa-actions">
              <button type="submit" className="empresa-primary" disabled={isSubmitting}>
                {isSubmitting ? 'Salvando...' : 'Cadastrar contador'}
              </button>
              <button
                type="button"
                className="empresa-secondary"
                onClick={handleClear}
                disabled={isSubmitting}
              >
                Limpar
              </button>
            </div>

            <div className="empresa-note">
              Os dados cadastrados ficam disponiveis para acesso no login do sistema.
            </div>
          </form>
          */}


        </div>
      </div>
      {showCadastroModal && (
        <div className="empresa-modal" role="dialog" aria-modal="true">
          <div
            className="empresa-modal__backdrop"
            onClick={() => {
              if (!isSubmitting) {
                setShowCadastroModal(false);
              }
            }}
          />

          <form
            className="empresa-modal__content empresa-modal__content--usuario"
            role="document"
            onSubmit={handleSubmit}
            
          >
            <div className="empresa-modal__text empresa-modal__text--cadastro">
              <span className="empresa-modal__title empresa-modal__title--edit">
                Cadastrar usuário
              </span>

              <span className="empresa-modal__message">
                Preencha os dados abaixo para cadastrar um novo usuário.
              </span>
            </div>

            <div className="empresa-modal__fields">
              <label className="empresa-field">
                <span>Nome *</span>
                <input
                  type="text"
                  placeholder="Digite o nome do usuário"
                  value={formData.nome}
                  onChange={handleChange('nome')}
                  required
                />
              </label>

              <label className="empresa-field">
                <span>Email *</span>
                <input
                  type="email"
                  placeholder="nome@contabilidade.com"
                  value={formData.email}
                  onChange={handleChange('email')}
                  required
                />
              </label>

              <label className="empresa-field">
                <span>Telefone</span>
                <input
                  type="tel"
                  placeholder="(00) 00000-0000"
                  value={formData.telefone}
                  onChange={handleChange('telefone')}
                />
              </label>

              <label className="empresa-field">
                <span>Perfil de acesso</span>
                <select className="perfil-selecao" value={formData.perfil} onChange={handleChange('perfil')}>
                  <option value="FUNCIONARIO">Funcionário</option>
                  <option value="ADMIN">Administrador</option>
                </select>
              </label>

              <label className="empresa-field">
                <span>Senha *</span>
                <input
                  type="password"
                  placeholder="Defina uma senha"
                  value={formData.senha}
                  onChange={handleChange('senha')}
                  required
                />
              </label>
            </div>

            <div className="empresa-modal__actions">
              <button
                type="button"
                className="empresa-secondary"
                onClick={() => {
                  handleClear();
                  setShowCadastroModal(false);
                }}
                disabled={isSubmitting}
              >
                Cancelar
              </button>

              <button
                type="submit"
                className="empresa-primary"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Salvando...' : 'Salvar usuário'}
              </button>
            </div>
          </form>
        </div>
      )}
      {usuarioParaExcluir && (
        <div className="empresa-modal" role="dialog" aria-modal="true">
          <div
            className="empresa-modal__backdrop"
            onClick={handleDeleteCancel}
          />
          <div className="empresa-modal__content" role="document">
            <div className="empresa-modal__icon" aria-hidden="true">!</div>
            <div className="empresa-modal__text">
              <span className="empresa-modal__title">Confirmar exclusao</span>
              <span className="empresa-modal__message">
                Deseja realmente excluir este contador?
              </span>
              <span className="empresa-modal__empresa">
                {usuarioParaExcluir.nome || usuarioParaExcluir.email || 'Contador selecionado'}
              </span>
            </div>
            <div className="empresa-modal__actions">
              <button
                type="button"
                className="empresa-secondary"
                onClick={handleDeleteCancel}
                disabled={Boolean(deletingId)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="empresa-danger"
                onClick={handleDeleteConfirm}
                disabled={Boolean(deletingId)}
              >
                {deletingId ? 'Excluindo...' : 'Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Usuarios;
