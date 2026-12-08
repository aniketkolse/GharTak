import type { Lang } from './i18n';

export interface LegalHighlight {
  label: string;
  value: string;
}

export interface LegalSectionItem {
  id: string;
  badge: string;
  title: Record<Lang, string>;
  summary: Record<Lang, string>;
  clauses: Array<{
    heading: string;
    body: string;
    points?: string[];
  }>;
}

export const GRIEVANCE_OFFICER_PLACEHOLDER = {
  officerName: '[Name of Grievance Officer — Replace before public launch]',
  designation: 'Grievance & Data Protection Officer (IT Rules, 2021 & DPDP Act, 2023)',
  email: 'grievance@ghartak.in',
  emailPlaceholderNote: '[Replace with your live monitored support/grievance email before launch]',
  address: '[Registered Pune Office / Developer Correspondence Address, Pune, Maharashtra 411001 — Update before launch]',
  hours: 'Monday – Saturday, 10:00 AM – 6:00 PM IST',
  ackSla: 'Within 24 hours (IT Rules, 2021 Rule 3(2))',
  resolveSla: 'Within 15 days for intermediary/content grievances; within statutory timelines (≤90 days) under DPDP Rules, 2025',
  dpbiNotice:
    'If your personal data grievance remains unresolved after exhausting GharTak’s internal grievance redressal process, you have the right under Section 13 & 27 of the DPDP Act, 2023 to file a complaint with the Data Protection Board of India (DPBI).',
} as const;

export const LEGAL_META = {
  effectiveDate: 'December 2026',
  policyVersion: 'IN-PNQ-2026.1 (DPDP-2025-v1)',
  jurisdiction: 'Pune, Maharashtra, India',
};

