import zlib from 'node:zlib';
import * as turf from '@turf/turf';
import type { AoiPolygonGeometry, NormalizedAoi } from './satelliteTypes';

export const MAX_AOI_AREA_KM2 = 2500;
export const MIN_AOI_AREA_KM2 = 0.001;
export const MAX_RASTER_DIM_PX = 1024;

export function selectUtmEpsg(lat: number, lon: number): { epsg: number; label: string } {
  const normalizedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
  const zone = Math.min(60, Math.max(1, Math.floor((normalizedLon + 180) / 6) + 1));
  const isNorth = lat >= 0;
  const epsg = (isNorth ? 32600 : 32700) + zone;
  return {
    epsg,
    label: `WGS 84 / UTM zone ${zone}${isNorth ? 'N' : 'S'} (EPSG:${epsg})`,
  };
}

function validateCoordinatePair(coord: unknown): [number, number] {
  if (!Array.isArray(coord) || coord.length < 2) {
    throw new Error('GeoJSON coordinate pair must be [longitude, latitude].');
  }
  const lon = Number(coord[0]);
  const lat = Number(coord[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    throw new Error('AOI coordinates must be finite numeric values.');
  }
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
    throw new Error(`AOI coordinate (${lon}, ${lat}) is outside valid WGS84 bounds.`);
  }
  return [lon, lat];
}

function closeRing(ring: [number, number][]): [number, number][] {
  if (ring.length < 3) {
    throw new Error('AOI polygon ring requires at least 3 distinct vertices.');
  }
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    return [...ring, [first[0], first[1]]];
  }
  return ring;
}

