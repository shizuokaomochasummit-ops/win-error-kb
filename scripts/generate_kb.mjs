import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = '.';
const CHUNK_SIZE = 500;

// ここに自動生成・拡充したいベースデータを追加可能
const SEED_RECORDS = [
  {
    type: 'stop',
    code: '0x0000007E',
    aliases: ['0x7E', '7E'],
    symbol: 'SYSTEM_THREAD_EXCEPTION_NOT_HANDLED',
    title: 'システムスレッドで処理されない例外',
    cause: '・[MS公式] 互換性のないデバイスドライバ（GPU/NIC/ストレージ）\n・[MS公式] システムファイル破損、空きディスク容量不足\n・[メーカーFAQ] BIOS古さ、メモリ/SSDの物理故障',
    fix: '1. セーフモードで直近ドライバをロールバック\n2. 管理者CMDで sfc /scannow と DISM を実行\n3. メーカー診断ツールでメモリ・SSDを検査'
  },
  {
    type: 'stop',
    code: '0x0000001E',
    aliases: ['0x1E', '1E'],
    symbol: 'KMODE_EXCEPTION_NOT_HANDLED',
    title: 'カーネルモードで処理されない例外',
    cause: '・[MS公式] バグのあるサードパーティ製ドライバ/セキュリティソフト\n・[メーカーFAQ] メモリ(RAM)不良、BIOS/OC設定不整合',
    fix: '1. 直前に追加したソフト・ドライバ・更新を削除\n2. BIOSをデフォルト設定に戻す\n3. Windowsメモリ診断でRAMをチェック'
  },
  {
    type: 'stop',
    code: '0x000000D1',
    aliases: ['0xD1', 'D1'],
    symbol: 'DRIVER_IRQL_NOT_LESS_OR_EQUAL',
    title: 'ドライバが不正なIRQLでメモリ参照',
    cause: '・[MS公式] デバイスドライバの不具合\n・[実例知見] Wi-Fi/LAN/GPU/USBドライバやVPNソフトの干渉',
    fix: '1. 画面下の原因ファイル名(*.sys)のドライバをメーカー公式最新版へ更新\n2. VPNやセキュリティソフトを一時停止して切り分け'
  },
  {
    type: 'stop',
    code: '0x0000009F',
    aliases: ['0x9F', '9F'],
    symbol: 'DRIVER_POWER_STATE_FAILURE',
    title: '電源状態移行時のドライバ応答タイムアウト',
    cause: '・[MS公式] 電源状態移行非対応の古いドライバ\n・[メーカーFAQ] チップセットドライバ不整合、USB給電トラブル、高速スタートアップ相性',
    fix: '1. 外付けUSB機器・ドックをすべて外して確認\n2. 電源オプションで「高速スタートアップ」を無効化\n3. チップセット・BIOS・GPUドライバを最新化'
  },
  {
    type: 'stop',
    code: '0x0000003B',
    aliases: ['0x3B', '3B'],
    symbol: 'SYSTEM_SERVICE_EXCEPTION',
    title: 'システムサービスでの例外発生',
    cause: '・[MS公式] グラフィックドライバの不具合、システムファイル破損\n・[実例知見] オーバーレイ/画面録画/RDP/セキュリティソフトのフック処理',
    fix: '1. グラフィックドライバをクリーンインストール\n2. sfc /scannow でシステムファイルを修復\n3. アプリのハードウェアアクセラレーションをオフ'
  },
  {
    type: 'stop',
    code: '0x00000050',
    aliases: ['0x50', '50'],
    symbol: 'PAGE_FAULT_IN_NONPAGED_AREA',
    title: '非ページ領域でページフォルト発生',
    cause: '・[MS公式] 無効なシステムメモリ参照（ドライバ不具合、NTFSボリューム破損）\n・[メーカーFAQ] メモリ(RAM)物理故障・接触不良、SSD/HDD不良セクタ\n・[実例知見] セキュリティソフトのリアルタイムスキャン競合',
    fix: '1. 管理者CMDで chkdsk /f /r と sfc /scannow を実行\n2. Windowsメモリ診断またはMemTest86でRAMを検証\n3. 常駐セキュリティソフトを一時停止して再発確認'
  },
  {
    type: 'stop',
    code: '0x00000116',
    aliases: ['0x116', '116'],
    symbol: 'VIDEO_TDR_FAILURE',
    title: 'ディスプレイドライバの応答停止と回復失敗',
    cause: '・[MS公式] GPUの応答タイムアウトとTDR回復失敗\n・[メーカーFAQ] GPUドライバ破損、冷却不足・熱暴走、補助電源不足\n・[実例知見] マルチモニター環境やハードウェアアクセラレーション干渉',
    fix: '1. DDU等でGPUドライバを整理し、メーカーまたはGPU公式最新版を導入\n2. GPUファン・ヒートシンクのホコリ清掃と温度確認\n3. Windows Updateのドライバ自動更新を一時停止して安定版を維持'
  },
  {
    type: 'evt',
    code: '41',
    aliases: ['KP41', 'Kernel-Power 41'],
    symbol: 'Microsoft-Windows-Kernel-Power',
    title: '予期しないシャットダウン・再起動',
    cause: '・[MS公式] 強制電源断、停電、電源ユニット(PSU)劣化・電力不足、別BSOD後の再起動\n・[実例知見] 熱暴走、省電力復帰失敗',
    fix: '1. 詳細タブの BugcheckCode を確認（0以外なら16進変換してBSOD調査）\n2. 電源ケーブル・タップ確認、内部ホコリ清掃\n3. 高速スタートアップを無効化'
  },
  {
    type: 'evt',
    code: '4625',
    aliases: ['ログオン失敗'],
    symbol: 'Microsoft-Windows-Security-Auditing',
    title: 'アカウントのログオン失敗',
    cause: '・[MS公式] パスワード/ユーザー名誤り、ロックアウト、期限切れ\n・[実例知見] 資格情報マネージャーの古い認証、外部からの総当たり攻撃',
    fix: '1. サブ状態確認（0xC000006A=PW誤り / 0xC0000234=ロック中）\n2. 発信元IP確認（不審な外部IPならFWで遮断）\n3. 資格情報マネージャーの古い認証を削除'
  },
  {
    type: 'evt',
    code: '6008',
    aliases: ['EventLog 6008'],
    symbol: 'EventLog',
    title: '前回のシステムシャットダウンが予期しない終了',
    cause: '・[MS公式] 停電、電源抜け、フリーズ強制終了、BSOD後の再起動',
    fix: '1. 直前〜直後の Kernel-Power 41 や BugCheck 1001 とセットで確認\n2. 異常終了時刻と夜間バッチ・Windows Update時間を照合'
  },
  {
    type: 'evt',
    code: '10016',
    aliases: ['DCOM'],
    symbol: 'Microsoft-Windows-DistributedCOM',
    title: 'DCOMアクセス許可エラー',
    cause: '・[MS公式] Windows仕様上の意図しないDCOMアクセス試行',
    fix: '1. [MS公式見解] 原則無視して問題なし（エラー抑止は非推奨）\n2. 調査の邪魔な場合はイベントビューアーのフィルターで除外'
  },
  {
    type: 'evt',
    code: '7000',
    aliases: ['サービス起動失敗'],
    symbol: 'Service Control Manager',
    title: 'サービスの起動失敗',
    cause: '・[MS公式] サービス実行ファイル不在、削除済みソフトの残骸、実行アカウントの権限不足/PW変更',
    fix: '1. services.msc で失敗サービス名と依存関係を確認\n2. 不要な残骸サービスは sc delete で整理\n3. 実行アカウントのパスワードを再設定'
  }
];

