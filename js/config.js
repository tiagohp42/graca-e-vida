/* =====================================================================
   CONFIGURAÇÃO DO SITE · Comunidade Graça e Vida
   ---------------------------------------------------------------------
   Este é o ÚNICO arquivo que você precisa mexer no dia a dia.

   COMO EDITAR PELO GITHUB:
   1. Abra github.com/tiagohp42/graca-e-vida › pasta js › config.js
   2. Clique no lápis (Edit this file)
   3. Mude só o que está entre aspas "assim" (ou o null)
   4. Clique em "Commit changes". Em 1 a 2 minutos o site atualiza.

   REGRAS PARA NÃO QUEBRAR O SITE:
   • Textos sempre entre aspas: "assim".
   • Cada item termina com vírgula.
   • Linhas que começam com // são só explicação. O site ignora.
   • Se algo der errado, volte a versão anterior em History no GitHub.
   ===================================================================== */

window.CGV_CONFIG = {

  /* -------------------------------------------------------------------
     1) WHATSAPP DA IGREJA
     Só números: 55 + DDD + número, sem espaço, traço ou parênteses.
       Certo:  "5542999998888"
       Errado: "(42) 99999-8888"
     Vazio "" = todos os botões de WhatsApp ficam escondidos, sem buraco no layout.
     Preenchido = aparece o ícone no rodapé, o botão "Fale conosco" e o botão
     "Quero participar de uma célula" passa a abrir uma conversa no WhatsApp.
     ------------------------------------------------------------------- */
  WHATSAPP: "5542991472626",

  /* -------------------------------------------------------------------
     2) INSTAGRAM DA IGREJA
     Só o nome do perfil, sem @ e sem link.
       Certo:  "comunidadegracaevida"
       Errado: "@comunidadegracaevida" ou "https://instagram.com/..."
     Vazio "" = ícone do Instagram escondido.
     ------------------------------------------------------------------- */
  INSTAGRAM: "",

  /* -------------------------------------------------------------------
     3) EVENTO EM DESTAQUE (topo da página Eventos)
     null = escondido (a página começa direto pela agenda).

     Para mostrar, apague o null e cole o modelo abaixo SEM as barras //:

     EVENTO_DESTAQUE: {
       titulo: "Chá de Primavera",
       descricao: "Uma tarde de acolhimento para mulheres, com louvor, Palavra e testemunhos.",
       data: "2026-12-13",            // ano-mês-dia
       horario: "15h",
       local: "Rua Independência, 259",
       vagas: 60,                      // número sem aspas, ou null para não mostrar
       arte: "img/eventos/cha.jpg"     // ou null para usar o fundo dourado
     },

     A arte fica melhor na horizontal (1200 × 800). Envie para a pasta img/eventos.
     O evento entra sozinho como primeira opção do formulário de inscrição.
     Quando o evento passar, volte para null.
     ------------------------------------------------------------------- */
  EVENTO_DESTAQUE: null,

  /* -------------------------------------------------------------------
     4) CÉLULAS (seção "A igreja também acontece nas casas", na página inicial)
     Vazio [] = aparecem 3 cartões de apresentação (Toda semana, Perto de você,
     Para todos). Preenchido = aparece a lista das células.
     Por segurança das famílias, NÃO coloque o endereço da casa: só o bairro.
     Modelo (uma linha por célula, com vírgula no fim, SEM as barras //):

       { dia: "Terça", horario: "20h", bairro: "Centro", lider: "Nome do líder", publico: "Casais" },

     lider e publico são opcionais (pode deixar "").
     ------------------------------------------------------------------- */
  CELULAS: [
    // { dia: "Segunda", horario: "20h", bairro: "Centro", lider: "", publico: "" },
    // { dia: "Quarta", horario: "19h30", bairro: "Jardim Alegre", lider: "", publico: "Jovens" },
  ],

  /* -------------------------------------------------------------------
     5) LIDERANÇA (seção "Pessoas que cuidam de pessoas", na página inicial)
     foto: coloque a foto na pasta img/lideranca e escreva o caminho,
           ex.: "img/lideranca/nelson.jpg". Foto quadrada, de rosto, 400 × 400.
           Sem foto ("") = aparece um círculo dourado com as iniciais.
     frase: uma frase curta de boas-vindas DITA pela pessoa (opcional, pode ficar "").
     Lista vazia [] = a seção fica escondida.
     ------------------------------------------------------------------- */
  LIDERANCA: [
    { nome: "Nelson Davi de Souza", funcao: "Presidente", foto: "img/lideranca/nelson.jpg", frase: "" },
    // { nome: "Nome do pastor", funcao: "Pastor", foto: "img/lideranca/pastor.jpg", frase: "Seja bem-vindo à nossa casa." },
  ],

  /* -------------------------------------------------------------------
     6) MISSÃO MOÇAMBIQUE (aba Missões)
     Tudo aqui é opcional: o que ficar vazio usa um texto padrão ou some.

     FOTOS: não precisa mexer aqui. Coloque as fotos no Google Drive, na pasta
     "Graça e Vida · Missão Moçambique › Fotos (aparecem no site)".
     Elas aparecem sozinhas na galeria (as mais novas primeiro).
     Cartas e notícias em PDF ou Docs vão na pasta "Notícias do campo".
     ------------------------------------------------------------------- */
  MISSAO: {
    // Cidade ou região onde a missão atua. Ex.: "Nampula". Vazio = só "Moçambique".
    cidade: "",

    // Ano em que a igreja começou a apoiar a missão. Ex.: "2019". Vazio = não aparece.
    desde: "",

    // Texto da seção "A missão". Cada parágrafo entre aspas, separados por vírgula.
    // Vazio [] = usa um texto padrão sobre a missão.
    texto: [
      "A Igreja Graça e Vida desenvolve um trabalho missionário em Moçambique, com o propósito de levar cuidado, amor e esperança às crianças e famílias da comunidade.",
      "Semanalmente, enviamos recursos financeiros para garantir que as crianças tenham alimentação. Já adquirimos um terreno no local e montamos uma tenda, que se tornou um espaço de acolhimento e assistência.",
      "Todos os sábados, as crianças se reúnem nesse espaço para receber alimentação e cuidado.",
      "É um projeto que cresce por meio da fé, da solidariedade e do compromisso de servir ao próximo, levando o amor de Deus de forma prática.",
    ],

    // Foto de capa do topo da página (horizontal, 1920 × 1080). Coloque em img/missao/.
    // Vazio = fundo escuro com dourado.
    // Pode ser uma foto do site (img/missao/capa.jpg) ou um link de foto do Drive.
    capa: "https://drive.google.com/thumbnail?id=1llm514qSRTPuAHCiWIAXnt8NyCQxnNgI&sz=w1920",

    // Missionários: mesmo modelo da liderança. Foto quadrada em img/missao/.
    missionarios: [
      // { nome: "Nome do missionário", funcao: "Missionário em Moçambique", foto: "img/missao/nome.jpg", frase: "" },
    ],

    // Vídeos do YouTube: cole o link de cada vídeo entre aspas.
    // Vazio [] = aparece um botão para o canal da igreja.
    videos: [
      // "https://www.youtube.com/watch?v=XXXXXXXXXXX",
    ]
  },

  /* -------------------------------------------------------------------
     7) PIX DA MISSÃO (diferente do PIX da igreja!)
     chave: exatamente como o banco aceita (CNPJ/CPF só números, celular com +55).
     tipo: "CNPJ", "CPF", "E-mail", "Celular" ou "Chave aleatória".
     favorecido: o nome que aparece no app do banco na hora de pagar.
     qrcode: imagem do QR Code da missão em img/missao/ (opcional). Vazio = sem QR.
     Chave vazia "" = no lugar do PIX aparece "Fale com a gente pelo WhatsApp".
     ------------------------------------------------------------------- */
  MISSAO_PIX: {
    chave: "socialgracaevida@gmail.com",
    tipo: "E-mail",
    favorecido: "Comunidade Graça e Vida",
    banco: "Cora",
    qrcode: "img/missao/qr-pix-missao.png"
  },

  /* -------------------------------------------------------------------
     8) META DA MISSÃO (barra de progresso, opcional)
     null = escondida. Para mostrar, troque null por:
       MISSAO_META: { titulo: "Meta de dezembro", valor: 3000, arrecadado: 1850 },
     Números sem R$, sem ponto e sem aspas. Atualize o "arrecadado" quando quiser.
     ------------------------------------------------------------------- */
  MISSAO_META: null,

  /* ===================================================================
     DAQUI PARA BAIXO, NORMALMENTE NÃO PRECISA MUDAR
     =================================================================== */

  // Banco de dados (Neon). Formulários, mural de oração e área da equipe (/admin/) usam estes endereços.
  NEON_API_URL: "https://br-wild-tooth-bdylubb6-api.compute.c-8.us-east-2.aws.neon.tech",
  NEON_REALTIME_URL: "wss://ep-broad-waterfall-bdztexep.rt.c-8.us-east-2.aws.neon.tech/",
  // Notificações do app (Web Push): chave PÚBLICA VAPID (a privada fica só no servidor)
  VAPID_PUBLIC_KEY: "BLZxloiZ6CekR7dxYG_Pb3qHHRzVQ0bT3Cusl1RL0b9y95DAYtZtzjzkJxS2epSduw_5kz11ljWKGL8zEW9bfCc",
  NEON_AUTH_URL: "https://ep-broad-waterfall-bdztexep.neonauth.c-8.us-east-2.aws.neon.tech/neondb/auth",

  // Endereço do Apps Script (Google Drive e YouTube: lições, vídeos e fotos da missão).
  API_URL: "https://script.google.com/macros/s/AKfycbwEMeMkc7tPxRM8a7X2yNjSmogg0YdeWbmdO3ZacwtbJxfda6yNQ02peNfKhdYO24Vq/exec",

  // Canal do YouTube.
  YOUTUBE_CANAL_ID: "UCH6nQKrkyuLB1iAqDx9J9Yw",
  YOUTUBE_URL: "https://www.youtube.com/@comunidadegracaevida7481",

  // Chave PIX (CNPJ só com números).
  PIX: "27113399000173",

  // Pasta da missão no Google Drive (fotos e notícias).
  PASTA_MISSAO: "https://drive.google.com/drive/folders/1EPecycKJR2bqeudEbWjwHgC4jMRsKiaf",

  // Pasta das lições de célula no Google Drive.
  PASTA_LICOES: "https://drive.google.com/drive/folders/1ofXFlIZYoNSRi8tky22x3-08ZdLuSXdG",

  // Lições de célula do mês, guardadas no próprio site (pasta downloads/licoes/AAAA-MM).
  // semana: a segunda-feira da semana em que a lição vale (AAAA-MM-DD).
  // Na página Materiais das células, a lição da semana de hoje aparece em destaque e o mês fica listado.
  // Semana sem lição aqui = a página mostra a mais recente da pasta do Google Drive, como antes.
  LICOES_DO_MES: [
    { semana: "2026-11-30", titulo: "Estudo 319 · Memória de Gratidão", arquivo: "downloads/licoes/2026-12/estudo-319-memoria-de-gratidao.pdf" },
    { semana: "2026-12-07", titulo: "Estudo 320 · Não se esqueça!", arquivo: "downloads/licoes/2026-12/estudo-320-nao-se-esqueca.pdf" },
    { semana: "2026-12-14", titulo: "Estudo 321 · Permanecer e Agradecer", arquivo: "downloads/licoes/2026-12/estudo-321-permanecer-e-agradecer.pdf" },
    { semana: "2026-12-21", titulo: "Estudo 322 · Gratidão e Esperança!", arquivo: "downloads/licoes/2026-12/estudo-322-gratidao-e-esperanca.pdf" },
    { semana: "2026-12-28", titulo: "Estudo 323 · Lembre-se do seu Senhor", arquivo: "downloads/licoes/2026-12/estudo-323-lembre-se-do-seu-senhor.pdf" },
  ],

  // Horário do culto ao vivo (0 = domingo). O player aparece 15 min antes do início.
  AO_VIVO: { diaDaSemana: 0, inicio: "19:00", fim: "21:00" }
};