export function normalizeAndValidateAoi(input: {
  bbox?: [number, number, number, number];
  aoiGeoJson?: unknown;
  label?: string;
}): NormalizedAoi {
  let geometry: AoiPolygonGeometry | null = null;

  if (input.aoiGeoJson !== undefined && input.aoiGeoJson !== null) {
    const raw =
      typeof input.aoiGeoJson === 'string' ? (JSON.parse(input.aoiGeoJson) as Record<string, unknown>) : (input.aoiGeoJson as Record<string, unknown>);
    let targetGeom: Record<string, unknown> = raw;
    if (raw.type === 'Feature' && raw.geometry && typeof raw.geometry === 'object') {
      targetGeom = raw.geometry as Record<string, unknown>;
    } else if (raw.type === 'FeatureCollection' && Array.isArray(raw.features) && raw.features.length > 0) {
      const first = raw.features[0] as { geometry?: Record<string, unknown> };
      if (first?.geometry && typeof first.geometry === 'object') {
        targetGeom = first.geometry;
      }
    }

    if (targetGeom.type === 'Polygon' && Array.isArray(targetGeom.coordinates) && targetGeom.coordinates.length > 0) {
      const rings = (targetGeom.coordinates as unknown[][]).map((ring) => {
        if (!Array.isArray(ring)) throw new Error('Invalid Polygon coordinate ring.');
        return closeRing(ring.map(validateCoordinatePair));
      });
      geometry = { type: 'Polygon', coordinates: rings };
    } else if (
      targetGeom.type === 'MultiPolygon' &&
      Array.isArray(targetGeom.coordinates) &&
      targetGeom.coordinates.length > 0
    ) {
      const firstPoly = targetGeom.coordinates[0] as unknown[][];
      if (!Array.isArray(firstPoly) || firstPoly.length === 0) {
        throw new Error('MultiPolygon AOI is empty.');
      }
      const rings = firstPoly.map((ring) => closeRing(ring.map(validateCoordinatePair)));
      geometry = { type: 'Polygon', coordinates: rings };
    } else {
      throw new Error('AOI GeoJSON must be a Polygon, MultiPolygon, Feature, or FeatureCollection.');
    }
  } else if (Array.isArray(input.bbox) && input.bbox.length === 4) {
    const [minLon, minLat, maxLon, maxLat] = input.bbox.map(Number);
    if (
      !Number.isFinite(minLon) ||
      !Number.isFinite(minLat) ||
      !Number.isFinite(maxLon) ||
      !Number.isFinite(maxLat)
    ) {
      throw new Error('AOI bounding box values must be finite numbers.');
    }
    if (minLon < -180 || maxLon > 180 || minLat < -90 || maxLat > 90) {
      throw new Error('AOI bounding box exceeds valid WGS84 longitude/latitude bounds.');
    }
    if (minLon >= maxLon || minLat >= maxLat) {
      throw new Error('AOI bounding box requires minLon < maxLon and minLat < maxLat.');
    }
    geometry = {
      type: 'Polygon',
      coordinates: [
        [
          [minLon, minLat],
          [maxLon, minLat],
          [maxLon, maxLat],
          [minLon, maxLat],
          [minLon, minLat],
        ],
      ],
    };
  } else {
    throw new Error('Provide either a valid AOI bounding box [minLon, minLat, maxLon, maxLat] or GeoJSON Polygon.');
  }

  const feature = turf.polygon(geometry.coordinates);
  const kinks = turf.kinks(feature);
  if (kinks.features.length > 0) {
    throw new Error('AOI polygon contains self-intersections. Draw or supply a simple non-intersecting polygon.');
  }

  const bboxRaw = turf.bbox(feature);
  const bbox: [number, number, number, number] = [
    Number(bboxRaw[0].toFixed(6)),
    Number(bboxRaw[1].toFixed(6)),
    Number(bboxRaw[2].toFixed(6)),
    Number(bboxRaw[3].toFixed(6)),
  ];

  const geodesicAreaM2 = turf.area(feature);
  if (!Number.isFinite(geodesicAreaM2) || geodesicAreaM2 <= 0) {
    throw new Error('AOI polygon has zero geodesic area.');
  }

  const geodesicAreaKm2 = geodesicAreaM2 / 1_000_000;
  const geodesicAreaHa = geodesicAreaM2 / 10_000;

  if (geodesicAreaKm2 < MIN_AOI_AREA_KM2) {
    throw new Error(
      `AOI area (${geodesicAreaKm2.toFixed(5)} km²) is smaller than minimum supported area (${MIN_AOI_AREA_KM2} km²).`,
    );
  }
  if (geodesicAreaKm2 > MAX_AOI_AREA_KM2) {
    throw new Error(
      `AOI area (${geodesicAreaKm2.toFixed(2)} km²) exceeds maximum on-demand processing limit (${MAX_AOI_AREA_KM2} km²). Reduce AOI extent.`,
    );
  }

  const centroidPt = turf.centroid(feature);
  const [centLon, centLat] = centroidPt.geometry.coordinates;
  const utm = selectUtmEpsg(centLat, centLon);

  return {
    label: input.label?.trim().slice(0, 140) || `AOI (${centLat.toFixed(4)}, ${centLon.toFixed(4)})`,
    bbox,
    geometry,
    centroid: { lat: Number(centLat.toFixed(6)), lng: Number(centLon.toFixed(6)) },
    geodesicAreaM2: Number(geodesicAreaM2.toFixed(2)),
    geodesicAreaHa: Number(geodesicAreaHa.toFixed(4)),
    geodesicAreaKm2: Number(geodesicAreaKm2.toFixed(6)),
    utmEpsg: utm.epsg,
    utmZoneLabel: utm.label,
  };
}

/**
 * Estimates optimal output pixel dimensions (width, height) clamped to [64, maxDimPx]
 * preserving aspect ratio in meters at the AOI centroid latitude.
 */
