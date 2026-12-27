import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {choose,plan,compose} from "../src/digest.mjs";
const wf=JSON.parse(fs.readFileSync(new URL("../workflow.json",import.meta.url)));
const config={enabled:true,recipient:"nobody@local.invalid"};
const valid={...config,recipient:"tester@demo.local"};
const source=(text="مثال للاختبار فقط",num=1)=>({metadata:{name:"Sahih al Bukhari"},
  hadiths:[{hadithnumber:num,text,reference:{book:1,hadith:1}}]});
test("one number per two-hour UTC window",()=>{
  assert.deepEqual(choose(0),choose(7199999));assert.equal(choose(7200000).number,2);
  assert.throws(()=>choose(-1));
});
test("full rotation skips nine known blanks",()=>{
  const numbers=Array.from({length:7554},(_,i)=>choose(i*7200000).number);
  assert.equal(new Set(numbers).size,7554);
  assert.equal(numbers.at(-1),7563);assert(!numbers.includes(5710));
  assert.equal(choose(7554*7200000).number,1);
});
test("a manual trigger, test run or disabled configuration never sends",()=>{
  for(const a of [[valid,"production",false],[valid,"test",true],[{},"production",true],[valid,undefined,true]]){
    const job=plan(0,...a);assert(!job.deliver);assert(!("recipient" in job));
  }
});
test("reject missing and unsafe recipients before network access",()=>{
  for(const recipient of [null,"","a,b@local.test","ok@site.com\nBCC:abc","a@example.com",config.recipient])
    assert.throws(()=>plan(0,{enabled:true,recipient},"production",true));
});
test("same and older slots are skipped after success",()=>{
  assert.equal(plan(0,valid,"production",true,0),null);
  assert.equal(plan(0,valid,"production",true,2),null);
  assert(plan(7200000,valid,"production",true,0).deliver);
});
test("siblings cannot replace the exact number",()=>{
  const s=source();s.hadiths.unshift(source("مثال جانبي",1.2).hadiths[0]);
  const msg=compose(s,choose(0));
  assert(msg.html.includes("مثال للاختبار فقط"));assert(!msg.html.includes("جانبي"));
  s.hadiths.push(s.hadiths[1]);assert.throws(()=>compose(s,choose(0)));
});
test("unrelated or incomplete source data fails closed",()=>{
  for(const s of [null,{},source(""),source("Latin"),source("ب",2),source("نص\u202e"),{...source(),metadata:{name:"other"}}])
    assert.throws(()=>compose(s,choose(0)));
});
test("Arabic and diacritics survive, markup stays text, empty references stay hidden",()=>{
  const s=source('نَصّ <img src="x"> &');s.hadiths[0].reference={book:0,hadith:0};
  const {html}=compose(s,choose(0));
  assert(html.includes('dir="rtl"')&&html.includes("نَصّ &lt;img")&&html.includes("&amp;"));
  assert(!html.includes("<img")&&!html.includes("الكتاب 0"));
  assert(html.includes(choose(0).url));
});
test("inactive portable workflow and complete graph",()=>{
  assert.equal(wf.active,false);assert(!JSON.stringify(wf).includes('"credentials"'));
  const names=new Set(wf.nodes.map(n=>n.name));assert.equal(names.size,wf.nodes.length);
  for(const [k,c]of Object.entries(wf.connections)) {
    assert(names.has(k));for(const e of c.main.flat())assert(names.has(e.node));
  }
  assert.equal(wf.connections["Send enabled"].main[1][0].node,"Preview result");
  assert.equal(wf.connections["Send via Gmail"].main[0][0].node,"Record success");
  assert.equal(wf.nodes.find(n=>n.name==="Send via Gmail").retryOnFail,false);
});
test("simulate the exported Code nodes, including the Gmail acknowledgement",()=>{
  const state={},cache={};let mode="test";
  function run(name,json={}){
    const src=wf.nodes.find(n=>n.name===name).parameters.jsCode;
    const out=vm.runInNewContext("(function(){"+src+"})()",{
      Date:{now:()=>0},$input:{first:()=>({json})},$execution:{mode},
      $getWorkflowStaticData:()=>state,$:n=>({first:()=>({json:cache[n]})})
    },{timeout:500});
    return cache[name]=out[0]?.json;
  }
  run("Choose number",run("Preview only"));assert.equal(run("Prepare message",source()).deliver,false);
  mode="production";
  assert.equal(run("Choose number",run("Delivery settings")).deliver,false);
  const enabled={...valid,scheduled:true};
  run("Choose number",enabled);assert(run("Prepare message",source()).deliver);
  assert.throws(()=>run("Record success"));assert.deepEqual(state,{});
  assert.equal(run("Record success",{id:"mock"}).status,"sent");
  assert.equal(run("Choose number",enabled),undefined);
});

test("standalone preview has a single manual path and no mail transport",()=>{
  const demo=JSON.parse(fs.readFileSync(new URL("../preview.json",import.meta.url)));
  assert(!demo.active);
  assert.deepEqual(demo.nodes.map(n=>n.type.split(".").pop()),
    ["manualTrigger","code","code","httpRequest","code","noOp"]);
  for(const [i,n] of demo.nodes.slice(0,-1).entries())
    assert.equal(demo.connections[n.name].main[0][0].node,demo.nodes[i+1].name);
});
