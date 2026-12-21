import test from "node:test";
import assert from "node:assert/strict";
import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { noteSchema } from "../src/lib/note-schema";
import {
  readNoteDocument,
  writeNoteDocument,
  noteDocumentHtml,
  type NoteBlock,
} from "../src/lib/note-document";
import { publicMarkdown } from "../src/lib/public-markdown";
import { notePreviewText, publicDocument } from "../src/lib/public-document";
import { validateContent } from "../src/lib/domain";
import { readImportedNoteFile } from "../src/lib/note-clipboard";

const aiText = `## Rencana perjalanan

**Penting**: baca [panduan](https://example.com/trip).

| Kota | Tamu |
| --- | --- |
| Istanbul | 12 |
| Ankara | 8 |

\`\`\`js
const budget = 120;

console.log("<trip>", budget);
\`\`\`

- [x] Hotel
- [ ] Bus
`;
test("AI Markdown converts to JSON, reopens without loss and renders for shared notes", async () => {
  const editor = ServerBlockNoteEditor.create({
    schema: noteSchema,
    tables: { splitCells: true, headers: true },
  });
  try {
    const blocks = await editor.tryParseMarkdownToBlocks(aiText);
    const value = writeNoteDocument(blocks as NoteBlock[]);
    const doc = readNoteDocument(value)!;
    assert.deepEqual(doc.blocks, JSON.parse(JSON.stringify(blocks)));
    assert.ok(blocks.some((b) => b.type === "table"));
    const code = blocks.find((b) => b.type === "codeBlock")!;
    assert.equal(code.type, "codeBlock");
    const html = publicMarkdown(value);
    assert.match(html, /<table>/);
    assert.match(html, /Istanbul/);
    assert.match(html, /href="https:\/\/example.com\/trip"/);
    assert.match(
      html,
      /<pre><code>const budget = 120;\n\nconsole.log\(&quot;&lt;trip&gt;&quot;, budget\);<\/code><\/pre>/,
    );
    const restored = editor._blocksToProsemirrorNode(
      doc.blocks as (typeof noteSchema.PartialBlock)[],
    );
    const reopened = editor._prosemirrorNodeToBlocks(restored);
    assert.equal(JSON.stringify(reopened), JSON.stringify(blocks));
    validateContent({
      notes: [
        {
          id: "10000000-0000-4000-8000-000000000001",
          title: "AI",
          body: value,
        },
      ],
    });
  } finally {
    editor.editor._tiptapEditor.destroy();
  }
});
test("block JSON preserves table widths, spans, headers, links and code exactly", () => {
  const blocks: NoteBlock[] = [
    {
      type: "table",
      content: {
        type: "tableContent",
        columnWidths: [160, 220],
        headerRows: 1,
        rows: [
          {
            cells: [
              {
                type: "tableCell",
                props: { colspan: 2 },
                content: [
                  { type: "text", text: "Title", styles: { bold: true } },
                ],
              },
            ],
          },
          {
            cells: [
              [{ type: "text", text: "One\nTwo" }],
              [
                {
                  type: "link",
                  href: "https://example.com",
                  content: [{ type: "text", text: "Link" }],
                },
              ],
            ],
          },
        ],
      },
    },
  ];
  const doc = readNoteDocument(writeNoteDocument(blocks))!;
  assert.deepEqual(doc.blocks, blocks);
  const html = noteDocumentHtml(doc);
  assert.match(html, /width:160px/);
  assert.match(html, /<th colspan="2"/);
  assert.match(html, /One<br>Two/);
});
test("JSON renderer escapes content and rejects executable links or unsupported blocks", () => {
  const body = writeNoteDocument([
    {
      type: "paragraph",
      content: [
        { type: "text", text: '<img src=x onerror="alert(1)">' },
        {
          type: "link",
          href: "javascript:alert(1)",
          content: [{ type: "text", text: "Bad" }],
        },
      ],
    },
  ]);
  const html = publicMarkdown(body);
  assert.doesNotMatch(html, /<img|javascript:|<script/);
  assert.match(html, /&lt;img/);
  assert.throws(() =>
    readNoteDocument('{"format":"blocknote","version":2,"blocks":[]}'),
  );
  assert.throws(() =>
    readNoteDocument(
      '{"format":"blocknote","version":1,"blocks":[{"type":"image"}]}',
    ),
  );
  assert.throws(() =>
    validateContent({
      notes: [
        {
          id: "10000000-0000-4000-8000-000000000001",
          title: "Invalid",
          body: '{"format":"blocknote","version":1,"blocks":[{"type":"image"}]}',
        },
      ],
    }),
  );
});

test("large MoM BlockNote documents over 50k chars validate and MoM file import parses cleanly", async () => {
  const bigBlocks: NoteBlock[] = Array.from({ length: 450 }, (_, i) => ({
    id: `blk-${i}`,
    type: "paragraph",
    props: { textColor: "default", backgroundColor: "default", textAlignment: "left" },
    content: [{ type: "text", text: `Agenda point ${i + 1}: konfirmasi itinerary, hotel, bus, dan dokumen peserta.`, styles: {} }],
    children: [],
  }));
  const largeBody = writeNoteDocument(bigBlocks);
  assert.ok(largeBody.length > 50_000, `Expected >50k body, got ${largeBody.length}`);
  assert.doesNotThrow(() =>
    validateContent({
      notes: [
        {
          id: "10000000-0000-4000-8000-000000000002",
          title: "MoM Kickoff Lombok",
          body: largeBody,
        },
      ],
    }),
  );

  const mdFile = new File(["# MoM Kickoff\n\n- Konfirmasi hotel\n- Konfirmasi bus\n"], "MoM_Kickoff_Lombok.md", {
    type: "text/markdown",
  });
  const imported = await readImportedNoteFile(mdFile);
  assert.equal(imported.title, "MoM Kickoff Lombok");
  assert.match(imported.body, /# MoM Kickoff/);

  const badFile = new File(["binary"], "MoM.pdf", { type: "application/pdf" });
  await assert.rejects(() => readImportedNoteFile(badFile), /Format file belum didukung/);

  const emptyFile = new File(["   \n  "], "empty.txt", { type: "text/plain" });
  await assert.rejects(() => readImportedNoteFile(emptyFile), /File kosong/);

  const mdTableHtml = publicMarkdown(
    "# Action Plan\n\n| Item | PIC | Deadline |\n| --- | --- | --- |\n| Poster | Noufal | Senin |\n",
  );
  assert.match(mdTableHtml, /<div class="note-table-scroll"><table>/);
  assert.doesNotMatch(mdTableHtml, /^<div class="note-table-scroll"><h1/);

  const res = publicDocument("<p>Halo tim</p>", 200, "Weekly Meeting 21 Des", {
    description: notePreviewText(mdTableHtml),
    origin: "https://internal.egimu.com",
  });
  const html = await res.text();
  assert.match(html, /<link rel="icon" type="image\/png" href="\/icon\.png">/);
  assert.match(html, /property="og:title" content="Weekly Meeting 21 Des · Egimu Travel"/);
  assert.match(html, /property="og:description" content="Action Plan Item PIC Deadline Poster Noufal Senin"/);
  assert.match(html, /property="og:image" content="https:\/\/internal\.egimu\.com\/brand\/egimu-logo\.jpg"/);
});
