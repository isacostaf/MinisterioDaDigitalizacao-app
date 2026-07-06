"use client";

import { useCallback, useRef, useState, useEffect } from "react";
import styles from "./page.module.css";

const LOADING_MESSAGES = [
  "Convocando os escribas do Ministério...",
  "Decifrando a caligrafia do scanner...",
  "Recrutando estagiários para ler nas entrelinhas...",
  "Carimbando cada parágrafo com muito carinho...",
  "Traduzindo tinta borrada em texto de verdade...",
  "Organizando os arquivos em 3 vias, como manda a lei...",
];

export default function Home() {
  const [status, setStatus] = useState("idle"); // idle | loading | done | error
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [resultText, setResultText] = useState("");
  const [pdfBase64, setPdfBase64] = useState("");
  const [loadingMsg, setLoadingMsg] = useState(LOADING_MESSAGES[0]);
  const inputRef = useRef(null);

  useEffect(() => {
    if (status !== "loading") return;
    let i = 0;
    const id = setInterval(() => {
      i = (i + 1) % LOADING_MESSAGES.length;
      setLoadingMsg(LOADING_MESSAGES[i]);
    }, 2600);
    return () => clearInterval(id);
  }, [status]);

  const handleFile = (f) => {
    if (!f) return;
    if (f.type !== "application/pdf") {
      setErrorMsg("Apenas arquivos PDF são aceitos por este Ministério.");
      return;
    }
    setErrorMsg("");
    setFile(f);
  };

  const onDrop = useCallback((e) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    handleFile(f);
  }, []);

  const processFile = async () => {
    if (!file) return;
    setStatus("loading");
    setErrorMsg("");
    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/process", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Falha ao processar o documento.");
      }

      const data = await res.json();
      setResultText(data.text || "");
      setPdfBase64(data.pdfBase64 || "");
      setStatus("done");
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || "Algo deu errado no Ministério. Tente novamente.");
      setStatus("error");
    }
  };

  const downloadPdf = () => {
    if (!pdfBase64) return;
    const byteChars = atob(pdfBase64);
    const byteNumbers = new Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) {
      byteNumbers[i] = byteChars.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    const blob = new Blob([byteArray], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const originalName = file?.name?.replace(/\.pdf$/i, "") || "documento";
    a.href = url;
    a.download = `${originalName}-digitalizado.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setStatus("idle");
    setFile(null);
    setResultText("");
    setPdfBase64("");
    setErrorMsg("");
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <main className={styles.container}>
      <span className={styles.stamp}>Órgão 100% fictício • 100% gratuito</span>
      <h1 className={styles.title}>Ministério da Digitalização</h1>
      <p className={styles.subtitle}>
        Envie aquele PDF meio escaneado, meio digitado, que ninguém mais quer ler.
        Nós devolvemos <b>tudo em texto perfeito</b>, prontinho pra visualizar ou baixar.
        Sem burocracia, sem custo, sem fila de atendimento.
      </p>

      {(status === "idle" || status === "error") && (
        <>
          <div
            className={`${styles.card} ${dragging ? styles.dragging : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className={styles.iconWrap}>📠</div>
            <p className={styles.dropText}>Arraste seu PDF aqui</p>
            <p className={styles.dropHint}>ou clique no botão abaixo (protocolo mais rápido)</p>

            <input
              ref={inputRef}
              type="file"
              accept="application/pdf"
              className={styles.fileInput}
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            <button
              type="button"
              className={styles.chooseBtn}
              onClick={() => inputRef.current?.click()}
            >
              Selecionar PDF
            </button>

            {file && <div className={styles.fileName}>📄 {file.name}</div>}

            {errorMsg && <div className={styles.error}>{errorMsg}</div>}

            <div>
              <button
                type="button"
                className={styles.processBtn}
                disabled={!file}
                onClick={processFile}
              >
                Protocolar e digitalizar
              </button>
            </div>
          </div>
          <p className={styles.footerNote}>
            Dica: quanto melhor a qualidade do scan, mais preciso fica o resultado.
            Este Ministério faz o possível — e um pouco mais — mas não garante milagres
            em documentos borrados ou de cabeça pra baixo.
          </p>
        </>
      )}

      {status === "loading" && (
        <div className={styles.loadingWrap}>
          <div className={styles.spinner} />
          <p className={styles.loadingText}>{loadingMsg}</p>
        </div>
      )}

      {status === "done" && (
        <div className={styles.resultWrap}>
          <div className={styles.resultHeader}>
            <span className={styles.resultTitle}>Documento digitalizado ✅</span>
            <div className={styles.actions}>
              <button className={styles.downloadBtn} onClick={downloadPdf}>
                Baixar PDF
              </button>
              <button className={styles.resetBtn} onClick={reset}>
                Novo documento
              </button>
            </div>
          </div>
          <div className={styles.textBox}>{resultText}</div>
        </div>
      )}
    </main>
  );
}
