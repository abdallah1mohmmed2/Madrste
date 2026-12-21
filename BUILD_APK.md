# دليل بناء تطبيق مدرستي

## المتطلبات
- Node.js 22 أو أحدث متوافق مع المشروع.
- Java JDK 21 لبناء Android.
- Android SDK عند البناء محلياً.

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
نسخة الويب/PWA قابلة للتثبيت من Microsoft Edge بعد نشرها على HTTPS. هذا لا ينتج ملف EXE/MSIX مستقلاً. لم نضف بعد غلاف Windows أصلياً لأن ذلك يتطلب اعتماد تقنية سطح المكتب واختبار تسجيل الدخول والطباعة وتخزين البيانات محلياً داخلها.

## ملاحظات مهمة
- لا يتم إنشاء مشروع Android من جديد في كل خطوة يدوية؛ بعد إنشاء المجلد محلياً احتفظ به في بيئة التطوير وكرر `npx cap sync android` عند تحديث ملفات الويب.
- لا تضع مفاتيح التوقيع أو كلمات المرور أو ملفات keystore داخل Git.
- تسجيل Google عبر `signInWithPopup` يحتاج اختباراً على جهاز Android حقيقي داخل WebView قبل اعتماد التطبيق إنتاجياً؛ نجاح Gradle لا يثبت نجاح OAuth.
