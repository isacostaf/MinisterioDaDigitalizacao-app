import { NextResponse } from "next/server";
import { processPdfBuffer, buildOutputPdf } from "../../../lib/pdfProcessor";

export const runtime = "nodejs";
export const maxDuration = 60; // segundos — aumente no vercel.json/plano Pro se precisar de mais

export async function POST(req) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json(
        { error: "Nenhum arquivo foi enviado ao Ministério." },
        { status: 400 }
      );
    }

    if (file.type !== "application/pdf") {
      return NextResponse.json(
        { error: "Apenas arquivos PDF são aceitos por este órgão." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    if (buffer.length === 0) {
      return NextResponse.json({ error: "O arquivo enviado está vazio." }, { status: 400 });
    }

    const { fullText } = await processPdfBuffer(buffer);

    if (!fullText || !fullText.trim()) {
      return NextResponse.json(
        {
          error:
            "Não conseguimos identificar nenhum texto neste documento. Verifique a qualidade do scan e tente novamente.",
        },
        { status: 422 }
      );
    }

    const outputPdfBytes = await buildOutputPdf(fullText);
    const pdfBase64 = Buffer.from(outputPdfBytes).toString("base64");

    return NextResponse.json({
      text: fullText,
      pdfBase64,
    });
  } catch (err) {
    console.error("Erro ao processar PDF:", err);
    return NextResponse.json(
      {
        error:
          "O Ministério enfrentou um imprevisto burocrático ao processar seu PDF. Tente novamente em instantes.",
      },
      { status: 500 }
    );
  }
}
