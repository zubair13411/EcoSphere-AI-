# EcoSphere AI — Google Cloud Storage Integration Guide

---

## 1. Overview
Durable files such as citizen report evidence originals, cryptographic ledgers, and generated F20 blueprint PDF/ZIP packages are stored in **Google Cloud Storage (GCS)** buckets in production.

---

## 2. Bucket Provisioning & IAM

1. Create a production bucket:
   ```bash
   gcloud storage buckets create gs://ecosphere-production-storage \
     --location=asia-southeast1 \
     --uniform-bucket-level-access
   ```
2. Grant the Cloud Run service account Object Admin permissions:
   ```bash
   gcloud storage buckets add-iam-policy-binding gs://ecosphere-production-storage \
     --member=serviceAccount:YOUR_CLOUD_RUN_SA@YOUR_PROJECT.iam.gserviceaccount.com \
     --role=roles/storage.objectAdmin
   ```
