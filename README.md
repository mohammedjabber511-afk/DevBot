<p align="center">
  <img src="src/public/logo.png" alt="DevBot logo" width="140" />
</p>

<h1 align="center">DevBot</h1>

<p align="center">
  بوت Discord لإدارة السيرفرات مع لوحة تحكم ويب كاملة، مكتوب بـ <b>Node.js (JavaScript)</b>.
</p>

<p align="center">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-%3E%3D18-3c873a?style=flat-square&logo=node.js&logoColor=white" />
  <img alt="discord.js" src="https://img.shields.io/badge/discord.js-v14-5865F2?style=flat-square&logo=discord&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white" />
  <img alt="Languages" src="https://img.shields.io/badge/languages-EN%20%7C%20AR%20%7C%20DE-e0a43c?style=flat-square" />
</p>

---

## المحتويات

- [نظرة عامة](#نظرة-عامة)
- [الميزات](#الميزات)
- [بنية المشروع](#بنية-المشروع)
- [التشغيل السريع](#التشغيل-السريع)
- [متغيرات البيئة](#متغيرات-البيئة)
- [الأوامر](#الأوامر)
- [لوحة التحكم](#لوحة-التحكم)
- [مسارات API](#مسارات-api)
- [البيانات والتخزين](#البيانات-والتخزين)
- [الأمان](#الأمان)
- [الاختبارات](#الاختبارات)
- [النشر على استضافة Node.js](#النشر-على-استضافة-nodejs)
- [حل المشاكل الشائعة](#حل-المشاكل-الشائعة)

---

## نظرة عامة

**DevBot** يوفّر لبوت Discord كل ما يحتاجه السيرفر في مكان واحد:

- **24 أمر Slash** (عامة وإشراف وتحكم في الـ XP) تعمل أيضاً بأوامر البادئة والاختصارات.
- **لوحة تحكم ويب** حديثة ومتجاوبة، بثلاث لغات: English، العربية (RTL)، Deutsch.
- **أنظمة مجانية بالكامل** لكل سيرفر: Auto Mod، Discord Logs، Tickets، Welcome، Auto Reply، Leveling، وStaff Applications. لا يوجد أي Premium أو VIP.
- **تسجيل دخول بحساب Discord (OAuth2)** مع صفحة هبوط للزوار وإمكانية إضافة البوت لسيرفراتك مباشرة.

> كل الإعدادات محفوظة لكل سيرفر على حدة، وتعمل مباشرة بعد الحفظ بدون إعادة تشغيل البوت.

---

## الميزات

### الأوامر والإشراف
- **24 أمر Slash**: 7 أوامر عامة و17 أمر إشراف.
- **أوامر البادئة والاختصارات**: كل أمر يمكن تشغيله بالبادئة مثل `!ping`، ويمكن إضافة اختصارات (aliases) من اللوحة.
- **نظام صلاحيات مرن لكل أمر**: تعطيل الأمر، قصره على المشرفين، أدوار مسموحة/محظورة، قنوات مسموحة/محظورة.
- **حذف تلقائي** لردود البوت ورسائل الأوامر (لأوامر البادئة).
- **فحص هرمي للرتب** قبل أي إجراء إشرافي (لا يمكن الإشراف على رتبة أعلى أو مساوية).
- **سجل إشراف**: كل عملية (حظر، طرد، كتم، إنذار…) تُخزَّن في قاعدة البيانات وتُرسل إلى قناة سجل عند تعيين `MOD_LOG_CHANNEL_ID`.
- **تخزين التحذيرات** في قاعدة بيانات محلية (`data/mod.db`) مع الحفاظ على توافق كامل مع بيانات النسخ القديمة.
- **مزامنة الأوامر تلقائياً** عند دخول البوت لأي سيرفر، وزر **Sync slash commands** في اللوحة.
- **كتابة حالة البوت** في `data/status.json` لعرضها في اللوحة.
- **رسائل خطأ واضحة** مترجمة بدل أكواد أخطاء Discord الداخلية.

### General
- **Auto Role**: رتبة تُعطى تلقائياً لكل عضو جديد.
- **لغة البوت واللوحة**: English / العربية / Deutsch، وتُطبَّق فوراً على ردود البوت وواجهة اللوحة.

### Auto Mod
- تشغيل وتخصيص فلاتر Discord AutoMod المدمجة: **Bad Words، Spam، Link Filtering (نطاقات مسموحة)، Mention Spam (حد + حماية رايد)، Mass Caps، Discord Invites**.
- لكل فلتر: كلمات ممنوعة/مسموحة، استثناء قنوات ورتب، وإجراءات: حظر الرسالة، قناة تنبيه، Timeout بالدقائق.
- **تجريد تلقائي (Bot Spam Guard)**: حماية إضافية من الرسائل المتكررة عبر Timeout مؤقت، لأن Discord لا يدعم Timeout على قواعد SPAM.
- القواعد تعمل حتى عندما يكون البوت غير متصل (لأنها قواعد Discord أصلية).

### Discord Logs
- **أكثر من 30 حدث** قابل للتسجيل: الأعضاء، الأدوار، الرسائل، القنوات والثريدات، والصوت.
- لكل حدث: مفتاح تشغيل/إيقاف، قناة الوجهة، ولون الـ Embed.

### Tickets
- **فئات تذاكر متعددة** (حتى 25 فئة)، كل فئة لها قناة، قناة سجل، أدوار إدارية، وصف، وأيقونة.
- **لوحة عامة** تُنشر في قناة: أزرار للفئات (حتى 5) أو قائمة اختيار (حتى 25 خياراً).
- **قناة خاصة لكل تذكرة** مع إجراءات: Claim، Close، Delete (بتأكيد)، Add users، Copy، Reminder.
- **صلاحيات منفصلة** للإدارة والمستخدم على كل إجراء.
- **ساعات عمل اختيارية** بمنطقة زمنية، ورسالة توضيحية عندما يكون الفريق خارج الدوام.
- إغلاق التذكرة تلقائياً عند مغادرة صاحبها للسيرفر (اختياري).

### Welcome
- **رسالة ترحيب نصية** تدعم المتغيرات: `{user}`، `{username}`، `{mention}`، `{server}`، `{count}`، `{id}`.
- **صورة ترحيب PNG** تُرسم محلياً (بدون أي خدمة صور خارجية) مع خيار رفع خلفية مخصصة، وإنشاء معاينة من اللوحة.

### Auto Reply
- **قواعد رد تلقائي لكل سيرفر** (حتى 50 قاعدة، و10 مشغّلات لكل قاعدة).
- **أنواع المطابقة**: exact، contains، starts_with، مع تجاهل حالة الأحرف.
- **ردود متعددة**: نص أو Embed أو صورة مرفقة (حتى 5MB)، بنمط ثابت أو عشوائي.
- **خيارات متقدمة**: منشن العضو، Cooldown لكل قاعدة أو لكل مستخدم، تجاهل البوتات والويبهوكس، وتصفية بالقنوات والأدوار.
- متغيرات الرد: `{mention}`، `{user}`، `{username}`، `{server}`، `{channel}`.

### Leveling
- **XP مقابل رسائل الأعضاء** مع Cooldown وحماية من السبام.
- **رتب مكافأة** عند مستويات محددة، ورسالة ترقية قابلة للتخصيص.
- **قنوات وأدوار مستثناة** من احتساب الـ XP.
- أمرا `/rank` و`/leaderboard`، وأوامر الإشراف `/addxp` و`/resetxp`.
- بيانات XP محفوظة في ملف منفصل حتى لا تتأثر بتغيير الإعدادات.

### Staff Applications
- **بانٍ لنماذج التقديم**: أسئلة غير محدودة (5 أسئلة لكل Modal في Discord)، مع خطوات متعددة تلقائياً.
- **لوحة تقديم عامة** برسالة وزر.
- **قناة مراجعة** تُرسل إليها الطلبات مع أزرار القبول والرفض.
- **رتب مكافأة** عند القبول والرفض، ورسالة خاصة (DM) بنتيجة الطلب.
- حالة كل طلب (قيد الانتظار / مقبول / مرفوض) ظاهرة في اللوحة.

### لوحة التحكم وصفحة الهبوط
- **صفحة هبوط للزوار**: تعريف بالميزات، زر **Add DevBot**، زر **Login with Discord**، إحصائيات حية، وزر **Preview the dashboard**.
- **تبويبات لكل نظام**: Overview، General، Auto Mod، General Commands، Moderation، Discord Logs، Tickets، Welcome، Auto Reply، Leveling، Applications.
- **Overview** يعرض حالة البوت، زمن الاستجابة، الإحصائيات، حالة كل الميزات، وآخر التعديلات في الجلسة.
- **تسجيل الدخول بحساب Discord**: يعرض فقط السيرفرات التي تملك فيها صلاحية Administrator أو Manage Server، مع زر لإضافة البوت إلى السيرفرات التي لا يوجد فيها.
- تصميم داكن حديث (Graphite + Amber) متجاوب بالكامل مع الهاتف والتابلت وسطح المكتب.

---

## بنية المشروع

```text
.
├── index.js                         # نقطة الدخول (البوت + اللوحة في عملية واحدة)
├── package.json
├── .env.example
├── src/
│   ├── index.js                     # يشغّل البوت وخادم اللوحة معاً
│   ├── config.js                    # قراءة متغيرات البيئة والمسارات
│   ├── assets/fonts/                # خط Roboto لصور الترحيب
│   ├── bot/
│   │   ├── index.js                 # تسجيل البوت، الأحداث، مزامنة الأوامر، Auto Role
│   │   ├── commands/
│   │   │   ├── general.js           # ping, userinfo, serverinfo, banners, rank, leaderboard
│   │   │   └── moderation.js        # ban, unban, timeout, ..., addxp, resetxp
│   │   ├── prefix.js                # محرك أوامر البادئة والاختصارات
│   │   ├── permissions.js           # فحوصات الرتب والقنوات
│   │   ├── modlog.js                # سجل الإشراف
│   │   ├── helpers.js               # Embeds وأدوات مساعدة
│   │   ├── autoReply.js             # تنفيذ قواعد الرد التلقائي
│   │   ├── spamGuard.js             # Timeout تلقائي للرسائل المتكررة
│   │   ├── discordLogs.js           # إرسال أحداث السيرفر إلى قنوات السجل
│   │   ├── tickets.js               # نظام التذاكر
│   │   ├── welcome.js               # رسائل وصور الترحيب
│   │   ├── leveling.js              # احتساب XP والترقيات
│   │   └── applications.js          # نظام التقديم على الإدارة
│   ├── server/
│   │   ├── app.js                   # تطبيق Express وكل مسارات API
│   │   ├── index.js                 # تشغيل اللوحة وحدها
│   │   ├── oauth.js                 # تسجيل الدخول عبر Discord OAuth2
│   │   └── discordApi.js            # استدعاء Discord API
│   ├── db/database.js               # قاعدة بيانات محلية (sql.js) للتحذيرات والسجل
│   ├── lib/                         # إعدادات الأنظمة، الترجمة، الحماية، الحالة
│   │   ├── autoReplyConfig.js
│   │   ├── automodConfig.js
│   │   ├── logConfig.js
│   │   ├── ticketConfig.js
│   │   ├── welcomeConfig.js
│   │   ├── levelingConfig.js
│   │   ├── applicationConfig.js
│   │   ├── i18n.js
│   │   └── ...
│   └── public/                      # اللوحة (HTML/CSS/JS بدون خطوة بناء)
│       ├── index.html
│       ├── styles.css
│       ├── app.js
│       ├── logo.png
│       └── favicon.png
├── data/                            # بيانات التشغيل (غير مرفوعة إلى Git)
└── tests/run.js                     # اختبارات تلقائية
```

---

## التشغيل السريع

**المتطلبات:** Node.js 18 أو أحدث.

```bash
# 1) تثبيت الحزم
npm install

# 2) إنشاء ملف البيئة
cp .env.example .env
# ضع DISCORD_TOKEN و DISCORD_CLIENT_ID و DISCORD_CLIENT_SECRET و PANEL_API_KEY

# 3) التشغيل (البوت + اللوحة معاً)
npm start
```

- اللوحة تعمل على `http://localhost:9683` (قابل للتغيير عبر `PORT`).
- لتشغيلهما بشكل منفصل:

```bash
npm run bot     # البوت فقط
npm run panel   # اللوحة فقط
```

### إعداد Discord Developer Portal

1. من **Bot**: فعّل `Message Content Intent` و `Server Members Intent`.
   > `Message Content Intent` مطلوب لأوامر البادئة وAuto Reply وLeveling وSpam Guard، لأن Discord لا يرسل نص الرسائل بدونه.
2. من **OAuth2 → General**: انسخ `Client ID` و `Client Secret` وضعهما في `DISCORD_CLIENT_ID` و `DISCORD_CLIENT_SECRET`.
3. من **OAuth2 → Redirects** أضف رابط إعادة التوجيه:
   ```text
   https://<عنوان-اللوحة>/auth/callback
   ```
   مثال: `https://devbot.freesrv.com/auth/callback` (وللتجربة المحلية: `http://localhost:9683/auth/callback`).
4. لخاصية Auto Role: امنح البوت صلاحية `Manage Roles` واجعل رتبته أعلى من الرتبة المختارة.
5. لصلاحيات الإشراف: امنح البوت `Manage Roles`، `Manage Messages`، `Manage Channels`، `Ban Members`، `Kick Members`، `Moderate Members`، و`Manage Server` لقواعد AutoMod. رابط **Add DevBot** في اللوحة يطلب هذه الصلاحيات مع `applications.commands` تلقائياً.

---

## متغيرات البيئة

| المتغير | مطلوب | الوصف |
|---|---|---|
| `DISCORD_TOKEN` | نعم | توكن البوت |
| `DISCORD_CLIENT_ID` | نعم لتسجيل الدخول | Client ID من Discord Developer Portal |
| `DISCORD_CLIENT_SECRET` | نعم لتسجيل الدخول | Client Secret من Discord Developer Portal |
| `PANEL_API_KEY` | نعم (موصى به بقوة) | مفتاح حماية طلبات التعديل في API اللوحة |
| `OAUTH_REDIRECT_URI` | لا | رابط إعادة التوجيه إذا اختلف عن رابط اللوحة العام |
| `DASHBOARD_OWNER_IDS` | لا | معرفات Discord مسموح لها بالتعديل (افتراضياً صاحب تطبيق البوت) |
| `GUILD_ID` | لا | سيرفر لمزامنة الأوامر فيه فوراً |
| `DASHBOARD_URL` | لا | عنوان اللوحة العام |
| `PORT` | لا | منفذ اللوحة (افتراضي `9683`) |
| `HOST` | لا | عنوان الاستماع (افتراضي `0.0.0.0`) |
| `PREFIX` | لا | بادئة أوامر الاختصارات (افتراضي `!`) |
| `MOD_LOG_CHANNEL_ID` | لا | قناة سجل الإشراف |
| `AUTO_DELETE_MS` | لا | مدة حذف ردود البادئة تلقائياً (افتراضي `5000`) |

---

## الأوامر

### عامة (7)

| الأمر | الوصف |
|---|---|
| `/ping` | زمن استجابة البوت |
| `/userinfo [member]` | معلومات عضو |
| `/serverinfo` | معلومات السيرفر |
| `/userbanner [user]` | بانر المستخدم |
| `/serverbanner` | بانر السيرفر |
| `/rank [member]` | مستوى العضو وترتيبه |
| `/leaderboard` | قائمة أعلى الأعضاء في الـ XP |

### الإشراف (17 — للمشرفين افتراضياً)

| الأمر | الوصف |
|---|---|
| `/ban <member> [reason] [delete_days]` | حظر عضو |
| `/unban <user_id> [reason]` | فك حظر |
| `/timeout <member> <minutes> [reason]` | كتم مؤقت (1–40320 دقيقة) |
| `/untimeout <member> [reason]` | إزالة الكتم المؤقت |
| `/kick <member> [reason]` | طرد عضو |
| `/warn <member> [reason]` | إنذار وحفظه |
| `/warn_list <member>` | عرض الإنذارات |
| `/unwarn <warning_id>` | حذف إنذار |
| `/clear <amount>` | حذف 1–100 رسالة |
| `/hide [channel]` / `/show [channel]` | إخفاء/إظهار قناة |
| `/lock [channel]` / `/unlock [channel]` | قفل/فتح الكتابة في قناة |
| `/voice_mute <member> [mute] [reason]` | كتم صوتي |
| `/voice_kick <member> [reason]` | فصل من الصوت |
| `/addxp <member> <amount>` | إضافة XP لعضو |
| `/resetxp <member>` | تصفير XP ومستوى العضو |

> كل أمر يمكن تشغيله أيضاً بالبادئة، مثال: `!ban @member spam`. ويمكن إضافة اختصارات من محرر الأوامر في اللوحة.

---

## لوحة التحكم

- افتح اللوحة واضغط **Login with Discord** لعرض وتعديل إعدادات سيرفراتك.
- بدون تسجيل دخول: اللوحة للعرض فقط. يمكن للزائر إضافة البوت لسيرفر عبر زر **Add DevBot**.
- **Your Discord servers** تعرض السيرفرات التي لديك فيها صلاحية Administrator أو Manage Server، مع شارة توضح السيرفرات التي البوت موجود فيها.
- كل أمر له مفتاح تشغيل/إيقاف وزر تعديل (اختصارات، أدوار، قنوات، حذف تلقائي، قصر على المشرفين)، وزر **Reset to defaults**.
- **Language** في تبويب General يغيّر لغة البوت ولغة اللوحة معاً (العربية تجعل الاتجاه من اليمين لليسار).

---

## مسارات API

كل طلبات التعديل تحتاج جلسة تسجيل دخول صالحة أو ترويسة `X-Panel-Key`.

| المسار | الوصف |
|---|---|
| `GET /api/health` | فحص الصحة |
| `GET /api/status` | حالة البوت واللوحة |
| `GET /api/me` | المستخدم المسجل وسيرفراته |
| `POST /api/discord/sync` | إعادة مزامنة أوامر Slash |
| `GET /auth/login` | بدء تسجيل الدخول بديسكورد |
| `GET /auth/callback` | Redirect URI لتسجيل الدخول |
| `POST /auth/logout` | تسجيل الخروج |
| `GET /api/commands` | كل الأوامر |
| `PUT /api/commands/:name` | تحديث أمر |
| `POST /api/commands/:name/reset` | إعادة أمر للافتراضي |
| `GET /api/discord/guilds` | سيرفرات البوت |
| `GET /api/discord/guilds/:id/roles` | أدوار السيرفر |
| `GET /api/discord/guilds/:id/channels` | قنوات السيرفر |
| `GET /api/guilds/:id/settings` · `PUT` | إعدادات General (Auto Role واللغة) |
| `GET /api/guilds/:id/logs` · `PUT /logs/:type` | إعدادات Discord Logs |
| `GET /api/guilds/:id/leveling` · `PUT` | إعدادات Leveling |
| `GET /api/guilds/:id/leveling/leaderboard` | ترتيب الـ XP |
| `GET /api/guilds/:id/welcome` · `PUT` | إعدادات Welcome |
| `POST /api/guilds/:id/welcome/background` | رفع خلفية ترحيب |
| `POST /api/guilds/:id/welcome/preview` | معاينة صورة الترحيب |
| `GET /api/guilds/:id/tickets` | إعدادات التذاكر |
| `PUT /api/guilds/:id/tickets/settings` | إعدادات التذاكر العامة |
| `POST /api/guilds/:id/tickets/categories` | إضافة فئة تذاكر |
| `PUT /api/guilds/:id/tickets/categories/:categoryId` | تعديل فئة |
| `DELETE /api/guilds/:id/tickets/categories/:categoryId` | حذف فئة |
| `POST /api/guilds/:id/tickets/panel` | نشر لوحة التذاكر |
| `GET /api/guilds/:id/applications` | إعدادات التقديم |
| `PUT /api/guilds/:id/applications/settings` | تعديل إعدادات التقديم |
| `POST /api/guilds/:id/applications/questions` | إضافة سؤال |
| `PUT /api/guilds/:id/applications/questions/:questionId` | تعديل سؤال |
| `DELETE /api/guilds/:id/applications/questions/:questionId` | حذف سؤال |
| `POST /api/guilds/:id/applications/panel` | نشر لوحة التقديم |
| `GET /api/guilds/:id/automod-pending` · `PUT /:key` | إعدادات AutoMod المحلية (استثناءات وSpam Guard) |
| `GET /api/guilds/:id/spam-guard` · `PUT` | إعدادات Spam Guard |
| `GET /api/guilds/:id/auto-reply` | قواعد الرد التلقائي |
| `POST /api/guilds/:id/auto-reply/rules` | إضافة قاعدة |
| `PUT /api/guilds/:id/auto-reply/rules/:ruleId` | تعديل قاعدة |
| `DELETE /api/guilds/:id/auto-reply/rules/:ruleId` | حذف قاعدة |
| `POST /api/guilds/:id/auto-reply/rules/:ruleId/attachment` | رفع صورة للقاعدة |
| `GET /api/discord/guilds/:id/automod` | قراءة قواعد AutoMod في Discord |
| `POST /api/discord/guilds/:id/automod` | إنشاء قاعدة AutoMod |
| `PATCH /api/discord/guilds/:id/automod/:ruleId` | تفعيل/تعطيل قاعدة |
| `DELETE /api/discord/guilds/:id/automod/:ruleId` | حذف قاعدة |

---

## البيانات والتخزين

كل البيانات تُحفظ محلياً داخل مجلد `data/` (غير مرفوع إلى Git):

| الملف | المحتوى |
|---|---|
| `data/mod.db` | التحذيرات وسجل الإشراف (sql.js) |
| `data/status.json` | حالة البوت الحالية |
| `data/guild_settings.json` | Auto Role ولغة كل سيرفر |
| `data/command_config.json` | إعدادات الأوامر |
| `data/log_config.json` | إعدادات Discord Logs |
| `data/automod_config.json` | استثناءات AutoMod وSpam Guard |
| `data/auto_reply_config.json` | قواعد Auto Reply |
| `data/auto_reply_attachments/` | صور الردود التلقائية |
| `data/welcome_config.json` · `data/welcome_backgrounds/` | إعدادات وخلفيات الترحيب |
| `data/leveling_config.json` · `data/levels.json` | إعدادات Leveling وبيانات XP |
| `data/ticket_config.json` | إعدادات التذاكر والتذاكر المفتوحة |
| `data/application_config.json` | إعدادات التقديم والطلبات |

---

## الأمان

- مقارنة `X-Panel-Key` بطريقة آمنة زمنياً (`timingSafeEqual`).
- طلبات القراءة عامة (الحالة، الأوامر، السيرفرات). طلبات التعديل تحتاج جلسة تسجيل دخول بديسكورد أو `PANEL_API_KEY` صحيح، وإلا تُرفض (`401`).
- تحديد معدل الطلبات، وتحديد حجم جسم الطلب (`64kb`)، ورؤوس أمان (CSP، `X-Frame-Options`، `nosniff`).
- التحقق من صحة كل المدخلات قبل الحفظ.
- لا تُحفظ الأسرار في Git: `.env` و`data/` مستثناة.

---

## الاختبارات

```bash
npm test
```

تغطي الاختبارات: دمج الإعدادات، فحص الصلاحيات، ترحيل قاعدة البيانات القديمة، تعريف كل الأوامر، محلل أوامر البادئة، أنظمة Auto Reply وLeveling وWelcome وTickets وApplications، وحماية API ومساراتها.

> الاختبارات لا تتصل بديسكورد. تشغيل البوت فعلياً يحتاج `DISCORD_TOKEN` صالحاً واتصال إنترنت.

---

## النشر على استضافة Node.js

1. اختر **Node.js** وليس Python.
2. عند سؤالك عن **Startup file** اختر `index.js`.
3. أضف في **Environment Variables** داخل لوحة الاستضافة:
   `DISCORD_TOKEN`، `PANEL_API_KEY`، `DISCORD_CLIENT_ID`، `DISCORD_CLIENT_SECRET`، واختيارياً `GUILD_ID`، `MOD_LOG_CHANNEL_ID`، `DASHBOARD_URL`، `PORT`.
   > ملف `.env` غير مرفوع إلى Git، لذلك يجب إدخال المتغيرات من لوحة الاستضافة أو إنشاء `.env` على السيرفر.
4. أضف رابط إعادة التوجيه في Discord Developer Portal: `https://<عنوان-لوحتك>/auth/callback`.
5. شغّل السيرفر؛ سيثبّت الحزم ويشغّل البوت واللوحة معاً. إذا كان `DISCORD_TOKEN` ناقصاً تبقى اللوحة تعمل وتظهر حالة البوت مع سبب الخطأ بدل أن يتوقف السيرفر.

> منفذ اللوحة يجب أن يكون المنفذ العام الذي توفره الاستضافة (عادة `PORT` المعطى). لو كانت الاستضافة تعطي منفذاً محدداً، اضبط `PORT` عليه.

---

## حل المشاكل الشائعة

### أوامر Slash لا تظهر في Discord
1. البوت يجب أن يكون مضافاً للسيرفر بصلاحية `applications.commands` مع `bot`. أعد إضافته من زر **Add DevBot** في اللوحة.
2. اضغط **Sync slash commands** في اللوحة، أو أعد تشغيل البوت (يتزامن تلقائياً عند دخوله لأي سيرفر).
3. بعد المزامنة قد تحتاج إغلاق Discord وفتحه (`Ctrl+R`) لتحديث القائمة.
4. تأكد أن `GUILD_ID` (إن استخدمته) هو معرف السيرفر الصحيح.

### Auto Reply أو أوامر البادئة أو Leveling لا تعمل
- فعّل `Message Content Intent` في Discord Developer Portal ثم أعد تشغيل البوت.

### Auto Role أو الإجراءات الإشرافية تفشل
- تأكد أن رتبة البوت أعلى من الرتبة المستهدفة، وأن البوت يملك الصلاحيات المطلوبة.

---

<p align="center"><sub>DevBot · بُني لسيرفرات Discord</sub></p>
