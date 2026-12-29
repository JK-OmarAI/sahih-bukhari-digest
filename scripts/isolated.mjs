// Opt-in n8n CLI integration. Private disposable profile, no Gmail transport.
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {randomBytes} from "node:crypto";
import {once} from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import {gateway} from "../src/gateway.mjs";
import {load,connect,importHistory} from "../src/ledger.mjs";
import {compose} from "../src/digest.mjs";

const cli=path.resolve(process.argv[2]);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"digest-test-"));
const env=Object.fromEntries(["SystemRoot","TEMP","TMP","PATH","Path","ComSpec","PATHEXT","WINDIR","LANG"]
  .filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
Object.assign(env,{HOME:dir,USERPROFILE:dir,N8N_USER_FOLDER:dir,N8N_DIAGNOSTICS_ENABLED:"false",
  N8N_VERSION_NOTIFICATIONS_ENABLED:"false",N8N_TEMPLATES_ENABLED:"false",N8N_PERSONALIZATION_ENABLED:"false",
  N8N_COMMUNITY_PACKAGES_ENABLED:"false",N8N_RUNNERS_BROKER_PORT:"25849",NODE_FUNCTION_ALLOW_BUILTIN:"crypto",
  N8N_LISTEN_ADDRESS:"127.0.0.1",N8N_LOG_LEVEL:"info",N8N_RUNNERS_TASK_TIMEOUT:"60"});
async function run(...args) {
  const {stdout,stderr}=await promisify(execFile)(process.execPath,[cli,...args],{
    env,cwd:dir,windowsHide:true,timeout:100000,maxBuffer:16*1024*1024
  }).catch(e=>{throw Error("n8n command failed: "+e.code+" "+(e.stderr||e.stdout||"").slice(-350))});
  console.log(args[0],args[1],stdout.length,stderr.length); if(args[0]==="execute") {
    if(!stdout.includes('"status": "success"')) throw Error("n8n failed: "+(stdout||stderr).slice(-850));
  }
}
async function listen(server) {
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  return "http://127.0.0.1:"+server.address().port;
}
const read=name=>JSON.parse(fs.readFileSync(new URL("../"+name+".json",import.meta.url)));
const wf=read("workflow"), preview=read("preview");
const data=load(), db=connect(":memory:"), limit=1600;
const key=randomBytes(32).toString("hex");
const recipient="capture@digest.local";
importHistory(db,{complete:true,oldSenderStopped:true,jkApprovedRelease:data.release,
  messageCount:0,bukhari:[],hadeethEnc:[],lastSlot:-1},data.release);
const api=gateway(db,data,key,{limit});
const mailbox=[];
const sink=http.createServer(async(req,res)=>{
  const parts=[];
  for await(const chunk of req) parts.push(chunk);
  const body=JSON.parse(Buffer.concat(parts));
  assert.equal(body.recipient,recipient);
  mailbox.push(body);
  res.setHeader("Content-Type","application/json");
  res.end(JSON.stringify({id:"capture-"+mailbox.length}));
});
try {
  const url=await listen(api), dest=await listen(sink);
  const node=name=>wf.nodes.find(n=>n.name===name);
  wf.nodes=wf.nodes.filter(n=>!n.name.startsWith("Preview") && n.name!=="Manual preview");
  delete wf.connections["Manual preview"];
  delete wf.connections["Preview only"];
  Object.assign(node("Every two hours"),{type:"n8n-nodes-base.manualTrigger",typeVersion:1,parameters:{}});
  const settings=node("Delivery settings").parameters;
  settings.jsCode=settings.jsCode.replace('enabled:false,recipient:""','enabled:true,recipient:"'+recipient+'"');
  for(const name of ["Delivery settings","Verify before sending"]) {
    const p=node(name).parameters;
    p.jsCode=p.jsCode.replaceAll("$execution.mode",'"production"');
  }
  for(const n of [node("Reserve once"),node("Record success")]) {
    n.parameters.url=url+new URL(n.parameters.url).pathname;
    n.credentials={httpHeaderAuth:{id:"digestTestHeader",name:"Fixture"}};
  }
  Object.assign(node("Send via Gmail"),{type:"n8n-nodes-base.httpRequest",typeVersion:4.4,
    parameters:{method:"POST",url:dest,sendBody:true,specifyBody:"json",
      jsonBody:'={{ JSON.stringify({recipient:$json.recipient,subject:$json.subject,html:$json.html}) }}',
      options:{timeout:5000}}});
  assert(!wf.nodes.some(n=>n.type.includes("gmail")));
  assert(!preview.nodes.some(n=>!["manualTrigger","code","noOp"].includes(n.type.split(".").pop())));
  wf.id="digestTestOnly02";
  preview.id="digestTestOnly01";
  fs.writeFileSync(path.join(dir,"flows.json"),JSON.stringify([preview,wf]));
  fs.writeFileSync(path.join(dir,"fixture.json"),JSON.stringify([{id:"digestTestHeader",name:"Fixture",
    type:"httpHeaderAuth",data:{name:"X-Digest-Key",value:key}}]));
  await run("import:credentials","--input=fixture.json");
  await run("import:workflow","--input=flows.json");
  await run("execute","--id="+preview.id,"--rawOutput");
  assert.equal(mailbox.length,0);
  console.log("PASS isolated preview");
  await run("execute","--id="+wf.id,"--rawOutput");
  const expected=compose(data.records[0],data.version,limit);
  assert(expected.length>1);
  assert.deepEqual(mailbox,expected.map(({subject,html})=>({recipient,subject,html})));
  assert.equal(db.prepare("SELECT status FROM jobs").get().status,"sent");
  console.log("PASS private loopback mailbox, ordered parts:",mailbox.length);
} finally {
  api.close();sink.close();db.close();
  if(path.dirname(dir)===os.tmpdir() && path.basename(dir).startsWith("digest-test-"))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
