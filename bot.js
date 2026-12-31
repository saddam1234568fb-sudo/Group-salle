/**
 * ╔══════════════════════════════════════════════════════════╗
 * ║   👑 PREMIUM GROUP SALES BOT — RENDER + GITHUB READY     ║
 * ║   Zero-dependency Node.js (v18+) · BN & EN Bilingual     ║
 * ║   BD Payments (bKash/Nagad/Rocket/Upay) + Binance Pay    ║
 * ║   Live Support Relay · Referral Unlocks · Admin Panel    ║
 * ╚══════════════════════════════════════════════════════════╝
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/* =========================================================
   1. CONFIGURATION (Strictly from Environment Variables)
   ========================================================= */
function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) process.env[key] = val;
    }
  } catch (_) {}
}
loadDotEnv();

const BOT_TOKEN = String(process.env.BOT_TOKEN || '').trim();
const ADMIN_IDS = new Set(
  String(process.env.ADMIN_ID || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d+$/.test(s))
);
const PORT = Number(process.env.PORT) || 3000;
const USE_POLLING = String(process.env.USE_POLLING || 'false').toLowerCase() === 'true';
const RAW_WEBHOOK_URL = String(process.env.WEBHOOK_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
const WEBHOOK_SECRET = String(process.env.WEBHOOK_SECRET || '').trim() || crypto.randomBytes(24).toString('hex');
const DATA_FILE = path.resolve(process.cwd(), process.env.DATA_FILE || './data/bot-db.json');
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const FIREBASE_DB_URL_ENV = String(process.env.FIREBASE_DB_URL || '').trim().replace(/\/+$/, '');
const FIREBASE_DB_PATH = String(process.env.FIREBASE_DB_PATH || 'botDB').trim().replace(/^\/+|\/+$/g, '') || 'botDB';

function loadFirebaseCred() {
  const candidates = [];
  const rawEnv = String(process.env.FIREBASE_CRED_JSON || '').trim();
  if (rawEnv) {
    if (rawEnv.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawEnv);
        if (parsed && parsed.client_email && parsed.private_key && parsed.project_id) {
          parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
          return parsed;
        }
      } catch (err) {
        console.error('❌ Invalid JSON in FIREBASE_CRED_JSON env var:', err.message);
      }
    } else {
      candidates.push(rawEnv);
      if (!path.isAbsolute(rawEnv)) {
        candidates.push(path.join('/etc/secrets', rawEnv));
      }
    }
  }
  // Auto-check standard Render Secret File paths
  candidates.push(
    '/etc/secrets/FIREBASE_CRED_JSON',
    '/etc/secrets/firebase-cred.json',
    '/etc/secrets/firebase.json',
    '/etc/secrets/serviceAccountKey.json'
  );
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf8').trim();
      const parsed = JSON.parse(raw);
      if (parsed && parsed.client_email && parsed.private_key && parsed.project_id) {
        parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
        console.log(`🔥 Firebase credentials loaded from secret file: ${path.basename(filePath)}`);
        return parsed;
      }
    } catch (err) {
      console.error(`❌ Failed to read Firebase credential file (${filePath}):`, err.message);
    }
  }
  return null;
}

const FIREBASE_CRED = loadFirebaseCred();
let FIREBASE_DB_URL = '';
if (FIREBASE_CRED) {
  const candidateUrl = FIREBASE_DB_URL_ENV || `https://${FIREBASE_CRED.project_id}-default-rtdb.firebaseio.com`;
  try {
    const parsedUrl = new URL(candidateUrl);
    if (parsedUrl.protocol === 'https:') {
      FIREBASE_DB_URL = candidateUrl.replace(/\/+$/, '');
    } else {
      console.error('❌ FIREBASE_DB_URL must use https://');
    }
  } catch (_) {
    console.error('❌ Invalid FIREBASE_DB_URL:', candidateUrl);
  }
}

if (!BOT_TOKEN) {
  console.error('❌ BOT_TOKEN is missing! Set BOT_TOKEN in Render Environment Variables or .env file.');
  process.exit(1);
}
if (ADMIN_IDS.size === 0) {
  console.warn('⚠️ ADMIN_ID is not set! Set ADMIN_ID (your numeric Telegram user ID) to unlock /admin and payment reviews.');
}

const API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;
const FILE_BASE = `https://api.telegram.org/file/bot${BOT_TOKEN}`;
let BOT_USERNAME = '';

/* =========================================================
   2. DEFAULT DATABASE & SAFE ATOMIC PERSISTENCE
   ========================================================= */
function createDefaultDB() {
  return {
    settings: {
      brandName: 'VIP Premium Store',
      welcomeBanner: '',
      welcomePrefixMode: 'hello', // 'hello' | 'hey' | 'off'
      welcomeBn:
        '✨ <b>স্বাগতম, {name}!</b>\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '👑 <b>প্রিমিয়াম গ্রুপ স্টোরে আপনাকে স্বাগতম!</b>\n\n' +
        'এখান থেকে আপনি খুব সহজেই বিকাশ, নগদ, রকেট, উপায় অথবা বাইনান্সের মাধ্যমে আমাদের এক্সক্লুসিভ প্রিমিয়াম গ্রুপগুলোতে জয়েন করতে পারবেন।\n\n' +
        '⚡ <b>দ্রুত ডেলিভারি</b> · 🔒 <b>নিরাপদ পেমেন্ট</b> · 💬 <b>২৪/৭ সাপোর্ট</b>\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '👇 নিচের মেনু থেকে আপনার প্রয়োজনীয় অপশনটি সিলেক্ট করুন:',
      welcomeEn:
        '✨ <b>Welcome, {name}!</b>\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '👑 <b>Welcome to our Premium Group Store!</b>\n\n' +
        'Instantly join exclusive VIP groups using bKash, Nagad, Rocket, Upay, or Binance Pay.\n\n' +
        '⚡ <b>Fast Delivery</b> · 🔒 <b>Safe Payment</b> · 💬 <b>24/7 Support</b>\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '👇 Choose an option from the menu below:',
      howToBuyBn:
        '📖 <b>কীভাবে বট থেকে প্রিমিয়াম গ্রুপ কিনবেন?</b>\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '১️⃣ <b>👑 প্রিমিয়াম গ্রুপ লিস্ট</b> বাটনে ক্লিক করুন।\n' +
        '২️⃣ পছন্দের গ্রুপ সিলেক্ট করুন।\n' +
        '৩️⃣ পেমেন্ট মাধ্যম বেছে নিন (বিকাশ/নগদ/রকেট/উপায়/বাইনান্স)।\n' +
        '৪️⃣ দেওয়া নাম্বারে নির্ধারিত টাকা <b>Send Money</b> করুন।\n' +
        '৫️⃣ <b>✅ টাকা পাঠিয়েছি</b> বাটনে ক্লিক করে পেমেন্টের <b>স্ক্রিনশট</b> ও <b>TrxID</b> পাঠান।\n' +
        '৬️⃣ এডমিন যাচাই করলেই সাথে সাথে গ্রুপের <b>ইনভাইট লিংক</b> পেয়ে যাবেন! 🎉\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '💡 যেকোনো সমস্যায় <b>🆘 সাহায্য</b> বাটনে ক্লিক করে এডমিনকে মেসেজ দিন।',
      howToBuyEn:
        '📖 <b>How to Buy a Premium Group?</b>\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '1️⃣ Tap <b>👑 Premium Group List</b>.\n' +
        '2️⃣ Choose your desired VIP group.\n' +
        '3️⃣ Select a payment method (bKash/Nagad/Rocket/Upay/Binance).\n' +
        '4️⃣ Send the exact amount to the shown number/ID.\n' +
        '5️⃣ Tap <b>✅ I Have Paid</b> and submit your <b>Screenshot</b> & <b>TrxID</b>.\n' +
        '6️⃣ Once approved, you receive your private <b>invite link</b> right here! 🎉\n' +
        '━━━━━━━━━━━━━━━━━━━━\n' +
        '💡 Need help? Tap <b>🆘 Help</b> to chat directly with Admin.',
      tutorialUrl: '',
      reviewLink: 'https://t.me/telegram',
      reviewChannelId: '',
      reviewTextBn: '⭐ আমাদের সন্তুষ্ট গ্রাহকদের রিয়েল রিভিউ ও পেমেন্ট প্রুফ দেখতে নিচের বাটনে ক্লিক করুন 👇',
      reviewTextEn: '⭐ Tap below to view verified customer reviews and payment proofs 👇',
      demoLink: 'https://t.me/telegram',
      demoTextBn: '👀 কেনার আগে আমাদের গ্রুপের কোয়ালিটি ও কনটেন্ট দেখতে ডেমো গ্রুপ ভিজিট করুন 👇',
      demoTextEn: '👀 Visit our demo group to preview content quality before purchasing 👇',
      autoBroadcastSale: true,
      autoPostReviewChannel: true,
      postScreenshotWithSpoiler: false,
      autoApprovePayments: false,
      smsSecret: String(process.env.SMS_WEBHOOK_SECRET || '').trim() || crypto.randomBytes(16).toString('hex'),
      forceJoinEnabled: false,
      forceJoinChannel: '',
      referralTarget: 10,
      referralRewardGroupId: 'g1',
      referralAutoApprove: false,
    },
    paymentMethods: {
      bkash: {
        id: 'bkash',
        nameBn: 'বিকাশ',
        nameEn: 'bKash',
        emoji: '💗',
        typeLabel: 'Personal (Send Money)',
        currency: 'BDT',
        number: '017XXXXXXXX',
        instructionsBn:
          '• আপনার বিকাশ অ্যাপ ওপেন করে <b>Send Money</b> অপশনে যান।\n' +
          '• উপরের পার্সোনাল নাম্বারে ঠিক নির্ধারিত টাকা পাঠান।\n' +
          '• টাকা পাঠানোর পর <b>স্ক্রিনশট</b> এবং <b>TrxID</b> সংগ্রহ করুন।',
        instructionsEn:
          '• Open bKash app and select <b>Send Money</b>.\n' +
          '• Send the exact amount to the personal number above.\n' +
          '• Save your <b>Screenshot</b> and <b>TrxID</b>.',
        enabled: true,
      },
      nagad: {
        id: 'nagad',
        nameBn: 'নগদ',
        nameEn: 'Nagad',
        emoji: '🧡',
        typeLabel: 'Personal (Send Money)',
        currency: 'BDT',
        number: '018XXXXXXXX',
        instructionsBn:
          '• আপনার নগদ অ্যাপ ওপেন করে <b>Send Money</b> অপশনে যান।\n' +
          '• উপরের পার্সোনাল নাম্বারে ঠিক নির্ধারিত টাকা পাঠান।\n' +
          '• টাকা পাঠানোর পর <b>স্ক্রিনশট</b> এবং <b>TrxID</b> সংগ্রহ করুন।',
        instructionsEn:
          '• Open Nagad app and select <b>Send Money</b>.\n' +
          '• Send the exact amount to the personal number above.\n' +
          '• Save your <b>Screenshot</b> and <b>TrxID</b>.',
        enabled: true,
      },
      rocket: {
        id: 'rocket',
        nameBn: 'রকেট',
        nameEn: 'Rocket',
        emoji: '💜',
        typeLabel: 'Personal (Send Money)',
        currency: 'BDT',
        number: '019XXXXXXXX',
        instructionsBn:
          '• আপনার রকেট অ্যাপ ওপেন করে <b>Send Money</b> করুন।\n' +
          '• উপরের পার্সোনাল নাম্বারে নির্ধারিত টাকা পাঠান।\n' +
          '• পেমেন্টের <b>স্ক্রিনশট</b> এবং <b>TrxID</b> প্রস্তুত রাখুন।',
        instructionsEn:
          '• Open Rocket app and tap <b>Send Money</b>.\n' +
          '• Send the exact amount to the personal number above.\n' +
          '• Keep your <b>Screenshot</b> and <b>TrxID</b> ready.',
        enabled: true,
      },
      upay: {
        id: 'upay',
        nameBn: 'উপায়',
        nameEn: 'Upay',
        emoji: '💛',
        typeLabel: 'Personal (Send Money)',
        currency: 'BDT',
        number: '016XXXXXXXX',
        instructionsBn:
          '• আপনার উপায় অ্যাপ ওপেন করে <b>Send Money</b> করুন।\n' +
          '• উপরের পার্সোনাল নাম্বারে নির্ধারিত টাকা পাঠান।\n' +
          '• পেমেন্টের <b>স্ক্রিনশট</b> এবং <b>TrxID</b> সংরক্ষণ করুন।',
        instructionsEn:
          '• Open Upay app and tap <b>Send Money</b>.\n' +
          '• Send the exact amount to the personal number above.\n' +
          '• Save your <b>Screenshot</b> and <b>TrxID</b>.',
        enabled: true,
      },
      binance: {
        id: 'binance',
        nameBn: 'বাইনান্স',
        nameEn: 'Binance Pay',
        emoji: '🟡',
        typeLabel: 'Binance Pay ID (USDT)',
        currency: 'USDT',
        number: '123456789',
        instructionsBn:
          '• Binance অ্যাপে গিয়ে <b>Pay → Send</b> অপশন সিলেক্ট করুন।\n' +
          '• উপরের <b>Pay ID</b> তে নির্ধারিত পরিমাণ <b>USDT</b> পাঠান।\n' +
          '• পেমেন্ট শেষে <b>স্ক্রিনশট</b> এবং <b>Order ID / TrxID</b> পাঠান।',
        instructionsEn:
          '• Open Binance app and go to <b>Pay → Send</b>.\n' +
          '• Send the exact <b>USDT</b> amount to the Pay ID above.\n' +
          '• Submit the <b>Screenshot</b> and <b>Order ID / TrxID</b>.',
        enabled: true,
      },
      india_qr: {
        id: 'india_qr',
        nameBn: 'QR পেমেন্ট',
        nameEn: 'QR Payment',
        emoji: '📱',
        typeLabel: 'India UPI / QR Code',
        currency: 'INR',
        number: 'yourname@upi',
        qrPhoto: '',
        instructionsBn:
          '• উপরের <b>QR কোডটি</b> স্ক্যান করে অথবা <b>UPI ID</b>-তে পেমেন্ট করুন।\n' +
          '• PhonePe / Google Pay / Paytm দিয়ে পেমেন্ট করতে পারবেন।\n' +
          '• টাকা পাঠানোর পর <b>স্ক্রিনশট</b> এবং <b>UTR / TrxID</b> পাঠান।',
        instructionsEn:
          '• Scan the <b>QR code</b> above or pay to the <b>UPI ID</b>.\n' +
          '• Supports PhonePe, Google Pay & Paytm.\n' +
          '• Submit your <b>Screenshot</b> and <b>UTR / TrxID</b>.',
        enabled: true,
      },
    },
    groups: [
      {
        id: 'g1',
        name: '👑 VIP Starter Group',
        priceBdt: 250,
        priceUsd: 2.5,
        descBn: '• প্রতিদিন নতুন এক্সক্লুসিভ কনটেন্ট\n• ফুল HD কোয়ালিটি ও দ্রুত সাপোর্ট\n• লাইফটাইম অ্যাক্সেস',
        descEn: '• Daily new exclusive content\n• Full HD quality & fast support\n• Lifetime access',
        inviteLink: 'https://t.me/telegram',
        chatId: '',
        active: true,
      },
      {
        id: 'g2',
        name: '💎 Mega Premium Club',
        priceBdt: 500,
        priceUsd: 5,
        descBn: '• ২৫,০০০+ কালেকশন ও ডেইলি আপডেট\n• নো অ্যাডস · ডাইরেক্ট ডাউনলোড\n• প্রায়োরিটি রিকোয়েস্ট সুবিধা',
        descEn: '• 25,000+ collection & daily updates\n• No ads · Direct download\n• Priority request support',
        inviteLink: 'https://t.me/telegram',
        chatId: '',
        active: true,
      },
      {
        id: 'g3',
        name: '🔥 All-in-One Lifetime Pack',
        priceBdt: 850,
        priceUsd: 8.5,
        descBn: '• আমাদের সকল ভিআইপি গ্রুপে একসাথে অ্যাক্সেস\n• ভবিষ্যতের সব নতুন গ্রুপ ফ্রি\n• ২৪/৭ ভিআইপি সাপোর্ট',
        descEn: '• Access to all VIP groups together\n• All future new groups included\n• 24/7 VIP support',
        inviteLink: 'https://t.me/telegram',
        chatId: '',
        active: true,
      },
    ],
    users: {},
    orders: [],
    orderSeq: 1001,
    managers: {}, // userId -> { name, perms: {...}, addedAt }
    channelPost: {
      channels: [], // [{ id, chatId, title }]
      mainButton: {
        text: '🎬 এখনই দেখুন',
        style: 'success', // 'success' | 'primary' | 'danger'
      },
      extraButtons: [], // [{ id, text, url, style, enabled }]
      customTitle: '',
      titleLinkEnabled: true,
    },
    incomingSms: [], // [{ trxId, method, amount, sender, receivedAt, used, usedOrderId }]
    supportMap: {}, // adminMsgId -> userId (for direct reply routing)
  };
}

function mergeDBWithDefaults(raw) {
  const defaults = createDefaultDB();
  if (!raw || typeof raw !== 'object') return defaults;
  const rawCp = raw.channelPost && typeof raw.channelPost === 'object' ? raw.channelPost : {};
  const mergedSettings = Object.assign({}, defaults.settings, raw.settings || {});
  if (!mergedSettings.smsSecret) {
    mergedSettings.smsSecret = defaults.settings.smsSecret;
  }
  return {
    settings: mergedSettings,
    paymentMethods: Object.assign({}, defaults.paymentMethods, raw.paymentMethods || {}),
    groups: Array.isArray(raw.groups) ? raw.groups : defaults.groups,
    users: raw.users && typeof raw.users === 'object' ? raw.users : {},
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    orderSeq: Number(raw.orderSeq) || 1001,
    managers: raw.managers && typeof raw.managers === 'object' ? raw.managers : {},
    channelPost: {
      channels: Array.isArray(rawCp.channels) ? rawCp.channels : [],
      mainButton: Object.assign({}, defaults.channelPost.mainButton, rawCp.mainButton || {}),
      extraButtons: Array.isArray(rawCp.extraButtons) ? rawCp.extraButtons : [],
      customTitle: typeof rawCp.customTitle === 'string' ? rawCp.customTitle : '',
      titleLinkEnabled: rawCp.titleLinkEnabled !== false,
    },
    incomingSms: Array.isArray(raw.incomingSms) ? raw.incomingSms : [],
    supportMap: raw.supportMap && typeof raw.supportMap === 'object' ? raw.supportMap : {},
  };
}

function loadDB() {
  const defaults = createDefaultDB();
  try {
    if (!fs.existsSync(DATA_FILE)) return defaults;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return mergeDBWithDefaults(raw);
  } catch (err) {
    console.error('Failed to read DB file, using defaults:', err.message);
    return defaults;
  }
}

const DB = loadDB();
let saveTimer = null;
let fbSaveTimer = null;
let fbSaving = false;
let fbDirty = false;
let fbReady = false;
let fbTokenCache = { token: '', expiresAt: 0 };

function base64UrlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFirebaseAccessToken() {
  if (!FIREBASE_CRED) return '';
  if (fbTokenCache.token && Date.now() < fbTokenCache.expiresAt) {
    return fbTokenCache.token;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: FIREBASE_CRED.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer
    .sign(FIREBASE_CRED.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const jwt = `${unsigned}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: jwt,
  });
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`Firebase OAuth error: ${data.error_description || data.error || res.status}`);
  }
  fbTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, (Number(data.expires_in) || 3600) - 120) * 1000,
  };
  return data.access_token;
}

function persistLocalNow() {
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(DB, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('Failed to save DB locally:', err.message);
  }
}

async function saveToFirebaseNow() {
  if (!FIREBASE_CRED || !FIREBASE_DB_URL) return false;
  if (fbSaving) {
    fbDirty = true;
    return false;
  }
  fbSaving = true;
  fbDirty = false;
  try {
    const token = await getFirebaseAccessToken();
    const res = await fetch(`${FIREBASE_DB_URL}/${FIREBASE_DB_PATH}.json`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(DB),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${errTxt.slice(0, 120)}`);
    }
    return true;
  } catch (err) {
    console.error('Firebase save error:', err.message);
    return false;
  } finally {
    fbSaving = false;
    if (fbDirty) {
      saveToFirebaseNow().catch(() => {});
    }
  }
}

