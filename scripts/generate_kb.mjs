import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = '.';
const CHUNK_SIZE = 500;

// 試作対象URL（Microsoft / 富士通 / Lenovo の公開ページURLを追加）
const WEB_SOURCES = [
  // {
  //   url: 'https://learn.microsoft.com/en-us/windows-hardware/drivers/debugger/bug-check-code-reference',
  //   sourceLabel: 'MS公式',
  //   type: 'stop'
  // },
  // {
  //   url: 'https://www.fmworld.net/cs/azbyclub/qanavi/',
  //   sourceLabel: '富士通FAQ',
  //   type: 'stop'
  // },
  // {
  //   url: 'https://support.lenovo.com/',
  //   sourceLabel: 'Lenovo FAQ',
  //   type: 'stop'
  // }
];

const SEED_RECORDS = [
  {
    type: 'stop',
    code: '0x0000007E',
    aliases: ['0x7E', '7E'],
    symbol: 'SYSTEM_THREAD_EXCEPTION_NOT_HANDLED',
    title: 'システムスレッドで処理されない例外',
    cause: '・[MS公式] 互換性のないデバイスドライバ（GPU/NIC/ストレージ）\n・[MS公式] システムファイル破損、空きディスク容量不足\n・[メーカーFAQ] BIOS古さ、メモリ/SSDの物理故障',
    fix: '1. セーフモードで直近ドライバをロールバック\n2. 管理者CMDで sfc /scannow と DISM を実行\n3. メーカー診断ツールでメモリ・SSDを検査'
  }
];

function normalizeCode(rawCode) {
  const cleaned = String(rawCode || '').trim().toUpperCase();
  if (/^0X[0-9A-F]{1,8}$/.test(cleaned)) {
    return `0x${cleaned.slice(2).padStart(8, '0')}`;
  }
  return cleaned;
}

function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '').trim().toLowerCase();
  const code = normalizeCode(raw.code);
  const title = String(raw.title || '').trim();
  if (!type || !code || !title) return null;

  const shortHex = code.replace(/^0X0+/, '0x');
  const bareHex = shortHex.replace(/^0X/, '');
  const autoAliases = type === 'stop' ? [shortHex, bareHex] : [];

  return {
    type,
    code,
    aliases: Array.from(new Set([
      ...(Array.isArray(raw.aliases) ? raw.aliases.map(v => String(v).trim()).filter(Boolean) : []),
      ...autoAliases
    ])),
    symbol: String(raw.symbol || '').trim(),
    title,
    cause: String(raw.cause || '').trim(),
    fix: String(raw.fix || '').trim()
  };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function htmlToPlainText(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(p|div|li|tr|h[1-6]|br|pre|code|td|th|dt|dd)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n');
}

function extractCandidatesFromText(text, sourceLabel, defaultType = 'stop') {
  const items = [];
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length < 6) continue;

    const hexMatch = trimmed.match(/\b0x[0-9a-fA-F]{2,8}\b/);
    const symMatch = trimmed.match(/\b[A-Z][A-Z0-9_]{4,}\b/);

    if (!hexMatch && !symMatch) continue;

    const code = hexMatch ? normalizeCode(hexMatch[0]) : symMatch[0];
    const symbol = symMatch ? symMatch[0] : '';
    const snippet = trimmed.slice(0, 140);

    items.push({
      type: defaultType,
      code,
      aliases: [symbol].filter(Boolean),
      symbol,
      title: symbol ? `${symbol}（${sourceLabel}）` : `${code}（${sourceLabel}）`,
      cause: `・[${sourceLabel}] ${snippet}`,
      fix: '1. 直近のドライバ・更新・周辺機器の変更を確認\n2. sfc /scannow とメモリ・ディスク診断を実行'
    });
  }

  return items;
}

async function fetchFromSources(sources) {
  const collected = [];
  for (const src of sources) {
    try {
      const res = await fetch(src.url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; win-error-kb-trial/1.0)',
          'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8'
        }
      });
      if (!res.ok) {
        console.warn(`[${src.sourceLabel}] HTTP ${res.status} (${src.url})`);
        continue;
      }
      const html = await res.text();
      const plain = htmlToPlainText(html);
      const parsed = extractCandidatesFromText(plain, src.sourceLabel, src.type || 'stop');
      console.log(`[${src.sourceLabel}] extracted ${parsed.length} candidates from ${src.url}`);
      collected.push(...parsed);
    } catch (err) {
      console.warn(`[${src.sourceLabel}] fetch failed (${src.url}): ${err.message}`);
    }
  }
  return collected;
}

function loadLocalRecords() {
  const list = [...SEED_RECORDS];
  const files = fs.readdirSync(OUT_DIR)
    .filter(f => f === 'knowledge.json' || /^kb_(?!auto_)\w+\.json$/.test(f))
    .sort();

  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(OUT_DIR, file), 'utf8'));
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.records) ? parsed.records : []);
      list.push(...arr);
    } catch (err) {
      console.warn(`Skip invalid local JSON (${file}): ${err.message}`);
    }
  }
  return list;
}

async function main() {
  const byKey = new Map();

  const addRecord = (raw, allowOverwrite = false) => {
    const norm = normalizeRecord(raw);
    if (!norm) return;
    const key = `${norm.type}:${norm.code}`;
    if (!byKey.has(key) || allowOverwrite) {
      byKey.set(key, norm);
    }
  };

  // ローカル/シードを優先して保持し、未登録のみWeb取得から追加
  for (const item of loadLocalRecords()) addRecord(item, true);
  for (const item of await fetchFromSources(WEB_SOURCES)) addRecord(item, false);

  const records = Array.from(byKey.values());
  const version = new Date().toISOString().slice(0, 10);
  const files = [];

  for (const f of fs.readdirSync(OUT_DIR)) {
    if (/^kb_auto_\d+\.json$/.test(f)) {
      fs.unlinkSync(path.join(OUT_DIR, f));
    }
  }

  for (let i = 0; i < records.length; i += CHUNK_SIZE) {
    const part = String(Math.floor(i / CHUNK_SIZE) + 1).padStart(2, '0');
    const fileName = `kb_auto_${part}.json`;
    const slice = records.slice(i, i + CHUNK_SIZE);
    fs.writeFileSync(
      path.join(OUT_DIR, fileName),
      JSON.stringify({ version, count: slice.length, records: slice }, null, 2) + '\n',
      'utf8'
    );
    files.push(`./${fileName}`);
  }

  fs.writeFileSync(
    path.join(OUT_DIR, 'kb_manifest.json'),
    JSON.stringify({
      version,
      totalRecords: records.length,
      generatedAt: new Date().toISOString(),
      files
    }, null, 2) + '\n',
    'utf8'
  );

  console.log(`Generated ${files.length} files (${records.length} total records).`);
}

main();