export function computeTargetRasterDimensions(
  aoi: NormalizedAoi,
  resolutionM: number,
  maxDimPx = 512,
): { width: number; height: number; approxPixelWidthM: number; approxPixelHeightM: number } {
  const [minLon, minLat, maxLon, maxLat] = aoi.bbox;
  const midLatRad = (aoi.centroid.lat * Math.PI) / 180;
  const metersPerDegLat = 111_132.92;
  const metersPerDegLon = Math.max(10_000, 111_412.84 * Math.cos(midLatRad));

  const spanWidthM = Math.max(100, (maxLon - minLon) * metersPerDegLon);
  const spanHeightM = Math.max(100, (maxLat - minLat) * metersPerDegLat);

  const rawW = Math.round(spanWidthM / resolutionM);
  const rawH = Math.round(spanHeightM / resolutionM);

  const clampedMax = Math.min(MAX_RASTER_DIM_PX, Math.max(64, maxDimPx));
  const scale = Math.max(1, Math.max(rawW, rawH) / clampedMax);
  const width = Math.max(32, Math.min(clampedMax, Math.round(rawW / scale)));
  const height = Math.max(32, Math.min(clampedMax, Math.round(rawH / scale)));

  return {
    width,
    height,
    approxPixelWidthM: spanWidthM / width,
    approxPixelHeightM: spanHeightM / height,
  };
}

/**
 * Point-in-polygon mask on a raster grid covering aoi.bbox so pixels outside an irregular
 * polygon inside its bounding box are never counted in AOI statistics.
 */
export function buildAoiRasterInclusionMask(
  aoi: NormalizedAoi,
  width: number,
  height: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const [minLon, minLat, maxLon, maxLat] = aoi.bbox;
  const ring = aoi.geometry.coordinates[0];

  // Fast path if polygon is an axis-aligned rectangle matching bbox
  if (
    ring.length === 5 &&
    ring.every(
      ([lon, lat]) =>
        (Math.abs(lon - minLon) < 1e-6 || Math.abs(lon - maxLon) < 1e-6) &&
        (Math.abs(lat - minLat) < 1e-6 || Math.abs(lat - maxLat) < 1e-6),
    )
  ) {
    mask.fill(1);
    return mask;
  }

  const poly = turf.polygon(aoi.geometry.coordinates);
  const dx = (maxLon - minLon) / width;
  const dy = (maxLat - minLat) / height;

  for (let row = 0; row < height; row++) {
    const lat = maxLat - (row + 0.5) * dy;
    for (let col = 0; col < width; col++) {
      const lon = minLon + (col + 0.5) * dx;
      if (turf.booleanPointInPolygon([lon, lat], poly)) {
        mask[row * width + col] = 1;
      }
    }
  }
  return mask;
}

/* ==========================================================================
   Pure-TypeScript PNG Encoder (RGBA -> image/png)
   ========================================================================== */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function encodeRgbaToPng(width: number, height: number, rgba: Uint8ClampedArray): Buffer {
  if (rgba.length !== width * height * 4) {
    throw new Error(`PNG encoder expected ${width * height * 4} bytes, received ${rgba.length}.`);
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA color type
  ihdr[10] = 0; // deflate compression
  ihdr[11] = 0; // adaptive filter
  ihdr[12] = 0; // no interlace

  const stride = width * 4;
  const rawScanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const destRow = y * (stride + 1);
    rawScanlines[destRow] = 0; // Filter type 0 (None)
    const srcStart = y * stride;
    rawScanlines.set(rgba.subarray(srcStart, srcStart + stride), destRow + 1);
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 6 });
  const iend = Buffer.alloc(0);

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', iend),
  ]);
}

/* ==========================================================================
   Pure-TypeScript GeoTIFF Reader & Writer (FLOAT32 & UINT8/16 Strips/Tiles)
   ========================================================================== */

export interface DecodedGeoTiffRaster {
  width: number;
  height: number;
  samplesPerPixel: number;
  /** Per-band Float32Array of length width * height */
  bands: Float32Array[];
  bbox?: [number, number, number, number];
}

