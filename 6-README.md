# شاري عقار — نسخة Firebase (تجريبية)

موقع عقارات بنفس تصميم شاري عقار، بس البيانات على Firebase (Firestore) وتسجيل الدخول بجوجل.

## الملفات
- `index.html` — الموقع للعملاء: تسجيل بجوجل ← فورم البيانات ← الوحدات والخريطة والواتساب.
- `admin.html` — لوحة الإدارة: تسجيل بجوجل بحساب الإدارة + كلمة سر ← إضافة/تعديل الوحدات، والعملاء مع تصدير Excel ومشاركة واتساب.
- `fb-config.js` — إعدادات مشروع Firebase + إيميل الإدارة.
- `fb-data.js` — طبقة البيانات (Firestore + Auth + ضغط الصور).
- `firestore.rules` — قواعد الأمان.
- `about.html` / `terms.html` — صفحات تعريفية.

## التشغيل على Firebase
1. اعمل مشروع Firebase وفعّل Firestore وGoogle sign-in.
2. الصق قيم المشروع في `fb-config.js`.
3. انشر `firestore.rules`.
4. ارفع الملفات على GitHub Pages أو Firebase Hosting.
