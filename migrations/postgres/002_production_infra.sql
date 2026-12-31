-- EcoSphere AI — Production Infrastructure PostgreSQL Migration (002_production_infra.sql)
-- Adds migration tracking, distributed MQTT worker leases, transactional realtime event
-- outbox (+ pg_notify trigger for multi-instance WebSocket fan-out), durable object storage
-- manifest, and explicit telemetry idempotency index verification.

CREATE TABLE IF NOT EXISTS ecosphere_schema_migrations (
  version TEXT PRIMARY KEY,
  checksum_sha256 TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Distributed worker lease for single-active MQTT consumer coordination across Cloud Run instances
CREATE TABLE IF NOT EXISTS worker_leases (
  lease_name TEXT PRIMARY KEY,
  holder_id TEXT NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  renewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_worker_leases_expires_at
  ON worker_leases (expires_at);

-- Transactional outbox for multi-instance WebSocket fan-out (paired with LISTEN/NOTIFY)
CREATE TABLE IF NOT EXISTS realtime_event_outbox (
  event_id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  device_id TEXT,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_realtime_outbox_created_at
  ON realtime_event_outbox (created_at DESC);

CREATE OR REPLACE FUNCTION ecosphere_notify_realtime_outbox()
RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify(
    'ecosphere_realtime',
    json_build_object(
      'eventId', NEW.event_id,
      'eventType', NEW.event_type,
      'deviceId', NEW.device_id
    )::text
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_realtime_event_outbox_notify ON realtime_event_outbox;
CREATE TRIGGER trg_realtime_event_outbox_notify
  AFTER INSERT ON realtime_event_outbox
  FOR EACH ROW
  EXECUTE FUNCTION ecosphere_notify_realtime_outbox();

-- Durable object storage manifest tracking local & Google Cloud Storage artifacts
CREATE TABLE IF NOT EXISTS storage_object_manifest (
  id TEXT PRIMARY KEY,
  backend TEXT NOT NULL CHECK (backend IN ('local', 'gcs')),
  bucket_name TEXT,
  object_key TEXT NOT NULL,
  privacy_class TEXT NOT NULL CHECK (privacy_class IN ('private', 'public_derivative')),
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  sha256 TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  owner_uid TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (backend, object_key)
);

CREATE INDEX IF NOT EXISTS idx_storage_manifest_entity
  ON storage_object_manifest (entity_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_storage_manifest_sha256
  ON storage_object_manifest (sha256);

-- Reinforce telemetry idempotency at the index level (device_id, measurement_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_environmental_measurements_device_meas_uidx
  ON environmental_measurements (device_id, measurement_id);