async function loadFromFirebase() {
  if (!FIREBASE_CRED || !FIREBASE_DB_URL) return;
  try {
    const token = await getFirebaseAccessToken();
    const res = await fetch(`${FIREBASE_DB_URL}/${FIREBASE_DB_PATH}.json`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${errTxt.slice(0, 150)}`);
    }
    const data = await res.json();
    if (data && typeof data === 'object') {
      const merged = mergeDBWithDefaults(data);
      Object.assign(DB, merged);
      persistLocalNow();
      fbReady = true;
      console.log(`🔥 Firebase RTDB loaded (${Object.keys(DB.users).length} users, ${DB.groups.length} groups, ${DB.orders.length} orders)`);
    } else if (data === null) {
      fbReady = true;
      await saveToFirebaseNow();
      console.log('🔥 Firebase RTDB initialized with current bot database.');
    }
  } catch (err) {
    console.error('⚠️ Firebase load failed (continuing with local DB; check FIREBASE_DB_URL & RTDB rules):', err.message);
  }
}

function scheduleFirebaseSave() {
  if (!FIREBASE_CRED || !FIREBASE_DB_URL || !fbReady) return;
  clearTimeout(fbSaveTimer);
  fbSaveTimer = setTimeout(() => {
    saveToFirebaseNow().catch(() => {});
  }, 800);
}

function persistNow() {
  persistLocalNow();
  if (FIREBASE_CRED && FIREBASE_DB_URL && fbReady) {
    saveToFirebaseNow().catch(() => {});
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistLocalNow, 250);
  scheduleFirebaseSave();
}

// In-memory FSM states (cleared naturally on restart)
const userStates = new Map(); // userId -> { step, data }

/* =========================================================
   3. HELPERS & SAFE FORMATTING
   ========================================================= */
const MANAGER_PERMS = [
  { key: 'approvePayments', label: 'পেমেন্ট রিভিউ' },
  { key: 'manageGroups', label: 'গ্রুপ ম্যানেজ' },
  { key: 'manualGrant', label: 'ম্যানুয়াল/রিমুভ' },
  { key: 'managePayments', label: 'পেমেন্ট সেটিংস' },
  { key: 'broadcast', label: 'ব্রডকাস্ট' },
  { key: 'manageTexts', label: 'ওয়েলকাম/লিংক' },
  { key: 'supportReply', label: 'সাপোর্ট রিপ্লাই' },
  { key: 'viewStats', label: 'রিপোর্ট' },
  { key: 'manageUsers', label: 'ইউজার ম্যানেজ' },
  { key: 'channelPost', label: 'চ্যানেল পোস্ট' },
];

function isSuperAdmin(userId) {
  return ADMIN_IDS.has(String(userId));
}

function isAdmin(userId) {
  const id = String(userId);
  return ADMIN_IDS.has(id) || Boolean(DB.managers && DB.managers[id]);
}

function hasPerm(userId, permKey) {
  const id = String(userId);
  if (ADMIN_IDS.has(id)) return true;
  const mgr = DB.managers && DB.managers[id];
  if (!mgr || !mgr.perms) return false;
  return Boolean(mgr.perms[permKey]);
}

function getStaffIds(permKey) {
  const ids = new Set(Array.from(ADMIN_IDS));
  if (DB.managers && typeof DB.managers === 'object') {
    for (const [id, mgr] of Object.entries(DB.managers)) {
      if (!permKey || (mgr && mgr.perms && mgr.perms[permKey])) {
        ids.add(String(id));
      }
    }
  }
  return Array.from(ids);
}

function isPremiumUser(userId) {
  const uid = String(userId);
  return DB.orders.some((o) => o.userId === uid && o.status === 'approved' && !o.removed);
}

function maskBuyerName(name) {
  const clean = String(name || 'User').trim();
  if (clean.length <= 2) return clean.charAt(0) + '•••';
  return clean.slice(0, 2) + '•'.repeat(Math.min(6, Math.max(3, clean.length - 2)));
}

function maskTrxId(trxId, proofType) {
  const clean = String(trxId || '').trim();
  if (!clean) return '••••••';
  if (proofType === 'last4' || /^\d{4}$/.test(clean)) return '••••' + clean.slice(-2);
  if (clean.length <= 4) return '••' + clean.slice(-2);
  return clean.slice(0, 2) + '••••••' + clean.slice(-2);
}

function extractForwardedUser(msg) {
  if (!msg) return null;
  if (msg.forward_origin && msg.forward_origin.type === 'user' && msg.forward_origin.sender_user) {
    const u = msg.forward_origin.sender_user;
    return {
      id: String(u.id),
      name: [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || 'User',
      username: u.username ? String(u.username) : '',
    };
  }
  if (msg.forward_from && !msg.forward_from.is_bot) {
    const u = msg.forward_from;
    return {
      id: String(u.id),
      name: [u.first_name, u.last_name].filter(Boolean).join(' ').trim() || 'User',
      username: u.username ? String(u.username) : '',
    };
  }
  return null;
}

async function fastBroadcast(userIds, sendFn) {
  const BATCH_SIZE = 20;
  let sentOk = 0;
  let failed = 0;
  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const batch = userIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(batch.map((id) => sendFn(id)));
    for (const r of results) {
      if (r.status === 'fulfilled') sentOk++;
      else failed++;
    }
    if (i + BATCH_SIZE < userIds.length) {
      await new Promise((res) => setTimeout(res, 110));
    }
  }
  return { sentOk, failed };
}

async function announceSale(order) {
  const isManual = order.methodId === 'manual';
  const isRef = order.methodId === 'referral';
  const curr = isRef ? 'Free (Referral)' : isManual ? 'VIP Grant' : order.currency === 'USDT' ? `$${order.amount} USDT` : order.currency === 'INR' ? `${order.amount} BDT (India QR)` : `${order.amount} BDT`;
  const maskedBuyer = maskBuyerName(order.userName);
  const maskedTrx = isManual || isRef ? 'HIDDEN' : maskTrxId(order.trxId, order.proofType);

  const reviewCaption =
    `🎉 <b>নতুন প্রিমিয়াম মেম্বারশিপ সফল!</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n` +
    `👤 ক্রেতা: <b>${esc(maskedBuyer)}</b> <i>(প্রাইভেট)</i>\n` +
    `💳 মাধ্যম: <b>${esc(order.methodName)}</b>\n` +
    `💰 মূল্য: <b>${esc(curr)}</b>\n` +
    `🧾 TrxID: <code>${esc(maskedTrx)}</code> <i>(নিরাপত্তার জন্য ঢেকে রাখা)</i>\n` +
    `🔒 ব্যালেন্স ও ব্যক্তিগত তথ্য সুরক্ষিত\n` +
    `🕒 সময়: ${fmtDate(order.approvedAt || Date.now())}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `✅ <i>অটো-ভেরিফাইড সেল · আপনিও নিতে নিচের বাটনে ক্লিক করুন!</i>`;

  const botUrl = BOT_USERNAME ? `https://t.me/${BOT_USERNAME}?start=buy` : '';
  const channelKb = botUrl
    ? { inline_keyboard: [[{ text: '👑 প্রিমিয়াম গ্রুপ কিনুন', url: botUrl }]] }
    : undefined;

  // 1) Auto-post to Customer Review Channel
  const reviewTarget = String(DB.settings.reviewChannelId || '').trim();
  if (DB.settings.autoPostReviewChannel && reviewTarget) {
    const chId = reviewTarget.startsWith('@') || /^-?\d+$/.test(reviewTarget) ? reviewTarget : `@${reviewTarget}`;
    try {
      if (DB.settings.postScreenshotWithSpoiler && order.screenshotFileId) {
        await tgCall('sendPhoto', {
          chat_id: chId,
          photo: order.screenshotFileId,
          caption: reviewCaption.slice(0, 1020),
          parse_mode: 'HTML',
          has_spoiler: true,
          reply_markup: channelKb,
        });
      } else {
        await tgCall('sendMessage', {
          chat_id: chId,
          text: reviewCaption,
          parse_mode: 'HTML',
          reply_markup: channelKb,
        });
      }
    } catch (err) {
      console.warn('Auto review channel post failed:', err.message);
    }
  }

  // 2) Auto-broadcast to all bot users (fast parallel batches, no buyer PII leaked!)
  if (DB.settings.autoBroadcastSale) {
    const ids = Object.keys(DB.users).filter((id) => !DB.users[id].banned && id !== String(order.userId));
    const userMsg =
      `🔥 <b>নতুন ভিআইপি সেল আপডেট!</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `এইমাত্র একজন সদস্য <b>${esc(order.groupName)}</b>-এ জয়েন করেছেন! 🎉\n` +
      `💳 মাধ্যম: <b>${esc(order.methodName)}</b> · 💰 <b>${esc(curr)}</b>\n` +
      `🔒 <i>ক্রেতার পরিচয় ও পেমেন্ট তথ্য সম্পূর্ণ গোপন রাখা হয়েছে।</i>`;
    const kb = {
      inline_keyboard: [[{ text: '👑 আমিও প্রিমিয়াম নেব', callback_data: `grp:${order.groupId}` }]],
    };
    fastBroadcast(ids, (uid) =>
      tgCall('sendMessage', {
        chat_id: uid,
        text: userMsg,
        parse_mode: 'HTML',
        reply_markup: kb,
      })
    ).catch(() => {});
  }
}

function esc(val) {
  return String(val == null ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch (_) {}
  return '';
}

function fmtDate(ts) {
  try {
    return new Date(ts).toLocaleString('en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch (_) {
    return new Date(ts).toISOString();
  }
}

function progressBar(current, target) {
  const safeTarget = Math.max(1, target);
  const ratio = Math.min(1, Math.max(0, current / safeTarget));
  const filled = Math.round(ratio * 10);
  return '▓'.repeat(filled) + '░'.repeat(10 - filled);
}

function getOrCreateUser(from, refBy) {
  const id = String(from.id);
  const now = Date.now();
  const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || 'User';
  const username = from.username ? String(from.username) : '';

  if (!DB.users[id]) {
    const validRef =
      refBy && refBy !== id && /^\d+$/.test(refBy) && DB.users[refBy] ? refBy : '';
    DB.users[id] = {
      id,
      name: fullName,
      username,
      lang: 'bn',
      referrals: 0,
      refBalance: 0,
      referredBy: validRef,
      refCredited: false,
      banned: false,
      joinedAt: now,
      lastActive: now,
    };
    if (validRef && !DB.settings.forceJoinEnabled) {
      creditReferrer(id);
    }
    scheduleSave();
    return { user: DB.users[id], isNew: true };
  }

  const u = DB.users[id];
  u.name = fullName;
  u.username = username;
  u.lastActive = now;
  scheduleSave();
  return { user: u, isNew: false };
}

function creditReferrer(newUserId) {
  const u = DB.users[newUserId];
  if (!u || !u.referredBy || u.refCredited) return;
  const referrer = DB.users[u.referredBy];
  if (!referrer) return;
  u.refCredited = true;
  referrer.referrals = (referrer.referrals || 0) + 1;
  referrer.refBalance = (referrer.refBalance || 0) + 1;
  scheduleSave();

  const isEn = referrer.lang === 'en';
  const target = Math.max(1, Number(DB.settings.referralTarget) || 10);
  const msg = isEn
    ? `🎉 <b>New Referral Joined!</b>\n━━━━━━━━━━━━━━━━━━━━\n👤 Friend: <b>${esc(u.name)}</b>\n🎁 Your Balance: <b>${referrer.refBalance} / ${target}</b>\n${progressBar(referrer.refBalance, target)}`
    : `🎉 <b>নতুন রেফারেল যুক্ত হয়েছে!</b>\n━━━━━━━━━━━━━━━━━━━━\n👤 বন্ধু: <b>${esc(u.name)}</b>\n🎁 আপনার ব্যালেন্স: <b>${referrer.refBalance} / ${target}</b>\n${progressBar(referrer.refBalance, target)}`;

  tgCall('sendMessage', {
    chat_id: referrer.id,
    text: msg,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: isEn ? '🎁 Open Referral' : '🎁 রেফারেল দেখুন', callback_data: 'referral' }]],
    },
  }).catch(() => {});
}

function getLang(userId) {
  return (DB.users[String(userId)] && DB.users[String(userId)].lang) || 'bn';
}

function tr(userId, bn, en) {
  return getLang(userId) === 'en' ? en : bn;
}

/* =========================================================
   4. TELEGRAM BOT API WRAPPERS
   ========================================================= */
const VALID_BTN_STYLES = new Set(['success', 'primary', 'danger']);

function inferButtonStyle(btn) {
  if (!btn || typeof btn !== 'object') return null;
  if (btn.style && VALID_BTN_STYLES.has(btn.style)) return btn.style;

  const text = String(btn.text || '');
  const lower = text.toLowerCase();
  const cb = String(btn.callback_data || '');

  // Positive reversals must stay green even though they contain "রিমুভ"/"ব্যান"
  if (text.includes('আনব্যান') || text.includes('আনরিমুভ') || cb.startsWith('adm_unrm:')) {
    return 'success';
  }
  if (text.startsWith('❌') || text.startsWith('⏸') || text.startsWith('🚫') || text.startsWith('🗑️')) {
    return 'danger';
  }
  // Red: Back, Cancel, Delete, Reject, Remove, Ban, End Chat, Turn Off
  if (
    /ব্যাক|বাতিল|ডিলিট|রিজেক্ট|রিমুভ|ব্যান|চ্যাট শেষ|বন্ধ করুন|মেইন মেনুতে ফিরুন|cancel|back|delete|reject|remove|ban|end chat|disable/.test(lower) ||
    cb === 'adm_gw_cancel' ||
    cb === 'adm_cpw_no' ||
    cb === 'support_end' ||
    cb.startsWith('adm_no:') ||
    cb.startsWith('adm_skipno:') ||
    cb.startsWith('adm_gdel:') ||
    cb.startsWith('adm_mdel:') ||
    cb.startsWith('adm_rm:') ||
    cb.startsWith('adm_cp_cdel:') ||
    cb.startsWith('adm_cp_bd:')
  ) {
    return 'danger';
  }
  // Green: Urgent, Buy, Paid, Approve, Join, Save, Post, Add/New, Claim, Verify, Next
  if (
    text.startsWith('✅') ||
    text.startsWith('🟢') ||
    /প্রিমিয়াম|কিনুন|টাকা পাঠিয়েছি|অ্যাপ্রুভ|জয়েন|পোস্ট করুন|এখনই পোস্ট|সেভ|যোগ করুন|নতুন|পরের ধাপ|চালু করুন|ক্লেম|যাচাই|ব্রডকাস্ট|ফ্রি গ্রুপ|buy|paid|approve|join|save|post now|claim|verify|next|unlock|enable|manual/.test(lower) ||
    cb.startsWith('adm_ok:') ||
    cb.startsWith('paid:') ||
    cb === 'check_join' ||
    cb === 'claim_ref' ||
    cb === 'adm_gadd' ||
    cb === 'adm_madd' ||
    cb === 'adm_mgrant' ||
    cb === 'adm_cp_new' ||
    cb === 'adm_cpw_go' ||
    cb === 'adm_cpw_cnext'
  ) {
    return 'success';
  }
  // Blue (primary): all navigation, info, payment methods, settings & secondary actions
  return 'primary';
}

function autoStyleKeyboard(replyMarkup) {
  if (!replyMarkup || !Array.isArray(replyMarkup.inline_keyboard)) return replyMarkup;
  return {
    ...replyMarkup,
    inline_keyboard: replyMarkup.inline_keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== 'object') return btn;
            const style = inferButtonStyle(btn);
            return style ? { ...btn, style } : btn;
          })
        : row
    ),
  };
}

function stripKeyboardStyles(replyMarkup) {
  if (!replyMarkup || !Array.isArray(replyMarkup.inline_keyboard)) return replyMarkup;
  return {
    ...replyMarkup,
    inline_keyboard: replyMarkup.inline_keyboard.map((row) =>
      Array.isArray(row)
        ? row.map((btn) => {
            if (!btn || typeof btn !== 'object') return btn;
            const copy = { ...btn };
            delete copy.style;
            return copy;
          })
        : row
    ),
  };
}

async function tgCall(method, payload = {}) {
  const finalPayload =
    payload && payload.reply_markup && Array.isArray(payload.reply_markup.inline_keyboard)
      ? { ...payload, reply_markup: autoStyleKeyboard(payload.reply_markup) }
      : payload;

  const res = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(finalPayload),
  });
  const data = await res.json();
  if (!data.ok) {
    // Silent fallback when editing unchanged messages
    if (String(data.description || '').includes('message is not modified')) {
      return { ok: true, unchanged: true };
    }
    // Backward-compatible retry if a server rejects the optional button `style` field
    if (
      finalPayload !== payload &&
      /style/i.test(String(data.description || ''))
    ) {
      const retryPayload = { ...payload, reply_markup: stripKeyboardStyles(payload.reply_markup) };
      const res2 = await fetch(`${API_BASE}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retryPayload),
      });
      const data2 = await res2.json();
      if (data2.ok) return data2.result;
      if (String(data2.description || '').includes('message is not modified')) {
        return { ok: true, unchanged: true };
      }
      throw new Error(`Telegram ${method} error: ${data2.description || res2.status}`);
    }
    throw new Error(`Telegram ${method} error: ${data.description || res.status}`);
  }
  return data.result;
}

async function sendOrEdit(chatId, messageId, text, replyMarkup, opts = {}) {
  const base = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: opts.preview !== true,
  };
  if (replyMarkup) base.reply_markup = replyMarkup;

  if (messageId) {
    try {
      return await tgCall('editMessageText', { ...base, message_id: messageId });
    } catch (_) {
      // e.g., previous message was a photo — delete & send fresh text message
      try { await tgCall('deleteMessage', { chat_id: chatId, message_id: messageId }); } catch (__) {}
    }
  }
  return tgCall('sendMessage', base);
}

async function answerCb(cbId, text, showAlert = false) {
  try {
    await tgCall('answerCallbackQuery', {
      callback_query_id: cbId,
      text: text || undefined,
      show_alert: showAlert,
    });
  } catch (_) {}
}

async function checkForceJoin(userId) {
  if (!DB.settings.forceJoinEnabled || !DB.settings.forceJoinChannel || isAdmin(userId)) {
    return true;
  }
  const ch = DB.settings.forceJoinChannel.trim();
  const targetChat = ch.startsWith('@') || /^-?\d+$/.test(ch) ? ch : `@${ch}`;
  try {
    const member = await tgCall('getChatMember', { chat_id: targetChat, user_id: Number(userId) });
    return ['member', 'administrator', 'creator'].includes(member.status);
  } catch (_) {
    // If bot isn't admin in that channel, don't lock out users permanently
    return true;
  }
}

async function generateInviteLink(group) {
  if (!group) return '';
  if (group.chatId && /^-?\d+$/.test(String(group.chatId).trim())) {
    try {
      const linkObj = await tgCall('createChatInviteLink', {
        chat_id: String(group.chatId).trim(),
        member_limit: 1,
        name: `VIP_${Date.now()}`,
      });
      if (linkObj && linkObj.invite_link) return linkObj.invite_link;
    } catch (err) {
      console.warn('Could not create one-time invite link, falling back to saved link:', err.message);
    }
  }
  return safeUrl(group.inviteLink);
}

/* =========================================================
   5. KEYBOARDS & PREMIUM UI SCREENS
   ========================================================= */
function mainMenuKeyboard(userId) {
  const isEn = getLang(userId) === 'en';
  const reviewUrl = safeUrl(DB.settings.reviewLink);
  const demoUrl = safeUrl(DB.settings.demoLink);
  const rows = [
    [{ text: isEn ? '👑 Premium Group List' : '👑 প্রিমিয়াম গ্রুপ লিস্ট', callback_data: 'groups' }],
    [
      reviewUrl
        ? { text: isEn ? '⭐ Customer Reviews' : '⭐ কাস্টমার রিভিউ', url: reviewUrl }
        : { text: isEn ? '⭐ Customer Reviews' : '⭐ কাস্টমার রিভিউ', callback_data: 'reviews' },
      demoUrl
        ? { text: isEn ? '👀 Demo Group' : '👀 ডেমো গ্রুপ', url: demoUrl }
        : { text: isEn ? '👀 Demo Group' : '👀 ডেমো গ্রুপ', callback_data: 'demo' },
    ],
    [
      { text: isEn ? '👤 My Account' : '👤 আমার একাউন্ট', callback_data: 'account' },
      { text: isEn ? '🎁 Free Group (Refer)' : '🎁 ফ্রি গ্রুপ রেফার করে', callback_data: 'referral' },
    ],
    [
      { text: isEn ? '📖 How to Buy?' : '📖 কীভাবে গ্রুপ কিনব?', callback_data: 'howto' },
      { text: isEn ? '🌐 বাংলা / English' : '🌐 English / বাংলা', callback_data: 'lang_toggle' },
    ],
    [{ text: isEn ? '🆘 Help (Message Admin)' : '🆘 সাহায্য (এডমিনকে মেসেজ)', callback_data: 'support' }],
  ];
  if (isAdmin(userId)) {
    rows.push([{ text: isSuperAdmin(userId) ? '🛡️ এডমিন প্যানেল (/admin)' : '👮 ম্যানেজার প্যানেল (/admin)', callback_data: 'adm' }]);
  }
  return { inline_keyboard: rows };
}

function formatWelcomeText(user) {
  const isEn = user.lang === 'en';
  const template = String((isEn ? DB.settings.welcomeEn : DB.settings.welcomeBn) || '');
  const fullName = String(user.name || 'User').trim() || 'User';
  const firstName = fullName.split(/\s+/)[0] || fullName;
  const hasNameTag = /\{(name|first_name|full_name)\}/i.test(template);

  let rendered = template
    .replace(/\{first_name\}/gi, esc(firstName))
    .replace(/\{full_name\}/gi, esc(fullName))
    .replace(/\{name\}/gi, esc(fullName))
    .replace(/\{id\}/gi, esc(user.id))
    .replace(/\{username\}/gi, user.username ? `@${esc(user.username)}` : 'N/A')
    .replace(/\{referrals\}/gi, String(user.referrals || 0))
    .replace(/\{balance\}/gi, String(user.refBalance || 0));

  const mode = DB.settings.welcomePrefixMode || 'hello';
  if (!hasNameTag && mode !== 'off') {
    const greetWord =
      mode === 'hey' ? (isEn ? 'Hey' : 'হেই') : isEn ? 'Hello' : 'হ্যালো';
    rendered = `👋 <b>${greetWord} ${esc(fullName)}!</b>\n\n${rendered}`;
  }
  return rendered;
}

async function showForceJoinScreen(chatId, userId, messageId) {
  const isEn = getLang(userId) === 'en';
  const ch = DB.settings.forceJoinChannel.trim().replace(/^@/, '');
  const url = ch.startsWith('http') ? safeUrl(ch) : `https://t.me/${ch}`;
  const text = isEn
    ? '🔒 <b>Join Our Channel First</b>\n━━━━━━━━━━━━━━━━━━━━\nPlease join our official channel to unlock the bot and referral rewards.'
    : '🔒 <b>আগে অফিসিয়াল চ্যানেলে জয়েন করুন</b>\n━━━━━━━━━━━━━━━━━━━━\nবটটি ব্যবহার করতে এবং রেফারেল সুবিধা পেতে প্রথমে আমাদের অফিসিয়াল চ্যানেলে জয়েন করুন।';
  const kb = {
    inline_keyboard: [
      ...(url ? [[{ text: isEn ? '📢 Join Channel' : '📢 চ্যানেলে জয়েন করুন', url }]] : []),
      [{ text: isEn ? '✅ I Have Joined' : '✅ জয়েন করেছি', callback_data: 'check_join' }],
    ],
  };
  await sendOrEdit(chatId, messageId, text, kb);
}

