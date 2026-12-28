import { useEffect, useState } from "react";
import { FaHdd, FaSyncAlt } from "react-icons/fa";

const niveis = { normal: "Normal", atencao: "Atenção", critico: "Crítico" };
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

function tamanho(bytes) {
  const unidades = ["B", "KB", "MB", "GB", "TB", "PB", "EB"];
  let i = 0;
  while (bytes >= 1024 && i < unidades.length - 1) {
    bytes /= 1024;
    i++;
  }
  return numero.format(bytes) + " " + unidades[i];
}

export default function Armazenamento({ apiUrl }) {
  const [cota, setCota] = useState(null);
  const [tentativa, setTentativa] = useState(0);
  const [estado, setEstado] = useState("carregando");

  useEffect(() => {
    const controller = new AbortController();
    async function consultar() {
      try {
        const token = JSON.parse(localStorage.getItem("authUser") || "null")?.token;
        if (!token) throw new Error();
        const resposta = await fetch(apiUrl.replace(/\/$/, "") + "/dashboard/armazenamento", {
          headers: { Authorization: "Bearer " + token },
          signal: controller.signal,
        });
        if (!resposta.ok) throw new Error();
        const dados = await resposta.json();
        if (!Number.isFinite(dados.usado)) throw new Error();
        if (!controller.signal.aborted) {
          setCota(dados);
          setEstado("pronto");
        }
      } catch {
        if (!controller.signal.aborted) setEstado("erro");
      }
    }
    consultar();
    return () => controller.abort();
  }, [apiUrl, tentativa]);

  const ocupado = estado === "carregando";
  return (
    <section className="db-cota" aria-label="Armazenamento da conta Google" data-nivel={cota?.nivel}>
      <div className="db-cota-titulo">
        <FaHdd aria-hidden="true" />
        <div>
          <h2>Armazenamento da conta Google</h2>
          <small>Inclui Drive, Gmail e Google Fotos</small>
        </div>
      </div>
      <div className="db-cota-dados" aria-live="polite" aria-busy={ocupado}>
        {estado === "erro" ? "Não foi possível consultar o espaço disponível." :
          !cota ? "Consultando armazenamento…" :
          cota.limite === null ? <span>{tamanho(cota.usado)} usados · Limite não informado pelo Google</span> :
          <>
            <div className="db-cota-numeros">
              <span>{tamanho(cota.usado)} de {tamanho(cota.limite)} usados</span>
              <strong>{numero.format(cota.percentual)}% · {niveis[cota.nivel]}</strong>
            </div>
            <progress aria-label="Armazenamento utilizado" value={Math.min(100, cota.percentual)} max="100" />
            <span>{tamanho(cota.livre)} livres</span>
          </>
        }
      </div>
      <button type="button" disabled={ocupado} onClick={() => {
        setEstado("carregando");
        setTentativa(valor => valor + 1);
      }}>
        <FaSyncAlt aria-hidden="true" />
        {ocupado ? "Consultando…" : estado === "erro" ? "Tentar novamente" : "Atualizar"}
      </button>
    </section>
  );
}
