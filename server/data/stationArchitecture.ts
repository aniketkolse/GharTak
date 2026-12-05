/**
 * Verified Pune Metro Station Architecture, Floor Levels & Platform Direction Knowledge Base
 *
 * Covers all 3 Pune Metro corridors:
 * - Blue Line (Aqua / Line 2): Vanaz <-> Ramwadi (All Elevated)
 * - Purple Line (Line 1): PCMC <-> Swargate (Elevated PCMC..Range Hill; Underground Shivajinagar..Swargate)
 * - Pink Line (Line 3 / Puneri Metro): Hinjawadi Maan <-> District Court (Elevated + Skywalk Interchange)
 * - Central 3-Line Interchange Hub: District Court (Civil Court) — Elevated Aqua (+2), Mid Concourse/Pink Skywalk (0/+1), Deep Underground Purple (-2, ~33.1m with skylight atrium)
 */

export type MetroLineId = 'pink' | 'purple' | 'aqua';

export type StationStructureType = 'elevated' | 'underground' | 'multi-level-interchange';

export interface StationFloorLevel {
  levelCode: string; // e.g., "L+2", "L+1", "L0", "L-1", "L-2"
  label: string; // e.g., "Elevated Platform Level (+2)"
  purpose: string;
  visualCues: string[];
  verticalLinks: string;
}

export interface PlatformDirectionSpec {
  platformNumber: 1 | 2;
  lineId: MetroLineId;
  towards: string;
  directionCompass: string;
  sideHint: string;
  floorCode: string;
  floorLabel: string;
}

export interface InterchangeTransferGuide {
  hubStationId: string;
  hubStationName: string;
  fromLine: MetroLineId;
  toLine: MetroLineId;
  fromFloorCode: string;
  fromFloorLabel: string;
  toFloorCode: string;
  toFloorLabel: string;
  verticalDirection: 'UP' | 'DOWN' | 'SKYWALK_UP' | 'SKYWALK_DOWN' | 'SAME_LEVEL';
  headline: string;
  stepByStep: string[];
  escalatorLiftNote: string;
  separateTicketRequired: boolean;
  nextPlatform: PlatformDirectionSpec;
}

export interface StationArchitectureProfile {
  stationId: string;
  structureType: StationStructureType;
  floors: StationFloorLevel[];
  architectureSummary: string;
  signageVisualCues: string[];
  liftEscalatorNote: string;
}

const UNDERGROUND_PURPLE_IDS = new Set([
  'shivajinagar',
  'kasba-peth',
  'mandai',
  'swargate',
  'budhwar-peth',
]);

export function getStationStructureType(stationId: string, lineId: MetroLineId): StationStructureType {
  const id = stationId.toLowerCase();
  if (id === 'district-court' || id === 'civil-court') {
    return 'multi-level-interchange';
  }
  if (lineId === 'purple' && UNDERGROUND_PURPLE_IDS.has(id)) {
    return 'underground';
  }
  return 'elevated';
}

