# EcoSphere AI — Google Cloud Run Production Deployment Guide

This guide details how to build and deploy the EcoSphere AI production container (`server.ts`) to Google Cloud Run backed by Cloud SQL PostgreSQL and Google Cloud Storage.

---

## 1. Prerequisites

- Google Cloud Project with billing enabled.
- `gcloud` CLI installed and authenticated.
- Docker installed and configured with Artifact Registry authentication.

---

## 2. Container Build & Push to Artifact Registry

1. **Create an Artifact Registry Repository:**
   ```bash
   gcloud artifacts repositories create ecosphere-repo \
     --repository-format=docker \
     --location=asia-southeast1 \
     --description="EcoSphere AI Production Container Repository"
   ```

2. **Build and Tag the Docker Image:**
   ```bash
   docker build -t asia-southeast1-docker.pkg.dev/YOUR_PROJECT_ID/ecosphere-repo/ecosphere-backend:latest .
   ```

3. **Push the Image:**
   ```bash
   docker push asia-southeast1-docker.pkg.dev/YOUR_PROJECT_ID/ecosphere-repo/ecosphere-backend:latest
   ```

---

## 3. Deploy to Cloud Run

Deploy the container specifying Cloud SQL connection, environment variables, and Secret Manager references:

```bash
gcloud run deploy ecosphere-backend \
  --image=asia-southeast1-docker.pkg.dev/YOUR_PROJECT_ID/ecosphere-repo/ecosphere-backend:latest \
  --platform=managed \
  --region=asia-southeast1 \
  --allow-unauthenticated \
  --cpu=2 \
  --memory=4Gi \
  --min-instances=1 \
  --max-instances=3 \
  --port=3000 \
  --add-cloudsql-instances=YOUR_PROJECT_ID:asia-southeast1:ecosphere-production \
  --set-env-vars=NODE_ENV=production,PORT=3000,PGHOST=/cloudsql/YOUR_PROJECT_ID:asia-southeast1:ecosphere-production,PGPORT=5432,PGDATABASE=ecosphere_prod,PGUSER=ecosphere_admin \
  --set-secrets=PGPASSWORD=ecosphere-db-password:latest,MQTT_BROKER_URL=ecosphere-mqtt-url:latest,OPENAQ_API_KEY=ecosphere-openaq-key:latest
```

---

## 4. Health Checks & Verification

After deployment, verify health status:
```bash
curl -s https://YOUR-CLOUD-RUN-URL/api/v1/health | jq .
```
Expected output includes `ok: true`, database connectivity, Python runtime status, and MQTT worker status.
