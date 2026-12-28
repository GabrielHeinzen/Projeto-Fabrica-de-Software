import './Informacoes.css';

const paginas = {
  sobre: {
    titulo: 'Sistema Contábil',
    resumo: 'O escritório acompanha as obrigações de cada empresa e consulta os documentos enviados por mês de referência.',
    secoes: [
      ['Como funciona', 'A equipe seleciona a empresa e a competência, confere os documentos necessários e registra cada entrega. Quando a obrigação exige um anexo, é possível enviar um PDF ou uma imagem JPEG.'],
      ['Por que usamos o Google Drive?', 'O responsável pelo escritório conecta uma conta do Google Drive para guardar os anexos. O sistema organiza os arquivos por empresa, ano e mês e permite que a equipe volte a consultar ou baixar cada documento.'],
      ['Quem tem acesso?', 'Todos os contadores com cadastro ativo no sistema podem consultar os anexos de todas as empresas do escritório. A integração usa a permissão drive.file, limitada aos arquivos criados pelo aplicativo ou compartilhados explicitamente com ele.'],
    ],
  },
  privacidade: {
    titulo: 'Política de Privacidade',
    resumo: 'Esta política descreve como o Sistema Contábil trata os dados da equipe, das empresas e da conta do Google Drive conectada ao sistema.',
    secoes: [
      ['Dados e finalidades', 'Usamos nome, e-mail e dados de cadastro para identificar os usuários. O sistema relaciona a empresa, o tipo de documento, a competência, a data e o status de cada envio para acompanhar as obrigações do escritório. Os anexos podem conter dados pessoais e fiscais.'],
      ['Acesso ao Google Drive', 'Com a autorização do titular da conta, o sistema usa o escopo drive.file para localizar e criar pastas, salvar anexos e recuperar arquivos e seus metadados para consulta e download. A permissão se limita aos itens criados pelo aplicativo ou autorizados para ele. O sistema usa esses dados para organizar e disponibilizar os documentos, sem venda ou uso para publicidade.'],
      ['Armazenamento e acesso', 'A interface é hospedada na Vercel. O servidor no Render processa os arquivos e usa credenciais mantidas no servidor para acessar o Google Drive. O TiDB armazena os cadastros e os registros de envio, incluindo o nome original e o identificador do arquivo. O conteúdo do anexo fica no Drive da conta conectada.'],
      ['Proteção e compartilhamento', 'A comunicação com o Drive usa HTTPS. O servidor verifica a sessão e o cadastro do contador para enviar, listar ou abrir anexos. Todos os contadores ativos do escritório têm acesso a todas as empresas. O titular da conta Google também pode acessar os arquivos diretamente e deve revisar as permissões de compartilhamento das pastas.'],
      ['Conservação e exclusão', 'Os documentos e registros permanecem armazenados até a remoção pelo responsável. Não há exclusão automática por idade. O escritório deve avaliar os prazos de guarda aplicáveis antes de excluir dados. Apagar um arquivo no Drive não remove automaticamente seu registro no sistema.'],
      ['Solicitações e contato', 'Para solicitar acesso, correção ou exclusão, procure o responsável do escritório que forneceu o acesso ou use o e-mail de suporte indicado na tela de autorização do Google. Informe a empresa, a competência e o tipo de documento. Não envie senhas ou tokens.'],
    ],
  },
  termos: {
    titulo: 'Termos de Uso',
    resumo: 'O Sistema Contábil é uma ferramenta de uso interno para organizar obrigações e documentos das empresas atendidas pelo escritório.',
    secoes: [
      ['Acesso à conta', 'Use sua conta individual e mantenha as credenciais em sigilo. Informe o responsável pelo escritório se suspeitar de acesso indevido. O cadastro permite consultar documentos de todas as empresas atendidas.'],
      ['Envio de documentos', 'Envie somente arquivos que tenha autorização para tratar. Confira a empresa, a competência e o conteúdo antes de confirmar. Em ambiente de teste, utilize apenas dados fictícios.'],
      ['Conferência e guarda', 'O registro de um envio no sistema não comprova pagamento nem entrega de uma obrigação ao órgão competente. Cabe à equipe conferir os comprovantes e manter cópias de segurança dos documentos necessários.'],
      ['Disponibilidade', 'A consulta aos anexos depende do acesso à conta conectada e da disponibilidade do Google Drive. Se um arquivo não abrir, entre em contato com o responsável pelo sistema antes de reenviá-lo.'],
    ],
  },
};

export default function Informacoes({ pagina }) {
  const { titulo, resumo, secoes } = paginas[pagina];
  return (
    <main className="contabil-info" lang="pt-BR">
      <title>{titulo} | C2R Contabilidade</title>
      <header>
        <a href="/sobre">C2R Contabilidade</a>
        <a href="/Login">Acessar sistema →</a>
      </header>
      <article>
        <h1>{titulo}</h1>
        <p>{resumo}</p>
        {secoes.map(([nome, texto]) => (
          <section key={nome}><h2>{nome}</h2><p>{texto}</p></section>
        ))}
        {pagina === 'privacidade' && (
          <p>O titular pode <a href="https://myaccount.google.com/connections">revogar a autorização na Conta Google</a>. Isso interrompe o acesso pelo sistema e preserva os arquivos no Drive.</p>
        )}
      </article>
      <nav aria-label="Informações do sistema">
        <a href="/sobre">Sobre</a>
        <a href="/privacidade">Política de Privacidade</a>
        <a href="/termos">Termos de Uso</a>
      </nav>
    </main>
  );
}
