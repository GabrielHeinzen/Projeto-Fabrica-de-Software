import { useState, useEffect, useRef } from "react";
import { useToast } from "../Toast/ToastProvider";
import { cabecalhoSessao } from "../MeuPerfil/sessao";
import logoIcon from "../../assets/IconeContabilidade.jpeg";
import "./AnexoDocumentos.css";

// Repetir o envio do mesmo File usa a mesma operação. Uma nova seleção é outro envio.
const operacoes = new WeakMap();

function arquivoPermitido({ name, type }) {
  if (/\.pdf$/i.test(name)) return !type || type === "application/pdf";
  if (/\.jpe?g$/i.test(name)) return !type || type === "image/jpeg";
  return false;
}

function AnexoDocumentos({ admin, userName = "Usuario", onLogout, onNavigate }) {
  const [enviando, setEnviando] = useState(false);
  const dialogo = useRef(null);
  const [troca, setTroca] = useState(null);
  const [anterior, setAnterior] = useState("");
  useEffect(() => {
    if (troca) dialogo.current.showModal();
  }, [troca]);

  function responder(id) {
    dialogo.current.close();
    setTroca(null);
    troca.resolve(id);
  }

  const { showToast } = useToast();

  const [documentos, setDocumentos] = useState([]); // tipos de documentos cadastrados
  const [empresas, setEmpresas] = useState([]); // lista de empresas disponíveis
  const [empresaSelecionada, setEmpresaSelecionada] = useState(null); // empresa ativa no momento
  const [isLoading, setIsLoading] = useState(true);

  const [arquivosSelecionados, setArquivosSelecionados] = useState({});
  const [documentosSelecionados, setDocumentosSelecionados] = useState({}); // { idDocumento: File }
  const [documentosEnviados, setDocumentosEnviados] = useState({}); // { idDocumento: true }

  // Competência padrão: mês atual no formato YYYY-MM
  const [competencia, setCompetencia] = useState(
    new Date().toISOString().slice(0, 7),
  );

  const apiBaseUrl = import.meta.env.VITE_API_URL || "http://localhost:3001";

  // Busca todas as empresas cadastradas no sistema
  const carregarEmpresas = async () => {
    try {
      const resposta = await fetch(`${apiBaseUrl}/empresa`, { headers: cabecalhoSessao() });

      if (!resposta.ok) {
        throw new Error("Erro ao buscar empresas");
      }

      const dados = await resposta.json();

      setEmpresas(Array.isArray(dados) ? dados : []);
    } catch (erro) {
      console.log(erro);
    } finally {
      setIsLoading(false);
    }
  };

  // Busca os tipos de documentos exigidos (requer autenticação)
  const carregarDocumentos = async () => {
    const authUser = JSON.parse(localStorage.getItem("authUser"));
    const token = authUser?.token;

    if (!token) {
      return;
    }

    try {
      const resposta = await fetch(`${apiBaseUrl}/documentos`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!resposta.ok) {
        throw new Error("Erro ao buscar documentos");
      }

      const dados = await resposta.json();

      // Normaliza os campos para o padrão usado no componente
      const documentosFormatados = dados.map((doc) => ({
        id: doc.id,
        nome: doc.nome,
        validade: doc.dia_limite_envio,
        periodicidade: doc.periodicidade,
        permiteSemAnexo: Boolean(doc.permite_sem_anexo),
      }));

      setDocumentos(documentosFormatados);
    } catch (erro) {
      console.log(erro);
    }
  };

  // Verifica quais documentos já foram enviados para uma empresa em uma competência
  const carregarStatusDocumentos = async (
    idCliente,
    competenciaSelecionada = competencia,
  ) => {
    try {
      const resposta = await fetch(
        `${apiBaseUrl}/empresa/${idCliente}/documentos/status?competencia=${competenciaSelecionada}`,
        { headers: cabecalhoSessao() },
      );

      if (!resposta.ok) {
        throw new Error("Erro ao buscar status dos documentos");
      }

      const dados = await resposta.json();

      // Monta um mapa { idDocumento: true } apenas para os já enviados
      const enviados = {};

      dados.forEach((item) => {
        if (item.status === "ENVIADO") {
          enviados[item.id_tipo_documento] = true;
        }
      });

      setDocumentosEnviados(enviados);
    } catch (erro) {
      console.log(erro);
    }
  };

  // Carrega empresas e tipos de documentos ao montar o componente
  useEffect(() => {
    carregarEmpresas();
    carregarDocumentos();
  }, []);

  // Envia todos os arquivos selecionados para a empresa ativa
  const enviarDocumentos = async () => {
    const idsSelecionados = Object.keys(documentosSelecionados).filter(
      (id) => documentosSelecionados[id],
    );

    if (idsSelecionados.length === 0) {
      showToast("Selecione pelo menos um documento.", "error", {
        title: "Erro",
      });
      return;
    }

    // Valida quais documentos realmente precisam de anexo
    for (const idDocumento of idsSelecionados) {
      const documento = documentos.find(
        (doc) => String(doc.id) === String(idDocumento),
      );

      if (!documento) {
        showToast("Documento não encontrado.", "error", {
          title: "Erro",
        });
        return;
      }

      const possuiArquivo = Boolean(arquivosSelecionados[idDocumento]);

      if (!possuiArquivo && !documento.permiteSemAnexo) {
        showToast(
          `O documento "${documento.nome}" precisa de um anexo.`,
          "error",
          {
            title: "Erro",
          },
        );
        return;
      }
    }

    if (enviando) return;
    setEnviando(true);
    try {
      let avisos = false;
      let cancelados = 0;
      for (const idDocumento of idsSelecionados) {
        const arquivo = arquivosSelecionados[idDocumento];

        const formData = new FormData();

        // Só adiciona o campo documento quando realmente existir arquivo
        if (arquivo) {
          if (!operacoes.has(arquivo)) operacoes.set(arquivo, crypto.randomUUID());
          formData.append("operacao", operacoes.get(arquivo));
          formData.append("documento", arquivo);
        }

        formData.append("id_tipo_documento", idDocumento);
        formData.append("competencia", competencia);

        const enviar = () => fetch(
          `${apiBaseUrl}/empresa/${empresaSelecionada.id_cliente}/documentos`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${JSON.parse(localStorage.getItem("authUser") || "{}")?.token || ""}` },
            body: formData,
          },
        );

        let resposta = await enviar();
        let dados = await resposta.json().catch(() => null);
        if (resposta.status === 409 && dados?.codigo === "CONFIRMAR_REENVIO") {
          const opcoes = dados.anexos;
          setAnterior(opcoes.length === 1 ? opcoes[0].id : "");
          const escolhido = await new Promise(resolve => setTroca({
            opcoes, resolve, arquivo: arquivo.name,
            documento: documentos.find(doc => String(doc.id) === idDocumento)?.nome,
          }));
          if (!escolhido) {
            cancelados++;
            continue;
          }
          formData.append("substituir", escolhido);
          resposta = await enviar();
          dados = await resposta.json().catch(() => null);
        }
        if (!resposta.ok || !dados?.sucesso) {
          throw new Error(dados?.mensagem || dados?.erro || dados?.message || "Erro ao enviar documento");
        }
        if (dados.aviso) {
          avisos = true;
          showToast(dados.aviso, "error", { title: "Confira o anexo anterior" });
        }

        // Se outro item do lote falhar, não repetir o que já foi confirmado.
        setDocumentosEnviados(prev => ({ ...prev, [idDocumento]: true }));
        setArquivosSelecionados(prev => ({ ...prev, [idDocumento]: null }));
        setDocumentosSelecionados(prev => ({ ...prev, [idDocumento]: false }));
      }

      if (avisos || cancelados === idsSelecionados.length) return;
      showToast(cancelados ? "Demais documentos enviados. Os cancelados continuam selecionados." : "Documentos enviados com sucesso!", "success", {
        title: "Sucesso",
      });
    } catch (erro) {
      console.error(erro);

      showToast(erro instanceof TypeError ? "Conexão interrompida. Tente novamente sem trocar o arquivo." : erro.message || "Erro ao enviar documentos.", "error", {
        title: "Erro",
      });
    } finally {
      setEnviando(false);
    }
  };
  // Calcula a data limite real baseando-se no dia do documento + mês/ano da competência
  const formatarDataPorCompetencia = (dataLimite) => {
    if (!dataLimite || !competencia) return "";

    const dia = new Date(dataLimite).getDate();

    const [ano, mes] = competencia.split("-");

    const data = new Date(Number(ano), Number(mes) - 1, dia);

    return data.toLocaleDateString("pt-BR");
  };
  //função de marcar/desmarcar documento para envio
  const alternarDocumentoSelecionado = (idDocumento) => {
    setDocumentosSelecionados((prev) => ({
      ...prev,
      [idDocumento]: !prev[idDocumento],
    }));
  };

  const quantidadeSelecionados = Object.values(documentosSelecionados).filter(
    Boolean,
  ).length;

  return (
    <div className="empresa-page">
      <aside className="empresa-sidebar">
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
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate("dashboard")}
          >
            Dashboard
          </button>
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate("empresas")}
          >
            Minhas Empresas
          </button>

          {admin && (<button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate("usuarios")}
          >
            Usuários
          </button>)}

          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate("documentos")}
          >
            Documentos
          </button>
          <button
            type="button"
            className="empresa-nav-item is-active"
            onClick={() => onNavigate && onNavigate("anexo")}
          >
            Anexo de Documentos
          </button>
          <button
            type="button"
            className="empresa-nav-item"
            onClick={() => onNavigate && onNavigate("recebidos")}
          >
            Documentos Recebidos
          </button>
        </nav>
      </aside>

      <dialog className="reenvio" ref={dialogo} aria-labelledby="titulo-reenvio"
        onCancel={e => { e.preventDefault(); responder(null); }}>
        {troca && <>
          <h2 id="titulo-reenvio">Deseja reenviar o documento?</h2>
          <p>Já existe um anexo de <strong>{troca.documento}</strong> para <strong>{empresaSelecionada.razao_social}</strong> na competência {competencia.split("-").reverse().join("/")}.</p>
          <div className="reenvio-arquivos">
            {troca.opcoes.length === 1 ? (
              <p><strong>Atual</strong> · {troca.opcoes[0].nome} (enviado em {troca.opcoes[0].enviado})</p>
            ) : (
              <label>Qual anexo deseja substituir?
                <select value={anterior} onChange={e => setAnterior(e.target.value)}>
                  <option value="">Selecione o arquivo anterior</option>
                  {troca.opcoes.map(item => (
                    <option key={item.id} value={item.id}>#{item.id} · {item.enviado} · {item.nome}</option>
                  ))}
                </select>
              </label>
            )}
            <p><strong>Novo</strong> · {troca.arquivo}</p>
          </div>
          <p>Após salvar o novo anexo, o Docorys vai mover o anterior para a lixeira do Google Drive.</p>
          <div className="reenvio-acoes">
            <button type="button" onClick={() => responder(null)}>Cancelar</button>
            <button type="button" disabled={!anterior} onClick={() => responder(anterior)}>Reenviar</button>
          </div>
        </>}
      </dialog>
      <div className="empresa-content">
        <header className="empresa-topbar">
          <div className="empresa-breadcrumb"></div>

          <div className="empresa-user">
            <button type="button" className="empresa-user-name meu-perfil-abrir" title="Meu perfil"
              onClick={() => onNavigate?.('perfil')}>{userName}</button>

            {onLogout && (
              <button
                type="button"
                className="empresa-logout"
                onClick={onLogout}
              >
                Sair
              </button>
            )}
          </div>
        </header>

        <section className="empresa-hero">
          <div>
            <span className="empresa-kicker">Gestão de documentos</span>

            <h1>Anexo de Documentos</h1>

            <p>Selecione uma empresa e envie os documentos necessários.</p>
          </div>

          <div className="empresa-hero-badge">
            <span>Empresas</span>
            <strong>{empresas.length}</strong>
          </div>
        </section>

        <div className="empresa-grid">
          <section className="empresa-card">
            <div className="empresa-card-header">
              <h2>Empresas Cadastradas</h2>
            </div>

            {isLoading ? (
              <p>Carregando empresas...</p>
            ) : (
              <ul className="empresa-doc-list">
                {empresas.map((empresa) => (
                  <li
                    key={empresa.id_cliente}
                    onClick={() => {
                      if (enviando) return;
                      setDocumentosSelecionados({});
                      setArquivosSelecionados({});

                      setEmpresaSelecionada(empresa);

                      carregarStatusDocumentos(empresa.id_cliente, competencia);
                    }}
                  >
                    <div>
                      <strong>{empresa.razao_social}</strong>

                      <span>{empresa.cnpj}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {/* Painel direito: documentos exigidos e upload */}
          <section className="empresa-card">
            <div className="empresa-card-header">
              <h2>Documentos Necessários</h2>
            </div>
            {/* Filtro de competência — recarrega o status ao mudar */}
            <div style={{ marginBottom: "12px" }}>
              <label>
                Competência:{" "}
                <input
                  type="month" disabled={enviando}
                  value={competencia}
                  onChange={(e) => {
                    const novaCompetencia = e.target.value;

                    setCompetencia(novaCompetencia);

                    setArquivosSelecionados({}); // limpa seleções ao trocar mês

                    if (empresaSelecionada) {
                      carregarStatusDocumentos(
                        empresaSelecionada.id_cliente,
                        novaCompetencia,
                      );
                    }
                  }}
                />
              </label>
            </div>

            {!empresaSelecionada ? (
              <p>Selecione uma empresa para anexar documentos.</p>
            ) : (
              <>
                <p>
                  Empresa selecionada:
                  <strong> {empresaSelecionada.razao_social}</strong>
                </p>

                <ul className="empresa-doc-list">
                  {documentos.map((doc) => (
                    <li
                      key={doc.id}
                      className={
                        documentosSelecionados[doc.id]
                          ? "empresa-documento empresa-documento--selecionado"
                          : "empresa-documento"
                      }
                    >
                      <div className="empresa-doc-checkbox">
                        <input
                          type="checkbox" disabled={enviando}
                          checked={!!documentosSelecionados[doc.id]}
                          onChange={() => alternarDocumentoSelecionado(doc.id)}
                        />
                      </div>

                      <div className="empresa-doc-info">
                        <strong>{doc.nome}</strong>

                        <span>
                          Data limite:{" "}
                          {formatarDataPorCompetencia(doc.validade)}
                        </span>
                      </div>

                      <div className="empresa-doc-actions">
                        {/* Botão de upload — o input fica oculto e o label o aciona */}
                        <label className="empresa-upload-button">
                          +
                          <input
                            type="file" disabled={enviando}
                            hidden
                            accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg"
                            onChange={(e) => {
                              const arquivo = e.target.files[0];
                              if (!arquivo) return;
                              e.target.value = "";

                              if (!arquivoPermitido(arquivo)) {
                                e.target.value = "";
                                showToast(
                                  "Selecione um arquivo PDF, JPG ou JPEG.",
                                  "error",
                                  { title: "Formato inválido" },
                                );
                                return;
                              }

                              setArquivosSelecionados((prev) => ({
                                ...prev,
                                [doc.id]: arquivo,
                              }));
                            }}
                          />
                        </label>
                        {/* Exibe o nome do arquivo selecionado */}
                        {arquivosSelecionados[doc.id] && (
                          <span>{arquivosSelecionados[doc.id].name}</span>
                        )}
                        {/* Status: Enviado → Anexado → Pendente */}
                        <span
                          className={`empresa-status ${
                            documentosEnviados[doc.id]
                              ? "empresa-status--enviado"
                              : "empresa-status--pendente"
                          }`}
                        >
                          {documentosEnviados[doc.id]
                            ? "Enviado"
                            : arquivosSelecionados[doc.id]
                              ? "Anexado"
                              : "Pendente"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="empresa-actions" style={{ marginTop: "20px" }}>
                  <button
                    type="button"
                    className="empresa-primary"
                    onClick={enviarDocumentos}
                    disabled={enviando || quantidadeSelecionados === 0}
                  >
                    {enviando ? "Enviando…" : quantidadeSelecionados === 0
                      ? "Selecione documentos"
                      : `Enviar selecionados (${quantidadeSelecionados})`}
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export default AnexoDocumentos;