async function showHome(chatId, userId, messageId) {
  userStates.delete(String(userId));
  const user = DB.users[String(userId)];
  const joined = await checkForceJoin(userId);
  if (!joined) return showForceJoinScreen(chatId, userId, messageId);

  const text = formatWelcomeText(user);
  const kb = mainMenuKeyboard(userId);

  const banner = String(DB.settings.welcomeBanner || '').trim();
  const isValidBanner = banner && (safeUrl(banner) || /^[A-Za-z0-9_-]{20,}$/.test(banner));

  if (!messageId && isValidBanner) {
    try {
      return await tgCall('sendPhoto', {
        chat_id: chatId,
        photo: safeUrl(banner) || banner,
        caption: text.slice(0, 1020),
        parse_mode: 'HTML',
        reply_markup: kb,
      });
    } catch (_) {}
  }
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showGroupList(chatId, userId, messageId) {
  userStates.delete(String(userId));
  const isEn = getLang(userId) === 'en';
  const activeGroups = DB.groups.filter((g) => g.active !== false);

  if (activeGroups.length === 0) {
    return sendOrEdit(
      chatId,
      messageId,
      isEn
        ? '👑 <b>Premium Group List</b>\n━━━━━━━━━━━━━━━━━━━━\nNo groups available right now. Please check back soon.'
        : '👑 <b>প্রিমিয়াম গ্রুপ লিস্ট</b>\n━━━━━━━━━━━━━━━━━━━━\nএই মুহূর্তে কোনো গ্রুপ যুক্ত নেই। অনুগ্রহ করে পরে আবার দেখুন।',
      { inline_keyboard: [[{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }]] }
    );
  }

  const rows = activeGroups.map((g) => [
    {
      text: `${g.name} — ${g.priceBdt}৳ / $${g.priceUsd}`,
      callback_data: `grp:${g.id}`,
    },
  ]);
  rows.push([{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }]);

  const text = isEn
    ? '👑 <b>Premium Group List</b>\n━━━━━━━━━━━━━━━━━━━━\n✨ Choose any VIP group below to view details and payment options:\n'
    : '👑 <b>প্রিমিয়াম গ্রুপ লিস্ট</b>\n━━━━━━━━━━━━━━━━━━━━\n✨ নিচ থেকে আপনার পছন্দের ভিআইপি গ্রুপটি সিলেক্ট করুন। প্রতিটি বাটনে দাম দেওয়া আছে:\n';

  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showCountrySelection(chatId, userId, groupId, messageId) {
  userStates.delete(String(userId));
  const isEn = getLang(userId) === 'en';
  const group = DB.groups.find((g) => g.id === groupId && g.active !== false);
  if (!group) return showGroupList(chatId, userId, messageId);

  const desc = isEn ? group.descEn || group.descBn : group.descBn || group.descEn;
  const text = isEn
    ? `🛍️ <b>You are purchasing:</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📦 <b>${esc(group.name)}</b>\n` +
      `💰 <b>Price:</b> <b>${group.priceBdt}৳</b>  |  <b>$${group.priceUsd} USDT</b>\n` +
      (desc ? `\n${esc(desc)}\n` : '') +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🌍 <b>Which country's payment system would you like to use to purchase this group?</b>\n\n` +
      `Select your payment country below 👇`
    : `🛍️ <b>আপনি কিনতে চাচ্ছেন:</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `📦 <b>${esc(group.name)}</b>\n` +
      `💰 <b>দাম:</b> <b>${group.priceBdt}৳</b>  |  <b>$${group.priceUsd} USDT</b>\n` +
      (desc ? `\n${esc(desc)}\n` : '') +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `🌍 <b>আপনি কোন দেশের পেমেন্ট সিস্টেম ব্যবহার করে টাকা পাঠিয়ে গ্রুপটি কিনতে চান?</b>\n\n` +
      `নিচে আপনার পেমেন্ট দেশ সিলেক্ট করুন 👇`;

  const kb = {
    inline_keyboard: [
      [
        { text: isEn ? '🇧🇩 Bangladesh' : '🇧🇩 বাংলাদেশ', callback_data: `ctry:${group.id}:bd`, style: 'success' },
        { text: isEn ? '🇮🇳 India' : '🇮🇳 ইন্ডিয়া', callback_data: `ctry:${group.id}:in`, style: 'primary' },
      ],
      [{ text: isEn ? '⬅️ Back' : '⬅️ পিছনে', callback_data: 'groups' }],
    ],
  };
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showPaymentMethods(chatId, userId, groupId, messageId, country = 'bd') {
  userStates.delete(String(userId));
  const isEn = getLang(userId) === 'en';
  const group = DB.groups.find((g) => g.id === groupId && g.active !== false);
  if (!group) return showGroupList(chatId, userId, messageId);

  const isIndia = country === 'in';
  const enabled = Object.values(DB.paymentMethods).filter((m) => {
    if (!m.enabled) return false;
    if (isIndia) return m.id === 'india_qr' || m.id === 'binance';
    return m.id !== 'india_qr';
  });

  const methodBtns = [];
  for (let i = 0; i < enabled.length; i += 2) {
    const pair = enabled.slice(i, i + 2).map((m) => ({
      text: `${m.emoji} ${isEn ? m.nameEn : m.nameBn}`,
      callback_data: `pay:${group.id}:${m.id}:${isIndia ? 'in' : 'bd'}`,
    }));
    methodBtns.push(pair);
  }
  methodBtns.push([{ text: isEn ? '⬅️ Back' : '⬅️ পিছনে', callback_data: `grp:${group.id}` }]);

  const desc = isEn ? group.descEn || group.descBn : group.descBn || group.descEn;
  const header = isIndia
    ? `🇮🇳 <b>India Payment</b>\n💳 ${isEn ? 'Select your preferred payment method' : 'আপনার পছন্দের পেমেন্ট মাধ্যম সিলেক্ট করুন'} 👇`
    : `🇧🇩 <b>Bangladesh Payment</b>\n💳 ${isEn ? 'Select your preferred payment method' : 'আপনার পছন্দের পেমেন্ট মাধ্যম সিলেক্ট করুন'} 👇`;

  const text =
    `🛍️ <b>${esc(group.name)}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💰 ${isEn ? 'Price' : 'মূল্য'}: <b>${group.priceBdt} BDT</b>  |  <b>$${group.priceUsd} USDT</b>\n` +
    (desc ? `\n${esc(desc)}\n` : '') +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    header;

  return sendOrEdit(chatId, messageId, text, { inline_keyboard: methodBtns });
}

async function showPaymentDetails(chatId, userId, groupId, methodId, messageId, country = '') {
  userStates.delete(String(userId));
  const isEn = getLang(userId) === 'en';
  const group = DB.groups.find((g) => g.id === groupId && g.active !== false);
  const method = DB.paymentMethods[methodId];
  if (!group || !method || !method.enabled) return showGroupList(chatId, userId, messageId);

  const isIndiaQr = method.id === 'india_qr';
  const isBinance = method.currency === 'USDT';
  const backCountry = country === 'in' || isIndiaQr ? 'in' : 'bd';
  const priceText = isBinance
    ? `$${group.priceUsd} USDT`
    : isIndiaQr
    ? `${group.priceBdt} BDT / $${group.priceUsd} USDT`
    : `${group.priceBdt} BDT`;
  const instr = isEn ? method.instructionsEn || method.instructionsBn : method.instructionsBn;
  const idLabel = isBinance
    ? 'Binance Pay ID'
    : isIndiaQr
    ? isEn ? 'UPI ID / Details' : 'UPI ID / ডিটেইলস'
    : isEn ? 'Personal Number' : 'পার্সোনাল নাম্বার';

  const text =
    `${method.emoji} <b>${esc(isEn ? method.nameEn : method.nameBn)} Payment</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📦 ${isEn ? 'Group' : 'গ্রুপ'}: <b>${esc(group.name)}</b>\n` +
    `💰 ${isEn ? 'Amount' : 'পরিমাণ'}: <b>${priceText}</b>\n` +
    `🏷 ${isEn ? 'Account Type' : 'অ্যাকাউন্ট টাইপ'}: <b>${esc(method.typeLabel)}</b>\n\n` +
    `📋 <b>${idLabel}</b> (Tap to copy):\n` +
    `<code>${esc(method.number)}</code>\n\n` +
    `📌 <b>${isEn ? 'Instructions' : 'নির্দেশনা'}:</b>\n` +
    `${instr}\n\n` +
    `📎 <b>${isEn ? 'Required to submit' : 'যা যা দিতে হবে'}:</b>\n` +
    `• ${isEn ? 'Payment Screenshot (Photo)' : 'পেমেন্টের স্ক্রিনশট (ছবি)'}\n` +
    `• ${isIndiaQr ? (isEn ? 'UTR / TrxID' : 'UTR / TrxID নাম্বার') : (isEn ? 'TrxID OR last 4 digits of sender number' : 'TrxID অথবা যে নাম্বার থেকে পাঠিয়েছেন তার শেষ ৪ ডিজিট')}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (isEn
      ? '👇 After sending payment, tap <b>I Have Paid</b> below:'
      : '👇 টাকা পাঠানোর পর নিচের <b>টাকা পাঠিয়েছি</b> বাটনে ক্লিক করুন:');

  const kb = {
    inline_keyboard: [
      [{ text: isEn ? '✅ I Have Paid' : '✅ টাকা পাঠিয়েছি', callback_data: `paid:${group.id}:${method.id}:${backCountry}` }],
      [{ text: isEn ? '⬅️ Back' : '⬅️ পিছনে', callback_data: `ctry:${group.id}:${backCountry}` }],
    ],
  };

  if (isIndiaQr) {
    const qr = String(method.qrPhoto || '').trim();
    const isValidQr = qr && (safeUrl(qr) || /^[A-Za-z0-9_-]{20,}$/.test(qr));
    if (isValidQr) {
      if (messageId) {
        try { await tgCall('deleteMessage', { chat_id: chatId, message_id: messageId }); } catch (_) {}
      }
      try {
        return await tgCall('sendPhoto', {
          chat_id: chatId,
          photo: safeUrl(qr) || qr,
          caption: text.slice(0, 1020),
          parse_mode: 'HTML',
          reply_markup: kb,
        });
      } catch (_) {}
    }
  }
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showAccount(chatId, userId, messageId) {
  userStates.delete(String(userId));
  const u = DB.users[String(userId)];
  const isEn = u.lang === 'en';
  const myOrders = DB.orders.filter((o) => o.userId === String(userId));
  const approvedOrders = myOrders.filter((o) => o.status === 'approved');
  const pendingOrders = myOrders.filter((o) => o.status === 'pending');
  const spentBdt = approvedOrders
    .filter((o) => o.currency === 'BDT')
    .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
  const spentUsd = approvedOrders
    .filter((o) => o.currency === 'USDT')
    .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);

  const text =
    `👤 <b>${isEn ? 'My Account' : 'আমার একাউন্ট'}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🪪 ${isEn ? 'Name' : 'নাম'}: <b>${esc(u.name)}</b>\n` +
    `🔗 ${isEn ? 'Username' : 'ইউজারনেম'}: ${u.username ? `@${esc(u.username)}` : '—'}\n` +
    `🆔 User ID: <code>${esc(u.id)}</code>\n` +
    `🌐 ${isEn ? 'Language' : 'ভাষা'}: <b>${isEn ? 'English' : 'বাংলা'}</b>\n` +
    `📅 ${isEn ? 'Joined' : 'যোগদান'}: ${fmtDate(u.joinedAt)}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🎁 ${isEn ? 'Total Referrals' : 'মোট রেফারেল'}: <b>${u.referrals || 0}</b>\n` +
    `✨ ${isEn ? 'Referral Balance' : 'রেফারেল ব্যালেন্স'}: <b>${u.refBalance || 0}</b>\n` +
    `🛍 ${isEn ? 'Purchases' : 'মোট কেনাকাটা'}: <b>${approvedOrders.length}</b>\n` +
    `⏳ ${isEn ? 'Pending' : 'পেন্ডিং পেমেন্ট'}: <b>${pendingOrders.length}</b>\n` +
    `💰 ${isEn ? 'Total Spent' : 'মোট খরচ'}: <b>${spentBdt} BDT${spentUsd ? ` · $${spentUsd}` : ''}</b>`;

  const kb = {
    inline_keyboard: [
      [
        { text: isEn ? '💳 My Payments' : '💳 আমার পেমেন্ট', callback_data: 'my_payments' },
        { text: isEn ? '🛍 My Purchases' : '🛍 আমার কেনাকাটা', callback_data: 'my_purchases' },
      ],
      [{ text: isEn ? '🎁 Free Group (Refer)' : '🎁 ফ্রি গ্রুপ রেফার করে', callback_data: 'referral' }],
      [{ text: isEn ? '🌐 Change Language (BN/EN)' : '🌐 ভাষা পরিবর্তন (EN/BN)', callback_data: 'lang_toggle' }],
      [{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }],
    ],
  };
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showMyPayments(chatId, userId, messageId) {
  const isEn = getLang(userId) === 'en';
  const myOrders = DB.orders
    .filter((o) => o.userId === String(userId))
    .slice()
    .reverse()
    .slice(0, 12);

  let body = '';
  if (myOrders.length === 0) {
    body = isEn
      ? '\nℹ️ You have not submitted any payments yet.'
      : '\nℹ️ আপনি এখনো কোনো পেমেন্ট সাবমিট করেননি।';
  } else {
    body =
      '\n' +
      myOrders
        .map((o) => {
          const badge =
            o.status === 'approved' ? '✅ Approved' : o.status === 'rejected' ? '❌ Rejected' : '⏳ Pending';
          const curr = o.currency === 'USDT' ? `$${o.amount} USDT` : o.currency === 'INR' ? `${o.amount} BDT (QR)` : `${o.amount} BDT`;
          return (
            `▸ <b>#${o.id}</b> · ${badge}\n` +
            `   👑 ${esc(o.groupName)}\n` +
            `   💳 ${esc(o.methodName)} · <b>${curr}</b> · <code>${esc(o.trxId)}</code>\n` +
            (o.rejectReason ? `   📝 ${esc(o.rejectReason)}\n` : '') +
            `   🕒 ${fmtDate(o.createdAt)}`
          );
        })
        .join('\n\n');
  }

  const text = `💳 <b>${isEn ? 'My Payment History' : 'আমার পেমেন্ট হিস্ট্রি'}</b>\n━━━━━━━━━━━━━━━━━━━━${body}`;
  return sendOrEdit(chatId, messageId, text, {
    inline_keyboard: [[{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'account' }]],
  });
}

async function showMyPurchases(chatId, userId, messageId) {
  const isEn = getLang(userId) === 'en';
  const approved = DB.orders
    .filter((o) => o.userId === String(userId) && o.status === 'approved')
    .slice()
    .reverse();

  let body = '';
  const rows = [];
  if (approved.length === 0) {
    body = isEn
      ? '\nℹ️ You have not purchased any group yet.'
      : '\nℹ️ আপনি এখনো কোনো গ্রুপ কেনেননি।';
    rows.push([{ text: isEn ? '👑 Browse Groups' : '👑 গ্রুপ লিস্ট দেখুন', callback_data: 'groups' }]);
  } else {
    body =
      '\n' +
      approved
        .map(
          (o, idx) =>
            `${idx + 1}. <b>${esc(o.groupName)}</b> (#${o.id})${o.removed ? (isEn ? ' <i>(Removed)</i>' : ' <i>(রিমুভড)</i>') : ''}\n   🕒 ${fmtDate(o.approvedAt || o.createdAt)}`
        )
        .join('\n\n');
    for (const o of approved.slice(0, 6)) {
      if (o.removed) continue;
      const link = safeUrl(o.deliveredLink);
      if (link) {
        rows.push([{ text: `🚀 ${o.groupName}`, url: link }]);
      }
    }
  }
  rows.push([{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'account' }]);

  const text = `🛍 <b>${isEn ? 'My Purchases' : 'আমার কেনাকাটা'}</b>\n━━━━━━━━━━━━━━━━━━━━${body}`;
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showReferral(chatId, userId, messageId) {
  userStates.delete(String(userId));
  const u = DB.users[String(userId)];
  const isEn = u.lang === 'en';
  const target = Math.max(1, Number(DB.settings.referralTarget) || 10);
  const rewardGroup = DB.groups.find((g) => g.id === DB.settings.referralRewardGroupId) || DB.groups[0];
  const refLink = BOT_USERNAME
    ? `https://t.me/${BOT_USERNAME}?start=ref_${u.id}`
    : `t.me/YourBot?start=ref_${u.id}`;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent(
    isEn ? `Join ${DB.settings.brandName} to unlock VIP groups for free!` : `${DB.settings.brandName}-এ জয়েন করুন এবং ফ্রিতে ভিআইপি গ্রুপ আনলক করুন!`
  )}`;

  const bal = u.refBalance || 0;
  const ready = bal >= target;

  const text =
    `🎁 <b>${isEn ? 'Get Free Group by Referring' : 'ফ্রি গ্রুপ রেফার করে'}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (rewardGroup
      ? `👑 ${isEn ? 'Reward Group' : 'ফ্রি রিওয়ার্ড গ্রুপ'}: <b>${esc(rewardGroup.name)}</b>\n`
      : '') +
    `🎯 ${isEn ? 'Required Referrals' : 'প্রয়োজনীয় রেফারেল'}: <b>${target}</b>\n` +
    `👥 ${isEn ? 'Total Invited' : 'মোট রেফারেল'}: <b>${u.referrals || 0}</b>\n` +
    `✨ ${isEn ? 'Available Balance' : 'বর্তমান ব্যালেন্স'}: <b>${bal} / ${target}</b>\n` +
    `${progressBar(bal, target)}\n\n` +
    `🔗 <b>${isEn ? 'Your Invite Link' : 'আপনার রেফারেল লিংক'}:</b>\n` +
    `<code>${esc(refLink)}</code>\n\n` +
    (isEn
      ? 'Share this link with friends. Once you reach the target, tap Claim below!'
      : 'উপরের লিংকটি বন্ধুদের সাথে শেয়ার করুন। টার্গেট পূরণ হলেই নিচের বাটন থেকে ফ্রি গ্রুপ ক্লেইম করুন!');

  const rows = [];
  if (ready && rewardGroup) {
    rows.push([
      {
        text: isEn ? `🎉 Claim Free Group (-${target})` : `🎉 ফ্রি গ্রুপ ক্লেইম করুন (-${target})`,
        callback_data: 'claim_ref',
      },
    ]);
  }
  rows.push([{ text: isEn ? '📤 Share on Telegram' : '📤 টেলিগ্রামে শেয়ার করুন', url: shareUrl }]);
  rows.push([{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }]);

  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

/* =========================================================
   6. ADMIN PANEL SCREENS (/admin)
   ========================================================= */
function adminHomeKeyboard(userId) {
  const pendingCount = DB.orders.filter((o) => o.status === 'pending').length;
  const rows = [];

  const row1 = [];
  if (hasPerm(userId, 'viewStats')) row1.push({ text: '📊 রিপোর্ট', callback_data: 'adm_stats' });
  if (hasPerm(userId, 'approvePayments')) row1.push({ text: `⏳ পেন্ডিং (${pendingCount})`, callback_data: 'adm_pending' });
  if (row1.length) rows.push(row1);

  const row2 = [];
  if (hasPerm(userId, 'manageGroups')) row2.push({ text: '👑 গ্রুপ ম্যানেজ', callback_data: 'adm_groups' });
  if (hasPerm(userId, 'managePayments')) row2.push({ text: '💳 পেমেন্ট সেটিংস', callback_data: 'adm_payments' });
  if (row2.length) rows.push(row2);

  if (hasPerm(userId, 'manageTexts')) {
    rows.push([
      { text: '🎨 ওয়েলকাম ও টেক্সট', callback_data: 'adm_texts' },
      { text: '🔗 লিংক ও অটো-পোস্ট', callback_data: 'adm_links' },
    ]);
  }

  const row4 = [];
  if (hasPerm(userId, 'broadcast')) row4.push({ text: '📢 ব্রডকাস্ট', callback_data: 'adm_broadcast' });
  if (hasPerm(userId, 'manageUsers')) row4.push({ text: '👤 ইউজার ম্যানেজ', callback_data: 'adm_users' });
  if (row4.length) rows.push(row4);

  if (hasPerm(userId, 'manualGrant')) {
    rows.push([{ text: '🎁 ম্যানুয়াল প্রিমিয়াম দিন', callback_data: 'adm_mgrant' }]);
  }

  if (hasPerm(userId, 'channelPost')) {
    rows.push([{ text: '📣 চ্যানেল পোস্ট', callback_data: 'adm_cp', style: 'success' }]);
  }

  if (isSuperAdmin(userId)) {
    rows.push([
      { text: '👮 ম্যানেজার সেটিংস', callback_data: 'adm_mgrs' },
      { text: '💾 ব্যাকআপ ও রিস্টোর', callback_data: 'adm_backup' },
    ]);
  }

  rows.push([{ text: '⬅️ মেইন মেনুতে ফিরুন', callback_data: 'home', style: 'danger' }]);
  return { inline_keyboard: rows };
}

async function showAdminHome(chatId, userId, messageId) {
  if (!isAdmin(userId)) return;
  userStates.delete(String(userId));
  const pending = DB.orders.filter((o) => o.status === 'pending').length;
  const users = Object.keys(DB.users).length;
  const roleLabel = isSuperAdmin(userId) ? '🛡️ <b>সুপার এডমিন কন্ট্রোল প্যানেল</b>' : '👮 <b>ম্যানেজার কন্ট্রোল প্যানেল</b>';
  const text =
    `${roleLabel}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👥 মোট ইউজার: <b>${users}</b>\n` +
    `👑 সক্রিয় গ্রুপ: <b>${DB.groups.filter((g) => g.active !== false).length}</b>\n` +
    `⏳ পেন্ডিং পেমেন্ট: <b>${pending}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👇 এখান থেকে আপনার অনুমোদিত সেটিংস পরিচালনা করুন:`;
  return sendOrEdit(chatId, messageId, text, adminHomeKeyboard(userId));
}

async function showAdminStats(chatId, userId, messageId) {
  if (!hasPerm(userId, 'viewStats')) return;
  const totalUsers = Object.keys(DB.users).length;
  const approved = DB.orders.filter((o) => o.status === 'approved');
  const paid = approved.filter((o) => o.methodId !== 'referral');
  const refUnlocks = approved.filter((o) => o.methodId === 'referral').length;
  const bdt = paid.filter((o) => o.currency === 'BDT').reduce((s, o) => s + (Number(o.amount) || 0), 0);
  const usd = paid.filter((o) => o.currency === 'USDT').reduce((s, o) => s + (Number(o.amount) || 0), 0);
  const pending = DB.orders.filter((o) => o.status === 'pending').length;
  const rejected = DB.orders.filter((o) => o.status === 'rejected').length;

  const text =
    `📊 <b>সেলস ও বট রিপোর্ট</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👥 মোট ইউজার: <b>${totalUsers}</b>\n` +
    `✅ অ্যাপ্রুভড অর্ডার: <b>${paid.length}</b>\n` +
    `🎁 রেফারেল ফ্রি আনলক: <b>${refUnlocks}</b>\n` +
    `⏳ পেন্ডিং অর্ডার: <b>${pending}</b>\n` +
    `❌ রিজেক্টেড অর্ডার: <b>${rejected}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💰 মোট আয় (BDT): <b>${bdt} ৳</b>\n` +
    `🟡 মোট আয় (USDT): <b>$${usd}</b>`;
  return sendOrEdit(chatId, messageId, text, {
    inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]],
  });
}

async function showAdminPending(chatId, userId, messageId) {
  if (!hasPerm(userId, 'approvePayments')) return;
  const list = DB.orders.filter((o) => o.status === 'pending');
  if (list.length === 0) {
    return sendOrEdit(
      chatId,
      messageId,
      '⏳ <b>পেন্ডিং পেমেন্ট কিউ</b>\n━━━━━━━━━━━━━━━━━━━━\n🎉 এই মুহূর্তে কোনো পেন্ডিং পেমেন্ট নেই!',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]] }
    );
  }
  const rows = list.slice(0, 15).map((o) => [
    {
      text: `#${o.id} · ${o.userName.slice(0, 14)} · ${o.currency === 'USDT' ? `$${o.amount}` : `${o.amount}৳`}`,
      callback_data: `adm_ord:${o.id}`,
    },
  ]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);
  return sendOrEdit(
    chatId,
    messageId,
    `⏳ <b>পেন্ডিং পেমেন্ট (${list.length})</b>\n━━━━━━━━━━━━━━━━━━━━\nরিভিউ করতে যেকোনো অর্ডারে ক্লিক করুন:`,
    { inline_keyboard: rows }
  );
}

async function sendOrderReviewCard(adminChatId, order) {
  const curr = order.currency === 'USDT' ? `$${order.amount} USDT` : order.currency === 'REF' ? 'Free (Referral)' : order.currency === 'INR' ? `${order.amount} BDT (India QR)` : `${order.amount} BDT`;
  const proofLabel = order.proofType === 'last4' ? 'শেষ ৪ ডিজিট' : 'TrxID';
  const autoNoteBlock = order.autoNote ? `\n━━━━━━━━━━━━━━━━━━━━\n${order.autoNote}` : '';
  const caption =
    `🔔 <b>নতুন পেমেন্ট রিভিউ (#${order.id})</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 ইউজার: <b>${esc(order.userName)}</b>\n` +
    `🔗 ইউজারনেম: ${order.username ? `@${esc(order.username)}` : '—'}\n` +
    `🆔 User ID: <code>${esc(order.userId)}</code>\n` +
    `👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n` +
    `💳 মাধ্যম: <b>${esc(order.methodName)}</b>\n` +
    `💰 পরিমাণ: <b>${esc(curr)}</b>\n` +
    `🧾 ${proofLabel}: <code>${esc(order.trxId)}</code>\n` +
    `📌 স্ট্যাটাস: <b>${order.status.toUpperCase()}</b>\n` +
    `🕒 সময়: ${fmtDate(order.createdAt)}${autoNoteBlock}`;

  const kb = {
    inline_keyboard:
      order.status === 'pending'
        ? [
            [
              { text: '✅ অ্যাপ্রুভ করুন', callback_data: `adm_ok:${order.id}` },
              { text: '❌ রিজেক্ট করুন', callback_data: `adm_no:${order.id}` },
            ],
            [{ text: '💬 ইউজারকে মেসেজ দিন', callback_data: `adm_msg:${order.id}` }],
            [{ text: '⬅️ পেন্ডিং লিস্ট', callback_data: 'adm_pending' }],
          ]
        : [
            [{ text: '💬 ইউজারকে মেসেজ দিন', callback_data: `adm_msg:${order.id}` }],
            [{ text: '⬅️ ব্যাক', callback_data: 'adm_pending' }],
          ],
  };

  if (order.screenshotFileId) {
    try {
      return await tgCall('sendPhoto', {
        chat_id: adminChatId,
        photo: order.screenshotFileId,
        caption: caption.slice(0, 1020),
        parse_mode: 'HTML',
        reply_markup: kb,
      });
    } catch (_) {}
  }
  return tgCall('sendMessage', {
    chat_id: adminChatId,
    text: caption,
    parse_mode: 'HTML',
    reply_markup: kb,
  });
}

async function showAdminGroups(chatId, userId, messageId) {
  if (!hasPerm(userId, 'manageGroups')) return;
  userStates.delete(String(userId));
  const rows = DB.groups.map((g) => [
    {
      text: `${g.active !== false ? '🟢' : '⚪'} ${g.name} — ${g.priceBdt}৳`,
      callback_data: `adm_g:${g.id}`,
    },
  ]);
  rows.push([{ text: '➕ নতুন গ্রুপ যোগ করুন', callback_data: 'adm_gadd' }]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);

  return sendOrEdit(
    chatId,
    messageId,
    `👑 <b>গ্রুপ ম্যানেজমেন্ট (${DB.groups.length})</b>\n━━━━━━━━━━━━━━━━━━━━\nএডিট বা ডিলিট করতে গ্রুপে ক্লিক করুন:`,
    { inline_keyboard: rows }
  );
}

