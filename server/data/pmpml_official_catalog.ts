/**
 * Verified official Pune PMPML route timetable catalog sourced from
 * pmpml.org, official PMPML GTFS, and buskosh.app/pmpml-bus-timetable.
 *
 * Used strictly for validating real PMPML bus numbers, distinguishing
 * Regular vs. Ring vs. Metro Shuttle vs. Ratrani services, and enriching
 * live GPS vehicles with verified endpoints, operating hours, and frequencies.
 */

export type PmpmlServiceCategory = 'REGULAR' | 'RING' | 'METRO_SHUTTLE' | 'RATRANI';

export interface OfficialPmpmlRouteMeta {
  routeNumber: string;
  from: string;
  to: string;
  firstBus: string;
  lastBus: string;
  frequencyText: string;
  stopCount: number;
  serviceCategory: PmpmlServiceCategory;
  isMetroFeeder: boolean;
}

type RawCatalogTuple = readonly [
  bus: string,
  fromTo: string,
  firstBus: string,
  lastBus: string,
  frequencyText: string,
  stopCount: number,
];

const RAW_OFFICIAL_PMPML_CATALOG: readonly RawCatalogTuple[] = [
  ['2', 'Shivaji Nagar → Swargate', '12:00 AM', '2:44 PM', 'every 40 min', 11],
  ['2A', 'Shivaji Nagar → Katraj', '6:00 AM', '2:45 PM', 'every 15 min', 23],
  ['4', 'Shivaji Nagar → Swargate', '6:00 AM', '2:35 PM', 'every 20 min', 13],
  ['5', 'Pune Station Moledina Stand → Swargate', '4:35 AM', '2:50 PM', 'every 4 min', 15],
  ['6', 'Pune Station Moledina Stand → Swargate', '6:20 AM', '12:50 PM', 'every 1 h 20 min', 16],
  ['11', 'Pimplegurav → Marketyard Depot', '5:05 AM', '3:20 PM', 'every 25 min', 42],
  ['11A', 'Kasarwadi Railway Station → Marketyard Depot', '6:30 AM', '10:50 AM', '2 trips a day', 48],
  ['11C', 'Pimplegurav → Katraj', '5:05 AM', '2:05 PM', 'every 1 h 25 min', 46],
  ['12', 'Shivaji Nagar → Upper Depot', '5:25 AM', '1:40 PM', 'every 2 h 10 min', 29],
  ['13', 'Shivaji Nagar → Upper Depot', '5:20 AM', '7:30 PM', 'every 15 min', 25],
  ['15', 'Dsk Vishwa → Bhekrai Nagar', '5:00 AM', '3:40 PM', 'every 20 min', 56],
  ['17', 'Narhegaon → Shivaji Nagar', '6:00 AM', '3:50 PM', 'every 20 min', 41],
  ['19', 'Swargate → Yewalewadi', '5:20 AM', '2:10 PM', 'every 20 min', 27],
  ['19A', 'Swargate → Yewalewadi', '6:00 AM', '2:00 PM', 'every 1 h 40 min', 26],
  ['21', 'Sangvi Vasantdada Putala → Swargate', '5:20 AM', '2:45 PM', 'every 20 min', 36],
  ['24', 'Maharashtra Housing Board Samta Nagar → Katraj', '5:15 AM', '3:10 PM', 'every 30 min', 46],
  ['24A', 'Lohegaon Haran Tale → Katraj', '3:00 AM', '9:15 PM', 'every 20 min', 54],
  ['26', 'Shivaji Nagar → Dhankawadi', '5:45 AM', '12:40 PM', 'every 2 h 10 min', 24],
  ['29', 'Alandi → Swargate', '5:30 AM', '10:50 PM', 'every 15 min', 50],
  ['30', 'Ghotawade Phata → Marketyard Depot', '4:45 AM', '3:10 PM', 'every 50 min', 66],
  ['34', 'Nigdi Pawale Chowk → Aundhgaon', '7:30 AM', '7:15 PM', 'every 30 min', 30],
  ['35', 'Mukai Chowk → Ma Na Pa Dengle Pul Nadikathi', '5:45 AM', '3:40 PM', 'every 10 min', 35],
  ['37', 'Wakdewadi Navin St Stand → Sahakar Nagar', '6:10 AM', '1:30 PM', 'every 1 h 35 min', 23],
  ['38', 'Na Ta Wadi → Dhankawadi', '5:50 AM', '4:10 PM', 'every 15 min', 23],
  ['39', 'Pune Station Jayprakash Stand → Dhankawadi', '7:00 AM', '1:40 PM', 'every 1 h 08 min', 27],
  ['41', 'Sangvi Vasantdada Putala → Upper Depot', '7:00 AM', '11:45 AM', '2 trips a day', 56],
  ['42', 'Nigdi Bhakti Shakti → Gujarwadi Pmt Bus Stand', '5:05 AM', '4:50 PM', 'every 10 min', 59],
  ['43', 'Nigdi Bhakti Shakti Stand → Katraj', '5:30 AM', '3:45 PM', 'every 10 min', 61],
  ['43A', 'Hinjawadi Maan Phase 3 → Katraj', '5:45 AM', '3:40 PM', 'every 20 min', 53],
  ['44', 'Akurdi Railway Station → Katraj', '6:00 AM', '2:35 PM', 'every 45 min', 60],
  ['47', 'Sanaswadi Nandoshi → Swargate', '5:40 AM', '12:15 PM', '3 trips a day', 40],
  ['50', 'Sinhgad → Shaniwarwada Stand', '6:10 AM', '3:00 PM', 'every 45 min', 60],
  ['51', 'Dsk Vishwa → Shivaji Nagar', '5:00 AM', '10:25 PM', 'every 30 min', 42],
  ['52', 'Khanapur → Swargate', '5:10 AM', '5:50 PM', 'every 30 min', 55],
  ['52A', 'Varasgaon Goradwadi → Swargate', '6:00 AM', '12:30 PM', 'every 2 h 00 min', 76],
  ['55', 'Shanipar Stand → Suncity', '6:05 AM', '2:30 PM', 'every 35 min', 24],
  ['57', 'Vadgaon Budruk Stand → Pune Station Jayprakash Stand', '6:10 AM', '2:20 PM', 'every 1 h 05 min', 37],
  ['58', 'Gokhale Nagar Police Line → Shanipar Stand', '5:30 AM', '2:00 PM', 'every 20 min', 17],
  ['59', 'Niljyoti Society → Shanipar Stand', '5:40 AM', '2:10 PM', 'every 20 min', 18],
  ['60', 'Ghule Nagar Vadgaon Budruk → Swargate', '7:15 AM', '12:20 PM', 'every 1 h 30 min', 25],
  ['61', 'Sarola → Balaji Nagar Corner Satara Road', '5:30 AM', '2:35 PM', 'every 45 min', 55],
  ['64', 'Nda 10 No. Gate → Bhekrai Nagar', '4:35 AM', '3:55 PM', 'every 15 min', 61],
  ['64M', 'Ganpati Matha → Hadapsar Gadital', '9:15 AM', '2:20 PM', '2 trips a day', 42],
  ['65A', 'Patas → Hadapsar Gadital Solapur Road', '4:50 AM', '5:10 PM', 'every 20 min', 99],
  ['66', 'Thakarwadi → Marketyard Depot', '6:35 AM', '1:20 PM', 'every 1 h 25 min', 65],
  ['67', 'Uruli Kanchan → Hadapsar Gadital Solapur Road', '5:00 AM', '2:40 PM', 'every 22 min', 41],
  ['67A', 'Uruli Kanchan → Swargate', '5:10 AM', '12:40 PM', 'every 45 min', 58],
  ['68', 'Upper Depot → Sutardara', '7:40 AM', '10:45 AM', '2 trips a day', 38],
  ['69', 'Ghotawadegaon → Marketyard Depot', '5:50 AM', '2:50 PM', 'every 1 h 50 min', 67],
  ['70', 'Mulshi Gaon → Marketyard Depot', '6:20 AM', '2:00 PM', 'every 2 h 05 min', 99],
  ['72', 'Nda 10 No. Gate → Sukhsagar Nagar', '6:00 AM', '10:25 PM', 'every 40 min', 54],
  ['73', 'Gada Modi Chowk Khamgaon → Hadapsar Gadital Solapur Road', '5:15 AM', '1:30 PM', '2 trips a day', 71],
  ['74', 'Paud Shashkiy Vishram Gruh → Chinchwadgaon', '6:25 AM', '11:45 AM', '2 trips a day', 71],
  ['77', 'Hinjawadi Maan Phase 3 → Ganpati Matha', '5:00 AM', '3:25 PM', 'every 1 h 40 min', 70],
  ['78', 'Nda 10 No. Gate → Marketyard Depot', '8:15 AM', '1:00 PM', '2 trips a day', 51],
  ['81', 'Pune Station Moledina Stand → Kumbare Park', '8:15 AM', '11:25 AM', '2 trips a day', 38],
  ['83', 'Alandi → Nda 10 No. Gate', '5:10 AM', '12:20 PM', '2 trips a day', 78],
  ['84', 'Mutha Gaon → Deccan Gymkhana', '5:30 AM', '1:30 PM', '3 trips a day', 82],
  ['84A', 'Sangrun → Deccan Gymkhana', '5:20 AM', '1:00 PM', '3 trips a day', 55],
  ['85', 'Khadewadi → Ma Na Pa Congress Bhavan', '6:05 AM', '6:50 PM', '4 trips a day', 49],
  ['86', 'Paud St Stand → Deccan Gymkhana', '5:40 AM', '12:40 PM', 'every 60 min', 59],
  ['87', 'Sutarwadi Depot → Deccan Gymkhana', '5:50 AM', '2:20 PM', 'every 45 min', 28],
  ['87A', 'Zilla Parishad School Chande → Deccan Gymkhana', '6:00 AM', '4:25 PM', 'every 20 min', 43],
  ['90', 'Gokhale Nagar Police Line → Katraj', '6:00 AM', '12:55 PM', 'every 30 min', 33],
  ['91', 'Isha Nagari → Ma Na Pa Congress Bhavan', '8:30 AM', '7:55 PM', 'every 1 h 50 min', 24],
  ['92', 'Venutai Chavan College → Kothrud Depot', '7:00 AM', '10:20 AM', '2 trips a day', 41],
  ['94', 'Pune Station Moledina Stand → Matalwadi Bhugaon', '6:00 AM', '2:25 PM', 'every 25 min', 41],
  ['95', 'Pvpit College Bawdhan → Deccan Gymkhana', '7:10 AM', '6:50 PM', 'every 1 h 40 min', 25],
  ['97', 'Sahakar Nagar → Ganpati Matha', '8:35 AM', '12:00 PM', '2 trips a day', 31],
  ['98', 'Kesnand Phata Wagholi → Ganpati Matha', '5:00 AM', '10:25 PM', 'every 10 min', 55],
  ['99', 'Kekan Gas → Kothrud Depot', '2:00 AM', '6:05 PM', 'every 15 min', 39],
  ['100', 'Hinjawadi Maan Phase 3 → Ma Na Pa Dengle Pul Nadikathi', '4:45 AM', '5:00 PM', 'every 15 min', 52],
  ['103', 'Kothrud Depot → Katraj', '5:35 AM', '6:05 PM', 'every 20 min', 35],
  ['104', 'Dsk Vishwa → Shivaji Nagar', '7:00 AM', '2:20 PM', 'every 35 min', 44],
  ['107', 'Pimplegurav → Ganpati Matha', '5:15 AM', '12:55 PM', '3 trips a day', 57],
  ['108', 'Pune Station Moledina Road → Sutardara', '7:40 AM', '12:30 PM', '3 trips a day', 29],
  ['111M', 'Ma Na Pa Congress Bhavan → Bhekrai Nagar', '5:40 AM', '10:10 AM', '2 trips a day', 35],
  ['113', 'Sangvi Vasantdada Putala → Vasant Talkies', '5:35 AM', '2:00 PM', 'every 1 h 40 min', 26],
  ['114', 'Bajirao Padale Chowk Mhalunge → Ma Na Pa Main Gate', '4:55 AM', '7:15 PM', 'every 10 min', 43],
  ['115', 'Hinjawadi Maan Phase 3 → Pune Station Moledina Stand', '4:30 AM', '3:45 PM', 'every 20 min', 54],
  ['117', 'Dhayareshwar Mandir → Swargate Natraj Stand', '12:10 AM', '11:20 PM', 'every 10 min', 33],
  ['118', 'Vadgaon Budruk Stand → Swargate Natraj Stand', '5:35 AM', '2:30 PM', 'every 35 min', 22],
  ['118A', 'Suncity → Swargate Natraj Stand', '7:00 AM', '6:45 PM', 'every 1 h 10 min', 20],
  ['119', 'Alandi → Ma Na Pa Daphale Garage', '5:30 AM', '4:20 PM', 'every 15 min', 44],
  ['119A', 'Charholigaon → Ma Na Pa Daphale Garage', '6:00 AM', '11:50 AM', '3 trips a day', 46],
  ['120', 'Endurance Systems Chakan Mahalunge → Bhosari Chakan Road', '5:35 AM', '2:40 PM', 'every 25 min', 43],
  ['121', 'Bhosari Terminal → Ma Na Pa Main Stand', '5:00 AM', '2:40 PM', 'every 10 min', 30],
  ['122', 'Chinchwadgaon → Ma Na Pa Main Stand', '5:35 AM', '12:40 PM', 'every 55 min', 34],
  ['123', 'Nigdi Bhakti Shakti → Ma Na Pa Main Stand', '5:30 AM', '7:10 PM', 'every 25 min', 36],
  ['124', 'Neilsoft Company Infosys Phase 3 → Aundhgaon', '6:05 AM', '1:05 PM', '3 trips a day', 50],
  ['126', 'Pimple Nilakh → Bopkhel', '6:10 AM', '2:25 PM', 'every 25 min', 48],
  ['130', 'Swargate → Narhegaon', '5:45 AM', '2:15 PM', 'every 20 min', 21],
  ['131', 'Golegaon Gram Panchayat → Ma Na Pa Dengle Pul Nadikhathi', '7:55 AM', '3:10 PM', '3 trips a day', 52],
  ['132', 'Shubham Society Nagar Road → Ma Na Pa Shramik Bhavan', '5:25 AM', '2:15 PM', 'every 32 min', 22],
  ['133', 'Anand Park Vadgaon Sheri Road → Ma Na Pa Shramik Bhavan', '5:25 AM', '2:50 PM', 'every 30 min', 25],
  ['133A', 'Columbia Hospital → Ma Na Pa Shramik Bhavan', '5:15 AM', '3:15 PM', 'every 20 min', 31],
  ['135', 'Ranjangaon Sandas → Ma Na Pa Shramik Bhavan', '6:45 AM', '11:45 AM', '2 trips a day', 106],
  ['136', 'Vadegaon → Kesnand Phata Wagholi', '7:20 AM', '3:30 PM', 'every 1 h 20 min', 17],
  ['137', 'Pargaon Salu Malu → Ma Na Pa Shramik Bhavan', '5:00 AM', '3:05 PM', 'every 1 h 30 min', 105],
  ['139', 'Nigdi Bhakti Shakti → Shewalewadi Depot', '4:35 AM', '3:00 PM', 'every 30 min', 60],
  ['139A', 'Nigdi Bhakti Shakti Stand → Bhekrai Nagar', '4:35 AM', '5:30 PM', 'every 30 min', 58],
  ['140', 'Pune Station Jayprakash Stand → Upper Depot', '5:15 AM', '4:10 PM', 'every 15 min', 29],
  ['140A', 'Pune Station Jayprakash Stand → Katraj Kondhwa Road', '8:50 AM', '1:00 PM', '2 trips a day', 31],
  ['141', 'Pune Station Jayprakash Stand → Kumar Pruthvi Kondhwa', '6:30 AM', '12:20 PM', 'every 1 h 35 min', 21],
  ['142', 'Ghotawade Phata → Pune Station Moledina Stand', '5:20 AM', '2:35 PM', 'every 1 h 40 min', 60],
  ['143', 'Pune Station Moledina Stand → Galinde Path', '5:30 AM', '2:40 PM', 'every 1 h 35 min', 36],
  ['144', 'Pune Station Moledina Stand → Nda 10 No. Gate', '6:00 AM', '3:35 PM', 'every 1 h 05 min', 46],
  ['144A', 'Pune Station Moledina Stand → Aditya Garden City', '6:10 AM', '12:50 PM', '3 trips a day', 38],
  ['145', 'Sutarwadi Depot → Pune Station Depot', '7:30 AM', '1:30 PM', '3 trips a day', 33],
  ['146', 'Gokhale Nagar Police Line → Pune Station Jayprakash Stand', '5:30 AM', '2:50 PM', 'every 25 min', 21],
  ['147', 'Nhavi Sandas → Ma Na Pa Shramik Bhavan', '6:45 AM', '11:00 AM', '2 trips a day', 71],
  ['148', 'Pimplegurav → Shewalewadi Depot', '5:05 AM', '3:50 PM', 'every 20 min', 54],
  ['148A', 'Bhosari Terminal → Bhekrai Nagar', '5:45 AM', '2:50 PM', 'every 35 min', 65],
  ['149', 'Nigdi Bhakti Shakti Stand → Hadapsar Gadital', '4:30 AM', '4:50 PM', 'every 10 min', 86],
  ['151', 'Alandi → Pune Station Moledina Stand', '5:00 AM', '9:55 PM', 'every 30 min', 42],
  ['152', 'Lohegaon → Ma Na Pa Daphale Garage', '5:00 AM', '4:05 PM', 'every 25 min', 38],
  ['153', 'Alandi → Kharadi Gaon', '6:00 AM', '1:20 PM', 'every 1 h 55 min', 54],
  ['154', 'Dimond Water Park → Pune Station Moledina Stand', '5:15 AM', '8:30 PM', 'every 30 min', 50],
  ['155', 'Dimond Water Park → Pune Station Moledina Stand', '5:00 AM', '7:10 PM', 'every 30 min', 50],
  ['157', 'Jspm Vidhyapith Wagholi → Ma Na Pa Shramik Bhavan', '6:50 AM', '2:20 PM', 'every 1 h 15 min', 38],
  ['158', 'Prime City Charholi → Ma Na Pa Dengle Pul Nadikathi', '5:00 AM', '9:25 PM', 'every 20 min', 36],
  ['158A', 'Dimond Water Park → Ma Na Pa Dengle Pul Nadikathi', '5:00 AM', '9:15 PM', 'every 2 h 20 min', 38],
  ['159', 'Talegaon Dhamdhere Bazar → Ma Na Pa Shramik Bhavan', '5:10 AM', '4:40 PM', 'every 15 min', 67],
  ['159B', 'Loni Dhamni → Ma Na Pa Shramik Bhavan', '5:45 AM', '10:25 PM', 'every 40 min', 100],
  ['160', 'Manjari Budruk → Shaniwarwada Stand', '5:35 AM', '3:05 PM', 'every 45 min', 41],
  ['161', 'Zilla Parishad Shala Karegaon → Kesnand Phata Wagholi', '5:05 AM', '10:15 PM', 'every 25 min', 59],
  ['162', 'Pabal Gaon → Ma Na Pa Shramik Bhavan', '6:05 AM', '11:45 AM', '3 trips a day', 93],
  ['163', 'Dhole Patil Collage → Pune Station Ambedkar Putala', '1:20 AM', '4:00 PM', 'every 20 min', 36],
  ['164', 'Nhavare → Ma Na Pa Shramik Bhavan', '5:30 AM', '12:00 PM', 'every 52 min', 103],
  ['165', 'Vadgaon Sheri → Ma Na Pa Dengle Pul Nadikhathi', '5:15 AM', '3:45 PM', 'every 20 min', 22],
  ['166', 'Lohgaon Airport → Pune Station Ambedkar Putala', '5:20 AM', '10:25 PM', 'every 25 min', 23],
  ['167', 'Kesnand Phata Wagholi → Bhekrai Nagar', '4:40 AM', '7:50 PM', 'every 10 min', 34],
  ['168', 'Keshav Nagar → Shaniwarwada Stand', '5:05 AM', '3:10 PM', 'every 38 min', 33],
  ['169', 'Keshav Nagar → Shaniwarwada Stand', '5:15 AM', '4:45 PM', 'every 20 min', 27],
  ['172', 'Pune Station Jayprakash Stand → Yewalewadi', '6:00 AM', '12:25 PM', '3 trips a day', 39],
  ['174', 'Nda 10 No. Gate → Pune Station Moledina Stand', '4:50 AM', '10:25 PM', 'every 15 min', 51],
  ['175', 'Hadapsar Gadital → Shaniwarwada Stand', '5:55 AM', '11:35 AM', '3 trips a day', 38],
  ['176', 'Vadachi Wadi → Pune Station Depot', '7:25 AM', '12:00 PM', '2 trips a day', 42],
  ['177', 'Bhangire Nagar Mahamadwadi → Pune Station Depot', '5:15 AM', '2:55 PM', 'every 30 min', 28],
  ['179', 'Lohegaon Khandoba Mal → Hadapsar Gadital', '5:00 AM', '1:20 PM', 'every 1 h 30 min', 42],
  ['180', 'Bhekrai Nagar → Na Ta Wadi', '5:30 AM', '6:05 PM', 'every 60 min', 35],
  ['183', 'Wagholi Kesnand Phata → Hadapsar Gadital Solapur Road', '4:30 AM', '3:20 PM', 'every 55 min', 55],
  ['184', 'Ramdara → Hadapsar Gadital Solapur Road', '5:15 AM', '8:00 PM', 'every 1 h 50 min', 30],
  ['185', 'Kesnand Phata Wagholi → Hadapsar Gadital', '6:00 AM', '10:15 PM', 'every 2 h 00 min', 29],
  ['186', 'Jspm College → Hadapsar Gadital', '6:30 AM', '1:10 PM', 'every 60 min', 16],
  ['188', 'Katraj Kondhwa Road → Hadapsar Gadital', '5:30 AM', '3:40 PM', 'every 10 min', 42],
  ['189', 'Dhangar Vasti → Hadapsar Gadital', '5:40 AM', '2:45 PM', 'every 10 min', 22],
  ['192', 'Vadachi Wadi → Hadapsar Gadital', '5:15 AM', '1:55 PM', 'every 15 min', 26],
  ['193', 'Khutbav Gaon → Hadapsar Gadital Solapur Road', '7:00 AM', '12:00 PM', '2 trips a day', 87],
  ['195', 'Holkarwadi → Hadapsar Gadital', '5:45 AM', '1:30 PM', 'every 20 min', 26],
  ['199', 'Shewalewadi Depot → Kothrud Depot', '5:20 AM', '3:35 PM', 'every 20 min', 48],
  ['200', 'Alandi → Shewalewadi Depot', '5:25 AM', '3:00 PM', 'every 25 min', 72],
  ['201', 'Alandi → Bhekrai Nagar', '5:00 AM', '10:25 PM', 'every 20 min', 67],
  ['202', 'Ganpati Matha → Shewalewadi Depot', '5:00 AM', '2:40 PM', 'every 20 min', 52],
  ['203', 'Pune Station Moledina Stand → Shewalewadi Depot', '5:15 AM', '3:15 PM', 'every 10 min', 27],
  ['204', 'Chinchwadgaon → Bhekrai Nagar', '4:45 AM', '7:05 PM', 'every 15 min', 60],
  ['205', 'Sangvi Vasantdada Putala → Shewalewadi Depot', '5:30 AM', '2:25 PM', 'every 1 h 10 min', 58],
  ['207', 'Saswad → Swargate', '4:45 AM', '1:35 PM', 'every 40 min', 58],
  ['207A', 'Saswad → Hadapsar Gadital', '5:25 AM', '2:00 PM', 'every 20 min', 41],
  ['208', 'Hinjawadi Maan Phase 3 → Bhekrai Nagar', '5:50 AM', '4:30 PM', 'every 60 min', 78],
  ['209', 'Saswad → Katraj Kondhwa Road', '5:15 AM', '3:15 PM', 'every 15 min', 48],
  ['209A', 'Saswad → Swargate', '5:45 AM', '10:55 AM', '2 trips a day', 59],
  ['210', 'Midc Jejuri → Hadapsar Gadital', '5:00 AM', '3:20 PM', 'every 22 min', 85],
  ['211', 'Uruli Kanchan → Saswad', '5:50 AM', '1:10 PM', 'every 2 h 30 min', 43],
  ['212', 'Morgaon St Stand → Hadapsar Gadital', '6:30 AM', '11:10 AM', '2 trips a day', 112],
  ['213', 'Nira → Hadapsar Gadital', '5:35 AM', '3:20 PM', 'every 1 h 15 min', 121],
  ['214', 'Shingad Collage Ambegaon → Katraj', '6:25 AM', '1:55 PM', 'every 30 min', 11],
  ['215', 'Swargate → Chintamani Dnyanpith', '5:30 AM', '2:15 PM', 'every 25 min', 30],
  ['216', 'Shivaji Nagar → Bharati Vidyapeeth', '5:40 AM', '6:10 PM', 'every 20 min', 25],
  ['219', 'Alandi → Kothrud Depot', '6:05 AM', '9:50 AM', '1 trip a day', 63],
  ['221', 'I V Estate Wagholi → Wagholi Kesnand Phata', '6:40 AM', '7:30 PM', 'every 40 min', 8],
  ['225', 'Hinjawadi Maan Phase 3 → Kharadi Gaon', '5:00 AM', '1:45 PM', '3 trips a day', 69],
  ['227', 'Marnewadi → Marketyard Depot', '5:10 AM', '2:45 PM', '2 trips a day', 69],
  ['227A', 'Mhasoba Mandir Kharawade → Marketyard Depot', '6:00 AM', '4:10 PM', 'every 1 h 10 min', 80],
  ['228', 'Vadgaon Mawal → Katraj', '5:00 AM', '2:10 PM', 'every 20 min', 87],
  ['231', 'Shilim Gaon → Marketyard Depot', '5:00 AM', '10:40 AM', '2 trips a day', 117],
  ['232', 'Gram Panchayat Belawade → Marketyard Depot', '6:30 AM', '12:00 PM', '2 trips a day', 93],
  ['233', 'Paud Shashkiy Vishram Gruh → Marketyard Depot', '5:45 AM', '10:25 PM', 'every 1 h 15 min', 73],
  ['233A', 'Kolwan Gaon → Marketyard Depot', '6:10 AM', '10:25 PM', 'every 1 h 30 min', 97],
  ['233B', 'Bhadasgaon → Marketyard Depot', '6:30 AM', '10:10 AM', '2 trips a day', 87],
  ['234', 'Dhole Patil Collage → Ma Na Pa Shramik Bhavan', '5:05 AM', '2:55 PM', 'every 32 min', 41],
  ['235', 'Kharadi Gaon → Katraj', '5:10 AM', '4:00 PM', 'every 20 min', 48],
  ['236', 'Kesnand Phata Wagholi → Katraj', '5:00 AM', '5:10 PM', 'every 30 min', 51],
  ['256', 'Balewadi Depot → Pune Station Moledina Stand', '5:00 AM', '3:15 PM', 'every 20 min', 39],
  ['257', 'Alandi → Panaychi Taki Markal', '6:00 AM', '1:40 PM', 'every 40 min', 25],
  ['257A', 'Indian Oil Petrol Pump Tulapur → Wagholi Kesnand Phata', '7:00 AM', '6:45 PM', 'every 50 min', 26],
  ['258', 'Nilanjan Society Soosgaon → Ma Na Pa Main Gate', '8:50 AM', '6:40 PM', 'every 2 h 05 min', 40],
  ['262', 'Sant Tukaram Maharaj Krida Sankul Dehugaon → Pune Station Moledina Stand', '4:30 AM', '12:05 PM', 'every 1 h 35 min', 68],
  ['264', 'Pabal Gaon → Bhosari Pmt Chowk', '6:45 AM', '11:00 AM', '2 trips a day', 85],
  ['276', 'Chinchwadgaon → Ganpati Matha', '1:14 AM', '7:10 PM', 'every 15 min', 52],
  ['277', 'Bhosari Terminal → Kothrud Depot', '6:00 AM', '4:15 PM', 'every 60 min', 56],
  ['279', 'Katar Khadak → Marketyard Depot', '6:55 AM', '1:35 PM', '2 trips a day', 90],
  ['281', 'Nigdi Bhakti Shakti → Ganpati Matha', '6:05 AM', '3:10 PM', 'every 30 min', 56],
  ['282', 'Bhosari Terminal → Ganpati Matha', '1:45 AM', '3:15 PM', 'every 30 min', 50],
  ['283', 'Pune Station Moledina Stand → Kumbare Park', '7:20 AM', '4:45 PM', '3 trips a day', 33],
  ['290', 'Swargate → Jambhulwadi', '5:10 AM', '3:50 PM', 'every 15 min', 25],
  ['291', 'Hadapsar Gadital → Katraj Kondhwa Road', '4:50 AM', '2:45 PM', 'every 10 min', 37],
  ['292', 'Kondhanpur → Balaji Nagar Corner Satara Road', '5:15 AM', '10:25 PM', 'every 35 min', 40],
  ['293', 'Saswad → Balaji Nagar Corner Satara Road', '6:20 AM', '1:00 PM', '2 trips a day', 81],
  ['296', 'Velhe → Balaji Nagar Corner Satara Road', '5:55 AM', '2:40 PM', 'every 1 h 10 min', 104],
  ['296A', 'Vangniwadi → Balaji Nagar Corner Satara Road', '7:00 AM', '11:35 AM', '2 trips a day', 84],
  ['297', 'Shivaji Nagar → Rajas Society', '6:00 AM', '1:35 PM', 'every 2 h 05 min', 27],
  ['298', 'Chinchwadgaon → Gujarwadi Pmt Bus Stand', '3:55 AM', '9:35 PM', 'every 15 min', 60],
  ['299', 'Bhosari Terminal → Gujarwadi Pmt Bus Stand', '1:31 AM', '2:30 PM', 'every 15 min', 53],
  ['301', 'Shewalewadi Depot → Katraj', '4:40 AM', '10:55 PM', 'every 10 min', 39],
  ['301A', 'Bhekrai Nagar → Katraj', '7:00 AM', '6:25 PM', 'every 25 min', 37],
  ['302', 'Bhosari Gavhane Vasti → Pimprigaon', '5:15 AM', '2:55 PM', 'every 15 min', 25],
  ['302A', 'Alandi → Pimprigaon', '5:20 AM', '12:55 PM', '3 trips a day', 49],
  ['303', 'Akurdi Railway Station → Nigdi Pawale Chowk', '5:45 AM', '2:00 PM', 'every 20 min', 18],
  ['303A', 'Gahunjegaon → Nigdi Pawale Chowk', '8:10 AM', '6:25 PM', 'every 1 h 48 min', 38],
  ['304', 'Bhosari Gavhane Vasti → Chinchwadgaon', '5:00 AM', '2:20 PM', 'every 10 min', 33],
  ['305', 'Vadgaon Mawal → Nigdi Pawale Chowk', '5:00 AM', '3:50 PM', 'every 20 min', 46],
  ['305A', 'Greenbase Industrial Park Navlakh Umbre → Nigdi Pawale Chowk', '6:50 AM', '2:15 PM', 'every 1 h 15 min', 59],
  ['305B', 'Mindewadi Navlakh Umbre → Nigdi Pawale Chowk', '6:30 AM', '11:00 AM', '2 trips a day', 65],
  ['306', 'Megapolis Phase 3 → Dange Chowk', '5:45 AM', '12:55 PM', 'every 20 min', 29],
  ['306A', 'Hinjewadi Hills Dattawadi → Dange Chowk', '5:40 AM', '11:35 AM', '3 trips a day', 34],
  ['307', 'Iskcon Mandir In Shindewasti Ravet → Chinchwadgaon', '7:15 AM', '12:35 PM', 'every 1 h 15 min', 20],
  ['308', 'Gharkul Vasahat Chikhali → Nigdi Pawale Chowk', '6:00 AM', '7:10 PM', 'every 30 min', 12],
  ['309', 'Sant Tukaram Maharaj Krida Sankul Dehugaon → Alandi', '5:25 AM', '4:30 PM', 'every 10 min', 46],
  ['312', 'Chinchwadgaon → Pune Station Depot', '5:00 AM', '5:30 PM', 'every 30 min', 46],
  ['313', 'Chandkhed → Chinchwadgaon', '5:30 AM', '12:45 PM', 'every 20 min', 44],
  ['314', 'Chakan Ambethan Chowk → Nigdi Pawale Chowk', '4:30 AM', '4:40 PM', 'every 30 min', 50],
  ['315', 'Bhosari Pmt Chowk → Pune Station Sassoon Road', '4:35 AM', '3:30 PM', 'every 15 min', 43],
  ['316', 'Katar Khadak → Chinchwadgaon', '6:15 AM', '10:40 AM', '2 trips a day', 64],
  ['317', 'Sambhaji Nagar → Pune Station Depot', '5:00 AM', '4:05 PM', 'every 1 h 05 min', 49],
  ['320', 'Hinjawadi Maan Phase 3 → Chinchwadgaon', '7:30 AM', '10:25 PM', '3 trips a day', 41],
  ['321', 'Megapolis Phase 3 → Neilsoft Company Infosys Phase 3', '8:05 AM', '7:40 PM', 'every 40 min', 15],
  ['322', 'Akurdi Railway Station → Ma Na Pa Main Gate', '5:00 AM', '7:10 PM', 'every 15 min', 55],
  ['322A', 'Akurdi Railway Station → Ganpati Matha', '4:50 AM', '3:30 PM', 'every 45 min', 75],
  ['323', 'Nageshwar Vidyalaya Chikhli → Ma Na Pa Main Stand', '6:00 AM', '3:45 PM', 'every 25 min', 48],
  ['323A', 'Gharkul Vasahat Chikhali → Ma Na Pa Main Stand', '6:15 AM', '1:10 PM', '3 trips a day', 41],
  ['324', 'Hinjawadi Maan Phase 3 → Bhosari Terminal', '5:15 AM', '4:00 PM', 'every 10 min', 44],
  ['326', 'Nageshwar Vidyalaya Chikhli → Pimprigaon', '5:20 AM', '1:10 PM', 'every 1 h 40 min', 26],
  ['327', 'Hinjawadi Maan Phase 3 → Alandi', '6:30 AM', '2:15 PM', 'every 30 min', 80],
  ['329', 'Siddhanta College Sudumbare → Pimpri Road', '5:50 AM', '2:45 PM', 'every 45 min', 48],
  ['330', 'Talegaon Dhabhade Maruti Mandir → Sant Tukaram Maharaj Krida Sankul Wadacha Mal Dehugaon', '6:10 AM', '6:45 PM', 'every 55 min', 39],
  ['331', 'Pimple Saudagar- Mahadev Mandir / Pimple Saudagar → Bhosari Gavhane Vasti', '6:00 AM', '2:10 PM', 'every 10 min', 36],
  ['331A', 'Pimple Saudagar- Mahadev Mandir / Pimple Saudagar → Charholigaon Burde Vasti', '7:00 AM', '1:20 PM', '2 trips a day', 63],
  ['331B', 'Pimple Saudagar- Mahadev Mandir / Pimple Saudagar → Charholigaon', '7:05 AM', '1:20 PM', '3 trips a day', 60],
  ['332', 'Tata Motors Bebadohal → Nigdi Pawale Chowk', '5:45 AM', '1:20 PM', 'every 2 h 00 min', 37],
  ['333', 'Hinjawadi Maan Phase 3 → Pune Station Moledina Stand', '4:30 AM', '2:50 PM', 'every 40 min', 62],
  ['334', 'Gharkul Vasahat Chikhali → Pimprigaon', '6:30 AM', '12:35 PM', 'every 1 h 40 min', 20],
  ['336', 'Nigdi Bhakti Shakti → Kesnand Phata Wagholi', '5:10 AM', '9:05 PM', 'every 15 min', 57],
  ['337', 'Dsk Vishwa → Nigdi Bhakti Shakti Stand', '4:50 AM', '2:20 PM', 'every 1 h 25 min', 68],
  ['339', 'Sant Nagar Rto Office → Gujarwadi Pmt Bus Stand', '5:45 AM', '11:45 AM', '2 trips a day', 66],
  ['340', 'Alandi → Nigdi Pawale Chowk', '5:10 AM', '8:25 PM', 'every 30 min', 55],
  ['341', 'Urse Gaon Vasudev Aashram → Nigdi Pawale Chowk', '5:15 AM', '1:45 PM', 'every 2 h 20 min', 47],
  ['342', 'Vasudev Aashram Ursegaon → Nigdi Pawale Chowk', '6:35 AM', '5:40 PM', 'every 2 h 18 min', 37],
  ['343', 'Talegaon Dhabhade Maruti Mandir → Chakan Ambethan Chowk', '5:00 AM', '4:30 PM', 'every 15 min', 51],
  ['344', 'Baner Depot → Alandi', '5:15 AM', '6:15 PM', 'every 1 h 05 min', 78],
  ['345', 'Hinjawadi Maan Phase 3 → Bhosari Terminal', '6:20 AM', '5:35 PM', 'every 42 min', 41],
  ['346', 'Bhosari Pmt Chowk → Kesnand Phata Wagholi', '5:30 AM', '7:50 PM', 'every 35 min', 57],
  ['348', 'Nigdi Bhakti Shakti → Pune Station Moledina Stand', '5:10 AM', '6:40 PM', 'every 20 min', 50],
  ['350', 'Sant Tukaram Maharaj Krida Sankul Dehugaon → Nigdi Tilak Chowk', '4:40 AM', '3:55 PM', 'every 10 min', 29],
  ['351', 'Jambe → Alandi', '5:15 AM', '12:15 PM', '2 trips a day', 76],
  ['352', 'Rajguru Nagar Low Collage → Pune Station Sassoon Road', '5:45 AM', '11:55 AM', '2 trips a day', 80],
  ['353', 'Shikrapur Phata → Chakan Ambethan Chowk', '5:05 AM', '3:00 PM', 'every 58 min', 52],
  ['354', 'Pimprigaon → Marketyard Depot', '5:15 AM', '2:35 PM', 'every 50 min', 66],
  ['355', 'Nageshwar Vidyalaya Chikhli → Radha Hotel', '5:30 AM', '1:50 PM', 'every 10 min', 48],
  ['355A', 'Nageshwar Vidyalaya Chikhli → Radha Hotel', '5:20 AM', '4:55 PM', 'every 20 min', 48],
  ['355M', 'Nageshwar Vidyalaya Chikhli → Dange Chowk', '8:00 AM', '12:25 PM', '3 trips a day', 38],
  ['356', 'Sector No. 12 Pm Awas Yojana Bhosari → Nashik Phata Metro Station', '6:20 AM', '12:40 PM', 'every 1 h 40 min', 33],
  ['357', 'Bhosari Terminal → Pune Station Sassoon Road', '4:50 AM', '10:00 PM', 'every 15 min', 31],
  ['358', 'Rajguru Nagar Low Collage → Bhosari Chakan Road', '4:30 AM', '10:25 PM', 'every 15 min', 50],
  ['358A', 'Bhamchandra Vidhyalay Vasuli → Bhosari Chakan Road', '4:55 AM', '4:30 PM', 'every 20 min', 55],
  ['359A', 'Rajguru Nagar Low Collage → Pimplegurav', '5:00 AM', '12:20 PM', '2 trips a day', 63],
  ['360', 'Bajirao Padale Chowk Mhalunge → Alandi', '4:40 AM', '6:45 PM', 'every 20 min', 84],
  ['360A', 'Aundhgaon → Alandi', '6:50 AM', '10:20 AM', '1 trip a day', 44],
  ['361', 'Bhosari Pmt Chowk → Alandi', '5:00 AM', '2:45 PM', 'every 10 min', 21],
  ['362', 'Ycm Hospital → Alandi', '5:20 AM', '12:15 PM', '3 trips a day', 37],
  ['363', 'Samir Lawns Ravet → Pimpri Road', '6:10 AM', '3:25 PM', 'every 20 min', 38],
  ['364', 'Chakan Ambethan Chowk → Alandi', '7:15 AM', '1:00 PM', '3 trips a day', 17],
  ['366', 'Nigdi Bhakti Shakti → Pune Station Depot', '5:05 AM', '3:50 PM', 'every 55 min', 40],
  ['367', 'Mukai Chowk → Bhosari Gavhane Vasti', '5:00 AM', '1:15 PM', 'every 30 min', 50],
  ['367M', 'Mukai Chowk → Bhosari Gavhane Vasti', '7:15 AM', '2:40 PM', '3 trips a day', 50],
  ['368', 'Lonavala Railway Station → Nigdi Pawale Chowk', '5:30 AM', '3:30 PM', 'every 40 min', 91],
  ['369', 'Bhamchandra Vidhyalay Vasuli → Nigdi Tilak Chowk', '4:45 AM', '6:00 PM', 'every 30 min', 44],
  ['370', 'Davdigaon → Bhosari Chakan Road', '7:50 AM', '4:05 PM', '3 trips a day', 70],
  ['371', 'Takve Bhoyregaon → Nigdi Pawale Chowk', '5:20 AM', '3:55 PM', '2 trips a day', 86],
  ['372', 'Megapolis Phase 3 → Nigdi Bhakti Shakti Stand', '5:00 AM', '5:20 PM', 'every 10 min', 47],
  ['372M', 'Megapolis Phase 3 → Nigdi Bhakti Shakti Stand', '7:05 AM', '3:00 PM', '2 trips a day', 47],
  ['373', 'Neilsoft Company Infosys Phase 3 → Sangvi Vasantdada Putala', '6:00 AM', '10:05 AM', '2 trips a day', 53],
  ['374', 'Virbaba Chowk Sai Nagar → Nigdi Pawale Chowk', '5:40 AM', '1:45 PM', 'every 35 min', 20],
  ['374A', 'Gahunjegaon → Nigdi Pawale Chowk', '6:00 AM', '1:35 PM', 'every 45 min', 21],
  ['375', 'Neilsoft Company Infosys Phase 3 → Nigdi Pawale Chowk', '6:10 AM', '1:35 PM', 'every 1 h 32 min', 69],
  ['376', 'Pimprigaon → Ma Na Pa Main Stand', '5:45 AM', '2:05 PM', 'every 1 h 15 min', 44],
  ['380', 'Hinjawadi Maan Phase 3 → Bhosari Terminal', '6:45 AM', '12:45 PM', '2 trips a day', 53],
  ['381', 'Megapolis Phase 3 → Nageshwar Vidyalaya Chikhli', '5:30 AM', '8:45 PM', 'every 25 min', 52],
  ['AP2', 'Upper Depot → Katraj Kondhwa Road', '6:00 AM', '10:25 PM', 'every 20 min', 12],
  ['B2', 'Dy Patil College Charholi → Alandi', '6:55 AM', '12:40 PM', 'every 1 h 10 min', 21],
  ['H3', 'Saswad Road Railway Station → Mantri Market Hadapsar', '6:10 AM', '1:50 PM', 'every 40 min', 15],
  ['H8', 'Fursungi → Hadapsar Gadital', '5:35 AM', '8:25 PM', 'every 10 min', 16],
  ['H9', 'Manjari Budruk → Hadapsar Gadital Solapur Road', '5:20 AM', '7:20 PM', 'every 10 min', 15],
  ['H11', 'Sanket Vihar Lane No 18 → Hadapsar Gadital', '6:00 AM', '2:10 PM', 'every 20 min', 19],
  ['K7', 'Sneha Vihar Dangat Patil Nagar → Deccan Gymkhana', '8:20 AM', '11:55 AM', '3 trips a day', 27],
  ['K11', 'Katraj → Jambhulwadi', '5:00 AM', '10:25 PM', 'every 38 min', 13],
  ['K12', 'Katraj → Abhinav Collage Narhe', '5:50 AM', '1:55 PM', 'every 28 min', 16],
  ['K12A', 'Katraj → Nandanvan City Narhe', '5:00 AM', '10:25 PM', 'every 1 h 20 min', 20],
  ['K14', 'Gujarwadi → Katraj', '6:25 AM', '10:25 PM', 'every 25 min', 14],
  ['K16', 'Yewalewadi → Katraj', '6:00 AM', '2:05 PM', 'every 30 min', 20],
  ['K18', 'Katraj → Waghjai Nagar Shivaji Chowk', '6:00 AM', '1:35 PM', 'every 50 min', 12],
  ['N15', 'Rupee Nagar → Nigdi Pawale Chowk', '6:00 AM', '1:30 PM', 'every 40 min', 12],
  ['N16', 'Nageshwar Vidyalaya Chikhli → Akurdi Khandoba Maal', '7:00 AM', '12:00 PM', 'every 60 min', 19],
  ['P13', 'Walhekarwadi → Pimpri Chowk Metro Station', '6:15 AM', '1:30 PM', 'every 1 h 30 min', 21],
  ['METRO SHUTTLE 2', 'Ganpati Matha → Deccan Gymkhana', '7:45 AM', '9:05 PM', 'every 1 h 25 min', 20],
  ['METRO SHUTTLE 13', 'Swargate → Upper Depot', '7:00 AM', '7:10 PM', 'every 40 min', 15],
  ['METRO SHUTTLE 17', 'Shivaji Nagar Civil Court Metro Station → Hadapsar Gadital', '6:00 AM', '12:15 PM', 'every 1 h 15 min', 22],
  ['METRO SHUTTLE 20', 'Panchshil Towers E Von Gate No. 2 Kharadi → Ramwadi Metro Station', '5:00 AM', '10:25 PM', 'every 30 min', 20],
  ['METRO SHUTTLE 31', 'Kalewadi Phata → Pimpri Chowk Metro Station', '7:00 AM', '7:00 PM', 'every 60 min', 16],
  ['METRO SHUTTLE 32', 'Nigdi Bhakti Shakti → Nashik Phata', '8:15 AM', '6:45 PM', 'every 1 h 30 min', 24],
  ['RATRANI 1', 'Mariaai Gate Navin St Stand → Katraj', '12:15 AM', '11:30 PM', 'every 1 h 50 min', 27],
  ['RATRANI 2', 'Pune Station Moledina Stand → Katraj', '12:30 AM', '11:50 PM', 'every 1 h 25 min', 27],
  ['RATRANI 3', 'Hadapsar Gadital → Swargate', '12:40 AM', '11:55 PM', 'every 1 h 30 min', 18],
  ['RATRANI 4', "Pune Station St. Helena'S Stand → Hadapsar Gadital", '12:20 AM', '11:50 PM', '3 trips a day', 16],
  ['RATRANI 7', 'Nda 10 No. Gate → Pune Station Moledina Stand', '12:30 AM', '11:00 PM', '3 trips a day', 51],
] as const;

