import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import {createRequire} from "node:module";
import {plan,render,compose,verify} from "../src/digest.mjs";
import {load,connect,stageHistory,importHistory,dispatch,keys,sha} from "../src/ledger.mjs";
import {gateway} from "../src/gateway.mjs";
const data=load(), {release,version,records}=data;
const row=records[0], two=records.find(r=>r.id===4560);
const read=name=>JSON.parse(fs.readFileSync(new URL("../"+name+".json",import.meta.url)));
const wf=read("workflow"), preview=read("preview");
const config={scheduled:true,enabled:true,recipient:"capture@digest.local"};
const request={slot:0,release,recipient:config.recipient};
const history={complete:true,oldSenderStopped:true,jkApprovedRelease:release,
  bukhari:[],hadeethEnc:[],lastSlot:-1,messageCount:0};
function setup(t,overrides={}) {
  const db=connect(":memory:");
  t.after(()=>db.close());
  importHistory(db,{...history,...overrides},release);
  return db;
}
const claim=(db,slot=0,limit)=>dispatch(db,data,"claim",{...request,slot},slot*7200000,limit);
const ack=(db,job,id="fake",limit)=>dispatch(db,data,"ack",{release,id,ticket:job.ticket},0,limit);
function run(name,json,job,mode="production") {
  const code=wf.nodes.find(n=>n.name===name).parameters.jsCode;
  return vm.runInNewContext("(function(){"+code+"})()",{
    $input:{first:()=>({json})},$execution:{mode},$:()=>({first:()=>({json:job})}),
    require:name=>{assert.equal(name,"crypto");return createRequire(import.meta.url)(name)}
  },{timeout:1500});
}