function readTiffTagValues(
  buf: Buffer,
  le: boolean,
  typeId: number,
  count: number,
  valueOrOffsetBuf: Buffer,
): number[] {
  const typeSizes: Record<number, number> = {
    1: 1, // BYTE
    2: 1, // ASCII
    3: 2, // SHORT
    4: 4, // LONG
    5: 8, // RATIONAL
    6: 1, // SBYTE
    8: 2, // SSHORT
    9: 4, // SLONG
    11: 4, // FLOAT
    12: 8, // DOUBLE
  };
  const elemSize = typeSizes[typeId] ?? 1;
  const totalBytes = elemSize * count;
  const offset =
    totalBytes <= 4
      ? 0
      : le
        ? valueOrOffsetBuf.readUInt32LE(0)
        : valueOrOffsetBuf.readUInt32BE(0);
  const src = totalBytes <= 4 ? valueOrOffsetBuf : buf;

  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const pos = offset + i * elemSize;
    if (pos + elemSize > src.length) break;
    switch (typeId) {
      case 1:
        out.push(src.readUInt8(pos));
        break;
      case 3:
        out.push(le ? src.readUInt16LE(pos) : src.readUInt16BE(pos));
        break;
      case 4:
        out.push(le ? src.readUInt32LE(pos) : src.readUInt32BE(pos));
        break;
      case 11:
        out.push(le ? src.readFloatLE(pos) : src.readFloatBE(pos));
        break;
      case 12:
        out.push(le ? src.readDoubleLE(pos) : src.readDoubleBE(pos));
        break;
      default:
        out.push(le ? src.readUInt32LE(pos) : src.readUInt32BE(pos));
        break;
    }
  }
  return out;
}

function decompressTiffBlock(raw: Buffer, compression: number): Buffer {
  if (compression === 1) return raw; // Uncompressed
  if (compression === 8 || compression === 32946) {
    return zlib.inflateSync(raw);
  }
  if (compression === 32773) {
    // PackBits
    const out: number[] = [];
    let i = 0;
    while (i < raw.length) {
      const n = raw.readInt8(i++);
      if (n >= 0) {
        const count = n + 1;
        for (let k = 0; k < count && i < raw.length; k++) out.push(raw[i++]);
      } else if (n !== -128) {
        const count = 1 - n;
        const val = raw[i++];
        for (let k = 0; k < count; k++) out.push(val);
      }
    }
    return Buffer.from(out);
  }
  throw new Error(`Unsupported GeoTIFF compression code: ${compression}`);
}

function applyTiffPredictor(
  raw: Buffer,
  predictor: number,
  blockWidth: number,
  blockHeight: number,
  samplesPerPixel: number,
  bytesPerSample: number,
  le: boolean,
): Buffer {
  if (predictor <= 1) return raw;
  const out = Buffer.from(raw);
  const rowBytes = blockWidth * samplesPerPixel * bytesPerSample;

  if (predictor === 2) {
    for (let r = 0; r < blockHeight; r++) {
      const rowStart = r * rowBytes;
      if (rowStart + rowBytes > out.length) break;
      if (bytesPerSample === 1) {
        for (let i = samplesPerPixel; i < blockWidth * samplesPerPixel; i++) {
          out[rowStart + i] = (out[rowStart + i] + out[rowStart + i - samplesPerPixel]) & 0xff;
        }
      } else if (bytesPerSample === 2) {
        const count = blockWidth * samplesPerPixel;
        for (let i = samplesPerPixel; i < count; i++) {
          const curPos = rowStart + i * 2;
          const prevPos = rowStart + (i - samplesPerPixel) * 2;
          const cur = le ? out.readUInt16LE(curPos) : out.readUInt16BE(curPos);
          const prev = le ? out.readUInt16LE(prevPos) : out.readUInt16BE(prevPos);
          const val = (cur + prev) & 0xffff;
          if (le) out.writeUInt16LE(val, curPos);
          else out.writeUInt16BE(val, curPos);
        }
      }
    }
    return out;
  }

  if (predictor === 3) {
    const rowSamples = blockWidth * samplesPerPixel;
    const unshuffled = Buffer.alloc(out.length);
    for (let r = 0; r < blockHeight; r++) {
      const rowStart = r * rowBytes;
      if (rowStart + rowBytes > out.length) break;
      const tmp = Buffer.from(out.subarray(rowStart, rowStart + rowBytes));
      // Horizontal byte differencing across the entire row first
      for (let i = samplesPerPixel; i < rowBytes; i++) {
        tmp[i] = (tmp[i] + tmp[i - samplesPerPixel]) & 0xff;
      }
      // Byte plane unshuffle (TIFF Tech Note 3 stores MSB bytes first across the row)
      for (let i = 0; i < rowSamples; i++) {
        for (let b = 0; b < bytesPerSample; b++) {
          const srcByte = tmp[b * rowSamples + i];
          const destByteIdx = le
            ? rowStart + i * bytesPerSample + (bytesPerSample - 1 - b)
            : rowStart + i * bytesPerSample + b;
          unshuffled[destByteIdx] = srcByte;
        }
      }
    }
    return unshuffled;
  }

  throw new Error(`Unsupported GeoTIFF predictor code: ${predictor}`);
}

