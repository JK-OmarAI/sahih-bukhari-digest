// Read the staged exclusions without changing the file. Never connect to a mail service.
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import fs from "node:fs";
import {load,keys,connect,dispatch,stageHistory,sha} from "../src/ledger.mjs";
import {compose,verify} from "../src/digest.mjs";
const [file,historyFile]=process.argv.slice(2);
const digest=()=>sha(fs.readFileSync(file));
const before=digest();
const db=new DatabaseSync(file,{readOnly:true});
const config=db.prepare("SELECT * FROM config").get();
assert.equal(config.release,null);
assert.equal(db.prepare("SELECT count(*) AS n FROM jobs").get().n,0);
const seen=new Set(db.prepare("SELECT k FROM seen").all().map(x=>x.k));
db.close();
const history=JSON.parse(fs.readFileSync(historyFile));
const dry=connect(":memory:");
stageHistory(dry,history);
const imported=dry.prepare("SELECT k FROM seen").all().map(r=>r.k);
assert(imported.every(k=>seen.has(k)) && config.lastSlot>=history.lastSlot);
const data=load();
assert.throws(()=>dispatch(dry,data,"claim",{slot:0,release:data.release,recipient:"dry@digest.local"},0),/not approved/);
dry.close();
const blocked=new Set(seen);
let historical=0,aliases=0,eligible=0;
for(const r of data.records) {
  if(keys(r).some(k=>seen.has(k))) {historical++;continue}
  if(keys(r).some(k=>blocked.has(k))) {aliases++;continue}
  const messages=compose(r,data.version);
  assert(verify(r,data.version,messages));
  assert(!r.aliases.some(n=>history.bukhari.includes(n)));
  for(const k of keys(r))blocked.add(k);
  eligible++;
}
assert.equal(before,digest());
console.log({status:"HOLD",distinctKeys:seen.size,historical,aliases,eligible,
  historyOverlap:0,changedLedger:false,messagesSent:0});
