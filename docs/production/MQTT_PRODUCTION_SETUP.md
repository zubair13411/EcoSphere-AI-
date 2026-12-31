# EcoSphere AI — MQTT Production Setup Guide

---

## 1. Overview
EcoSphere AI integrates with MQTT over TLS brokers (such as HiveMQ Cloud or EMQX Cloud) for physical IoT sensor telemetry streaming.

---

## 2. Environment Variables & Secret Manager
Store broker credentials in Google Cloud Secret Manager and inject into Cloud Run:
- `MQTT_BROKER_URL`: `mqtts://your-broker-cluster:8883`
- `MQTT_USERNAME`: `device_gateway`
- `MQTT_PASSWORD`: `secure_broker_password`
- `MQTT_TOPIC_PREFIX`: `ecosphere/devices/+/telemetry`

---

## 3. Security & Dead-Letter Redaction
The MQTT worker verifies device tokens against scrypt hashes in PostgreSQL and redacts sensitive tokens (`deviceToken`, `password`, `secret`) from dead-letter logs and audit records.
