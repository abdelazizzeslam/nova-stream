# دليل النشر المجاني عالي التحمل — NOVA STREAM

يوفّر هذا الدليل طريقتين مجانيتين بالكامل بدون بطاقة ائتمان لتشغيل ونشر **NOVA STREAM** لعدد غير محدود من المستخدمين بأقل استهلاك ممكن للخادم:

1. **نسخة الويب و PWA على Hugging Face Spaces** (مجاناً — Docker + 16GB RAM + وضع تشغيل ذكي `Smart Direct-First` يوفّر 90% من الباندويث).
2. **نسخة تطبيق Android و Android TV (.apk) المستقلة 100%** (بدون خادم وسيط نهائياً — بث واتصال مباشر عبر `CapacitorHttp`، ونشر مجاني عبر **GitHub Releases**).

---

## أولاً: النشر المجاني على Hugging Face Spaces (4 خطوات)

> يوفر Hugging Face Spaces استضافة Docker مجانية بذاكرة **16GB RAM** وبدون بطاقة ائتمان، ويعمل التطبيق على المنفذ الافتراضي `7860` بحساب غير جذري (`USER user`) متوافق مع سياسة الأمان.

### الخطوة 1: إنشاء Space جديد
1. سجّل الدخول إلى [Hugging Face](https://huggingface.co) واضغط **New Space**.
2. اختر اسم المشروع مثلاً `nova-stream`.
3. اختر **Space SDK: Docker** (Blank) ثم اضغط **Create Space**.

### الخطوة 2: إعداد ملف `README.md` الخاص بالـ Space
في أعلى ملف `README.md` داخل مستودع الـ Space على Hugging Face، تأكد من وجود كتلة الـ YAML التالية بالضبط:

```yaml
---
title: NOVA STREAM
emoji: 📺
colorFrom: cyan
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---
```

### الخطوة 3: رفع ملفات المشروع إلى الـ Space
انسخ ملفات `d:\nova-stream` (أو ادفعها عبر `git push`) بحيث يحتوي الـ Space على:
- `Dockerfile`
- `package.json`
- `client/`
- `server/`

> لا حاجة لرفع `node_modules` أو `dist`؛ سيقوم `Dockerfile` ببناء الواجهة والخادم تلقائياً وتشغيلهما على المنفذ `7860`.

### الخطوة 4: التحقق والفتح كـ PWA
- بعد انتهاء البناء، سيعمل التطبيق على رابط مثل `https://<username>-nova-stream.hf.space`.
- يمكنك فحص جاهزية الخادم عبر `/api/health` حيث يرجع:
  `{"ok":true,"status":"ok","uptime":...,"mode":"production"}`.
- افتح الرابط على الهاتف أو الكمبيوتر أو متصفح الشاشة الذكية وثبّته كـ **PWA** بنقرة واحدة!
- بفضل وضع **Smart (مباشر أولاً)** الافتراضي، ستُبث روابط `HTTPS` مباشرة من مزود المستخدم لتوفير 90% من استهلاك الخادم، مع تحوّل صامت للبروكسي عند وجود روابط `HTTP` غير متوافقة.

---

## ثانياً: بناء ونشر تطبيق Android و Android TV (.apk) المستقل 100% على GitHub Releases

> هذه النسخة لا تحتاج إلى أي خادم بروكسي على الإطلاق! تستخدم `CapacitorHttp` المدمج لتجاوز CORS والاتصال مباشرة بسيرفرات Xtream Codes و M3U، مما يعني **تكلفة خادم = 0 دولار** مهما بلغ عدد المستخدمين.

### الخطوة 1: بناء حزمة الواجهة ومزامنة Android
من داخل مجلد `d:\nova-stream\client`:

```bash
npm run build
npx cap add android
npx cap sync android
```

*(إذا كان مجلد `android` موجوداً مسبقاً، يكفي تنفيذ `npm run build && npx cap sync android`).*

### الخطوة 2: تفعيل دعم Android TV (Leanback + D-Pad + HTTP)
انسخ الملفين الجاهزين من `client/android-templates/` إلى مسار مشروع Android:
- انسخ [AndroidManifest.xml](client/android-templates/AndroidManifest.xml) إلى `client/android/app/src/main/AndroidManifest.xml`.
- انسخ [network_security_config.xml](client/android-templates/network_security_config.xml) إلى `client/android/app/src/main/res/xml/network_security_config.xml`.

### الخطوة 3: استخراج ملف APK النهائي
افتح المشروع في Android Studio أو نفّذ عبر Gradle:

```bash
cd android
./gradlew assembleRelease
```

ستجد ملف الـ `.apk` الناتج داخل:
`client/android/app/build/outputs/apk/release/`

### الخطوة 4: النشر المجاني لعدد غير محدود من التنزيلات عبر GitHub Releases
1. أنشئ مستودعاً على GitHub واضغط **Releases → Draft a new release**.
2. أنشئ Tag مثل `v1.0.0` وارفع ملف `nova-stream-tv-mobile.apk`.
3. شارك رابط التحميل المباشر مع المستخدمين ليثبّتوه على هواتف Android وأجهزة Android TV / Google TV / Fire TV مباشرة بدون أي ضغط على خادم الويب.
