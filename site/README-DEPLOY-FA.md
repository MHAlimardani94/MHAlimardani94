# انتشار بازی عملیات شاهد روی GitHub Pages

این پوشه نسخهٔ وب بازی است؛ محتوای آن باید در ریشهٔ مخزن GitHub قرار بگیرد (فایل `index.html` باید در ریشه باشد، نه داخل یک پوشهٔ دیگر).

پس از بارگذاری همهٔ فایل‌ها و پوشه‌ها در شاخهٔ `main`، از مسیر Settings → Pages مطمئن شوید Source روی GitHub Actions باشد. فایل workflow داخل `.github/workflows/pages.yml` انتشار را خودکار انجام می‌دهد.

پس از پایان موفق workflow، آدرس سایت معمولاً به شکل `https://USERNAME.github.io/REPOSITORY/` خواهد بود.
