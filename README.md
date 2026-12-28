# Sahih al-Bukhari Digest · حديث من صحيح البخاري

![Select a number for the current two-hour window, validate the Arabic source and preview a right-to-left email.](docs/overview.png)

**للمعاينة فقط** حمّل [ملف المعاينة](preview.json) وافتحه في n8n. شغّل المسار اليدوي لعرض النص ورقم الحديث ورابط مصدره. لا يحتوي هذا الملف على عقدة إرسال أو مؤقت. الترقيم يتبع النسخة الرقمية المحددة وقد يختلف بين الطبعات.

<!-- BW-VA1 -->
## Workflow map

The manual export contains no Gmail node. The separate scheduled workflow ships inactive.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/visual-architecture/workflow-dark.png">
  <img src="docs/visual-architecture/workflow-light.png" alt="Sahih al-Bukhari Digest · Start → Choose number → Arabic source → Compose email" width="100%">
</picture>

[Light SVG](docs/visual-architecture/workflow-light.svg) · [Dark SVG](docs/visual-architecture/workflow-dark.svg) · [Source references](docs/visual-architecture/SOURCES.md) · [Editable data](docs/visual-architecture/diagram.json)

<details>
<summary>System architecture</summary>

![Sahih al-Bukhari Digest components and boundaries](docs/visual-architecture/architecture.png)

[Open architecture SVG](docs/visual-architecture/architecture.svg)

</details>

<!-- /BW-VA1 -->

## Read before sending

Import [preview.json](preview.json) in n8n. Execute the manual trigger and inspect the subject, HTML and source URL in **Preview result**. This path makes one HTTPS request for the selected number. It has no email node and requires no Gmail credential.

The [pinned Arabic edition](https://github.com/fawazahmed0/hadith-api/tree/796b4dee5e50df901bebc7e85002677fa2758e3b/editions/ara-bukhari) supplies the text. The workflow preserves its wording, escapes HTML and links back to the exact source file. It checks the structure of the data. Religious interpretation and authentication are outside its scope.

| Source check | Result |
| --- | --- |
| Entries in the pinned index | 7,589 |
| Additional decimal-numbered variants outside the rotation | 26 |
| Empty integer-numbered entries skipped | 9 |
| Integer IDs in one complete rotation | **7,554** |

Each two-hour UTC window maps to one number. The next window advances the rotation even if a run was missed. The message includes book and in-book references when both are available. An ambiguous number, unexpected edition or missing Arabic text stops the run.

## Optional Gmail workflow

1. Import [workflow.json](workflow.json) separately. It starts inactive with delivery disabled.
2. In **Delivery settings**, enter one consenting recipient locally. Choose your Gmail credential in n8n. Keep configured exports private.
3. Only after review, set `enabled` to `true` in that node and activate the two-hour schedule. Manual runs remain previews. Disable delivery or unpublish to stop.
4. Use a single active copy and avoid overlapping executions. Check the Sent folder before retrying an uncertain delivery.

An HTTP request times out after 15 seconds. The workflow stops on errors. Gmail has no automatic resend. A successful Gmail message ID lets the workflow store its last window in n8n workflow static data. This best-effort guard depends on successful state persistence. Overlapping executions or a crash between delivery and persistence can still duplicate a message. Monitor failures in your n8n instance.

## Reproduce the checks

Use Node.js 22 or newer. No npm dependencies are required.

```sh
node build.mjs --check
node --test test/digest.test.mjs
```

The tests run offline and simulate the exported Code nodes. To check the pinned index over HTTPS, run `node scripts/check-source.mjs` or pass a local copy of the index as its first argument. This verifies the rotation against the complete index without making thousands of individual requests.

Edit [the selection and formatting logic](src/digest.mjs) or [the workflow builder](build.mjs), then run `node build.mjs` to refresh both exports. The offline suite does not verify a deployed scheduler or Gmail delivery.
