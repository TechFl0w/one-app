import { describe, expect, it, vi } from "vitest";
import { strFromU8, unzipSync } from "fflate";
vi.mock("server-only", () => ({}));
const { exportZipStream } = await import("./exportBusiness");
const { demoBlueprint } = await import("@/demo/salon");

const BIZ = "11111111-1111-4111-8111-111111111111";
const table = { ...demoBlueprint.tables[0], fields: [...demoBlueprint.tables[0].fields, { id: "fld_photo", label: "Photo", type: "file" as const }] };
const bp = { ...demoBlueprint, tables: [table, ...demoBlueprint.tables.slice(1)] } as typeof demoBlueprint;
const file = (id: string) => ({ path: `${BIZ}/${table.id}/${id}/photo.jpg`, name: "photo.jpg" });

function fakeDb(records: Record<string, unknown>[]) {
  const downloads: string[] = [];
  const db = {
    from: (t: string) => ({
      select: () => ({
        order: () => ({
          range: async (from: number) => ({ data: from > 0 ? [] : t === "records" ? records : [{ id: `${t}_1` }], error: null }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        download: async (path: string) => (downloads.push(path), path.includes("gone") ? { data: null, error: { message: "not found" } } : { data: new Blob([`bytes of ${path}`]), error: null }),
        createSignedUrl: async () => ({ data: { signedUrl: "https://signed" }, error: null }),
      }),
    },
  };
  return { db: db as never, downloads };
}

async function unzip(stream: ReadableStream<Uint8Array>) {
  return unzipSync(new Uint8Array(await new Response(stream).arrayBuffer()));
}

describe("whole-business export", () => {
  it("has every table as CSV and JSON, the setup, messages and the files", async () => {
    const recs = [
      { id: "r1", table_id: table.id, data: { fld_photo: file("a") }, created_at: "2026-12-01", updated_at: "2026-12-01" },
      { id: "r2", table_id: table.id, data: { fld_photo: file("gone") }, created_at: "2026-12-01", updated_at: "2026-12-01" },
      { id: "r3", table_id: table.id, data: { fld_photo: { path: "other-biz/t/x/secret.jpg", name: "secret.jpg" } }, created_at: "2026-12-01", updated_at: "2026-12-01" },
    ];
    const { db, downloads } = fakeDb(recs);
    const zip = await unzip(exportZipStream(db, BIZ, bp, new Date("2026-12-09T00:00:00Z")));
    const names = Object.keys(zip);
    expect(names).toEqual(expect.arrayContaining(["blueprint.json", "README.txt", "payments.json", "messages.json", "emails.json", "files-not-included.csv"]));
    expect(names.filter((n) => n.startsWith("tables/") && n.endsWith(".csv"))).toHaveLength(bp.tables.length);
    expect(JSON.parse(strFromU8(zip["blueprint.json"])).business.name).toBe(bp.business.name);
    const photo = names.find((n) => n.startsWith("files/"))!;
    expect(strFromU8(zip[photo])).toBe(`bytes of ${BIZ}/${table.id}/a/photo.jpg`);
    // Another business's file is never fetched, even if a record names it.
    expect(downloads.some((d) => d.startsWith("other-biz"))).toBe(false);
    expect(strFromU8(zip["files-not-included.csv"])).toContain("(missing)");
  });
});
