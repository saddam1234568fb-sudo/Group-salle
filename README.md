# 👑 Premium Group Sales Telegram Bot (GitHub + Render)

এই ফোল্ডারটি সম্পূর্ণ **Zero-Dependency Node.js (18+)** টেলিগ্রাম বট—কোনো আলাদা প্যাকেজ বা জটিল ডেটাবেস সেটআপ ছাড়াই সরাসরি **GitHub + Render**-এ ডিপ্লয় করতে পারবেন।

---

## ১. যা যা লাগবে (প্রয়োজনীয় মান)

| Environment Variable | কোথা থেকে পাবেন | আবশ্যিক? |
| :--- | :--- | :--- |
| `BOT_TOKEN` | টেলিগ্রামে `@BotFather` → `/newbot` | ✅ হ্যাঁ |
| `ADMIN_ID` | টেলিগ্রামে `@userinfobot`-এ গিয়ে আপনার Numeric ID (একাধিক হলে কমা দিয়ে লিখুন: `12345,67890`) | ✅ হ্যাঁ |
| `WEBHOOK_SECRET` | যেকোনো র‍্যান্ডম পাসওয়ার্ড/স্ট্রিং (Render Blueprint অটো জেনারেট করে) | ⚪ ঐচ্ছিক |
| `USE_POLLING` | `false` রাখুন (Render-এ Webhook মোড অটো চালু হবে) | ⚪ ঐচ্ছিক |
| `DATA_FILE` | `./data/bot-db.json` (Persistent Disk নিলে `/var/data/bot-db.json`) | ⚪ ঐচ্ছিক |

---

## ২. GitHub-এ আপলোড করার নিয়ম

1. GitHub-এ একটি **Private** বা **Public** নতুন রিপোজিটরি তৈরি করুন।
2. শুধু এই `telegram-bot/` ফোল্ডারের ফাইলগুলো (`bot.js`, `package.json`, `render.yaml`, `.env.example`, `.gitignore`, `README.md`) রিপোজিটরির **root**-এ আপলোড (push) করুন।
3. **কখনোই `.env` বা আসল `BOT_TOKEN` GitHub-এ আপলোড করবেন না!**

---

## ৩. Render-এ ডিপ্লয় করার নিয়ম

1. [render.com](https://render.com)-এ লগইন করে **New → Web Service** সিলেক্ট করুন।
2. আপনার GitHub রিপোজিটরিটি কানেক্ট করুন।
3. নিচের সেটিংস দিন:
   - **Runtime:** `Node`
   - **Build Command:** `echo "Ready"`
   - **Start Command:** `node bot.js`
   - **Plan:** `Free` (অথবা ডেটা স্থায়ী রাখতে Starter + Persistent Disk)
4. **Environment Variables** সেকশনে যোগ করুন:
   - `BOT_TOKEN` = *(আপনার BotFather টোকেন)*
   - `ADMIN_ID` = *(আপনার টেলিগ্রাম Numeric ID)*
5. **Create Web Service** বাটনে ক্লিক করুন।
6. ডিপ্লয় শেষ হলে টেলিগ্রামে গিয়ে আপনার বটে `/start` এবং `/admin` দিয়ে সবকিছু সেট করে নিন!

---

## ৪. গুরুত্বপূর্ণ টিপস

- **One-Time Invite Link:** এডমিন প্যানেলে প্রতিটি গ্রুপের `Chat ID` (`-100...`) সেট করুন এবং বটকে সেই প্রাইভেট গ্রুপের **Admin (Invite Users permission সহ)** বানিয়ে রাখুন। তাহলে পেমেন্ট অ্যাপ্রুভ হলেই ইউজার ১ বার ব্যবহারযোগ্য সিক্রেট লিংক পাবে।
- **ব্যাকআপ রাখা:** Render Free প্ল্যানে রিস্টার্ট বা রি-ডিপ্লয় হলে লোকাল ফাইল মুছে যেতে পারে। তাই `/admin → 💾 ব্যাকআপ ও রিস্টোর` থেকে মাঝে মাঝে ব্যাকআপ ডাউনলোড করে রাখুন এবং রি-ডিপ্লয়ের পর রিস্টোর করুন।