test("two-hour UTC schedule, inactive exports, correct edges, no saved credentials",()=>{
  assert.equal(wf.settings.timezone,"UTC");
  assert.equal(wf.nodes.find(n=>n.type.endsWith("scheduleTrigger")).parameters.rule.interval[0].hoursInterval,2);
  for (const flow of [wf,preview]) {
    assert(!flow.active);
    assert(flow.nodes.every(n=>!n.credentials && !n.retryOnFail));
    const names=new Set(flow.nodes.map(n=>n.name));
    assert.equal(names.size,flow.nodes.length);
    for(const [key,c] of Object.entries(flow.connections)) {
      assert(names.has(key));for(const e of c.main.flat())assert(names.has(e.node));
    }
  }
  assert.equal(wf.connections["Verify before sending"].main[0][0].node,"Send via Gmail");
  assert.equal(wf.connections["Send via Gmail"].main[0][0].node,"Record success");
  assert.equal(wf.connections["Record success"].main[0][0].node,"Verify before sending");
  assert.equal(plan(7199999,config,"production").slot,0);
  assert.equal(plan(7200000,config,"production").slot,1);
  assert.throws(()=>plan(-1,config,"production"));
});
test("manual preview has no transport, no timer, no network",()=>{
  assert.deepEqual(preview.nodes.map(n=>n.type.split(".").pop()),["manualTrigger","code","noOp"]);
  assert.equal(run("Preview only",{})[0].json.deliver,false);
  assert.equal(run("Delivery settings",{}).length,0);
  for(const mode of ["manual","test","retry",undefined])assert(!plan(0,config,mode).deliver);
  for(const k of ["enabled","scheduled"])assert(!plan(0,{...config,[k]:false},"production").deliver);
  for(const recipient of ["",null,"a@b.com\nBCC:someone","two,a@b.com","no@example.com"])
    assert.throws(()=>plan(0,{...config,recipient},"production"));
});
test("official inventory, distinct reference numbers and full HTML round trip on every record",()=>{
  assert.equal(records.length+Object.values(data.excluded).reduce((a,b)=>a+b),data.officialRows);
  assert.deepEqual(two.numbers,[6953,1]);
  for(const r of records) {
    const parts=compose(r,version);
    assert(verify(r,version,parts));
    for(const m of parts) {
      assert(m.html.includes("HadeethEnc.com") && m.html.includes(version));
      assert(m.html.includes('href="https://hadeethenc.com/ar/browse/hadith/'+r.id+'"'));
      assert(m.html.includes('dir="rtl"'));
    }
  }
});
test("reject foreign collections, grade, bibliography, invalid ID, ambiguous number and missing fields",()=>{
  for(const patch of [{grade:""},{attribution:"رواه مسلم"},{reference:""},{id:0},
    {numbers:[row.id]},{aliases:[]},{hadeeth:""},{explanation:""},{explanation:"نص\u202e"}])
    assert.throws(()=>compose({...row,...patch},version));
});
test("one missing mark, added space, modified markup or lost source link blocks delivery",()=>{
  const parts=compose(row,version);
  for(const field of ["hadeeth","explanation"]) {
    const part={...parts[0],[field]:row[field].slice(1)};
    Object.assign(part,render(row,version,part,0,1));
    assert.throws(()=>verify(row,version,[part]),/FAIL/);
  }
  for(const html of [parts[0].html+" ",parts[0].html.replace("HadeethEnc.com","")])
    assert.throws(()=>verify(row,version,[{...parts[0],html}]),/FAIL/);
});
test("safe grapheme split, escaping, byte budget and ordering including CRLF and diacritics",()=>{
  const r={...row,explanation:('نَصّ <img src="x"> & &#13;\r\n').repeat(150)};
  const parts=compose(r,version,1900);
  assert(parts.length>2 && parts.every(p=>!p.html.includes("<img") && Buffer.byteLength(p.html)<=1900));
  for(const field of ["hadeeth","explanation"]) assert.equal(parts.map(p=>p[field]).join(""),r[field]);
  assert(parts.every(p=>!/^\p{Mark}/u.test(p.explanation)));
  assert.throws(()=>verify(r,version,parts.slice(1)));
  assert.throws(()=>verify(r,version,parts.reverse()));
  assert.throws(()=>compose(r,version,100));
});
test("pre-send n8n gate rejects tampering even when the message was rebuilt",t=>{
  const db=setup(t), job=claim(db), context={...request,deliver:true};
  assert.equal(run("Verify before sending",job,context)[0].json.html,job.messages[0].html);
  assert.throws(()=>run("Verify before sending",job,context,"test"));
  assert.throws(()=>run("Verify before sending",{...job,part:9},context));
  assert.throws(()=>run("Verify before sending",job,{...context,recipient:"other@demo.local"}));
  for(const field of ["explanation","hadeeth"]) {
    const fake={...row,[field]:row[field]+" "};
    assert.throws(()=>run("Verify before sending",{...job,row:fake,messages:compose(fake,version)},context));
  }
});
test("fresh database refuses delivery without migration, handover or approval",t=>{
  const db=connect(":memory:");t.after(()=>db.close());
  for(const patch of [{complete:false},{oldSenderStopped:false},{jkApprovedRelease:"other"},
    {messageCount:1},{bukhari:[9000],messageCount:1,lastSlot:1}])
    assert.throws(()=>importHistory(db,{...history,...patch},release));
  assert.throws(()=>claim(db));
  importHistory(db,history,release);
  assert.throws(()=>dispatch(db,data,"claim",{...request,release:"stale"},0));
});
test("history blocks main and parallel numbers, source ID and last V1 slot",t=>{
  for(const exclusion of [{bukhari:[1]},{bukhari:[6953]},{hadeethEnc:[4560]}]) {
    const db=setup(t,{...exclusion,lastSlot:0,messageCount:1});
    assert.equal(claim(db).status,"skipped");
    assert.equal(dispatch(db,{...data,records:[two]},"claim",{...request,slot:1},7200000).status,"exhausted");
  }
});
test("overlap, restart and lost acknowledgement never silently resend",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ledger-test-"));
  const file=path.join(dir,"db.sqlite");
  const first=connect(file);importHistory(first,history,release);
  const other=connect(file);
  t.after(()=>{other.close();fs.rmSync(dir,{recursive:true,force:true})});
  const j=claim(first);
  assert.throws(()=>claim(other),/Uncertain/);
  first.close();
  assert.throws(()=>claim(other,1),/Uncertain/);
  assert.throws(()=>ack(other,j,""));
  assert.throws(()=>importHistory(other,history,release));
  assert.equal(ack(other,j).status,"sent");
  assert.throws(()=>ack(other,j));
  assert.equal(claim(other).status,"skipped");
  assert.notEqual(claim(other,1).row.id,j.row.id);
});
test("only reconciled unsent part can resume with a new ticket",t=>{
  const db=setup(t);
  let j=claim(db,0,1600);
  const prior=j;
  j=ack(db,j,"ok0",1600);
  assert.equal(j.part,1);
  assert.throws(()=>ack(db,prior,"ok2",1600));
  dispatch(db,data,"unsent",{ticket:j.ticket,release},0,1600);
  const next=claim(db,1,1600);
  assert.equal(next.part,1);assert.notEqual(next.ticket,j.ticket);
  assert.equal(next.messages[1].html,j.messages[1].html);
  assert.throws(()=>ack(db,j,"old",1600));
  j=next;
  while(j.status==="pending") j=ack(db,j,"ok"+j.part,1600);
  assert.equal(j.status,"sent");
});
test("never recycle exhausted rows or send another alias in later slots",t=>{
  const db=setup(t), seen=new Set();
  for(let slot=0;slot<=records.length;slot++) {
    const j=claim(db,slot);
    if(j.status==="exhausted") {assert(slot>0);return}
    for(const k of keys(j.row)) {assert(!seen.has(k));seen.add(k)}
    dispatch(db,data,"ack",{release,ticket:j.ticket,id:"fake"+slot},slot*7200000);
  }
  assert.fail("did not stop");
});
test("offline gateway rejects unauthenticated, malformed, stale and replayed requests",async t=>{
  const db=setup(t), key="a".repeat(64);
  const server=gateway(db,data,key);
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const post=(path,body,token=key)=>fetch("http://127.0.0.1:"+server.address().port+path,
    {method:"POST",headers:{"Content-Type":"application/json","X-Digest-Key":token},body:JSON.stringify(body)});
  const body={...request,slot:Math.floor(Date.now()/7200000)};
  assert.equal((await post("/claim",body,"bad")).status,403);
  assert.equal((await post("/claim",{})).status,409);
  assert.equal((await post("/claim",request)).status,409);
  assert.equal((await post("/unsent",body)).status,400);
  const j=await (await post("/claim",body)).json();
  assert.equal(j.status,"pending");
  assert.equal((await post("/claim",body)).status,409);
  const receipt={id:"mock",release,ticket:j.ticket};
  assert.equal((await (await post("/ack",receipt)).json()).status,"sent");
  assert.equal((await post("/ack",receipt)).status,409);
});
test("HOLD import is additive and cannot authorize the sender or replace live state",t=>{
  const db=connect(":memory:");
  t.after(()=>db.close());
  const hold={complete:false,oldSenderStopped:false,messageCount:1,lastSlot:1,bukhari:[1],hadeethEnc:[]};
  assert.throws(()=>stageHistory(db,history));
  stageHistory(db,hold);
  stageHistory(db,{...hold,bukhari:[402.2]});
  assert.equal(db.prepare("SELECT count(*) AS n FROM seen").get().n,3);
  assert.equal(db.prepare("SELECT release FROM config").get().release,null);
  assert.throws(()=>claim(db,2),/not approved/);
  assert.throws(()=>importHistory(db,hold,release));
  importHistory(db,history,release);
  assert.throws(()=>stageHistory(db,hold),/live ledger/);
  assert.equal(dispatch(db,{...data,records:[two]},"claim",{...request,slot:2},14400000).status,"exhausted");
});