async function showAdminGroupEdit(chatId, userId, groupId, messageId) {
  if (!hasPerm(userId, 'manageGroups')) return;
  const g = DB.groups.find((x) => x.id === groupId);
  if (!g) return showAdminGroups(chatId, userId, messageId);
  const text =
    `👑 <b>${esc(g.name)}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💰 দাম (BDT): <b>${g.priceBdt} ৳</b>\n` +
    `🟡 দাম (USDT): <b>$${g.priceUsd}</b>\n` +
    `📌 স্ট্যাটাস: <b>${g.active !== false ? '🟢 চালু' : '⚪ বন্ধ'}</b>\n` +
    `🔗 ইনভাইট লিংক: <code>${esc(g.inviteLink || '—')}</code>\n` +
    `🆔 Chat ID (One-time link): <code>${esc(g.chatId || 'সেট করা নেই')}</code>\n` +
    `📝 বিবরণ (BN):\n${esc(g.descBn || '—')}`;

  const kb = {
    inline_keyboard: [
      [
        { text: '✏️ নাম', callback_data: `adm_ge:name:${g.id}` },
        { text: '💰 দাম (BDT)', callback_data: `adm_ge:bdt:${g.id}` },
      ],
      [
        { text: '🟡 দাম (USDT)', callback_data: `adm_ge:usd:${g.id}` },
        { text: '🔗 ইনভাইট লিংক', callback_data: `adm_ge:link:${g.id}` },
      ],
      [
        { text: '🆔 গ্রুপ Chat ID', callback_data: `adm_ge:chat:${g.id}` },
        { text: '📝 বিবরণ', callback_data: `adm_ge:desc:${g.id}` },
      ],
      [
        { text: g.active !== false ? '⏸ বন্ধ করুন' : '▶️ চালু করুন', callback_data: `adm_gtog:${g.id}` },
        { text: '🗑️ ডিলিট', callback_data: `adm_gdel:${g.id}` },
      ],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm_groups' }],
    ],
  };
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showAdminPayments(chatId, userId, messageId) {
  if (!hasPerm(userId, 'managePayments')) return;
  userStates.delete(String(userId));
  const rows = Object.values(DB.paymentMethods).map((m) => [
    {
      text: `${m.enabled ? '🟢' : '⚪'} ${m.emoji} ${m.nameBn} (${m.number})`,
      callback_data: `adm_p:${m.id}`,
    },
  ]);
  rows.push([
    {
      text: DB.settings.autoApprovePayments ? '⚡ অটো-অ্যাপ্রুভ সেটিংস (🟢 চালু)' : '⚡ অটো-অ্যাপ্রুভ সেটিংস (⚪ বন্ধ)',
      callback_data: 'adm_auto_pay',
      style: DB.settings.autoApprovePayments ? 'success' : 'primary',
    },
  ]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);
  return sendOrEdit(
    chatId,
    messageId,
    '💳 <b>পেমেন্ট মেথড সেটিংস</b>\n━━━━━━━━━━━━━━━━━━━━\nনাম্বার, নির্দেশনা অথবা অটো-অ্যাপ্রুভ সেটিংস পরিবর্তন করুন:',
    { inline_keyboard: rows }
  );
}

/* =========================================================
   6C. SMS FORWARDER AUTO-APPROVE HELPERS (bKash/Nagad/Rocket)
   ========================================================= */
function getSmsSecretValue() {
  return String(process.env.SMS_WEBHOOK_SECRET || DB.settings.smsSecret || '').trim();
}

function verifySmsSecret(headerVal) {
  const expected = getSmsSecretValue();
  if (!expected || !headerVal) return false;
  const cleaned = String(headerVal).replace(/^Bearer\s+/i, '').trim();
  const a = Buffer.from(cleaned);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseMfsSms(senderRaw, bodyRaw) {
  const sender = String(senderRaw || '').trim();
  const senderUp = sender.toUpperCase();
  const body = String(bodyRaw || '').trim();
  if (!body) return null;

  let method = '';
  if (senderUp.includes('BKASH')) method = 'bkash';
  else if (senderUp.includes('NAGAD')) method = 'nagad';
  else if (senderUp.includes('16216') || senderUp.includes('ROCKET') || senderUp.includes('DBBL')) method = 'rocket';
  else if (senderUp.includes('UPAY')) method = 'upay';
  else return null; // Reject unknown/untrusted SMS senders

  // Reject outgoing / non-incoming payment SMS strictly
  const lower = body.toLowerCase();
  const isOutgoing =
    /\b(you have sent|send money to|cash[\s-]*out|mobile recharge|payment\s+tk|withdrawn|debited|paid to)\b/.test(lower);
  const isIncoming =
    /\b(received|cash[\s-]*in|money received|credited|deposited)\b/.test(lower);
  if (!isIncoming || isOutgoing) return null;

  // Extract TrxID / TxnID / TxnId
  const trxMatch = body.match(/(?:trx\s*id|txnid|txn\s*id|trans(?:action)?\s*id)\s*[:#-]?\s*([A-Z0-9]{6,20})/i);
  if (!trxMatch) return null;
  const trxId = trxMatch[1].toUpperCase();

  // Extract received amount (ignore Fee / Balance amounts!)
  let amount = NaN;
  const amtPatterns = [
    /(?:amount|received|cash[\s-]*in)\s*[:#-]?\s*(?:tk\.?|bdt)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /(?:tk\.?|bdt)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:received|from|credited)/i,
    /(?:tk\.?|bdt)\s*([\d,]+(?:\.\d{1,2})?)/i,
  ];
  for (const re of amtPatterns) {
    const m = body.match(re);
    if (m) {
      const parsed = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        amount = parsed;
        break;
      }
    }
  }
  if (!Number.isFinite(amount) || amount <= 0) return null;

  return { method, trxId, amount, sender };
}

function getSmsAppFile() {
  const apkPath = path.resolve(process.cwd(), process.env.SMS_APP_APK_PATH || './downloads/sms-forwarder.apk');
  if (fs.existsSync(apkPath)) {
    return { path: apkPath, name: 'AutoPay-SMS-Forwarder.apk', mime: 'application/vnd.android.package-archive', isApk: true };
  }
  const zipPath = path.resolve(process.cwd(), './downloads/sms-forwarder-app.zip');
  if (fs.existsSync(zipPath)) {
    return { path: zipPath, name: 'sms-forwarder-app.zip', mime: 'application/zip', isApk: false };
  }
  return null;
}

async function approveOrderAutomatically(order, smsRecord) {
  const group = DB.groups.find((g) => g.id === order.groupId);
  const link = await generateInviteLink(group);
  order.status = 'approved';
  order.approvedAt = Date.now();
  order.deliveredLink = link;
  order.removed = false;
  order.autoApproved = true;
  if (smsRecord) {
    smsRecord.used = true;
    smsRecord.usedOrderId = order.id;
  }
  scheduleSave();

  const buyerLang = getLang(order.userId);
  await tgCall('sendMessage', {
    chat_id: order.userId,
    text:
      buyerLang === 'en'
        ? `⚡ <b>Payment Auto-Approved! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(order.groupName)}</b>\n🧾 TrxID: <code>${esc(order.trxId)}</code>\n💰 Amount: <b>${order.amount} BDT</b>\n✅ Verified automatically! Tap below to join now:`
        : `⚡ <b>অভিনন্দন! আপনার পেমেন্ট অটো-অ্যাপ্রুভ হয়েছে! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n🧾 TrxID: <code>${esc(order.trxId)}</code>\n💰 পরিমাণ: <b>${order.amount} BDT</b>\n✅ SMS-এর সাথে মিলিয়ে অটো ভেরিফাই করা হয়েছে! নিচের বাটনে ক্লিক করে এখনই জয়েন করুন:`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        ...(link ? [[{ text: buyerLang === 'en' ? '🚀 Join Premium Group' : '🚀 প্রিমিয়াম গ্রুপে জয়েন করুন', url: link, style: 'success' }]] : []),
        [{ text: buyerLang === 'en' ? '🛍 My Purchases' : '🛍 আমার কেনাকাটা', callback_data: 'my_purchases', style: 'primary' }],
      ],
    },
  }).catch(() => {});

  // Notify admins/managers
  const note =
    `⚡ <b>অটো-অ্যাপ্রুভ সম্পন্ন (#${order.id})</b>\n` +
    `👤 ${esc(order.userName)} (<code>${esc(order.userId)}</code>)\n` +
    `👑 ${esc(order.groupName)} · ${esc(order.methodName)}\n` +
    `💰 <b>${order.amount} BDT</b> · TrxID: <code>${esc(order.trxId)}</code>`;
  for (const admId of getStaffIds('approvePayments')) {
    await tgCall('sendMessage', { chat_id: admId, text: note, parse_mode: 'HTML' }).catch(() => {});
  }

  announceSale(order).catch(() => {});
}

async function evaluateAutoApprove(order) {
  if (!DB.settings.autoApprovePayments) return { handled: false, reason: 'disabled' };
  if (order.proofType !== 'trx' || order.currency !== 'BDT') {
    return { handled: false, reason: 'not_mfs_trx' };
  }
  const smsList = DB.incomingSms || [];
  const sms = smsList.find((s) => String(s.trxId || '').toUpperCase() === order.trxId);
  if (!sms) {
    order.autoNote = 'ℹ️ <b>এখনো ম্যাচিং SMS পাওয়া যায়নি</b> — SMS এলে অটো চেক হবে বা ম্যানুয়ালি যাচাই করুন।';
    return { handled: false, reason: 'no_sms' };
  }
  if (sms.used && sms.usedOrderId !== order.id) {
    order.autoNote = `🚨 <b>সতর্কতা:</b> এই TrxID SMS টি আগেই অর্ডার #${sms.usedOrderId}-এ ব্যবহার হয়েছে!`;
    return { handled: false, reason: 'sms_used', warning: true };
  }
  if (sms.method !== order.methodId) {
    order.autoNote = `⚠️ <b>সতর্কতা: মাধ্যম মেলেনি!</b> SMS এসেছে <b>${esc(sms.method.toUpperCase())}</b> থেকে, ইউজার সিলেক্ট করেছে <b>${esc(order.methodId.toUpperCase())}</b>।`;
    return { handled: false, reason: 'method_mismatch', warning: true };
  }
  const diff = Number((Number(sms.amount) - Number(order.amount)).toFixed(2));
  if (Math.abs(diff) >= 0.01) {
    const dir = diff < 0 ? `${Math.abs(diff)}৳ কম` : `${diff}৳ বেশি`;
    order.autoNote = `⚠️ <b>সতর্কতা: টাকার পরিমাণ মেলেনি!</b>\nSMS-এ এসেছে: <b>${sms.amount} ৳</b>\nনির্ধারিত দাম: <b>${order.amount} ৳</b> (${dir})`;
    return { handled: false, reason: 'amount_mismatch', warning: true, smsAmount: sms.amount, diff };
  }
  await approveOrderAutomatically(order, sms);
  return { handled: true, reason: 'approved' };
}

async function showAdminAutoApprove(chatId, userId, messageId) {
  if (!hasPerm(userId, 'managePayments')) return;
  const enabled = Boolean(DB.settings.autoApprovePayments);
  const webhookUrl = RAW_WEBHOOK_URL ? `${RAW_WEBHOOK_URL}/api/sms-verify` : 'https://YOUR-RENDER-URL.onrender.com/api/sms-verify';
  const secret = getSmsSecretValue();
  const smsList = DB.incomingSms || [];
  const unusedCount = smsList.filter((s) => !s.used).length;
  const recent = smsList.slice(-5).reverse();
  const recentText = recent.length
    ? recent
        .map((s) => `• ${s.used ? '✅' : '⏳'} <b>${esc(s.method.toUpperCase())}</b> · ${s.amount}৳ · <code>${esc(s.trxId)}</code>`)
        .join('\n')
    : '<i>এখনো কোনো পেমেন্ট SMS আসেনি।</i>';
  const appFile = getSmsAppFile();
  const envLocked = Boolean(process.env.SMS_WEBHOOK_SECRET);

  const text =
    `⚡ <b>অটো পেমেন্ট অ্যাপ্রুভ (bKash / Nagad / Rocket)</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📌 স্ট্যাটাস: <b>${enabled ? '🟢 চালু আছে' : '⚪ বন্ধ আছে'}</b>\n` +
    `📥 মোট SMS: <b>${smsList.length}</b> (অব্যবহৃত: <b>${unusedCount}</b>)\n\n` +
    `🔗 <b>Webhook URL:</b>\n<code>${esc(webhookUrl)}</code>\n\n` +
    `🔑 <b>Secret Key (x-sms-secret):</b>\n<code>${esc(secret)}</code>\n` +
    (envLocked ? '<i>(Render ENV থেকে লক করা আছে)</i>\n' : '') +
    `\n📦 অ্যাপ ফাইল: <b>${appFile ? esc(appFile.name) : 'পাওয়া যায়নি'}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `<b>সাম্প্রতিক SMS:</b>\n${recentText}`;

  const rows = [
    [
      {
        text: enabled ? '⏸ অটো-অ্যাপ্রুভ বন্ধ করুন' : '▶️ অটো-অ্যাপ্রুভ চালু করুন',
        callback_data: 'adm_auto_tog',
        style: enabled ? 'danger' : 'success',
      },
    ],
    [{ text: appFile && appFile.isApk ? '📲 APK ডাউনলোড করুন' : '📥 অ্যাপ ফাইল ডাউনলোড (ZIP)', callback_data: 'adm_auto_dl', style: 'success' }],
  ];
  if (!envLocked) {
    rows.push([{ text: '🔄 নতুন Secret Key তৈরি করুন', callback_data: 'adm_auto_rot', style: 'primary' }]);
  }
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_payments', style: 'danger' }]);
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showAdminPaymentEdit(chatId, userId, methodId, messageId) {
  if (!hasPerm(userId, 'managePayments')) return;
  const m = DB.paymentMethods[methodId];
  if (!m) return showAdminPayments(chatId, userId, messageId);
  const isIndiaQr = m.id === 'india_qr';
  const text =
    `${m.emoji} <b>${esc(m.nameBn)} (${esc(m.nameEn)})</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📌 স্ট্যাটাস: <b>${m.enabled ? '🟢 চালু' : '⚪ বন্ধ'}</b>\n` +
    `📋 ${isIndiaQr ? 'UPI ID / ডিটেইলস' : 'নাম্বার / Pay ID'}: <code>${esc(m.number)}</code>\n` +
    (isIndiaQr ? `🖼️ QR কোড ছবি: <b>${m.qrPhoto ? '✅ সেট করা আছে' : '⚠️ এখনো সেট করা হয়নি'}</b>\n` : '') +
    `📝 নির্দেশনা:\n${m.instructionsBn}`;
  const kbRows = [
    [
      { text: isIndiaQr ? '✏️ UPI ID / ডিটেইলস' : '✏️ নাম্বার / ID', callback_data: `adm_pn:${m.id}` },
      { text: '📝 নির্দেশনা', callback_data: `adm_pi:${m.id}` },
    ],
  ];
  if (isIndiaQr) {
    kbRows.push([{ text: '🖼️ QR কোড ছবি সেট / আপডেট', callback_data: `adm_pqr:${m.id}`, style: 'success' }]);
  }
  kbRows.push([{ text: m.enabled ? '⏸ বন্ধ করুন' : '▶️ চালু করুন', callback_data: `adm_ptog:${m.id}` }]);
  kbRows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_payments' }]);
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: kbRows });
}

async function showAdminTexts(chatId, userId, messageId) {
  if (!hasPerm(userId, 'manageTexts')) return;
  userStates.delete(String(userId));
  const mode = DB.settings.welcomePrefixMode || 'hello';
  const modeLabel =
    mode === 'hey' ? '👋 হেই {name}' : mode === 'off' ? '⚪ বন্ধ' : '👋 হ্যালো {name}';
  const text =
    '🎨 <b>ওয়েলকাম মেসেজ ও টেক্সট কাস্টমাইজ</b>\n' +
    '━━━━━━━━━━━━━━━━━━━━\n' +
    `✨ অটো নাম গ্রিটিং: <b>${modeLabel}</b>\n` +
    '<i>(মেসেজের শুরুতে অটোমেটিক ইউজারের নাম আসবে)</i>\n\n' +
    'ভ্যারিয়েবল সাপোর্ট:\n' +
    '• <code>{name}</code> — ইউজারের পুরো নাম\n' +
    '• <code>{first_name}</code> — শুধু প্রথম নাম\n' +
    '• <code>{username}</code> · <code>{id}</code> · <code>{referrals}</code> · <code>{balance}</code>\n\n' +
    `ব্যানার ছবি: <b>${DB.settings.welcomeBanner ? '✅ সেট করা আছে' : 'নেই'}</b>`;
  const kb = {
    inline_keyboard: [
      [
        { text: '🇧🇩 ওয়েলকাম (বাংলা)', callback_data: 'adm_t:wbn' },
        { text: '🇬🇧 Welcome (EN)', callback_data: 'adm_t:wen' },
      ],
      [
        { text: `${mode === 'hello' ? '✅ ' : ''}হ্যালো {name}`, callback_data: 'adm_wpref:hello' },
        { text: `${mode === 'hey' ? '✅ ' : ''}হেই {name}`, callback_data: 'adm_wpref:hey' },
        { text: `${mode === 'off' ? '✅ ' : ''}অটো বন্ধ`, callback_data: 'adm_wpref:off' },
      ],
      [{ text: '🖼️ ওয়েলকাম ব্যানার ছবি (URL/Photo)', callback_data: 'adm_t:wimg' }],
      [
        { text: '📖 কীভাবে কিনব (BN)', callback_data: 'adm_t:hbn' },
        { text: '📖 How to Buy (EN)', callback_data: 'adm_t:hen' },
      ],
      [{ text: '🎬 টিউটোরিয়াল ভিডিও লিংক', callback_data: 'adm_t:turl' }],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm' }],
    ],
  };
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showAdminLinks(chatId, userId, messageId) {
  if (!hasPerm(userId, 'manageTexts')) return;
  userStates.delete(String(userId));
  const s = DB.settings;
  const rGrp = DB.groups.find((g) => g.id === s.referralRewardGroupId);
  const text =
    '🔗 <b>লিংক, অটো-পোস্ট ও রেফারেল সেটিংস</b>\n' +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `⭐ রিভিউ লিংক: <code>${esc(s.reviewLink || '—')}</code>\n` +
    `👀 ডেমো গ্রুপ লিংক: <code>${esc(s.demoLink || '—')}</code>\n` +
    `📣 রিভিউ চ্যানেল ID (Auto-Post): <code>${esc(s.reviewChannelId || 'সেট করা নেই')}</code>\n` +
    `🤖 চ্যানেল অটো-পোস্ট: <b>${s.autoPostReviewChannel ? '🟢 চালু' : '⚪ বন্ধ'}</b>\n` +
    `📢 সেল অটো-ব্রডকাস্ট (বটে): <b>${s.autoBroadcastSale ? '🟢 চালু' : '⚪ বন্ধ'}</b>\n` +
    `🙈 স্ক্রিনশট স্পয়লার মোড: <b>${s.postScreenshotWithSpoiler ? '🟢 চালু (ব্লারসহ)' : '⚪ বন্ধ (শুধু নিরাপদ টেক্সট কার্ড)'}</b>\n` +
    `📢 Force-Join: <b>${s.forceJoinEnabled ? '🟢 চালু' : '⚪ বন্ধ'}</b> (${esc(s.forceJoinChannel || '—')})\n` +
    `🎁 রেফারেল টার্গেট: <b>${s.referralTarget} জন</b>\n` +
    `👑 রিওয়ার্ড গ্রুপ: <b>${esc(rGrp ? rGrp.name : '—')}</b>\n` +
    `⚡ অটো-অ্যাপ্রুভ রেফার: <b>${s.referralAutoApprove ? 'চালু' : 'বন্ধ (এডমিন রিভিউ)'}</b>`;
  const kb = {
    inline_keyboard: [
      [
        { text: '⭐ রিভিউ লিংক', callback_data: 'adm_l:review' },
        { text: '👀 ডেমো লিংক', callback_data: 'adm_l:demo' },
      ],
      [{ text: '📣 রিভিউ চ্যানেল ID সেট', callback_data: 'adm_l:revch' }],
      [
        { text: s.autoPostReviewChannel ? '✅ চ্যানেল অটো-পোস্ট: চালু' : '⏸ চ্যানেল অটো-পোস্ট: বন্ধ', callback_data: 'adm_l:autoch' },
        { text: s.autoBroadcastSale ? '✅ বট অটো-ব্রডকাস্ট: চালু' : '⏸ বট অটো-ব্রডকাস্ট: বন্ধ', callback_data: 'adm_l:autobc' },
      ],
      [{ text: s.postScreenshotWithSpoiler ? '🙈 স্পয়লার স্ক্রিনশট: চালু' : '🛡️ শুধু মাস্কড টেক্সট কার্ড: চালু', callback_data: 'adm_l:spoiler' }],
      [
        { text: '📢 Force-Join চ্যানেল', callback_data: 'adm_l:fjoin' },
        { text: s.forceJoinEnabled ? '⏸ Force-Join বন্ধ' : '▶️ Force-Join চালু', callback_data: 'adm_l:fjtog' },
      ],
      [
        { text: '🎯 রেফারেল টার্গেট', callback_data: 'adm_l:rtarget' },
        { text: '👑 রিওয়ার্ড গ্রুপ', callback_data: 'adm_l:rgrp' },
      ],
      [{ text: s.referralAutoApprove ? '⚡ অটো-অ্যাপ্রুভ: চালু' : '🛡️ অটো-অ্যাপ্রুভ: বন্ধ', callback_data: 'adm_l:rauto' }],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm' }],
    ],
  };
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showAdminManagers(chatId, userId, messageId) {
  if (!isSuperAdmin(userId)) return;
  userStates.delete(String(userId));
  const list = Object.entries(DB.managers || {});
  const rows = list.map(([id, m]) => {
    const enabledCount = MANAGER_PERMS.filter((p) => m.perms && m.perms[p.key]).length;
    return [{ text: `👮 ${m.name || id} (${enabledCount}/${MANAGER_PERMS.length})`, callback_data: `adm_mgr:${id}` }];
  });
  rows.push([{ text: '➕ নতুন ম্যানেজার যোগ করুন', callback_data: 'adm_madd' }]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);

  const text =
    `👮 <b>ম্যানেজার সেটিংস (${list.length})</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `ম্যানেজার যোগ করে কে কী করতে পারবে ও পারবে না তা বাটন দিয়ে সেট করুন।`;
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showAdminManagerEdit(chatId, userId, mgrId, messageId) {
  if (!isSuperAdmin(userId)) return;
  const m = DB.managers && DB.managers[String(mgrId)];
  if (!m) return showAdminManagers(chatId, userId, messageId);
  m.perms = m.perms || {};
  const rows = [];
  for (let i = 0; i < MANAGER_PERMS.length; i += 2) {
    const pair = MANAGER_PERMS.slice(i, i + 2).map((p) => ({
      text: `${m.perms[p.key] ? '✅' : '❌'} ${p.label}`,
      callback_data: `adm_mp:${p.key}:${mgrId}`,
    }));
    rows.push(pair);
  }
  rows.push([{ text: '🗑️ ম্যানেজার রিমুভ করুন', callback_data: `adm_mdel:${mgrId}` }]);
  rows.push([{ text: '⬅️ ম্যানেজার লিস্ট', callback_data: 'adm_mgrs' }]);

  const text =
    `👮 <b>ম্যানেজার পারমিশন</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 নাম: <b>${esc(m.name || 'Manager')}</b>\n` +
    `🆔 ID: <code>${esc(mgrId)}</code>\n\n` +
    `নিচের বাটনে ক্লিক করে অনুমতি চালু (✅) বা বন্ধ (❌) করুন:`;
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showGroupWizardStep(chatId, userId, step, messageId) {
  const st = userStates.get(String(userId));
  const draft = (st && st.data) || {};
  const prompts = {
    adm_gw_name: `➕ <b>নতুন গ্রুপ যোগ (ধাপ ১/৬)</b>\n━━━━━━━━━━━━━━━━━━━━\n✏️ গ্রুপের <b>নাম</b> লিখুন:\n<i>উদাহরণ: 💎 VIP Gold Club</i>`,
    adm_gw_bdt: `➕ <b>নতুন গ্রুপ যোগ (ধাপ ২/৬)</b>\n━━━━━━━━━━━━━━━━━━━━\nনাম: <b>${esc(draft.name || '')}</b>\n\n💰 <b>BDT দাম</b> লিখুন (শুধু সংখ্যা, যেমন <code>350</code>):`,
    adm_gw_usd: `➕ <b>নতুন গ্রুপ যোগ (ধাপ ৩/৬)</b>\n━━━━━━━━━━━━━━━━━━━━\nনাম: <b>${esc(draft.name || '')}</b> · ${draft.priceBdt || 0}৳\n\n🟡 <b>USDT দাম</b> লিখুন (শুধু সংখ্যা, যেমন <code>3.5</code>):`,
    adm_gw_link: `➕ <b>নতুন গ্রুপ যোগ (ধাপ ৪/৬)</b>\n━━━━━━━━━━━━━━━━━━━━\nনাম: <b>${esc(draft.name || '')}</b> · ${draft.priceBdt || 0}৳ / $${draft.priceUsd || 0}\n\n🔗 গ্রুপের <b>আসল ইনভাইট লিংক</b> পাঠান (<code>https://t.me/+...</code>):`,
    adm_gw_desc: `➕ <b>নতুন গ্রুপ যোগ (ধাপ ৫/৬)</b>\n━━━━━━━━━━━━━━━━━━━━\n📝 গ্রুপের <b>ছোট বিবরণ</b> লিখুন (বা Skip চাপুন):`,
    adm_gw_chat: `➕ <b>নতুন গ্রুপ যোগ (ধাপ ৬/৬)</b>\n━━━━━━━━━━━━━━━━━━━━\n🆔 ওয়ান-টাইম লিংক ও রিমুভ/আনরিমুভ ফিচারের জন্য গ্রুপের <b>Chat ID</b> দিন (যেমন <code>-1001234567890</code> — বটকে এডমিন রাখুন)।\n\n<i>না চাইলে নিচে Skip & Save চাপুন।</i>`,
  };
  const rows = [];
  if (step === 'adm_gw_bdt' || step === 'adm_gw_usd' || step === 'adm_gw_desc') {
    rows.push([{ text: '⏭️ স্কিপ করুন', callback_data: 'adm_gw_skip' }]);
  } else if (step === 'adm_gw_chat') {
    rows.push([{ text: '✅ স্কিপ করে সেভ করুন', callback_data: 'adm_gw_skip' }]);
  }
  rows.push([{ text: '❌ বাতিল', callback_data: 'adm_gw_cancel' }]);
  return sendOrEdit(chatId, messageId, prompts[step] || '...', { inline_keyboard: rows });
}

async function finalizeGroupWizard(chatId, userId, messageId) {
  const st = userStates.get(String(userId));
  if (!st || !st.data) return showAdminGroups(chatId, userId, messageId);
  const d = st.data;
  const g = {
    id: 'g' + Date.now().toString(36),
    name: String(d.name || 'VIP Group').trim(),
    priceBdt: Number(d.priceBdt) || 0,
    priceUsd: Number(d.priceUsd) || 0,
    inviteLink: safeUrl(d.inviteLink) || '',
    chatId: String(d.chatId || '').trim(),
    descBn: String(d.desc || '').trim() || 'এক্সক্লুসিভ প্রিমিয়াম গ্রুপ অ্যাক্সেস',
    descEn: String(d.desc || '').trim() || 'Exclusive premium group access',
    active: true,
  };
  DB.groups.push(g);
  scheduleSave();
  userStates.delete(String(userId));
  await tgCall('sendMessage', {
    chat_id: chatId,
    text: `✅ নতুন গ্রুপ <b>${esc(g.name)}</b> সফলভাবে যোগ করা হয়েছে!`,
    parse_mode: 'HTML',
  }).catch(() => {});
  return showAdminGroupEdit(chatId, userId, g.id, null);
}

/* =========================================================
   6B. CHANNEL POST SYSTEM (Permanent Colored Buttons + Multi-Channel)
   ========================================================= */
function styleLabelBn(style) {
  if (style === 'success') return '🟢 সবুজ';
  if (style === 'danger') return '🔴 লাল';
  return '🔵 নীল';
}

function buildChannelPostMarkup(mainLink) {
  const cp = DB.channelPost;
  const rows = [];
  const cleanMain = safeUrl(mainLink);
  if (cleanMain && cp.mainButton && cp.mainButton.text) {
    rows.push([
      {
        text: cp.mainButton.text,
        url: cleanMain,
        style: VALID_BTN_STYLES.has(cp.mainButton.style) ? cp.mainButton.style : 'success',
      },
    ]);
  }
  for (const b of cp.extraButtons || []) {
    if (b.enabled === false) continue;
    const u = safeUrl(b.url);
    if (!u || !b.text) continue;
    rows.push([
      {
        text: b.text,
        url: u,
        style: VALID_BTN_STYLES.has(b.style) ? b.style : 'primary',
      },
    ]);
  }
  return rows.length ? { inline_keyboard: rows } : undefined;
}

function buildChannelPostCaption(draft) {
  const title = String(draft.title || '').trim();
  const cleanLink = safeUrl(draft.link);
  if (title) {
    if (draft.useTitleLink && cleanLink) {
      return `<a href="${esc(cleanLink)}"><b>${esc(title)}</b></a>`;
    }
    return `<b>${esc(title)}</b>`;
  }
  if (draft.useTitleLink && cleanLink) {
    return `<a href="${esc(cleanLink)}"><b>${esc(cleanLink)}</b></a>`;
  }
  return '';
}

async function sendChannelPostToChat(targetChatId, draft) {
  const caption = buildChannelPostCaption(draft);
  const replyMarkup = buildChannelPostMarkup(draft.link);
  if (draft.mediaType === 'photo' && draft.mediaFileId) {
    return tgCall('sendPhoto', {
      chat_id: targetChatId,
      photo: draft.mediaFileId,
      ...(caption ? { caption: caption.slice(0, 1020), parse_mode: 'HTML' } : {}),
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }
  if (draft.mediaType === 'video' && draft.mediaFileId) {
    return tgCall('sendVideo', {
      chat_id: targetChatId,
      video: draft.mediaFileId,
      ...(caption ? { caption: caption.slice(0, 1020), parse_mode: 'HTML' } : {}),
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }
  if (!caption && !replyMarkup) {
    throw new Error('Empty post');
  }
  return tgCall('sendMessage', {
    chat_id: targetChatId,
    text: caption || '🔗',
    parse_mode: 'HTML',
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function showChannelPostHome(chatId, userId, messageId) {
  if (!hasPerm(userId, 'channelPost')) return;
  userStates.delete(String(userId));
  const cp = DB.channelPost;
  const activeBtns = (cp.extraButtons || []).filter((b) => b.enabled !== false).length;
  const text =
    `📣 <b>চ্যানেল পোস্ট ও পারমানেন্ট বাটন সিস্টেম</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📺 সেভ করা চ্যানেল: <b>${(cp.channels || []).length} টি</b>\n` +
    `🔘 প্রথম বাটন: <b>${esc(cp.mainButton.text)}</b> (${styleLabelBn(cp.mainButton.style)})\n` +
    `➕ নিচের পারমানেন্ট বাটন: <b>${activeBtns} টি চালু</b>\n` +
    `📝 কাস্টম টাইটেল: <b>${cp.customTitle ? '✅ সেট করা আছে' : 'সেট নেই'}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👇 এখান থেকে চ্যানেলে পোস্ট করুন অথবা বাটন/টাইটেল সেট করুন:`;
  return sendOrEdit(chatId, messageId, text, {
    inline_keyboard: [
      [{ text: '🚀 চ্যানেলে পোস্ট করুন', callback_data: 'adm_cp_new', style: 'success' }],
      [
        { text: '📺 চ্যানেল লিস্ট', callback_data: 'adm_cp_chs', style: 'primary' },
        { text: '🔘 বাটন সেটিংস', callback_data: 'adm_cp_btns', style: 'primary' },
      ],
      [{ text: '📝 কাস্টম টাইটেল সেট', callback_data: 'adm_cp_title', style: 'primary' }],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm', style: 'danger' }],
    ],
  });
}

async function showChannelPostChannels(chatId, userId, messageId) {
  if (!hasPerm(userId, 'channelPost')) return;
  userStates.delete(String(userId));
  const list = DB.channelPost.channels || [];
  const rows = list.map((ch) => [
    { text: `📺 ${ch.title} (${ch.chatId})`, callback_data: `adm_cp_cdel:${ch.id}`, style: 'danger' },
  ]);
  rows.push([{ text: '➕ নতুন চ্যানেল যোগ করুন', callback_data: 'adm_cp_cadd', style: 'success' }]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_cp', style: 'danger' }]);
  const text =
    `📺 <b>চ্যানেল লিস্ট (${list.length})</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (list.length
      ? 'কোনো চ্যানেল মুছতে চাইলে তার নামের উপর ক্লিক করুন।\n<i>(পোস্ট যাওয়ার জন্য বটকে প্রতিটি চ্যানেলে Admin রাখুন।)</i>'
      : 'এখনো কোনো চ্যানেল যোগ করা হয়নি। নিচের সবুজ বাটনে ক্লিক করে যোগ করুন।');
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showChannelPostButtons(chatId, userId, messageId) {
  if (!hasPerm(userId, 'channelPost')) return;
  userStates.delete(String(userId));
  const cp = DB.channelPost;
  const rows = [
    [
      {
        text: `1️⃣ প্রথম বাটন: ${cp.mainButton.text} (${styleLabelBn(cp.mainButton.style)})`,
        callback_data: 'adm_cp_mb',
        style: cp.mainButton.style || 'success',
      },
    ],
  ];
  for (const b of cp.extraButtons || []) {
    rows.push([
      {
        text: `${b.enabled !== false ? '🟢' : '⚪'} ${b.text} (${styleLabelBn(b.style)})`,
        callback_data: `adm_cp_b:${b.id}`,
        style: b.enabled !== false ? (b.style || 'primary') : 'danger',
      },
    ]);
  }
  rows.push([{ text: '➕ নতুন পারমানেন্ট বাটন যোগ করুন', callback_data: 'adm_cp_badd', style: 'success' }]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_cp', style: 'danger' }]);
  const text =
    `🔘 <b>পারমানেন্ট বাটন ম্যানেজ</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `• <b>প্রথম বাটন:</b> নাম ও কালার স্থায়ী থাকবে, শুধু পোস্ট করার সময় নতুন লিংক দিবেন।\n` +
    `• <b>নিচের বাটনগুলো:</b> নাম, লিংক ও কালার স্থায়ী থাকবে এবং প্রতিটি পোস্টে অটো যুক্ত হবে।`;
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showChannelPostMainBtnEdit(chatId, userId, messageId) {
  if (!hasPerm(userId, 'channelPost')) return;
  const mb = DB.channelPost.mainButton;
  const text =
    `1️⃣ <b>প্রথম বাটন সেটিংস</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `নাম: <b>${esc(mb.text)}</b>\n` +
    `কালার: <b>${styleLabelBn(mb.style)}</b>\n\n` +
    `<i>পোস্ট করার সময় আপনি শুধু এই বাটনের লিংক দিবেন।</i>`;
  return sendOrEdit(chatId, messageId, text, {
    inline_keyboard: [
      [{ text: '✏️ বাটনের নাম পরিবর্তন', callback_data: 'adm_cp_mbn', style: 'primary' }],
      [
        { text: '🟢 সবুজ', callback_data: 'adm_cp_mbc:success', style: 'success' },
        { text: '🔵 নীল', callback_data: 'adm_cp_mbc:primary', style: 'primary' },
        { text: '🔴 লাল', callback_data: 'adm_cp_mbc:danger', style: 'danger' },
      ],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm_cp_btns', style: 'danger' }],
    ],
  });
}

async function showChannelPostExtraBtnEdit(chatId, userId, btnId, messageId) {
  if (!hasPerm(userId, 'channelPost')) return;
  const b = (DB.channelPost.extraButtons || []).find((x) => x.id === btnId);
  if (!b) return showChannelPostButtons(chatId, userId, messageId);
  const text =
    `🔘 <b>বাটন এডিট</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `নাম: <b>${esc(b.text)}</b>\n` +
    `লিংক: <code>${esc(b.url)}</code>\n` +
    `কালার: <b>${styleLabelBn(b.style)}</b>\n` +
    `স্ট্যাটাস: <b>${b.enabled !== false ? '🟢 চালু' : '⚪ বন্ধ'}</b>`;
  return sendOrEdit(chatId, messageId, text, {
    inline_keyboard: [
      [
        { text: '✏️ নাম এডিট', callback_data: `adm_cp_bn:${b.id}`, style: 'primary' },
        { text: '🔗 লিংক এডিট', callback_data: `adm_cp_bu:${b.id}`, style: 'primary' },
      ],
      [
        { text: '🟢 সবুজ', callback_data: `adm_cp_bc:${b.id}:success`, style: 'success' },
        { text: '🔵 নীল', callback_data: `adm_cp_bc:${b.id}:primary`, style: 'primary' },
        { text: '🔴 লাল', callback_data: `adm_cp_bc:${b.id}:danger`, style: 'danger' },
      ],
      [
        { text: b.enabled !== false ? '⏸ বন্ধ করুন' : '▶️ চালু করুন', callback_data: `adm_cp_bt:${b.id}`, style: b.enabled !== false ? 'danger' : 'success' },
        { text: '🗑️ ডিলিট', callback_data: `adm_cp_bd:${b.id}`, style: 'danger' },
      ],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm_cp_btns', style: 'danger' }],
    ],
  });
}

async function showChannelPostTitleSettings(chatId, userId, messageId) {
  if (!hasPerm(userId, 'channelPost')) return;
  userStates.delete(String(userId));
  const cur = DB.channelPost.customTitle;
  const text =
    `📝 <b>কাস্টম টাইটেল টেমপ্লেট</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (cur ? `বর্তমান সেভ করা টাইটেল:\n<b>${esc(cur)}</b>` : '<i>কোনো কাস্টম টাইটেল সেট করা নেই।</i>') +
    `\n\nপোস্ট করার সময় এক ক্লিকেই এই টাইটেল ব্যবহার করতে পারবেন।`;
  const rows = [[{ text: '✏️ কাস্টম টাইটেল লিখুন', callback_data: 'adm_cp_tset', style: 'success' }]];
  if (cur) rows.push([{ text: '🗑️ টাইটেল মুছুন', callback_data: 'adm_cp_tclr', style: 'danger' }]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_cp', style: 'danger' }]);
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function showChannelPostChannelPicker(chatId, userId, messageId) {
  const st = userStates.get(String(userId));
  const selected = new Set((st && st.data && st.data.selectedIds) || []);
  const list = DB.channelPost.channels || [];
  if (!list.length) {
    userStates.delete(String(userId));
    return sendOrEdit(
      chatId,
      messageId,
      '⚠️ <b>কোনো চ্যানেল যোগ করা নেই!</b>\nআগে <b>📺 চ্যানেল লিস্ট</b> থেকে কমপক্ষে একটি চ্যানেল যোগ করুন।',
      {
        inline_keyboard: [
          [{ text: '➕ চ্যানেল যোগ করুন', callback_data: 'adm_cp_cadd', style: 'success' }],
          [{ text: '⬅️ ব্যাক', callback_data: 'adm_cp', style: 'danger' }],
        ],
      }
    );
  }
  const rows = list.map((ch, idx) => {
    const isOn = selected.has(ch.id);
    return [
      {
        text: `${isOn ? '✅' : '⬜'} ${ch.title}`,
        callback_data: `adm_cpw_ctog:${idx}`,
        style: isOn ? 'success' : 'primary',
      },
    ];
  });
  rows.push([
    { text: '✅ সব সিলেক্ট', callback_data: 'adm_cpw_call', style: 'primary' },
    { text: `➡️ পরের ধাপে যান (${selected.size})`, callback_data: 'adm_cpw_cnext', style: 'success' },
  ]);
  rows.push([{ text: '❌ বাতিল', callback_data: 'adm_cpw_no', style: 'danger' }]);
  return sendOrEdit(
    chatId,
    messageId,
    `🚀 <b>চ্যানেল পোস্ট (ধাপ ১/৪)</b>\n━━━━━━━━━━━━━━━━━━━━\nযেকোনো ১টি বা একাধিক চ্যানেল সিলেক্ট করুন, তারপর <b>➡️ পরের ধাপে যান</b> চাপুন:`,
    { inline_keyboard: rows }
  );
}

async function showChannelPostWizardStep(chatId, userId, step, messageId) {
  const st = userStates.get(String(userId));
  const d = (st && st.data) || {};
  if (step === 'adm_cpw_link') {
    return sendOrEdit(
      chatId,
      messageId,
      `🚀 <b>চ্যানেল পোস্ট (ধাপ ২/৪)</b>\n━━━━━━━━━━━━━━━━━━━━\n🔗 <b>আসল লিংকটি</b> পাঠান (<code>https://...</code>):\n<i>এই লিংক প্রথম বাটনে (<b>${esc(DB.channelPost.mainButton.text)}</b>) এবং টাইটেলে ব্লু লিংক হিসেবে যুক্ত হবে।</i>`,
      {
        inline_keyboard: [
          [{ text: '⏭️ লিংক ছাড়া এগিয়ে যান', callback_data: 'adm_cpw_skip', style: 'primary' }],
          [{ text: '❌ বাতিল', callback_data: 'adm_cpw_no', style: 'danger' }],
        ],
      }
    );
  }
  if (step === 'adm_cpw_media') {
    return sendOrEdit(
      chatId,
      messageId,
      `🚀 <b>চ্যানেল পোস্ট (ধাপ ৩/৪)</b>\n━━━━━━━━━━━━━━━━━━━━\n🖼️ <b>ইমেজ অথবা ভিডিও</b> পাঠান:\n<i>(শুধু টেক্সট পোস্ট চাইলে স্কিপ করুন।)</i>`,
      {
        inline_keyboard: [
          [{ text: '⏭️ মিডিয়া ছাড়া এগিয়ে যান', callback_data: 'adm_cpw_skip', style: 'primary' }],
          [{ text: '❌ বাতিল', callback_data: 'adm_cpw_no', style: 'danger' }],
        ],
      }
    );
  }
  if (step === 'adm_cpw_title') {
    const saved = DB.channelPost.customTitle;
    const rows = [];
    if (saved) {
      rows.push([{ text: '📌 সেভ করা কাস্টম টাইটেল ব্যবহার করুন', callback_data: 'adm_cpw_ut', style: 'success' }]);
    }
    rows.push([{ text: '⏭️ টাইটেল ছাড়া এগিয়ে যান', callback_data: 'adm_cpw_skip', style: 'primary' }]);
    rows.push([{ text: '❌ বাতিল', callback_data: 'adm_cpw_no', style: 'danger' }]);
    return sendOrEdit(
      chatId,
      messageId,
      `🚀 <b>চ্যানেল পোস্ট (ধাপ ৪/৪)</b>\n━━━━━━━━━━━━━━━━━━━━\n📝 পোস্টের <b>টাইটেল</b> লিখুন:\n<i>টাইটেল অটো <b>বোল্ড</b> হবে এবং লিংক থাকলে নীল ক্লিকেবল লিংকসহ পোস্ট হবে।</i>` +
        (saved ? `\n\n💾 সেভ করা কাস্টম টাইটেল:\n<code>${esc(saved)}</code>` : ''),
      { inline_keyboard: rows }
    );
  }
  // Preview & Publish confirmation
  const chCount = (d.selectedIds || []).length;
  const extraCount = (DB.channelPost.extraButtons || []).filter((b) => b.enabled !== false && safeUrl(b.url)).length;
  const formattedTitle = buildChannelPostCaption(d) || '<i>(টাইটেল নেই)</i>';
  const mediaLabel = d.mediaType === 'photo' ? '🖼️ ছবি' : d.mediaType === 'video' ? '🎬 ভিডিও' : '📝 শুধু টেক্সট';
  const summary =
    `✅ <b>পোস্ট প্রিভিউ ও পাবলিশ</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📺 সিলেক্টেড চ্যানেল: <b>${chCount} টি</b>\n` +
    `🎞️ মিডিয়া: <b>${mediaLabel}</b>\n` +
    `🔗 আসল লিংক: <code>${esc(d.link || 'নেই')}</code>\n` +
    `🔘 বাটন: প্রথম বাটন ${d.link ? '✅' : '—'} + নিচে ${extraCount}টি পারমানেন্ট বাটন\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `টাইটেল প্রিভিউ:\n${formattedTitle}`;
  const rows = [
    [
      {
        text: `🔗 টাইটেলে ব্লু লিংক: ${d.useTitleLink ? '✅ চালু' : '❌ বন্ধ'}`,
        callback_data: 'adm_cpw_tlink',
        style: d.useTitleLink ? 'success' : 'danger',
      },
    ],
    [
      {
        text: `🤖 বটের সবার কাছেও পোস্ট হবে: ${d.alsoBroadcast ? '✅ হ্যাঁ' : '❌ না'}`,
        callback_data: 'adm_cpw_bc',
        style: d.alsoBroadcast ? 'success' : 'primary',
      },
    ],
    [{ text: '🚀 এখনই পোস্ট করুন', callback_data: 'adm_cpw_go', style: 'success' }],
    [{ text: '❌ বাতিল', callback_data: 'adm_cpw_no', style: 'danger' }],
  ];
  return sendOrEdit(chatId, messageId, summary, { inline_keyboard: rows });
}

/* =========================================================
   7. CALLBACK QUERY ROUTER
   ========================================================= */
async function handleCallback(cb) {
  const cbId = cb.id;
  const from = cb.from;
  const userId = String(from.id);
  const msg = cb.message;
  const chatId = msg && msg.chat ? msg.chat.id : from.id;
  const msgId = msg ? msg.message_id : null;
  const data = String(cb.data || '');

  const { user } = getOrCreateUser(from);
  if (user.banned && !isAdmin(userId)) {
    return answerCb(cbId, '🚫 আপনার একাউন্টটি সাময়িকভাবে বন্ধ রাখা হয়েছে।', true);
  }

  if (data === 'check_join') {
    const ok = await checkForceJoin(userId);
    if (!ok) {
      return answerCb(cbId, tr(userId, 'আগে চ্যানেলে জয়েন করুন!', 'Please join the channel first!'), true);
    }
    await answerCb(cbId, tr(userId, '✅ সফলভাবে যাচাই হয়েছে!', '✅ Verified!'));
    if (user.referredBy && !user.refCredited) creditReferrer(userId);
    return showHome(chatId, userId, msgId);
  }

  if (data === 'claim_ref') {
    const target = Math.max(1, Number(DB.settings.referralTarget) || 10);
    const group = DB.groups.find((g) => g.id === DB.settings.referralRewardGroupId) || DB.groups[0];
    if (!group) return answerCb(cbId, 'Reward group not configured.', true);
    if ((user.refBalance || 0) < target) {
      return answerCb(cbId, tr(userId, 'পর্যাপ্ত রেফারেল ব্যালেন্স নেই!', 'Not enough referrals yet!'), true);
    }
    await answerCb(cbId, tr(userId, '🎉 প্রক্রিয়া করা হচ্ছে...', '🎉 Processing...'));

    user.refBalance -= target;
    const orderId = DB.orderSeq++;
    const order = {
      id: orderId,
      userId: user.id,
      userName: user.name,
      username: user.username,
      groupId: group.id,
      groupName: group.name,
      methodId: 'referral',
      methodName: 'Referral Reward',
      amount: 0,
      currency: 'REF',
      trxId: `REF-${orderId}`,
      screenshotFileId: '',
      status: DB.settings.referralAutoApprove ? 'approved' : 'pending',
      deliveredLink: '',
      rejectReason: '',
      createdAt: Date.now(),
      approvedAt: null,
    };

    if (DB.settings.referralAutoApprove) {
      const link = await generateInviteLink(group);
      order.deliveredLink = link;
      order.approvedAt = Date.now();
      DB.orders.push(order);
      scheduleSave();
      announceSale(order).catch(() => {});

      const isEn = user.lang === 'en';
      return sendOrEdit(
        chatId,
        msgId,
        isEn
          ? `🎉 <b>Free Group Unlocked!</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(group.name)}</b>\nTap below to join now:`
          : `🎉 <b>অভিনন্দন! ফ্রি গ্রুপ আনলক হয়েছে!</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(group.name)}</b>\nনিচের বাটনে ক্লিক করে এখনই জয়েন করুন:`,
        {
          inline_keyboard: [
            ...(link ? [[{ text: isEn ? '🚀 Join Group Now' : '🚀 গ্রুপে জয়েন করুন', url: link }]] : []),
            [{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }],
          ],
        }
      );
    }

    DB.orders.push(order);
    scheduleSave();
    for (const admId of getStaffIds('approvePayments')) {
      await sendOrderReviewCard(admId, order).catch(() => {});
    }
    return sendOrEdit(
      chatId,
      msgId,
      tr(
        userId,
        `✅ <b>ফ্রি গ্রুপ রিকোয়েস্ট পাঠানো হয়েছে! (#${orderId})</b>\n━━━━━━━━━━━━━━━━━━━━\nএডমিন অনুমোদন করলেই গ্রুপ লিংক পেয়ে যাবেন।`,
        `✅ <b>Free group claim submitted! (#${orderId})</b>\n━━━━━━━━━━━━━━━━━━━━\nAdmin will review and send your invite link shortly.`
      ),
      { inline_keyboard: [[{ text: tr(userId, '⬅️ ব্যাক', '⬅️ Back'), callback_data: 'home' }]] }
    );
  }

  if (data.startsWith('adm') && !isAdmin(userId)) {
    return answerCb(cbId, 'Unauthorized action.', true);
  }

  await answerCb(cbId);

  if (data === 'home') return showHome(chatId, userId, msgId);
  if (data === 'groups') return showGroupList(chatId, userId, msgId);

  if (data.startsWith('grp:')) {
    return showCountrySelection(chatId, userId, data.slice(4), msgId);
  }
  if (data.startsWith('ctry:')) {
    const [, gid, country] = data.split(':');
    return showPaymentMethods(chatId, userId, gid, msgId, country === 'in' ? 'in' : 'bd');
  }
  if (data.startsWith('pay:')) {
    const [, gid, mid, country] = data.split(':');
    return showPaymentDetails(chatId, userId, gid, mid, msgId, country || '');
  }
  if (data.startsWith('paid:')) {
    const [, gid, mid, country] = data.split(':');
    const group = DB.groups.find((g) => g.id === gid);
    const method = DB.paymentMethods[mid];
    if (!group || !method) return showGroupList(chatId, userId, msgId);
    const backCountry = country === 'in' || mid === 'india_qr' ? 'in' : 'bd';
    userStates.set(userId, { step: 'await_proof', data: { groupId: gid, methodId: mid, country: backCountry } });
    const isEn = getLang(userId) === 'en';
    const text =
      `📤 <b>${isEn ? 'Submit Payment Proof' : 'পেমেন্ট প্রমাণ জমা দিন'}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👑 ${esc(group.name)} · ${method.emoji} ${esc(isEn ? method.nameEn : method.nameBn)}\n\n` +
      (isEn
        ? '1️⃣ First, send your <b>Payment Screenshot (Photo)</b>.\n2️⃣ Then send your <b>TrxID / UTR</b> or the <b>last 4 digits</b> of the sender number.\n<i>(Or include TrxID / last 4 digits directly in the photo caption!)</i>'
        : '১️⃣ প্রথমে আপনার পেমেন্টের <b>স্ক্রিনশট (ছবি)</b> পাঠান।\n২️⃣ এরপর <b>TrxID / UTR</b> অথবা যে নাম্বার থেকে টাকা দিয়েছেন তার <b>শেষ ৪ ডিজিট</b> লিখুন।\n<i>(চাইলে স্ক্রিনশটের ক্যাপশনেই লিখে একসাথে পাঠাতে পারেন!)</i>');
    return sendOrEdit(chatId, msgId, text, {
      inline_keyboard: [[{ text: isEn ? '⬅️ Back / Cancel' : '⬅️ পিছনে / বাতিল', callback_data: `pay:${gid}:${mid}:${backCountry}` }]],
    });
  }

  if (data === 'reviews') {
    const isEn = getLang(userId) === 'en';
    const link = safeUrl(DB.settings.reviewLink);
    const kb = {
      inline_keyboard: [
        ...(link ? [[{ text: isEn ? '⭐ View Customer Reviews' : '⭐ রিভিউ দেখুন', url: link }]] : []),
        [{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }],
      ],
    };
    return sendOrEdit(
      chatId,
      msgId,
      `⭐ <b>${isEn ? 'Customer Reviews' : 'কাস্টমার রিভিউ'}</b>\n━━━━━━━━━━━━━━━━━━━━\n${esc(
        isEn ? DB.settings.reviewTextEn : DB.settings.reviewTextBn
      )}`,
      kb
    );
  }

  if (data === 'demo') {
    const isEn = getLang(userId) === 'en';
    const link = safeUrl(DB.settings.demoLink);
    const kb = {
      inline_keyboard: [
        ...(link ? [[{ text: isEn ? '👀 Join Demo Group' : '👀 ডেমো গ্রুপে যান', url: link }]] : []),
        [{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }],
      ],
    };
    return sendOrEdit(
      chatId,
      msgId,
      `👀 <b>${isEn ? 'Demo Group' : 'ডেমো গ্রুপ'}</b>\n━━━━━━━━━━━━━━━━━━━━\n${esc(
        isEn ? DB.settings.demoTextEn : DB.settings.demoTextBn
      )}`,
      kb
    );
  }

  if (data === 'howto') {
    const isEn = getLang(userId) === 'en';
    const tutUrl = safeUrl(DB.settings.tutorialUrl);
    const kb = {
      inline_keyboard: [
        ...(tutUrl ? [[{ text: isEn ? '🎬 Watch Tutorial' : '🎬 ভিডিও টিউটোরিয়াল', url: tutUrl }]] : []),
        [{ text: isEn ? '👑 Buy Now' : '👑 গ্রুপ কিনুন', callback_data: 'groups' }],
        [{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'home' }],
      ],
    };
    return sendOrEdit(chatId, msgId, isEn ? DB.settings.howToBuyEn : DB.settings.howToBuyBn, kb);
  }

  if (data === 'account') return showAccount(chatId, userId, msgId);
  if (data === 'my_payments') return showMyPayments(chatId, userId, msgId);
  if (data === 'my_purchases') return showMyPurchases(chatId, userId, msgId);
  if (data === 'referral') return showReferral(chatId, userId, msgId);

  if (data === 'lang_toggle') {
    user.lang = user.lang === 'en' ? 'bn' : 'en';
    scheduleSave();
    return showHome(chatId, userId, msgId);
  }

  if (data === 'support') {
    userStates.set(userId, { step: 'support', data: {} });
    const isEn = getLang(userId) === 'en';
    return sendOrEdit(
      chatId,
      msgId,
      isEn
        ? '🆘 <b>Live Support</b>\n━━━━━━━━━━━━━━━━━━━━\nWrite your message or send a screenshot below. It will be delivered directly to Admin!'
        : '🆘 <b>সাহায্য ও লাইভ সাপোর্ট</b>\n━━━━━━━━━━━━━━━━━━━━\nআপনার সমস্যা বা প্রশ্নটি নিচে লিখুন অথবা ছবি পাঠান। এটি সরাসরি এডমিনের কাছে পৌঁছে যাবে!',
      { inline_keyboard: [[{ text: isEn ? '⬅️ End Chat / Back' : '⬅️ চ্যাট শেষ / ব্যাক', callback_data: 'support_end' }]] }
    );
  }
  if (data === 'support_end') {
    userStates.delete(userId);
    return showHome(chatId, userId, msgId);
  }

  /* ---------- ADMIN CALLBACKS ---------- */
  if (!data.startsWith('adm')) return;
  if (!isAdmin(userId)) {
    return answerCb(cbId, 'Unauthorized action.', true);
  }

  if (data === 'adm') return showAdminHome(chatId, userId, msgId);

  // Permission helper for inline callbacks
  const deny = (msgText) =>
    tgCall('sendMessage', { chat_id: chatId, text: msgText || '🚫 এই অপশনের অনুমতি আপনার নেই।' });

  if (data === 'adm_stats') {
    if (!hasPerm(userId, 'viewStats')) return deny();
    return showAdminStats(chatId, userId, msgId);
  }
  if (data === 'adm_pending') {
    if (!hasPerm(userId, 'approvePayments')) return deny();
    return showAdminPending(chatId, userId, msgId);
  }
  if (data === 'adm_groups') {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    return showAdminGroups(chatId, userId, msgId);
  }
  if (data === 'adm_payments') {
    if (!hasPerm(userId, 'managePayments')) return deny();
    return showAdminPayments(chatId, userId, msgId);
  }
  if (data === 'adm_texts') {
    if (!hasPerm(userId, 'manageTexts')) return deny();
    return showAdminTexts(chatId, userId, msgId);
  }
  if (data === 'adm_links') {
    if (!hasPerm(userId, 'manageTexts')) return deny();
    return showAdminLinks(chatId, userId, msgId);
  }

  /* --- MANAGER SETTINGS (SUPER ADMIN ONLY) --- */
  if (data === 'adm_mgrs') {
    if (!isSuperAdmin(userId)) return deny('🚫 শুধু সুপার এডমিন ম্যানেজার পরিচালনা করতে পারবেন।');
    return showAdminManagers(chatId, userId, msgId);
  }
  if (data === 'adm_madd') {
    if (!isSuperAdmin(userId)) return deny('🚫 শুধু সুপার এডমিন ম্যানেজার যোগ করতে পারবেন।');
    userStates.set(userId, { step: 'adm_add_mgr', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      '➕ <b>নতুন ম্যানেজার যোগ করুন</b>\n━━━━━━━━━━━━━━━━━━━━\nযাকে ম্যানেজার বানাতে চান তার numeric <b>User ID</b> লিখুন অথবা তার <b>যেকোনো একটি মেসেজ ফরোয়ার্ড</b> করে এখানে পাঠান:',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_mgrs' }]] }
    );
  }
  if (data.startsWith('adm_mgr:')) {
    if (!isSuperAdmin(userId)) return deny();
    return showAdminManagerEdit(chatId, userId, data.slice(8), msgId);
  }
  if (data.startsWith('adm_mp:')) {
    if (!isSuperAdmin(userId)) return deny();
    const [, permKey, mgrId] = data.split(':');
    const mgr = DB.managers && DB.managers[String(mgrId)];
    if (mgr && MANAGER_PERMS.some((p) => p.key === permKey)) {
      mgr.perms = mgr.perms || {};
      mgr.perms[permKey] = !mgr.perms[permKey];
      scheduleSave();
    }
    return showAdminManagerEdit(chatId, userId, mgrId, msgId);
  }
  if (data.startsWith('adm_mdel:')) {
    if (!isSuperAdmin(userId)) return deny();
    const mgrId = data.slice(9);
    if (DB.managers && DB.managers[mgrId]) {
      delete DB.managers[mgrId];
      scheduleSave();
    }
    return showAdminManagers(chatId, userId, msgId);
  }

  /* --- CHANNEL POST SYSTEM --- */
  if (data === 'adm_cp') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    return showChannelPostHome(chatId, userId, msgId);
  }
  if (data === 'adm_cp_chs') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    return showChannelPostChannels(chatId, userId, msgId);
  }
  if (data === 'adm_cp_cadd') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    userStates.set(userId, { step: 'adm_cp_addch', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      '➕ <b>নতুন চ্যানেল যোগ করুন</b>\n━━━━━━━━━━━━━━━━━━━━\nচ্যানেলের <b>@username</b> অথবা numeric <b>Chat ID</b> (যেমন <code>-1001234567890</code>) পাঠান অথবা ওই চ্যানেল থেকে একটি মেসেজ ফরোয়ার্ড করুন:\n\n<i>মনে রাখুন: বটকে ওই চ্যানেলে Post Messages পারমিশনসহ এডমিন রাখবেন।</i>',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_cp_chs', style: 'danger' }]] }
    );
  }
  if (data.startsWith('adm_cp_cdel:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const chId = data.slice(12);
    DB.channelPost.channels = (DB.channelPost.channels || []).filter((c) => c.id !== chId);
    scheduleSave();
    return showChannelPostChannels(chatId, userId, msgId);
  }
  if (data === 'adm_cp_btns') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    return showChannelPostButtons(chatId, userId, msgId);
  }
  if (data === 'adm_cp_mb') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    return showChannelPostMainBtnEdit(chatId, userId, msgId);
  }
  if (data === 'adm_cp_mbn') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    userStates.set(userId, { step: 'adm_cp_mbname', data: {} });
    return sendOrEdit(chatId, msgId, '✏️ <b>প্রথম বাটনের নতুন নাম</b> লিখুন:', {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_cp_mb', style: 'danger' }]],
    });
  }
  if (data.startsWith('adm_cp_mbc:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const stVal = data.slice(11);
    if (VALID_BTN_STYLES.has(stVal)) {
      DB.channelPost.mainButton.style = stVal;
      scheduleSave();
    }
    return showChannelPostMainBtnEdit(chatId, userId, msgId);
  }
  if (data === 'adm_cp_badd') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    userStates.set(userId, { step: 'adm_cp_bw_name', data: {} });
    return sendOrEdit(chatId, msgId, '➕ <b>নতুন পারমানেন্ট বাটন (ধাপ ১/২)</b>\n━━━━━━━━━━━━━━━━━━━━\n✏️ বাটনের <b>নাম</b> লিখুন:', {
      inline_keyboard: [[{ text: '❌ বাতিল', callback_data: 'adm_cp_btns', style: 'danger' }]],
    });
  }
  if (data.startsWith('adm_cp_b:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    return showChannelPostExtraBtnEdit(chatId, userId, data.slice(9), msgId);
  }
  if (data.startsWith('adm_cp_bn:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const bid = data.slice(10);
    userStates.set(userId, { step: 'adm_cp_ebname', data: { btnId: bid } });
    return sendOrEdit(chatId, msgId, '✏️ বাটনের <b>নতুন নাম</b> লিখুন:', {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_cp_b:${bid}`, style: 'danger' }]],
    });
  }
  if (data.startsWith('adm_cp_bu:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const bid = data.slice(10);
    userStates.set(userId, { step: 'adm_cp_eburl', data: { btnId: bid } });
    return sendOrEdit(chatId, msgId, '🔗 বাটনের <b>নতুন লিংক</b> পাঠান (<code>https://...</code>):', {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_cp_b:${bid}`, style: 'danger' }]],
    });
  }
  if (data.startsWith('adm_cp_bc:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const [, bid, stVal] = data.split(':');
    const b = (DB.channelPost.extraButtons || []).find((x) => x.id === bid);
    if (b && VALID_BTN_STYLES.has(stVal)) {
      b.style = stVal;
      scheduleSave();
    }
    return showChannelPostExtraBtnEdit(chatId, userId, bid, msgId);
  }
  if (data.startsWith('adm_cp_bt:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const bid = data.slice(10);
    const b = (DB.channelPost.extraButtons || []).find((x) => x.id === bid);
    if (b) {
      b.enabled = b.enabled === false;
      scheduleSave();
    }
    return showChannelPostExtraBtnEdit(chatId, userId, bid, msgId);
  }
  if (data.startsWith('adm_cp_bd:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const bid = data.slice(10);
    DB.channelPost.extraButtons = (DB.channelPost.extraButtons || []).filter((x) => x.id !== bid);
    scheduleSave();
    return showChannelPostButtons(chatId, userId, msgId);
  }
  if (data === 'adm_cp_title') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    return showChannelPostTitleSettings(chatId, userId, msgId);
  }
  if (data === 'adm_cp_tset') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    userStates.set(userId, { step: 'adm_cp_settitle', data: {} });
    return sendOrEdit(chatId, msgId, '✏️ আপনার <b>পারমানেন্ট কাস্টম টাইটেল</b> লিখুন:', {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_cp_title', style: 'danger' }]],
    });
  }
  if (data === 'adm_cp_tclr') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    DB.channelPost.customTitle = '';
    scheduleSave();
    return showChannelPostTitleSettings(chatId, userId, msgId);
  }

  /* --- CHANNEL POST WIZARD --- */
  if (data === 'adm_cp_new') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    userStates.set(userId, {
      step: 'adm_cpw_pick',
      data: {
        selectedIds: [],
        link: '',
        mediaType: '',
        mediaFileId: '',
        title: '',
        useTitleLink: DB.channelPost.titleLinkEnabled !== false,
        alsoBroadcast: false,
      },
    });
    return showChannelPostChannelPicker(chatId, userId, msgId);
  }
  if (data.startsWith('adm_cpw_ctog:')) {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    const idx = Number(data.slice(13));
    const ch = (DB.channelPost.channels || [])[idx];
    if (ch) {
      const set = new Set(st.data.selectedIds || []);
      if (set.has(ch.id)) set.delete(ch.id);
      else set.add(ch.id);
      st.data.selectedIds = Array.from(set);
    }
    return showChannelPostChannelPicker(chatId, userId, msgId);
  }
  if (data === 'adm_cpw_call') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    const allIds = (DB.channelPost.channels || []).map((c) => c.id);
    st.data.selectedIds = st.data.selectedIds.length === allIds.length ? [] : allIds;
    return showChannelPostChannelPicker(chatId, userId, msgId);
  }
  if (data === 'adm_cpw_cnext') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data || !st.data.selectedIds.length) {
      return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ কমপক্ষে একটি চ্যানেল সিলেক্ট করুন।' });
    }
    st.step = 'adm_cpw_link';
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_link', msgId);
  }
  if (data === 'adm_cpw_skip') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    if (st.step === 'adm_cpw_link') {
      st.data.link = '';
      st.step = 'adm_cpw_media';
      return showChannelPostWizardStep(chatId, userId, 'adm_cpw_media', msgId);
    }
    if (st.step === 'adm_cpw_media') {
      st.data.mediaType = '';
      st.data.mediaFileId = '';
      st.step = 'adm_cpw_title';
      return showChannelPostWizardStep(chatId, userId, 'adm_cpw_title', msgId);
    }
    if (st.step === 'adm_cpw_title') {
      st.data.title = '';
      st.step = 'adm_cpw_confirm';
      return showChannelPostWizardStep(chatId, userId, 'adm_cpw_confirm', msgId);
    }
    return showChannelPostHome(chatId, userId, msgId);
  }
  if (data === 'adm_cpw_ut') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    st.data.title = DB.channelPost.customTitle || '';
    st.step = 'adm_cpw_confirm';
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_confirm', msgId);
  }
  if (data === 'adm_cpw_tlink') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    st.data.useTitleLink = !st.data.useTitleLink;
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_confirm', msgId);
  }
  if (data === 'adm_cpw_bc') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    st.data.alsoBroadcast = !st.data.alsoBroadcast;
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_confirm', msgId);
  }
  if (data === 'adm_cpw_no') {
    userStates.delete(userId);
    return showChannelPostHome(chatId, userId, msgId);
  }
  if (data === 'adm_cpw_go') {
    if (!hasPerm(userId, 'channelPost')) return deny();
    const st = userStates.get(userId);
    if (!st || !st.data) return showChannelPostHome(chatId, userId, msgId);
    const draft = { ...st.data };
    userStates.delete(userId);

    const targets = (DB.channelPost.channels || []).filter((c) => draft.selectedIds.includes(c.id));
    let chOk = 0;
    const chFail = [];
    for (const ch of targets) {
      try {
        await sendChannelPostToChat(ch.chatId, draft);
        chOk++;
      } catch (err) {
        chFail.push(`${ch.title} (${err.message})`);
      }
    }

    let bcText = '';
    if (draft.alsoBroadcast) {
      const ids = Object.keys(DB.users).filter((id) => !DB.users[id].banned);
      await tgCall('sendMessage', {
        chat_id: chatId,
        text: `🚀 চ্যানেলে পোস্ট সম্পন্ন (${chOk}/${targets.length})। এখন ${ids.length} জন বট ইউজারের কাছে পাঠানো হচ্ছে...`,
      }).catch(() => {});
      const { sentOk, failed } = await fastBroadcast(ids, (uid) => sendChannelPostToChat(uid, draft));
      bcText = `\n🤖 বট ব্রডকাস্ট: সফল <b>${sentOk}</b> · ব্যর্থ <b>${failed}</b>`;
    }

    const errNote = chFail.length ? `\n⚠️ ব্যর্থ চ্যানেল:\n• ${chFail.map(esc).join('\n• ')}` : '';
    return sendOrEdit(
      chatId,
      draft.alsoBroadcast ? null : msgId,
      `✅ <b>পোস্ট পাবলিশ সম্পন্ন!</b>\n━━━━━━━━━━━━━━━━━━━━\n📺 চ্যানেল সফল: <b>${chOk}/${targets.length}</b>${bcText}${errNote}`,
      {
        inline_keyboard: [
          [{ text: '📣 আরেকটি পোস্ট করুন', callback_data: 'adm_cp_new', style: 'success' }],
          [{ text: '⬅️ চ্যানেল পোস্ট মেনু', callback_data: 'adm_cp', style: 'danger' }],
        ],
      }
    );
  }

  /* --- ORDERS & PAYMENT APPROVAL --- */
  if (data.startsWith('adm_ord:')) {
    if (!hasPerm(userId, 'approvePayments')) return deny();
    const order = DB.orders.find((o) => String(o.id) === data.slice(8));
    if (!order) return showAdminPending(chatId, userId, msgId);
    return sendOrderReviewCard(chatId, order);
  }

  if (data.startsWith('adm_ok:')) {
    if (!hasPerm(userId, 'approvePayments')) return deny();
    const orderId = data.slice(7);
    const order = DB.orders.find((o) => String(o.id) === orderId);
    if (!order) return tgCall('sendMessage', { chat_id: chatId, text: '❌ অর্ডার পাওয়া যায়নি।' });
    if (order.status !== 'pending') {
      return tgCall('sendMessage', { chat_id: chatId, text: `ℹ️ অর্ডার #${order.id} আগেই ${order.status} করা হয়েছে।` });
    }
    const group = DB.groups.find((g) => g.id === order.groupId);
    const link = await generateInviteLink(group);
    order.status = 'approved';
    order.approvedAt = Date.now();
    order.deliveredLink = link;
    order.removed = false;
    scheduleSave();

    const buyerLang = getLang(order.userId);
    await tgCall('sendMessage', {
      chat_id: order.userId,
      text:
        buyerLang === 'en'
          ? `🎉 <b>Payment Approved! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(order.groupName)}</b>\n✅ Your access is now active! Tap below to join:`
          : `🎉 <b>অভিনন্দন! আপনার পেমেন্ট অ্যাপ্রুভ হয়েছে! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n✅ আপনার অ্যাক্সেস চালু হয়েছে! নিচের বাটনে ক্লিক করে এখনই জয়েন করুন:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...(link ? [[{ text: buyerLang === 'en' ? '🚀 Join Premium Group' : '🚀 প্রিমিয়াম গ্রুপে জয়েন করুন', url: link }]] : []),
          [{ text: buyerLang === 'en' ? '🛍 My Purchases' : '🛍 আমার কেনাকাটা', callback_data: 'my_purchases' }],
        ],
      },
    }).catch(() => {});

    // Auto-post to review channel & auto-broadcast to bot users (buyer PII masked!)
    announceSale(order).catch(() => {});

    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `✅ অর্ডার <b>#${order.id}</b> সফলভাবে অ্যাপ্রুভ করা হয়েছে, ইউজারকে লিংক পাঠানো হয়েছে এবং অটো-পোস্ট চালু করা হয়েছে!`,
      parse_mode: 'HTML',
    });
  }

  if (data.startsWith('adm_no:')) {
    if (!hasPerm(userId, 'approvePayments')) return deny();
    const orderId = data.slice(7);
    const order = DB.orders.find((o) => String(o.id) === orderId);
    if (!order || order.status !== 'pending') {
      return tgCall('sendMessage', { chat_id: chatId, text: 'ℹ️ এই অর্ডারটি পেন্ডিং অবস্থায় নেই।' });
    }
    userStates.set(userId, { step: 'adm_reject_reason', data: { orderId: order.id } });
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `❌ অর্ডার <b>#${order.id}</b> রিজেক্ট করার কারণ লিখুন (অথবা স্কিপ বাটনে ক্লিক করুন):`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⏭️ ডিফল্ট কারণে রিজেক্ট করুন', callback_data: `adm_skipno:${order.id}` }],
          [{ text: '⬅️ বাতিল', callback_data: 'adm_pending' }],
        ],
      },
    });
  }

  if (data.startsWith('adm_skipno:')) {
    if (!hasPerm(userId, 'approvePayments')) return deny();
    const orderId = data.slice(11);
    userStates.delete(userId);
    return finalizeReject(chatId, orderId, 'পেমেন্ট তথ্য / TrxID যাচাই করা যায়নি।');
  }

  if (data.startsWith('adm_msg:')) {
    if (!hasPerm(userId, 'approvePayments') && !hasPerm(userId, 'supportReply') && !hasPerm(userId, 'manageUsers')) {
      return deny();
    }
    const orderId = data.slice(8);
    const order = DB.orders.find((o) => String(o.id) === orderId);
    if (!order) return;
    userStates.set(userId, { step: 'adm_msg_user', data: { targetUserId: order.userId, orderId: order.id } });
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `💬 <b>${esc(order.userName)}</b> (ID: <code>${order.userId}</code>)-কে কী মেসেজ পাঠাতে চান লিখুন:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ বাতিল', callback_data: 'adm' }]] },
    });
  }

  /* --- INLINE GROUP ADD WIZARD & GROUP MANAGEMENT --- */
  if (data === 'adm_gadd') {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    userStates.set(userId, { step: 'adm_gw_name', data: {} });
    return showGroupWizardStep(chatId, userId, 'adm_gw_name', msgId);
  }
  if (data === 'adm_gw_cancel') {
    userStates.delete(userId);
    return showAdminGroups(chatId, userId, msgId);
  }
  if (data === 'adm_gw_skip') {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    const st = userStates.get(userId);
    if (!st) return showAdminGroups(chatId, userId, msgId);
    if (st.step === 'adm_gw_bdt') {
      st.data.priceBdt = 0;
      st.step = 'adm_gw_usd';
      return showGroupWizardStep(chatId, userId, 'adm_gw_usd', msgId);
    }
    if (st.step === 'adm_gw_usd') {
      st.data.priceUsd = 0;
      st.step = 'adm_gw_link';
      return showGroupWizardStep(chatId, userId, 'adm_gw_link', msgId);
    }
    if (st.step === 'adm_gw_desc') {
      st.data.desc = '';
      st.step = 'adm_gw_chat';
      return showGroupWizardStep(chatId, userId, 'adm_gw_chat', msgId);
    }
    if (st.step === 'adm_gw_chat') {
      st.data.chatId = '';
      return finalizeGroupWizard(chatId, userId, msgId);
    }
    return showAdminGroups(chatId, userId, msgId);
  }

  if (data.startsWith('adm_g:')) {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    return showAdminGroupEdit(chatId, userId, data.slice(6), msgId);
  }
  if (data.startsWith('adm_gtog:')) {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    const g = DB.groups.find((x) => x.id === data.slice(9));
    if (g) { g.active = g.active === false; scheduleSave(); }
    return showAdminGroupEdit(chatId, userId, data.slice(9), msgId);
  }
  if (data.startsWith('adm_gdel:')) {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    DB.groups = DB.groups.filter((x) => x.id !== data.slice(9));
    scheduleSave();
    return showAdminGroups(chatId, userId, msgId);
  }
  if (data.startsWith('adm_ge:')) {
    if (!hasPerm(userId, 'manageGroups')) return deny();
    const [, field, gid] = data.split(':');
    userStates.set(userId, { step: 'adm_edit_group', data: { field, groupId: gid } });
    const labels = {
      name: 'নতুন গ্রুপের নাম',
      bdt: 'নতুন BDT দাম (শুধু সংখ্যা)',
      usd: 'নতুন USDT দাম (শুধু সংখ্যা)',
      link: 'নতুন ইনভাইট লিংক (https://t.me/...)',
      chat: 'টেলিগ্রাম গ্রুপ Chat ID (যেমন -1001234567890 — বটকে এডমিন রাখুন)',
      desc: 'নতুন গ্রুপ বিবরণ',
    };
    return sendOrEdit(chatId, msgId, `✏️ <b>${labels[field] || field}</b> লিখুন:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_g:${gid}` }]],
    });
  }

  /* --- PAYMENT SETTINGS & AUTO-APPROVE --- */
  if (data === 'adm_auto_pay') {
    if (!hasPerm(userId, 'managePayments')) return deny();
    return showAdminAutoApprove(chatId, userId, msgId);
  }
  if (data === 'adm_auto_tog') {
    if (!hasPerm(userId, 'managePayments')) return deny();
    DB.settings.autoApprovePayments = !DB.settings.autoApprovePayments;
    scheduleSave();
    return showAdminAutoApprove(chatId, userId, msgId);
  }
  if (data === 'adm_auto_rot') {
    if (!hasPerm(userId, 'managePayments')) return deny();
    if (!process.env.SMS_WEBHOOK_SECRET) {
      DB.settings.smsSecret = crypto.randomBytes(16).toString('hex');
      scheduleSave();
    }
    return showAdminAutoApprove(chatId, userId, msgId);
  }
  if (data === 'adm_auto_dl') {
    if (!hasPerm(userId, 'managePayments')) return deny();
    const appFile = getSmsAppFile();
    if (!appFile) {
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: '⚠️ অ্যাপ ফাইল এখনো আপলোড করা হয়নি। `telegram-bot/downloads/` ফোল্ডারে `sms-forwarder.apk` অথবা `sms-forwarder-app.zip` রাখুন।',
      });
    }
    try {
      const fileBuf = fs.readFileSync(appFile.path);
      const boundary = '----SmsAppDL' + Date.now();
      const caption = appFile.isApk
        ? '📲 AutoPay SMS Forwarder (Android APK) — ইনস্টল করে Webhook URL ও Secret Key বসিয়ে নিন।'
        : '📦 AutoPay SMS Forwarder (Complete Android Project + GitHub Auto-APK Workflow)। GitHub Actions থেকে ১ ক্লিকে APK তৈরি করে নিন!';
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n`),
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n`),
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="${appFile.name}"\r\nContent-Type: ${appFile.mime}\r\n\r\n`),
        fileBuf,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      await fetch(`${API_BASE}/sendDocument`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body,
      });
    } catch (err) {
      return tgCall('sendMessage', { chat_id: chatId, text: `❌ ফাইল পাঠাতে সমস্যা হয়েছে: ${err.message}` });
    }
    return;
  }

  if (data.startsWith('adm_p:')) {
    if (!hasPerm(userId, 'managePayments')) return deny();
    return showAdminPaymentEdit(chatId, userId, data.slice(6), msgId);
  }
  if (data.startsWith('adm_ptog:')) {
    if (!hasPerm(userId, 'managePayments')) return deny();
    const m = DB.paymentMethods[data.slice(9)];
    if (m) { m.enabled = !m.enabled; scheduleSave(); }
    return showAdminPaymentEdit(chatId, userId, data.slice(9), msgId);
  }
  if (data.startsWith('adm_pn:')) {
    if (!hasPerm(userId, 'managePayments')) return deny();
    const mid = data.slice(7);
    userStates.set(userId, { step: 'adm_pay_num', data: { methodId: mid } });
    return sendOrEdit(chatId, msgId, `✏️ <b>${mid.toUpperCase()}</b>-এর নতুন পার্সোনাল নাম্বার / Pay ID লিখুন:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_p:${mid}` }]],
    });
  }
  if (data.startsWith('adm_pi:')) {
    if (!hasPerm(userId, 'managePayments')) return deny();
    const mid = data.slice(7);
    userStates.set(userId, { step: 'adm_pay_instr', data: { methodId: mid } });
    return sendOrEdit(chatId, msgId, `📝 <b>${mid.toUpperCase()}</b>-এর নতুন পেমেন্ট নির্দেশনা লিখুন:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_p:${mid}` }]],
    });
  }

  if (data.startsWith('adm_pqr:')) {
    if (!hasPerm(userId, 'managePayments')) return deny();
    const mid = data.slice(8);
    userStates.set(userId, { step: 'adm_pay_qr', data: { methodId: mid } });
    return sendOrEdit(
      chatId,
      msgId,
      '🖼️ <b>QR কোড ছবি পাঠান</b>\n━━━━━━━━━━━━━━━━━━━━\nআপনার পেমেন্ট QR কোডের <b>ছবি (Photo)</b> অথবা সঠিক <code>https://</code> ইমেজ লিংক পাঠান।\n<i>(মুছে ফেলতে চাইলে <code>clear</code> লিখুন)</i>',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_p:${mid}` }]] }
    );
  }
  if (data.startsWith('adm_wpref:')) {
    if (!hasPerm(userId, 'manageTexts')) return deny();
    const mode = data.slice(10);
    if (mode === 'hello' || mode === 'hey' || mode === 'off') {
      DB.settings.welcomePrefixMode = mode;
      scheduleSave();
    }
    return showAdminTexts(chatId, userId, msgId);
  }

  /* --- TEXTS & LINKS & AUTO-POST SETTINGS --- */
  if (data.startsWith('adm_t:')) {
    if (!hasPerm(userId, 'manageTexts')) return deny();
    const field = data.slice(6);
    userStates.set(userId, { step: 'adm_edit_text', data: { field } });
    const labels = {
      wbn:
        '<b>নতুন বাংলা ওয়েলকাম মেসেজ পাঠান</b>\n\n' +
        '💡 <b>অটো নাম লেখার নিয়ম:</b>\n' +
        'যেখানে ইউজারের নাম দেখাতে চান সেখানে <code>{name}</code> বা <code>{first_name}</code> লিখুন।\n' +
        'উদাহরণ:\n' +
        '<code>হ্যালো {name}! 👋\nআমাদের প্রিমিয়াম স্টোরে স্বাগতম...</code>\n' +
        '<i>(অথবা <code>হেই {name}! 🎉</code> লিখতে পারেন। আর আপনি <code>{name}</code> না লিখলেও বট নিজেই মেসেজের শুরুতে সিলেক্ট করা গ্রিটিং ও ইউজারের নাম বসিয়ে দেবে!)</i>',
      wen:
        '<b>Send new English welcome message</b>\n\n' +
        '💡 <b>Auto Name Guide:</b>\n' +
        'Use <code>{name}</code> or <code>{first_name}</code> anywhere to show the user\'s name.\n' +
        'Example:\n' +
        '<code>Hello {name}! 👋\nWelcome to our VIP store...</code>\n' +
        '<i>(Or <code>Hey {name}! 🎉</code>. If omitted, the bot auto-adds the selected greeting + name at the top!)</i>',
      wimg: 'ওয়েলকাম ব্যানার ছবি (Photo বা URL) পাঠান (মুছতে clear লিখুন)',
      hbn: 'নতুন "কীভাবে কিনব?" গাইড (বাংলা) পাঠান',
      hen: 'Send new "How to Buy" guide (English)',
      turl: 'টিউটোরিয়াল ভিডিও লিংক (https://...) পাঠান (মুছতে clear লিখুন)',
    };
    const promptBody =
      field === 'wbn' || field === 'wen'
        ? `✏️ ${labels[field]}`
        : `✏️ <b>${labels[field] || field}:</b>`;
    return sendOrEdit(chatId, msgId, promptBody, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_texts' }]],
    });
  }

  if (data.startsWith('adm_l:')) {
    if (!hasPerm(userId, 'manageTexts')) return deny();
    const field = data.slice(6);
    if (field === 'fjtog') {
      DB.settings.forceJoinEnabled = !DB.settings.forceJoinEnabled;
      scheduleSave();
      return showAdminLinks(chatId, userId, msgId);
    }
    if (field === 'rauto') {
      DB.settings.referralAutoApprove = !DB.settings.referralAutoApprove;
      scheduleSave();
      return showAdminLinks(chatId, userId, msgId);
    }
    if (field === 'autoch') {
      DB.settings.autoPostReviewChannel = !DB.settings.autoPostReviewChannel;
      scheduleSave();
      return showAdminLinks(chatId, userId, msgId);
    }
    if (field === 'autobc') {
      DB.settings.autoBroadcastSale = !DB.settings.autoBroadcastSale;
      scheduleSave();
      return showAdminLinks(chatId, userId, msgId);
    }
    if (field === 'spoiler') {
      DB.settings.postScreenshotWithSpoiler = !DB.settings.postScreenshotWithSpoiler;
      scheduleSave();
      return showAdminLinks(chatId, userId, msgId);
    }
    if (field === 'rgrp') {
      const rows = DB.groups.map((g) => [{ text: g.name, callback_data: `adm_rgsel:${g.id}` }]);
      rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_links' }]);
      return sendOrEdit(chatId, msgId, '👑 রেফারেল ফ্রি রিওয়ার্ড গ্রুপ সিলেক্ট করুন:', { inline_keyboard: rows });
    }
    userStates.set(userId, { step: 'adm_edit_link', data: { field } });
    const labels = {
      review: 'কাস্টমার রিভিউ চ্যানেল/গ্রুপ লিংক লিখুন (https://t.me/...)',
      demo: 'ডেমো গ্রুপ লিংক লিখুন (https://t.me/...)',
      revch: 'অটো-পোস্ট রিভিউ চ্যানেলের @username অথবা Chat ID লিখুন (যেমন @myreviews বা -1001234567890)। বটকে চ্যানেলে এডমিন রাখুন। মুছতে clear লিখুন:',
      fjoin: 'Force-Join চ্যানেল ইউজারনেম লিখুন (যেমন @mychannel)',
      rtarget: 'কতজন রেফার করলে ফ্রি গ্রুপ পাবে? (শুধু সংখ্যা)',
    };
    return sendOrEdit(chatId, msgId, `✏️ <b>${labels[field] || field}</b>:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_links' }]],
    });
  }
  if (data.startsWith('adm_rgsel:')) {
    if (!hasPerm(userId, 'manageTexts')) return deny();
    DB.settings.referralRewardGroupId = data.slice(10);
    scheduleSave();
    return showAdminLinks(chatId, userId, msgId);
  }

  /* --- SEGMENTED FAST BROADCAST --- */
  if (data === 'adm_broadcast') {
    if (!hasPerm(userId, 'broadcast')) return deny();
    userStates.delete(userId);
    const allCount = Object.keys(DB.users).filter((id) => !DB.users[id].banned).length;
    const premCount = Object.keys(DB.users).filter((id) => !DB.users[id].banned && isPremiumUser(id)).length;
    const freeCount = allCount - premCount;
    return sendOrEdit(
      chatId,
      msgId,
      '📢 <b>ফাস্ট ব্রডকাস্ট — অডিয়েন্স সিলেক্ট করুন</b>\n━━━━━━━━━━━━━━━━━━━━\n' +
        `👥 সকল ইউজার: <b>${allCount}</b>\n` +
        `🆓 সাধারণ ইউজার (ফ্রি): <b>${freeCount}</b>\n` +
        `👑 প্রিমিয়াম ইউজার: <b>${premCount}</b>\n\n` +
        'যাদের কাছে মেসেজ পাঠাতে চান সিলেক্ট করুন:',
      {
        inline_keyboard: [
          [{ text: `👥 সকল ইউজার (${allCount})`, callback_data: 'adm_bc:all' }],
          [
            { text: `🆓 সাধারণ ইউজার (${freeCount})`, callback_data: 'adm_bc:free' },
            { text: `👑 প্রিমিয়াম (${premCount})`, callback_data: 'adm_bc:prem' },
          ],
          [{ text: '⬅️ ব্যাক', callback_data: 'adm' }],
        ],
      }
    );
  }
  if (data.startsWith('adm_bc:')) {
    if (!hasPerm(userId, 'broadcast')) return deny();
    const audience = data.slice(7);
    const labels = {
      all: '👥 সকল ইউজার',
      free: '🆓 সাধারণ ইউজার (ফ্রি)',
      prem: '👑 প্রিমিয়াম ইউজার',
    };
    userStates.set(userId, { step: 'adm_broadcast', data: { audience } });
    return sendOrEdit(
      chatId,
      msgId,
      `📢 <b>ব্রডকাস্ট (${labels[audience] || labels.all})</b>\n━━━━━━━━━━━━━━━━━━━━\nআপনার মেসেজ বা ছবি (ক্যাপশনসহ) পাঠান — ফাস্ট ব্যাচে সবার কাছে চলে যাবে!`,
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_broadcast' }]] }
    );
  }

  /* --- MANUAL PREMIUM GRANT & REMOVE/UNREMOVE --- */
  if (data === 'adm_mgrant') {
    if (!hasPerm(userId, 'manualGrant')) return deny();
    userStates.set(userId, { step: 'adm_mgrant_user', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      '🎁 <b>ম্যানুয়াল প্রিমিয়াম গ্রুপ দিন</b>\n━━━━━━━━━━━━━━━━━━━━\nযাকে প্রিমিয়াম দিতে চান তার numeric <b>User ID</b> লিখুন অথবা তার <b>যেকোনো একটি মেসেজ ফরোয়ার্ড</b> করে এখানে পাঠান:',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]] }
    );
  }
  if (data.startsWith('adm_ug:')) {
    if (!hasPerm(userId, 'manualGrant')) return deny();
    const targetUid = data.slice(7);
    return showManualGrantGroupPick(chatId, userId, targetUid, msgId);
  }
  if (data.startsWith('adm_mgrant_pick:')) {
    if (!hasPerm(userId, 'manualGrant')) return deny();
    const targetUid = data.slice(16);
    return showManualGrantGroupPick(chatId, userId, targetUid, msgId);
  }
  if (data.startsWith('adm_mgrant_do:')) {
    if (!hasPerm(userId, 'manualGrant')) return deny();
    const [, targetUid, gid] = data.split(':');
    const group = DB.groups.find((g) => g.id === gid);
    if (!group) return showAdminHome(chatId, userId, msgId);
    const u = DB.users[targetUid] || {
      id: String(targetUid),
      name: `User ${targetUid}`,
      username: '',
      lang: 'bn',
      referrals: 0,
      refBalance: 0,
      referredBy: '',
      refCredited: false,
      banned: false,
      joinedAt: Date.now(),
    };
    DB.users[targetUid] = u;

    const link = await generateInviteLink(group);
    const order = {
      id: DB.orderSeq++,
      userId: String(targetUid),
      userName: u.name,
      username: u.username || '',
      groupId: group.id,
      groupName: group.name,
      methodId: 'manual',
      methodName: 'Admin Manual Grant',
      amount: 0,
      currency: 'BDT',
      trxId: `MAN-${Date.now().toString(36).toUpperCase()}`,
      proofType: 'manual',
      screenshotFileId: '',
      status: 'approved',
      removed: false,
      deliveredLink: link,
      rejectReason: '',
      createdAt: Date.now(),
      approvedAt: Date.now(),
    };
    DB.orders.push(order);
    scheduleSave();

    let delivered = true;
    const buyerLang = u.lang || 'bn';
    try {
      await tgCall('sendMessage', {
        chat_id: targetUid,
        text:
          buyerLang === 'en'
            ? `🎉 <b>VIP Access Granted! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(group.name)}</b>\n✅ Admin has manually given you premium access! Tap below to join:`
            : `🎉 <b>অভিনন্দন! আপনাকে প্রিমিয়াম অ্যাক্সেস দেওয়া হয়েছে! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(group.name)}</b>\n✅ এডমিন ম্যানুয়ালি আপনার অ্যাক্সেস চালু করেছেন। নিচের বাটনে ক্লিক করে জয়েন করুন:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            ...(link ? [[{ text: buyerLang === 'en' ? '🚀 Join Premium Group' : '🚀 প্রিমিয়াম গ্রুপে জয়েন করুন', url: link }]] : []),
            [{ text: buyerLang === 'en' ? '🛍 My Purchases' : '🛍 আমার কেনাকাটা', callback_data: 'my_purchases' }],
          ],
        },
      });
    } catch (_) {
      delivered = false;
    }

    announceSale(order).catch(() => {});

    return sendOrEdit(
      chatId,
      msgId,
      `✅ <b>${esc(u.name)}</b> (<code>${esc(targetUid)}</code>)-কে <b>${esc(group.name)}</b> সফলভাবে দেওয়া হয়েছে!\n` +
        (delivered
          ? '📩 ইউজারকে ইনভাইট লিংক পাঠানো হয়েছে।'
          : `⚠️ ইউজার বটটি /start না করায় মেসেজ যায়নি। লিংক:\n<code>${esc(link || '—')}</code>`),
      {
        inline_keyboard: [
          [{ text: '👤 ইউজার প্রোফাইল দেখুন', callback_data: `adm_u_view:${targetUid}` }],
          [{ text: '⬅️ এডমিন হোম', callback_data: 'adm' }],
        ],
      }
    );
  }

  if (data.startsWith('adm_rm:')) {
    if (!hasPerm(userId, 'manualGrant')) return deny();
    const order = DB.orders.find((o) => String(o.id) === data.slice(7));
    if (!order) return showAdminHome(chatId, userId, msgId);
    const group = DB.groups.find((g) => g.id === order.groupId);
    let kicked = false;
    let note = '';
    if (group && group.chatId) {
      try {
        await tgCall('banChatMember', { chat_id: group.chatId, user_id: Number(order.userId) });
        kicked = true;
      } catch (err) {
        note = `\n⚠️ চ্যানেল থেকে রিমুভ এরর: ${esc(err.message)} (বটকে Ban Users পারমিশনসহ এডমিন রাখুন)`;
      }
    } else {
      note = '\nℹ️ গ্রুপের Chat ID সেট করা নেই — শুধু বটের রেকর্ড থেকে রিমুভড মার্ক করা হয়েছে।';
    }
    order.removed = true;
    order.removedAt = Date.now();
    scheduleSave();

    await tgCall('sendMessage', {
      chat_id: order.userId,
      text: `🚫 আপনার <b>${esc(order.groupName)}</b> প্রিমিয়াম অ্যাক্সেস এডমিন কর্তৃক স্থগিত/রিমুভ করা হয়েছে। প্রয়োজনে সাহায্য বাটনে যোগাযোগ করুন।`,
      parse_mode: 'HTML',
    }).catch(() => {});

    await tgCall('sendMessage', {
      chat_id: chatId,
      text: `🚫 ইউজার <code>${esc(order.userId)}</code>-কে <b>${esc(order.groupName)}</b> থেকে ${kicked ? 'রিমুভ (ব্যান)' : 'রিমুভড মার্ক'} করা হয়েছে।${note}`,
      parse_mode: 'HTML',
    }).catch(() => {});
    return showAdminUserCard(chatId, order.userId, null, userId);
  }

  if (data.startsWith('adm_unrm:')) {
    if (!hasPerm(userId, 'manualGrant')) return deny();
    const order = DB.orders.find((o) => String(o.id) === data.slice(9));
    if (!order) return showAdminHome(chatId, userId, msgId);
    const group = DB.groups.find((g) => g.id === order.groupId);
    let unbanned = false;
    if (group && group.chatId) {
      try {
        await tgCall('unbanChatMember', { chat_id: group.chatId, user_id: Number(order.userId), only_if_banned: true });
        unbanned = true;
      } catch (_) {}
    }
    const freshLink = await generateInviteLink(group);
    order.removed = false;
    order.deliveredLink = freshLink || order.deliveredLink;
    scheduleSave();

    await tgCall('sendMessage', {
      chat_id: order.userId,
      text: `✅ <b>অভিনন্দন! আপনার প্রিমিয়াম অ্যাক্সেস পুনরায় চালু হয়েছে!</b>\n👑 গ্রুপ: <b>${esc(order.groupName)}</b>`,
      parse_mode: 'HTML',
      reply_markup: freshLink
        ? { inline_keyboard: [[{ text: '🚀 পুনরায় জয়েন করুন', url: freshLink }]] }
        : undefined,
    }).catch(() => {});

    await tgCall('sendMessage', {
      chat_id: chatId,
      text: `✅ ইউজার <code>${esc(order.userId)}</code>-কে <b>${esc(order.groupName)}</b>-এ ${unbanned ? 'আনব্যান করে' : ''} নতুন ইনভাইট লিংকসহ আনরিমুভ করা হয়েছে!`,
      parse_mode: 'HTML',
    }).catch(() => {});
    return showAdminUserCard(chatId, order.userId, null, userId);
  }

  /* --- USER MANAGEMENT --- */
  if (data === 'adm_users') {
    if (!hasPerm(userId, 'manageUsers') && !hasPerm(userId, 'manualGrant')) return deny();
    userStates.set(userId, { step: 'adm_user_lookup', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      `👤 <b>ইউজার ম্যানেজমেন্ট</b>\nমোট ইউজার: <b>${Object.keys(DB.users).length}</b>\n\nখুঁজতে ইউজারের numeric <b>User ID</b> লিখুন অথবা তার <b>যেকোনো মেসেজ ফরোয়ার্ড</b> করুন:`,
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]] }
    );
  }
  if (data.startsWith('adm_u_view:')) {
    if (!hasPerm(userId, 'manageUsers') && !hasPerm(userId, 'manualGrant')) return deny();
    return showAdminUserCard(chatId, data.slice(11), msgId, userId);
  }
  if (data.startsWith('adm_u_add:')) {
    if (!hasPerm(userId, 'manageUsers')) return deny();
    const target = DB.users[data.slice(10)];
    if (target) { target.refBalance = (target.refBalance || 0) + 1; target.referrals = (target.referrals || 0) + 1; scheduleSave(); }
    return showAdminUserCard(chatId, data.slice(10), msgId, userId);
  }
  if (data.startsWith('adm_u_sub:')) {
    if (!hasPerm(userId, 'manageUsers')) return deny();
    const target = DB.users[data.slice(10)];
    if (target) { target.refBalance = Math.max(0, (target.refBalance || 0) - 1); scheduleSave(); }
    return showAdminUserCard(chatId, data.slice(10), msgId, userId);
  }
  if (data.startsWith('adm_u_ban:')) {
    if (!hasPerm(userId, 'manageUsers')) return deny();
    const target = DB.users[data.slice(10)];
    if (target && !isSuperAdmin(target.id)) { target.banned = !target.banned; scheduleSave(); }
    return showAdminUserCard(chatId, data.slice(10), msgId, userId);
  }
  if (data.startsWith('adm_u_msg:')) {
    if (!hasPerm(userId, 'supportReply') && !hasPerm(userId, 'manageUsers')) return deny();
    const tid = data.slice(10);
    userStates.set(userId, { step: 'adm_msg_user', data: { targetUserId: tid } });
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `💬 ইউজার <code>${tid}</code>-কে মেসেজ লিখুন:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ বাতিল', callback_data: 'adm' }]] },
    });
  }

  /* --- BACKUP & RESTORE (SUPER ADMIN ONLY) --- */
  if (data === 'adm_backup') {
    if (!isSuperAdmin(userId)) return deny('🚫 শুধু সুপার এডমিন ব্যাকআপ নিতে পারবেন।');
    return sendOrEdit(
      chatId,
      msgId,
      '💾 <b>ব্যাকআপ ও রিস্টোর</b>\n━━━━━━━━━━━━━━━━━━━━\nRender রি-ডিপ্লয় করার আগে এখান থেকে JSON ব্যাকআপ সেভ করে রাখুন। পরে সহজেই রিস্টোর করতে পারবেন।',
      {
        inline_keyboard: [
          [{ text: '📤 ব্যাকআপ ডাউনলোড (Export JSON)', callback_data: 'adm_export' }],
          [{ text: '📥 ব্যাকআপ রিস্টোর (Import JSON)', callback_data: 'adm_import' }],
          [{ text: '⬅️ ব্যাক', callback_data: 'adm' }],
        ],
      }
    );
  }
  if (data === 'adm_export') {
    if (!isSuperAdmin(userId)) return deny();
    persistNow();
    const boundary = '----BotBackup' + Date.now();
    const content = JSON.stringify(DB, null, 2);
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="chat_id"\r\n\r\n${chatId}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="document"; filename="bot-db-backup.json"\r\nContent-Type: application/json\r\n\r\n`),
      Buffer.from(content, 'utf8'),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    await fetch(`${API_BASE}/sendDocument`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body,
    });
    return;
  }
  if (data === 'adm_import') {
    if (!isSuperAdmin(userId)) return deny();
    userStates.set(userId, { step: 'adm_import_backup', data: {} });
    return sendOrEdit(chatId, msgId, '📥 আগে সেভ করা <b>bot-db-backup.json</b> ফাইলটি এখন আপলোড করুন:', {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_backup' }]],
    });
  }
}

async function showManualGrantGroupPick(chatId, actorId, targetUid, messageId) {
  if (!hasPerm(actorId, 'manualGrant')) return;
  const u = DB.users[String(targetUid)];
  const rows = DB.groups.map((g) => [
    { text: `👑 ${g.name}`, callback_data: `adm_mgrant_do:${targetUid}:${g.id}` },
  ]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);
  const text =
    `🎁 <b>গ্রুপ সিলেক্ট করুন</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 ইউজার: <b>${esc(u ? u.name : `User ${targetUid}`)}</b>\n` +
    `🆔 ID: <code>${esc(targetUid)}</code>\n\n` +
    `যে প্রিমিয়াম গ্রুপটি ফ্রি/ম্যানুয়ালি দিতে চান সেটি সিলেক্ট করুন:`;
  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

async function finalizeReject(adminChatId, orderId, reason) {
  const order = DB.orders.find((o) => String(o.id) === String(orderId));
  if (!order || order.status !== 'pending') return;
  order.status = 'rejected';
  order.rejectReason = reason;
  scheduleSave();

  const buyerLang = getLang(order.userId);
  await tgCall('sendMessage', {
    chat_id: order.userId,
    text:
      buyerLang === 'en'
        ? `❌ <b>Payment Rejected (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(order.groupName)}</b>\n📝 Reason: ${esc(reason)}\n\nPlease verify your details or contact Admin via Help.`
        : `❌ <b>দুঃখিত! আপনার পেমেন্ট রিজেক্ট হয়েছে (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n📝 কারণ: ${esc(reason)}\n\nসঠিক তথ্য দিয়ে পুনরায় চেষ্টা করুন অথবা সাহায্য বাটনে যোগাযোগ করুন।`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          { text: buyerLang === 'en' ? '🔄 Try Again' : '🔄 আবার চেষ্টা করুন', callback_data: `grp:${order.groupId}` },
          { text: buyerLang === 'en' ? '🆘 Help' : '🆘 সাহায্য', callback_data: 'support' },
        ],
      ],
    },
  }).catch(() => {});

  return tgCall('sendMessage', {
    chat_id: adminChatId,
    text: `❌ অর্ডার <b>#${order.id}</b> রিজেক্ট করা হয়েছে এবং ইউজারকে জানানো হয়েছে।`,
    parse_mode: 'HTML',
  });
}

