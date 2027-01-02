import Configuracao from "../Relatorios/Configuracao";
import { useEffect, useState } from "react";
import logoIcon from "../../assets/IconeContabilidade.jpeg";
import "../../Components/CadastroEmpresa/CadastroEmpresa.css";
import "./Dashboard.css";
import Armazenamento from "./Armazenamento";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001";

export default function Dashboard({
  admin, userName = "Usuario",
  onLogout,
  onNavigate,
}) {
  const [geral, setGeral] = useState(null); // totais gerais (obrigações, enviados, pendentes)
  const [obrigacoes, setObrigacoes] = useState([]); // breakdown por tipo de obrigação
  const [empresas, setEmpresas] = useState([]); // breakdown por empresa
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState(null);
  const [competencia, setCompetencia] = useState("");
  const [competencias, setCompetencias] = useState([]);
  const [modalDetalhe, setModalDetalhe] = useState(null);
  const [empresasSemVinculo, setEmpresasSemVinculo] = useState([]);
  const [avisoVinculoAberto, setAvisoVinculoAberto] = useState(false);
  const [detalhesEmpresa, setDetalhesEmpresa] = useState(null);
  const [carregandoDetalhes, setCarregandoDetalhes] = useState(false);
  const [erroDetalhes, setErroDetalhes] = useState(null);
  const [detalhesObrigacao, setDetalhesObrigacao] = useState(null);
  const [carregandoObrigacao, setCarregandoObrigacao] = useState(false);
  const [erroObrigacao, setErroObrigacao] = useState(null);

  useEffect(() => {
    const authUser = JSON.parse(localStorage.getItem("authUser") || "null");

    const token = authUser?.token;

    if (!token) {
      return;
    }

    fetch(`${API_URL}/dashboard/competencias`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
      .then(async (resposta) => {
        if (!resposta.ok) {
          throw new Error("Erro ao carregar competências");
        }

        return resposta.json();
      })
      .then((dados) => {
        const lista = Array.isArray(dados) ? dados : [];

        setCompetencias(lista);

        if (lista.length > 0) {
          setCompetencia(lista[0].competencia);
        }
      })
      .catch((erro) => {
        console.error(erro);
      });
  }, []);

  useEffect(() => {
    if (!competencia) {
      return;
    }
    // Recupera o token JWT salvo no login
    const authUser = JSON.parse(localStorage.getItem("authUser") || "null");
    const token = authUser?.token;
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };

    // Dispara as 4 requisições em paralelo para reduzir tempo de carregamento
    Promise.all([
      fetch(`${API_URL}/dashboard?competencia=${competencia}`, { headers }),

      fetch(`${API_URL}/dashboard/obrigacoes?competencia=${competencia}`, {
        headers,
      }),

      fetch(`${API_URL}/dashboard/empresas?competencia=${competencia}`, {
        headers,
      }),

      fetch(`${API_URL}/dashboard/empresas-sem-vinculo`, {
        headers,
      }),
    ])
      .then(
        async ([resGeral, resObrig, resEmpresas, resEmpresasSemVinculo]) => {
          if (!resGeral.ok) {
            const erro = await resGeral.text();
            throw new Error(
              `Erro no dashboard geral: ${resGeral.status} - ${erro}`,
            );
          }

          if (!resObrig.ok) {
            const erro = await resObrig.text();
            throw new Error(
              `Erro nas obrigações: ${resObrig.status} - ${erro}`,
            );
          }

          if (!resEmpresas.ok) {
            const erro = await resEmpresas.text();
            throw new Error(
              `Erro nas empresas: ${resEmpresas.status} - ${erro}`,
            );
          }

          if (!resEmpresasSemVinculo.ok) {
            const erro = await resEmpresasSemVinculo.text();

            throw new Error(
              `Erro nas empresas sem vínculo: ${resEmpresasSemVinculo.status} - ${erro}`,
            );
          }
          // Aguarda o parse de todos os JSONs antes de atualizar o estado
          const [dataGeral, dataObrig, dataEmpresas, dataEmpresasSemVinculo] =
            await Promise.all([
              resGeral.json(),
              resObrig.json(),
              resEmpresas.json(),
              resEmpresasSemVinculo.json(),
            ]);

          setGeral(dataGeral);
          setObrigacoes(dataObrig);
          setEmpresas(dataEmpresas);

          setEmpresasSemVinculo(
            Array.isArray(dataEmpresasSemVinculo.empresas)
              ? dataEmpresasSemVinculo.empresas
              : [],
          );
        },
      )
      .catch((err) => {
        console.error("Erro ao carregar dashboard:", err);
        setErro(err.message);
      })
      .finally(() => setLoading(false));
  }, [competencia]);

  // Valores com fallback para zero caso a API retorne nulo
  const total = geral?.total_obrigacoes ?? 0;
  const enviados = geral?.total_enviados ?? 0;
  const pendentes = geral?.total_pendentes ?? 0;

  // Taxa de envio em percentual, evitando divisão por zero
  const taxaPct = total > 0 ? Math.round((enviados / total) * 100) : 0;

  const abrirModalEmpresa = async (empresa) => {
    setModalDetalhe({
      tipo: "empresa",
      titulo: empresa.razao_social,
      dados: empresa,
    });

    setDetalhesEmpresa(null);
    setErroDetalhes(null);
    setCarregandoDetalhes(true);

    try {
      const authUser = JSON.parse(localStorage.getItem("authUser") || "null");

      const token = authUser?.token;

      const resposta = await fetch(
        `${API_URL}/dashboard/empresa/${empresa.id_cliente}/documentos?competencia=${competencia}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!resposta.ok) {
        const erroResposta = await resposta.text();

        throw new Error(
          `Erro ao carregar documentos: ${resposta.status} - ${erroResposta}`,
        );
      }

      const dados = await resposta.json();

      setDetalhesEmpresa(dados);
    } catch (erro) {
      console.error("Erro ao carregar detalhes da empresa:", erro);
      setErroDetalhes(erro.message);
    } finally {
      setCarregandoDetalhes(false);
    }
  };

  const abrirModalObrigacao = async (obrigacao) => {
    setModalDetalhe({
      tipo: "obrigacao",
      titulo: obrigacao.nome,
      dados: obrigacao,
    });

    setDetalhesObrigacao(null);
    setErroObrigacao(null);
    setCarregandoObrigacao(true);

    try {
      const authUser = JSON.parse(localStorage.getItem("authUser") || "null");

      const token = authUser?.token;

      const resposta = await fetch(
        `${API_URL}/dashboard/obrigacao/${obrigacao.id_tipo_documento}/empresas?competencia=${competencia}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!resposta.ok) {
        const erroResposta = await resposta.text();

        throw new Error(
          `Erro ao carregar empresas: ${resposta.status} - ${erroResposta}`,
        );
      }

      const dados = await resposta.json();

      setDetalhesObrigacao(dados);
    } catch (erro) {
      console.error("Erro ao carregar detalhes da obrigação:", erro);
      setErroObrigacao(erro.message);
    } finally {
      setCarregandoObrigacao(false);
    }
  };

  const fecharModal = () => {
    setModalDetalhe(null);

    setDetalhesEmpresa(null);
    setErroDetalhes(null);
    setCarregandoDetalhes(false);

    setDetalhesObrigacao(null);
    setErroObrigacao(null);
    setCarregandoObrigacao(false);
  };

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
            className="empresa-nav-item is-active"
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
            Usuarios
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
            className="empresa-nav-item"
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

        <section className="empresa-hero dashboard-hero">
          <div className="dashboard-hero-content">
            <div className="dashboard-hero-topo">
              <div>
                <span className="empresa-kicker">Painel de acompanhamento</span>

                <h1>Dashboard</h1>

                <p>
                  Acompanhe o status das obrigações das empresas cadastradas.
                </p>
              </div>
              {empresasSemVinculo.length > 0 && (
                <div className="dashboard-alerta-container">
                  <button
                    type="button"
                    className="dashboard-alerta-botao"
                    onClick={() => setAvisoVinculoAberto((aberto) => !aberto)}
                    title="Empresas sem documentos vinculados"
                  >
                    ⚠
                  </button>

                  {avisoVinculoAberto && (
                    <div className="dashboard-alerta-popover">
                      <div className="dashboard-alerta-cabecalho">
                        <div>
                          <span className="dashboard-alerta-kicker">
                            Configuração pendente
                          </span>

                          <h3>Empresas sem vínculo</h3>
                        </div>

                        <button
                          type="button"
                          className="dashboard-alerta-fechar"
                          onClick={() => setAvisoVinculoAberto(false)}
                        >
                          ×
                        </button>
                      </div>

                      <p className="dashboard-alerta-texto">
                        {empresasSemVinculo.length === 1
                          ? "Foi identificada 1 empresa sem documentos vinculados."
                          : `Foram identificadas ${empresasSemVinculo.length} empresas sem documentos vinculados.`}
                      </p>

                      <p className="dashboard-alerta-explicacao">
                        Essas empresas ainda não estão sendo consideradas no
                        controle de documentos.
                      </p>

                      <ul className="dashboard-alerta-lista">
                        {empresasSemVinculo.map((empresa) => (
                          <li key={empresa.id_cliente}>
                            {empresa.razao_social}
                          </li>
                        ))}
                      </ul>

                      <button
                        type="button"
                        className="dashboard-alerta-vincular"
                        onClick={() => {
                          setAvisoVinculoAberto(false);
                          onNavigate?.("empresas");
                        }}
                      >
                        Vincular agora
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="rel-acoes">
            <select
              className="dashboard-competencia"
              value={competencia}
              onChange={(e) => setCompetencia(e.target.value)}
              disabled={competencias.length === 0}
            >
              {competencias.length === 0 ? (
                <option value="">Nenhuma competência</option>
              ) : (
                competencias.map((item) => {
                  const [ano, mes] = item.competencia.split("-");

                  const nomeMes = new Date(
                    Number(ano),
                    Number(mes) - 1,
                    1,
                  ).toLocaleDateString("pt-BR", {
                    month: "long",
                    year: "numeric",
                  });

                  return (
                    <option key={item.competencia} value={item.competencia}>
                      {nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1)}
                    </option>
                  );
                })
              )}
            </select>
            <Configuracao competencia={competencia} />
            </div>
          </div>
        </section>

        <Armazenamento apiUrl={API_URL} />

        {/* Renderização condicional: loading → erro → conteúdo */}
        {loading ? (
          <div className="db-loading">
            <div className="db-spinner" />
            <p>Carregando dashboard...</p>
          </div>
        ) : erro ? (
          <div className="db-erro">
            <span>⚠</span>
            <p>{erro}</p>
          </div>
        ) : (
          <div className="db-wrapper">
            {/* Cards de resumo geral */}
            <section className="db-cards">
              <div className="db-card db-card--total">
                <span className="db-card-label">Total de obrigações</span>
                <span className="db-card-valor">{total}</span>
              </div>
              <div className="db-card db-card--enviado">
                <span className="db-card-label">Enviadas</span>
                <span className="db-card-valor">{enviados}</span>
              </div>
              <div className="db-card db-card--pendente">
                <span className="db-card-label">Pendentes</span>
                <span className="db-card-valor">{pendentes}</span>
              </div>
              <div className="db-card db-card--taxa">
                <span className="db-card-label">Taxa de envio</span>
                <span className="db-card-valor">{taxaPct}%</span>
                {/* Barra de progresso visual proporcional à taxa */}
                <div className="db-barra">
                  <div
                    className="db-barra-fill"
                    style={{ width: `${taxaPct}%` }}
                  />
                </div>
              </div>
            </section>

            <div className="db-grid">
              {/* Tabela de progresso por tipo de obrigação */}
              <section className="db-secao">
                <h2 className="db-secao-titulo">Por tipo de obrigação</h2>
                {obrigacoes.length === 0 ? (
                  <p className="db-vazio">Nenhuma obrigação encontrada.</p>
                ) : (
                  <table className="db-tabela">
                    <thead>
                      <tr>
                        <th>Tipo</th>
                        <th>Enviados</th>
                        <th>Pendentes</th>
                        <th>Progresso</th>
                      </tr>
                    </thead>
                    <tbody>
                      {obrigacoes.map((item) => {
                        // Percentual individual por tipo de obrigação
                        const enviadosItem = Number(item.enviados ?? 0);
                        const pendentesItem = Number(item.pendentes ?? 0);
                        const tot = enviadosItem + pendentesItem;
                        const pct =
                          tot > 0 ? Math.round((enviadosItem / tot) * 100) : 0;
                        return (
                          <tr
                            key={item.id_tipo_documento ?? item.nome}
                            className="dashboard-linha-clicavel"
                            onClick={() => abrirModalObrigacao(item)}
                          >
                            <td className="db-td-nome">{item.nome}</td>
                            <td className="db-td-env">{enviadosItem}</td>
                            <td className="db-td-pend">{pendentesItem}</td>
                            <td>
                              <div className="db-barra db-barra--inline">
                                <div
                                  className="db-barra-fill"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="db-pct">{pct}%</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>

              {/* Lista de progresso por empresa */}
              <section className="db-secao">
                <h2 className="db-secao-titulo">Por empresa</h2>
                {empresas.length === 0 ? (
                  <p className="db-vazio">Nenhuma empresa encontrada.</p>
                ) : (
                  <ul className="db-empresas">
                    {empresas.map((item) => {
                      const enviadosItem = Number(item.enviados ?? 0);
                      const pendentesItem = Number(item.pendentes ?? 0);

                      const tot = enviadosItem + pendentesItem;

                      const pct =
                        tot > 0 ? Math.round((enviadosItem / tot) * 100) : 0;
                      return (
                        <li
                          key={item.id_empresa ?? item.razao_social}
                          className="db-empresa db-item-clicavel"
                          onClick={() => abrirModalEmpresa(item)}
                        >
                          <div className="db-empresa-header">
                            <span className="db-empresa-nome">
                              {item.razao_social}
                            </span>
                            <span className="db-empresa-pct">{pct}%</span>
                          </div>
                          <div className="db-badges">
                            <span className="db-badge db-badge--env">
                              {enviadosItem} enviados
                            </span>

                            <span className="db-badge db-badge--pend">
                              {pendentesItem} pendentes
                            </span>
                          </div>
                          <div className="db-barra">
                            <div
                              className="db-barra-fill"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}
      </div>

      {modalDetalhe && (
        <div className="db-modal-overlay" onMouseDown={fecharModal}>
          <div
            className="db-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="db-modal-titulo"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="db-modal-header">
              <div>
                <span className="db-modal-kicker">
                  {modalDetalhe.tipo === "empresa"
                    ? "Detalhes da empresa"
                    : "Detalhes da obrigação"}
                </span>

                <h2 id="db-modal-titulo">{modalDetalhe.titulo}</h2>
              </div>

              <button
                type="button"
                className="db-modal-fechar"
                onClick={fecharModal}
                aria-label="Fechar modal"
              >
                ×
              </button>
            </div>

            <div className="db-modal-conteudo">
              {modalDetalhe.tipo === "empresa" ? (
                <>
                  <div className="db-modal-resumo">
                    <div>
                      <span>Enviados</span>
                      <strong className="db-modal-numero db-modal-numero--env">
                        {Number(
                          detalhesObrigacao?.resumo?.enviados ??
                            modalDetalhe.dados.enviados ??
                            0,
                        )}{" "}
                      </strong>
                    </div>

                    <div>
                      <span>Pendentes</span>
                      <strong className="db-modal-numero db-modal-numero--pend">
                        {Number(
                          detalhesObrigacao?.resumo?.pendentes ??
                            modalDetalhe.dados.pendentes ??
                            0,
                        )}{" "}
                      </strong>
                    </div>
                  </div>

                  {carregandoDetalhes ? (
                    <div className="db-modal-carregando">
                      <div className="db-spinner" />
                      <p>Carregando documentos...</p>
                    </div>
                  ) : erroDetalhes ? (
                    <div className="db-modal-erro">
                      <strong>Não foi possível carregar os documentos.</strong>
                      <span>{erroDetalhes}</span>
                    </div>
                  ) : detalhesEmpresa?.documentos?.length > 0 ? (
                    <div className="db-modal-lista-documentos">
                      {detalhesEmpresa.documentos.map((documento) => (
                        <div
                          key={documento.id_tipo_documento}
                          className={`db-modal-documento ${
                            documento.status === "ENVIADO"
                              ? "db-modal-documento--enviado"
                              : "db-modal-documento--pendente"
                          }`}
                        >
                          <div>
                            <strong>{documento.nome}</strong>

                            {documento.status === "ENVIADO" &&
                            documento.data_envio ? (
                              <span>
                                Enviado em{" "}
                                {new Date(
                                  documento.data_envio,
                                ).toLocaleDateString("pt-BR")}
                              </span>
                            ) : (
                              <span>Aguardando envio</span>
                            )}
                          </div>

                          <span
                            className={`db-modal-status ${
                              documento.status === "ENVIADO"
                                ? "db-modal-status--enviado"
                                : "db-modal-status--pendente"
                            }`}
                          >
                            {documento.status === "ENVIADO"
                              ? "Enviado"
                              : "Pendente"}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="db-modal-aviso">
                      Nenhum documento está vinculado a esta empresa.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <div className="db-modal-resumo">
                    <div>
                      <span>Empresas que enviaram</span>
                      <strong className="db-modal-numero db-modal-numero--env">
                        {Number(
                          detalhesEmpresa?.resumo?.enviados ??
                            modalDetalhe.dados.enviados ??
                            0,
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Empresas pendentes</span>
                      <strong className="db-modal-numero db-modal-numero--pend">
                        {Number(
                          detalhesEmpresa?.resumo?.pendentes ??
                            modalDetalhe.dados.pendentes ??
                            0,
                        )}
                      </strong>
                    </div>
                  </div>

                  {carregandoObrigacao ? (
                    <div className="db-modal-carregando">
                      <div className="db-spinner" />
                      <p>Carregando empresas...</p>
                    </div>
                  ) : erroObrigacao ? (
                    <div className="db-modal-erro">
                      <strong>Não foi possível carregar as empresas.</strong>
                      <span>{erroObrigacao}</span>
                    </div>
                  ) : detalhesObrigacao?.empresas?.length > 0 ? (
                    <div className="db-modal-lista-documentos">
                      {detalhesObrigacao.empresas.map((empresa) => (
                        <div
                          key={empresa.id_cliente}
                          className={`db-modal-documento ${
                            empresa.status === "ENVIADO"
                              ? "db-modal-documento--enviado"
                              : "db-modal-documento--pendente"
                          }`}
                        >
                          <div>
                            <strong>{empresa.razao_social}</strong>

                            {empresa.status === "ENVIADO" &&
                            empresa.data_envio ? (
                              <span>
                                Enviado em{" "}
                                {new Date(
                                  empresa.data_envio,
                                ).toLocaleDateString("pt-BR")}
                              </span>
                            ) : (
                              <span>Aguardando envio</span>
                            )}
                          </div>

                          <span
                            className={`db-modal-status ${
                              empresa.status === "ENVIADO"
                                ? "db-modal-status--enviado"
                                : "db-modal-status--pendente"
                            }`}
                          >
                            {empresa.status === "ENVIADO"
                              ? "Enviado"
                              : "Pendente"}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="db-modal-aviso">
                      Nenhuma empresa está vinculada a esta obrigação.
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="db-modal-footer">
              <button
                type="button"
                className="db-modal-botao"
                onClick={fecharModal}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
