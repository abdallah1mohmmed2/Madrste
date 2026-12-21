# بناء نسخة Windows بصيغة EXE

## المسار المعتمد

تمت إضافة غلاف Electron إلى المشروع الحالي بدلاً من إنشاء تطبيق منفصل أو تحويل المشروع إلى PWA/MSIX فقط. يستخدم برنامج Windows نفس واجهة React/Vite ونفس Firebase/Firestore، مع إبقاء نسخة الويب وPWA وAndroid كما هي.

نوع الملف الناتج: **NSIS Setup EXE لنظام Windows x64**. هذا ملف تثبيت عادي، وليس نسخة Portable ولا ملف MSIX.

## ما أُضيف إلى المستودع

- `electron/main.cjs`: نافذة Electron وإدارة تسجيل الدخول.
- `electron/preload.cjs`: جسر محدود وآمن بين الواجهة والعملية الرئيسية.
- تسجيل Google لنسخة Windows عبر متصفح النظام الافتراضي، وليس نافذة تسجيل دخول مضمّنة.
- تدفق OAuth لتطبيق Desktop باستخدام Authorization Code + PKCE، مع state وnonce والتحقق من بيانات ID token قبل تمريره إلى Firebase.
- `npm run build:desktop`: بناء ملفات الواجهة بمسارات نسبية وتعطيل Service Worker في نسخة سطح المكتب فقط.
- `.github/workflows/build-windows-exe.yml`: بناء Windows يدوي عبر GitHub Actions ورفع ملف التثبيت كـ Artifact.
- `scripts/write-desktop-config.mjs`: إدراج معرّف OAuth العام في الحزمة أثناء البناء؛ لا يُضمّن Client Secret.

## إعداد Google OAuth المطلوب قبل أول بناء

يلزم إنشاء OAuth Client منفصل لنسخة سطح المكتب:

1. افتح Google Cloud Console للمشروع المرتبط بتطبيق Firebase الحالي.
2. انتقل إلى APIs & Services ثم Credentials.
3. أنشئ OAuth client ID من النوع **Desktop app**، وليس Web application أو Android.
4. تأكد من تفعيل Google كمزوّد تسجيل دخول في Firebase Authentication.
5. من مستودع GitHub افتح Settings ثم Secrets and variables ثم Actions ثم Variables.
6. أضف Repository variable بالاسم `GOOGLE_DESKTOP_CLIENT_ID`، وضع فيه Client ID الذي ينتهي بـ `.apps.googleusercontent.com`.

معرّف Client ID ليس كلمة مرور ولا Client Secret؛ لا تضع أي Client Secret في التطبيق أو المستودع. لا يحتاج تطبيق Desktop إلى Client Secret.

## تشغيل بناء EXE

بعد حفظ متغير GitHub:

1. افتح تبويب Actions في المستودع.
2. اختر **Build Windows EXE**.
3. اضغط Run workflow على الفرع `fix/android-build-and-ci-2026-12-21`.
4. ينتظر التشغيل نجاح تثبيت الاعتماديات والاختبارات وفحص TypeScript وبناء الواجهة ثم بناء NSIS.
5. نزّل Artifact باسم `madrasati-windows-installer`، وستجد داخله ملف `.exe`.

إذا لم يُضف متغير OAuth أو كان غير صحيح، يتوقف التشغيل مبكراً برسالة واضحة بدلاً من إنتاج EXE يبدو جاهزاً لكنه لا يستطيع تسجيل الدخول.

## تشغيل محلي من Windows

من PowerShell بعد تثبيت Node.js 24:

```powershell
npm install --legacy-peer-deps
$env:GOOGLE_DESKTOP_CLIENT_ID = "YOUR_DESKTOP_CLIENT_ID.apps.googleusercontent.com"
node scripts/write-desktop-config.mjs
npm run desktop:dev
```

ولإنتاج المثبّت محلياً:

```powershell
npm run desktop:build
```

## الأمان وحدود الإصدار الأول

- يفتح تسجيل Google في متصفح Windows الافتراضي ويعود إلى خادم محلي مؤقت على loopback.
- يستخدم OAuth PKCE ولا يحتوي على Client Secret.
- نافذة التطبيق تعمل مع `contextIsolation` و`sandbox` و`nodeIntegration: false`.
- لا يتم حفظ Google ID token في ملف إعدادات التطبيق؛ يُمرّر إلى Firebase لتسجيل الدخول.
- ملفات إعداد OAuth المولّدة وملفات البناء مستثناة من Git.
- يبقى Firestore سحابياً؛ هذا الإصدار لا يحوّل قاعدة البيانات إلى قاعدة محلية مستقلة.
- لم تتم إضافة توقيع رقمي للمثبّت. قد يعرض Windows SmartScreen تحذيراً حتى يتم توقيع التطبيق بشهادة Code Signing مناسبة.
- يجب اختبار تسجيل Google فعلياً على Windows بعد إعداد OAuth؛ نجاح بناء EXE وحده لا يثبت نجاح المصادقة أو الطباعة أو التصدير.

## الحفاظ على المنصات الأخرى

بناء Electron يستخدم `--mode desktop` فقط. لا يغيّر إعدادات بناء الويب الافتراضية أو Android، ولا يغيّر فرع `main`.
