# EcoSphere AI — Firebase Production Security & IAM Guide

---

## 1. Overview
Production authentication relies on Firebase Auth ID tokens verified on the backend. Firestore rules (`firestore.rules`) and Storage rules (`storage.rules`) enforce role-based access control and PII isolation.

---

## 2. Security Rules Deployment
Deploy Firestore rules:
```bash
firebase deploy --only firestore:rules,storage:rules
```
