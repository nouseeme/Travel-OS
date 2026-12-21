"use client";

import { useRef, useState, type ReactNode } from "react";
import {
  Check,
  Copy,
  FileUp,
  Save,
  Trash2,
  LayoutTemplate,
} from "lucide-react";
import { RichEditor } from "./rich-editor";
import { Markdown } from "./markdown";
import { Button } from "./ui/button";
import {
  copyNoteContent,
  readImportedNoteFile,
} from "@/lib/note-clipboard";

export type NoteTemplateOption = {
  id: string;
  name: string;
  content: string;
};

export type NoteCanvasProps = {
  editorKey?: string;
  title: string;
  onTitleChange?: (value: string) => void;
  titleLabel?: string;
  titlePlaceholder?: string;
  titleMaxLength?: number;
  body: string;
  onBodyChange?: (value: string) => void;
  bodyLabel?: string;
  editable: boolean;
  editing?: boolean;
  busy?: boolean;
  dirty?: boolean;
  onSave?: () => void | Promise<void>;
  saveLabel?: string;
  saveDisabled?: boolean;
  saveVariant?: "icon" | "button";
  onCancel?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  metadata?: ReactNode;
  shareControl?: ReactNode;
  headerActions?: ReactNode;
  templates?: NoteTemplateOption[];
  templateLabel?: string;
  onApplyTemplate?: (template: NoteTemplateOption, mode: "replace" | "append") => void;
  templateDisabled?: boolean;
  allowAppendTemplate?: boolean;
  allowImport?: boolean;
  onImportComplete?: (imported: { title: string; body: string; filename: string }) => void;
  asForm?: boolean;
  hideTitle?: boolean;
  className?: string;
};

