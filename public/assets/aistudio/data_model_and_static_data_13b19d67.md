# GharTak — Firestore Data Model & Verified Static Data

## 1. Firestore Collections

### `/reports/{reportId}` (Native TTL enabled on `expiresAt`)
```json
{
  "stationId": "hinjawadi-ph1",
  "exit": "Exit 2",
  "problemType": "NO_AUTOS",
  "confirmations": 3,
  "createdAt": "Timestamp",
  "expiresAt": "Timestamp (createdAt + 30 min)",
  "geoHash": "te7u...",
  "verifiedProximity": true
}
```

### `/demand_signals/{stationId_hourBucket}` (Cold-Start Solver)
```json
{
  "stationId": "hinjawadi-ph2",
  "queryCount": 14,
  "topIntent": "AUTO_AVAILABILITY",
  "updatedAt": "Timestamp"
}
```

### `/weekly_aggregates/{weekId}` (Anonymized Civic Dashboard)
```json
{
  "week": "2026-W49",
  "hotspots": [
    { "station": "Hinjawadi Ph I", "exit": "Exit 2", "issue": "NO_AUTOS", "peakWindow": "8-10 AM", "count": 46 },
    { "station": "Wakad Chowk", "exit": "Exit 1", "issue": "BUS_LATE", "peakWindow": "6-7 PM", "count": 31 },
    { "station": "District Court", "exit": "Interchange", "issue": "SIGNAGE_CONFUSION", "peakWindow": "All Day", "count": 24 },
    { "station": "Maan", "exit": "Gate A", "issue": "LIFT_BROKEN", "peakWindow": "All Day", "count": 12 }
  ]
}
```

---

## 2. Verified Static Data (`src/data/line3_stations.json`)
```json
{
  "line": "Pune Metro Line 3 (Pink Line)",
  "lastUpdated": "2026-11-30",
  "rtaAutoFare": {
    "baseFareInr": 30,
    "baseDistanceKm": 1.5,
    "perKmInr": 20,
    "nightSurchargePercent": 25,
    "nightWindow": "00:00-05:00"
  },
  "stations": [
    {
      "id": "baner-gaon",
      "name": "Baner Gaon",
      "status": "CLOSED",
      "redirectStationId": "balewadi-phata",
      "note": "Closed until ~Jan 2027. Use Balewadi Phata station."
    },
    {
      "id": "balewadi-phata",
      "name": "Balewadi Phata",
      "status": "OPEN",
      "frequencyEstimate": "About every 5-8 min",
      "lastTrainTowardsMaan": "22:30",
      "lifts": ["Gate A"],
      "singleStaircaseWarning": true
    },
    {
      "id": "hinjawadi-ph1",
      "name": "Hinjawadi Phase I",
      "status": "OPEN",
      "exits": ["Exit 1 (Feeder Bus)", "Exit 2 (Auto Stand)"],
      "feederBusLastTime": "22:45"
    },
    {
      "id": "district-court",
      "name": "District Court",
      "status": "OPEN",
      "interchangeNote": "Separate ticket required between Line 3 and Maha Metro Line 1/2 (~150m footbridge)."
    }
  ]
}
```