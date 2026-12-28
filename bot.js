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
      reviewTextBn: '⭐ আমাদের সন্তুষ্ট গ্রাহকদের রিয়েল রিভিউ ও পেমেন্ট প্রুফ দেখতে নিচের বাটনে ক্লিক করুন 👇',
      reviewTextEn: '⭐ Tap below to view verified customer reviews and payment proofs 👇',
      demoLink: 'https://t.me/telegram',
      demoTextBn: '👀 কেনার আগে আমাদের গ্রুপের কোয়ালিটি ও কনটেন্ট দেখতে ডেমো গ্রুপ ভিজিট করুন 👇',
      demoTextEn: '👀 Visit our demo group to preview content quality before purchasing 👇',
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
    supportMap: {}, // adminMsgId -> userId (for direct reply routing)
  };
}

function loadDB() {
  const defaults = createDefaultDB();
  try {
    if (!fs.existsSync(DATA_FILE)) return defaults;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object') return defaults;
    return {
      settings: Object.assign({}, defaults.settings, raw.settings || {}),
      paymentMethods: Object.assign({}, defaults.paymentMethods, raw.paymentMethods || {}),
      groups: Array.isArray(raw.groups) ? raw.groups : defaults.groups,
      users: raw.users && typeof raw.users === 'object' ? raw.users : {},
      orders: Array.isArray(raw.orders) ? raw.orders : [],
      orderSeq: Number(raw.orderSeq) || 1001,
      supportMap: raw.supportMap && typeof raw.supportMap === 'object' ? raw.supportMap : {},
    };
  } catch (err) {
    console.error('Failed to read DB file, using defaults:', err.message);
    return defaults;
  }
}

const DB = loadDB();
let saveTimer = null;

function persistNow() {
  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const tmp = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(DB, null, 2), 'utf8');
    fs.renameSync(tmp, DATA_FILE);
  } catch (err) {
    console.error('Failed to save DB:', err.message);
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 250);
}

// In-memory FSM states (cleared naturally on restart)
const userStates = new Map(); // userId -> { step, data }

/* =========================================================
   3. HELPERS & SAFE FORMATTING
   ========================================================= */