export function decodeGeoTiff(buffer: Buffer): DecodedGeoTiffRaster {
  if (buffer.length < 16) {
    throw new Error('Invalid GeoTIFF buffer (too short).');
  }
  const endianTag = buffer.toString('ascii', 0, 2);
  if (endianTag !== 'II' && endianTag !== 'MM') {
    throw new Error('Buffer is not a valid TIFF/GeoTIFF file (missing II/MM header).');
  }
  const le = endianTag === 'II';
  const magic = le ? buffer.readUInt16LE(2) : buffer.readUInt16BE(2);
  if (magic !== 42) {
    throw new Error(`Unsupported TIFF magic number (${magic}; BigTIFF not supported for on-demand tiles).`);
  }

  const ifdOffset = le ? buffer.readUInt32LE(4) : buffer.readUInt32BE(4);
  const entryCount = le ? buffer.readUInt16LE(ifdOffset) : buffer.readUInt16BE(ifdOffset);

  const tags = new Map<number, number[]>();
  for (let i = 0; i < entryCount; i++) {
    const entryPos = ifdOffset + 2 + i * 12;
    const tagId = le ? buffer.readUInt16LE(entryPos) : buffer.readUInt16BE(entryPos);
    const typeId = le ? buffer.readUInt16LE(entryPos + 2) : buffer.readUInt16BE(entryPos + 2);
    const count = le ? buffer.readUInt32LE(entryPos + 4) : buffer.readUInt32BE(entryPos + 4);
    const valBuf = buffer.subarray(entryPos + 8, entryPos + 12);
    tags.set(tagId, readTiffTagValues(buffer, le, typeId, count, valBuf));
  }

  const width = tags.get(256)?.[0] ?? 0;
  const height = tags.get(257)?.[0] ?? 0;
  const bitsPerSampleArr = tags.get(258) ?? [8];
  const compression = tags.get(259)?.[0] ?? 1;
  const samplesPerPixel = tags.get(277)?.[0] ?? bitsPerSampleArr.length;
  const rowsPerStrip = tags.get(278)?.[0] ?? height;
  const planarConfig = tags.get(284)?.[0] ?? 1; // 1 = chunky, 2 = planar
  const predictor = tags.get(317)?.[0] ?? 1; // 1 = none, 2 = horizontal diff, 3 = floating-point
  const sampleFormatArr = tags.get(339) ?? [1]; // 1 = uint, 3 = float

  if (width <= 0 || height <= 0) {
    throw new Error('GeoTIFF missing ImageWidth or ImageLength.');
  }

  const bitsPerSample = bitsPerSampleArr[0];
  const sampleFormat = sampleFormatArr[0];
  const bytesPerSample = bitsPerSample / 8;

  const bands = Array.from({ length: samplesPerPixel }, () => new Float32Array(width * height));

  const readSampleValue = (block: Buffer, offset: number): number => {
    if (sampleFormat === 3 && bitsPerSample === 32) {
      return le ? block.readFloatLE(offset) : block.readFloatBE(offset);
    }
    if (bitsPerSample === 16) {
      return le ? block.readUInt16LE(offset) : block.readUInt16BE(offset);
    }
    if (bitsPerSample === 8) {
      return block.readUInt8(offset);
    }
    throw new Error(`Unsupported GeoTIFF sample layout (bits=${bitsPerSample}, format=${sampleFormat}).`);
  };

  const stripOffsets = tags.get(273);
  const stripByteCounts = tags.get(279);
  const tileWidth = tags.get(322)?.[0];
  const tileLength = tags.get(323)?.[0];
  const tileOffsets = tags.get(324);
  const tileByteCounts = tags.get(325);

  if (stripOffsets && stripByteCounts) {
    let currentRow = 0;
    let currentBandPlanar = 0;
    for (let s = 0; s < stripOffsets.length; s++) {
      const slice = buffer.subarray(stripOffsets[s], stripOffsets[s] + stripByteCounts[s]);
      const rowsInStrip = Math.min(rowsPerStrip, height - currentRow);
      const effectiveSpp = planarConfig === 1 ? samplesPerPixel : 1;
      const raw = applyTiffPredictor(
        decompressTiffBlock(slice, compression),
        predictor,
        width,
        rowsInStrip,
        effectiveSpp,
        bytesPerSample,
        le,
      );
      if (planarConfig === 1) {
        for (let r = 0; r < rowsInStrip; r++) {
          const y = currentRow + r;
          for (let x = 0; x < width; x++) {
            for (let b = 0; b < samplesPerPixel; b++) {
              const byteIdx = ((r * width + x) * samplesPerPixel + b) * bytesPerSample;
              if (byteIdx + bytesPerSample <= raw.length) {
                bands[b][y * width + x] = readSampleValue(raw, byteIdx);
              }
            }
          }
        }
        currentRow += rowsInStrip;
      } else {
        for (let r = 0; r < rowsInStrip; r++) {
          const y = currentRow + r;
          for (let x = 0; x < width; x++) {
            const byteIdx = (r * width + x) * bytesPerSample;
            if (byteIdx + bytesPerSample <= raw.length) {
              bands[currentBandPlanar][y * width + x] = readSampleValue(raw, byteIdx);
            }
          }
        }
        currentRow += rowsInStrip;
        if (currentRow >= height) {
          currentRow = 0;
          currentBandPlanar++;
        }
      }
    }
  } else if (tileWidth && tileLength && tileOffsets && tileByteCounts) {
    const tilesAcross = Math.ceil(width / tileWidth);
    const tilesDown = Math.ceil(height / tileLength);
    const tilesPerBand = tilesAcross * tilesDown;
    for (let t = 0; t < tileOffsets.length; t++) {
      const slice = buffer.subarray(tileOffsets[t], tileOffsets[t] + tileByteCounts[t]);
      const effectiveSpp = planarConfig === 1 ? samplesPerPixel : 1;
      const raw = applyTiffPredictor(
        decompressTiffBlock(slice, compression),
        predictor,
        tileWidth,
        tileLength,
        effectiveSpp,
        bytesPerSample,
        le,
      );
      const bandBase = planarConfig === 2 ? Math.floor(t / tilesPerBand) : 0;
      const localIdx = planarConfig === 2 ? t % tilesPerBand : t;
      const tx = localIdx % tilesAcross;
      const ty = Math.floor(localIdx / tilesAcross);
      for (let r = 0; r < tileLength; r++) {
        const y = ty * tileLength + r;
        if (y >= height) continue;
        for (let c = 0; c < tileWidth; c++) {
          const x = tx * tileWidth + c;
          if (x >= width) continue;
          if (planarConfig === 1) {
            for (let b = 0; b < samplesPerPixel; b++) {
              const byteIdx = ((r * tileWidth + c) * samplesPerPixel + b) * bytesPerSample;
              if (byteIdx + bytesPerSample <= raw.length) {
                bands[b][y * width + x] = readSampleValue(raw, byteIdx);
              }
            }
          } else {
            const byteIdx = (r * tileWidth + c) * bytesPerSample;
            if (byteIdx + bytesPerSample <= raw.length) {
              bands[bandBase][y * width + x] = readSampleValue(raw, byteIdx);
            }
          }
        }
      }
    }
  } else {
    throw new Error('GeoTIFF has neither strip nor tile data blocks.');
  }

  let bbox: [number, number, number, number] | undefined;
  const pixelScale = tags.get(33550);
  const tiepoint = tags.get(33922);
  if (pixelScale && pixelScale.length >= 2 && tiepoint && tiepoint.length >= 6) {
    const scaleX = pixelScale[0];
    const scaleY = pixelScale[1];
    const tieLon = tiepoint[3] - tiepoint[0] * scaleX;
    const tieLat = tiepoint[4] + tiepoint[1] * scaleY;
    bbox = [tieLon, tieLat - height * scaleY, tieLon + width * scaleX, tieLat];
  }

  return { width, height, samplesPerPixel, bands, bbox };
}

