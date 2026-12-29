# Operator runbook · HOLD

## While the original sender is running

Keep V2 unpublished in n8n. Use only [preview.json](../preview.json) or the isolated CLI harness. Leave the original schedule, credentials and workflow untouched. Keep configured exports, SQLite, receipts and history in an operator-only directory outside Git and synchronized drives. Never expose the local gateway to the public network.

Export the original workflow's sent numbers and reconcile them with the mail provider's Sent folder and successful execution receipts. Include uncertain numbers conservatively as exclusions. Reconcile different editions before import. Never infer the history of a random selection from timestamps. Reject missing numbers. The input counts observations, including repeated evidence. Use integer two-hour UTC slots calculated as floor(Unix seconds / 7200). A synthetic example follows.

```json
{"complete":false,"oldSenderStopped":false,"messageCount":2,"lastSlot":100,"bukhari":[1,402.2],"hadeethEnc":[]}
```

```sh
node scripts/operator.mjs stage /private/hold.sqlite /private/stage.json
node scripts/rehearse.mjs /private/hold.sqlite /private/stage.json
```

Staging is additive and records a null release. It refuses an approved database. The rehearsal verifies all staged exclusions, runs the rotation without sending, checks the block and checks the ledger bytes again. Imported numbers are private. The candidate dataset and workflow exports contain no recipient history.

## Only after explicit cutover approval

1. Verify the candidate from [release preparation](../README.md), inspect any data differences, record the snapshot SHA-256 and confirm the isolated mailbox check. Review aliases and any unmatched legacy records. Keep the prior workflow and its state available. Never run the two timers concurrently.
2. Obtain the owner's decision for the exact revision. Stop the previous sender only within the approved handover, drain in-flight jobs, reconcile missing acknowledgements, fetch the final delta, repeat staging and verify coverage. Allow for mail retained outside the connected account. A completeness flag is an operator attestation. The gateway cannot discover a second live n8n instance.
3. Preserve a private backup. Use the **same** staged ledger and a reconciled manifest with all exclusions, correct count, final slot, complete and oldSenderStopped set to true, and jkApprovedRelease set to the exact snapshot SHA-256. Only then use `node scripts/operator.mjs import /private/hold.sqlite /private/final.json`. Import never removes exclusions. A pending job prevents migration.
4. On the same trusted host and network namespace as n8n, supply DIGEST_APPROVED_RELEASE and a random 32-byte lowercase hex DIGEST_KEY through private runtime configuration. Launch `node scripts/operator.mjs serve /private/hold.sqlite` through a windowless process supervisor on Windows. It binds to 127.0.0.1 port 8764. Use a private n8n HTTP Header Auth credential named for this project with header X-Digest-Key on both gateway requests. Use n8n's own Gmail credential on the mail node. Restrict access to trusted operators. Check that the JavaScript runner permits the built-in crypto module. Never remove a platform network restriction to make this work.
5. Keep a single active copy. Configure one consenting address locally in Delivery settings, enable only the reviewed scheduled path, and supervise the first approved delivery. The UTC interval is two hours. Disabled or test runs cannot reserve. Stop on exhaustion. A complete part must receive a Gmail message ID before the next part is issued.

## Failures and immediate rollback

- An upstream outage blocks a new release. The installed version needs only its local snapshot. A corrupt snapshot or changed pin blocks sending. Never invent replacement content.
- Do not manually retry the Gmail node, replay a saved execution or reset the ledger. An execution can fail between actual acceptance and receipt storage. Check the provider's Sent folder before resolving a pending job. Inspect `node scripts/operator.mjs pending /private/hold.sqlite` locally. Keep tickets private.
- Only after independent review, use `node scripts/operator.mjs resolve /private/hold.sqlite /private/proof.json`. The proof includes the exact pending ticket, reviewed set to true, outcome set to sent with the actual provider id, or unsent only after non-delivery is confirmed. Ambiguous outcomes stay blocked. The next scheduled run can resume the unconfirmed part or the next unsent part. Retain committed receipts.
- Before cutover, leave V1 untouched and discard no data. For an authorized rollback after cutover, disable V2 first, drain and reconcile every pending send, preserve the ledger, and transfer new exclusions into the prior sender before resuming it. If V1 cannot honor them, keep delivery paused until reconciled. The local Git backup restores code only. It does not restore the provider or rewind sent mail.
- Restore a verified bundle in a new directory with `git -c core.autocrlf=false clone -b main rollback.bundle restored-v1`. Compare the base commit and run the V1 build check and tests before using it. Never overwrite a live checkout or a newer database.
