import "server-only";
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from "fflate";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Blueprint } from "@/schema/blueprint";
import { FILES_BUCKET, isBusinessFilePath } from "@/lib/files";
import { log } from "@/lib/log";
import { csvCell, exportReadme, recordFiles, tableCsv, tableFileNames, zipPathForFile, type ExportRecord } from "@/engine/exportData";

/**
 * The whole business as one zip, streamed as it's built (launch plan item 36). `db` is a tenantDb
 * for the business: the caller has checked the person is an owner or admin.
 */

const PAGE = 1000;
const MAX_RECORDS = 250_000;
/** Files beyond this (all together) are listed with download links instead of included. */
const MAX_FILE_BYTES = 500 * 1024 * 1024;

async function allRows<T>(db: SupabaseClient, table: string, columns: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_RECORDS; from += PAGE) {
    const { data, error } = await db.from(table).select(columns).order("id").range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read ${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

export function exportZipStream(db: SupabaseClient, businessId: string, bp: Blueprint, now = new Date()): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new Zip((err, chunk, final) => {
        if (err) return controller.error(err);
        controller.enqueue(chunk);
        if (final) controller.close();
      });
      const text = (name: string, body: string) => {
        const f = new ZipDeflate(name, { level: 6 });
        zip.add(f);
        f.push(strToU8(body), true);
      };
      try {
        const records = await allRows<ExportRecord>(db, "records", "id, table_id, data, created_at, updated_at");
        const names = tableFileNames(bp);
        const counts: Record<string, number> = {};
        for (const t of bp.tables) {
          const rows = records.filter((r) => r.table_id === t.id);
          counts[t.id] = rows.length;
          text(`tables/${names.get(t.id)}.csv`, tableCsv(t, rows));
          text(`tables/${names.get(t.id)}.json`, JSON.stringify(rows, null, 1));
        }
        text("blueprint.json", JSON.stringify(bp, null, 1));
        for (const [file, table] of [["payments.json", "payments"], ["conversations.json", "conversations"], ["messages.json", "conversation_messages"], ["emails.json", "inbox_messages"]] as const) {
          // Each of these is optional data: a failure leaves a note rather than failing the export.
          const rows = await allRows<Record<string, unknown>>(db, table, "*").catch((e) => [{ error: String(e instanceof Error ? e.message : e) }]);
          text(file, JSON.stringify(rows, null, 1));
        }

        // Only the business's own folder (the scoped client refuses anything else anyway).
        const files = recordFiles(bp, records).filter((f) => isBusinessFilePath(businessId, f.path));
        const bucket = db.storage.from(FILES_BUCKET);
        let bytes = 0;
        let included = 0;
        const skipped: { name: string; url: string }[] = [];
        for (const f of files) {
          if (bytes > MAX_FILE_BYTES) {
            const { data } = await bucket.createSignedUrl(f.path, 7 * 86400);
            skipped.push({ name: f.name, url: data?.signedUrl ?? "" });
            continue;
          }
          const { data, error } = await bucket.download(f.path);
          if (error || !data) {
            skipped.push({ name: f.name, url: "(missing)" });
            continue;
          }
          const buf = new Uint8Array(await data.arrayBuffer());
          bytes += buf.byteLength;
          const entry = new ZipPassThrough(zipPathForFile(f.path, f.name));
          zip.add(entry);
          entry.push(buf, true);
          included++;
        }
        if (skipped.length) text("files-not-included.csv", ["name,download", ...skipped.map((s) => `${csvCell(s.name)},${csvCell(s.url)}`)].join("\r\n") + "\r\n");
        text("README.txt", exportReadme(bp, { tables: counts, files: included, filesSkipped: skipped.length }, now));
        zip.end();
      } catch (e) {
        log.error("export.failed", {}, e);
        controller.error(e);
      }
    },
  });
}