function isAdmin(userId) {
  return ADMIN_IDS.has(String(userId));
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
async function tgCall(method, payload = {}) {
  const res = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) {
    // Silent fallback when editing unchanged messages
    if (String(data.description || '').includes('message is not modified')) {
      return { ok: true, unchanged: true };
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
  const rows = [
    [{ text: isEn ? '👑 Premium Group List' : '👑 প্রিমিয়াম গ্রুপ লিস্ট', callback_data: 'groups' }],
    [
      { text: isEn ? '⭐ Customer Reviews' : '⭐ কাস্টমার রিভিউ', callback_data: 'reviews' },
      { text: isEn ? '👀 Demo Group' : '👀 ডেমো গ্রুপ', callback_data: 'demo' },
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
    rows.push([{ text: '🛡️ এডমিন প্যানেল (/admin)', callback_data: 'adm' }]);
  }
  return { inline_keyboard: rows };
}

function formatWelcomeText(user) {
  const template = user.lang === 'en' ? DB.settings.welcomeEn : DB.settings.welcomeBn;
  return template
    .replace(/\{name\}/g, esc(user.name))
    .replace(/\{id\}/g, esc(user.id))
    .replace(/\{username\}/g, user.username ? `@${esc(user.username)}` : 'N/A')
    .replace(/\{referrals\}/g, String(user.referrals || 0))
    .replace(/\{balance\}/g, String(user.refBalance || 0));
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

async function showPaymentMethods(chatId, userId, groupId, messageId) {
  userStates.delete(String(userId));
  const isEn = getLang(userId) === 'en';
  const group = DB.groups.find((g) => g.id === groupId && g.active !== false);
  if (!group) return showGroupList(chatId, userId, messageId);

  const enabled = Object.values(DB.paymentMethods).filter((m) => m.enabled);
  const methodBtns = [];
  for (let i = 0; i < enabled.length; i += 2) {
    const pair = enabled.slice(i, i + 2).map((m) => ({
      text: `${m.emoji} ${isEn ? m.nameEn : m.nameBn}`,
      callback_data: `pay:${group.id}:${m.id}`,
    }));
    methodBtns.push(pair);
  }
  methodBtns.push([{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: 'groups' }]);

  const desc = isEn ? group.descEn || group.descBn : group.descBn || group.descEn;
  const text =
    `👑 <b>${esc(group.name)}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💰 ${isEn ? 'Price' : 'মূল্য'}: <b>${group.priceBdt} BDT</b>  |  <b>$${group.priceUsd} USDT</b>\n` +
    (desc ? `\n${esc(desc)}\n` : '') +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🇧🇩 <b>Bangladesh Payment</b>\n` +
    `💳 ${isEn ? 'Select your preferred payment method' : 'আপনার পছন্দের পেমেন্ট মাধ্যম সিলেক্ট করুন'} 👇`;

  return sendOrEdit(chatId, messageId, text, { inline_keyboard: methodBtns });
}

async function showPaymentDetails(chatId, userId, groupId, methodId, messageId) {
  userStates.delete(String(userId));
  const isEn = getLang(userId) === 'en';
  const group = DB.groups.find((g) => g.id === groupId && g.active !== false);
  const method = DB.paymentMethods[methodId];
  if (!group || !method || !method.enabled) return showGroupList(chatId, userId, messageId);

  const isBinance = method.currency === 'USDT';
  const priceText = isBinance ? `$${group.priceUsd} USDT` : `${group.priceBdt} BDT`;
  const instr = isEn ? method.instructionsEn || method.instructionsBn : method.instructionsBn;

  const text =
    `${method.emoji} <b>${esc(isEn ? method.nameEn : method.nameBn)} Payment</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👑 ${isEn ? 'Group' : 'গ্রুপ'}: <b>${esc(group.name)}</b>\n` +
    `💰 ${isEn ? 'Amount' : 'পরিমাণ'}: <b>${priceText}</b>\n` +
    `🏷 ${isEn ? 'Account Type' : 'অ্যাকাউন্ট টাইপ'}: <b>${esc(method.typeLabel)}</b>\n\n` +
    `📋 <b>${isBinance ? 'Binance Pay ID' : isEn ? 'Personal Number' : 'পার্সোনাল নাম্বার'}</b> (Tap to copy):\n` +
    `<code>${esc(method.number)}</code>\n\n` +
    `📌 <b>${isEn ? 'Instructions' : 'নির্দেশনা'}:</b>\n` +
    `${instr}\n\n` +
    `📎 <b>${isEn ? 'Required to submit' : 'যা যা দিতে হবে'}:</b>\n` +
    `• ${isEn ? 'Payment Screenshot (Photo)' : 'পেমেন্টের স্ক্রিনশট (ছবি)'}\n` +
    `• ${isEn ? 'Transaction ID (TrxID)' : 'Transaction ID (TrxID)'}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    (isEn
      ? '👇 After sending payment, tap <b>I Have Paid</b> below:'
      : '👇 টাকা পাঠানোর পর নিচের <b>টাকা পাঠিয়েছি</b> বাটনে ক্লিক করুন:');

  const kb = {
    inline_keyboard: [
      [{ text: isEn ? '✅ I Have Paid' : '✅ টাকা পাঠিয়েছি', callback_data: `paid:${group.id}:${method.id}` }],
      [{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: `grp:${group.id}` }],
    ],
  };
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
          const curr = o.currency === 'USDT' ? `$${o.amount} USDT` : `${o.amount} BDT`;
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
        .map((o, idx) => `${idx + 1}. <b>${esc(o.groupName)}</b> (#${o.id})\n   🕒 ${fmtDate(o.approvedAt || o.createdAt)}`)
        .join('\n\n');
    for (const o of approved.slice(0, 6)) {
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
function adminHomeKeyboard() {
  const pendingCount = DB.orders.filter((o) => o.status === 'pending').length;
  return {
    inline_keyboard: [
      [
        { text: '📊 রিপোর্ট', callback_data: 'adm_stats' },
        { text: `⏳ পেন্ডিং (${pendingCount})`, callback_data: 'adm_pending' },
      ],
      [
        { text: '👑 গ্রুপ ম্যানেজ', callback_data: 'adm_groups' },
        { text: '💳 পেমেন্ট সেটিংস', callback_data: 'adm_payments' },
      ],
      [
        { text: '🎨 ওয়েলকাম ও টেক্সট', callback_data: 'adm_texts' },
        { text: '🔗 লিংক ও রেফারেল', callback_data: 'adm_links' },
      ],
      [
        { text: '📢 ব্রডকাস্ট', callback_data: 'adm_broadcast' },
        { text: '👤 ইউজার ম্যানেজ', callback_data: 'adm_users' },
      ],
      [{ text: '💾 ব্যাকআপ ও রিস্টোর', callback_data: 'adm_backup' }],
      [{ text: '⬅️ মেইন মেনুতে ফিরুন', callback_data: 'home' }],
    ],
  };
}

async function showAdminHome(chatId, userId, messageId) {
  if (!isAdmin(userId)) return;
  userStates.delete(String(userId));
  const pending = DB.orders.filter((o) => o.status === 'pending').length;
  const users = Object.keys(DB.users).length;
  const text =
    `🛡️ <b>এডমিন কন্ট্রোল প্যানেল</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👥 মোট ইউজার: <b>${users}</b>\n` +
    `👑 সক্রিয় গ্রুপ: <b>${DB.groups.filter((g) => g.active !== false).length}</b>\n` +
    `⏳ পেন্ডিং পেমেন্ট: <b>${pending}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👇 এখান থেকে বটের সবকিছু কাস্টমাইজ করুন:`;
  return sendOrEdit(chatId, messageId, text, adminHomeKeyboard());
}

async function showAdminStats(chatId, userId, messageId) {
  if (!isAdmin(userId)) return;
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
  if (!isAdmin(userId)) return;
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
  const curr = order.currency === 'USDT' ? `$${order.amount} USDT` : `${order.amount} BDT`;
  const caption =
    `🔔 <b>নতুন পেমেন্ট রিভিউ (#${order.id})</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `👤 ইউজার: <b>${esc(order.userName)}</b>\n` +
    `🔗 ইউজারনেম: ${order.username ? `@${esc(order.username)}` : '—'}\n` +
    `🆔 User ID: <code>${esc(order.userId)}</code>\n` +
    `👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n` +
    `💳 মাধ্যম: <b>${esc(order.methodName)}</b>\n` +
    `💰 পরিমাণ: <b>${curr}</b>\n` +
    `🧾 TrxID: <code>${esc(order.trxId)}</code>\n` +
    `📌 স্ট্যাটাস: <b>${order.status.toUpperCase()}</b>\n` +
    `🕒 সময়: ${fmtDate(order.createdAt)}`;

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
  if (!isAdmin(userId)) return;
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
  if (!isAdmin(userId)) return;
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
  if (!isAdmin(userId)) return;
  userStates.delete(String(userId));
  const rows = Object.values(DB.paymentMethods).map((m) => [
    {
      text: `${m.enabled ? '🟢' : '⚪'} ${m.emoji} ${m.nameBn} (${m.number})`,
      callback_data: `adm_p:${m.id}`,
    },
  ]);
  rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm' }]);
  return sendOrEdit(
    chatId,
    messageId,
    '💳 <b>পেমেন্ট মেথড সেটিংস</b>\n━━━━━━━━━━━━━━━━━━━━\nনাম্বার বা নির্দেশনা পরিবর্তন করতে সিলেক্ট করুন:',
    { inline_keyboard: rows }
  );
}

async function showAdminPaymentEdit(chatId, userId, methodId, messageId) {
  if (!isAdmin(userId)) return;
  const m = DB.paymentMethods[methodId];
  if (!m) return showAdminPayments(chatId, userId, messageId);
  const text =
    `${m.emoji} <b>${esc(m.nameBn)} (${esc(m.nameEn)})</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `📌 স্ট্যাটাস: <b>${m.enabled ? '🟢 চালু' : '⚪ বন্ধ'}</b>\n` +
    `📋 নাম্বার / Pay ID: <code>${esc(m.number)}</code>\n` +
    `📝 নির্দেশনা:\n${m.instructionsBn}`;
  const kb = {
    inline_keyboard: [
      [
        { text: '✏️ নাম্বার / ID', callback_data: `adm_pn:${m.id}` },
        { text: '📝 নির্দেশনা', callback_data: `adm_pi:${m.id}` },
      ],
      [{ text: m.enabled ? '⏸ বন্ধ করুন' : '▶️ চালু করুন', callback_data: `adm_ptog:${m.id}` }],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm_payments' }],
    ],
  };
  return sendOrEdit(chatId, messageId, text, kb);
}

async function showAdminTexts(chatId, userId, messageId) {
  if (!isAdmin(userId)) return;
  userStates.delete(String(userId));
  const text =
    '🎨 <b>ওয়েলকাম মেসেজ ও টেক্সট কাস্টমাইজ</b>\n' +
    '━━━━━━━━━━━━━━━━━━━━\n' +
    'ভ্যারিয়েবল সাপোর্ট: <code>{name}</code>, <code>{id}</code>, <code>{username}</code>, <code>{referrals}</code>, <code>{balance}</code>\n' +
    `ব্যানার ছবি: <b>${DB.settings.welcomeBanner ? '✅ সেট করা আছে' : 'নেই'}</b>`;
  const kb = {
    inline_keyboard: [
      [
        { text: '🇧🇩 ওয়েলকাম (বাংলা)', callback_data: 'adm_t:wbn' },
        { text: '🇬🇧 Welcome (EN)', callback_data: 'adm_t:wen' },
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
  if (!isAdmin(userId)) return;
  userStates.delete(String(userId));
  const s = DB.settings;
  const rGrp = DB.groups.find((g) => g.id === s.referralRewardGroupId);
  const text =
    '🔗 <b>লিংক ও রেফারেল সেটিংস</b>\n' +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `⭐ রিভিউ লিংক: <code>${esc(s.reviewLink || '—')}</code>\n` +
    `👀 ডেমো গ্রুপ লিংক: <code>${esc(s.demoLink || '—')}</code>\n` +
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
    for (const admId of ADMIN_IDS) {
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
    return showPaymentMethods(chatId, userId, data.slice(4), msgId);
  }
  if (data.startsWith('pay:')) {
    const [, gid, mid] = data.split(':');
    return showPaymentDetails(chatId, userId, gid, mid, msgId);
  }
  if (data.startsWith('paid:')) {
    const [, gid, mid] = data.split(':');
    const group = DB.groups.find((g) => g.id === gid);
    const method = DB.paymentMethods[mid];
    if (!group || !method) return showGroupList(chatId, userId, msgId);
    userStates.set(userId, { step: 'await_proof', data: { groupId: gid, methodId: mid } });
    const isEn = getLang(userId) === 'en';
    const text =
      `📤 <b>${isEn ? 'Submit Payment Proof' : 'পেমেন্ট প্রমাণ জমা দিন'}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━\n` +
      `👑 ${esc(group.name)} · ${method.emoji} ${esc(isEn ? method.nameEn : method.nameBn)}\n\n` +
      (isEn
        ? '1️⃣ First, send your <b>Payment Screenshot (Photo)</b>.\n<i>(Or send photo with TrxID as the caption!)</i>'
        : '১️⃣ প্রথমে আপনার পেমেন্টের <b>স্ক্রিনশট (ছবি)</b> পাঠান।\n<i>(চাইলে ছবির ক্যাপশনেই TrxID লিখে একসাথে পাঠাতে পারেন!)</i>');
    return sendOrEdit(chatId, msgId, text, {
      inline_keyboard: [[{ text: isEn ? '⬅️ Back / Cancel' : '⬅️ ব্যাক / বাতিল', callback_data: `pay:${gid}:${mid}` }]],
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
  if (data === 'adm_stats') return showAdminStats(chatId, userId, msgId);
  if (data === 'adm_pending') return showAdminPending(chatId, userId, msgId);
  if (data === 'adm_groups') return showAdminGroups(chatId, userId, msgId);
  if (data === 'adm_payments') return showAdminPayments(chatId, userId, msgId);
  if (data === 'adm_texts') return showAdminTexts(chatId, userId, msgId);
  if (data === 'adm_links') return showAdminLinks(chatId, userId, msgId);

  if (data.startsWith('adm_ord:')) {
    const order = DB.orders.find((o) => String(o.id) === data.slice(8));
    if (!order) return showAdminPending(chatId, userId, msgId);
    return sendOrderReviewCard(chatId, order);
  }

  if (data.startsWith('adm_ok:')) {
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

    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `✅ অর্ডার <b>#${order.id}</b> সফলভাবে অ্যাপ্রুভ করা হয়েছে এবং ইউজারকে লিংক পাঠানো হয়েছে!`,
      parse_mode: 'HTML',
    });
  }

  if (data.startsWith('adm_no:')) {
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
    const orderId = data.slice(11);
    userStates.delete(userId);
    return finalizeReject(chatId, orderId, 'পেমেন্ট তথ্য / TrxID যাচাই করা যায়নি।');
  }

  if (data.startsWith('adm_msg:')) {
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

  if (data === 'adm_gadd') {
    userStates.set(userId, { step: 'adm_add_group', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      '➕ <b>নতুন গ্রুপ যোগ করুন</b>\n━━━━━━━━━━━━━━━━━━━━\nনিচের ফরম্যাটে পাঠান (প্রতিটি লাইনে একটি করে):\n\n' +
        '<code>গ্রুপের নাম\nBDT দাম\nUSDT দাম\nইনভাইট লিংক\nগ্রুপ বিবরণ</code>\n\n' +
        'উদাহরণ:\n<code>💎 VIP Gold Club\n350\n3.5\nhttps://t.me/+xxxx\nপ্রতিদিন নতুন এক্সক্লুসিভ ভিডিও</code>',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_groups' }]] }
    );
  }

  if (data.startsWith('adm_g:')) return showAdminGroupEdit(chatId, userId, data.slice(6), msgId);
  if (data.startsWith('adm_gtog:')) {
    const g = DB.groups.find((x) => x.id === data.slice(9));
    if (g) { g.active = g.active === false; scheduleSave(); }
    return showAdminGroupEdit(chatId, userId, data.slice(9), msgId);
  }
  if (data.startsWith('adm_gdel:')) {
    DB.groups = DB.groups.filter((x) => x.id !== data.slice(9));
    scheduleSave();
    return showAdminGroups(chatId, userId, msgId);
  }
  if (data.startsWith('adm_ge:')) {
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

  if (data.startsWith('adm_p:')) return showAdminPaymentEdit(chatId, userId, data.slice(6), msgId);
  if (data.startsWith('adm_ptog:')) {
    const m = DB.paymentMethods[data.slice(9)];
    if (m) { m.enabled = !m.enabled; scheduleSave(); }
    return showAdminPaymentEdit(chatId, userId, data.slice(9), msgId);
  }
  if (data.startsWith('adm_pn:')) {
    const mid = data.slice(7);
    userStates.set(userId, { step: 'adm_pay_num', data: { methodId: mid } });
    return sendOrEdit(chatId, msgId, `✏️ <b>${mid.toUpperCase()}</b>-এর নতুন পার্সোনাল নাম্বার / Pay ID লিখুন:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_p:${mid}` }]],
    });
  }
  if (data.startsWith('adm_pi:')) {
    const mid = data.slice(7);
    userStates.set(userId, { step: 'adm_pay_instr', data: { methodId: mid } });
    return sendOrEdit(chatId, msgId, `📝 <b>${mid.toUpperCase()}</b>-এর নতুন পেমেন্ট নির্দেশনা লিখুন:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: `adm_p:${mid}` }]],
    });
  }

  if (data.startsWith('adm_t:')) {
    const field = data.slice(6);
    userStates.set(userId, { step: 'adm_edit_text', data: { field } });
    const labels = {
      wbn: 'নতুন বাংলা ওয়েলকাম মেসেজ পাঠান',
      wen: 'Send new English welcome message',
      wimg: 'ওয়েলকাম ব্যানার ছবি (Photo বা URL) পাঠান (মুছতে clear লিখুন)',
      hbn: 'নতুন "কীভাবে কিনব?" গাইড (বাংলা) পাঠান',
      hen: 'Send new "How to Buy" guide (English)',
      turl: 'টিউটোরিয়াল ভিডিও লিংক (https://...) পাঠান (মুছতে clear লিখুন)',
    };
    return sendOrEdit(chatId, msgId, `✏️ <b>${labels[field] || field}</b>:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_texts' }]],
    });
  }

  if (data.startsWith('adm_l:')) {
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
    if (field === 'rgrp') {
      const rows = DB.groups.map((g) => [{ text: g.name, callback_data: `adm_rgsel:${g.id}` }]);
      rows.push([{ text: '⬅️ ব্যাক', callback_data: 'adm_links' }]);
      return sendOrEdit(chatId, msgId, '👑 রেফারেল ফ্রি রিওয়ার্ড গ্রুপ সিলেক্ট করুন:', { inline_keyboard: rows });
    }
    userStates.set(userId, { step: 'adm_edit_link', data: { field } });
    const labels = {
      review: 'কাস্টমার রিভিউ চ্যানেল/পোস্ট লিংক লিখুন',
      demo: 'ডেমো গ্রুপ লিংক লিখুন',
      fjoin: 'Force-Join চ্যানেল ইউজারনেম লিখুন (যেমন @mychannel)',
      rtarget: 'কতজন রেফার করলে ফ্রি গ্রুপ পাবে? (শুধু সংখ্যা)',
    };
    return sendOrEdit(chatId, msgId, `✏️ <b>${labels[field] || field}</b>:`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_links' }]],
    });
  }
  if (data.startsWith('adm_rgsel:')) {
    DB.settings.referralRewardGroupId = data.slice(10);
    scheduleSave();
    return showAdminLinks(chatId, userId, msgId);
  }

  if (data === 'adm_broadcast') {
    userStates.set(userId, { step: 'adm_broadcast', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      '📢 <b>সব ইউজারকে ব্রডকাস্ট পাঠান</b>\n━━━━━━━━━━━━━━━━━━━━\nআপনার মেসেজ বা ছবি (ক্যাপশনসহ) পাঠান:',
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]] }
    );
  }

  if (data === 'adm_users') {
    userStates.set(userId, { step: 'adm_user_lookup', data: {} });
    return sendOrEdit(
      chatId,
      msgId,
      `👤 <b>ইউজার ম্যানেজমেন্ট</b>\nমোট ইউজার: <b>${Object.keys(DB.users).length}</b>\n\nখুঁজতে ইউজারের numeric <b>User ID</b> লিখুন:`,
      { inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]] }
    );
  }
  if (data.startsWith('adm_u_add:')) {
    const target = DB.users[data.slice(10)];
    if (target) { target.refBalance = (target.refBalance || 0) + 1; target.referrals = (target.referrals || 0) + 1; scheduleSave(); }
    return showAdminUserCard(chatId, data.slice(10), msgId);
  }
  if (data.startsWith('adm_u_sub:')) {
    const target = DB.users[data.slice(10)];
    if (target) { target.refBalance = Math.max(0, (target.refBalance || 0) - 1); scheduleSave(); }
    return showAdminUserCard(chatId, data.slice(10), msgId);
  }
  if (data.startsWith('adm_u_ban:')) {
    const target = DB.users[data.slice(10)];
    if (target && !isAdmin(target.id)) { target.banned = !target.banned; scheduleSave(); }
    return showAdminUserCard(chatId, data.slice(10), msgId);
  }
  if (data.startsWith('adm_u_msg:')) {
    const tid = data.slice(10);
    userStates.set(userId, { step: 'adm_msg_user', data: { targetUserId: tid } });
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `💬 ইউজার <code>${tid}</code>-কে মেসেজ লিখুন:`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ বাতিল', callback_data: 'adm' }]] },
    });
  }

  if (data === 'adm_backup') {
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
    userStates.set(userId, { step: 'adm_import_backup', data: {} });
    return sendOrEdit(chatId, msgId, '📥 আগে সেভ করা <b>bot-db-backup.json</b> ফাইলটি এখন আপলোড করুন:', {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm_backup' }]],
    });
  }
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

async function showAdminUserCard(chatId, targetId, messageId) {
  const u = DB.users[String(targetId)];
  if (!u) {
    return sendOrEdit(chatId, messageId, `❌ ID <code>${esc(targetId)}</code> পাওয়া যায়নি।`, {
      inline_keyboard: [[{ text: '⬅️ ব্যাক', callback_data: 'adm' }]],
    });
  }
  const text =
    `👤 <b>${esc(u.name)}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `🆔 ID: <code>${u.id}</code>\n` +
    `🔗 Username: ${u.username ? `@${esc(u.username)}` : '—'}\n` +
    `🎁 রেফারেল: <b>${u.referrals || 0}</b> · ব্যালেন্স: <b>${u.refBalance || 0}</b>\n` +
    `📌 স্ট্যাটাস: <b>${u.banned ? '🚫 ব্যানড' : '🟢 সক্রিয়'}</b>`;
  return sendOrEdit(chatId, messageId, text, {
    inline_keyboard: [
      [
        { text: '➕ +1 রেফারেল', callback_data: `adm_u_add:${u.id}` },
        { text: '➖ -1 রেফারেল', callback_data: `adm_u_sub:${u.id}` },
      ],
      [
        { text: '💬 মেসেজ দিন', callback_data: `adm_u_msg:${u.id}` },
        { text: u.banned ? '✅ আনব্যান' : '🚫 ব্যান', callback_data: `adm_u_ban:${u.id}` },
      ],
      [{ text: '⬅️ ব্যাক', callback_data: 'adm' }],
    ],
  });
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

  const trxId = String(trxIdRaw || '').trim().toUpperCase().replace(/\s+/g, '');
  const isEn = user.lang === 'en';
  if (trxId.length < 4 || trxId.length > 64) {
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: isEn
        ? '⚠️ Please send a valid Transaction ID (TrxID).'
        : '⚠️ অনুগ্রহ করে একটি সঠিক Transaction ID (TrxID) লিখুন।',
      reply_markup: {
        inline_keyboard: [[{ text: isEn ? '⬅️ Cancel' : '⬅️ বাতিল', callback_data: `pay:${groupId}:${methodId}` }]],
      },
    });
  }

  // Duplicate TrxID protection
  const duplicate = DB.orders.find(
    (o) => (o.status === 'pending' || o.status === 'approved') && o.trxId.toUpperCase() === trxId
  );
  if (duplicate) {
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: isEn
        ? '⚠️ This TrxID has already been submitted! Please check and send a valid unique TrxID.'
        : '⚠️ এই TrxID টি আগে থেকেই ব্যবহৃত হয়েছে! অনুগ্রহ করে সঠিক TrxID দিন।',
      reply_markup: {
        inline_keyboard: [[{ text: isEn ? '⬅️ Back' : '⬅️ ব্যাক', callback_data: `pay:${groupId}:${methodId}` }]],
      },
    });
  }

  const isBinance = method.currency === 'USDT';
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
    currency: isBinance ? 'USDT' : 'BDT',
    trxId,
    screenshotFileId: screenshotFileId || '',
    status: 'pending',
    deliveredLink: '',
    rejectReason: '',
    createdAt: Date.now(),
    approvedAt: null,
  };
  DB.orders.push(order);
  scheduleSave();
  userStates.delete(user.id);

  // Notify user
  await tgCall('sendMessage', {
    chat_id: chatId,
    text: isEn
      ? `✅ <b>Payment Submitted! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 Group: <b>${esc(order.groupName)}</b>\n🧾 TrxID: <code>${esc(order.trxId)}</code>\n⏳ Your payment is under review. You will get the invite link right after approval!`
      : `✅ <b>পেমেন্ট সফলভাবে জমা হয়েছে! (#${order.id})</b>\n━━━━━━━━━━━━━━━━━━━━\n👑 গ্রুপ: <b>${esc(order.groupName)}</b>\n🧾 TrxID: <code>${esc(order.trxId)}</code>\n⏳ আপনার পেমেন্ট এডমিন রিভিউয়ের জন্য পাঠানো হয়েছে। যাচাই সম্পন্ন হলেই গ্রুপের ইনভাইট লিংক পেয়ে যাবেন!`,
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

  // Notify all admins
  for (const admId of ADMIN_IDS) {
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

  // Admin direct-reply to a relayed support message
  if (isAdmin(userId) && msg.reply_to_message) {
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
        data: { groupId: st.data.groupId, methodId: st.data.methodId, screenshotFileId: fileId },
      });
      return tgCall('sendMessage', {
        chat_id: chatId,
        text: isEn
          ? '✅ Screenshot received!\n\n2️⃣ Now please type and send your <b>Transaction ID (TrxID)</b>:'
          : '✅ স্ক্রিনশট পাওয়া গেছে!\n\n২️⃣ এখন আপনার পেমেন্টের <b>Transaction ID (TrxID)</b> লিখে পাঠান:',
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isEn ? '⬅️ Back / Cancel' : '⬅️ ব্যাক / বাতিল', callback_data: `pay:${st.data.groupId}:${st.data.methodId}` }]],
        },
      });
    }
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: isEn
        ? '⚠️ Please send the payment <b>screenshot as a photo</b> first.'
        : '⚠️ অনুগ্রহ করে প্রথমে পেমেন্টের <b>স্ক্রিনশট (ছবি)</b> পাঠান।',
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

    for (const admId of ADMIN_IDS) {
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
          // Keep supportMap compact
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

  /* --- ADMIN FSM STEPS --- */
  if (!isAdmin(userId)) return;

  if (st.step === 'adm_reject_reason') {
    userStates.delete(userId);
    return finalizeReject(chatId, st.data.orderId, text || 'পেমেন্ট তথ্য যাচাই করা যায়নি।');
  }

  if (st.step === 'adm_msg_user') {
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

  if (st.step === 'adm_add_group') {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 4) {
      return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ কমপক্ষে ৪ লাইন দিন: নাম, BDT দাম, USDT দাম, ইনভাইট লিংক।' });
    }
    const g = {
      id: 'g' + Date.now().toString(36),
      name: lines[0],
      priceBdt: Number(lines[1]) || 0,
      priceUsd: Number(lines[2]) || 0,
      inviteLink: lines[3],
      chatId: '',
      descBn: lines.slice(4).join('\n') || 'এক্সক্লুসিভ প্রিমিয়াম গ্রুপ অ্যাক্সেস',
      descEn: lines.slice(4).join('\n') || 'Exclusive premium group access',
      active: true,
    };
    DB.groups.push(g);
    scheduleSave();
    userStates.delete(userId);
    return showAdminGroups(chatId, userId, null);
  }

  if (st.step === 'adm_edit_group') {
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
    const m = DB.paymentMethods[st.data.methodId];
    if (m) { m.number = text; scheduleSave(); }
    userStates.delete(userId);
    return showAdminPaymentEdit(chatId, userId, st.data.methodId, null);
  }
  if (st.step === 'adm_pay_instr') {
    const m = DB.paymentMethods[st.data.methodId];
    if (m) { m.instructionsBn = text; m.instructionsEn = text; scheduleSave(); }
    userStates.delete(userId);
    return showAdminPaymentEdit(chatId, userId, st.data.methodId, null);
  }

  if (st.step === 'adm_edit_text') {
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
    const f = st.data.field;
    if (f === 'review' || f === 'demo') {
      const cleanUrl = safeUrl(text);
      if (!cleanUrl) {
        return tgCall('sendMessage', { chat_id: chatId, text: '⚠️ সঠিক https:// বা http:// লিংক দিন।' });
      }
      if (f === 'review') DB.settings.reviewLink = cleanUrl;
      else DB.settings.demoLink = cleanUrl;
    }
    else if (f === 'fjoin') DB.settings.forceJoinChannel = text;
    else if (f === 'rtarget') DB.settings.referralTarget = Math.max(1, Number(text) || 10);
    scheduleSave();
    userStates.delete(userId);
    return showAdminLinks(chatId, userId, null);
  }

  if (st.step === 'adm_broadcast') {
    userStates.delete(userId);
    const ids = Object.keys(DB.users).filter((id) => !DB.users[id].banned);
    let sentOk = 0;
    let failed = 0;
    const photoId = msg.photo && msg.photo.length ? msg.photo[msg.photo.length - 1].file_id : '';
    await tgCall('sendMessage', { chat_id: chatId, text: `📢 ${ids.length} জন ইউজারের কাছে ব্রডকাস্ট শুরু হয়েছে...` });
    for (const id of ids) {
      try {
        if (photoId) {
          await tgCall('sendPhoto', { chat_id: id, photo: photoId, caption: text, parse_mode: 'HTML' });
        } else {
          await tgCall('sendMessage', { chat_id: id, text, parse_mode: 'HTML' });
        }
        sentOk++;
      } catch (_) {
        failed++;
      }
      await new Promise((r) => setTimeout(r, 35)); // gentle rate limit
    }
    return tgCall('sendMessage', {
      chat_id: chatId,
      text: `✅ ব্রডকাস্ট সম্পন্ন!\n• সফল: <b>${sentOk}</b>\n• ব্যর্থ/ব্লকড: <b>${failed}</b>`,
      parse_mode: 'HTML',
    });
  }

  if (st.step === 'adm_user_lookup') {
    userStates.delete(userId);
    return showAdminUserCard(chatId, text.replace(/[^\d]/g, ''), null);
  }

  if (st.step === 'adm_import_backup' && msg.document) {
    if ((msg.document.file_size || 0) > MAX_BACKUP_BYTES) {
      return tgCall('sendMessage', { chat_id: chatId, text: '❌ ব্যাকআপ ফাইল খুব বড় (সর্বোচ্চ ৫ MB)।' });
    }
    try {
      const fileInfo = await tgCall('getFile', { file_id: msg.document.file_id });
      const res = await fetch(`${FILE_BASE}/${fileInfo.file_path}`);
      const parsed = await res.json();
      if (!parsed || typeof parsed !== 'object' || !parsed.settings || !Array.isArray(parsed.groups)) {
        throw new Error('Invalid schema');
      }
      DB.settings = parsed.settings;
      DB.paymentMethods = parsed.paymentMethods || DB.paymentMethods;
      DB.groups = parsed.groups;
      DB.users = parsed.users || {};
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

process.on('SIGINT', () => { persistNow(); process.exit(0); });
process.on('SIGTERM', () => { persistNow(); process.exit(0); });