export function NoteCanvas({
  editorKey,
  title,
  onTitleChange,
  titleLabel = "Judul note",
  titlePlaceholder = "Judul catatan atau MoM…",
  titleMaxLength = 200,
  body,
  onBodyChange,
  bodyLabel = "Isi note",
  editable,
  editing = editable,
  busy = false,
  dirty = false,
  onSave,
  saveLabel = "Simpan notes",
  saveDisabled = false,
  saveVariant = "icon",
  onCancel,
  onDelete,
  deleteLabel = "Hapus note",
  metadata,
  shareControl,
  headerActions,
  templates = [],
  templateLabel,
  onApplyTemplate,
  templateDisabled = false,
  allowAppendTemplate = false,
  allowImport = true,
  onImportComplete,
  asForm = false,
  hideTitle = false,
  className = "",
}: NoteCanvasProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedTemplate, setSelectedTemplate] = useState("");
  const [templateMode, setTemplateMode] = useState<"append" | "replace">(
    allowAppendTemplate ? "append" : "replace",
  );
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "error" | "info";
    text: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const isEditing = editable && editing;

  async function handleFile(file: File | undefined) {
    if (!file || !isEditing || busy) return;
    setFeedback(null);
    try {
      const imported = await readImportedNoteFile(file);
      if (
        body.trim() &&
        !confirm(`Ganti isi catatan dengan file "${imported.filename}"?`)
      ) {
        return;
      }
      if (onImportComplete) {
        onImportComplete(imported);
      } else {
        if (
          onTitleChange &&
          (!title.trim() || title.trim() === "Catatan baru")
        ) {
          onTitleChange(imported.title);
        }
        onBodyChange?.(imported.body);
      }
      setFeedback({
        tone: "info",
        text: `File "${imported.filename}" dimuat. Klik simpan untuk menyimpan perubahan.`,
      });
    } catch (error) {
      setFeedback({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Gagal membaca file MoM.",
      });
    }
  }

  async function handleCopy() {
    setCopied(false);
    const ok = await copyNoteContent(body);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      setFeedback({
        tone: "error",
        text: "Clipboard tidak tersedia. Salin teks secara manual.",
      });
    }
  }

  function handleApplyTemplate(templateId: string) {
    const picked = templates.find((t) => t.id === templateId);
    if (!picked || !onApplyTemplate) return;
    if (allowAppendTemplate) {
      if (
        confirm(
          "Terapkan template? Replace mengganti seluruh notes; Append menambah salinan baru.",
        )
      ) {
        onApplyTemplate(picked, templateMode);
        setSelectedTemplate("");
      }
      return;
    }
    if (!body.trim() || confirm("Ganti isi dokumen dengan template ini?")) {
      onApplyTemplate(picked, "replace");
      setSelectedTemplate("");
    }
  }

  const showToolbar =
    isEditing &&
    (allowImport ||
      (templates.length > 0 && Boolean(onApplyTemplate)) ||
      dirty);

  const content = (
    <div
      className={`note-canvas ${dragOver ? "drag-over" : ""} ${className}`.trim()}
      onDragOver={
        isEditing && allowImport
          ? (e) => {
              if (e.dataTransfer.types.includes("Files")) {
                e.preventDefault();
                setDragOver(true);
              }
            }
          : undefined
      }
      onDragLeave={
        isEditing && allowImport ? () => setDragOver(false) : undefined
      }
      onDrop={
        isEditing && allowImport
          ? (e) => {
              e.preventDefault();
              setDragOver(false);
              void handleFile(e.dataTransfer.files?.[0]);
            }
          : undefined
      }
    >
      {!hideTitle && (
        <div className="note-title-row">
          {isEditing && onTitleChange ? (
            <input
              className="note-title"
              aria-label={titleLabel}
              placeholder={titlePlaceholder}
              required
              maxLength={titleMaxLength}
              disabled={busy}
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          ) : (
            <h3 className="note-title">{title}</h3>
          )}
          {isEditing && onSave && saveVariant === "icon" && (
            <button
              type={asForm ? "submit" : "button"}
              className={`icon-button ${dirty ? "note-save-dirty" : ""}`}
              aria-label={saveLabel}
              title={saveLabel}
              disabled={saveDisabled || busy}
              onClick={asForm ? undefined : () => void onSave()}
            >
              <Save size={15} />
            </button>
          )}
          {isEditing && onSave && saveVariant === "button" && (
            <Button
              type={asForm ? "submit" : "button"}
              size="sm"
              disabled={saveDisabled || busy}
              onClick={asForm ? undefined : () => void onSave()}
            >
              <Save size={14} />
              {saveLabel}
            </Button>
          )}
          {isEditing && onCancel && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={onCancel}
            >
              Batal
            </Button>
          )}
          {headerActions}
          {shareControl}
          {isEditing && onDelete && (
            <button
              type="button"
              className="icon-button negative"
              aria-label={deleteLabel}
              title={deleteLabel}
              disabled={busy}
              onClick={onDelete}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      )}

      {metadata && <div className="note-meta-bar">{metadata}</div>}

      {showToolbar && (
        <div className="note-action-bar" role="toolbar" aria-label="Alat catatan">
          {allowImport && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                className="sr-only"
                aria-label="Import file MoM atau catatan (.md, .txt)"
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void handleFile(file);
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp size={14} />
                Import MoM (.md/.txt)
              </Button>
            </>
          )}

          {templates.length > 0 && onApplyTemplate && (
            <div className="note-template-inline">
              <LayoutTemplate size={14} aria-hidden="true" />
              {templateLabel && (
                <span className="note-template-label">{templateLabel}</span>
              )}
              <select
                aria-label="Template"
                disabled={busy || templateDisabled}
                value={selectedTemplate}
                onChange={(e) => {
                  const value = e.target.value;
                  setSelectedTemplate(value);
                  if (!allowAppendTemplate && value) {
                    handleApplyTemplate(value);
                  }
                }}
              >
                <option value="">Pilih template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              {allowAppendTemplate && (
                <>
                  <select
                    aria-label="Mode penerapan"
                    disabled={busy || templateDisabled}
                    value={templateMode}
                    onChange={(e) =>
                      setTemplateMode(e.target.value as "append" | "replace")
                    }
                  >
                    <option value="append">Append</option>
                    <option value="replace">Replace</option>
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy || templateDisabled || !selectedTemplate}
                    onClick={() => handleApplyTemplate(selectedTemplate)}
                  >
                    Terapkan
                  </Button>
                </>
              )}
            </div>
          )}

          {dirty && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Disalin" : "Copy changes"}
            </Button>
          )}

          {dirty && (
            <span className="note-dirty-badge">Perubahan belum disimpan.</span>
          )}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          className={`note-feedback ${feedback.tone}`}
        >
          {feedback.text}
        </div>
      )}

      <div className="note-surface-body">
        {isEditing && onBodyChange ? (
          <RichEditor
            key={editorKey}
            label={bodyLabel}
            disabled={busy}
            value={body}
            onChange={onBodyChange}
          />
        ) : (
          <div className="note-read-surface">
            <Markdown body={body} />
          </div>
        )}
      </div>
    </div>
  );

  if (asForm) {
    return (
      <form
        className="note-canvas-form"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave?.();
        }}
      >
        {content}
      </form>
    );
  }
  return content;
}
