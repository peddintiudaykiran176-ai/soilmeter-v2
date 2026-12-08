# SoilMeter M1 External API v1

Base URL: `https://soilmeter-v2.netlify.app/api/v1`

## Authentication and access

Send the API key in every external request:

```http
Authorization: Bearer sm1_live_YOUR_KEY
Content-Type: application/json
```

Each key belongs to a SoilMeter account and grants access to **all devices registered to that account**. It cannot access another account's devices. The raw key is shown once at creation; only its SHA-256 hash is stored.

Key-management endpoints use the signed-in Better Auth session:
- `POST /api/v1/keys` creates a key. JSON: `{"name":"Farm dashboard","expires_at":"2027-12-31T23:59:59.000Z"}`. Omit expires_at or set null for no expiry.
- `GET /api/v1/keys` lists key metadata. It never returns the secret.
- `DELETE /api/v1/keys/{id}` revokes a key immediately.

## Telemetry CRUD

All telemetry endpoints require a Bearer API key.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/telemetry` | Read account telemetry |
| POST | `/telemetry` | Insert a reading |
| PATCH | `/telemetry/{id}` | Update message and/or moisture |
| DELETE | `/telemetry/{id}` | Delete a reading |

### GET: read readings

`GET /telemetry?device_id=SOILMETER001&page=1&page_size=50`

Optional parameters: device_id; page (default 1, max 10000); page_size (default 50, max 500); start_at and end_at (ISO 8601 timestamps with timezone).

Example response:

```json
{
  "data": [{
    "id": "125",
    "deviceId": "SOILMETER001",
    "message": "Soil moisture: 64.68%",
    "moisture": 64.68,
    "createdAt": "2026-12-08T10:30:00.000Z"
  }],
  "pagination": { "page": 1, "pageSize": 50, "total": 1, "totalPages": 1 }
}
```

### POST: create a reading

`POST /telemetry`

```json
{
  "device_id": "SOILMETER001",
  "message": "Soil moisture: 64.68%",
  "moisture": 64.68
}
```

device_id and message are required. moisture is optional and must be 0–100 or null. The device must belong to the API key owner's account. Success returns HTTP 201.

### PATCH: update a reading

`PATCH /telemetry/125`

```json
{ "moisture": 61.25, "message": "Corrected reading" }
```

Supply message and/or moisture. The record's original createdAt is not changed.

### DELETE: delete a reading

`DELETE /telemetry/125`

Deletes only if the record's device belongs to the API key owner.

## cURL examples

```bash
export SOILMETER_API_KEY='sm1_live_your_key'
export SOILMETER_API='https://soilmeter-v2.netlify.app/api/v1'

curl -H "Authorization: Bearer $SOILMETER_API_KEY" \
  "$SOILMETER_API/telemetry?device_id=SOILMETER001&page=1&page_size=50"

curl -X POST "$SOILMETER_API/telemetry" \
  -H "Authorization: Bearer $SOILMETER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"device_id":"SOILMETER001","message":"Soil moisture: 64.68%","moisture":64.68}'

curl -X PATCH "$SOILMETER_API/telemetry/125" \
  -H "Authorization: Bearer $SOILMETER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"moisture":61.25}'

curl -X DELETE "$SOILMETER_API/telemetry/125" \
  -H "Authorization: Bearer $SOILMETER_API_KEY"
```

## JavaScript

```js
const base = "https://soilmeter-v2.netlify.app/api/v1";
const response = await fetch(
  `${base}/telemetry?device_id=SOILMETER001&page=1&page_size=50`,
  {
    headers: { Authorization: `Bearer ${process.env.SOILMETER_API_KEY}` },
    cache: "no-store",
  }
);
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const result = await response.json();
console.log(result.data);
```

## Python

```python
import os, requests

base = "https://soilmeter-v2.netlify.app/api/v1"
response = requests.get(
    f"{base}/telemetry",
    params={"device_id": "SOILMETER001", "page": 1, "page_size": 50},
    headers={"Authorization": f"Bearer {os.environ['SOILMETER_API_KEY']}"},
    timeout=20,
)
response.raise_for_status()
for item in response.json()["data"]:
    print(item["deviceId"], item["moisture"], item["createdAt"])
```

## Errors

- 200: successful read/update/delete/key listing
- 201: created
- 400: invalid input
- 401: missing, invalid, expired or revoked API key; or missing dashboard session for key management
- 403: device is not owned by this key's account
- 404: telemetry record or key not found
- 500: server/database failure

## Security

Use HTTPS. Never put API keys in URLs, browser bundles, mobile-app source, or Git. Store them in server-side environment variables or a secrets manager. A lost key cannot be retrieved: revoke it and create a replacement. Because these keys can update and delete telemetry, share them only with trusted server-side integrations. Configure rate limiting at the edge before opening the API to broad third-party traffic.
