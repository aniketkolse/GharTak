/**
 * Instant 0ms Pune & PCMC Landmark Gazetteer with Fuzzy + Phonetic Prefix Matching.
 * Covers major Pune malls, IT parks, colleges, hospitals, Metro stations, railway/bus hubs,
 * markets, cultural sites, and neighborhoods so typing short/phonetic prefixes (e.g. "PHE" ->
 * "Phoenix Mall of the Millennium") yields instant suggestions before remote Google Places API (New)
 * results stream in.
 */

export interface LocalPunePlace {
  id: string;
  mainText: string;
  secondaryText: string;
  lat: number;
  lng: number;
  aliases?: string[];
  category: 'mall' | 'it' | 'college' | 'hospital' | 'metro' | 'hub' | 'area' | 'landmark';
}

export interface LocalPlaceMatch {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  lat: number;
  lng: number;
  source: 'local-pune';
}

export const PUNE_PLACES_GAZETTEER: LocalPunePlace[] = [
  // Major Malls & Shopping Destinations
  {
    id: 'mall-phoenix-millennium',
    mainText: 'Phoenix Mall of the Millennium',
    secondaryText: 'Wakad, Pimpri-Chinchwad, Pune',
    lat: 18.6003,
    lng: 73.7568,
    aliases: ['phoenix wakad', 'pheonix mall', 'phenix millennium', 'millennium mall', 'wakad phoenix'],
    category: 'mall',
  },
  {
    id: 'mall-phoenix-marketcity',
    mainText: 'Phoenix Marketcity Pune',
    secondaryText: 'Viman Nagar, Nagar Road, Pune',
    lat: 18.5621,
    lng: 73.9167,
    aliases: ['phoenix viman nagar', 'pheonix marketcity', 'phenix market city', 'pmc viman nagar'],
    category: 'mall',
  },
  {
    id: 'mall-pavillion',
    mainText: 'The Pavillion Mall',
    secondaryText: 'Senapati Bapat Road, Shivajinagar, Pune',
    lat: 18.5336,
    lng: 73.8299,
    aliases: ['pavilion mall', 'sb road mall', 'jw marriott mall'],
    category: 'mall',
  },
  {
    id: 'mall-seasons',
    mainText: 'Seasons Mall',
    secondaryText: 'Magarpatta City, Hadapsar, Pune',
    lat: 18.5196,
    lng: 73.9314,
    aliases: ['season mall', 'magarpatta mall'],
    category: 'mall',
  },
  {
    id: 'mall-amanora',
    mainText: 'Amanora Mall',
    secondaryText: 'Hadapsar, Kharadi Bypass, Pune',
    lat: 18.5186,
    lng: 73.9349,
    aliases: ['amanora town centre', 'amanora park town'],
    category: 'mall',
  },
  {
    id: 'mall-westend',
    mainText: 'Westend Mall',
    secondaryText: 'Aundh, Parihar Chowk, Pune',
    lat: 18.5616,
    lng: 73.8069,
    aliases: ['aundh mall', 'west end mall'],
    category: 'mall',
  },
  {
    id: 'mall-elpro',
    mainText: 'Elpro City Square Mall',
    secondaryText: 'Chinchwad Gaon, Pimpri-Chinchwad',
    lat: 18.6317,
    lng: 73.7867,
    aliases: ['elpro mall', 'chinchwad mall'],
    category: 'mall',
  },
  {
    id: 'mall-kopa',
    mainText: 'The Kopa Mall',
    secondaryText: 'Koregaon Park Annexe, Mundhwa, Pune',
    lat: 18.5366,
    lng: 73.9056,
    aliases: ['kopa mall', 'koregaon park plaza'],
    category: 'mall',
  },
  {
    id: 'mall-kumar-pacific',
    mainText: 'Kumar Pacific Mall',
    secondaryText: 'Shankar Sheth Road, Swargate, Pune',
    lat: 18.5011,
    lng: 73.8726,
    aliases: ['pacific mall', 'swargate mall'],
    category: 'mall',
  },
  {
    id: 'mall-sgs',
    mainText: 'SGS Mall',
    secondaryText: 'Moledina Road, Camp, Pune',
    lat: 18.5194,
    lng: 73.8778,
    aliases: ['camp mall', 'mg road mall'],
    category: 'mall',
  },
  {
    id: 'mall-grand-highstreet',
    mainText: 'Grand Highstreet Mall',
    secondaryText: 'Hinjawadi Phase 1, Pune',
    lat: 18.5877,
    lng: 73.7389,
    aliases: ['hinjawadi mall', 'highstreet hinjewadi'],
    category: 'mall',
  },
  {
    id: 'mall-tribeca',
    mainText: 'Tribeca Highstreet',
    secondaryText: 'NIBM Road, Kondhwa, Pune',
    lat: 18.4685,
    lng: 73.9022,
    aliases: ['nibm highstreet', 'tribeca nibm'],
    category: 'mall',
  },
  {
    id: 'mall-xion',
    mainText: 'Xion Mall',
    secondaryText: 'Hinjawadi Phase 1, Wakad Road, Pune',
    lat: 18.5913,
    lng: 73.7418,
    aliases: ['zion mall', 'hinjewadi xion'],
    category: 'mall',
  },

  // Major IT Parks & Business Hubs
  {
    id: 'it-hinjawadi-ph1',
    mainText: 'Hinjawadi Rajiv Gandhi Infotech Park Phase 1',
    secondaryText: 'Hinjawadi, Pimpri-Chinchwad, Pune',
    lat: 18.5913,
    lng: 73.7389,
    aliases: ['hinjewadi phase 1', 'hinjawadi ph1', 'infosys phase 1', 'wipro circle'],
    category: 'it',
  },
  {
    id: 'it-hinjawadi-ph2',
    mainText: 'Hinjawadi Infotech Park Phase 2',
    secondaryText: 'Hinjawadi, Pune',
    lat: 18.5936,
    lng: 73.7115,
    aliases: ['hinjewadi phase 2', 'hinjawadi ph2', 'infosys phase 2', 'persistent'],
    category: 'it',
  },
  {
    id: 'it-hinjawadi-ph3',
    mainText: 'Hinjawadi Infotech Park Phase 3 (TCS / Megapolis)',
    secondaryText: 'Maan, Hinjawadi, Pune',
    lat: 18.5829,
    lng: 73.6869,
    aliases: ['hinjewadi phase 3', 'hinjawadi ph3', 'tcs sahyadri', 'megapolis'],
    category: 'it',
  },
  {
    id: 'it-eon-kharadi',
    mainText: 'EON Free Zone IT Park',
    secondaryText: 'Kharadi, Pune',
    lat: 18.5515,
    lng: 73.9511,
    aliases: ['eon it park', 'kharadi it park', 'eon kharadi'],
    category: 'it',
  },
  {
    id: 'it-wtc-kharadi',
    mainText: 'World Trade Center Pune',
    secondaryText: 'Kharadi, Near EON IT Park, Pune',
    lat: 18.5535,
    lng: 73.9477,
    aliases: ['wtc kharadi', 'wtc pune'],
    category: 'it',
  },
  {
    id: 'it-magarpatta',
    mainText: 'Magarpatta Cybercity IT Park',
    secondaryText: 'Hadapsar, Pune',
    lat: 18.5158,
    lng: 73.9272,
    aliases: ['cybercity', 'magarpatta city', 'amdocs'],
    category: 'it',
  },
  {
    id: 'it-balewadi-highstreet',
    mainText: 'Balewadi High Street',
    secondaryText: 'Baner - Balewadi, Pune',
    lat: 18.5754,
    lng: 73.7731,
    aliases: ['bhs', 'baner high street', 'cummins balewadi'],
    category: 'it',
  },
  {
    id: 'it-commerzone',
    mainText: 'Commerzone IT Park',
    secondaryText: 'Yerwada, Airport Road, Pune',
    lat: 18.5597,
    lng: 73.8886,
    aliases: ['yerwada it park', 'commerce zone'],
    category: 'it',
  },
  {
    id: 'it-panchshil-yerwada',
    mainText: 'Business Bay & Tech Park One',
    secondaryText: 'Yerwada, Golf Course Road, Pune',
    lat: 18.5536,
    lng: 73.8902,
    aliases: ['business bay', 'tech park one', 'panchshil'],
    category: 'it',
  },
  {
    id: 'it-sp-infocity',
    mainText: 'SP Infocity IT Park',
    secondaryText: 'Phursungi, Hadapsar, Pune',
    lat: 18.4906,
    lng: 73.9532,
    aliases: ['fursungi it park', 'ibm phursungi', 'accenture sp infocity'],
    category: 'it',
  },
  {
    id: 'it-talawade',
    mainText: 'Talawade MIDC IT Park',
    secondaryText: 'Talawade, Pimpri-Chinchwad, Pune',
    lat: 18.6987,
    lng: 73.7885,
    aliases: ['capgemini talawade', 'syntel talawade'],
    category: 'it',
  },
  {
    id: 'it-cerebrum',
    mainText: 'Cerebrum IT Park',
    secondaryText: 'Kalyani Nagar, Pune',
    lat: 18.5453,
    lng: 73.9036,
    aliases: ['kalyani nagar it park', 'marigold'],
    category: 'it',
  },
  {
    id: 'it-weikfield',
    mainText: 'Weikfield IT Citi Info Park',
    secondaryText: 'Viman Nagar, Nagar Road, Pune',
    lat: 18.5608,
    lng: 73.9114,
    aliases: ['wakefield it park', 'viman nagar it park'],
    category: 'it',
  },
  {
    id: 'it-icc-sbroad',
    mainText: 'ICC Trade Tower & Tech Park',
    secondaryText: 'Senapati Bapat Road, Pune',
    lat: 18.5349,
    lng: 73.8294,
    aliases: ['icc tower', 'sb road icc'],
    category: 'it',
  },

  // Major Colleges & Universities
  {
    id: 'col-mmcoe',
    mainText: 'Marathwada Mitra Mandal College of Engineering (MMCOE)',
    secondaryText: 'Karvenagar, Pune',
    lat: 18.4902,
    lng: 73.8095,
    aliases: ['mmcoe', 'marathwada mitra mandal', 'karvenagar engineering'],
    category: 'college',
  },
  {
    id: 'col-coep',
    mainText: 'COEP Technological University',
    secondaryText: 'Wellesley Road, Shivajinagar, Pune',
    lat: 18.5293,
    lng: 73.8565,
    aliases: ['coep', 'college of engineering pune'],
    category: 'college',
  },
  {
    id: 'col-sppu',
    mainText: 'Savitribai Phule Pune University (SPPU)',
    secondaryText: 'Ganeshkhind Road, University Chowk, Pune',
    lat: 18.5529,
    lng: 73.8245,
    aliases: ['pune university', 'sppu', 'university circle'],
    category: 'college',
  },
  {
    id: 'col-mit-wpu',
    mainText: 'MIT World Peace University (MIT-WPU)',
    secondaryText: 'Paud Road, Kothrud, Pune',
    lat: 18.5186,
    lng: 73.8147,
    aliases: ['mit kothrud', 'mit wpu', 'mit college'],
    category: 'college',
  },
  {
    id: 'col-fc',
    mainText: 'Fergusson College',
    secondaryText: 'FC Road, Deccan Gymkhana, Pune',
    lat: 18.5229,
    lng: 73.8389,
    aliases: ['fc college', 'ferguson college', 'fc road'],
    category: 'college',
  },
  {
    id: 'col-symbiosis-viman',
    mainText: 'Symbiosis International University (Viman Nagar)',
    secondaryText: 'Viman Nagar, Pune',
    lat: 18.5666,
    lng: 73.9082,
    aliases: ['symbiosis viman nagar', 'scms', 'sls pune'],
    category: 'college',
  },
  {
    id: 'col-symbiosis-sb',
    mainText: 'Symbiosis College & Campus (SB Road)',
    secondaryText: 'Senapati Bapat Road, Shivajinagar, Pune',
    lat: 18.5297,
    lng: 73.8318,
    aliases: ['symbiosis sb road', 'sicsr', 'model colony symbiosis'],
    category: 'college',
  },
  {
    id: 'col-symbiosis-lavale',
    mainText: 'Symbiosis International University (Lavale)',
    secondaryText: 'Lavale, Mulshi, Pune',
    lat: 18.5413,
    lng: 73.7279,
    aliases: ['sit lavale', 'sibm pune', 'symbiosis hilltop'],
    category: 'college',
  },
  {
    id: 'col-pict',
    mainText: 'Pune Institute of Computer Technology (PICT)',
    secondaryText: 'Dhankawadi, Katraj, Pune',
    lat: 18.4575,
    lng: 73.8508,
    aliases: ['pict dhankawadi', 'pict college'],
    category: 'college',
  },
  {
    id: 'col-vit',
    mainText: 'Vishwakarma Institute of Technology (VIT)',
    secondaryText: 'Bibwewadi, Upper Indiranagar, Pune',
    lat: 18.4636,
    lng: 73.8682,
    aliases: ['vit bibwewadi', 'vit pune'],
    category: 'college',
  },
  {
    id: 'col-viit',
    mainText: 'Vishwakarma Institute of Information Technology (VIIT)',
    secondaryText: 'Kondhwa Budruk, Pune',
    lat: 18.4595,
    lng: 73.8837,
    aliases: ['viit kondhwa', 'vu pune'],
    category: 'college',
  },
  {
    id: 'col-cummins',
    mainText: 'Cummins College of Engineering for Women',
    secondaryText: 'Karvenagar, Pune',
    lat: 18.4865,
    lng: 73.8154,
    aliases: ['cummins college', 'mksss'],
    category: 'college',
  },
  {
    id: 'col-bvp',
    mainText: 'Bharati Vidyapeeth University',
    secondaryText: 'Katraj - Dhankawadi, Satara Road, Pune',
    lat: 18.4573,
    lng: 73.8565,
    aliases: ['bvp katraj', 'bharati hospital', 'bvdu'],
    category: 'college',
  },
  {
    id: 'col-pccoe',
    mainText: 'Pimpri Chinchwad College of Engineering (PCCOE)',
    secondaryText: 'Nigdi Pradhikaran, Akurdi, Pune',
    lat: 18.6517,
    lng: 73.7616,
    aliases: ['pccoe akurdi', 'pccoe nigdi'],
    category: 'college',
  },
  {
    id: 'col-dyp-akurdi',
    mainText: 'D. Y. Patil College of Engineering (Akurdi)',
    secondaryText: 'Sector 29, Nigdi Pradhikaran, Akurdi',
    lat: 18.6448,
    lng: 73.7582,
    aliases: ['dy patil akurdi', 'dypcoe'],
    category: 'college',
  },
  {
    id: 'col-dyp-pimpri',
    mainText: 'Dr. D. Y. Patil Medical College & Hospital',
    secondaryText: 'Sant Tukaram Nagar, Pimpri, Pune',
    lat: 18.6231,
    lng: 73.8211,
    aliases: ['dy patil pimpri', 'dpu pimpri'],
    category: 'college',
  },
  {
    id: 'col-sp-college',
    mainText: 'Sir Parashurambhau (SP) College',
    secondaryText: 'Tilak Road, Sadashiv Peth, Pune',
    lat: 18.5082,
    lng: 73.8489,
    aliases: ['sp college', 'tilak road college'],
    category: 'college',
  },
  {
    id: 'col-bmcc',
    mainText: 'Brihan Maharashtra College of Commerce (BMCC)',
    secondaryText: 'BMCC Road, Deccan, Pune',
    lat: 18.5222,
    lng: 73.8351,
    aliases: ['bmcc', 'mmcc'],
    category: 'college',
  },
  {
    id: 'col-sinhgad',
    mainText: 'Sinhgad College of Engineering (Vadgaon)',
    secondaryText: 'Vadgaon Budruk, Sinhagad Road, Pune',
    lat: 18.4677,
    lng: 73.8364,
    aliases: ['scoe vadgaon', 'sinhgad campus'],
    category: 'college',
  },
  {
    id: 'col-ait',
    mainText: 'Army Institute of Technology (AIT)',
    secondaryText: 'Dighi Hills, Alandi Road, Pune',
    lat: 18.6069,
    lng: 73.8751,
    aliases: ['ait dighi', 'ait pune'],
    category: 'college',
  },
  {
    id: 'col-iiser',
    mainText: 'IISER Pune',
    secondaryText: 'Dr. Homi Bhabha Road, Pashan, Pune',
    lat: 18.5453,
    lng: 73.8077,
    aliases: ['ncl pashan', 'iiser'],
    category: 'college',
  },

  // Major Hospitals
  {
    id: 'hosp-ruby-hall',
    mainText: 'Ruby Hall Clinic',
    secondaryText: 'Sassoon Road, Near Pune Station, Pune',
    lat: 18.5335,
    lng: 73.8772,
    aliases: ['ruby hospital', 'ruby hall clinic'],
    category: 'hospital',
  },
  {
    id: 'hosp-jehangir',
    mainText: 'Jehangir Hospital',
    secondaryText: 'Sassoon Road, Sangamvadi, Pune',
    lat: 18.5301,
    lng: 73.8763,
    aliases: ['jahangir hospital'],
    category: 'hospital',
  },
  {
    id: 'hosp-deenanath',
    mainText: 'Deenanath Mangeshkar Hospital',
    secondaryText: 'Erandwane, Karve Road, Pune',
    lat: 18.5023,
    lng: 73.8325,
    aliases: ['dmh erandwane', 'dinanath hospital'],
    category: 'hospital',
  },
  {
    id: 'hosp-sahyadri-deccan',
    mainText: 'Sahyadri Super Speciality Hospital (Deccan)',
    secondaryText: 'Karve Road, Deccan Gymkhana, Pune',
    lat: 18.5142,
    lng: 73.8369,
    aliases: ['sahyadri hospital deccan'],
    category: 'hospital',
  },
  {
    id: 'hosp-jupiter',
    mainText: 'Jupiter Hospital',
    secondaryText: 'Baner Road, Near Prathamesh Park, Pune',
    lat: 18.5642,
    lng: 73.7768,
    aliases: ['jupiter baner'],
    category: 'hospital',
  },
  {
    id: 'hosp-manipal-baner',
    mainText: 'Manipal Hospital Baner',
    secondaryText: 'Mumbai-Bangalore Highway, Baner, Pune',
    lat: 18.5594,
    lng: 73.7745,
    aliases: ['manipal baner'],
    category: 'hospital',
  },
  {
    id: 'hosp-manipal-kharadi',
    mainText: 'Manipal Hospital Kharadi',
    secondaryText: 'Kharadi Bypass, Pune',
    lat: 18.5528,
    lng: 73.9378,
    aliases: ['columbia asia kharadi', 'manipal kharadi'],
    category: 'hospital',
  },
  {
    id: 'hosp-sassoon',
    mainText: 'Sassoon General Hospital',
    secondaryText: 'Station Road, Agarkar Nagar, Pune',
    lat: 18.5262,
    lng: 73.8712,
    aliases: ['bj medical', 'sason hospital'],
    category: 'hospital',
  },
  {
    id: 'hosp-kem',
    mainText: 'KEM Hospital Pune',
    secondaryText: 'Rasta Peth, Pune',
    lat: 18.5204,
    lng: 73.8669,
    aliases: ['kem rasta peth'],
    category: 'hospital',
  },
  {
    id: 'hosp-sancheti',
    mainText: 'Sancheti Hospital',
    secondaryText: 'Shivajinagar, Pune',
    lat: 18.5302,
    lng: 73.8529,
    aliases: ['sancheti ortho'],
    category: 'hospital',
  },
  {
    id: 'hosp-noble',
    mainText: 'Noble Hospital',
    secondaryText: 'Magarpatta Road, Hadapsar, Pune',
    lat: 18.5055,
    lng: 73.9277,
    aliases: ['noble hadapsar'],
    category: 'hospital',
  },
  {
    id: 'hosp-aditya-birla',
    mainText: 'Aditya Birla Memorial Hospital',
    secondaryText: 'Thergaon, Chinchwad, Pimpri-Chinchwad',
    lat: 18.6152,
    lng: 73.7745,
    aliases: ['birla hospital chinchwad', 'abmh'],
    category: 'hospital',
  },

  // Transport Hubs & Major Landmarks
  {
    id: 'hub-pune-junction',
    mainText: 'Pune Railway Station (Pune Junction)',
    secondaryText: 'Agarkar Nagar, Camp, Pune',
    lat: 18.5289,
    lng: 73.8744,
    aliases: ['pune station', 'pune jn', 'railway station'],
    category: 'hub',
  },
  {
    id: 'hub-pune-airport',
    mainText: 'Pune International Airport (PNQ)',
    secondaryText: 'Lohegaon, Viman Nagar, Pune',
    lat: 18.5822,
    lng: 73.9197,
    aliases: ['airport', 'lohegaon airport', 'pnq'],
    category: 'hub',
  },
  {
    id: 'hub-swargate-st',
    mainText: 'Swargate Bus Stand & Metro Hub',
    secondaryText: 'Swargate, Pune',
    lat: 18.5018,
    lng: 73.8636,
    aliases: ['swargate st stand', 'swargate depot'],
    category: 'hub',
  },
  {
    id: 'hub-wakdewadi',
    mainText: 'Wakdewadi New Shivajinagar ST Bus Stand',
    secondaryText: 'Old Mumbai-Pune Highway, Shivajinagar, Pune',
    lat: 18.5403,
    lng: 73.8528,
    aliases: ['shivajinagar bus stand', 'wakdewadi bus stand', 'msrtc shivajinagar'],
    category: 'hub',
  },
  {
    id: 'hub-shivajinagar-rly',
    mainText: 'Shivajinagar Railway Station',
    secondaryText: 'Shivajinagar, Pune',
    lat: 18.5322,
    lng: 73.8515,
    aliases: ['shivajinagar train'],
    category: 'hub',
  },
  {
    id: 'hub-hadapsar-rly',
    mainText: 'Hadapsar Railway Terminal',
    secondaryText: 'Hadapsar, Pune',
    lat: 18.5162,
    lng: 73.9412,
    aliases: ['hadapsar station'],
    category: 'hub',
  },
  {
    id: 'hub-pimpri-rly',
    mainText: 'Pimpri Railway Station',
    secondaryText: 'Pimpri, Pimpri-Chinchwad',
    lat: 18.6256,
    lng: 73.8065,
    aliases: ['pimpri station'],
    category: 'hub',
  },
  {
    id: 'hub-chinchwad-rly',
    mainText: 'Chinchwad Railway Station',
    secondaryText: 'Chinchwad, Pimpri-Chinchwad',
    lat: 18.6366,
    lng: 73.7927,
    aliases: ['chinchwad station'],
    category: 'hub',
  },
  {
    id: 'hub-akurdi-rly',
    mainText: 'Akurdi Railway Station',
    secondaryText: 'Akurdi, Pimpri-Chinchwad',
    lat: 18.6494,
    lng: 73.7655,
    aliases: ['akurdi station'],
    category: 'hub',
  },
  {
    id: 'hub-katraj-depot',
    mainText: 'Katraj PMPML Bus Stand & Rajiv Gandhi Zoo',
    secondaryText: 'Katraj, Satara Road, Pune',
    lat: 18.4529,
    lng: 73.8588,
    aliases: ['katraj zoo', 'katraj chowk', 'katraj bus depot'],
    category: 'hub',
  },
  {
    id: 'hub-nigdi',
    mainText: 'Nigdi Bhakti Shakti Chowk',
    secondaryText: 'Nigdi, Pimpri-Chinchwad',
    lat: 18.6651,
    lng: 73.7662,
    aliases: ['bhakti shakti', 'nigdi bus stand'],
    category: 'hub',
  },

  // Cultural, Heritage & Recreation Landmarks
  {
    id: 'lm-shaniwar-wada',
    mainText: 'Shaniwar Wada',
    secondaryText: 'Shaniwar Peth, Central Pune',
    lat: 18.5195,
    lng: 73.8553,
    aliases: ['shaniwarwada', 'shanivar wada'],
    category: 'landmark',
  },
  {
    id: 'lm-dagdusheth',
    mainText: 'Shreemant Dagdusheth Halwai Ganpati Temple',
    secondaryText: 'Budhwar Peth, Laxmi Road, Pune',
    lat: 18.5164,
    lng: 73.8561,
    aliases: ['dagdusheth ganpati', 'dagdu sheth', 'ganpati mandir'],
    category: 'landmark',
  },
  {
    id: 'lm-aga-khan',
    mainText: 'Aga Khan Palace',
    secondaryText: 'Nagar Road, Yerwada, Pune',
    lat: 18.5525,
    lng: 73.9015,
    aliases: ['agakhan palace'],
    category: 'landmark',
  },
  {
    id: 'lm-parvati',
    mainText: 'Parvati Hill & Temple',
    secondaryText: 'Parvati Paytha, Swargate, Pune',
    lat: 18.4962,
    lng: 73.8466,
    aliases: ['parvati tekdi', 'parvati mandir'],
    category: 'landmark',
  },
  {
    id: 'lm-tulshibaug',
    mainText: 'Tulshibaug & Laxmi Road Market',
    secondaryText: 'Budhwar Peth, Pune',
    lat: 18.5141,
    lng: 73.8548,
    aliases: ['tulshi baug', 'laxmi road'],
    category: 'landmark',
  },
  {
    id: 'lm-fc-road',
    mainText: 'FC Road (Fergusson College Road)',
    secondaryText: 'Deccan Gymkhana, Shivajinagar, Pune',
    lat: 18.5227,
    lng: 73.8414,
    aliases: ['goodluck cafe', 'vaishali', 'jm road'],
    category: 'landmark',
  },
  {
    id: 'lm-mg-road',
    mainText: 'MG Road (Camp Shopping Street)',
    secondaryText: 'Camp, Pune',
    lat: 18.5167,
    lng: 73.8789,
    aliases: ['camp mg road', 'east street'],
    category: 'landmark',
  },
  {
    id: 'lm-balewadi-stadium',
    mainText: 'Shree Shiv Chhatrapati Sports Complex (Balewadi Stadium)',
    secondaryText: 'Mahalunge - Balewadi, Pune',
    lat: 18.5733,
    lng: 73.7623,
    aliases: ['balewadi stadium', 'mahalunge stadium'],
    category: 'landmark',
  },
  {
    id: 'lm-saras-baug',
    mainText: 'Saras Baug Ganpati',
    secondaryText: 'Swargate, Tilak Road, Pune',
    lat: 18.5011,
    lng: 73.8533,
    aliases: ['sarasbaug'],
    category: 'landmark',
  },
  {
    id: 'lm-mca-stadium',
    mainText: 'MCA Cricket Stadium Gahunje',
    secondaryText: 'Gahunje, Mumbai-Pune Expressway, Pune',
    lat: 18.6745,
    lng: 73.7065,
    aliases: ['gahunje stadium', 'pune cricket stadium'],
    category: 'landmark',
  },
  {
    id: 'lm-osho',
    mainText: 'Osho International Meditation Resort',
    secondaryText: 'Lane 1, Koregaon Park, Pune',
    lat: 18.5364,
    lng: 73.8878,
    aliases: ['osho ashram', 'kp lane 1'],
    category: 'landmark',
  },
  {
    id: 'lm-iskcon-nvcc',
    mainText: 'ISKCON NVCC Temple',
    secondaryText: 'Katraj - Kondhwa Bypass, Pune',
    lat: 18.4455,
    lng: 73.8811,
    aliases: ['iskcon katraj', 'iskcon kondhwa'],
    category: 'landmark',
  },

  // Major Pune & PCMC Metro Stations
  {
    id: 'st-district-court',
    mainText: 'District Court Metro Interchange (Civil Court)',
    secondaryText: 'Shivajinagar — Blue, Purple & Pink Lines',
    lat: 18.5293,
    lng: 73.8529,
    aliases: ['civil court', 'district court metro', 'interchange'],
    category: 'metro',
  },
  {
    id: 'st-vanaz',
    mainText: 'Vanaz Metro Station',
    secondaryText: 'Paud Road, Kothrud — Aqua/Blue Line',
    lat: 18.5108,
    lng: 73.8054,
    aliases: ['vanaz metro', 'kothrud metro'],
    category: 'metro',
  },
  {
    id: 'st-anand-nagar',
    mainText: 'Anand Nagar Metro Station',
    secondaryText: 'Paud Road, Kothrud — Aqua/Blue Line',
    lat: 18.5092,
    lng: 73.8165,
    aliases: ['anandnagar metro'],
    category: 'metro',
  },
  {
    id: 'st-ideal-colony',
    mainText: 'Ideal Colony Metro Station',
    secondaryText: 'Paud Road, Kothrud — Aqua/Blue Line',
    lat: 18.5094,
    lng: 73.8242,
    aliases: ['ideal colony'],
    category: 'metro',
  },
  {
    id: 'st-nal-stop',
    mainText: 'Nal Stop Metro Station',
    secondaryText: 'Karve Road, Erandwane — Aqua/Blue Line',
    lat: 18.5097,
    lng: 73.8318,
    aliases: ['nalstop', 'karve road metro'],
    category: 'metro',
  },
  {
    id: 'st-garware',
    mainText: 'Garware College Metro Station',
    secondaryText: 'Karve Road, Deccan — Aqua/Blue Line',
    lat: 18.5131,
    lng: 73.8384,
    aliases: ['garware metro'],
    category: 'metro',
  },
  {
    id: 'st-deccan',
    mainText: 'Deccan Gymkhana Metro Station',
    secondaryText: 'JM Road / Pulachi Wadi — Aqua/Blue Line',
    lat: 18.5162,
    lng: 73.8442,
    aliases: ['deccan metro', 'goodluck chowk'],
    category: 'metro',
  },
  {
    id: 'st-chhatrapati-sambhaji',
    mainText: 'Chhatrapati Sambhaji Udyan Metro Station',
    secondaryText: 'JM Road, Shivajinagar — Aqua/Blue Line',
    lat: 18.5221,
    lng: 73.8482,
    aliases: ['sambhaji udyan', 'balgandharva'],
    category: 'metro',
  },
  {
    id: 'st-pmc',
    mainText: 'PMC Metro Station',
    secondaryText: 'Shivajinagar / PMC Building — Aqua/Blue Line',
    lat: 18.5248,
    lng: 73.8548,
    aliases: ['pmc bhavan', 'manapa'],
    category: 'metro',
  },
  {
    id: 'st-ruby-hall-metro',
    mainText: 'Ruby Hall Clinic Metro Station',
    secondaryText: 'Bund Garden Road — Aqua/Blue Line',
    lat: 18.5327,
    lng: 73.8794,
    aliases: ['ruby metro'],
    category: 'metro',
  },
  {
    id: 'st-bund-garden',
    mainText: 'Bund Garden Metro Station',
    secondaryText: 'Bund Garden — Aqua/Blue Line',
    lat: 18.5396,
    lng: 73.8842,
    aliases: ['bundgarden'],
    category: 'metro',
  },
  {
    id: 'st-yerwada',
    mainText: 'Yerwada Metro Station',
    secondaryText: 'Nagar Road, Yerwada — Aqua/Blue Line',
    lat: 18.5458,
    lng: 73.8895,
    aliases: ['yerawada metro'],
    category: 'metro',
  },
  {
    id: 'st-kalyani-nagar',
    mainText: 'Kalyani Nagar Metro Station',
    secondaryText: 'Kalyani Nagar — Aqua/Blue Line',
    lat: 18.5504,
    lng: 73.9022,
    aliases: ['kalyaninagar metro'],
    category: 'metro',
  },
  {
    id: 'st-ramwadi',
    mainText: 'Ramwadi Metro Station',
    secondaryText: 'Nagar Road, Viman Nagar — Aqua/Blue Line',
    lat: 18.5567,
    lng: 73.9142,
    aliases: ['ramwadi metro', 'viman nagar metro'],
    category: 'metro',
  },
  {
    id: 'st-pcmc',
    mainText: 'PCMC Metro Station',
    secondaryText: 'Pimpri-Chinchwad — Purple Line',
    lat: 18.6289,
    lng: 73.8054,
    aliases: ['pcmc bhavan', 'pimpri metro'],
    category: 'metro',
  },
  {
    id: 'st-sant-tukaram',
    mainText: 'Sant Tukaram Nagar Metro Station',
    secondaryText: 'Pimpri — Purple Line',
    lat: 18.6184,
    lng: 73.8169,
    aliases: ['vallabhnagar st stand', 'sant tukaram nagar'],
    category: 'metro',
  },
  {
    id: 'st-bhosari',
    mainText: 'Bhosari (Nashik Phata) Metro Station',
    secondaryText: 'Nashik Phata, Kasarwadi — Purple Line',
    lat: 18.6095,
    lng: 73.8226,
    aliases: ['nashik phata', 'bhosari metro'],
    category: 'metro',
  },
  {
    id: 'st-kasarwadi',
    mainText: 'Kasarwadi Metro Station',
    secondaryText: 'Kasarwadi, Old Pune-Mumbai Hwy — Purple Line',
    lat: 18.5985,
    lng: 73.8256,
    aliases: ['kasarwadi'],
    category: 'metro',
  },
  {
    id: 'st-phugewadi',
    mainText: 'Phugewadi Metro Station',
    secondaryText: 'Phugewadi, Dapodi — Purple Line',
    lat: 18.5877,
    lng: 73.8286,
    aliases: ['fugewadi'],
    category: 'metro',
  },
  {
    id: 'st-dapodi',
    mainText: 'Dapodi Metro Station',
    secondaryText: 'Dapodi — Purple Line',
    lat: 18.5795,
    lng: 73.8331,
    aliases: ['dapodi'],
    category: 'metro',
  },
  {
    id: 'st-bopodi',
    mainText: 'Bopodi Metro Station',
    secondaryText: 'Bopodi, Khadki — Purple Line',
    lat: 18.5679,
    lng: 73.8384,
    aliases: ['bopodi'],
    category: 'metro',
  },
  {
    id: 'st-khadki',
    mainText: 'Khadki Metro Station',
    secondaryText: 'Khadki — Purple Line',
    lat: 18.5594,
    lng: 73.8442,
    aliases: ['kirkee'],
    category: 'metro',
  },
  {
    id: 'st-mandai',
    mainText: 'Mandai Metro Station',
    secondaryText: 'Shukrawar Peth, Mahatma Phule Mandai — Purple Line',
    lat: 18.5113,
    lng: 73.8569,
    aliases: ['mandai market', 'shukrawar peth'],
    category: 'metro',
  },
  {
    id: 'st-kasba-peth',
    mainText: 'Kasba Peth (Budhwar Peth) Metro Station',
    secondaryText: 'Kasba Peth, Central Pune — Purple Line',
    lat: 18.5214,
    lng: 73.8588,
    aliases: ['budhwar peth metro', 'kasba peth'],
    category: 'metro',
  },
  {
    id: 'st-wakad-chowk',
    mainText: 'Wakad Chowk Metro Station',
    secondaryText: 'Wakad, Mumbai-Bangalore Hwy — Pink Line 3',
    lat: 18.5988,
    lng: 73.7606,
    aliases: ['wakad metro', 'wakad bridge'],
    category: 'metro',
  },
  {
    id: 'st-balewadi-phata',
    mainText: 'Balewadi Phata Metro Station',
    secondaryText: 'Baner - Balewadi — Pink Line 3',
    lat: 18.5718,
    lng: 73.7782,
    aliases: ['balewadi phata', 'baner phata'],
    category: 'metro',
  },
  {
    id: 'st-baner',
    mainText: 'Baner Metro Station',
    secondaryText: 'Baner Road — Pink Line 3',
    lat: 18.5592,
    lng: 73.7885,
    aliases: ['baner road metro'],
    category: 'metro',
  },
  {
    id: 'st-aundh',
    mainText: 'Aundh (Sakal Nagar) Metro Station',
    secondaryText: 'Baner - Aundh Road — Pink Line 3',
    lat: 18.5553,
    lng: 73.8126,
    aliases: ['sakal nagar', 'aundh metro'],
    category: 'metro',
  },

  // Major Pune & PCMC Neighborhoods / Suburbs
  { id: 'area-baner', mainText: 'Baner', secondaryText: 'West Pune, Maharashtra', lat: 18.559, lng: 73.7868, aliases: ['baner road', 'baner gaon'], category: 'area' },
  { id: 'area-balewadi', mainText: 'Balewadi', secondaryText: 'West Pune, Maharashtra', lat: 18.576, lng: 73.7798, category: 'area' },
  { id: 'area-wakad', mainText: 'Wakad', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.5987, lng: 73.7646, aliases: ['datta mandir wakad', 'bhumkar chowk'], category: 'area' },
  { id: 'area-aundh', mainText: 'Aundh', secondaryText: 'Northwest Pune, Maharashtra', lat: 18.558, lng: 73.8075, aliases: ['parihar chowk', 'breman chowk'], category: 'area' },
  { id: 'area-kothrud', mainText: 'Kothrud', secondaryText: 'West Pune, Maharashtra', lat: 18.5074, lng: 73.8077, aliases: ['karve statue', 'paud road', 'kothrud depot'], category: 'area' },
  { id: 'area-karvenagar', mainText: 'Karvenagar', secondaryText: 'West Pune, Maharashtra', lat: 18.4912, lng: 73.8162, aliases: ['karve nagar', 'hingne'], category: 'area' },
  { id: 'area-warje', mainText: 'Warje Malwadi', secondaryText: 'Mumbai-Bangalore Highway, Pune', lat: 18.4865, lng: 73.7968, aliases: ['warje bridge', 'mai mangeshkar'], category: 'area' },
  { id: 'area-bavdhan', mainText: 'Bavdhan', secondaryText: 'Chandni Chowk, West Pune', lat: 18.5135, lng: 73.7798, aliases: ['chandni chowk'], category: 'area' },
  { id: 'area-pashan', mainText: 'Pashan & Sus Road', secondaryText: 'West Pune, Maharashtra', lat: 18.5415, lng: 73.7925, aliases: ['sus gaon', 'baner pashan link'], category: 'area' },
  { id: 'area-viman-nagar', mainText: 'Viman Nagar', secondaryText: 'East Pune, Airport Road', lat: 18.5679, lng: 73.9143, aliases: ['vimannagar', 'datta mandir chowk'], category: 'area' },
  { id: 'area-kharadi', mainText: 'Kharadi', secondaryText: 'East Pune, Nagar Road', lat: 18.5515, lng: 73.9348, aliases: ['kharadi bypass'], category: 'area' },
  { id: 'area-wagholi', mainText: 'Wagholi', secondaryText: 'Nagar Road, East Pune', lat: 18.5808, lng: 73.9787, aliases: ['kesnand', 'bakori'], category: 'area' },
  { id: 'area-hadapsar', mainText: 'Hadapsar', secondaryText: 'East Pune, Solapur Road', lat: 18.5089, lng: 73.9259, aliases: ['gadital', 'hadapsar bus stand'], category: 'area' },
  { id: 'area-koregaon-park', mainText: 'Koregaon Park (KP)', secondaryText: 'Central-East Pune', lat: 18.5362, lng: 73.894, aliases: ['kp', 'north main road'], category: 'area' },
  { id: 'area-kalyani-nagar', mainText: 'Kalyani Nagar', secondaryText: 'East Pune', lat: 18.5463, lng: 73.9033, category: 'area' },
  { id: 'area-camp', mainText: 'Pune Camp (Cantonment)', secondaryText: 'Central Pune', lat: 18.5126, lng: 73.8803, aliases: ['pulgate', 'golibar maidan'], category: 'area' },
  { id: 'area-shivajinagar', mainText: 'Shivajinagar', secondaryText: 'Central Pune', lat: 18.5308, lng: 73.8475, aliases: ['jm road', 'model colony'], category: 'area' },
  { id: 'area-deccan', mainText: 'Deccan Gymkhana', secondaryText: 'Central Pune', lat: 18.5158, lng: 73.8415, aliases: ['prabhat road', 'bhandarkar road'], category: 'area' },
  { id: 'area-sadashiv-peth', mainText: 'Sadashiv Peth', secondaryText: 'Old Pune City', lat: 18.5108, lng: 73.8482, aliases: ['perugate', 'alaka talkies', 'kumthekar road'], category: 'area' },
  { id: 'area-kothrud-bus', mainText: 'Kothrud Bus Stand & Vanaz Corner', secondaryText: 'Paud Road, Pune', lat: 18.5062, lng: 73.7995, category: 'area' },
  { id: 'area-sinhagad-road', mainText: 'Sinhagad Road (Manik Baug / Anand Nagar)', secondaryText: 'South-West Pune', lat: 18.4748, lng: 73.8235, aliases: ['vadgaon bk', 'dhayari', 'hingne khurd'], category: 'area' },
  { id: 'area-bibwewadi', mainText: 'Bibwewadi', secondaryText: 'South Pune', lat: 18.4718, lng: 73.8648, aliases: ['market yard', 'gangadham'], category: 'area' },
  { id: 'area-kondhwa', mainText: 'Kondhwa & NIBM Road', secondaryText: 'South-East Pune', lat: 18.4695, lng: 73.889, aliases: ['undri', 'salunke vihar', 'wanowrie'], category: 'area' },
  { id: 'area-katraj', mainText: 'Katraj', secondaryText: 'South Pune, Satara Road', lat: 18.4529, lng: 73.855, aliases: ['ambegaon', 'balajinagar'], category: 'area' },
  { id: 'area-dhankawadi', mainText: 'Dhankawadi', secondaryText: 'Satara Road, South Pune', lat: 18.4646, lng: 73.8543, category: 'area' },
  { id: 'area-pimple-saudagar', mainText: 'Pimple Saudagar', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.5985, lng: 73.7977, aliases: ['kunal icon', 'kokane chowk', 'shivar garden'], category: 'area' },
  { id: 'area-pimple-nilakh', mainText: 'Pimple Nilakh & Vishal Nagar', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.5835, lng: 73.7862, aliases: ['vishal nagar', 'rakshak chowk'], category: 'area' },
  { id: 'area-sangvi', mainText: 'New Sangvi & Old Sangvi', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.5818, lng: 73.8172, aliases: ['sangvi phata', 'krishna chowk'], category: 'area' },
  { id: 'area-pimpri', mainText: 'Pimpri Market & Main Chowk', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.6215, lng: 73.8032, aliases: ['shagun chowk', 'pimpri camp'], category: 'area' },
  { id: 'area-chinchwad', mainText: 'Chinchwad', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.6298, lng: 73.7997, aliases: ['chaphekar chowk', 'kalewadi'], category: 'area' },
  { id: 'area-ravet', mainText: 'Ravet & Kiwale', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.6512, lng: 73.7445, aliases: ['sb patil', 'mukkai chowk', 'kiwale'], category: 'area' },
  { id: 'area-punawale', mainText: 'Punawale & Tathawade', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.6248, lng: 73.7435, aliases: ['tathawade', 'jspm tathawade'], category: 'area' },
  { id: 'area-moshi', mainText: 'Moshi & Spine Road', secondaryText: 'Pimpri-Chinchwad, Pune', lat: 18.6788, lng: 73.8492, aliases: ['spine road', 'bhosari midc'], category: 'area' },
  { id: 'area-chakan', mainText: 'Chakan MIDC', secondaryText: 'Pune District, Maharashtra', lat: 18.7606, lng: 73.8636, category: 'area' },
  { id: 'area-lohegaon', mainText: 'Lohegaon & Dhanori', secondaryText: 'North-East Pune', lat: 18.5993, lng: 73.9242, aliases: ['dhanori', 'porwal road', 'vishrantwadi'], category: 'area' },
  { id: 'area-tingre-nagar', mainText: 'Tingre Nagar & Vishrantwadi', secondaryText: 'North-East Pune', lat: 18.5797, lng: 73.8902, aliases: ['vishrantwadi'], category: 'area' },
  { id: 'area-chandan-nagar', mainText: 'Chandan Nagar & Wadgaon Sheri', secondaryText: 'Nagar Road, East Pune', lat: 18.5542, lng: 73.9288, aliases: ['wadgaon sheri', 'vadgaon sheri'], category: 'area' },
  { id: 'area-mundhwa', mainText: 'Mundhwa & Keshav Nagar', secondaryText: 'East Pune', lat: 18.5326, lng: 73.9308, aliases: ['keshav nagar', 'manjri'], category: 'area' },
  { id: 'area-undri', mainText: 'Undri & Pisoli', secondaryText: 'South-East Pune', lat: 18.4562, lng: 73.9128, aliases: ['pisoli', 'mohammed wadi'], category: 'area' },
  { id: 'area-narhe', mainText: 'Narhe & Ambegaon', secondaryText: 'South-West Pune', lat: 18.4495, lng: 73.8245, aliases: ['ambegaon bk'], category: 'area' },
];

function normalizeSearchToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Lightweight phonetic folding for Indian English / Marathi-transliterated Pune place searches.
 * Maps ph->f, ee/ea/ei/ie->i, oo/ou->u, oe->e, w->v, c->k (soft), double letters collapsed.
 * Example: "phe" -> "fe", "phoenix" -> "feniks" (exact prefix match!)
 */
function phoneticFold(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/oe/g, 'e')
    .replace(/ae/g, 'e')
    .replace(/ee|ea|ei|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/w/g, 'v')
    .replace(/ck|q/g, 'k')
    .replace(/(.)\1+/g, '$1');
}

/** Fast bounded Levenshtein distance (returns <= 2 or 3 for >2). */
function editDistanceMax2(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > 2) return 3;
  }
  return dp[n];
}

function scoreField(qNorm: string, qTokens: string[], qPhoneticTokens: string[], text: string): number {
  const norm = normalizeSearchToken(text);
  if (!norm) return 0;

  if (norm === qNorm) return 120;
  if (norm.startsWith(qNorm)) return 105;

  const words = norm.split(' ');
  // Word-prefix match for single or multi-word query
  if (words.some((w) => w.startsWith(qNorm))) return 92;
  if (norm.includes(qNorm)) return 78;

  // Phonetic prefix match on full query or each token (e.g. "phe" -> "fe" matches "phoenix" -> "feniks"!)
  const phoneticWords = words.map(phoneticFold);
  let totalTokenScore = 0;
  for (let i = 0; i < qTokens.length; i += 1) {
    const qt = qTokens[i];
    const qp = qPhoneticTokens[i];
    let bestWordScore = 0;

    for (let j = 0; j < words.length; j += 1) {
      const w = words[j];
      const pw = phoneticWords[j];

      if (w.startsWith(qt)) {
        bestWordScore = Math.max(bestWordScore, 88);
      } else if (qp.length >= 2 && pw.startsWith(qp)) {
        bestWordScore = Math.max(bestWordScore, 82);
      } else if (qt.length >= 3 && w.length >= qt.length) {
        // Edit-distance 1 against same-length prefix of candidate word ("phe" vs "pho" -> dist 1!)
        const prefix = w.slice(0, qt.length);
        const d = editDistanceMax2(qt, prefix);
        if (d === 1) {
          bestWordScore = Math.max(bestWordScore, 70);
        } else if (d === 2 && qt.length >= 5) {
          bestWordScore = Math.max(bestWordScore, 52);
        }
      } else if (w.includes(qt) && qt.length >= 3) {
        bestWordScore = Math.max(bestWordScore, 60);
      }
    }

    if (bestWordScore === 0) {
      return 0;
    }
    totalTokenScore += bestWordScore;
  }

  return Math.round(totalTokenScore / Math.max(1, qTokens.length));
}

