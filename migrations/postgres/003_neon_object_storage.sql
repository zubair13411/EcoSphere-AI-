-- EcoSphere AI — Neon Object Storage backend support
-- Add the Neon S3-compatible backend to the durable storage manifest.

ALTER TABLE storage_object_manifest
  DROP CONSTRAINT IF EXISTS storage_object_manifest_backend_check;

ALTER TABLE storage_object_manifest
  ADD CONSTRAINT storage_object_manifest_backend_check
  CHECK (backend IN ('local', 'gcs', 'neon'));
