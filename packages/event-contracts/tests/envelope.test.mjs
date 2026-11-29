import { test } from "node:test";
import assert from "node:assert/strict";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { readFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const schemasDir = join(root, "schemas");

async function loadAjv() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  addFormats(ajv);
  for (const f of ["common.schema.json", "envelope.schema.json", "journey.schema.json", "appointment.schema.json"]) {
    ajv.addSchema(JSON.parse(await readFile(join(schemasDir, f), "utf8")), f);
  }
  return ajv;
}

test("a well-formed envelope validates", async () => {
  const ajv = await loadAjv();
  const validate = ajv.getSchema("envelope.schema.json");
  const ok = validate({
    event_id: "01J9ZABCDEFGH012345678",
    type: "journey.milestone_completed",
    version: 1,
    schema_ref: "https://contracts.healuxa.com/events/journey/milestone_completed/v1",
    occurred_at: "2026-05-30T16:00:00Z",
    tenant_id: "healuxa-dubai",
    producer: "transformation-engine",
    payload: { journey_id: "01J9ZJOURNEY00000000001", user_id: "01J9ZUSER00000000000001", milestone_id: "01J9ZMILE00000000000001", completed_at: "2026-05-30T16:00:00Z" },
  });
  assert.equal(ok, true, JSON.stringify(validate.errors));
});

test("an envelope with a bad type pattern fails", async () => {
  const ajv = await loadAjv();
  const validate = ajv.getSchema("envelope.schema.json");
  const ok = validate({
    event_id: "01J9ZABCDEFGH012345678",
    type: "JourneyMilestoneCompleted",
    version: 1,
    schema_ref: "https://x/y",
    occurred_at: "2026-05-30T16:00:00Z",
    tenant_id: "healuxa-dubai",
    producer: "transformation-engine",
    payload: {},
  });
  assert.equal(ok, false);
});

test("milestone payload rejects unknown fields (additionalProperties: false)", async () => {
  const ajv = await loadAjv();
  const validate = ajv.getSchema("journey.schema.json#/$defs/JourneyMilestoneCompleted");
  const ok = validate({
    journey_id: "01J9ZJOURNEY00000000001",
    user_id: "01J9ZUSER00000000000001",
    milestone_id: "01J9ZMILE00000000000001",
    completed_at: "2026-05-30T16:00:00Z",
    surprise_field: "drift!",
  });
  assert.equal(ok, false);
});

test("referral events validate against their payload schemas and reject free text", async () => {
  const ajv = await loadAjv();
  const created = ajv.getSchema("journey.schema.json#/$defs/JourneyReferralCreated");
  const base = {
    referral_id: "01J9ZREF0000000000000001",
    journey_id: "01J9ZJRNY000000000000001",
    user_id: "01J9ZCST0000000000000001",
    referrer_type: "provider",
    referrer_id: "01J9ZPRV0000000000000001",
    referred_by: "01J9ZDCT0000000000000002",
    recipient_type: "facility",
    recipient_id: "01J9ZFAC0000000000000001",
    service_category: "lab",
    status: "pending",
    recipient_status: "pending",
  };
  assert.ok(created({ ...base, created_at: "2026-11-29T10:00:00Z" }), JSON.stringify(created.errors));
  assert.equal(created({ ...base, created_at: "2026-11-29T10:00:00Z", note: "fasting" }), false, "notes never travel in events");
  const changed = ajv.getSchema("journey.schema.json#/$defs/JourneyReferralStatusChanged");
  assert.ok(changed({ ...base, status: "accepted", action: "customer_accepted", actor_type: "customer", changed_at: "2026-11-29T10:05:00Z" }), JSON.stringify(changed.errors));
  assert.equal(changed({ ...base, action: "approved", actor_type: "customer", changed_at: "2026-11-29T10:05:00Z" }), false);
  const unlocked = ajv.getSchema("journey.schema.json#/$defs/JourneyMilestoneUnlocked");
  assert.ok(unlocked({ journey_id: base.journey_id, user_id: base.user_id, milestone_id: "01J9ZM1E0000000000000002", depends_on_milestone_id: "01J9ZM1E0000000000000001", unlocked_at: "2026-11-29T11:00:00Z" }));
});
