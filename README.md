# IES Adapter Demo (Level 1 Prototype)

A zero-dependency Node.js prototype demonstrating the core **India Energy Stack (IES)** adapter flow:

> **Raw Smart-Meter HES CSV** + **YAML Client Config** &rarr; **IES MeterData v0.6** (`INTERVAL`, `DAILY`, `EVENT`) &rarr; **Official OBIS & Semantic Validation** &rarr; **Ed25519 Signed `MeterDataCredential` v0.6** &rarr; **Tamper-Proof Verification**

## Quick Start

```powershell
cd D:\PowerTurn\ies-adapter-demo

# 1. Run automated end-to-end tests (includes tamper & negative validation tests)
npm test

# 2. Generate sample HES CSV files in sample_data/
npm run generate

# 3. Start the interactive web demo & live /.well-known/did.json endpoint
npm start
# Open http://127.0.0.1:3000 in your browser
```

## Project Structure

- `generator/generate_hes_csv.js` — Generates realistic 15-minute load survey CSVs (including solar prosumers) and IS 15959 events (`POWER_FAIL`, `TAMPER_COVER_OPEN`, etc.) in multiple vendor formats.
- `mapper/configs/` — Per-DISCOM/AMISP YAML field maps (`genus_hes.yaml`, `intellismart.yaml`). Onboard a new DISCOM by adding a YAML file — no code changes.
- `mapper/map_to_ies.js` — Translates raw CSV rows into IES `MeterData v0.6` (`PayloadDescriptorProfile`, `IntervalProfile`, `DailyProfile`, `EventProfile`).
- `validator/validate_meterdata.js` — Validates structure, canonical OBIS codes directly against `ies-accelerator/schemas/MeterData/v0.6/IES codes.json`, and semantic rules (e.g., cumulative registers never decrease).
- `signer/vc_signer.js` — Generates Ed25519 keys, serves W3C `did.json`, signs `MeterDataCredential v0.6`, and independently verifies credentials with tamper detection.
- `api/server.js` & `web/index.html` — REST API + interactive demo UI with 24h load/solar chart and 1-click tamper simulation.