export function getStationArchitecture(
  stationId: string,
  stationName: string,
  lineId: MetroLineId
): StationArchitectureProfile {
  const structureType = getStationStructureType(stationId, lineId);

  if (structureType === 'multi-level-interchange') {
    return {
      stationId: 'district-court',
      structureType: 'multi-level-interchange',
      architectureSummary:
        'District Court (Civil Court) is Pune Metro’s 3-line central hub spanning Elevated Blue (Aqua) platforms above, Mid-Level Concourse + ~150m Pink Line Skywalk in the middle, and 33.1m Deep Underground Purple Line platforms below an open-to-sky sunlight skylight atrium.',
      signageVisualCues: [
        'Elevated bright open viaduct with turquoise/blue signboards = Level +2 Blue Line (Aqua: Vanaz / Ramwadi)',
        'Wide open-to-sky concrete skylight shaft letting natural sunlight fall deep underground = District Court Underground Atrium',
        'Long enclosed pedestrian footbridge / skywalk with pink stripes & separate ticket counters = Pink Line (Line 3 Hinjawadi) connector',
        'Full-height Platform Screen Doors (PSDs) deep underground with purple stripe boards = Level -2 Underground Purple Line (PCMC / Swargate)',
        'AFC fare gates, baggage scanner, and Gate A / Gate B signs = Level 0 / +1 Mid Concourse',
      ],
      liftEscalatorNote: '18 high-capacity escalators and 8 lifts connect Elevated Blue (+2), Mid Concourse, and Deep Underground Purple (-2).',
      floors: [
        {
          levelCode: 'L+2',
          label: 'Top Floor · Elevated Blue Line (+2)',
          purpose: 'Blue Line (Aqua) trains towards Ramwadi (Platform 1) and Vanaz (Platform 2)',
          visualCues: [
            'Open-air elevated concrete viaduct roof',
            'Blue/Aqua corridor strip signage',
            'Overhead views of Mutha river & court campus',
          ],
          verticalLinks: 'Escalators & lifts go DOWN to Mid Concourse (L+1/L0)',
        },
        {
          levelCode: 'L+1',
          label: 'Middle Floor · Concourse, Exits & Pink Line Skywalk',
          purpose: 'Ticketing, security check, Gate A/B exits, and ~150m Skywalk to Pink Line (Line 3 Hinjawadi)',
          visualCues: [
            'AFC flap ticket gates & X-ray baggage scanners',
            'Pink Line skywalk bridge directional boards',
            'Maha Metro customer care & exit gate boards (Gate A Court / Gate B Shivajinagar)',
          ],
          verticalLinks: 'Go UP for Blue Line (Aqua), cross Skywalk for Pink Line (separate ticket), or go DOWN for Underground Purple Line',
        },
        {
          levelCode: 'L-1',
          label: 'Underground Mezzanine (-1)',
          purpose: 'Sub-surface transfer gallery & ticketing for Purple Line below the natural skylight atrium',
          visualCues: [
            'Dramatic sunlit deep concrete atrium looking down',
            'Banks of long descending escalators & purple directional signs',
          ],
          verticalLinks: 'Continue DOWN via escalator/lift to Level -2 Purple Platforms, or UP to Ground Concourse',
        },
        {
          levelCode: 'L-2',
          label: 'Underground Floor · Deep Purple Line (-33m)',
          purpose: 'Purple Line trains towards Swargate (Platform 1) and PCMC (Platform 2)',
          visualCues: [
            'Deep underground island/side platforms with full-height Platform Screen Doors (PSDs)',
            'Natural daylight beams from skylight 33m overhead',
            'Purple line route strip above screen doors',
          ],
          verticalLinks: 'Take long escalators or Lifts 1–4 UP to Concourse (L0/L+1) & Elevated Blue Line (L+2)',
        },
      ],
    };
  }

  if (structureType === 'underground') {
    return {
      stationId,
      structureType: 'underground',
      architectureSummary: `${stationName} is an underground Purple Line station with Street Entry (Ground), Underground Concourse (-1) for ticketing/AFC gates, and Underground Platform Level (-2) with Platform Screen Doors.`,
      signageVisualCues: [
        'Street-level covered metro entry canopy with descending escalators = Ground Level (L0)',
        'Enclosed air-conditioned ticket hall with AFC gates & security check = Underground Concourse (L-1)',
        'Purple corridor strip & full-height glass Platform Screen Doors (PSDs) = Underground Platform Level (L-2)',
      ],
      liftEscalatorNote: 'High-speed escalators and street-to-platform lifts serve both concourse and underground platforms.',
      floors: [
        {
          levelCode: 'L0',
          label: 'Street / Ground Entry (L0)',
          purpose: 'Entry/Exit gates, PMPML bus stop & auto rickshaw stand',
          visualCues: ['Outdoor road entry portal', 'Maha Metro station pylon sign'],
          verticalLinks: 'Take escalators or lift DOWN to Underground Concourse (L-1)',
        },
        {
          levelCode: 'L-1',
          label: 'Underground Concourse (L-1)',
          purpose: 'Ticket counter, QR machines, security check & AFC gates',
          visualCues: ['AFC turnstile gates', 'Baggage X-ray belt', 'Purple platform arrow boards'],
          verticalLinks: 'Go DOWN after AFC gates to Platforms (L-2) or UP to Street Exits',
        },
        {
          levelCode: 'L-2',
          label: 'Underground Platform Level (L-2)',
          purpose: 'Purple Line boarding — Platform 1 (Swargate) & Platform 2 (PCMC)',
          visualCues: ['Full-height glass Platform Screen Doors', 'Overhead LED train direction boards'],
          verticalLinks: 'Take escalator or lift UP to Concourse (L-1) to exit',
        },
      ],
    };
  }

  const lineLabel =
    lineId === 'aqua' ? 'Blue Line (Aqua)' : lineId === 'purple' ? 'Purple Line' : 'Pink Line (Line 3)';
  const stripeCue =
    lineId === 'aqua'
      ? 'Blue/Aqua directional signage & open elevated station canopy'
      : lineId === 'purple'
        ? 'Purple directional signage & elevated concrete viaduct'
        : 'Pink Line (Puneri Metro) modern elevated glass-steel canopy & pink route boards';

  return {
    stationId,
    structureType: 'elevated',
    architectureSummary: `${stationName} is an elevated ${lineLabel} station with Ground Road Entry (L0), Middle Concourse (L+1) for ticketing and AFC gates, and Upper Platform Level (L+2) with side platforms 1 & 2.`,
    signageVisualCues: [
      'Roadside metro pillars, stairs/escalators rising from footpath = Ground Entry (L0)',
      'Mid-level open concourse with ticket counters, security check & AFC gates = First Floor Concourse (L+1)',
      `${stripeCue} with railway tracks & overhead LED boards = Second Floor Platforms (L+2)`,
    ],
    liftEscalatorNote: 'Stairs, escalators, and accessible lifts connect Street (L0) → Concourse (L+1) → Platforms (L+2).',
    floors: [
      {
        levelCode: 'L0',
        label: 'Ground Floor · Street Entry & Exits (L0)',
        purpose: 'Entry gates, auto-rickshaw stand & PMPML feeder bus stop',
        visualCues: ['Roadside entry stairs & escalator', 'Auto/bus stand signage'],
        verticalLinks: 'Go UP via escalator, stairs, or lift to First Floor Concourse (L+1)',
      },
      {
        levelCode: 'L+1',
        label: 'First Floor · Concourse & Ticketing (L+1)',
        purpose: 'Ticket counters, QR ticket kiosks, security check & AFC gates',
        visualCues: ['Ticket counters & AFC flap gates', 'Platform 1 / Platform 2 split arrow signs'],
        verticalLinks: 'After passing AFC gates, take Platform 1 or Platform 2 escalator/lift UP to Second Floor (L+2)',
      },
      {
        levelCode: 'L+2',
        label: 'Second Floor · Elevated Platforms (L+2)',
        purpose: `${lineLabel} boarding — Platform 1 & Platform 2`,
        visualCues: ['Elevated rail tracks', 'Yellow safety tactile line', 'Overhead LED destination displays'],
        verticalLinks: 'Take escalator/lift DOWN to First Floor Concourse (L+1) to exit station',
      },
    ],
  };
}