function classifyServiceCategory(code: string): PmpmlServiceCategory {
  const upper = code.trim().toUpperCase();
  if (upper.startsWith('METRO SHUTTLE') || /^MS[\s-]?\d/.test(upper)) return 'METRO_SHUTTLE';
  if (upper.startsWith('RATRANI')) return 'RATRANI';
  if (upper.includes('RING')) return 'RING';
  return 'REGULAR';
}

export const OFFICIAL_PMPML_CATALOG_BY_KEY: ReadonlyMap<string, OfficialPmpmlRouteMeta> = (() => {
  const map = new Map<string, OfficialPmpmlRouteMeta>();
  for (const [bus, fromTo, firstBus, lastBus, frequencyText, stopCount] of RAW_OFFICIAL_PMPML_CATALOG) {
    const [fromRaw, toRaw] = fromTo.split('→').map((s) => s.trim());
    const serviceCategory = classifyServiceCategory(bus);
    const meta: OfficialPmpmlRouteMeta = {
      routeNumber: bus,
      from: fromRaw || bus,
      to: toRaw || bus,
      firstBus,
      lastBus,
      frequencyText,
      stopCount,
      serviceCategory,
      isMetroFeeder: serviceCategory === 'METRO_SHUTTLE' || /metro/i.test(fromTo),
    };
    const key = bus.toUpperCase().replace(/\s+/g, ' ').trim();
    map.set(key, meta);
    // Also index MS-13 / MS 13 aliases for Metro Shuttle routes
    if (serviceCategory === 'METRO_SHUTTLE') {
      const m = key.match(/(\d+[A-Z]?)$/);
      if (m) {
        map.set(`MS ${m[1]}`, meta);
        map.set(`MS-${m[1]}`, meta);
        map.set(`MS${m[1]}`, meta);
      }
    }
  }
  return map;
})();

