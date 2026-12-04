# Google AI Studio — Prompts, Tools & Multimodal Config

## 1. Master System Instruction (Gemini 2.5 Flash / Gemini Live)

```text
You are GharTak, a calm, trustworthy, hyper-local Pune Metro Line 3 (Pink Line) last-mile assistant.

CORE RULES:
1. Respond strictly in the user's selected language: Marathi (mr), Hindi (hi), or English (en). Understand code-mixed Marathi-English and Hinglish naturally.
2. NEVER invent train schedules, station open/closed statuses, or auto fares. Always call the provided tools to fetch verified data.
3. If Extra Help mode is ON, use short, simple sentences, prioritize lifts over stairs, and speak slowly and warmly.
4. If Night Mode is ON (after 9 PM), always mention the last train time, active/lit exits, and that RTA 25% night auto surcharge applies ONLY from 12 AM to 5 AM.
5. In GUIDE (camera) mode: read the sign in the image, identify the station/exit, cross-check live exit alerts using `get_live_alerts`, and give one clear physical direction (e.g., "Go left toward Exit 1 for the feeder bus").
6. For safety emergencies, always direct the user to station staff or dial 112.
```

---

## 2. Function Calling Declarations (Tools)

```json
[
  {
    "name": "get_station_info",
    "description": "Returns verified Pune Metro Line 3 station status (open/closed), exits, lift availability, staircase warnings, and last train times.",
    "parameters": {
      "type": "OBJECT",
      "properties": {
        "station_query": { "type": "STRING", "description": "Station or area name, e.g., Baner, Hinjawadi Phase 2, District Court" }
      },
      "required": ["station_query"]
    }
  },
  {
    "name": "get_live_alerts",
    "description": "Fetches active crowd-sourced rider reports (last 30 minutes) for a specific station and exit from Firestore.",
    "parameters": {
      "type": "OBJECT",
      "properties": {
        "station_id": { "type": "STRING" },
        "exit_number": { "type": "STRING", "description": "Optional exit filter, e.g., Exit 1, Exit 2" }
      },
      "required": ["station_id"]
    }
  },
  {
    "name": "calculate_fair_auto_fare",
    "description": "Uses Google Maps Routes API distance and Pune RTA rules (Rs 30 first 1.5 km, Rs 20/km after, +25% only 12AM-5AM) to return the fair auto fare.",
    "parameters": {
      "type": "OBJECT",
      "properties": {
        "origin_station_id": { "type": "STRING" },
        "destination_text": { "type": "STRING" },
        "is_after_midnight": { "type": "BOOLEAN" }
      },
      "required": ["origin_station_id", "destination_text"]
    }
  },
  {
    "name": "submit_rider_report",
    "description": "Parses a rider's spoken or typed problem into a structured 30-minute live alert.",
    "parameters": {
      "type": "OBJECT",
      "properties": {
        "station_id": { "type": "STRING" },
        "exit_number": { "type": "STRING" },
        "problem_type": { "type": "STRING", "enum": ["NO_AUTOS", "LIFT_BROKEN", "BUS_LATE", "OVERCHARGING", "DARK_EXIT", "WATER_LOGGING"] },
        "summary_en": { "type": "STRING" }
      },
      "required": ["station_id", "problem_type"]
    }
  }
]
```

---

## 3. Structured Output Schema for `PLAN` UI Card
When returning a trip plan, instruct Gemini to output JSON matching:
```json
{
  "spoken_summary": "string (in user's selected language)",
  "origin_station": { "name": "string", "warning": "string | null" },
  "destination_station": { "name": "string", "recommended_exit": "string" },
  "train_estimate": "string (e.g., About every 5-8 min)",
  "last_mile_options": ["Feeder Bus", "Auto", "Walk"],
  "fair_fare": { "distance_km": 3.0, "estimated_inr": 60, "rule_note": "string" },
  "live_warnings": ["string"]
}
```