/**
 * Resolve exact Platform 1 or Platform 2 + side + floor level based on corridor line & travel direction.
 * Sequence runs:
 * - Blue (Aqua): 1=Vanaz -> 16=Ramwadi (increasing seq = towards Ramwadi = Platform 1; decreasing = towards Vanaz = Platform 2)
 * - Purple: 1=PCMC -> 14=Swargate (increasing seq = towards Swargate = Platform 1; decreasing = towards PCMC = Platform 2)
 * - Pink (Line 3): 1=Maan -> 23=District Court (increasing seq = towards District Court = Platform 1; decreasing = towards Hinjawadi Maan = Platform 2)
 */
export function resolvePlatformForLeg(params: {
  stationId: string;
  lineId: MetroLineId;
  boardingSeq: number;
  alightingSeq: number;
}): PlatformDirectionSpec {
  const { stationId, lineId, boardingSeq, alightingSeq } = params;
  const forward = alightingSeq >= boardingSeq;
  const structure = getStationStructureType(stationId, lineId);

  const floorCode =
    structure === 'multi-level-interchange'
      ? lineId === 'aqua'
        ? 'L+2'
        : lineId === 'purple'
          ? 'L-2'
          : 'L+1'
      : structure === 'underground'
        ? 'L-2'
        : 'L+2';

  const floorLabel =
    structure === 'multi-level-interchange'
      ? lineId === 'aqua'
        ? 'Top Floor · Elevated Blue Line (+2)'
        : lineId === 'purple'
          ? 'Underground Floor · Deep Purple Line (-33m)'
          : 'Middle Floor · Pink Line Skywalk Terminal (+1)'
      : structure === 'underground'
        ? 'Underground Platform Level (L-2)'
        : 'Second Floor · Elevated Platform (L+2)';

  if (lineId === 'aqua') {
    return forward
      ? {
          platformNumber: 1,
          lineId,
          towards: 'Ramwadi',
          directionCompass: 'Eastbound',
          sideHint: 'Right side after ascending from concourse · follow "Towards Ramwadi" blue boards',
          floorCode,
          floorLabel,
        }
      : {
          platformNumber: 2,
          lineId,
          towards: 'Vanaz',
          directionCompass: 'Westbound',
          sideHint: 'Left side after ascending from concourse · follow "Towards Vanaz" blue boards',
          floorCode,
          floorLabel,
        };
  }

  if (lineId === 'purple') {
    return forward
      ? {
          platformNumber: 1,
          lineId,
          towards: 'Swargate',
          directionCompass: 'Southbound',
          sideHint: 'Right side platform · follow "Towards Swargate" purple boards',
          floorCode,
          floorLabel,
        }
      : {
          platformNumber: 2,
          lineId,
          towards: 'PCMC',
          directionCompass: 'Northbound',
          sideHint: 'Left side platform · follow "Towards PCMC" purple boards',
          floorCode,
          floorLabel,
        };
  }

  // Pink Line (Line 3)
  if (stationId === 'district-court') {
    return {
      platformNumber: 1,
      lineId: 'pink',
      towards: 'Hinjawadi (Maan)',
      directionCompass: 'Westbound',
      sideHint: 'Pink Line terminal bay (via Mid-Level Skywalk) · follow "Towards Hinjawadi / Maan" pink boards',
      floorCode,
      floorLabel,
    };
  }

  return forward
    ? {
        platformNumber: 1,
        lineId: 'pink',
        towards: 'District Court',
        directionCompass: 'Eastbound (City)',
        sideHint: 'Right side after concourse AFC gates · follow "Towards District Court" pink boards',
        floorCode,
        floorLabel,
      }
    : {
        platformNumber: 2,
        lineId: 'pink',
        towards: 'Hinjawadi (Maan)',
        directionCompass: 'Westbound (IT Park)',
        sideHint: 'Left side after concourse AFC gates · follow "Towards Hinjawadi / Maan" pink boards',
        floorCode,
        floorLabel,
      };
}

