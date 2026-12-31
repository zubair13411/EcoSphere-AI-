# EcoSphere AI — Rollback and Recovery Runbook

---

## 1. Cloud Run Revision Rollback
If a deployed Cloud Run revision experiences runtime failures:
```bash
gcloud run services update-traffic ecosphere-backend \
  --to-revisions=LATEST_WORKING_REVISION_NAME=100 \
  --region=asia-southeast1
```

---

## 2. Database Recovery
Cloud SQL automated backups run daily. Point-in-time recovery can be triggered from the Google Cloud Console or via gcloud:
```bash
gcloud sql instances restore ecosphere-production \
  --backup-id=BACKUP_ID
```
