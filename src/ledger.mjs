import {DatabaseSync} from "node:sqlite";
import {createHash,randomUUID} from "node:crypto";
import fs from "node:fs";
import {compose} from "./digest.mjs";

export const sha = data => createHash("sha256").update(data).digest("hex");
export function load(raw=fs.readFileSync(new URL("../data/approved.json",import.meta.url))) {
  const release=sha(raw);
  const data=JSON.parse(raw);
  if (!data.records.length || new Set(data.records.map(r=>r.id)).size!==data.records.length)
    throw Error("Corrupt snapshot");
  return {...data,release};
}

// Aliases are exclusion keys only. They must never be displayed as citations.
export function keys(row) {
  const text=row.hadeeth.normalize("NFKD").replace(/[^\u0621-\u064a]/gu,"");
  return ["enc:"+row.id,"text:"+sha(text),...row.aliases.map(n=>"b:"+n)];
}

// Decimal siblings in the V1 pinned edition. Block their parent conservatively too.
const variants=new Set([402.2,690.2,774.2,1132.2,1199.2,1228.2,1390.2,1390.3,2214.2,2239.2,
  2240.2,2437.2,3562.2,3595.2,3756.2,3963.2,4931.2,4945.2,5032.2,5037.2,5051.2,5441.2,
  5470.2,5944.2,6895.2,6908.2]);
export function importHistory(db, history, release) {
  if (history.complete !== true || history.oldSenderStopped !== true ||
      history.jkApprovedRelease !== release || !/^[a-f0-9]{64}$/.test(release))
    throw Error("Incomplete history or cutover approval");
  writeHistory(db,history,release);
}

// Explicitly unapproved. No credential or environment variable can enable a NULL release.
export function stageHistory(db, history) {
  if (history.complete !== false || history.oldSenderStopped !== false || history.jkApprovedRelease != null)
    throw Error("Expected HOLD snapshot");
  writeHistory(db,history,null);
}

function writeHistory(db,history,release) {
  if (!Array.isArray(history.bukhari) ||
      !Array.isArray(history.hadeethEnc) || !Number.isSafeInteger(history.lastSlot) ||
      history.lastSlot < -1 || !Number.isSafeInteger(history.messageCount) ||
      history.messageCount !== history.bukhari.length + history.hadeethEnc.length ||
      (history.messageCount > 0 && history.lastSlot < 0) ||
      !history.bukhari.every(n=>(Number.isInteger(n) && n>=1 && n<=7563) || variants.has(n)) ||
      !history.hadeethEnc.every(n=>Number.isSafeInteger(n) && n>0))
    throw Error("Incomplete history or cutover approval");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("CREATE TABLE IF NOT EXISTS seen(k TEXT PRIMARY KEY);" +
      "CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY CHECK(id=1),release TEXT,lastSlot INTEGER);" +
      "CREATE TABLE IF NOT EXISTS jobs(slot INTEGER PRIMARY KEY,enc INTEGER,release TEXT,recipient TEXT," +
      "part INTEGER,total INTEGER,ticket TEXT UNIQUE,status TEXT,body TEXT);" +
      "CREATE TABLE IF NOT EXISTS receipts(slot INTEGER,part INTEGER,gmail TEXT UNIQUE,PRIMARY KEY(slot,part));");
    if (db.prepare("SELECT 1 FROM jobs WHERE status!='sent'").get()) throw Error("Resolve pending delivery");
    if (release===null && db.prepare("SELECT 1 FROM config WHERE release IS NOT NULL").get())
      throw Error("Never stage over a live ledger");
    const add=db.prepare("INSERT OR IGNORE INTO seen VALUES (?)");
    for (const n of history.bukhari) {
      add.run("b:"+n);
      if (variants.has(n)) add.run("b:"+Math.floor(n));
    }
    for (const id of history.hadeethEnc) add.run("enc:"+id);
    db.prepare("INSERT INTO config VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET " +
      "release=excluded.release,lastSlot=max(lastSlot,excluded.lastSlot)").run(release,history.lastSlot);
    db.exec("COMMIT");
  } catch(e) { db.exec("ROLLBACK"); throw e; }
}

export function connect(path) {
  const db=new DatabaseSync(path);
  db.exec("PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;");
  return db;
}

export function dispatch(db, data, action, input, now=Date.now(), limit=80000) {
  const {release,version,records}=data;
  const current=Math.floor(now/7200000);
  function step() {
    const config=db.prepare("SELECT * FROM config WHERE id=1").get();
    if (!config?.release || config.release!==release || input.release!==release) throw Error("Release not approved");
    let job=db.prepare("SELECT * FROM jobs WHERE status!='sent'").get();
    if (action==="claim") {
      if (input.slot!==current || typeof input.recipient!=="string") throw Error("Invalid slot or address");
      if (job && job.status!=="ready") throw Error("Uncertain delivery requires reconciliation");
      if (!job) {
        if (current<=config.lastSlot) return {status:"skipped"};
        const seen=new Set(db.prepare("SELECT k FROM seen").all().map(x=>x.k));
        const row=records.find(r=>!keys(r).some(k=>seen.has(k)));
        if (!row) return {status:"exhausted"};
        const messages=compose(row,version,limit);
        const insert=db.prepare("INSERT INTO seen VALUES (?)");
        for (const key of new Set(keys(row))) insert.run(key);
        db.prepare("INSERT INTO jobs VALUES(?,?,?,?,0,?,NULL,'ready',?)")
          .run(current,row.id,release,sha(input.recipient),messages.length,sha(JSON.stringify(messages)));
        job=db.prepare("SELECT * FROM jobs WHERE slot=?").get(current);
      }
      if (job.recipient!==sha(input.recipient)) throw Error("Recipient changed");
    } else {
      if (!job || job.status!=="pending" || input.ticket!==job.ticket || job.release!==release)
        throw Error("Unknown or stale receipt");
      if (action==="unsent") {
        db.prepare("UPDATE jobs SET status='ready',ticket=NULL WHERE slot=?").run(job.slot);
        return {status:"ready"};
      }
      if (action!=="ack" || typeof input.id!=="string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(input.id))
        throw Error("Missing message ID");
      db.prepare("INSERT INTO receipts VALUES(?,?,?)").run(job.slot,job.part,sha(input.id));
      job.part++;
      if (job.part===job.total || input.offline===true) {
        const status=job.part===job.total?"sent":"ready";
        db.prepare("UPDATE jobs SET status=?,part=?,ticket=NULL WHERE slot=?").run(status,job.part,job.slot);
        db.prepare("UPDATE config SET lastSlot=max(lastSlot,?)").run(current);
        return {status};
      }
    }
    const row=records.find(r=>r.id===job.enc);
    const messages=compose(row,version,limit);
    if (sha(JSON.stringify(messages))!==job.body) throw Error("Payload drift");
    const ticket=randomUUID();
    db.prepare("UPDATE jobs SET status='pending',part=?,ticket=? WHERE slot=?").run(job.part,ticket,job.slot);
    db.prepare("UPDATE config SET lastSlot=max(lastSlot,?)").run(current);
    return {status:"pending",release,ticket,row,version,messages,part:job.part,recipientHash:job.recipient};
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const result=step();
    db.exec("COMMIT");
    return result;
  } catch(e) { db.exec("ROLLBACK"); throw e; }
}