export function searchLocalPunePlaces(query: string, limit = 7): LocalPlaceMatch[] {
  const qNorm = normalizeSearchToken(query);
  if (qNorm.length < 2) return [];

  const qTokens = qNorm.split(' ').filter(Boolean);
  const qPhoneticTokens = qTokens.map(phoneticFold);

  const scored: Array<{ place: LocalPunePlace; score: number }> = [];

  for (const place of PUNE_PLACES_GAZETTEER) {
    let best = scoreField(qNorm, qTokens, qPhoneticTokens, place.mainText);
    const secScore = Math.round(scoreField(qNorm, qTokens, qPhoneticTokens, place.secondaryText) * 0.78);
    if (secScore > best) best = secScore;

    if (place.aliases) {
      for (const alias of place.aliases) {
        const aScore = Math.round(scoreField(qNorm, qTokens, qPhoneticTokens, alias) * 0.96);
        if (aScore > best) best = aScore;
      }
    }

    // Combined main + secondary match for multi-word queries like "phoenix wakad" or "manipal baner"
    if (qTokens.length > 1) {
      const combinedScore = scoreField(
        qNorm,
        qTokens,
        qPhoneticTokens,
        `${place.mainText} ${place.secondaryText}`
      );
      if (combinedScore > best) best = combinedScore;
    }

    if (best >= 50) {
      // Small boost for major landmarks/malls/metros so top commuter targets bubble first
      const categoryBoost =
        place.category === 'mall' || place.category === 'metro' || place.category === 'hub'
          ? 3
          : place.category === 'it' || place.category === 'college' || place.category === 'hospital'
            ? 2
            : 0;
      scored.push({ place, score: best + categoryBoost });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.place.mainText.localeCompare(b.place.mainText));

  return scored.slice(0, limit).map(({ place }) => ({
    placeId: `local-pune:${place.id}`,
    mainText: place.mainText,
    secondaryText: place.secondaryText,
    fullText: `${place.mainText}, ${place.secondaryText}`,
    lat: place.lat,
    lng: place.lng,
    source: 'local-pune',
  }));
}
