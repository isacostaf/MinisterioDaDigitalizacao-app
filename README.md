# 🟢 Ministério da Digitalização

Aplicação Next.js que recebe um PDF **misto** (páginas de texto nativo + páginas
escaneadas/imagem) e devolve um único texto "limpo", reconstruindo indentação e
parágrafos, com opção de visualizar na página e baixar como um novo PDF.

100% gratuito para rodar: nenhuma API paga, nenhuma chave de API, nenhum
serviço externo. Todo o OCR roda **dentro da própria função serverless**,
usando Tesseract.js (WebAssembly) com o modelo de português já incluído no
projeto (`/tessdata`).

---

## Como funciona

1. O usuário envia um PDF pelo navegador (`app/page.js`).
2. A rota `app/api/process/route.js` recebe o arquivo e chama
   `lib/pdfProcessor.js`, que:
   - Abre o PDF com `pdfjs-dist` (build "legacy", pensado para Node).
   - Para cada página, tenta extrair o texto nativo (`getTextContent`).
     - Se a página tiver texto suficiente → reconstrói linhas, indentação e
       parágrafos a partir da posição (x, y) de cada fragmento de texto.
     - Se a página tiver pouco/nenhum texto (ou seja, é uma imagem escaneada)
       → renderiza a página como PNG (via `@napi-rs/canvas`) e roda OCR local
       com `tesseract.js` (idioma português).
   - Junta o texto de todas as páginas, na ordem original.
3. O texto final é usado para gerar um novo PDF (`pdf-lib`, fonte
   monoespaçada Courier — isso ajuda a preservar recuos e alinhamentos).
4. O front-end mostra o texto na tela e permite baixar o PDF gerado.

Nada é salvo em disco/banco de dados: tudo acontece na memória da própria
requisição.

---

## Rodando localmente

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`.

## Deploy na Vercel (gratuito)

1. Suba este projeto para um repositório no GitHub/GitLab/Bitbucket.
2. Na Vercel, clique em **New Project** e importe o repositório.
3. Framework Preset: **Next.js** (detectado automaticamente).
4. Não é necessária nenhuma variável de ambiente.
5. Deploy 🎉

O plano gratuito (Hobby) da Vercel é suficiente. A rota `/api/process` já
está configurada com `maxDuration = 60` segundos
(`app/api/process/route.js`), o teto disponível no plano Hobby. Se você
migrar para o plano Pro, pode aumentar esse valor para PDFs muito grandes com
várias páginas escaneadas.

---

## ⚠️ Limitações importantes (leia antes de prometer "zero erros" pra alguém)

- **OCR nunca é 100% infalível.** Mesmo as melhores engines do mercado erram
  em scans de baixa qualidade, fotos tortas, fontes manuscritas ou papel
  amassado. O Tesseract.js aqui usado é gratuito e roda localmente, mas não
  tem a mesma acurácia de serviços pagos de OCR (Google Vision, AWS Textract
  etc.). Nos testes com scans limpos e bem escaneados, a precisão fica muito
  alta — em scans ruins, revise o resultado antes de confiar cegamente nele.
- **Reconstrução de layout é heurística.** A indentação e os parágrafos são
  inferidos a partir da posição dos textos na página. Funciona bem para
  documentos de coluna única (cartas, ofícios, contratos, atas). Layouts em
  múltiplas colunas, tabelas complexas ou diagramação de revista podem sair
  com a ordem de leitura um pouco diferente do original.
- **Tempo de processamento.** Cada página escaneada roda OCR (mais lento que
  ler texto nativo). PDFs muito grandes e cheios de páginas escaneadas podem
  se aproximar do limite de tempo da função serverless — nesse caso, considere
  dividir o PDF antes de enviar, ou usar o plano Pro da Vercel.
- **Tamanho de upload.** Funções serverless da Vercel têm limite de payload
  (por padrão ~4,5 MB no plano Hobby para o corpo da requisição). PDFs muito
  grandes/pesados podem precisar de compressão antes do upload.

---

## Estrutura do projeto

```
app/
  layout.js          -> layout raiz + fundo animado (aura verde)
  globals.css         -> estilos globais e animação do fundo
  page.js             -> página única (upload, loading, resultado)
  page.module.css      -> estilos da página
  api/process/route.js -> endpoint que recebe o PDF e devolve texto + PDF
lib/
  pdfProcessor.js      -> toda a lógica de extração de texto, OCR e geração do PDF final
tessdata/
  por.traineddata.gz   -> modelo de OCR em português (Tesseract), incluso no projeto
```

## Personalização rápida

- **Cores do fundo animado:** `app/globals.css`, classes `.blob-1` a `.blob-4`.
- **Textos engraçadinhos de carregamento:** `LOADING_MESSAGES` em `app/page.js`.
- **Sensibilidade para decidir "página é texto ou é scan":** constante
  `TEXT_PAGE_MIN_CHARS` em `lib/pdfProcessor.js` (quanto menor, mais páginas
  serão tratadas como "texto nativo" mesmo tendo pouco conteúdo).
- **Qualidade do OCR x velocidade:** constante `OCR_RENDER_SCALE` em
  `lib/pdfProcessor.js` (quanto maior, melhor a leitura e mais lento o
  processamento).
- **Fonte do PDF de saída:** em `buildOutputPdf`, troque `StandardFonts.Courier`
  por `StandardFonts.Helvetica` se preferir uma leitura mais "bonita" (só que
  perde um pouco a fidelidade de indentação, já que deixa de ser monoespaçada).
# MinisterioDaDigitalizacao-app