async function showAdminUserCard(chatId, targetId, messageId, actorId) {
  const uid = String(targetId);
  const viewerId = actorId ? String(actorId) : String(chatId);
  const u = DB.users[uid];
  if (!u) {
    return sendOrEdit(chatId, messageId, `❌ ID <code>${esc(uid)}</code> পাওয়া যায়নি।`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]],
    });
  }
  const approvedOrders = DB.orders
    .filter((o) => o.userId === uid && o.status === 'approved')
    .slice()
    .reverse()
    .slice(0, 6);

  const grpLines = approvedOrders.length
    ? '\n\n👑 <b>প্রিমিয়াম গ্রুপসমূহ:</b>\n' +
      approvedOrders
        .map((o) => `• ${esc(o.groupName)} (#${o.id}) — ${o.removed ? '🚫 রিমুভড' : '🟢 সক্রিয়'}`)
        .join('\n')
    : '\n\n👑 প্রিমিয়াম গ্রুপ: নেই';

  const text =
    `👤 <b>${esc(u.name)}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🆔 ID: <code>${u.id}</code>\n` +
    `🔗 Username: ${u.username ? `@${esc(u.username)}` : '—'}\n` +
    `🎁 রেফারেল: <b>${u.referrals || 0}</b> · ব্যালেন্স: <b>${u.refBalance || 0}</b>\n` +
    `📌 স্ট্যাটাস: <b>${u.banned ? '🚫 ব্যানড' : '🟢 সক্রিয়'}</b>${grpLines}`;

  const rows = [];
  if (hasPerm(viewerId, 'manualGrant')) {
    rows.push([{ text: '🎁 ম্যানুয়াল প্রিমিয়াম গ্রুপ দিন', callback_data: `adm_ug:${u.id}` }]);
    for (const o of approvedOrders) {
      if (o.removed) {
        rows.push([{ text: `✅ আনরিমুভ: ${o.groupName.slice(0, 22)} (#${o.id})`, callback_data: `adm_unrm:${o.id}` }]);
      } else {
        rows.push([{ text: `🚫 রিমুভ: ${o.groupName.slice(0, 24)} (#${o.id})`, callback_data: `adm_rm:${o.id}` }]);
      }
    }
  }
  if (hasPerm(viewerId, 'manageUsers')) {
    rows.push([
      { text: '➕ +1 রেফারেল', callback_data: `adm_u_add:${u.id}` },
      { text: '➖ -1 রেফারেল', callback_data: `adm_u_sub:${u.id}` },
    ]);
  }
  const actRow = [];
  if (hasPerm(viewerId, 'supportReply') || hasPerm(viewerId, 'manageUsers')) {
    actRow.push({ text: '💬 মেসেজ দিন', callback_data: `adm_u_msg:${u.id}` });
  }
  if (hasPerm(viewerId, 'manageUsers') && !isSuperAdmin(u.id)) {
    actRow.push({ text: u.banned ? '✅ আনব্যান' : '🚫 ব্যান', callback_data: `adm_u_ban:${u.id}` });
  }
  if (actRow.length) rows.push(actRow);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);

  return sendOrEdit(chatId, messageId, text, { inline_keyboard: rows });
}