// 既存 kb_*.json や knowledge.json があれば統合して重複排除
function loadExistingRecords() {
  const map = new Map();
  const candidates = fs.readdirSync(OUT_DIR)
    .filter(f => f === 'knowledge.json' || /^kb_\d+\.json$/.test(f))
    .sort();

  for (const file of candidates) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(OUT_DIR, file), 'utf8'));
      const list = Array.isArray(raw.records) ? raw.records : (Array.isArray(raw) ? raw : []);
      for (const item of list) {
        if (!item || !item.code) continue;
        const key = `${item.type || 'unknown'}:${String(item.code).toUpperCase()}`;
        if (!map.has(key)) {
          map.set(key, item);
        }
      }
    } catch {
      // 読み込み失敗ファイルはスキップ
    }
  }

  for (const item of SEED_RECORDS) {
    const key = `${item.type}:${String(item.code).toUpperCase()}`;
    if (!map.has(key)) {
      map.set(key, item);
    }
  }

  return Array.from(map.values());
}

function main() {
  const all = loadExistingRecords();
  const version = new Date().toISOString().slice(0, 10);
  const files = [];

  // 既存の kb_auto_*.json を掃除
  for (const f of fs.readdirSync(OUT_DIR)) {
    if (/^kb_auto_\d+\.json$/.test(f)) {
      fs.unlinkSync(path.join(OUT_DIR, f));
    }
  }

  for (let i = 0; i < all.length; i += CHUNK_SIZE) {
    const partIndex = String(Math.floor(i / CHUNK_SIZE) + 1).padStart(2, '0');
    const fileName = `kb_auto_${partIndex}.json`;
    const slice = all.slice(i, i + CHUNK_SIZE);

    fs.writeFileSync(
      path.join(OUT_DIR, fileName),
      JSON.stringify({ version, count: slice.length, records: slice }, null, 2) + '\n',
      'utf8'
    );
    files.push(`./${fileName}`);
  }

  const manifest = {
    version,
    totalRecords: all.length,
    generatedAt: new Date().toISOString(),
    files
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'kb_manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );

  console.log(`Generated ${files.length} files (${all.length} records).`);
}

main();