export const LEGAL_SECTIONS: LegalSectionItem[] = [
  {
    id: 'dpdp',
    badge: 'DPDP Act, 2023 & Rules, 2025',
    title: {
      en: 'DPDP Act Consent Notice & Data Principal Rights',
      mr: 'DPDP कायदा २०२३ संमती सूचना व वापरकर्ता हक्क',
      hi: 'DPDP अधिनियम 2023 सहमति सूचना और उपयोगकर्ता अधिकार',
    },
    summary: {
      en: 'Plain-language notice of what minimal data GharTak processes, why, and your rights to access, erase, withdraw consent, nominate, or escalate to DPBI.',
      mr: 'घरतक कोणती मर्यादित माहिती वापरते, कशासाठी वापरते आणि डेटा पाहणे, पुसणे, संमती मागे घेणे व तक्रार करण्याचे तुमचे हक्क.',
      hi: 'घरतक कौन-सी सीमित जानकारी उपयोग करता है, क्यों करता है, और डेटा देखने, मिटाने, सहमति वापस लेने व शिकायत करने के आपके अधिकार।',
    },
    clauses: [
      {
        heading: '1. Standalone Itemized Notice (DPDP Act Sec. 5 & DPDP Rules, 2025 Rule 3)',
        body: 'GharTak operates as a zero-login civic commuter utility. We collect and process only the minimum functional data strictly needed when you actively use a feature:',
        points: [
          'On-Demand GPS Coordinates: Used strictly while searching nearest Pune Metro stations, PMPML stops, or road routes. Never tracked in the background and never sold.',
          'Voice & Text Transit Queries: Spoken or typed destination requests sent over HTTPS to our backend proxy and Google Gemini API solely to generate Pune transit instructions.',
          'Live Camera Sign Guide Frames: Resized and processed on-device with client-side face blurring before memory-only transmission to Google Gemini to read station signage aloud. Images are never saved to any database or bucket.',
          'Anonymous 30-Minute Exit Reports: Station ID, exit label, issue category (e.g., NO_AUTOS, LIFT_BROKEN), optional short note, and server timestamp expiring strictly 30 minutes after submission — zero name, phone, or email attached.',
          'Browser Local Storage Preferences: Language choice, saved daily trips, manual origin text, active trip snapshot (4-hour max), and your DPDP consent toggles remain purely on your device.',
        ],
      },
      {
        heading: '2. Your Rights as a Data Principal (DPDP Act Sec. 11–14)',
        body: 'Under the Digital Personal Data Protection Act, 2023, every user ("Data Principal") has the right to:',
        points: [
          'Right to Withdraw Consent (Sec. 6(4)): Disable GPS, AI processing, local history, or report submission anytime using the controls above. Withdrawal is as easy as giving consent.',
          'Right to Access Information (Sec. 11): Export a mobile-readable PDF report of all data stored locally on your device using "Download My Data".',
          'Right to Correction & Erasure (Sec. 12): Update your saved trips/origin directly or tap "Clear All Local Data" to erase all browser-stored app data immediately.',
          'Right of Grievance Redressal (Sec. 13): Contact our Grievance Officer below for prompt resolution before escalating to the Data Protection Board of India (DPBI).',
          'Right to Nominate (Sec. 14): Nominate an individual to exercise your DPDP rights in the event of death or incapacity by writing to the Grievance Officer.',
        ],
      },
      {
        heading: '3. Children & Minors Policy (DPDP Act Sec. 9)',
        body: 'GharTak does not knowingly build user profiles, track minors, or serve targeted advertising. Persons under 18 years of age should use GPS, camera sign reading, and community reporting features only with verifiable parental or legal guardian supervision and consent.',
      },
      {
        heading: '4. Trilingual Parity (Eighth Schedule Compliance)',
        body: 'In accordance with DPDP Act Sec. 5(3) & 6(3), this privacy & consent summary is provided in English alongside Marathi (मराठी) and Hindi (हिंदी) via the app language selector.',
      },
    ],
  },
  {
    id: 'privacy',
    badge: 'Privacy & Technical Inventory',
    title: {
      en: 'Complete Privacy Policy, Storage & AI Processing',
      mr: 'संपूर्ण गोपनीयता धोरण, साठवणूक आणि AI प्रक्रिया',
      hi: 'संपूर्ण गोपनीयता नीति, स्टोरेज और AI प्रोसेसिंग',
    },
    summary: {
      en: 'Exact inventory of browser localStorage, Firestore 30-minute TTL reports, server-side Gemini proxy, on-device face blur, and Cloud Run hosting.',
      mr: 'ब्राउझर साठवणूक, ३०-मिनिटांचे निनावी Firestore अहवाल, सर्व्हर-साइड Gemini AI, डिव्हाइसवरील फेस ब्लर आणि Cloud Run होस्टिंगची पूर्ण माहिती.',
      hi: 'ब्राउज़र स्टोरेज, 30-मिनट के गुमनाम Firestore रिपोर्ट, सर्वर-साइड Gemini प्रॉक्सी, ऑन-डिवाइस फेस ब्लर और Cloud Run होस्टिंग का पूरा विवरण।',
    },
    clauses: [
      {
        heading: '1. Zero-Login Rider Architecture & Optional Official Portal',
        body: 'Public commuter pages (Home, Plan, Live Map, Guide, My Trips, Report, Support Demo) require zero account creation, zero phone number, and zero email. Google Sign-In via Firebase Authentication is strictly restricted to verified City Desk / Operations Team portals (/desk/login, /team).',
      },
      {
        heading: '2. On-Device Camera Privacy & Ephemeral Memory Processing',
        body: 'In Live Sign Camera Guide (/guide), frames are downscaled in your browser and passed through client-side face detection blurring (src/lib/privacyBlur) before leaving your device. Frames are forwarded in memory to Gemini solely for sign transcription/translation and are immediately discarded — zero image or audio files are written to Firestore, Cloud Storage, or server disks.',
      },
      {
        heading: '3. Local Browser Storage Keys (Stored Only on Your Device)',
        body: 'GharTak stores no advertising cookies or cross-site trackers. Local storage keys are strictly functional:',
        points: [
          'ghartak_lang_v1 & ghartak_onboarded_v2 — Selected UI language (en/mr/hi) and language picker completion.',
          'ghartak_dpdp_consent_v1 — Your granular DPDP consent flags and timestamp.',
          'ghartak_my_trip_v1, ghartak_saved_trips, ghartak_manual_origin_v1 — Saved commute destinations and starting point.',
          'ghartak_active_trip_v1 — Active trip resume card snapshot (auto-expires after 4 hours).',
          'ghartak_metro_ai_session_history_v1 (sessionStorage) — Current tab Metro AI conversation until tab closes.',
          'ghartak_push_enabled_v1 & ghartak_helper_count_v1 — Optional browser notification preference and local helper score.',
        ],
      },
      {
        heading: '4. Hosting, Sub-Processors & Reasonable Security Practices (IT Act Sec. 43A)',
        body: 'Backend API routes run over TLS/HTTPS on Google Cloud Run (asia-south1, Mumbai / Google Cloud infrastructure). API keys are stored exclusively server-side in Secret Manager / environment variables — never exposed to client code. Security practices align with Section 43A of the IT Act, 2000 and DPDP Rules, 2025 Rule 6 reasonable safeguards (encryption in transit, strict TypeScript schema validation, rate limiting, and Firestore rules blocking unauthorized client writes).',
      },
    ],
  },
  {
    id: 'it-rules',
    badge: 'IT Act, 2000 & IT Rules, 2021',
    title: {
      en: 'Intermediary Guidelines, User Conduct & Safe Harbor',
      mr: 'माहिती तंत्रज्ञान कायदा २००० व नियम २०२१ (मध्यस्थ धोरण)',
      hi: 'सूचना प्रौद्योगिकी अधिनियम 2000 व नियम 2021 (मध्यस्थ दिशानिर्देश)',
    },
    summary: {
      en: 'Section 79 safe-harbor terms, prohibited content rules (Rule 3(1)(b)) for 30-minute rider exit reports, and 24h / 15-day takedown & grievance timelines.',
      mr: '३०-मिनिटांच्या प्रवासी अहवालांसाठी कलम ७९ सेफ हार्बर नियम, प्रतिबंधित मजकूर व २४ तास / १५ दिवसांची तक्रार निवारण मुदत.',
      hi: '30-मिनट की यात्री रिपोर्ट के लिए धारा 79 सेफ हार्बर शर्तें, निषिद्ध सामग्री नियम व 24 घंटे / 15 दिन की शिकायत निवारण समय-सीमा।',
    },
    clauses: [
      {
        heading: '1. Intermediary Status & Safe Harbor (IT Act Sec. 79)',
        body: 'For anonymous 30-minute station exit alerts submitted by Pune commuters (e.g., auto shortages, lift outages, waterlogging, dark exits), GharTak acts strictly as an automated technical intermediary. Reports carry an automatic 30-minute expiration timestamp (expiresAt = createdAt + 30 min) and are automatically filtered from display upon expiry.',
      },
      {
        heading: '2. Acceptable Use & Prohibited Content (IT Rules, 2021 Rule 3(1)(b))',
        body: 'When submitting exit notes or using complaint drafters, users must NOT upload, post, or share any information that:',
        points: [
          'Belongs to another person without authorization, or violates privacy (e.g., auto driver license plates, phone numbers, personal photos, or defamatory accusations against identifiable individuals).',
          'Is knowingly false, misleading, fabricated to create panic/hoax alerts at Metro stations, obscene, harassing, hateful, or violates any law in force in India.',
          'Threatens the unity, integrity, defence, security, or sovereignty of India, public order, or incites any cognizable offence.',
          'Infringes any trademark, copyright, or proprietary right, or introduces software viruses/automated scraping spam.',
        ],
      },
      {
        heading: '3. Notice, Takedown & Statutory Timelines (Rule 3(2) & Rule 3(1)(d))',
        body: 'Upon receiving actual knowledge via a court/government order or valid Grievance Officer complaint regarding unlawful or abusive content, GharTak will remove or disable access strictly within statutory IT Rules timelines (within 36 hours for takedowns, 24 hours for sensitive imagery, and 24h acknowledgment / 15-day grievance disposal).',
      },
      {
        heading: '4. User-Reviewed Civic Complaints Only',
        body: 'GharTak’s "Draft Letter to Metro / Post on X" tool only prepares editable draft text inside your browser. Nothing is transmitted automatically to Maha Metro, PMPML, PMC, or social platforms unless you explicitly review and send it from your own email or social account.',
      },
    ],
  },
  {
    id: 'transit-disclaimers',
    badge: 'Transit Data, AI & Non-Affiliation',
    title: {
      en: 'Metro, Live Bus, Fare, Maps, AI & Demo Checkout Disclaimers',
      mr: 'मेट्रो, लाइव्ह बस, रिक्षा भाडे, नकाशा व डेमो चेकआउट अस्वीकरण',
      hi: 'मेट्रो, लाइव बस, किराया, मैप, AI और डेमो चेकआउट अस्वीकरण',
    },
    summary: {
      en: 'Non-affiliation notice for Maha Metro/PMPML/PMC/RTA, open-feed bus & timetable Metro transparency, RTA meter math, AI accuracy, and Demo-Only Support checkout.',
      mr: 'महा मेट्रो, PMPML, PMC आणि RTA शी कोणताही अधिकृत संबंध नाही; ओपन-डेटा बस व वेळापत्रक-आधारित मेट्रो माहिती व डेमो पेमेंट स्पष्टीकरण.',
      hi: 'महा मेट्रो, PMPML, PMC और RTA से कोई आधिकारिक संबद्धता नहीं; ओपन-डेटा बस व समय-सारणी आधारित मेट्रो अनुमान एवं डेमो चेकआउट शर्तें।',
    },
    clauses: [
      {
        heading: '1. Independent Civic App — Official Non-Affiliation & Trademarks',
        body: 'GharTak is an independent community commuter project built for Pune riders. GharTak is NOT affiliated with, endorsed by, sponsored by, or operated by Maha Metro (Maharashtra Metro Rail Corporation Ltd.), Pune IT City Metro Rail Ltd. (PITCMRL / Tata-Siemens), PMRDA, PMPML (Pune Mahanagar Parivahan Mahamandal Ltd.), Pune Municipal Corporation (PMC), or Pune Regional Transport Authority (RTA). All transit names, station names, route numbers, and agency references are used purely for informational commuter identification and remain the property of their respective owners.',
      },
      {
        heading: '2. Live Bus Tracking & Metro Position Data Transparency',
        body: 'Users must treat all live transit markers and arrival windows as informational estimates rather than guaranteed railway or municipal dispatch signals:',
        points: [
          'PMPML Live Bus Feeds: Bus markers and route paths are sourced from publicly accessible civic open-transit feeds (maps.reclaim.city / maps.reclaimchennai.city) and fall back to Open GTFS schedule interpolation when live GPS telemetry is unavailable or delayed.',
          'Pune Metro Train Positions: Unless an official GTFS-Realtime feed is configured, train markers are mathematical timetable projections ("about every 5–8 min") during active IST service hours — NOT live Maha Metro signaling or CBTC telemetry.',
          'Closed Stations & Interchange Notes: Notices such as closed stations (e.g., Baner Gaon) or District Court interchange separate-ticketing rules are curated from public advisories and may change without prior notice. Always follow physical station staff and official announcements.',
        ],
      },
      {
        heading: '3. RTA Auto Meter Fare & PMPML Stage Estimates',
        body: 'Auto-rickshaw fair fares shown in GharTak are informational estimates computed using notified Pune RTA tariff formulas (₹30 for the first 1.5 km, ₹20/km thereafter, and +25% night surcharge strictly between 12:00 AM and 5:00 AM, plus standard luggage rules). PMPML bus fares are stage-based estimates. GharTak does NOT hail rides, fix commercial tariffs, broker transactions, or resolve fare disputes.',
      },
      {
        heading: '4. Demo-Only Support Checkout (Consumer Protection E-Commerce Notice)',
        body: 'The "Support Developers" page (/helpers) is strictly in DEMO ONLY simulation mode. No real UPI, card, net-banking, or wallet payment is processed, no payment gateway is connected, and no real financial credentials are stored or transmitted. Consequently, commercial transaction provisions under the Consumer Protection (E-Commerce) Rules, 2020 do not apply during demo mode. If real voluntary contributions or paid features are ever introduced later, full entity legal name, GST/PAN details, refund policy, and RBI-compliant gateway terms will be published prior to activation.',
      },
      {
        heading: '5. Google Gemini AI, Mapping Attribution & Emergency 112 Liability',
        body: 'AI outputs, third-party map layers, and safety notes carry explicit limits:',
        points: [
          'Google Gemini AI Disclaimer: AI-generated route summaries, voice replies, camera sign translations, and civic briefs may contain inaccuracies. Always verify train directions, platform numbers, and safety signs visually at the station.',
          'Mapping & Attribution: Interactive maps and routing rely on Google Maps Platform (Google LLC Terms & Privacy) and OpenStreetMap data (© OpenStreetMap contributors, licensed under ODbL).',
          'Emergency & Safety Limitation (112): GharTak provides informational guidance only and is NOT an emergency response service or personal safety guarantee. In any emergency or late-night safety threat, immediately dial 112 (India Emergency) or contact on-duty Metro/Pune Police personnel.',
          'As-Is Warranty & Governing Law: To the fullest extent permitted under Indian law, GharTak is provided on an "AS IS" and "AS AVAILABLE" basis without warranties of continuous uptime or accuracy. Any legal dispute shall be subject to the exclusive jurisdiction of competent courts in Pune, Maharashtra, India.',
        ],
      },
    ],
  },
  {
    id: 'open-data-licensing',
    badge: 'Open Data, GitHub OSS, Maps ToS & Geospatial Law',
    title: {
      en: 'Open-Source Repos, Public Feeds, Google Maps ToS & Web/PWA Law',
      mr: 'ओपन-सोर्स कोड, सार्वजनिक ट्रान्झिट डेटा, Google Maps अटी व भू-स्थानिक कायदा',
      hi: 'ओपन-सोर्स कोड, सार्वजनिक ट्रांज़िट डेटा, Google Maps शर्तें व भू-स्थानिक कानून',
    },
    summary: {
      en: 'Copyright Act 1957 open-source & ODbL attributions, public PMPML/Metro factual data legality, Google Maps Platform ToS (no scraping), National Geospatial Policy 2022, and CERT-In/PWA browser security.',
      mr: 'कॉपीराइट कायदा १९५७ ओपन-सोर्स व ODbL श्रेय, PMPML/मेट्रो सार्वजनिक माहिती, Google Maps अटी (स्क्रॅपिंग नाही), राष्ट्रीय भू-स्थानिक धोरण २०२२ आणि PWA सुरक्षा.',
      hi: 'कॉपीराइट अधिनियम 1957 ओपन-सोर्स व ODbL श्रेय, PMPML/मेट्रो सार्वजनिक डेटा, Google Maps शर्तें (स्क्रैपिंग निषिद्ध), राष्ट्रीय भू-स्थानिक नीति 2022 और PWA सुरक्षा।',
    },
    clauses: [
      {
        heading: '1. Open-Source Libraries, GitHub Repositories & Copyright Act, 1957',
        body: 'GharTak builds strictly on permissively licensed open-source software and public community transit resources in full compliance with the Indian Copyright Act, 1957 and respective upstream licenses:',
        points: [
          'Permissive OSS Attribution: Core web dependencies (React, Vite, Tailwind CSS, Lucide Icons, Framer Motion, Express, Firebase SDK, and @vis.gl/react-google-maps) are used under their respective MIT / Apache-2.0 / ISC licenses with copyright notices retained.',
          'Factual Transit Data Principle: Publicly published station names, route numbers, interchange locations, notified RTA meter tariffs, and public timetable frequencies represent factual civic information rather than proprietary creative works.',
          'Community Open Transit Feeds (reclaim.city & Open GTFS): Live PMPML bus location overlays consume publicly documented civic open-transit endpoints (maps.reclaim.city / Open GTFS static schedules) strictly for non-commercial commuter assistance. Any upstream feed owner may request immediate attribution changes or disconnection via our Grievance Officer.',
          'OpenStreetMap Attribution (ODbL 1.0): Where OpenStreetMap / Photon / Nominatim geographic data is used for fallback geocoding or corridor geometry, data is © OpenStreetMap contributors and licensed under the Open Database License (ODbL 1.0 — https://www.openstreetmap.org/copyright).',
        ],
      },
      {
        heading: '2. Google Maps Platform Terms, Free-Tier Guardrails & Anti-Scraping Compliance',
        body: 'By using GharTak’s interactive map, place autocomplete, and distance estimation features, you are also bound by the Google Maps/Google Earth Additional Terms of Service (https://maps.google.com/help/terms_maps/) and Google Privacy Policy (https://policies.google.com/privacy):',
        points: [
          'Free-First Architecture & Zero-Overage Soft Caps: Routing, geocoding, and place search prioritize free open sources (official Pune Metro/PMPML GTFS feeds, OpenStreetMap OSRM, Photon, and Nominatim) first. Google Maps Platform Essentials APIs (Maps JS, Routes Essentials traffic-unaware, Geocoding, Places Essentials) and Firebase Firestore are protected by strict daily/session soft ceilings, bounded query limits, and per-IP API rate limiting to remain strictly within free usage tiers.',
          'Official Modern APIs Only — Zero Scraping & No Blending: GharTak uses only modern supported Google Maps Platform APIs (Maps JavaScript API, Routes API, Places API New) with required Google attribution preserved. GharTak NEVER scrapes Google Maps pages, NEVER blends Google Places autocomplete predictions with non-Google items, and NEVER builds an unauthorized derivative database.',
          'Ephemeral Memory-Only Caching (≤15 min) & No AI Training: Transient routing/geocoding responses are held only in bounded in-memory server/browser caches for at most 15 minutes and are NEVER persisted to Firestore, localStorage, or disk. Google Maps Content is NEVER used to train, fine-tune, or improve any AI or machine-learning model.',
          'Acceptable Use Policy (AUP) & Revocable GPS Consent: Google Maps features are strictly excluded from emergency dispatch, autonomous control, or child profiling. Device GPS access is requested only after explicit browser permission and can be revoked anytime in Settings -> Privacy & Security.',
        ],
      },
      {
        heading: '3. Indian Government Policies, Statutory Rules & Web / PWA Compliance',
        body: 'GharTak operates as a lawful, non-commercial civilian Indian Progressive Web Application (PWA) adhering to applicable central and Maharashtra transit/digital laws:',
        points: [
          'DPDP Act, 2023 & Rules, 2025 + IT Act, 2000 & IT Rules, 2021: Zero-login rider flow, itemized trilingual consent, client-side face blurring before camera sign reading, 30-minute auto-expiring anonymous reports, and published Grievance Officer redressal.',
          'Pune RTA / Motor Vehicles Act & Metro Non-Affiliation: Auto fares reflect publicly notified Pune RTA meter formulas strictly for commuter information (GharTak does not hail rides or collect fares). GharTak is an independent civic tool not affiliated with Maha Metro, PITCMRL, PMPML, PMC, or PMRDA, and never impersonates official railway signalling.',
          'National Geospatial Policy, 2022 & Copyright Act, 1957 (ODbL 1.0): Displays exclusively public civilian transit corridors, roads, and landmarks — zero restricted defence or sensitive infrastructure mapping. OpenStreetMap data is © OpenStreetMap contributors (ODbL 1.0), and OSS libraries retain MIT/Apache-2.0 notices.',
          'Security Hygiene, Emergency 112 & Takedown SLA: Secret keys stay exclusively server-side, Official Desk portals enforce verified Firebase Bearer authentication, Emergency 112 is shown with an informational-only disclaimer, and any agency or copyright notice sent to our Grievance Officer is reviewed within 24–36 hours.',
        ],
      },
    ],
  },
  {
    id: 'grievance',
    badge: 'Grievance Redressal Desk',
    title: {
      en: 'Grievance Officer, SLA Timelines & Legal Review Notice',
      mr: 'तक्रार निवारण अधिकारी व कायदेशीर संपर्क तपशील',
      hi: 'शिकायत अधिकारी, समाधान समय-सीमा और कानूनी संपर्क विवरण',
    },
    summary: {
      en: 'Published placeholder Grievance Officer contact details (update before commercial launch), 24h acknowledgment / 15-day resolution SLA, and DPBI escalation right.',
      mr: 'लाँचपूर्वी अद्ययावत करण्यासाठी तक्रार निवारण अधिकारी संपर्क, २४ तासांत पोचपावती, १५ दिवसांत निवारण आणि DPBI कडे दाद मागण्याचा हक्क.',
      hi: 'लॉन्च से पहले अपडेट करने योग्य शिकायत अधिकारी विवरण, 24 घंटे में पावती, 15 दिन में समाधान और DPBI में अपील का अधिकार।',
    },
    clauses: [
      {
        heading: '1. Designated Grievance & Data Protection Officer (Customizable Before Launch)',
        body: `Officer: ${GRIEVANCE_OFFICER_PLACEHOLDER.officerName} | Email: ${GRIEVANCE_OFFICER_PLACEHOLDER.email} ${GRIEVANCE_OFFICER_PLACEHOLDER.emailPlaceholderNote} | Address: ${GRIEVANCE_OFFICER_PLACEHOLDER.address} | Working Hours: ${GRIEVANCE_OFFICER_PLACEHOLDER.hours}.`,
      },
      {
        heading: '2. Statutory Response & Resolution Timelines',
        body: `All complaints regarding privacy, personal data correction/erasure, inaccurate exit reports, trademark/transit attribution concerns, or unlawful user content are acknowledged within ${GRIEVANCE_OFFICER_PLACEHOLDER.ackSla} and disposed of within ${GRIEVANCE_OFFICER_PLACEHOLDER.resolveSla}.`,
      },
      {
        heading: '3. Escalation to Data Protection Board of India (DPBI)',
        body: GRIEVANCE_OFFICER_PLACEHOLDER.dpbiNotice,
      },
      {
        heading: '4. Pre-Launch Legal Counsel Verification Notice',
        body: 'This Privacy & Security Hub provides comprehensive statutory compliance scaffolding tailored to GharTak’s exact architecture under Indian law. Before opening to large-scale public traffic or enabling real payment gateways, replace all bracketed Grievance Officer placeholders and obtain a final sign-off from a qualified Indian technology & privacy advocate.',
      },
    ],
  },
];