/* =========================================================
   8. ORDER SUBMISSION HELPER
   ========================================================= */
async function createAndSubmitOrder(chatId, user, groupId, methodId, screenshotFileId, trxIdRaw) {
  const group = DB.groups.find((g) => g.id === groupId);
  const method = DB.paymentMethods[methodId];
  if (!group || !method) {
    userStates.delete(user.id);
    return showHome(chatId, user.id);
  }

  const rawTrim = String(trxIdRaw || '').trim();
  const isEn = user.lang === 'en';
  const trxId = rawTrim.toUpperCase().replace(/\s+/g, '');
  const isLast4 = /^\d{4}$/.test(trxId);
  const proofType = isLast4 ? 'last4' : 'trx';

  if (trxId.length < 4 || trxId.length > 64) {
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: isEn
        ? '⚠️ Please send a valid <b>TrxID</b> or the <b>last 4 digits</b> of your sender number.'
        : '⚠️ অনুগ্রহ করে একটি সঠিক <b>TrxID</b> অথবা যে নাম্বার থেকে টাকা পাঠিয়েছেন তার <b>শেষ ৪ ডিজিট</b> লিখুন।',
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: isEn ? '⬅️ Cancel' : '⬅️ বাতিল', callback_data: `pay:${groupId}:${methodId}` }]],
      },
    });
  }

  // Strict auto-reject on duplicate TrxID (a TrxID can only be used once!)
  if (proofType === 'trx') {
    const duplicate = DB.orders.find(
      (o) =>
        (o.status === 'pending' || o.status === 'approved') &&
        o.proofType !== 'last4' &&
        String(o.trxId || '').toUpperCase() === trxId
    );
    if (duplicate) {
      userStates.delete(user.id);
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: isEn
          ? `❌ <b>Auto-Rejected!</b>\n━━━━━━━━━━━━━━━━━━━━\n⚠️ The TrxID <code>${esc(trxId)}</code> has already been used! Each TrxID can only be used once.`
          : `❌ <b>অটো-রিজেক্ট!</b>\n━━━━━━━━━━━━━━━━━━━━\n⚠️ এই TrxID (<code>${esc(trxId)}</code>) টি আগে ব্যবহার করা হয়েছে!\nএকটি TrxID শুধুমাত্র একবারই কাজ করবে।`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: isEn ? '🔄 Try With New TrxID' : '🔄 নতুন তথ্য দিয়ে চেষ্টা করুন', callback_data: `paid:${groupId}:${methodId}` }],
            [{ text: isEn ? '🏠 Home' : '🏠 মেইন মেনু', callback_data: 'home' }],
          ],
        },
      });
    }
  } else {
    // For last-4 digits, only block duplicate same-user pending submission for the same group
    const dupLast4 = DB.orders.find(
      (o) =>
        o.userId === user.id &&
        o.groupId === groupId &&
        o.status === 'pending' &&
        String(o.trxId || '').toUpperCase() === trxId
    );
    if (dupLast4) {
      userStates.delete(user.id);
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: isEn
          ? `⚠️ You already have a pending request with last 4 digits <code>${esc(trxId)}</code>. Please wait for Admin review.`
          : `⚠️ আপনার এই শেষ ৪ ডিজিট (<code>${esc(trxId)}</code>) দিয়ে একটি পেমেন্ট আগেই রিভিউতে আছে। অনুগ্রহ করে অপেক্ষা করুন।`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isEn ? '💳 My Payments' : '💳 আমার পেমেন্ট', callback_data: 'my_payments' }]],
        },
      });
    }
  }

  const isBinance = method.currency === 'USDT';
  const isIndiaQr = method.id === 'india_qr';
  const order = {
    id: DB.orderSeq++,
    userId: user.id,
    userName: user.name,
    username: user.username,
    groupId: group.id,
    groupName: group.name,
    methodId: method.id,
    methodName: `${method.nameEn}`,
    amount: isBinance ? group.priceUsd : group.priceBdt,
    currency: isBinance ? 'USDT' : isIndiaQr ? 'INR' : 'BDT',
    trxId,
    proofType,
    screenshotFileId: screenshotFileId || '',
    status: 'pending',
    removed: false,
    deliveredLink: '',
    rejectReason: '',
    createdAt: Date.now(),
    approvedAt: null,
  };
  DB.orders.push(order);
  scheduleSave();
  userStates.delete(user.id);

  // Try automatic SMS verification & approval when enabled
  const autoRes = await evaluateAutoApprove(order);
  if (autoRes.handled) return;

  const proofLabel = isLast4 ? (isEn ? 'Last 4 Digits' : 'শেষ ৪ ডিজিট') : 'TrxID';
  const warnText = autoRes.warning
    ? (isEn
        ? '\n\n⚠️ <b>Notice:</b> Your TrxID was found, but the amount/method did not match exactly. Our Admin will verify it manually.'
        : '\n\n⚠️ <b>সতর্কতা:</b> আপনার TrxID পাওয়া গেছে, তবে টাকার পরিমাণ বা মাধ্যম ঠিকমতো মেলেনি! কম বা বেশি পাঠালে অটো-অ্যাপ্রুভ হয় না — এডমিন ম্যানুয়ালি যাচাই করবেন।')
    : '';
  await tgCall('sendMessage', {
    chat_id: chatId,
    text: isEn
      ? `✅ <b>Payment Submitted! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(order.groupName)}</b>\n🧾 ${proofLabel}: <code>${esc(order.trxId)}</code>\n⏳ Your payment is under review. You will get the invite link right after approval!${warnText}`
      : `✅ <b>পেমেন্ট সফলভাবে জমা হয়েছে! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n🧾 ${proofLabel}: <code>${esc(order.trxId)}</code>\n⏳ আপনার পেমেন্ট এডমিন রিভিউয়ের জন্য পাঠানো হয়েছে। যাচাই সম্পন্ন হলেই গ্রুপের ইনভাইট লিংক পেয়ে যাবেন!${warnText}`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          { text: isEn ? '💳 My Payments' : '💳 আমার পেমেন্ট', callback_data: 'my_payments' },
          { text: isEn ? '🏠 Home' : '🏠 মেইন মেনু', callback_data: 'home' },
        ],
      ],
    },
  });

  // Notify Super Admins + Managers with approvePayments permission
  for (const admId of getStaffIds('approvePayments')) {
    await sendOrderReviewCard(admId, order).catch(() => {});
  }
}

