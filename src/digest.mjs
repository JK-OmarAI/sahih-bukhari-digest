// These pure functions are also embedded verbatim in the n8n export by build.mjs.
export function choose(now) {
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("Invalid clock");
  const slot = Math.floor(now / 7200000);
  // Nine empty entries in this specific Arabic edition. See scripts/check-source.mjs.
  const empty = [5710, 5711, 5712, 5774, 5775, 6074, 6075, 6174, 6175];
  let number = 1 + (slot % (7563 - empty.length));
  for (const gap of empty) if (number >= gap) number++;
  const revision = "796b4dee5e50df901bebc7e85002677fa2758e3b";
  const url = "https://raw.githubusercontent.com/fawazahmed0/hadith-api/" +
    revision + "/editions/ara-bukhari/" + number + ".json";
  return {slot, number, url};
}

export function plan(now, config, mode, scheduled, lastSent) {
  const chosen = choose(now);
  const deliver = config.enabled === true && scheduled === true && mode === "production";
  if (!deliver) return {...chosen, deliver: false};
  const recipient = config.recipient;
  if (typeof recipient !== "string" || recipient.length > 254 ||
      !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}$/.test(recipient) ||
      /\.(?:invalid|example|test|localhost)$/i.test(recipient) ||
      /@example\.(com|net|org)$/i.test(recipient)) {
    throw new Error("Set one valid recipient in the scheduled configuration");
  }
  if (lastSent != null) {
    if (!Number.isSafeInteger(lastSent)) throw new Error("Invalid last-sent state");
    if (lastSent >= chosen.slot) return null;
  }
  return {...chosen, deliver: true, recipient};
}

export function compose(source, request) {
  if (source?.metadata?.name !== "Sahih al Bukhari" ||
      !Array.isArray(source.hadiths) || source.hadiths.length > 16) {
    throw new Error("Unexpected edition or response shape");
  }
  const matching = source.hadiths.filter(h => h?.hadithnumber === request.number);
  if (matching.length !== 1) throw new Error("Missing or ambiguous narration number");
  const {text, reference} = matching[0];
  if (typeof text !== "string" || !/[ء-ي]/u.test(text) || text.length > 30000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(text)) {
    throw new Error("Missing or unsafe Arabic text");
  }
  const valid = n => Number.isSafeInteger(n) && n > 0;
  const citation = valid(reference?.book) && valid(reference?.hadith)
    ? "الكتاب " + reference.book + " · الحديث " + reference.hadith + " في الكتاب"
    : "رقم الرواية في المصدر " + request.number;
  const escape = s => s.replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
  const subject = "صحيح البخاري · حديث رقم " + request.number;
  const html = '<div lang="ar" dir="rtl" style="background:#060608;padding:24px;font-family:Tahoma,Arial,sans-serif">' +
    '<article style="max-width:640px;margin:auto;background:#0d0e12;border-top:4px solid #c81e2b;padding:24px">' +
    '<h1 style="font-size:22px;color:#f4f4f6">' + subject + '</h1>' +
    '<p style="color:#b4b9c4">' + citation + '</p>' +
    '<p style="font-size:20px;line-height:2;color:#f4f4f6;white-space:pre-wrap">' +
    escape(text) + '</p><a style="color:#f05661" href="' + escape(request.url) +
    '">مراجعة النص في المصدر العربي</a></article></div>';
  return {...request, subject, html};
}
