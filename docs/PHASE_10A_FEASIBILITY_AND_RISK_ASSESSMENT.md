# EcoSphere AI — Phase 10A: Feasibility & Risk Assessment

**Project**: EcoSphere AI  
**Competition**: The Earth Prize 2027  

---

## 1. Resource Requirements & Budget Scenarios (in BDT)

### Scenario 1: Minimal-Cost Validation (BDT 5,000)
- Mobile web app deployment (existing platform on Cloud Run / free tier).
- Standard digital water test strips / spot test kit (pH, turbidity check).
- Volunteer transportation for baseline outfall documentation.

### Scenario 2: Practical Pilot (BDT 25,000) — Recommended
- ESP32-based low-cost IoT water monitoring node (DO/Turbidity/pH probes) deployed at pilot canal.
- Cloud backend hosting (Firebase / Render / SQLite WAL).
- Safety gear and community outreach materials.

### Scenario 3: Expanded Pilot (BDT 100,000+)
- Multi-node sensor array across 3 canal outfalls.
- Laboratory validation samples co-tested with academic institutions.

---

## 2. Risk Register & Mitigations

1. **Sensor Calibration & Drift**:
   - *Probability*: Medium | *Impact*: High.
   - *Mitigation*: Regular manual cross-calibration against standard reference solutions and transparent data quality flagging in EcoSphere AI.
2. **Field Access & Safety**:
   - *Probability*: Low | *Impact*: High.
   - *Mitigation*: Strict safety policy prohibiting entry into hazardous industrial outfalls; focus on public canal banks and bridge observation points under adult supervision.
3. **Community Participation**:
   - *Probability*: Medium | *Impact*: Medium.
   - *Mitigation*: Partner with local youth environmental clubs and schools to drive initial reporting and awareness.
