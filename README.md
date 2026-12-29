# Sahih al-Bukhari Digest V2 · حديث من صحيح البخاري

<div dir="rtl" lang="ar">

نشرة عربية مجانية تنقل نص الحديث وشرحه كاملين من <a href="https://hadeethenc.com/ar/">موسوعة الأحاديث النبوية</a>. لكل حديث رابط مباشر ورقم الموسوعة وإحالته إلى صحيح البخاري. تختلف أرقام المصدرين. لا تُستخدم نماذج ذكاء اصطناعي لكتابة المحتوى الديني أو شرحه أو تلخيصه أو ترجمته.

للمعاينة، افتح <a href="preview.json">ملف المعاينة</a> في n8n وشغّل المسار اليدوي. لا يطلب الملف بيانات دخول ولا يتصل بالبريد. الإرسال التلقائي في ملف التشغيل معطّل بانتظار المراجعة.

</div>

**HOLD · Review branch.** [Manual preview](preview.json) rotates three examples locally. [Scheduled workflow](workflow.json) is inactive, has no recipient or saved credentials, and retains the two-hour UTC timer. The [V1 overview](docs/overview.png) documents the previous version only.

![Two-hour trigger, SQLite reservation, exact content checks and a Gmail receipt with four stop paths](docs/visual-architecture/workflow-dark.png)

[Editable SVG](docs/visual-architecture/workflow-dark.svg) · [Source map](docs/visual-architecture/SOURCES.md) · [Boundaries](docs/visual-architecture/architecture.png)

## Source and coverage

[HadeethEnc.com](https://hadeethenc.com/ar/) supplies the Arabic text, complete explanation, grade, attribution and references. Keep attribution, the link and version with every part. Retain the source notice, allow free access, avoid advertising, and report corrections to the publisher. [Official API and terms](https://hadeethenc.com/ar/api-docs). The source material is governed by its publisher's terms.

The [offline snapshot](data/approved.json) contains the original export notice, download URLs, UTC fetch time, checksums and selected rows. Its filename denotes technical acceptance only. A separate owner decision governs delivery. On refresh the official CSV and SQLite exports must agree on IDs, text, explanation, attribution and grade. Arabic fields never pass through normalization before display.

Only rows graded صحيح and attributed رواه البخاري or متفق عليه with an explicit, parseable صحيح البخاري citation qualify. Every cited number also needs a distinctive seven-word match in the [pinned V1 edition](https://github.com/fawazahmed0/hadith-api/tree/796b4dee5e50df901bebc7e85002677fa2758e3b/editions/ara-bukhari). Common phrases are excluded. Normalization applies only to comparison keys. Other matching numbers can suppress a repeat but are never printed as references. This is a conservative selection, not a complete edition or a scholarly ruling. Parallel narrations with different wording may need manual review.

The v1.9.0 run checked 3,582 rows. It excluded 1,931 by attribution or grade, 1,205 by citation and 80 by edition matching. Of 366 eligible source records, 352 remain in an empty-history rotation. The selector stops on exhaustion. Do not clear history to restart it.

## Build and verify

Use Node.js 24 with node:sqlite and Python 3.11+ with SQLite deserialize support. No npm or pip installs are required for the core. Run in the checkout root.

```sh
node build.mjs --check
node --test test/digest.test.mjs
python -B test/source_test.py
node scripts/check-source.mjs
```

Prepare each release in a separate clean checkout with `python -B scripts/release.py`. This downloads fresh exports over HTTPS, verifies the pinned comparison index, writes the snapshot atomically, replays raw data, regenerates exports, checks live REST samples and runs offline tests. Any failure blocks release. Keep the installed snapshot unchanged during preparation. The source client uses a 20-second socket timeout and up to three attempts for transient failures. Raw downloads stay under the ignored .private directory. Recheck them locally with `python -B scripts/audit.py`. The running digest uses the pinned local data without network access to the publisher.

Run `node scripts/isolated.mjs /path/to/n8n/bin/n8n` against an installed n8n CLI. This imports the preview and a test-only copy in a disposable profile. A manual trigger simulates production mode. An in-memory loopback mailbox replaces Gmail, and a 1,600-byte test cap exercises multiple parts. No live timer or real mailbox is tested. Tested with n8n 2.45.7.

## Handover and recovery

See the [operator runbook](docs/OPERATIONS.md) before migration. A HOLD import cannot enable sending. Each scheduled message requires a release-pinned record, literal comparison of both fields after HTML decoding and a reservation. The normal 80,000-byte HTML budget fits every selected record in this snapshot. The splitter preserves complete graphemes and whitespace. A receipt advances one part at a time. Any uncertain send requires reconciliation.

There is no paywall, advertising, AI provider or fallback content generator. No live deployment or delivery is implied by this repository.