/* =========================================================
   9. MESSAGE HANDLER (Commands, FSM Flows, Live Support)
   ========================================================= */
async function handleMessage(msg) {
  if (!msg || !msg.from || msg.from.is_bot) return;
  const from = msg.from;
  const userId = String(from.id);
  const chatId = msg.chat.id;
  const text = String(msg.text || msg.caption || '').trim();

  // Handle /start [ref_XXX]
  if (text.startsWith('/start')) {
    const parts = text.split(/\s+/);
    const param = parts[1] || '';
    const refBy = param.startsWith('ref_') ? param.slice(4) : '';
    getOrCreateUser(from, refBy);
    userStates.delete(userId);
    return showHome(chatId, userId, null);
  }

  const { user } = getOrCreateUser(from);
  if (user.banned && !isAdmin(userId)) {
    return tgCall('sendMessage', { chat_id: chatId, text: '🚫 আপনার একাউন্টটি সাময়িকভাবে বন্ধ আছে।' });
  }

  if (text === '/admin' && isAdmin(userId)) {
    return showAdminHome(chatId, userId, null);
  }
  if (text === '/help') {
    userStates.set(userId, { step: 'support', data: {} });
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: tr(userId, '🆘 আপনার প্রশ্নটি নিচে লিখুন, সরাসরি এডমিনের কাছে যাবে:', '🆘 Write your question below to message Admin directly:'),
      reply_markup: { inline_keyboard: [[{ text: tr(userId, '⬅️ চ্যাট শেষ / ব্যাক', '⬅️ End Chat / Back'), callback_data: 'support_end' }]] },
    });
  }

  // Admin/Manager direct-reply to a relayed support message
  if (hasPerm(userId, 'supportReply') && msg.reply_to_message) {
    const mappedUserId = DB.supportMap[String(msg.reply_to_message.message_id)];
    if (mappedUserId && !userStates.has(userId)) {
      if (msg.photo && msg.photo.length) {
        const fileId = msg.photo[msg.photo.length - 1].file_id;
        await tgCall('sendPhoto', {
          chat_id: mappedUserId,
          photo: fileId,
          caption: `💬 <b>Admin Reply:</b>\n${esc(text)}`,
          parse_mode: 'HTML',
        }).catch(() => {});
      } else {
        await tgCall('sendMessage', {
          chat_id: mappedUserId,
          text: `💬 <b>${tr(mappedUserId, 'এডমিনের উত্তর', 'Admin Reply')}:</b>\n━━━━━━━━━━━━━━━━━━━━\n${esc(text)}`,
          parse_mode: 'HTML',
        }).catch(() => {});
      }
      return tgCall('sendMessage', { chat_id: chatId, text: `✅ রিপ্লাই ইউজার <code>${mappedUserId}</code>-এর কাছে পাঠানো হয়েছে।`, parse_mode: 'HTML' });
    }
  }

  const st = userStates.get(userId);
  if (!st) return showHome(chatId, userId, null);

  /* --- USER PAYMENT PROOF FSM --- */
  if (st.step === 'await_proof') {
    const isEn = user.lang === 'en';
    const hasPhoto = Array.isArray(msg.photo) && msg.photo.length > 0;
    if (hasPhoto) {
      const fileId = msg.photo[msg.photo.length - 1].file_id;
      const caption = String(msg.caption || '').trim();
      if (caption.length >= 4) {
        return createAndSubmitOrder(chatId, user, st.data.groupId, st.data.methodId, fileId, caption);
      }
      userStates.set(userId, {
        step: 'await_trx',
        data: {
          groupId: st.data.groupId,
          methodId: st.data.methodId,
          country: st.data.country || '',
          screenshotFileId: fileId,
        },
      });
      const backSuffix = st.data.country ? `:${st.data.country}` : '';
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: isEn
          ? '✅ Screenshot received!\n\n2️⃣ Now please send your <b>TrxID / UTR</b> OR the <b>last 4 digits</b> of the number you paid from:'
          : '✅ স্ক্রিনশট পাওয়া গেছে!\n\n২️⃣ এখন আপনার <b>TrxID / UTR</b> অথবা যে নাম্বার থেকে টাকা দিয়েছেন তার <b>শেষ ৪ ডিজিট</b> লিখে পাঠান:',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isEn ? '⬅️ Back / Cancel' : '⬅️ পিছনে / বাতিল', callback_data: `pay:${st.data.groupId}:${st.data.methodId}${backSuffix}` }]],
        },
      });
    }
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: isEn
        ? '⚠️ Please send the payment <b>screenshot as a photo</b> first.\n<i>(You can also write TrxID or last 4 digits in the photo caption!)</i>'
        : '⚠️ অনুগ্রহ করে প্রথমে পেমেন্টের <b>স্ক্রিনশট (ছবি)</b> পাঠান।\n<i>(চাইলে স্ক্রিনশটের সাথেই TrxID বা শেষ ৪ ডিজিট লিখে দিতে পারেন!)</i>',
      parse_mode: 'HTML',
    });
  }

  if (st.step === 'await_trx') {
    return createAndSubmitOrder(chatId, user, st.data.groupId, st.data.methodId, st.data.screenshotFileId, text);
  }

  /* --- USER LIVE SUPPORT RELAY --- */
  if (st.step === 'support') {
    const header =
      `🆘 <b>নতুন সাপোর্ট মেসেজ</b>\n` +
      `👤 ${esc(user.name)} (${user.username ? '@' + esc(user.username) : '—'})\n` +
      `🆔 <code>${user.id}</code>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      (text ? esc(text) : '');

    for (const admId of getStaffIds('supportReply')) {
      try {
        let sent;
        if (msg.photo && msg.photo.length) {
          sent = await tgCall('sendPhoto', {
            chat_id: admId,
            photo: msg.photo[msg.photo.length - 1].file_id,
            caption: header.slice(0, 1020),
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '💬 রিপ্লাই করুন', callback_data: `adm_u_msg:${user.id}` }]] },
          });
        } else {
          sent = await tgCall('sendMessage', {
            chat_id: admId,
            text: header || '📎 (Attachment sent)',
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '💬 রিপ্লাই করুন', callback_data: `adm_u_msg:${user.id}` }]] },
          });
        }
        if (sent && sent.message_id) {
          DB.supportMap[String(sent.message_id)] = user.id;
          const keys = Object.keys(DB.supportMap);
          if (keys.length > 500) delete DB.supportMap[keys[0]];
          scheduleSave();
        }
      } catch (_) {}
    }

    return tgCall('sendMessage', {
      chat_id: chatId,
      text: tr(
        userId,
        '✅ আপনার মেসেজ এডমিনের কাছে পাঠানো হয়েছে! খুব শীঘ্রই এখানেই উত্তর পাবেন।',
        '✅ Your message has been sent to Admin! You will receive a reply right here.'
      ),
      reply_markup: { inline_keyboard: [[{ text: tr(userId, '⬅️ চ্যাট শেষ / ব্যাক', '⬅️ End Chat / Back'), callback_data: 'support_end' }]] },
    });
  }

  /* --- ADMIN / MANAGER FSM STEPS --- */
  if (!isAdmin(userId)) return;

  if (st.step === 'adm_reject_reason') {
    if (!hasPerm(userId, 'approvePayments')) return;
    userStates.delete(userId);
    return finalizeReject(chatId, st.data.orderId, text || 'পেমেন্ট তথ্য যাচাই করা যায়নি।');
  }

  if (st.step === 'adm_msg_user') {
    if (!hasPerm(userId, 'approvePayments') && !hasPerm(userId, 'supportReply') && !hasPerm(userId, 'manageUsers')) return;
    const tid = st.data.targetUserId;
    userStates.delete(userId);
    if (msg.photo && msg.photo.length) {
      await tgCall('sendPhoto', {
        chat_id: tid,
        photo: msg.photo[msg.photo.length - 1].file_id,
        caption: `💬 <b>Admin Message:</b>\n${esc(text)}`,
        parse_mode: 'HTML',
      }).catch(() => {});
    } else {
      await tgCall('sendMessage', {
        chat_id: tid,
        text: `💬 <b>${tr(tid, 'এডমিনের মেসেজ', 'Message from Admin')}:</b>\n━━━━━━━━━━━━━━━━━━━━\n${esc(text)}`,
        parse_mode: 'HTML',
      }).catch(() => {});
    }
    return tgCall('sendMessage', { chat_id: chatId, text: `✅ মেসেজ ইউজার <code>${tid}</code>-এর কাছে পাঠানো হয়েছে!`, parse_mode: 'HTML' });
  }

  /* --- INLINE GROUP ADD WIZARD --- */
  if (st.step === 'adm_gw_name') {
    if (!hasPerm(userId, 'manageGroups')) return;
    if (!text) return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ গ্রুপের নাম লিখুন।' });
    st.data.name = text;
    st.step = 'adm_gw_bdt';
    return showGroupWizardStep(chatId, userId, 'adm_gw_bdt', null);
  }
  if (st.step === 'adm_gw_bdt') {
    if (!hasPerm(userId, 'manageGroups')) return;
    const num = Number(text.replace(/[^\d.]/g, ''));
    if (!Number.isFinite(num) || num < 0) {
      return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক সংখ্যা দিন (যেমন 350)।' });
    }
    st.data.priceBdt = num;
    st.step = 'adm_gw_usd';
    return showGroupWizardStep(chatId, userId, 'adm_gw_usd', null);
  }
  if (st.step === 'adm_gw_usd') {
    if (!hasPerm(userId, 'manageGroups')) return;
    const num = Number(text.replace(/[^\d.]/g, ''));
    if (!Number.isFinite(num) || num < 0) {
      return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক সংখ্যা দিন (যেমন 3.5)।' });
    }
    st.data.priceUsd = num;
    st.step = 'adm_gw_link';
    return showGroupWizardStep(chatId, userId, 'adm_gw_link', null);
  }
  if (st.step === 'adm_gw_link') {
    if (!hasPerm(userId, 'manageGroups')) return;
    const cleanUrl = safeUrl(text);
    if (!cleanUrl) {
      return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// ইনভাইট লিংক পাঠান।' });
    }
    st.data.inviteLink = cleanUrl;
    st.step = 'adm_gw_desc';
    return showGroupWizardStep(chatId, userId, 'adm_gw_desc', null);
  }
  if (st.step === 'adm_gw_desc') {
    if (!hasPerm(userId, 'manageGroups')) return;
    st.data.desc = text;
    st.step = 'adm_gw_chat';
    return showGroupWizardStep(chatId, userId, 'adm_gw_chat', null);
  }
  if (st.step === 'adm_gw_chat') {
    if (!hasPerm(userId, 'manageGroups')) return;
    st.data.chatId = text.trim();
    return finalizeGroupWizard(chatId, userId, null);
  }

  if (st.step === 'adm_edit_group') {
    if (!hasPerm(userId, 'manageGroups')) return;
    const g = DB.groups.find((x) => x.id === st.data.groupId);
    if (g) {
      const f = st.data.field;
      if (f === 'name') g.name = text;
      else if (f === 'bdt') g.priceBdt = Number(text) || 0;
      else if (f === 'usd') g.priceUsd = Number(text) || 0;
      else if (f === 'link') {
        const cleanUrl = safeUrl(text);
        if (!cleanUrl) {
          return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// লিংক দিন।' });
        }
        g.inviteLink = cleanUrl;
      }
      else if (f === 'chat') g.chatId = text;
      else if (f === 'desc') { g.descBn = text; g.descEn = text; }
      scheduleSave();
    }
    userStates.delete(userId);
    return showAdminGroupEdit(chatId, userId, st.data.groupId, null);
  }

  if (st.step === 'adm_pay_num') {
    if (!hasPerm(userId, 'managePayments')) return;
    const m = DB.paymentMethods[st.data.methodId];
    if (m) { m.number = text; scheduleSave(); }
    userStates.delete(userId);
    return showAdminPaymentEdit(chatId, userId, st.data.methodId, null);
  }
  if (st.step === 'adm_pay_instr') {
    if (!hasPerm(userId, 'managePayments')) return;
    const m = DB.paymentMethods[st.data.methodId];
    if (m) { m.instructionsBn = text; m.instructionsEn = text; scheduleSave(); }
    userStates.delete(userId);
    return showAdminPaymentEdit(chatId, userId, st.data.methodId, null);
  }
  if (st.step === 'adm_pay_qr') {
    if (!hasPerm(userId, 'managePayments')) return;
    const m = DB.paymentMethods[st.data.methodId];
    if (m) {
      if (text.toLowerCase() === 'clear') {
        m.qrPhoto = '';
      } else if (Array.isArray(msg.photo) && msg.photo.length > 0) {
        m.qrPhoto = msg.photo[msg.photo.length - 1].file_id;
      } else {
        const cleanUrl = safeUrl(text);
        if (!cleanUrl) {
          return tgCall('sendMessage', {
            chat_id: chatId,
            text: '⚠️ অনুগ্রহ করে QR কোডের একটি ছবি (Photo) অথবা সঠিক https:// লিংক পাঠান (মুছতে clear লিখুন)।',
          });
        }
        m.qrPhoto = cleanUrl;
      }
      scheduleSave();
    }
    userStates.delete(userId);
    await tgCall('sendMessage', { chat_id: chatId, text: '✅ QR কোড ছবি আপডেট করা হয়েছে!' });
    return showAdminPaymentEdit(chatId, userId, st.data.methodId, null);
  }

  if (st.step === 'adm_edit_text') {
    if (!hasPerm(userId, 'manageTexts')) return;
    const f = st.data.field;
    if (f === 'wbn') DB.settings.welcomeBn = text;
    else if (f === 'wen') DB.settings.welcomeEn = text;
    else if (f === 'hbn') DB.settings.howToBuyBn = text;
    else if (f === 'hen') DB.settings.howToBuyEn = text;
    else if (f === 'turl') DB.settings.tutorialUrl = text.toLowerCase() === 'clear' ? '' : safeUrl(text);
    else if (f === 'wimg') {
      if (text.toLowerCase() === 'clear') DB.settings.welcomeBanner = '';
      else if (msg.photo && msg.photo.length) DB.settings.welcomeBanner = msg.photo[msg.photo.length - 1].file_id;
      else DB.settings.welcomeBanner = safeUrl(text);
    }
    scheduleSave();
    userStates.delete(userId);
    await tgCall('sendMessage', { chat_id: chatId, text: '✅ সফলভাবে আপডেট করা হয়েছে!' });
    return showAdminTexts(chatId, userId, null);
  }

  if (st.step === 'adm_edit_link') {
    if (!hasPerm(userId, 'manageTexts')) return;
    const f = st.data.field;
    if (f === 'review' || f === 'demo') {
      const cleanUrl = safeUrl(text);
      if (!cleanUrl) {
        return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// লিংক দিন।' });
      }
      if (f === 'review') DB.settings.reviewLink = cleanUrl;
      else DB.settings.demoLink = cleanUrl;
    } else if (f === 'revch') {
      DB.settings.reviewChannelId = text.toLowerCase() === 'clear' ? '' : text.trim();
    } else if (f === 'fjoin') DB.settings.forceJoinChannel = text;
    else if (f === 'rtarget') DB.settings.referralTarget = Math.max(1, Number(text) || 10);
    scheduleSave();
    userStates.delete(userId);
    return showAdminLinks(chatId, userId, null);
  }

  /* --- SEGMENTED FAST BROADCAST --- */
  if (st.step === 'adm_broadcast') {
    if (!hasPerm(userId, 'broadcast')) return;
    const audience = (st.data && st.data.audience) || 'all';
    userStates.delete(userId);
    const ids = Object.keys(DB.users).filter((id) => {
      if (DB.users[id].banned) return false;
      if (audience === 'prem') return isPremiumUser(id);
      if (audience === 'free') return !isPremiumUser(id);
      return true;
    });
    const photoId = msg.photo && msg.photo.length ? msg.photo[msg.photo.length - 1].file_id : '';
    const audienceLabel = audience === 'prem' ? 'প্রিমিয়াম' : audience === 'free' ? 'সাধারণ (ফ্রি)' : 'সকল';
    await tgCall('sendMessage', { chat_id: chatId, text: `🚀 ${ids.length} জন ${audienceLabel} ইউজারের কাছে ফাস্ট ব্রডকাস্ট শুরু হয়েছে...` });

    const { sentOk, failed } = await fastBroadcast(ids, (id) =>
      photoId
        ? tgCall('sendPhoto', { chat_id: id, photo: photoId, caption: text, parse_mode: 'HTML' })
        : tgCall('sendMessage', { chat_id: id, text, parse_mode: 'HTML' })
    );

    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `✅ ফাস্ট ব্রডকাস্ট সম্পন্ন! (${audienceLabel})\n• সফল: <b>${sentOk}</b>\n• ব্যর্থ/ব্লকড: <b>${failed}</b>`,
      parse_mode: 'HTML',
    });
  }

  /* --- MANUAL GRANT USER LOOKUP (ID OR FORWARDED MESSAGE) --- */
  if (st.step === 'adm_mgrant_user') {
    if (!hasPerm(userId, 'manualGrant')) return;
    const fwd = extractForwardedUser(msg);
    const uid = fwd ? fwd.id : text.replace(/[^\d]/g, '');
    if (!uid) {
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: '⚠️ সঠিক numeric User ID দিন অথবা ইউজারের একটি মেসেজ ফরোয়ার্ড করুন (ইউজার প্রাইভেট ফরোয়ার্ড হাইড রাখলে তার ID দিন)।',
      });
    }
    if (!DB.users[uid]) {
      DB.users[uid] = {
        id: uid,
        name: fwd ? fwd.name : `User ${uid}`,
        username: fwd ? fwd.username : '',
        lang: 'bn',
        referrals: 0,
        refBalance: 0,
        referredBy: '',
        refCredited: false,
        banned: false,
        joinedAt: Date.now(),
      };
      scheduleSave();
    }
    userStates.delete(userId);
    return showManualGrantGroupPick(chatId, userId, uid, null);
  }

  /* --- USER LOOKUP (ID OR FORWARDED MESSAGE) --- */
  if (st.step === 'adm_user_lookup') {
    if (!hasPerm(userId, 'manageUsers') && !hasPerm(userId, 'manualGrant')) return;
    const fwd = extractForwardedUser(msg);
    const uid = fwd ? fwd.id : text.replace(/[^\d]/g, '');
    userStates.delete(userId);
    if (!uid) {
      return sendOrEdit(chatId, null, '⚠️ সঠিক User ID পাওয়া যায়নি। আবার চেষ্টা করুন।', {
        inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]],
      });
    }
    return showAdminUserCard(chatId, uid, null, userId);
  }

  /* --- ADD MANAGER (ID OR FORWARDED MESSAGE, SUPER ADMIN ONLY) --- */
  if (st.step === 'adm_add_mgr') {
    if (!isSuperAdmin(userId)) return;
    const fwd = extractForwardedUser(msg);
    const uid = fwd ? fwd.id : text.replace(/[^\d]/g, '');
    if (!uid) {
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: '⚠️ সঠিক numeric User ID দিন অথবা ওই ইউজারের একটি মেসেজ ফরোয়ার্ড করুন।',
      });
    }
    if (isSuperAdmin(uid)) {
      userStates.delete(userId);
      return tgCall('sendMessage', { chat_id: chatId, text: 'ℹ️ এই ID টি আগেই সুপার এডমিন!' });
    }
    const existingUser = DB.users[uid];
    DB.managers = DB.managers || {};
    DB.managers[uid] = {
      name: (fwd && fwd.name) || (existingUser && existingUser.name) || `Manager ${uid}`,
      addedAt: Date.now(),
      perms: {
        approvePayments: true,
        manageGroups: false,
        manualGrant: false,
        managePayments: false,
        broadcast: false,
        manageTexts: false,
        supportReply: true,
        viewStats: false,
        manageUsers: false,
        channelPost: false,
      },
    };
    scheduleSave();
    userStates.delete(userId);
    return showAdminManagerEdit(chatId, userId, uid, null);
  }

  /* --- CHANNEL POST FSM STEPS --- */
  if (st.step === 'adm_cp_addch') {
    if (!hasPerm(userId, 'channelPost')) return;
    let rawId = '';
    let title = '';
    if (msg.forward_origin && msg.forward_origin.type === 'channel' && msg.forward_origin.chat) {
      rawId = String(msg.forward_origin.chat.id);
      title = msg.forward_origin.chat.title || rawId;
    } else if (msg.forward_from_chat && msg.forward_from_chat.type === 'channel') {
      rawId = String(msg.forward_from_chat.id);
      title = msg.forward_from_chat.title || rawId;
    } else {
      rawId = text.trim();
      if (!rawId.startsWith('@') && !/^-?\d+$/.test(rawId)) {
        return tgCall('sendMessage', {
          chat_id: chatId,
          text: '⚠️ সঠিক @username অথবা -100... Chat ID দিন, অথবা চ্যানেল থেকে একটি মেসেজ ফরোয়ার্ড করুন।',
        });
      }
      title = rawId;
      try {
        const info = await tgCall('getChat', { chat_id: rawId });
        if (info && info.id) rawId = String(info.id);
        if (info && info.title) title = info.title;
      } catch (_) {}
    }
    DB.channelPost.channels = DB.channelPost.channels || [];
    if (!DB.channelPost.channels.some((c) => String(c.chatId) === rawId)) {
      DB.channelPost.channels.push({ id: 'c' + Date.now().toString(36), chatId: rawId, title });
      scheduleSave();
    }
    userStates.delete(userId);
    return showChannelPostChannels(chatId, userId, null);
  }
  if (st.step === 'adm_cp_mbname') {
    if (!hasPerm(userId, 'channelPost')) return;
    if (!text) return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ বাটনের নাম লিখুন।' });
    DB.channelPost.mainButton.text = text;
    scheduleSave();
    userStates.delete(userId);
    return showChannelPostMainBtnEdit(chatId, userId, null);
  }
  if (st.step === 'adm_cp_bw_name') {
    if (!hasPerm(userId, 'channelPost')) return;
    if (!text) return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ বাটনের নাম লিখুন।' });
    st.data.text = text;
    st.step = 'adm_cp_bw_url';
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `🔗 <b>${esc(text)}</b> বাটনের পারমানেন্ট <b>লিংক</b> পাঠান (<code>https://...</code>):`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '❌ বাতিল', callback_data: 'adm_cp_btns', style: 'danger' }]] },
    });
  }
  if (st.step === 'adm_cp_bw_url') {
    if (!hasPerm(userId, 'channelPost')) return;
    const cleanUrl = safeUrl(text);
    if (!cleanUrl) return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// লিংক দিন।' });
    const newBtn = {
      id: 'b' + Date.now().toString(36),
      text: st.data.text,
      url: cleanUrl,
      style: 'primary',
      enabled: true,
    };
    DB.channelPost.extraButtons = DB.channelPost.extraButtons || [];
    DB.channelPost.extraButtons.push(newBtn);
    scheduleSave();
    userStates.delete(userId);
    return showChannelPostExtraBtnEdit(chatId, userId, newBtn.id, null);
  }
  if (st.step === 'adm_cp_ebname') {
    if (!hasPerm(userId, 'channelPost')) return;
    const b = (DB.channelPost.extraButtons || []).find((x) => x.id === st.data.btnId);
    if (b && text) { b.text = text; scheduleSave(); }
    userStates.delete(userId);
    return showChannelPostExtraBtnEdit(chatId, userId, st.data.btnId, null);
  }
  if (st.step === 'adm_cp_eburl') {
    if (!hasPerm(userId, 'channelPost')) return;
    const cleanUrl = safeUrl(text);
    if (!cleanUrl) return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// লিংক দিন।' });
    const b = (DB.channelPost.extraButtons || []).find((x) => x.id === st.data.btnId);
    if (b) { b.url = cleanUrl; scheduleSave(); }
    userStates.delete(userId);
    return showChannelPostExtraBtnEdit(chatId, userId, st.data.btnId, null);
  }
  if (st.step === 'adm_cp_settitle') {
    if (!hasPerm(userId, 'channelPost')) return;
    DB.channelPost.customTitle = text;
    scheduleSave();
    userStates.delete(userId);
    return showChannelPostTitleSettings(chatId, userId, null);
  }
  if (st.step === 'adm_cpw_link') {
    if (!hasPerm(userId, 'channelPost')) return;
    const cleanUrl = safeUrl(text);
    if (!cleanUrl) return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// লিংক পাঠান অথবা স্কিপ চাপুন।' });
    st.data.link = cleanUrl;
    st.step = 'adm_cpw_media';
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_media', null);
  }
  if (st.step === 'adm_cpw_media') {
    if (!hasPerm(userId, 'channelPost')) return;
    if (Array.isArray(msg.photo) && msg.photo.length) {
      st.data.mediaType = 'photo';
      st.data.mediaFileId = msg.photo[msg.photo.length - 1].file_id;
    } else if (msg.video && msg.video.file_id) {
      st.data.mediaType = 'video';
      st.data.mediaFileId = msg.video.file_id;
    } else {
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: '⚠️ একটি ছবি (Photo) অথবা ভিডিও (Video) পাঠান, অথবা নিচে স্কিপ বাটন চাপুন।',
      });
    }
    st.step = 'adm_cpw_title';
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_title', null);
  }
  if (st.step === 'adm_cpw_title') {
    if (!hasPerm(userId, 'channelPost')) return;
    st.data.title = text;
    st.step = 'adm_cpw_confirm';
    return showChannelPostWizardStep(chatId, userId, 'adm_cpw_confirm', null);
  }

  if (st.step === 'adm_import_backup' && msg.document) {
    if (!isSuperAdmin(userId)) return;
    if ((msg.document.file_size || 0) > MAX_BACKUP_BYTES) {
      return tgCall('sendMessage', { chat_id: chatId, text: '❌ ব্যাকআপ ফাইল খুব বড় (সর্বোচ্চ ৫ MB)।' });
    }
    try {
      const fileInfo = await tgCall('getFile', { file_id: msg.document.file_id });
      const res = await fetch(`${FILE_BASE}/${fileInfo.file_path}`);
      if (!res.ok) throw new Error('Download failed');
      const parsed = await res.json();
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || !Array.isArray(parsed.groups)) {
        throw new Error('Invalid schema');
      }
      DB.settings = parsed.settings;
      DB.paymentMethods = parsed.paymentMethods || DB.paymentMethods;
      DB.groups = parsed.groups;
      DB.users = parsed.users || {};
      DB.managers = parsed.managers && typeof parsed.managers === 'object' ? parsed.managers : (DB.managers || {});
      if (parsed.channelPost && typeof parsed.channelPost === 'object') {
        DB.channelPost = Object.assign({}, DB.channelPost, parsed.channelPost);
      }
      if (Array.isArray(parsed.incomingSms)) {
        DB.incomingSms = parsed.incomingSms;
      }
      DB.orders = Array.isArray(parsed.orders) ? parsed.orders : [];
      DB.orderSeq = Number(parsed.orderSeq) || 1001;
      persistNow();
      userStates.delete(userId);
      return tgCall('sendMessage', { chat_id: chatId, text: '✅ ব্যাকআপ সফলভাবে রিস্টোর হয়েছে!' });
    } catch (_) {
      return tgCall('sendMessage', { chat_id: chatId, text: '❌ সঠিক bot-db-backup.json ফাইল আপলোড করুন।' });
    }
  }
}

