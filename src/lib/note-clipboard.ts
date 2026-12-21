import { readNoteDocument, noteDocumentHtml } from "./note-document";

export const MAX_NOTE_BODY_CHARS = 250_000;
export const MAX_IMPORT_FILE_BYTES = 500_000;

export async function copyNoteContent(body: string): Promise<boolean> {
  try {
    const note = readNoteDocument(body);
    if (!note) {
      await navigator.clipboard.writeText(body);
      return true;
    }
    const html = noteDocumentHtml(note);
    const parsed = new DOMParser().parseFromString(html, "text/html");
    parsed.querySelectorAll("th,td").forEach((cell) => cell.append("\t"));
    parsed
      .querySelectorAll("p,h1,h2,h3,h4,h5,h6,pre,li,tr,blockquote")
      .forEach((block) => block.append("\n"));
    parsed.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    const text = parsed.body.textContent || "";
    if (typeof ClipboardItem !== "undefined") {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
    } else {
      await navigator.clipboard.writeText(text);
    }
    return true;
  } catch {
    return false;
  }
}

export async function readImportedNoteFile(file: File): Promise<{
  title: string;
  body: string;
  filename: string;
}> {
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new Error(
      "Ukuran file terlalu besar (maksimal 500 KB). Ringkas atau pecah dokumen terlebih dahulu.",
    );
  }
  const lower = file.name.toLowerCase();
  const isSupported =
    lower.endsWith(".md") ||
    lower.endsWith(".markdown") ||
    lower.endsWith(".txt") ||
    file.type.startsWith("text/");
  if (!isSupported) {
    throw new Error(
      "Format file belum didukung. Gunakan file Markdown (.md) atau teks (.txt).",
    );
  }
  const raw = (await file.text()).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!raw.trim()) {
    throw new Error("File kosong. Pilih file MoM atau catatan yang berisi teks.");
  }
  if (raw.length > MAX_NOTE_BODY_CHARS) {
    throw new Error(
      "Isi file terlalu panjang (maksimal 250.000 karakter).",
    );
  }
  const titleFromFile = file.name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return {
    title: titleFromFile || "Catatan baru",
    body: raw,
    filename: file.name,
  };
}
