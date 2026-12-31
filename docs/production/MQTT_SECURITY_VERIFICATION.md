# EcoSphere AI — MQTT Security Verification (Phase 1)

## 1. Fixes Implemented

### A. Pre-Persistence Recursive Secret Redaction (`src/server/iot/iotEngine.ts`, `src/server/mqttWorker.ts`, `src/server/telemetryEngine.ts`)
- Expanded `SECRET_KEY_PATTERN` to match case-insensitive variants: `deviceToken`, `device_token`, `accessToken`, `refreshToken`, `authToken`, `idToken`, `clientSecret`, `privateKey`, `apiKey`, `token`, `password`, `passwd`, `pwd`, `secret`, `authorization`, `bearer`, `credential`, `cookie`, `set-cookie`, `signature`.
- Updated `redactSecrets()` to recursively traverse objects/arrays (depth-capped at 16) and sanitize string values containing `Bearer <token>` or PEM private-key blocks.
- Updated `redactSecretsFromJson()` to sanitize both valid JSON and malformed/truncated JSON or raw key-value strings **before** persistence into `telemetry_dead_letters`, capping output length at 2048 chars and falling back to a safe metadata object if a malformed payload still looks sensitive.
- Added `stripSecretKeys()` and applied it in `mqttWorker.ts` before invoking `ingestTelemetry()` so `deviceToken` and other secrets never enter the ingestion engine.
- Also wrapped `telemetryEngine.ts:recordDeadLetterAndFail()` with `redactSecretsFromJson()` so HTTP-ingested rejected payloads cannot persist raw secrets either.

### B. Strict Topic & Device Validation (`src/server/mqttWorker.ts`)
- Added `parseTelemetryTopic(topic, topicPattern)` enforcing `ecosphere/devices/{deviceId}/telemetry` (exact 4-segment match, single `+` wildcard, rejects empty strings, `#`/`+`, `..`, null bytes, extra segments, and invalid device ID characters).
- Rejects `payload.deviceId !== topicDeviceId` with `MQTT_TOPIC_DEVICE_MISMATCH`.
- Explicitly verifies device exists (`MQTT_UNKNOWN_DEVICE`), is not retired (`MQTT_DEVICE_RETIRED`), is not disabled (`MQTT_DEVICE_DISABLED`), uses `protocol === 'MQTT'` (`MQTT_DEVICE_PROTOCOL_MISMATCH`), and has `mode === 'PHYSICAL'` (`MQTT_DEVICE_NOT_PHYSICAL`).
- Preserves existing `verifyDeviceCredential()` scrypt verification (`MQTT_DEVICE_AUTH_FAILED`).
- Forces `dataOrigin: 'REAL_SENSOR_DATA'` only after all checks pass (and `telemetryEngine` retains secondary mode/protocol enforcement).
- Added double-start guard (`this.started`) in `start()`, accurate `running`/`status` transitions on `connect`, `reconnect`, `close`, `error`, and `stop()`, credential-stripping `redactUrl()`, and `rejectUnauthorized: true` TLS default.
- Only increments `messagesProcessed` for unique (non-deduplicated) ingested measurements.
- Added optional `connectFn` injection in `MqttWorkerOptions` for isolated broker testing without weakening production defaults.

### C. Configuration Alignment
- Updated `.env.example` and `docs/DEPLOYMENT_RUNBOOK.md` from `ecosphere/telemetry/#` to `MQTT_TOPIC_PREFIX=ecosphere/devices/+/telemetry`.

## 2. Automated Verification (`src/server/mqttSecurity.test.ts`)
Executed via `npx tsx --test src/server/mqttSecurity.test.ts`: **3/3 tests passed**.

Verified cases:
1. Valid topic parsing (`ecosphere/devices/dev-phys-01/telemetry`) and rejection of empty, wildcard (`+`, `#`), legacy prefix, extra segment, traversal (`..`), and foreign prefix topics.
2. Recursive case-insensitive secret redaction across nested JSON (`DeviceToken`, `apiKey`, `client_secret`, `authorization: Bearer ...`, `password`, `accessToken`, `refreshToken`, `privateKey`) and unclosed malformed JSON.
3. End-to-end worker flow against real `BackendDatabase(':memory:')` + fake `EventEmitter` MQTT client:
   - Double-start guard creates only 1 client; `rejectUnauthorized: true`; status URL strips embedded broker credentials.
   - Valid message with matching `payload.deviceId` accepted (`REAL_SENSOR_DATA`).
   - Valid message without `payload.deviceId` accepted using validated topic `deviceId`.
   - Duplicate `measurementId` deduplicated (does not re-broadcast or inflate `messagesProcessed`).
   - Rejections verified for invalid topics, topic/payload mismatch, unknown device, disabled device, retired device, non-MQTT (`HTTPS_REST`) device, `SIMULATED` device, invalid token, missing token, malformed JSON, non-object JSON, invalid timestamp, unit mismatch, and invalid value type.
   - Every stored `telemetry_dead_letters` row in SQLite asserted free of all test device tokens, `apiKey`, `password`, and broker URL credentials.
   - Captured `console.log`/`warn`/`error` output asserted free of all secrets.
   - `error` (redacts `lastError`), `reconnect`, `close`, `stop()`, and clean restart after `stop()` verified.

## 3. Honest Limitations
- No live external MQTT broker (`mqtts://...`) credentials are configured in this workspace; testing used an isolated fake client simulating `mqtt.MqttClient`. Live TLS handshake, broker ACLs, and mutual TLS remain to be verified against the real staging broker in deployment phase.
