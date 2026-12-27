import assert from "node:assert/strict";
import fs from "node:fs";
import {choose,compose} from "../src/digest.mjs";
const url=choose(0).url.replace("/ara-bukhari/1.json","/ara-bukhari.json");
async function download(){
  const res=await fetch(url,{signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw new Error("Source HTTP "+res.status);
  return res.json();
}
const edition=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2],"utf8")):await download();
assert.equal(edition.metadata.name,"Sahih al Bukhari");
const items=new Map();
for (const h of edition.hadiths) {
  assert(!items.has(h.hadithnumber));items.set(h.hadithnumber,h);
}
const valid=edition.hadiths.filter(h=>Number.isInteger(h.hadithnumber)&&h.text.trim()).map(h=>h.hadithnumber).sort((a,b)=>a-b);
assert.equal(valid.length,7554);
for (const [i,id] of valid.entries()){
  const req=choose(i*7200000);
  assert.equal(req.number,id);
  const result=compose({metadata:edition.metadata,hadiths:[items.get(id)]},req);
  assert.equal(result.number,id);assert(result.html.includes(req.url));
}
console.log({entries:items.size,numbered:valid.length,empty:edition.hadiths.filter(x=>!x.text.trim()).length});