/**
 * Build explicit floor-to-floor vertical transfer guidance at District Court (Civil Court)
 * when switching between Blue (Aqua), Purple, and Pink lines.
 */
export function buildDistrictCourtInterchangeGuide(params: {
  fromLine: MetroLineId;
  toLine: MetroLineId;
  toLineHubSeq: number;
  alightingSeq: number;
}): InterchangeTransferGuide {
  const { fromLine, toLine, toLineHubSeq, alightingSeq } = params;
  const nextPlatform = resolvePlatformForLeg({
    stationId: 'district-court',
    lineId: toLine,
    boardingSeq: toLineHubSeq,
    alightingSeq,
  });

  const floorMeta = (line: MetroLineId) => {
    if (line === 'aqua') return { code: 'L+2', label: 'Top Floor · Elevated Blue Line (+2)' };
    if (line === 'purple') return { code: 'L-2', label: 'Underground Floor · Deep Purple Line (-33m)' };
    return { code: 'L+1', label: 'Middle Floor · Pink Line Skywalk (+1)' };
  };

  const from = floorMeta(fromLine);
  const to = floorMeta(toLine);
  const separateTicketRequired = fromLine === 'pink' || toLine === 'pink';

  if (fromLine === 'aqua' && toLine === 'purple') {
    return {
      hubStationId: 'district-court',
      hubStationName: 'District Court Interchange',
      fromLine,
      toLine,
      fromFloorCode: from.code,
      fromFloorLabel: from.label,
      toFloorCode: to.code,
      toFloorLabel: to.label,
      verticalDirection: 'DOWN',
      headline: 'Go DOWN from Top Floor (+2) to Underground Purple Line (-33m)',
      stepByStep: [
        'Alight on Top Floor (Elevated Blue Line Level +2) and follow Purple Line transfer signs.',
        'Take the escalator or lift DOWN to Middle Concourse (L+1), staying inside the paid zone (same Maha Metro ticket).',
        'Continue DOWN two long escalator banks (or Lifts 1–4) into the sunlit 33m underground atrium to Level -2.',
        `Board Platform ${nextPlatform.platformNumber} (${nextPlatform.directionCompass} · Towards ${nextPlatform.towards}).`,
      ],
      escalatorLiftNote: '18 escalators & 8 lifts connect Top Floor directly down to Underground Purple platforms.',
      separateTicketRequired: false,
      nextPlatform,
    };
  }

  if (fromLine === 'purple' && toLine === 'aqua') {
    return {
      hubStationId: 'district-court',
      hubStationName: 'District Court Interchange',
      fromLine,
      toLine,
      fromFloorCode: from.code,
      fromFloorLabel: from.label,
      toFloorCode: to.code,
      toFloorLabel: to.label,
      verticalDirection: 'UP',
      headline: 'Go UP from Underground (-33m) to Top Floor Blue Line (+2)',
      stepByStep: [
        'Alight on Underground Level -2 (Purple Line) and follow Blue/Aqua Line transfer boards.',
        'Take the long escalators or Lifts 1–4 UP through the sunlit skylight atrium to Middle Concourse (same Maha Metro ticket).',
        'Take the next escalator/lift UP to Top Floor (Elevated Level +2, Blue Line).',
        `Board Platform ${nextPlatform.platformNumber} (${nextPlatform.directionCompass} · Towards ${nextPlatform.towards}).`,
      ],
      escalatorLiftNote: 'Stay inside paid gates — same Maha Metro QR/card works across Purple and Blue lines.',
      separateTicketRequired: false,
      nextPlatform,
    };
  }

  if (fromLine === 'pink' && toLine === 'aqua') {
    return {
      hubStationId: 'district-court',
      hubStationName: 'District Court Interchange',
      fromLine,
      toLine,
      fromFloorCode: from.code,
      fromFloorLabel: from.label,
      toFloorCode: to.code,
      toFloorLabel: to.label,
      verticalDirection: 'SKYWALK_UP',
      headline: 'Cross Mid-Level Skywalk (~150m) & Go UP to Top Floor Blue Line (+2)',
      stepByStep: [
        'Exit Pink Line terminal AFC gates onto the Middle Floor pedestrian skywalk.',
        'Walk ~150m across the covered skywalk into District Court Maha Metro Concourse and purchase a separate Maha Metro ticket.',
        'After security & AFC gates, take the escalator or lift UP to Top Floor (Elevated Level +2, Blue Line).',
        `Board Platform ${nextPlatform.platformNumber} (${nextPlatform.directionCompass} · Towards ${nextPlatform.towards}).`,
      ],
      escalatorLiftNote: 'Separate ticket required between Line 3 (Pink) and Maha Metro Blue Line.',
      separateTicketRequired: true,
      nextPlatform,
    };
  }

  if (fromLine === 'pink' && toLine === 'purple') {
    return {
      hubStationId: 'district-court',
      hubStationName: 'District Court Interchange',
      fromLine,
      toLine,
      fromFloorCode: from.code,
      fromFloorLabel: from.label,
      toFloorCode: to.code,
      toFloorLabel: to.label,
      verticalDirection: 'SKYWALK_DOWN',
      headline: 'Cross Mid-Level Skywalk (~150m) & Go DOWN to Underground Purple (-33m)',
      stepByStep: [
        'Exit Pink Line terminal AFC gates onto the Middle Floor pedestrian skywalk.',
        'Walk ~150m across the skywalk into District Court Maha Metro Concourse and purchase a separate Maha Metro ticket.',
        'After security & AFC gates, take escalators or Lifts 1–4 DOWN 33m through the skylight atrium to Underground Level -2.',
        `Board Platform ${nextPlatform.platformNumber} (${nextPlatform.directionCompass} · Towards ${nextPlatform.towards}).`,
      ],
      escalatorLiftNote: 'Separate ticket required between Line 3 (Pink) and Maha Metro Purple Line.',
      separateTicketRequired: true,
      nextPlatform,
    };
  }

  if (fromLine === 'aqua' && toLine === 'pink') {
    return {
      hubStationId: 'district-court',
      hubStationName: 'District Court Interchange',
      fromLine,
      toLine,
      fromFloorCode: from.code,
      fromFloorLabel: from.label,
      toFloorCode: to.code,
      toFloorLabel: to.label,
      verticalDirection: 'SKYWALK_DOWN',
      headline: 'Go DOWN from Top Floor (+2) to Middle Concourse & Cross Pink Skywalk',
      stepByStep: [
        'Alight on Top Floor (Elevated Blue Line Level +2) and go DOWN via escalator/lift to Middle Concourse.',
        'Exit Maha Metro AFC gates and follow Pink Line (Hinjawadi) skywalk signs (~150m covered footbridge).',
        'Purchase a separate Pink Line (Line 3) ticket at the terminal concourse.',
        `Board Platform ${nextPlatform.platformNumber} (${nextPlatform.directionCompass} · Towards ${nextPlatform.towards}).`,
      ],
      escalatorLiftNote: 'Separate ticket required when transferring from Blue Line to Pink Line (Line 3).',
      separateTicketRequired: true,
      nextPlatform,
    };
  }

  // purple -> pink
  return {
    hubStationId: 'district-court',
    hubStationName: 'District Court Interchange',
    fromLine,
    toLine,
    fromFloorCode: from.code,
    fromFloorLabel: from.label,
    toFloorCode: to.code,
    toFloorLabel: to.label,
    verticalDirection: 'SKYWALK_UP',
    headline: 'Go UP from Underground (-33m) to Middle Concourse & Cross Pink Skywalk',
    stepByStep: [
      'Alight on Underground Level -2 (Purple Line) and take escalators or Lifts 1–4 UP 33m to Middle Concourse.',
      'Exit Maha Metro AFC gates and walk ~150m across the signed Pink Line (Hinjawadi) pedestrian skywalk.',
      'Purchase a separate Pink Line (Line 3) ticket at the Line 3 terminal.',
      `Board Platform ${nextPlatform.platformNumber} (${nextPlatform.directionCompass} · Towards ${nextPlatform.towards}).`,
    ],
    escalatorLiftNote: 'Separate ticket required when transferring from Purple Line to Pink Line (Line 3).',
    separateTicketRequired: true,
    nextPlatform,
  };
}

