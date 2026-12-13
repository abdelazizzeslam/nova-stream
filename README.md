# NOVA STREAM — مشغل البث الذكي عبر المنصات (BYOP IPTV Player)

مشغل وسائط IPTV احترافي متكامل بنظام **Bring-Your-Own-Playlist (BYOP)** (بدون أي قنوات أو اشتراكات مدمجة)، يدعم **Xtream Codes API** وروابط **M3U / M3U8**، ويعمل بسلاسة على **الشاشات الذكية (Android TV / Google TV / Tizen / WebOS)**، **الهواتف المحمولة**، و**أجهزة الكمبيوتر**.

A production-grade, pure **Bring-Your-Own-Playlist (BYOP)** IPTV Media Player supporting **Xtream Codes API** and **M3U URLs**, built for **Smart TVs (Android TV / Google TV / Tizen / WebOS)**, **Mobile**, and **Desktop**.

---

## المميزات الرئيسية | Key Features
- **بنية بدون أخطاء CORS أو Mixed-Content**: خادم بروكسي Node.js + Express (`/api/xtream`, `/api/epg`, `/api/m3u`, `/api/stream`) مع دعم `Range` وإعادة كتابة قوائم `.m3u8` تلقائياً وتمرير بث `.ts`.
- **تسجيل سريع للتلفاز عبر QR Code (`/api/pair`)**: امسح الكود بهاتفك واكتب بيانات Xtream لإرسالها مباشرة إلى شاشة التلفاز.
- **واجهة عربية (RTL) احترافية**: تصميم Obsidian Dark زجاجي، مع خيار التبديل إلى الإنجليزية (LTR) في الإعدادات.
- **تحكم كامل بريموت التلفاز (D-Pad Spatial Navigation)**: تنقل بالأسهم (`ArrowUp/Down/Left/Right`)، `Enter`، و `Escape/Backspace`.
- **مزامنة فورية لأحدث الإضافات (`أضيف مؤخراً`)**: ترتيب صارم تنازلياً حسب وقت الإضافة (`Number(item.added)`).
- **أداء 60fps للقوائم الضخمة**: قوائم افتراضية (`@tanstack/react-virtual`) + تخزين محلي فوري عبر IndexedDB (`idb-keyval`).
- **الشاشة المتعددة (Multi-Screen 2x / 4x)**، **دليل البرامج (EPG)**، **متابعة المشاهدة**، **الرقابة الأبوية (PIN 4 أرقام)**، **بحث عربي ذكي** (`أ/إ/ا` و `ة/ه`).

---

## 1. التشغيل المحلي وفتح التطبيق على التلفاز والهاتف (نفس شبكة Wi-Fi)
## 1. Run Locally & Open on Smart TV / Phone (Same Home Wi-Fi)

```bash
cd d:\nova-stream
npm install
npm run dev
```

عند تشغيل الخادم:
- سيظهر عنوان الشبكة المحلية في الطرفية مثل:
  `[NOVA STREAM Proxy] LAN URL: http://192.168.1.XX:3001`
- افتح المتصفح على **Smart TV** أو **الهاتف** المتصل بنفس شبكة الـ Wi-Fi على العنوان:
  - في وضع التطوير: `http://<YOUR_LAN_IP>:5173`
  - في وضع الإنتاج (`npm run build && npm start`): `http://<YOUR_LAN_IP>:3001`
- يمكنك تثبيت التطبيق كـ **PWA** بنقرة واحدة من المتصفح، أو استخدام **كود QR** الظاهر في شاشة تسجيل الدخول لإرسال بياناتك من الهاتف للتلفاز فوراً.

---

## 2. النشر الدائم على الإنترنت كـ PWA (Docker / Render / Railway)
## 2. Deploy Online as a Permanent PWA

### أ) عبر Docker / Docker Compose:
```bash
docker compose up -d --build
```
سيعمل التطبيق مع البروكسي والواجهة المبنية على المنفذ `3001`.

### ب) عبر Render أو Railway:
1. ارفع المجلد على GitHub.
2. أنشئ **Web Service** جديد واختر بيئة **Docker** (يوجد ملف `render.yaml` و `Dockerfile` جاهزان).
3. اضبط نقطة الفحص الصحي (Health Check) على `/api/health`.
4. بمجرد النشر، افتح الرابط عبر HTTPS على أي هاتف أو كمبيوتر أو تلفاز وثبّته كـ PWA.

---

## 3. بناء تطبيق Android و Android TV (.apk) في 3 خطوات (Capacitor)
## 3. Build Android & Android TV APK in 3 Steps (Capacitor)

من داخل مجلد `d:\nova-stream\client`:

```bash
# الخطوة 1: بناء واجهة الإنتاج
npm run build

# الخطوة 2: إنشاء ومزامنة مشروع Android (وللإعدادات التلفازية انسخ ملفات client/android-templates/)
npx cap add android && npx cap sync android

# الخطوة 3: فتح Android Studio أو بناء ملف APK مباشرة
npx cap open android
```

> **ملاحظة خاصة بأجهزة Android TV / Google TV / Fire TV**:
> انسخ [AndroidManifest.xml](client/android-templates/AndroidManifest.xml) و [network_security_config.xml](client/android-templates/network_security_config.xml) إلى `client/android/app/src/main/` قبل تصدير الـ APK لتفعيل `LEANBACK_LAUNCHER` ودعم الـ D-Pad والسماح ببث `HTTP` غير المشفّر (`cleartextTraffic`).

---

## 4. الاختبارات والتحقق الآلي | Automated Verification

```bash
# فحص TypeScript في الواجهة والخادم
npm run typecheck

# بناء الإنتاج
npm run build

# اختبارات الوحدة (Vitest)
npm test

# اختبار المتصفح الكامل مع Mock Xtream Server
npm run test:e2e
```
