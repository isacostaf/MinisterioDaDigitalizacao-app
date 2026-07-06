import "./globals.css";

export const metadata = {
  title: "Ministério da Digitalização",
  description:
    "Órgão oficial (não oficial) que converte PDFs escaneados em texto perfeito. Gratuito, para sempre.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR">
      <body>
        <div className="aura-bg" aria-hidden="true">
          <span className="blob blob-1" />
          <span className="blob blob-2" />
          <span className="blob blob-3" />
          <span className="blob blob-4" />
          <div className="grain" />
        </div>
        <div className="page-shell">{children}</div>
      </body>
    </html>
  );
}
