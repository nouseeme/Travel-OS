export const escapeSharedHtml = (s: unknown) =>
  String(s || "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

export function publicDocument(
  content: string,
  status: number,
  title = "Shared document",
) {
  return new Response(
    `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>Egimu Travel · ${escapeSharedHtml(title)}</title><style>*{box-sizing:border-box}body{font:15px/1.65 "Plus Jakarta Sans",system-ui,-apple-system,sans-serif;background:#f6f7f9;color:#242a30;margin:0;-webkit-text-size-adjust:100%}main{max-width:880px;margin:32px auto;padding:32px;background:#fff;border:1px solid #e5e8ec;border-radius:14px}header{padding-bottom:20px;margin-bottom:24px;border-bottom:1px solid #e5e8ec}header img{object-fit:contain;border-radius:8px;width:48px;height:48px}h1{font-size:26px;line-height:1.28;letter-spacing:-.03em;font-weight:700;margin:24px 0 6px;overflow-wrap:anywhere}header+h1{margin-top:0;margin-bottom:16px}h2{font-size:20px;line-height:1.32;letter-spacing:-.02em;font-weight:650;margin:20px 0 4px}h3{font-size:17px;line-height:1.4;letter-spacing:-.015em;font-weight:600;margin:16px 0 4px}section{padding:24px 0;margin:24px 0 0;border-top:1px solid #e5e8ec}article+article{border-top:1px solid #e5e8ec;margin-top:16px;padding-top:16px}p{margin:6px 0;overflow-wrap:anywhere}a{color:#326652;text-underline-offset:3px}blockquote{border-left:3px solid #326652;background:#f7f8fa;color:#4b5563;padding:8px 14px;border-radius:0 6px 6px 0;margin:10px 0}code{font:500 13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:#f3f5f7;padding:2px 5px;border-radius:4px}pre{white-space:pre-wrap;overflow-x:auto;background:#f7f8fa;border:1px solid #e5e8ec;padding:14px 16px;border-radius:8px;margin:10px 0}pre code{background:transparent;padding:0;font-weight:400}ul,ol{padding-left:24px;margin:6px 0}li{margin:3px 0}hr{border:0;border-top:1px solid #e5e8ec;margin:18px 0}table{font-variant-numeric:tabular-nums;font-size:14px;line-height:1.55}.note-table-scroll{max-width:100%;overflow-x:auto;margin:14px 0}.note-table-scroll table{width:100%;border-collapse:collapse}.note-table-scroll th,.note-table-scroll td{border:1px solid #e5e8ec;padding:8px 12px;min-width:64px;vertical-align:top}ul:has(>.note-check-item){padding-left:2px;list-style:none}.note-check-item{list-style:none;display:flex;align-items:flex-start;gap:8px}.note-check-item>input[type=checkbox]{width:16px;height:16px;margin-top:4px;flex:0 0 16px;accent-color:#326652}.note-check-item:has(>input:checked){color:#626b74;text-decoration:line-through}th{font-weight:600;background:#f7f8fa;color:#242a30}footer{margin-top:32px;padding-top:18px;border-top:1px solid #e5e8ec;font-size:12px}footer a{color:#626b74;text-decoration:none}a:focus-visible{outline:2px solid #326652;outline-offset:4px}::selection{background:#dbeae3;color:#233b30}@media(hover:hover) and (pointer:fine){footer a:hover{text-decoration:underline}}@media(max-width:650px){main{margin:12px;padding:20px;border-radius:12px}header{padding-bottom:16px;margin-bottom:20px}h1{font-size:22px}section{padding-top:20px;margin-top:20px}footer{margin-top:24px}}</style></head><body><main><header><img src="/brand/egimu-logo.jpg" alt="Egimu Travel logo" width="56" height="56"></header>${content}<footer><a href="https://github.com/nouseeme/" target="_blank" rel="noopener noreferrer">TravelOS by Noufal Rizka &copy; 2026</a></footer></main></body></html>`,
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Security-Policy":
          "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
