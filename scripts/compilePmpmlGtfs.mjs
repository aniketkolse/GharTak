import fs from 'fs';
import path from 'path';
import readline from 'readline';

const ASSETS_DIR = path.resolve(process.cwd(), 'public/assets/aistudio');
const OUT_DIR = path.resolve(process.cwd(), 'server/data');

function parseHmsToMinutes(hms) {
  if (!hms) return null;
  const parts = hms.trim().split(':');
  if (parts.length < 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  const s = parts[2] ? Number(parts[2]) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m + (Number.isFinite(s) ? s / 60 : 0);
}

function perpDistSq(pt, lineStart, lineEnd) {
  const [px, py] = pt;
  const [ax, ay] = lineStart;
  const [bx, by] = lineEnd;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

function simplifyShape(points, tolerance = 0.00018) {
  if (!Array.isArray(points) || points.length <= 2) return points;
  const tolSq = tolerance * tolerance;
  const stack = [[0, points.length - 1]];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;

  while (stack.length > 0) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDistSq = 0;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = perpDistSq(points[i], points[start], points[end]);
      if (d > maxDistSq) {
        maxDistSq = d;
        maxIdx = i;
      }
    }
    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < points.length; i++) {
    if (keep[i]) {
      out.push([
        Math.round(points[i][0] * 100000) / 100000,
        Math.round(points[i][1] * 100000) / 100000,
      ]);
    }
  }
  return out;
}

