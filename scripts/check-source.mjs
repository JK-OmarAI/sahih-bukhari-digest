import assert from "node:assert/strict";
import {load,keys} from "../src/ledger.mjs";
import {compose,verify} from "../src/digest.mjs";
const data=load();
const seen=new Set();
let unique=0,largest=0;
for(const row of data.records) {
  const parts=compose(row,data.version);
  verify(row,data.version,parts);
  largest=Math.max(largest,...parts.map(m=>Buffer.byteLength(m.html)));
  if(!keys(row).some(x=>seen.has(x))) {
    keys(row).forEach(x=>seen.add(x)); unique++;
  }
}
if(process.argv.includes("--online")) {
  for(const row of [data.records[0],data.records.find(r=>r.id===4560),data.records.at(-1)].filter(Boolean)) {
    const url="https://hadeethenc.com/api/v1/hadeeths/one/?language=ar&id="+row.id;
    const response=await fetch(url,{signal:AbortSignal.timeout(15000),redirect:"error"});
    assert(response.ok && response.headers.get("content-type").includes("application/json"));
    const live=await response.json();
    assert.equal(live.id,String(row.id));
    for(const name of ["hadeeth","explanation","grade","attribution"]) {
      if(live[name]!==row[name]) throw Error("FAIL: REST mismatch "+row.id+" "+name);
    }
    assert(live.reference.startsWith(row.reference));
    console.log("REST OK",row.id,row.numbers);
  }
}
console.log({version:data.version,matched:data.records.length,unique,largest,release:data.release});
