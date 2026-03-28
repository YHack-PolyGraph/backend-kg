import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Triple, TripleInput } from "./types.js";

function ensureDir(filePath: string) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
}

export class GraphStore {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      ensureDir(dbPath);
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.initSchema();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS triples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject TEXT NOT NULL,
        predicate TEXT NOT NULL,
        object TEXT NOT NULL
      );

      CREATE VIRTUAL TABLE IF NOT EXISTS triples_fts USING fts5(
        subject,
        predicate,
        object,
        content='triples',
        content_rowid='id'
      );

      CREATE TRIGGER IF NOT EXISTS triples_ai AFTER INSERT ON triples BEGIN
        INSERT INTO triples_fts(rowid, subject, predicate, object)
        VALUES (new.id, new.subject, new.predicate, new.object);
      END;

      CREATE TRIGGER IF NOT EXISTS triples_ad AFTER DELETE ON triples BEGIN
        INSERT INTO triples_fts(triples_fts, rowid, subject, predicate, object)
        VALUES('delete', old.id, old.subject, old.predicate, old.object);
      END;

      CREATE TRIGGER IF NOT EXISTS triples_au AFTER UPDATE ON triples BEGIN
        INSERT INTO triples_fts(triples_fts, rowid, subject, predicate, object)
        VALUES('delete', old.id, old.subject, old.predicate, old.object);
        INSERT INTO triples_fts(rowid, subject, predicate, object)
        VALUES (new.id, new.subject, new.predicate, new.object);
      END;
    `);
  }

  insertTriple(row: TripleInput): number {
    const stmt = this.db.prepare(
      `INSERT INTO triples (subject, predicate, object) VALUES (?, ?, ?)`
    );
    const result = stmt.run(row.subject, row.predicate, row.object);
    return Number(result.lastInsertRowid);
  }

  insertTriples(rows: TripleInput[]): number[] {
    const stmt = this.db.prepare(
      `INSERT INTO triples (subject, predicate, object) VALUES (?, ?, ?)`
    );
    const ids: number[] = [];
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const r of rows) {
        const result = stmt.run(r.subject, r.predicate, r.object);
        ids.push(Number(result.lastInsertRowid));
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return ids;
  }

  /** Returns triples whose FTS rowid matches the query (FTS5 MATCH syntax). */
  searchFtsMatch(query: string): Triple[] {
    if (!query.trim()) return [];
    const stmt = this.db.prepare(`
      SELECT t.id, t.subject, t.predicate, t.object
      FROM triples_fts AS f
      JOIN triples AS t ON t.id = f.rowid
      WHERE f MATCH ?
    `);
    const rows = stmt.all(query) as Triple[];
    return rows;
  }

  /** Broader search: OR token match (escapes special FTS chars). */
  searchTokens(tokens: string[]): Triple[] {
    const cleaned = tokens
      .map((t) => t.replace(/["']/g, "").trim())
      .filter((t) => t.length > 1);
    if (cleaned.length === 0) return [];

    const escaped = cleaned.map((t) => `"${t.replace(/"/g, '""')}"`);
    const matchQuery = escaped.join(" OR ");
    try {
      return this.searchFtsMatch(matchQuery);
    } catch {
      return this.searchFtsFallback(cleaned);
    }
  }

  private searchFtsFallback(tokens: string[]): Triple[] {
    const conditions = tokens.map(() => "(subject LIKE ? OR predicate LIKE ? OR object LIKE ?)");
    const orClause = conditions.join(" OR ");
    const args = tokens.flatMap((t) => {
      const p = `%${t}%`;
      return [p, p, p];
    });
    const stmt = this.db.prepare(
      `SELECT id, subject, predicate, object FROM triples WHERE ${orClause}`
    );
    return stmt.all(...args) as Triple[];
  }

  listTriples(limit = 1000, offset = 0): Triple[] {
    const stmt = this.db.prepare(
      `SELECT id, subject, predicate, object FROM triples ORDER BY id LIMIT ? OFFSET ?`
    );
    return stmt.all(limit, offset) as Triple[];
  }

  listAllTriples(): Triple[] {
    return this.listTriples(1_000_000, 0);
  }

  count(): number {
    const stmt = this.db.prepare(`SELECT COUNT(*) AS c FROM triples`);
    const row = stmt.get() as { c: number };
    return row.c;
  }

  close() {
    this.db.close();
  }
}