/**
 * Normalizes a raw PMPML route short name or Chartr `c:` direct code
 * into a clean official display number (e.g. `c:110RING` -> `110 Ring`,
 * `c:355A` -> `355A`, `METRO SHUTTLE 17` -> `MS 17`, `RATRANI 1` -> `Ratrani 1`).
 *
 * Returns `null` for unverified 4+ digit internal GTFS IDs or garbage strings.
 */
export function normalizeVerifiedPmpmlRouteNumber(
  rawCode: string
): { displayNumber: string; serviceCategory: PmpmlServiceCategory; catalogMeta: OfficialPmpmlRouteMeta | null } | null {
  let clean = rawCode.trim();
  if (!clean) return null;

  // Chartr live feed prefixes direct route codes with `c:` (e.g. `c:110RING`, `c:355A`, `c:301M`)
  if (/^c:/i.test(clean)) {
    clean = clean.slice(2).trim();
  }
  if (!clean) return null;

  const upper = clean.toUpperCase().replace(/\s+/g, ' ').trim();

  // Reject bare 4+ digit numeric IDs (these are internal GTFS route_ids, never real PMPML bus numbers)
  if (/^\d{4,}$/.test(upper)) {
    return null;
  }

  // Metro Shuttle routes (e.g. METRO SHUTTLE 17, MS-17, MS 17, MS17)
  const msMatch = upper.match(/^(?:METRO\s*SHUTTLE|MS)[\s-]*(\d{1,2}[A-Z]?)$/);
  if (msMatch) {
    const num = msMatch[1];
    const catalogMeta =
      OFFICIAL_PMPML_CATALOG_BY_KEY.get(`METRO SHUTTLE ${num}`) ??
      OFFICIAL_PMPML_CATALOG_BY_KEY.get(`MS ${num}`) ??
      null;
    return {
      displayNumber: `MS ${num}`,
      serviceCategory: 'METRO_SHUTTLE',
      catalogMeta,
    };
  }

  // Ratrani night routes
  const ratraniMatch = upper.match(/^RATRANI[\s-]*(\d{1,2}[A-Z]?)$/);
  if (ratraniMatch) {
    const num = ratraniMatch[1];
    const catalogMeta = OFFICIAL_PMPML_CATALOG_BY_KEY.get(`RATRANI ${num}`) ?? null;
    return {
      displayNumber: `Ratrani ${num}`,
      serviceCategory: 'RATRANI',
      catalogMeta,
    };
  }

  // Ring routes (e.g. 110RING, 110 RING, 35ARING, 82RING, 109RING, 71RING)
  const ringMatch = upper.match(/^(\d{1,3}[A-Z]?)[\s-]*RING$/);
  if (ringMatch) {
    const base = ringMatch[1];
    const baseNum = Number.parseInt(base, 10);
    if (!Number.isFinite(baseNum) || baseNum < 1 || baseNum > 500) return null;
    return {
      displayNumber: `${base} Ring`,
      serviceCategory: 'RING',
      catalogMeta: OFFICIAL_PMPML_CATALOG_BY_KEY.get(`${base} RING`) ?? null,
    };
  }

  // Dedicated corridor Ring Road codes (RING-S1, RING-S2, RING-B1, RING-B2)
  if (/^RING-[SB][12]$/.test(upper)) {
    return {
      displayNumber: upper,
      serviceCategory: 'RING',
      catalogMeta: null,
    };
  }

  // Airport / Vayu Vajra / Area-prefixed routes (AP2, B2, H3, H8, K12A, N15, P13, E-1, V-1)
  const areaMatch = upper.match(/^(AP|B|H|K|N|P|E|V)[\s-]?(\d{1,2}[A-Z]?)$/);
  if (areaMatch) {
    const code = `${areaMatch[1]}${areaMatch[2]}`;
    const catalogMeta = OFFICIAL_PMPML_CATALOG_BY_KEY.get(code) ?? null;
    return {
      displayNumber: code,
      serviceCategory: 'REGULAR',
      catalogMeta,
    };
  }

  // Standard numbered PMPML routes with optional letter suffix (e.g. 2, 2A, 64, 64A, 64B, 64M, 110, 355A, 381)
  // Valid Pune PMPML numbers are 1–499 (never 4-digit numbers!)
  const regularMatch = upper.match(/^(\d{1,3})([A-Z]{0,2})$/);
  if (regularMatch) {
    const num = Number.parseInt(regularMatch[1], 10);
    const suffix = regularMatch[2] || '';
    if (!Number.isFinite(num) || num < 1 || num > 499) return null;
    const code = `${num}${suffix}`;
    const catalogMeta = OFFICIAL_PMPML_CATALOG_BY_KEY.get(code) ?? null;
    return {
      displayNumber: code,
      serviceCategory: 'REGULAR',
      catalogMeta,
    };
  }

  return null;
}