async function processUpdate(update) {
  try {
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message) await handleMessage(update.message);
  } catch (err) {
    console.error('Update processing error:', err.message);
  }
}

/* =========================================================
   10. HTTP SERVER (Render Health Check + Telegram Webhook)
   ========================================================= */
function verifyWebhookSecret(headerVal) {
  if (!headerVal) return false;
  const a = Buffer.from(String(headerVal));
  const b = Buffer.from(WEBHOOK_SECRET);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, uptime: Math.round(process.uptime()) }));
  }

  if (req.method === 'GET' && urlPath === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(
      '<!doctype html><html><head><meta charset="utf-8"><title>Premium Group Bot</title></head>' +
        '<body style="font-family:system-ui;background:#0b1120;color:#f8fafc;display:grid;place-items:center;min-height:100vh;margin:0">' +
        '<div style="text-align:center;padding:32px;border:1px solid rgba(255,255,255,.1);border-radius:16px;background:#111827">' +
        '<h1 style="margin:0 0 8px">👑 Premium Group Sales Bot</h1>' +
        '<p style="color:#94a3b8;margin:0">Bot server is running cleanly.</p></div></body></html>'
    );
  }

  if (req.method === 'POST' && urlPath === '/webhook') {
    if (!verifyWebhookSecret(req.headers['x-telegram-bot-api-secret-token'])) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false }));
    }
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      try {
        const update = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        processUpdate(update);
      } catch (_) {}
    });
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/sms-verify') {
    const providedSecret = req.headers['x-sms-secret'] || req.headers['authorization'];
    if (!verifySmsSecret(providedSecret)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    }
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 128 * 1024) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', async () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const sender = String(body.sender || body.from || '').trim();
        const message = String(body.message || body.text || body.body || '').trim();
        if (message === 'TEST_PING') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, ping: true }));
        }
        const parsed = parseMfsSms(sender, message);
        if (!parsed) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, ignored: true }));
        }
        DB.incomingSms = DB.incomingSms || [];
        const exists = DB.incomingSms.find((s) => s.trxId === parsed.trxId);
        if (exists) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ ok: true, duplicate: true }));
        }
        const record = {
          trxId: parsed.trxId,
          method: parsed.method,
          amount: parsed.amount,
          sender: parsed.sender,
          receivedAt: Number(body.receivedAt) || Date.now(),
          used: false,
          usedOrderId: null,
        };
        DB.incomingSms.push(record);
        if (DB.incomingSms.length > 300) {
          DB.incomingSms = DB.incomingSms.slice(-300);
        }
        scheduleSave();

        // Check if any pending order was already waiting for this exact TrxID
        let matchedOrder = null;
        if (DB.settings.autoApprovePayments) {
          const pending = DB.orders.find(
            (o) => o.status === 'pending' && o.proofType === 'trx' && o.trxId === record.trxId
          );
          if (pending) {
            const result = await evaluateAutoApprove(pending);
            matchedOrder = { orderId: pending.id, result: result.reason };
            if (result.warning) {
              for (const admId of getStaffIds('approvePayments')) {
                await sendOrderReviewCard(admId, pending).catch(() => {});
              }
            }
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, stored: true, trxId: record.trxId, matchedOrder }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'Invalid JSON payload' }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

/* =========================================================
   11. STARTUP (Webhook on Render OR Long Polling Locally)
   ========================================================= */
let pollOffset = 0;
async function startPolling() {
  try { await tgCall('deleteWebhook', { drop_pending_updates: false }); } catch (_) {}
  console.log('🤖 Bot running in Long Polling mode...');
  while (true) {
    try {
      const updates = await tgCall('getUpdates', {
        offset: pollOffset,
        timeout: 25,
        allowed_updates: ['message', 'callback_query'],
      });
      if (Array.isArray(updates)) {
        for (const u of updates) {
          pollOffset = u.update_id + 1;
          await processUpdate(u);
        }
      }
    } catch (err) {
      console.error('Polling error:', err.message);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

server.listen(PORT, '0.0.0.0', async () => {
  console.log(`🚀 HTTP server listening on port ${PORT}`);
  await loadFromFirebase();
  try {
    const me = await tgCall('getMe');
    BOT_USERNAME = me.username || '';
    console.log(`✅ Connected as @${BOT_USERNAME}`);
    await tgCall('setMyCommands', {
      commands: [
        { command: 'start', description: 'মেনু ওপেন করুন / Open Menu' },
        { command: 'help', description: 'এডমিনকে মেসেজ দিন / Contact Admin' },
        { command: 'admin', description: 'Admin Panel' },
      ],
    }).catch(() => {});
  } catch (err) {
    console.error('❌ Failed to connect to Telegram API:', err.message);
    return;
  }

  if (RAW_WEBHOOK_URL && !USE_POLLING) {
    const hookUrl = `${RAW_WEBHOOK_URL}/webhook`;
    try {
      await tgCall('setWebhook', {
        url: hookUrl,
        secret_token: WEBHOOK_SECRET,
        allowed_updates: ['message', 'callback_query'],
      });
      console.log(`🔗 Webhook registered: ${hookUrl}`);
    } catch (err) {
      console.error('Webhook setup failed, switching to polling:', err.message);
      startPolling();
    }
  } else {
    startPolling();
  }
});

async function gracefulShutdown() {
  clearTimeout(saveTimer);
  clearTimeout(fbSaveTimer);
  persistLocalNow();
  if (FIREBASE_CRED && FIREBASE_DB_URL && fbReady) {
    await saveToFirebaseNow().catch(() => {});
  }
  process.exit(0);
}

process.on('SIGINT', () => { gracefulShutdown(); });
process.on('SIGTERM', () => { gracefulShutdown(); });