async function readLines(filePath, onLine) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let isFirst = true;
  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;
    if (isFirst) {
      isFirst = false;
      continue;
    }
    onLine(line);
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const stops = {};
  await readLines(path.join(ASSETS_DIR, 'stops_131892cc.txt'), (line) => {
    const [stopId, stopName, latStr, lngStr] = line.split(',');
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!stopId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    stops[stopId] = {
      id: stopId,
      name: stopName || stopId,
      lat: Math.round(lat * 1000000) / 1000000,
      lng: Math.round(lng * 1000000) / 1000000,
    };
  });
  console.log(`Loaded ${Object.keys(stops).length} stops`);

  const routesRaw = {};
  await readLines(path.join(ASSETS_DIR, 'routes_fe50bf51.txt'), (line) => {
    const [routeId, agencyId, shortName, longName, routeType] = line.split(',');
    if (!routeId) return;
    routesRaw[routeId] = {
      routeId,
      agencyId: agencyId || 'PMPML',
      routeNumber: shortName || routeId,
      longName: longName || shortName || routeId,
      routeType: Number(routeType) || 3,
    };
  });
  console.log(`Loaded ${Object.keys(routesRaw).length} route definitions`);

  const tripsById = {};
  const canonicalTripByRoute = {};
  const tripsPerRoute = {};
  await readLines(path.join(ASSETS_DIR, 'trips_c58ff30d.txt'), (line) => {
    const [routeId, serviceId, tripId, headsign, directionId, shapeId] = line.split(',');
    if (!routeId || !tripId) return;
    tripsById[tripId] = {
      routeId,
      serviceId: serviceId || 'WEEKDAY',
      tripId,
      headsign: headsign || '',
      directionId: Number(directionId) || 0,
      shapeId: shapeId || '',
    };
    if (!tripsPerRoute[routeId]) tripsPerRoute[routeId] = [];
    tripsPerRoute[routeId].push(tripId);
    if (!canonicalTripByRoute[routeId]) {
      canonicalTripByRoute[routeId] = tripId;
    }
  });
  console.log(`Loaded ${Object.keys(tripsById).length} trips`);

  const tripStartMin = {};
  const tripEndMin = {};
  const canonicalStopsByTrip = {};
  const canonicalTripSet = new Set(Object.values(canonicalTripByRoute));

  await readLines(path.join(ASSETS_DIR, 'stop_times_142c54d6.txt'), (line) => {
    const [tripId, arrStr, depStr, stopId, seqStr] = line.split(',');
    if (!tripId || !stopId) return;
    const depMin = parseHmsToMinutes(depStr || arrStr);
    const seq = Number(seqStr);
    if (depMin !== null) {
      if (tripStartMin[tripId] === undefined || depMin < tripStartMin[tripId]) {
        tripStartMin[tripId] = depMin;
      }
      if (tripEndMin[tripId] === undefined || depMin > tripEndMin[tripId]) {
        tripEndMin[tripId] = depMin;
      }
    }
    if (canonicalTripSet.has(tripId)) {
      if (!canonicalStopsByTrip[tripId]) canonicalStopsByTrip[tripId] = [];
      canonicalStopsByTrip[tripId].push({
        stopId,
        seq: Number.isFinite(seq) ? seq : canonicalStopsByTrip[tripId].length + 1,
        depMin: depMin ?? 0,
      });
    }
  });
  console.log(`Processed stop_times for ${Object.keys(tripStartMin).length} trips`);

  const rawShapes = {};
  await readLines(path.join(ASSETS_DIR, 'shapes_71c4b0de.txt'), (line) => {
    const [shapeId, latStr, lngStr, seqStr] = line.split(',');
    const lat = Number(latStr);
    const lng = Number(lngStr);
    const seq = Number(seqStr);
    if (!shapeId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (!rawShapes[shapeId]) rawShapes[shapeId] = [];
    rawShapes[shapeId].push({ lat, lng, seq: Number.isFinite(seq) ? seq : 0 });
  });

  const simplifiedShapes = {};
  for (const [shapeId, pts] of Object.entries(rawShapes)) {
    pts.sort((a, b) => a.seq - b.seq);
    const coords = pts.map((p) => [p.lat, p.lng]);
    simplifiedShapes[shapeId] = simplifyShape(coords);
  }
  console.log(`Simplified ${Object.keys(simplifiedShapes).length} shapes`);

  const routesById = {};
  const indexRoutes = [];

  for (const [routeId, meta] of Object.entries(routesRaw)) {
    const canonTripId = canonicalTripByRoute[routeId];
    if (!canonTripId) continue;
    const tripMeta = tripsById[canonTripId];
    const stopList = (canonicalStopsByTrip[canonTripId] || []).sort((a, b) => a.seq - b.seq);
    if (stopList.length < 2) continue;

    const baseDep = stopList[0].depMin;
    const stopIds = [];
    const stopOffsetsMin = [];
    for (const st of stopList) {
      if (!stops[st.stopId]) continue;
      stopIds.push(st.stopId);
      stopOffsetsMin.push(Math.max(0, Math.round((st.depMin - baseDep) * 10) / 10));
    }
    if (stopIds.length < 2) continue;

    const allTripIds = tripsPerRoute[routeId] || [];
    const departuresMin = [];
    let durationSum = 0;
    let durationCount = 0;
    for (const tid of allTripIds) {
      const s = tripStartMin[tid];
      const e = tripEndMin[tid];
      if (s !== undefined) {
        departuresMin.push(Math.round(s));
        if (e !== undefined && e > s) {
          durationSum += e - s;
          durationCount += 1;
        }
      }
    }
    departuresMin.sort((a, b) => a - b);
    const avgDurationMin =
      durationCount > 0
        ? Math.max(8, Math.round(durationSum / durationCount))
        : Math.max(10, Math.round(stopOffsetsMin[stopOffsetsMin.length - 1] || 30));

    let frequencyMin = 25;
    if (departuresMin.length >= 2) {
      const diffs = [];
      for (let i = 1; i < departuresMin.length; i++) {
        const d = departuresMin[i] - departuresMin[i - 1];
        if (d > 2 && d <= 180) diffs.push(d);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        frequencyMin = Math.max(5, Math.round(diffs[Math.floor(diffs.length / 2)]));
      }
    }

    let shape = simplifiedShapes[tripMeta.shapeId] || [];
    if (shape.length < 2) {
      shape = stopIds.map((sid) => [stops[sid].lat, stops[sid].lng]);
    }

    const dirLabel = tripMeta.directionId === 1 || /\(DOWN\)/i.test(meta.longName) ? 'DOWN' : 'UP';
    const isMetroFeeder = /F|MS-|METRO|FEEDER|SHUTTLE/i.test(meta.routeNumber) || /metro/i.test(meta.longName);

    routesById[routeId] = {
      routeId,
      routeNumber: meta.routeNumber,
      longName: meta.longName,
      headsign: tripMeta.headsign || meta.longName,
      direction: dirLabel,
      isMetroFeeder,
      frequencyMin,
      durationMin: avgDurationMin,
      departuresMin,
      stopIds,
      stopOffsetsMin,
      shape,
    };

    indexRoutes.push({
      routeId,
      routeNumber: meta.routeNumber,
      routeName: meta.longName,
      headsign: tripMeta.headsign || meta.longName,
      direction: dirLabel,
      isMetroFeeder,
      frequencyMin,
      stopIds,
    });
  }

  const compiledOut = {
    generatedAt: new Date().toISOString(),
    source: 'Official PMPML GTFS (8-file dataset)',
    stopsCount: Object.keys(stops).length,
    routesCount: Object.keys(routesById).length,
    stops,
    routesById,
  };

  const indexOut = {
    generatedAt: new Date().toISOString(),
    source: 'Official PMPML GTFS (8-file dataset)',
    stops,
    routes: indexRoutes,
  };

  const compiledPath = path.join(OUT_DIR, 'pmpml_gtfs_compiled.json');
  const indexPath = path.join(OUT_DIR, 'pmpml_gtfs_index.json');
  fs.writeFileSync(compiledPath, JSON.stringify(compiledOut));
  fs.writeFileSync(indexPath, JSON.stringify(indexOut));

  const compiledMb = (fs.statSync(compiledPath).size / (1024 * 1024)).toFixed(2);
  const indexMb = (fs.statSync(indexPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Done! routes=${Object.keys(routesById).length}, stops=${Object.keys(stops).length}`);
  console.log(`pmpml_gtfs_compiled.json: ${compiledMb} MB`);
  console.log(`pmpml_gtfs_index.json: ${indexMb} MB`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