export interface AboutFeatureItem {
  id: string;
  title: Record<Lang, string>;
  detail: Record<Lang, string>;
}

export const ABOUT_OVERVIEW = {
  mission: {
    en: 'Pune Metro connects major corridors fast, yet the hardest part of any commute happens in the last 2 km outside the station — closed stations like Baner Gaon, broken lifts, English-only signs, confusing separate ticketing at District Court, sudden auto shortages, meter overcharging, and late-night safety uncertainty. GharTak turns all of that into a single, fast, zero-login companion.',
    mr: 'पुणे मेट्रो तुम्हाला वेगाने स्थानकापर्यंत आणते, पण खरा त्रास स्थानकाबाहेरच्या शेवटच्या २ किमी मध्ये होतो — बाणेर गावसारखे बंद स्थानक, बंद लिफ्ट, फक्त इंग्रजी पाट्या, जिल्हा न्यायालय इंटरचेंजवर वेगळे तिकीट, रिक्षांची टंचाई, जादा भाडे आकारणी आणि रात्रीच्या प्रवासाची चिंता. घरतक या सर्व अडचणींवर लॉगिनशिवाय एक सोपा मार्ग देते.',
    hi: 'पुणे मेट्रो आपको तेज़ी से स्टेशन तक पहुँचाती है, लेकिन असली मुश्किल स्टेशन के बाहर आखिरी 2 किमी में आती है — बाणेर गांव जैसे बंद स्टेशन, खराब लिफ्ट, केवल अंग्रेज़ी बोर्ड, जिला न्यायालय इंटरचेंज पर अलग टिकट, ऑटो की कमी, ज़्यादा किराया और रात की सुरक्षा चिंता। घरतक बिना लॉगिन के इन सभी समस्याओं का सरल समाधान देता है।',
  },
  corridors: [
    {
      name: {
        en: 'Pink Line (Line 3)',
        mr: 'पिंक लाइन (लाईन ३)',
        hi: 'पिंक लाइन (लाइन 3)',
      },
      route: {
        en: 'Hinjawadi Phase 3 (Maan) ↔ Shivajinagar / District Court',
        mr: 'हिंजवडी फेज ३ (माण) ↔ शिवाजीनगर / जिल्हा न्यायालय',
        hi: 'हिंजवडी फेज 3 (माण) ↔ शिवाजीनगर / जिला न्यायालय',
      },
    },
    {
      name: {
        en: 'Purple Line (Line 1)',
        mr: 'पर्पल लाइन (लाईन १)',
        hi: 'पर्पल लाइन (लाइन 1)',
      },
      route: {
        en: 'PCMC ↔ Swargate (via Kasarwadi, Shivajinagar & District Court)',
        mr: 'पीसीएमसी ↔ स्वारगेट (कासारवाडी, शिवाजीनगर व जिल्हा न्यायालय मार्गे)',
        hi: 'पीसीएमसी ↔ स्वारगेट (कासारवाड़ी, शिवाजीनगर व जिला न्यायालय मार्ग)',
      },
    },
    {
      name: {
        en: 'Blue / Aqua Line (Line 2)',
        mr: 'ब्लू / ॲक्वा लाइन (लाईन २)',
        hi: 'ब्लू / एक्वा लाइन (लाइन 2)',
      },
      route: {
        en: 'Vanaz ↔ Ramwadi (via Deccan, District Court & Pune Railway Station)',
        mr: 'वनाज ↔ रामवाडी (डेक्कन, जिल्हा न्यायालय व पुणे रेल्वे स्थानक मार्गे)',
        hi: 'वनाज़ ↔ रामवाडी (डेक्कन, जिला न्यायालय व पुणे रेलवे स्टेशन मार्ग)',
      },
    },
  ],
  features: [
    {
      id: 'plan',
      title: {
        en: '1. Door-to-Door Multimodal Planner & Metro AI',
        mr: '१. घर-ते-ठिकाण संपूर्ण प्रवास नियोजक व मेट्रो AI',
        hi: '1. डोर-टू-डोर मल्टीमॉडल प्लानर और मेट्रो AI',
      },
      detail: {
        en: 'Speak or type anywhere in Pune. GharTak verifies open Metro stations, highlights District Court separate-ticket interchanges, compares PMPML feeder buses vs. fair auto fares, and provides live voice navigation.',
        mr: 'पुण्यातील कोणतेही ठिकाण बोला किंवा टाइप करा. घरतक सुरू मेट्रो स्थानके तपासते, जिल्हा न्यायालय इंटरचेंज अटी दाखवते, PMPML बस व रिक्षा भाड्याची तुलना करते आणि थेट आवाजात मार्गदर्शन करते.',
        hi: 'पुणे में कहीं भी जाने के लिए बोलें या लिखें। घरतक खुले मेट्रो स्टेशन जाँचता है, जिला न्यायालय अलग-टिकट नियम बताता है, PMPML बस व उचित ऑटो किराए की तुलना करता है और लाइव वॉइस गाइड देता है।',
      },
    },
    {
      id: 'map',
      title: {
        en: '2. Live Pune Transit Map (Metro + PMPML Buses)',
        mr: '२. पुणे मेट्रो व लाइव्ह PMPML बस नकाशा',
        hi: '2. पुणे मेट्रो और लाइव PMPML बस मैप',
      },
      detail: {
        en: 'Explore all 3 Metro corridors, timetable-projected train locations, live open-feed PMPML buses with route traces, broken-lift/exit warnings, and instant auto fares from any station.',
        mr: 'तीनही मेट्रो मार्ग, वेळापत्रकावर आधारित गाड्या, लाइव्ह PMPML बस मार्ग, बंद लिफ्ट व एक्झिट सूचना आणि कोणत्याही स्थानकावरून रिक्षा भाडे पहा.',
        hi: 'तीनों मेट्रो कॉरिडोर, समय-सारणी आधारित ट्रेनें, लाइव PMPML बस रूट, लिफ्ट/एग्ज़िट अलर्ट और किसी भी स्टेशन से तुरंत ऑटो किराया देखें।',
      },
    },
    {
      id: 'guide',
      title: {
        en: '3. Live Camera Sign Guide (Privacy-First Vision)',
        mr: '३. लाइव्ह कॅमेरा पाटी गाईड (पूर्ण गोपनीयतेसह)',
        hi: '3. लाइव कैमरा साइन गाइड (प्राइवेसी-फर्स्ट विज़न)',
      },
      detail: {
        en: 'Point your phone camera at English station boards, exit maps, or notices. Faces are blurred on-device before AI translates and speaks directions aloud in Marathi, Hindi, or English — zero photos saved.',
        mr: 'स्थानकावरील इंग्रजी पाट्या किंवा सूचनांवर कॅमेरा धरा. फोटो कुठेही साठवले जात नाहीत आणि चेहरे डिव्हाइसवरच ब्लर करून AI मराठी, हिंदी किंवा इंग्रजीत वाचून दाखवते.',
        hi: 'स्टेशन के अंग्रेज़ी बोर्ड या सूचनाओं पर कैमरा दिखाएं। चेहरे आपके डिवाइस पर ही ब्लर होते हैं, कोई फोटो सेव नहीं होती और AI मराठी, हिंदी या अंग्रेज़ी में बोलकर समझाता है।',
      },
    },
    {
      id: 'fare',
      title: {
        en: '4. Official RTA Fair Auto Fare Proof Card',
        mr: '४. अधिकृत RTA योग्य रिक्षा भाडे पुरावा कार्ड',
        hi: '4. आधिकारिक RTA उचित ऑटो किराया प्रूफ कार्ड',
      },
      detail: {
        en: 'Transparent Pune RTA meter calculation (₹30 first 1.5 km, ₹20/km, +25% night rule strictly 12 AM–5 AM) with 1-tap Marathi audio proof to prevent overcharging.',
        mr: 'पुणे RTA मीटर नियमांनुसार (पहिले १.५ किमी ₹३०, पुढे ₹२०/किमी, फक्त रात्री १२–५ दरम्यान +२५%) अचूक भाडे मोजणी आणि मराठीत आवाज पुरावा.',
        hi: 'पुणे RTA मीटर नियमों (पहले 1.5 किमी ₹30, फिर ₹20/किमी, केवल रात 12–5 बजे +25%) से सटीक किराया और एक टैप में मराठी ऑडियो प्रूफ।',
      },
    },
    {
      id: 'reports',
      title: {
        en: '5. 3-Second Rider Exit Reports & City Desk',
        mr: '५. ३-सेकंद प्रवासी एक्झिट अलर्ट व सिटी डेस्क',
        hi: '5. 3-सेकंड यात्री एग्ज़िट रिपोर्ट और सिटी डेस्क',
      },
      detail: {
        en: 'One-tap anonymous alerts ("No Autos", "Lift Broken", "Dark Exit", "Bus Delayed") help nearby commuters immediately and auto-expire in 30 minutes, while aggregated weekly patterns power Civic Action Briefs.',
        mr: 'एका टॅपमध्ये निनावी अलर्ट ("रिक्षा नाहीत", "लिफ्ट बंद", "अंधारी एक्झिट") शेजारच्या प्रवाशांना लगेच मदत करतात आणि ३० मिनिटांत आपोआप हटतात.',
        hi: 'एक टैप की गुमनाम रिपोर्ट ("ऑटो नहीं", "लिफ्ट खराब", "अंधेरा एग्ज़िट") पास के यात्रियों की तुरंत मदद करती है और 30 मिनट में अपने-आप हट जाती है।',
      },
    },
    {
      id: 'inclusive',
      title: {
        en: '6. Trilingual, Zero-Login & Emergency Ready',
        mr: '६. त्रिभाषिक, लॉगिनशिवाय व आपत्कालीन सज्ज',
        hi: '6. त्रिभाषी, बिना लॉगिन और इमरजेंसी सहायता',
      },
      detail: {
        en: 'Full Marathi, Hindi, and English parity, adjustable text sizes, saved daily trips on-device, honest "about every 5–8 min" estimates, and instant 112 emergency visibility.',
        mr: 'मराठी, हिंदी आणि इंग्रजीमध्ये संपूर्ण माहिती, मोठा मजकूर पर्याय, डिव्हाइसवर रोजचे प्रवास जतन करणे आणि ११२ आपत्कालीन मदतीची सोय.',
        hi: 'मराठी, हिंदी और अंग्रेज़ी में पूरा सपोर्ट, बड़ा टेक्स्ट विकल्प, डिवाइस पर सेव किए गए डेली ट्रिप और 112 इमरजेंसी सहायता।',
      },
    },
  ] satisfies AboutFeatureItem[],
};
