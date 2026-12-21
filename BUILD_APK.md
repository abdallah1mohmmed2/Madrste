# دليل بناء تطبيق مدرستي

## المتطلبات

- **Node.js 24.x** (مطلوب مع Capacitor 9.2.0).
- npm المتوافق مع Node.js 24.
- Java JDK 21 لبناء Android.
- Android SDK عند البناء محلياً.
- Windows 10/11 عند إنتاج حزمة Windows أو اختبارها.

تحقق من الإصدارات قبل البدء:

```bash
node --version
npm --version
java -version
```

يجب أن يبدأ إصدار Node.js بـ `v24.`.

## تثبيت التبعيات والتحقق

استخدم npm في هذا المسار، ولا تخلط بين npm وBun في عملية البناء نفسها:

```bash
npm install --legacy-peer-deps
npm test
npm run lint
npm run build
```

تم تثبيت إصدارات Capacitor الأساسية وAndroid وCLI على الإصدار نفسه داخل `package.json`. كما تم ضبط `esbuild` على إصدار يطابق متطلبات Vite 8؛ لا تستخدم `npm install --no-save` لإضافة Capacitor بعد تثبيت المشروع.

## بناء Android محلياً

إذا لم يكن مجلد `android` موجوداً بعد:

```bash
npx cap add android
```

ثم بعد كل تعديل على واجهة الويب:

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

على Windows استخدم `gradlew.bat assembleDebug` بدلاً من `./gradlew`.

ملف APK التجريبي يظهر في:

`android/app/build/outputs/apk/debug/app-debug.apk`

## البناء عبر GitHub Actions

1. افتح تبويب Actions في المستودع.
2. اختر **Build Android APK**.
3. شغّل workflow يدوياً، أو ادفع التغييرات إلى `main` أو فرع يبدأ بـ `fix/` أو `feature/`.
4. لا يعتبر البناء ناجحاً إلا بعد نجاح الاختبارات وفحص TypeScript وبناء الويب وبناء Android.
5. نزّل `madrasati-android-debug-apk` من Artifacts.

الـ APK الناتج Debug للاختبار، وليس إصداراً نهائياً موقعاً للنشر. يلزم إعداد مفتاح توقيع آمن عبر GitHub Secrets قبل إنشاء Release APK/AAB.

## Windows

التطبيق الحالي PWA، ويمكن تثبيته من Microsoft Edge بعد نشره على HTTPS. التثبيت بهذه الطريقة لا ينتج ملف EXE/MSIX مستقلاً.

لا تُنشأ حزمة Windows أصلية بمجرد تشغيل Vite. قبل اعتماد EXE/MSIX يجب اختيار غلاف سطح مكتب مناسب، وتحديد طريقة آمنة لتسجيل Google، ثم اختبار الطباعة والتنزيلات والملفات والتخزين المحلي. لا تستخدم نافذة WebView مضمّنة لتسجيل Google دون اختبار؛ قد تمنع سياسات OAuth تسجيل الدخول داخل المتصفحات المضمّنة.

التطبيق يعتمد على Firebase/Firestore والمزامنة السحابية؛ لذلك فإن تثبيت EXE/MSIX لا يعني أن التطبيق يعمل دون إنترنت أو أن قاعدة البيانات محلية.

## اختبار Google Login على Android

يستخدم مسار المصادقة الحالي Firebase Auth مع `signInWithPopup`. لا يثبت نجاح بناء APK أن نافذة Google تعمل داخل WebView.

قبل اعتماد التطبيق:
1. ثبّت APK على هاتف Android فعلي، لا على المحاكي فقط.
2. افتح التطبيق وسجّل الخروج إن كان هناك حساب محفوظ.
3. اضغط «المتابعة باستخدام Google» واختر حساباً موثق البريد ومصرحاً له.
4. تحقق من عودة التطبيق بعد المصادقة، وظهور الحساب الصحيح، ثم تحميل مساحة المدرسة ودور المستخدم.
5. كرر الاختبار بحساب غير مدعو/غير معتمد، وتأكد من بقائه في شاشة عدم السماح.
6. اختبر إلغاء نافذة Google، وانقطاع الشبكة، وإعادة فتح التطبيق بعد تسجيل الدخول.
7. إذا لم تعمل النافذة أو لم تعد إلى التطبيق، يلزم اعتماد تدفق OAuth متوافق مع Capacitor/Android قبل النشر.

## مراجعة Firebase والصلاحيات

راجع `FIREBASE_SECURITY_REVIEW.md` قبل نشر قواعد Firestore. لا تنشر قواعد معدلة مباشرة على مشروع الإنتاج دون اختبارات Emulator لحسابات كل دور وظيفي.

## أسرار التوقيع

- لا تضع مفاتيح التوقيع أو كلمات المرور أو ملفات keystore داخل Git.
- خزّن أسرار التوقيع في GitHub Secrets.
- احتفظ بنسخة احتياطية من مفتاح التوقيع خارج المستودع وفي مكان آمن.
