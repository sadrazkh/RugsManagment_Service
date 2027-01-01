# ═══════════════════════════════════════════════════════════════════
# Dockerfile چندمرحله‌ای برای CapRover
#   ۱) build جزیره‌های Vue و «دفتر عدل‌بندی» با Node → wwwroot/dist و wwwroot/baleday
#   ۲) publish اپ ASP.NET و جای‌گذاری این دو پوشه در خروجی
#   ۳) ایمیج runtime سبک که روی پورت 80 گوش می‌دهد (CapRover SSL را مدیریت می‌کند)
# ═══════════════════════════════════════════════════════════════════

# ---------- مرحلهٔ ۱: فرانت ----------
FROM node:22-alpine AS frontend
WORKDIR /build/ClientApp
COPY src/RugsManagment.Web/ClientApp/package.json src/RugsManagment.Web/ClientApp/package-lock.json ./
RUN npm ci
# کل پروژهٔ وب، نه فقط ClientApp: Tailwind کلاس‌ها را از Views و فایل‌های C# هم جمع می‌کند (‎@source در styles/app.css‎) و بی
# آن‌ها CSS ناقص ساخته می‌شود؛ «دفتر عدل‌بندی» هم فونت و نمادهایش را از wwwroot برمی‌دارد.
COPY src/RugsManagment.Web/ /build/
RUN npm run build
# خروجی build در /build/wwwroot/dist و /build/wwwroot/baleday قرار می‌گیرد

# ---------- مرحلهٔ ۲: بک‌اند ----------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend
WORKDIR /src
COPY src/ ./src/
RUN dotnet publish src/RugsManagment.Web/RugsManagment.Web.csproj -c Release -o /publish /p:UseAppHost=false
# جزیره‌های build‌شده را داخل wwwroot خروجی publish کپی کن
COPY --from=frontend /build/wwwroot/dist /publish/wwwroot/dist
COPY --from=frontend /build/wwwroot/baleday /publish/wwwroot/baleday

# ---------- مرحلهٔ ۳: runtime ----------
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_ENVIRONMENT=Production
ENV ASPNETCORE_URLS=http://+:80

# مسیرهای ماندگار — باید به volume «/data» اشاره کنند وگرنه با هر دیپلوی پاک می‌شوند.
# اینجا (و نه در appsettings) تنظیم می‌شوند چون مسیر مطلقِ لینوکسی فقط داخل کانتینر معنا دارد؛
# روی ویندوزِ توسعه‌دهنده به C:\data تبدیل می‌شد. در CapRover قابل بازنویسی‌اند.
ENV Storage__ImagePath=/data/uploads
ENV Storage__DataRoot=/data
ENV DataProtection__KeyPath=/data/protection-keys

EXPOSE 80
COPY --from=backend /publish ./
ENTRYPOINT ["dotnet", "RugsManagment.Web.dll"]
