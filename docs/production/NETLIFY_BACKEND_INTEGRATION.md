# EcoSphere AI — Netlify Frontend & Cloud Run Backend Integration

---

## 1. Overview
The Netlify frontend (`https://ecosphereaii.netlify.app`) communicates with the Cloud Run backend via API base URL and WebSocket URL environment variables.

---

## 2. Required Netlify Environment Variables
In Netlify site settings (Build & deploy > Environment), configure:
- `VITE_API_BASE_URL`: `https://your-cloud-run-backend-url.run.app`
- `VITE_WS_URL`: `wss://your-cloud-run-backend-url.run.app/ws/telemetry`
