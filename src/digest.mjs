// Shared with n8n Code nodes. No network or model calls.
export function plan(now, config, mode) {
  if (!Number.isSafeInteger(now) || now < 0) throw Error("Invalid clock");
  const slot = Math.floor(now / 7200000);
  const deliver = config.enabled === true && config.scheduled === true && mode === "production";
  if (!deliver) return {slot, deliver};
  const {recipient} = config;
  if (typeof recipient !== "string" || recipient.length > 254 ||
      !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}$/.test(recipient) ||
      /\.(?:invalid|example|test|localhost)$/i.test(recipient) ||
      /@example\.(com|net|org)$/i.test(recipient)) throw Error("Set one consenting recipient");
  return {slot, deliver, recipient};
}

export function render(row, version, part, index, total) {
  const escape = s => s.replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;").replaceAll("\r","&#13;");
  const ref = row.numbers.join("، ");
  const url = "https://hadeethenc.com/ar/browse/hadith/" + row.id;
  const subject = "صحيح البخاري · " + ref + (total > 1 ? " · " + (index+1) + "/" + total : "");
  const section = (label, text) => text ?
    '<h2 style="font-size:17px;color:#b4b9c4">' + label + '</h2>' +
    '<p style="font-size:20px;line-height:2;white-space:pre-wrap;color:#f4f4f6">' +
    escape(text) + '</p>' : "";
  const html = '<div lang="ar" dir="rtl" style="background:#060608;padding:16px;font-family:Cairo,Tahoma,Arial,sans-serif">' +
    '<article style="max-width:640px;margin:auto;background:#0d0e12;border-top:4px solid #c81e2b;padding:22px">' +
    '<h1 style="font-size:22px;color:#f4f4f6">' + subject + '</h1>' +
    '<div style="color:#b4b9c4">' + escape(row.reference) + ' · ' + escape(row.attribution) + '</div>' +
    section("نص الحديث",part.hadeeth) + section("الشرح",part.explanation) +
    '<a style="color:#f05661" href="' + url + '">المصدر والناشر · HadeethEnc.com · ' + row.id +
    ' · ' + version + '</a></article></div>';
  return {subject, html, url};
}

export function verify(row, version, messages) {
  const fail = () => {throw Error("FAIL: source or message mismatch")};
  if (!Number.isSafeInteger(row?.id) || row.id < 1 || row.grade !== "صحيح" ||
      !["رواه البخاري","متفق عليه"].includes(row.attribution) ||
      !/^v\d+\.\d+\.\d+$/.test(version) || !Array.isArray(messages) || !messages.length ||
      ![row.hadeeth,row.explanation].every(s => typeof s === "string" && /[ء-ي]/u.test(s) &&
         !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(s))) fail();
  const citation = /^صحيح البخاري \([1-9]\/ *[0-9]+\) \(([1-9]\d{0,3})\)(?:، \([1-9]\/ *[0-9]+\) \(([1-9]\d{0,3})\))?$/.exec(row.reference);
  if (!citation || JSON.stringify(citation.slice(1).filter(Boolean).map(Number)) !== JSON.stringify(row.numbers) ||
      !row.numbers.every(n => n <= 7563 && row.aliases.includes(n))) fail();
  let text = "", explanation = "";
  const decode = s => s.replaceAll("&#13;","\r").replaceAll("&#39;","'").replaceAll("&quot;",'"')
    .replaceAll("&gt;",">").replaceAll("&lt;","<").replaceAll("&amp;","&");
  for (const [i,part] of messages.entries()) {
    if (typeof part.hadeeth !== "string" || typeof part.explanation !== "string" ||
        (!part.hadeeth && !part.explanation) || (explanation && part.hadeeth)) fail();
    const expected = render(row,version,part,i,messages.length);
    for (const k of ["html","url","subject"]) if (part[k] !== expected[k]) fail();
    const fields = [...part.html.matchAll(/<p [^>]*>([^<]*)<\/p>/g)].map(m => decode(m[1]));
    if (JSON.stringify(fields) !== JSON.stringify([part.hadeeth,part.explanation].filter(Boolean))) fail();
    text += part.hadeeth;
    explanation += part.explanation;
  }
  if (text !== row.hadeeth || explanation !== row.explanation) fail();
  return true;
}

export function compose(row, version, limit = 80000) {
  if (!Number.isSafeInteger(limit) || limit < 1600) throw Error("Invalid byte limit");
  const whole = {hadeeth:row.hadeeth,explanation:row.explanation};
  let chunks = [whole];
  if (Buffer.byteLength(render(row,version,whole,0,1).html) > limit) {
    chunks = [];
    const segmenter = new Intl.Segmenter("ar",{granularity:"grapheme"});
    for (const key of ["hadeeth","explanation"]) {
      const empty = {hadeeth:"",explanation:""};
      const size = s => Buffer.byteLength(render(row,version,{...empty,[key]:s},99998,99999).html);
      const units = Array.from(segmenter.segment(row[key]), x => x.segment);
      for (let start=0; start<units.length;) {
        let lo=start, hi=units.length;
        while (lo < hi) {
          const mid = Math.ceil((lo+hi)/2);
          if (size(units.slice(start,mid).join("")) <= limit) lo=mid;
          else hi=mid-1;
        }
        if (lo === start) throw Error("Cannot fit a whole grapheme");
        let end=lo;
        if (end<units.length) {
          while (end>start && !/\s/u.test(units[end-1])) end--;
          if (end===start) end=lo;
        }
        chunks.push({...empty,[key]:units.slice(start,end).join("")});
        start=end;
      }
    }
  }
  const messages = chunks.map((p,i) => ({...p,...render(row,version,p,i,chunks.length)}));
  if (messages.some(m=>Buffer.byteLength(m.html)>limit)) throw Error("Oversize message");
  verify(row,version,messages);
  return messages;
}
