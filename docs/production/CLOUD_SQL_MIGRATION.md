# EcoSphere AI — Cloud SQL PostgreSQL Migration Guide

---

## 1. Overview
EcoSphere AI production persistence utilizes **Google Cloud SQL for PostgreSQL**. While SQLite (`node:sqlite`) remains available for local testing, production Cloud Run instances connect to PostgreSQL via secure socket unix sockets (`/cloudsql/PROJECT:REGION:INSTANCE`) or TCP connection pooling.

---

## 2. Provisioning Cloud SQL

1. Create a PostgreSQL 15+ instance:
   ```bash
   gcloud sql instances create ecosphere-production \
     --database-version=POSTGRES_15 \
     --tier=db-custom-2-4096 \
     --region=asia-southeast1 \
     --storage-size=50GB \
     --storage-auto-increase
   ```
2. Create the production database and user:
   ```bash
   gcloud sql databases create ecosphere_prod --instance=ecosphere-production
   gcloud sql users create ecosphere_admin --instance=ecosphere-production --password="SECURE_PASSWORD"
   ```

---

## 3. Versioned Migrations (`migrations/postgres/`)
All schema migrations are tracked in `migrations/postgres/`. Run migration scripts using the Node migration CLI during container startup or deployment pipelines.
