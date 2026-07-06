/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Garante que os pacotes nativos/pesados usados no OCR fiquem de fora do bundle
  // do webpack e sejam resolvidos normalmente em tempo de execução na função serverless.
  experimental: {
    serverComponentsExternalPackages: [
      "pdfjs-dist",
      "@napi-rs/canvas",
      "tesseract.js",
      "pdf-lib"
    ],
    // Esses arquivos são lidos via fs em tempo de execução (não via import/require
    // estático), então o rastreador de arquivos da Vercel não os detectaria sozinho.
    outputFileTracingIncludes: {
      "/api/process": [
        "./tessdata/**",
        "./node_modules/pdfjs-dist/standard_fonts/**",
        "./node_modules/tesseract.js-core/**"
      ]
    }
  }
};

export default nextConfig;
