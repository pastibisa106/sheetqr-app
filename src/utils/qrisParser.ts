import { QrisParsedData } from '../types/spreadsheet';

/**
 * CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) used by EMVCo / QRIS standard.
 */
export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function parseTlv(data: string): Record<string, string> {
  const tags: Record<string, string> = {};
  let idx = 0;
  while (idx + 4 <= data.length) {
    const tag = data.slice(idx, idx + 2);
    const lenStr = data.slice(idx + 2, idx + 4);
    const len = parseInt(lenStr, 10);
    if (isNaN(len) || len < 0 || idx + 4 + len > data.length) {
      break;
    }
    tags[tag] = data.slice(idx + 4, idx + 4 + len);
    idx += 4 + len;
  }
  return tags;
}

export function parseQrisPayload(rawInput: string): QrisParsedData {
  const raw = rawInput.trim();
  const tags = parseTlv(raw);

  const hasFormatIndicator = tags['00'] === '01';
  const crcTagIndex = raw.lastIndexOf('6304');
  let crcValid = false;
  if (crcTagIndex !== -1 && raw.length >= crcTagIndex + 8) {
    const bodyForCrc = raw.slice(0, crcTagIndex + 4);
    const providedCrc = raw.slice(crcTagIndex + 4, crcTagIndex + 8).toUpperCase();
    crcValid = computeCrc16Ccitt(bodyForCrc) === providedCrc;
  }

  const poi = tags['01'];
  const pointOfInitiation: 'static' | 'dynamic' | 'unknown' =
    poi === '11' ? 'static' : poi === '12' ? 'dynamic' : 'unknown';

  // Merchant Account Information tags 26..51 (QRIS Indonesia commonly uses 26, 27, 51)
  let acquirer: string | undefined;
  let nmid: string | undefined;
  for (let t = 26; t <= 51; t++) {
    const key = t.toString().padStart(2, '0');
    if (tags[key]) {
      const subTags = parseTlv(tags[key]);
      if (subTags['00'] && !acquirer) {
        acquirer = subTags['00'];
      }
      if (t === 51 && subTags['02']) {
        nmid = subTags['02'];
      } else if (subTags['02'] && !nmid) {
        nmid = subTags['02'];
      } else if (subTags['01'] && !nmid) {
        nmid = subTags['01'];
      }
    }
  }

  // Additional Data Field Template (Tag 62)
  let referenceId: string | undefined;
  let terminalId: string | undefined;
  if (tags['62']) {
    const sub62 = parseTlv(tags['62']);
    referenceId = sub62['01'] || sub62['05'];
    terminalId = sub62['07'];
  }

  const rawAmount = tags['54'];
  const parsedAmount = rawAmount ? Number(rawAmount) : null;
  const amount = parsedAmount !== null && !isNaN(parsedAmount) ? parsedAmount : null;

  const merchantName = tags['59']?.trim() || '';
  const merchantCity = tags['60']?.trim() || '';
  const currency = tags['53'] === '360' ? 'IDR' : tags['53'] || 'IDR';

  const isValidQris = hasFormatIndicator && (merchantName.length > 0 || Object.keys(tags).length >= 5);

  return {
    raw,
    isValidQris,
    crcValid,
    pointOfInitiation,
    merchantName: merchantName || (isValidQris ? 'Merchant QRIS' : raw.slice(0, 32)),
    merchantCity: merchantCity || '-',
    amount,
    currency,
    nmid,
    acquirer,
    referenceId,
    terminalId,
    tags,
  };
}

function tlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function generateSampleQrisPayload(options: {
  merchantName: string;
  merchantCity: string;
  amount?: number | null;
  nmid?: string;
  referenceId?: string;
}): string {
  const name = options.merchantName.slice(0, 25) || 'WARUNG KOPI NUSANTARA';
  const city = options.merchantCity.slice(0, 15) || 'JAKARTA';
  const nmid = options.nmid || 'ID1020012345678';
  const isDynamic = options.amount !== null && options.amount !== undefined && options.amount > 0;

  const tag26 = tlv('00', 'ID.CO.QRIS.WWW') + tlv('01', '936009140001234567') + tlv('02', nmid) + tlv('03', 'UMI');
  const tag51 = tlv('00', 'ID.CO.QRIS.WWW') + tlv('02', nmid) + tlv('03', 'UMI');

  let payload =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    tlv('26', tag26) +
    tlv('51', tag51) +
    tlv('52', '5411') +
    tlv('53', '360') +
    (isDynamic ? tlv('54', Math.round(options.amount!).toString()) : '') +
    tlv('58', 'ID') +
    tlv('59', name) +
    tlv('60', city) +
    tlv('61', '10110');

  if (options.referenceId) {
    payload += tlv('62', tlv('05', options.referenceId) + tlv('07', 'A01'));
  }

  payload += '6304';
  const crc = computeCrc16Ccitt(payload);
  return payload + crc;
}

export function playScanBeep(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1560, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
  } catch {
    // Audio feedback optional
  }
}
