// ===========================================================================
//  電費紀錄 · Notion 讀取中介程式（Cloudflare Worker）
//  作用：讓你的公開網頁安全地讀取 Notion 資料庫（金鑰藏在這裡，不會外洩）。
//  回傳格式：[{ "d":"2026-06-01", "r":6809.6 }, ...]（依日期排序）
//
//  需要兩個環境變數（在 Cloudflare 的 Settings → Variables 設定）：
//    NOTION_TOKEN   你的 Notion 整合密鑰（ntn_ 開頭）
//    DATABASE_ID    103e030c785f48bb8ccaa4b22a3d0c79
//  欄位名稱固定為：抄錶日（日期）、現在電表數字（數字）
// ===========================================================================

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    const debug = new URL(request.url).searchParams.get("debug");

    try {
      const out = [];
      let rawCount = 0;       // Notion 回傳的總筆數（不論欄位是否對得上）
      let firstKeys = null;   // 第一筆的欄位名稱（用來檢查欄位是否一致）
      let cursor = undefined;
      do {
        const body = { page_size: 100 };
        if (cursor) body.start_cursor = cursor;
        const res = await fetch(
          `https://api.notion.com/v1/databases/${env.DATABASE_ID}/query`,
          {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${env.NOTION_TOKEN}`,
              "Notion-Version": "2022-06-28",
              "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
          }
        );
        if (!res.ok) {
          const t = await res.text();
          return new Response(JSON.stringify({ error: "Notion " + res.status, detail: t }),
            { status: 502, headers: { ...cors, "Content-Type": "application/json" } });
        }
        const data = await res.json();
        for (const page of data.results) {
          const p = page.properties;
          if (!firstKeys) firstKeys = Object.keys(p);
          rawCount++;
          const dateProp = p["抄錶日"];
          const numProp = p["現在電表數字"];
          const d = dateProp && dateProp.date ? dateProp.date.start : null;
          const r = numProp ? numProp.number : null;
          if (d != null && r != null) out.push({ d, r });
        }
        cursor = data.has_more ? data.next_cursor : undefined;
      } while (cursor);

      out.sort((a, b) => (a.d < b.d ? -1 : 1));

      // 診斷模式：網址加 ?debug=1 會顯示這些資訊
      if (debug) {
        return new Response(JSON.stringify({
          資料庫回傳筆數: rawCount,
          成功對應筆數: out.length,
          偵測到的欄位名稱: firstKeys,
          需要的欄位: ["抄錶日", "現在電表數字"],
          前兩筆: out.slice(0, 2),
        }, null, 2), { headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
      }
      return new Response(JSON.stringify(out), {
        headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e) }),
        { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
    }
  },
};
