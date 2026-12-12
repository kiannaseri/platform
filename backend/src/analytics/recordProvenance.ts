import type Database from "better-sqlite3";

export function provenanceRecorder(db: Database.Database) {
  db.exec(`CREATE TABLE IF NOT EXISTS record_provenance(table_name TEXT NOT NULL,record_id INTEGER NOT NULL,file_name TEXT NOT NULL,sheet_name TEXT NOT NULL,source_row INTEGER,PRIMARY KEY(table_name,record_id))`);
  const insert = db.prepare("INSERT OR REPLACE INTO record_provenance VALUES (?,?,?,?,?)");
  return (table: string, id: number | bigint, file: string, sheet: string, row: number | null) => insert.run(table, id, file, sheet, row);
}