/**
 * Compact, high-density station interior & floor architecture context block for Gemini Vision & Live AI.
 */
export function buildCameraArchitecturePromptContext(params: {
  nearestStationId?: string | null;
  nearestStationName?: string | null;
  nearestLineId?: MetroLineId | null;
  activeTripSummary?: string | null;
}): string {
  const { nearestStationId, nearestStationName, nearestLineId, activeTripSummary } = params;
  const activeProfile =
    nearestStationId && nearestStationName
      ? getStationArchitecture(nearestStationId, nearestStationName, nearestLineId || 'aqua')
      : null;

  const dcProfile = getStationArchitecture('district-court', 'District Court', 'aqua');

  const stationLines = activeProfile
    ? [
        `NEAREST GPS STATION: ${nearestStationName} (${activeProfile.structureType})`,
        `SUMMARY: ${activeProfile.architectureSummary}`,
        'FLOORS AT THIS STATION:',
        ...activeProfile.floors.map(
          (f) => `  - ${f.levelCode} (${f.label}): ${f.purpose}. Visual cues: ${f.visualCues.join('; ')}. Vertical links: ${f.verticalLinks}.`
        ),
        `LIFTS/ESCALATORS: ${activeProfile.liftEscalatorNote}`,
      ].join('\n')
    : 'NEAREST GPS STATION: Unknown — identify station & floor visually from signboards, stripe colors (Blue/Aqua, Purple, Pink), Platform Screen Doors, skylight atrium, AFC gates, or elevated viaduct canopy.';

  return [
    '=== PUNE METRO ARCHITECTURE & FLOOR RECOGNITION GUIDE ===',
    stationLines,
    '',
    'DISTRICT COURT (CIVIL COURT) 3-LEVEL INTERCHANGE REFERENCE:',
    ...dcProfile.floors.map(
      (f) => `  - ${f.levelCode} ${f.label}: ${f.purpose}. Cues: ${f.visualCues.join(', ')}.`
    ),
    '',
    'PLATFORM 1 vs PLATFORM 2 DIRECTION RULES:',
    '  - Blue Line (Aqua): Platform 1 = Towards Ramwadi (Eastbound, right side ascending); Platform 2 = Towards Vanaz (Westbound, left side ascending).',
    '  - Purple Line: Platform 1 = Towards Swargate (Southbound, right side); Platform 2 = Towards PCMC (Northbound, left side).',
    '  - Pink Line (Line 3): Platform 1 = Towards District Court (Eastbound); Platform 2 = Towards Hinjawadi Maan (Westbound). (At District Court terminal, departures to Hinjawadi Maan leave from Platform 1 via Mid-Level Skywalk).',
    activeTripSummary ? `\nACTIVE RIDER TRIP CONTEXT: ${activeTripSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
