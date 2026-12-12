import ExcelJS from "exceljs";
import { createRequire } from "node:module";
import fs from "node:fs/promises";

const excelRequire = createRequire(require.resolve("exceljs"));
const JSZip = excelRequire("jszip");
const { SaxesParser } = excelRequire("saxes");
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const escapeText = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (value: string) => escapeText(value).replace(/"/g, "&quot;").replace(/\r/g, "&#13;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");

/** ExcelJS expects unprefixed SpreadsheetML tags, although XML permits any prefix.
 * Canonicalize names by their namespace URI, never by text substitution in values.
 * This is an in-memory compatibility copy; the uploaded source remains unchanged.
 */
function canonicalXml(xml: string): string {
  const parser = new SaxesParser({ xmlns: true });
  const output: string[] = [];
  parser.on("doctype", () => { throw new Error("DOCTYPE در فایل Excel مجاز نیست."); });
  parser.on("opentag", (tag: any) => {
    const name = tag.uri === MAIN ? tag.local : tag.name;
    const attributes: string[] = [];
    for (const attribute of Object.values(tag.attributes) as any[]) {
      const attrName = attribute.uri === REL ? `r:${attribute.local}` : attribute.name;
      if (attrName === "xmlns" && tag.uri === MAIN) continue;
      if (attrName === "xmlns:r") continue;
      attributes.push(`${attrName}="${escapeAttribute(attribute.value)}"`);
    }
    if (tag.uri === MAIN) attributes.push(`xmlns="${MAIN}"`);
    if ((Object.values(tag.attributes) as any[]).some(attribute => attribute.uri === REL)) attributes.push(`xmlns:r="${REL}"`);
    output.push(`<${name}${attributes.length ? " " + attributes.join(" ") : ""}>`);
  });
  parser.on("closetag", (tag: any) => output.push(`</${tag.uri === MAIN ? tag.local : tag.name}>`));
  parser.on("text", (value: string) => output.push(escapeText(value)));
  parser.on("cdata", (value: string) => output.push(escapeText(value)));
  parser.on("comment", (value: string) => output.push(`<!--${value}-->`));
  parser.on("processinginstruction", (value: any) => output.push(`<?${value.target} ${value.body}?>`));
  parser.write(xml.replace(/^\uFEFF/, "")).close();
  return output.join("");
}

export async function compatibleWorkbookBuffer(buffer: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  let changed = false;
  for (const entry of Object.values(zip.files) as any[]) {
    if (entry.dir || !/^xl\/(?:workbook|styles|sharedStrings|worksheets\/[^/]+)\.xml$/.test(entry.name)) continue;
    const xml: string = await entry.async("string");
    if (!/xmlns:[\w.-]+=["']http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main["']/.test(xml)) continue;
    zip.file(entry.name, canonicalXml(xml)); changed = true;
  }
  return changed ? zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }) : buffer;
}

export async function readCompatibleWorkbook(input: Buffer | string): Promise<ExcelJS.Workbook> {
  const buffer = await compatibleWorkbookBuffer(typeof input === "string" ? await fs.readFile(input) : input);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer as unknown as Parameters<typeof book.xlsx.load>[0]);
  return book;
}
