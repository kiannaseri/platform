import ExcelJS from "exceljs";
import { createRequire } from "node:module";
import path from "node:path";
import { Readable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { readCompatibleWorkbook } from "./workbookCompatibility";

interface ZipEntry {
  path: string;
  uncompressedSize: number;
  buffer(): Promise<Buffer>;
  stream(): Readable;
}
interface Sheet {
  id: number;
  rId: string;
  name: string;
}
interface Relationship {
  Id: string;
  Target: string;
  Type: string;
  TargetMode?: string;
}

// Resolve through ExcelJS so this adapter also works with non-hoisted installs.
const excelRequire = createRequire(require.resolve("exceljs"));
const unzip = excelRequire("unzipper") as { Open: { file(path: string): Promise<{ files: ZipEntry[] }> } };
const WorkbookXform = excelRequire("exceljs/lib/xlsx/xform/book/workbook-xform") as new () => {
  model?: { sheets?: Sheet[] };
  map: { workbookPr: unknown };
  parseStream(stream: Readable): Promise<unknown>;
};
const RelationshipsXform = excelRequire("exceljs/lib/xlsx/xform/core/relationships-xform") as new () => {
  parseStream(stream: Readable): Promise<Relationship[]>;
};
const WorksheetReader = excelRequire("exceljs/lib/stream/xlsx/worksheet-reader") as new (context: {
  workbook: ExcelJS.stream.xlsx.WorkbookReader;
  id: number;
  iterator: AsyncIterable<string>;
  options: { worksheets: "emit"; hyperlinks: "ignore" };
}) => AsyncIterable<ExcelJS.Row> & { name: string };

function metadataStream(entry: ZipEntry | undefined): Promise<Readable> {
  if (!entry || entry.uncompressedSize > 1024 * 1024) {
    throw new Error("ساختار workbook اکسل معتبر نیست یا مشخصات آن بیش از حد بزرگ است.");
  }
  return entry.buffer().then(bytes => Readable.from([bytes]));
}

// ExcelJS decodes each XML chunk independently. Keep split UTF-8 characters
// intact to preserve Persian labels and invoice keys.
async function* utf8Chunks(input: Readable) {
  const decoder = new StringDecoder("utf8");
  for await (const chunk of input) {
    const decoded = decoder.write(chunk as Buffer);
    if (decoded) yield decoded;
  }
  const tail = decoder.end();
  if (tail) yield tail;
}

/** Read dependencies before worksheets, independently of the ZIP entry order. */
export async function stableWorkbookReader(filePath: string) {
  const directory = await unzip.Open.file(filePath);
  const entries = new Map(directory.files.map(entry => [entry.path, entry]));
  const metadata = new WorkbookXform();
  await metadata.parseStream(await metadataStream(entries.get("xl/workbook.xml")));
  // Official exports with prefixed SpreadsheetML still use the URI-aware
  // compatibility reader. Ordinary exports remain streamed.
  if (!metadata.model) {
    const book = await readCompatibleWorkbook(filePath);
    return (async function* () {
      for (const sheet of book.worksheets) yield {
        name: sheet.name,
        async *[Symbol.asyncIterator]() {
          for (let n = 1; n <= sheet.rowCount; n++) yield sheet.getRow(n);
        },
      };
    })();
  }

  const sheets = metadata.model.sheets ?? [];
  const relationships = new RelationshipsXform();
  const references = new Map((await relationships.parseStream(
    await metadataStream(entries.get("xl/_rels/workbook.xml.rels")),
  )).map(relation => [relation.Id, relation]));
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(filePath, { sharedStrings: "cache", styles: "ignore" });
  const workbookState = workbook as unknown as {
    properties: unknown;
    _parseSharedStrings(input: Readable): AsyncIterable<unknown>;
  };
  workbookState.properties = metadata.map.workbookPr;

  return (async function* () {
    const shared = entries.get("xl/sharedStrings.xml");
    if (shared) {
      for await (const _ of workbookState._parseSharedStrings(Readable.from(utf8Chunks(shared.stream())))) {
        // ExcelJS populates its shared-string cache in place.
      }
    }
    for (const sheet of sheets) {
      const relation = references.get(sheet.rId);
      if (!relation || relation.TargetMode === "External") throw new Error("ارجاع شیت اکسل معتبر نیست.");
      if (!relation.Type.endsWith("/worksheet")) continue;
      const name = relation.Target.startsWith("/")
        ? relation.Target.slice(1)
        : path.posix.normalize(path.posix.join("xl", relation.Target));
      const entry = entries.get(name);
      if (!entry) throw new Error("فایل شیت اکسل پیدا نشد.");
      const reader = new WorksheetReader({
        workbook,
        id: sheet.id,
        iterator: utf8Chunks(entry.stream()),
        options: { worksheets: "emit", hyperlinks: "ignore" },
      });
      reader.name = sheet.name;
      yield reader;
    }
  })();
}