/**
 * Encodes multi-band Float32 pixels as a standards-compliant GeoTIFF (WGS84 EPSG:4326 tags)
 * for scientific export or deterministic test fixture generation.
 */
export function encodeFloat32GeoTiff(options: {
  width: number;
  height: number;
  bands: Float32Array[];
  bbox: [number, number, number, number];
}): Buffer {
  const { width, height, bands, bbox } = options;
  const samplesPerPixel = bands.length;
  const pixelCount = width * height;
  const dataByteLen = pixelCount * samplesPerPixel * 4;

  // Layout: Header (8) + PixelData (dataByteLen) + ExtraTagValues + IFD
  const pixelOffset = 8;
  const pixelBuf = Buffer.alloc(dataByteLen);
  for (let i = 0; i < pixelCount; i++) {
    for (let b = 0; b < samplesPerPixel; b++) {
      const val = bands[b][i];
      pixelBuf.writeFloatLE(val, (i * samplesPerPixel + b) * 4);
    }
  }

  const bitsPerSampleBuf = Buffer.alloc(samplesPerPixel * 2);
  const sampleFormatBuf = Buffer.alloc(samplesPerPixel * 2);
  for (let b = 0; b < samplesPerPixel; b++) {
    bitsPerSampleBuf.writeUInt16LE(32, b * 2);
    sampleFormatBuf.writeUInt16LE(3, b * 2); // IEEE float
  }

  const [minLon, minLat, maxLon, maxLat] = bbox;
  const scaleX = (maxLon - minLon) / width;
  const scaleY = (maxLat - minLat) / height;

  const modelPixelScaleBuf = Buffer.alloc(24);
  modelPixelScaleBuf.writeDoubleLE(scaleX, 0);
  modelPixelScaleBuf.writeDoubleLE(scaleY, 8);
  modelPixelScaleBuf.writeDoubleLE(0, 16);

  const modelTiepointBuf = Buffer.alloc(48);
  modelTiepointBuf.writeDoubleLE(0, 0);
  modelTiepointBuf.writeDoubleLE(0, 8);
  modelTiepointBuf.writeDoubleLE(0, 16);
  modelTiepointBuf.writeDoubleLE(minLon, 24);
  modelTiepointBuf.writeDoubleLE(maxLat, 32);
  modelTiepointBuf.writeDoubleLE(0, 40);

  // GeoKeyDirectoryTag: Version 1, Rev 1.0, 3 keys (GTModelType=2 Geographic, GTRasterType=1 PixelIsArea, GeographicType=4326)
  const geoKeys = [1, 1, 0, 3, 1024, 0, 1, 2, 1025, 0, 1, 1, 2048, 0, 1, 4326];
  const geoKeyBuf = Buffer.alloc(geoKeys.length * 2);
  geoKeys.forEach((v, idx) => geoKeyBuf.writeUInt16LE(v, idx * 2));

  let cursor = pixelOffset + dataByteLen;
  const bitsOffset = cursor;
  if (samplesPerPixel > 2) cursor += bitsPerSampleBuf.length;
  const formatOffset = cursor;
  if (samplesPerPixel > 2) cursor += sampleFormatBuf.length;
  const scaleOffset = cursor;
  cursor += modelPixelScaleBuf.length;
  const tieOffset = cursor;
  cursor += modelTiepointBuf.length;
  const geoKeyOffset = cursor;
  cursor += geoKeyBuf.length;

  const ifdOffset = cursor;
  interface TagEntry {
    id: number;
    type: number;
    count: number;
    inlineVal?: number;
    offsetVal?: number;
  }

  const entries: TagEntry[] = [
    { id: 256, type: 4, count: 1, inlineVal: width },
    { id: 257, type: 4, count: 1, inlineVal: height },
    {
      id: 258,
      type: 3,
      count: samplesPerPixel,
      inlineVal: samplesPerPixel <= 2 ? (samplesPerPixel === 1 ? 32 : 0x00200020) : undefined,
      offsetVal: samplesPerPixel > 2 ? bitsOffset : undefined,
    },
    { id: 259, type: 3, count: 1, inlineVal: 1 }, // Uncompressed
    { id: 262, type: 3, count: 1, inlineVal: samplesPerPixel >= 3 ? 2 : 1 },
    { id: 273, type: 4, count: 1, inlineVal: pixelOffset }, // StripOffsets
    { id: 277, type: 3, count: 1, inlineVal: samplesPerPixel },
    { id: 278, type: 4, count: 1, inlineVal: height }, // RowsPerStrip
    { id: 279, type: 4, count: 1, inlineVal: dataByteLen }, // StripByteCounts
    { id: 284, type: 3, count: 1, inlineVal: 1 }, // Chunky
    {
      id: 339,
      type: 3,
      count: samplesPerPixel,
      inlineVal: samplesPerPixel <= 2 ? (samplesPerPixel === 1 ? 3 : 0x00030003) : undefined,
      offsetVal: samplesPerPixel > 2 ? formatOffset : undefined,
    },
    { id: 33550, type: 12, count: 3, offsetVal: scaleOffset },
    { id: 33922, type: 12, count: 6, offsetVal: tieOffset },
    { id: 34735, type: 3, count: geoKeys.length, offsetVal: geoKeyOffset },
  ];

  entries.sort((a, b) => a.id - b.id);

  const header = Buffer.alloc(8);
  header.write('II', 0, 'ascii');
  header.writeUInt16LE(42, 2);
  header.writeUInt32LE(ifdOffset, 4);

  const ifdBuf = Buffer.alloc(2 + entries.length * 12 + 4);
  ifdBuf.writeUInt16LE(entries.length, 0);
  entries.forEach((e, idx) => {
    const pos = 2 + idx * 12;
    ifdBuf.writeUInt16LE(e.id, pos);
    ifdBuf.writeUInt16LE(e.type, pos + 2);
    ifdBuf.writeUInt32LE(e.count, pos + 4);
    ifdBuf.writeUInt32LE(e.offsetVal ?? e.inlineVal ?? 0, pos + 8);
  });
  ifdBuf.writeUInt32LE(0, 2 + entries.length * 12);

  const parts: Buffer[] = [header, pixelBuf];
  if (samplesPerPixel > 2) {
    parts.push(bitsPerSampleBuf, sampleFormatBuf);
  }
  parts.push(modelPixelScaleBuf, modelTiepointBuf, geoKeyBuf, ifdBuf);
  return Buffer.concat(parts);
}
