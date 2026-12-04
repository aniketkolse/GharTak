# Pune Metro — All 3 Lines (`station.json`)

Complete station dataset for **GharTak** covering all 53 stations across:
- **Line 1 (Purple Line):** PCMC to Swargate (14 stations, Maha Metro)
- **Line 2 (Aqua Line):** Vanaz to Ramwadi (16 stations, Maha Metro)
- **Line 3 (Pink Line):** Maan (Hinjawadi) to District Court (23 stations, PITCMRL / Keolis)

> **Usage in Google AI Studio:** Attach this `.md` file directly via `+` in Build Mode, or copy the JSON block below into `server/src/data/stations.json`.

```json
{
  "network": "Pune Metro Rail",
  "lastUpdated": "2026-12-01",
  "lines": [
    {
      "lineId": "line-1-purple",
      "name": {
        "en": "Purple Line (Line 1)",
        "mr": "जांभळी मार्गिका (लाइन १)",
        "hi": "पर्पल लाइन (लाइन 1)"
      },
      "operator": "Maha Metro",
      "route": "PCMC — Swargate",
      "stations": [
        {
          "id": "L1-01",
          "name": { "en": "PCMC", "mr": "पिंपरी-चिंचवड महापालिका (PCMC)", "hi": "पीसीएमसी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Terminal station. Direct access to Rainbow BRTS and PMPML bus bay via concourse lift."
        },
        {
          "id": "L1-02",
          "name": { "en": "Sant Tukaram Nagar", "mr": "संत तुकाराम नगर", "hi": "संत तुकाराम नगर" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Vallabhnagar ST Bus Stand. Use lift to reach street-level auto stand."
        },
        {
          "id": "L1-03",
          "name": { "en": "Bhosari (Nashik Phata)", "mr": "भोसरी (नाशिक फाटा)", "hi": "भोसरी (नासिक फाटा)" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Busy highway junction. Use the skywalk/concourse to cross safely."
        },
        {
          "id": "L1-04",
          "name": { "en": "Kasarwadi", "mr": "कासारवाडी", "hi": "कासरवाडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Connects to Kasarwadi suburban railway station and BRTS."
        },
        {
          "id": "L1-05",
          "name": { "en": "Phugewadi", "mr": "फुगेवाडी", "hi": "फुगेवाडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Elevated station with lift access on both highway sides."
        },
        {
          "id": "L1-06",
          "name": { "en": "Dapodi", "mr": "दापोडी", "hi": "दापोडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Dapodi railway station. Ask guard for priority lift during peak hours."
        },
        {
          "id": "L1-07",
          "name": { "en": "Bopodi", "mr": "बोपोडी", "hi": "बोपोडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Step-free lift access available to Old Mumbai-Pune Highway."
        },
        {
          "id": "L1-08",
          "name": { "en": "Khadki", "mr": "खडकी", "hi": "खडकी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Khadki railway station and cantonment area."
        },
        {
          "id": "L1-09",
          "name": { "en": "Range Hill", "mr": "रेंज हिल", "hi": "रेंज हिल" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Last elevated station before the underground tunnel toward Shivajinagar."
        },
        {
          "id": "L1-10",
          "name": { "en": "Shivajinagar", "mr": "शिवाजीनगर", "hi": "शिवाजीनगर" },
          "type": "underground",
          "status": "open",
          "interchange": ["line-3-pink (future)"],
          "hasLift": true,
          "seniorNote": "Underground station connected to Shivajinagar Railway Station and PMPML bus hub. Follow yellow lift signs."
        },
        {
          "id": "L1-11",
          "name": { "en": "District Court", "mr": "जिल्हा न्यायालय", "hi": "जिला न्यायालय" },
          "type": "underground",
          "status": "open",
          "interchange": ["line-2-aqua", "line-3-pink"],
          "hasLift": true,
          "seniorNote": "Major 3-line interchange hub. Use dedicated interchange lifts to reach Aqua Line or Pink Line."
        },
        {
          "id": "L1-12",
          "name": { "en": "Kasba Peth", "mr": "कसबा पेठ", "hi": "कसबा पेठ" },
          "type": "underground",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Underground old-city station near Shaniwar Wada and Budhwar Peth. Streets outside are narrow; watch for autos."
        },
        {
          "id": "L1-13",
          "name": { "en": "Mahatma Phule Mandai", "mr": "महात्मा फुले मंडई", "hi": "महात्मा फुले मंडई" },
          "type": "underground",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Very busy market area near Dagdusheth Halwai Ganpati. Use the lift to avoid steep escalators."
        },
        {
          "id": "L1-14",
          "name": { "en": "Swargate", "mr": "स्वारगेट", "hi": "स्वारगेट" },
          "type": "underground",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Southern terminal integrated with Swargate MSRTC & PMPML bus depot. Ask guards for bus-bay exit."
        }
      ]
    },
    {
      "lineId": "line-2-aqua",
      "name": {
        "en": "Aqua Line (Line 2)",
        "mr": "ॲक्वा मार्गिका (लाइन २)",
        "hi": "एक्वा लाइन (लाइन 2)"
      },
      "operator": "Maha Metro",
      "route": "Vanaz — Ramwadi",
      "stations": [
        {
          "id": "L2-01",
          "name": { "en": "Vanaz", "mr": "वनाझ", "hi": "वनाज़" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Western terminal in Kothrud. Easy PMPML bus and auto access on Paud Road."
        },
        {
          "id": "L2-02",
          "name": { "en": "Anand Nagar", "mr": "आनंद नगर", "hi": "आनंद नगर" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Residential Kothrud stop with lifts on both sides of Paud Road."
        },
        {
          "id": "L2-03",
          "name": { "en": "Ideal Colony", "mr": "आयडियल कॉलनी", "hi": "आइडियल कॉलोनी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Calm residential station; use concourse lift for step-free exit."
        },
        {
          "id": "L2-04",
          "name": { "en": "Nal Stop", "mr": "नळ स्टॉप", "hi": "नल स्टॉप" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Busy Karve Road junction. Cross road via the metro concourse."
        },
        {
          "id": "L2-05",
          "name": { "en": "Garware College", "mr": "गरवारे कॉलेज", "hi": "गरवारे कॉलेज" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Karve Road and Fergusson College Road. High student footfall in mornings."
        },
        {
          "id": "L2-06",
          "name": { "en": "Deccan Gymkhana", "mr": "डेक्कन जिमखाना", "hi": "डेक्कन जिमखाना" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Connected to Deccan PMPML bus stand and JM Road via foot overbridge."
        },
        {
          "id": "L2-07",
          "name": { "en": "Chhatrapati Sambhaji Udyan", "mr": "छत्रपती संभाजी उद्यान", "hi": "छत्रपति संभाजी उद्यान" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Balgandharva Rangmandir and JM Road."
        },
        {
          "id": "L2-08",
          "name": { "en": "PMC", "mr": "पुणे महानगरपालिका (PMC)", "hi": "पीएमसी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Adjacent to Pune Municipal Corporation Bhavan and major PMPML bus terminus."
        },
        {
          "id": "L2-09",
          "name": { "en": "District Court", "mr": "जिल्हा न्यायालय", "hi": "जिला न्यायालय" },
          "type": "elevated",
          "status": "open",
          "interchange": ["line-1-purple", "line-3-pink"],
          "hasLift": true,
          "seniorNote": "Main 3-line interchange. Follow Purple Line (underground) or Pink Line (elevated) transfer boards."
        },
        {
          "id": "L2-10",
          "name": { "en": "Mangalwar Peth (RTO)", "mr": "मंगळवार पेठ (आर.टी.ओ.)", "hi": "मंगलवार पेठ (आरटीओ)" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Pune RTO and Sassoon Hospital side."
        },
        {
          "id": "L2-11",
          "name": { "en": "Pune Railway Station", "mr": "पुणे रेल्वे स्थानक", "hi": "पुणे रेलवे स्टेशन" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Direct walkway to Pune Junction Railway Station. Lifts available for luggage and senior riders."
        },
        {
          "id": "L2-12",
          "name": { "en": "Ruby Hall Clinic", "mr": "रुबी हॉल क्लिनिक", "hi": "रूबी हॉल क्लिनिक" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Major hospital stop. Priority lifts available near the hospital-side exit."
        },
        {
          "id": "L2-13",
          "name": { "en": "Bund Garden", "mr": "बंड गार्डन", "hi": "बंड गार्डन" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Bund Garden Road and Koregaon Park access."
        },
        {
          "id": "L2-14",
          "name": { "en": "Yerawada", "mr": "येरवडा", "hi": "येरवडा" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Shastri Nagar and Yerawada. Use concourse to cross Nagar Road safely."
        },
        {
          "id": "L2-15",
          "name": { "en": "Kalyani Nagar", "mr": "कल्याणी नगर", "hi": "कल्याणी नगर" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Autos and cabs available right outside the Nagar Road exit."
        },
        {
          "id": "L2-16",
          "name": { "en": "Ramwadi", "mr": "रामवाडी", "hi": "रामवाडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Eastern terminal near Viman Nagar and Pune Airport feeder buses."
        }
      ]
    },
    {
      "lineId": "line-3-pink",
      "name": {
        "en": "Pink Line (Line 3)",
        "mr": "गुलाबी मार्गिका (लाइन ३)",
        "hi": "पिंक लाइन (लाइन 3)"
      },
      "operator": "PITCMRL / Keolis",
      "route": "Maan (Hinjawadi) — District Court",
      "stations": [
        {
          "id": "PMR-01",
          "name": { "en": "Maan", "mr": "माण", "hi": "माण" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Western terminal near Maan Depot. Ask guard near concourse lift if boarding help is needed."
        },
        {
          "id": "PMR-02",
          "name": { "en": "Maan - MIDC Circle, Phase II", "mr": "माण - एमआयडीसी सर्कल, फेज-II", "hi": "माण - एमआईडीसी सर्कल, फेज-II" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Serves Hinjawadi Phase II IT corridor; feeder buses and autos at street level."
        },
        {
          "id": "PMR-03",
          "name": { "en": "Maan Bus Depot", "mr": "माण बस डेपो", "hi": "माण बस डेपो" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Direct connection to PMPML bus depot."
        },
        {
          "id": "PMR-04",
          "name": { "en": "Hinjawadi Phase II - Circle II", "mr": "हिंजवडी फेज-II - सर्कल-II", "hi": "हिंजवडी फेज-II - सर्कल-II" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Busy office peak 8:30–10:30 AM. Wait near the marked priority lift."
        },
        {
          "id": "PMR-05",
          "name": { "en": "Hinjawadi Phase II - Circle I", "mr": "हिंजवडी फेज-II - सर्कल-I", "hi": "हिंजवडी फेज-II - सर्कल-I" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Office shuttles and PMPML feeders available outside main exit."
        },
        {
          "id": "PMR-06",
          "name": { "en": "Padmabhushan Chowk", "mr": "पद्मभूषण चौक", "hi": "पद्मभूषण चौक" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Step-free lift access to street level."
        },
        {
          "id": "PMR-07",
          "name": { "en": "Shree Shiv Chhatrapati Shivaji Maharaj Chowk, Hinjawadi", "mr": "श्री शिवछत्रपती शिवाजी महाराज चौक, हिंजवडी", "hi": "श्री शिवछत्रपति शिवाजी महाराज चौक, हिंजवडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Major Hinjawadi junction. Cross the road via the metro concourse rather than street level."
        },
        {
          "id": "PMR-08",
          "name": { "en": "Hinjawadi Phase I", "mr": "हिंजवडी फेज-I", "hi": "हिंजवडी फेज-I" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "High commuter volume; use priority lift if travelling with seniors."
        },
        {
          "id": "PMR-09",
          "name": { "en": "Wakad Chowk", "mr": "वाकड चौक", "hi": "वाकड चौक" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Major PMPML feeder hub (including 5 new PCMC feeder routes) serving Wakad societies."
        },
        {
          "id": "PMR-10",
          "name": { "en": "Shree Shiv Chhatrapati Sports Complex, Mahalunge", "mr": "श्री शिवछत्रपती क्रीडा संकुल, महाळुंगे", "hi": "श्री शिवछत्रपति क्रीड़ा संकुल, महालुंगे" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Balewadi Stadium and Mahalunge."
        },
        {
          "id": "PMR-11",
          "name": { "en": "Mitcon Balewadi", "mr": "मिटकॉन बालेवाडी", "hi": "मिटकॉन बालेवाडी" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Elevated station along the Balewadi-Baner stretch."
        },
        {
          "id": "PMR-12",
          "name": { "en": "R K Laxman Museum", "mr": "आर. के. लक्ष्मण संग्रहालय", "hi": "आर. के. लक्ष्मण संग्रहालय" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Balewadi / Baner access point with lifts and auto stand."
        },
        {
          "id": "PMR-13",
          "name": { "en": "Balewadi High Street", "mr": "बालेवाडी हाय स्ट्रीट", "hi": "बालेवाडी हाई स्ट्रीट" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Verify active exit gate on arrival as final works conclude."
        },
        {
          "id": "PMR-14",
          "name": { "en": "Balewadi Phata", "mr": "बालेवाडी फाटा", "hi": "बालेवाडी फाटा" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Connects Balewadi and Baner Road."
        },
        {
          "id": "PMR-15",
          "name": { "en": "Baner Gaon", "mr": "बाणेर गाव", "hi": "बाणेर गांव" },
          "type": "elevated",
          "status": "opening_soon",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Station not yet open (scheduled by Jan 2027). Alight at Balewadi Phata or Aundh instead."
        },
        {
          "id": "PMR-16",
          "name": { "en": "Baner Pashan Link Road", "mr": "बाणेर पाषाण लिंक रोड", "hi": "बाणेर पाषाण लिंक रोड" },
          "type": "elevated",
          "status": "opening_soon",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Station not yet open (scheduled by Jan 2027). Use Aundh station as nearest open stop."
        },
        {
          "id": "PMR-17",
          "name": { "en": "Aundh", "mr": "औंध", "hi": "औंध" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Major residential hub for seniors; use concourse lift for step-free access to University Road."
        },
        {
          "id": "PMR-18",
          "name": { "en": "Sakal Nagar", "mr": "सकाळ नगर", "hi": "सकाल नगर" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Calm residential stop on Baner / Aundh corridor."
        },
        {
          "id": "PMR-19",
          "name": { "en": "Savitribai Phule Pune University", "mr": "सावित्रीबाई फुले पुणे विद्यापीठ", "hi": "सावित्रीबाई फुले पुणे विश्वविद्यालय" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Heavy traffic at University Circle; stay on pedestrian footpath and use metro skywalk."
        },
        {
          "id": "PMR-20",
          "name": { "en": "Bhosalenagar - RBI", "mr": "भोसलेनगर - आरबीआय", "hi": "भोसलेनगर - आरबीआई" },
          "type": "elevated",
          "status": "opening_soon",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Station not yet open (scheduled by Jan 2027). Use Pune University or Agriculture College."
        },
        {
          "id": "PMR-21",
          "name": { "en": "Agriculture College", "mr": "कृषी महाविद्यालय", "hi": "कृषि महाविद्यालय" },
          "type": "elevated",
          "status": "open",
          "interchange": [],
          "hasLift": true,
          "seniorNote": "Near Ganeshkhind Road and Shivajinagar approach."
        },
        {
          "id": "PMR-22",
          "name": { "en": "Shivajinagar", "mr": "शिवाजीनगर", "hi": "शिवाजीनगर" },
          "type": "elevated",
          "status": "opening_soon",
          "interchange": ["line-1-purple"],
          "hasLift": true,
          "seniorNote": "Pink Line stop not yet open (scheduled by Jan 2027). Continue to District Court to interchange with Purple Line."
        },
        {
          "id": "PMR-23",
          "name": { "en": "District Court", "mr": "जिल्हा न्यायालय", "hi": "जिला न्यायालय" },
          "type": "elevated",
          "status": "open",
          "interchange": ["line-1-purple", "line-2-aqua"],
          "hasLift": true,
          "seniorNote": "Eastern terminal & 3-line interchange hub. Follow Purple/Aqua transfer signs or scan boards with camera."
        }
      ]
    }
  ]
}
```