# تحویل تیشاپ به تیم IT

این بسته برای Windows Server x64 و Node.js 22 x64 آماده شده است. فرانت‌اند، بک‌اند و وابستگی‌های اجرایی Node داخل بسته‌اند. خروجی پنج فایل مرجع و پایگاه دادهٔ تأییدشدهٔ SQLite در بخش data-backup قرار دارند. داده‌های این بسته سازمانی‌اند و باید از مسیر داخلی تیم IT منتقل شوند.

## ۱. نصب پایه

- بسته را در یک مسیر برنامه مانند C:\Apps\Teashop باز کنید. نصب Node.js 22 x64 روی سرور و دسترسی حساب سرویس به node.exe لازم است. برای دسترسی وب نیز cloudflared را نصب کنید.
- یک حساب سرویس ویندوز بدون دسترسی Administrator تعریف کنید. دسترسی خواندن و اجرا به مسیر برنامه و دسترسی لازم به پوشهٔ ماندگار داده و پشتیبان بدهید. پوشهٔ secrets را به مدیر سیستم و حساب سرویس محدود کنید.
- از deploy/windows/production.env.example یک فایل جدید در C:\ProgramData\Teashop\secrets\production.env بسازید. دامنه، مسیر ماندگار، رمز Owner و JWT_SECRET را روی همان سرور تنظیم کنید. مقدار واقعی کلید OpenAI فقط در این فایل بماند.
- برای تولید هش bcrypt و JWT_SECRET با ورودی مخفی، از داخل پوشهٔ استخراج‌شده دستور زیر را اجرا کنید. خروجی را در فایل خصوصی وارد کنید و از ذخیره آن در لاگ استقرار یا چت خودداری کنید.

  ```powershell
  .\deploy\windows\New-TeashopSecrets.ps1
  ```

## ۲. بازیابی اولیه و اجرا

این مراحل را قبل از راه‌اندازی سرویس و روی مسیر دادهٔ خالی اجرا کنید. در نصب موجود، ابتدا از وضعیت جاری پشتیبان بگیرید و روی آن بازنویسی نکنید.

```powershell
.\deploy\windows\Restore-InitialData.ps1 -EnvironmentFile 'C:\ProgramData\Teashop\secrets\production.env' -ConfirmServiceStopped
.\deploy\windows\Start-Teashop.ps1 -EnvironmentFile 'C:\ProgramData\Teashop\secrets\production.env'
```

در یک پنجرهٔ دیگر روی همان سرور بررسی کنید.

```powershell
Invoke-RestMethod 'http://127.0.0.1:4100/api/health'
```

خروجی باید status برابر ok و dataReady برابر true داشته باشد. در Task Scheduler برای Start-Teashop.ps1 اجرای هنگام راه‌اندازی، اجرای بدون ورود کاربر و بازیابی پس از خطا را تنظیم کنید. حساب سرویس باید بتواند SQLite را در STORAGE_ROOT بخواند و بنویسد. یک نمونهٔ Node فعال کافی است.

اگر سیاست سازمان اجرای فایل‌های PowerShell را به امضا محدود کرده، اسکریپت‌ها را با گواهی سازمان امضا کنید. اجرای مستقیم برنامه با Node نیز از پوشهٔ استخراج‌شده در دسترس است.

```powershell
node '--env-file=C:\ProgramData\Teashop\secrets\production.env' .\deploy\windows\restore-initial-data.cjs --confirm-service-stopped
node '--env-file=C:\ProgramData\Teashop\secrets\production.env' .\backend\dist\index.js
```

برای اجرای مستقیم در Task Scheduler، مسیر اجرایی Node و مسیر مطلق فایل index.js را در تنظیمات کار قرار دهید. مسیر فایل محیط را نیز به‌صورت مطلق بدهید.

## ۳. دسترسی وب و OpenAI

- دامنهٔ پلتفرم را در Cloudflare Tunnel به http://127.0.0.1:4100 متصل کنید. Host دقیق دامنه را به مبدأ بفرستید و Protect with Access را در کانکتور با Audience همان برنامه فعال کنید. دامنهٔ CORS_ORIGIN و Host تونل باید یکسان باشند. پورت Node روی Loopback می‌ماند.
- در فایل خصوصی سرور AI_ENABLED=true، AI_PROVIDER=openai، AI_MODEL=gpt-6.2-sol و OPENAI_API_KEY را تنظیم کنید و سرویس را راه‌اندازی مجدد کنید.
- با Owner وارد «تست ایجنت و چت بات» شوید. کارت مدل زبانی سبز بودن اتصال را نشان می‌دهد. در حالت «مدل» فروش ریالی را با ذکر منبع بپرسید. برچسب «اجرا: مدل + ابزار محاسبه» اجرای آنلاین و دسترسی ابزار به داده را تأیید می‌کند. پاسخ «موتور قطعی» از ایجنت محلی آمده است.
- اتصال OpenAI و Cloudflare را از همین سرور مقصد امتحان کنید. در صورت خطای منطقهٔ OpenAI، مسیر تحلیل قطعی فعال می‌ماند.

## ۴. به‌روزرسانی و بازیابی

آپلود دستی از «مدیریت داده‌ها» فعال است و رفرش بالای داشبورد از فایل‌های فعال استفاده می‌کند. برای اتوماسیون، صادرکنندهٔ ERP باید بستهٔ پنج‌فایلی را با Publish-DataExport.ps1 تحویل دهد. سپس TSHOP_SYNC_INBOX را به مسیر خروجی تنظیم کنید. زمان پیش‌فرض ۰۸:۰۰ و ۲۰:۰۰ به وقت تهران است. نمونهٔ Cloudflare و تنظیمات تفصیلی در [راهنمای Windows](docs/WINDOWS_DEPLOYMENT.fa.md) آمده‌اند.

نصب اولیه فقط حساب Owner تعریف می‌کند. حساب‌های دیگر را از «مدیریت کاربران و هوش مصنوعی» بسازید. رمز محلی، کلید API، فایل .env اجراشده و دیتابیس کاربران، مکالمات و لاگ‌ها در بسته قرار نگرفته‌اند.

در صورت نیاز به بیلد مجدد از سورس، در frontend و backend با lockfile همان پوشه npm ci --include=dev و npm run build را اجرا کنید. قبل از بیلد فرانت‌اند VITE_API_URL را با مقدار /api تنظیم کنید. برای اجرای همین بسته، نصب npm و بیلد دوباره لازم نیست. نسخهٔ داده و اثر انگشت فایل‌ها در data-backup و PACKAGE-INFO.json ثبت شده‌اند.
