<#
.SYNOPSIS
  ساخت «دفتر عدل‌بندی» برای ویندوز: یک فایل exe که بی نصب، بی .NET و بی اینترنت اجرا می‌شود.

.DESCRIPTION
  صفحه‌ها را می‌سازد، آزمون‌ها را اجرا می‌کند، بستهٔ خودبسنده می‌سازد و در artifacts\baleday\<runtime> یک پوشهٔ آمادهٔ کپی روی
  فلش و zip همان را می‌گذارد. artifacts در git نمی‌رود.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\build-baleday.ps1
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\build-baleday.ps1 -Runtime win-arm64
#>
[CmdletBinding()]
param(
    # بستهٔ x64 روی سرفیس‌های ARM هم (با شبیه‌سازی) کار می‌کند؛ arm64 فقط روان‌تر است
    [ValidateSet('win-x64', 'win-arm64')]
    [string]$Runtime = 'win-x64',
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$client = Join-Path $root 'src\RugsManagment.Web\ClientApp'
$web = Join-Path $root 'src\RugsManagment.Web\wwwroot\baleday'
$project = Join-Path $root 'src\BaleDay.Desktop\BaleDay.Desktop.csproj'
$output = Join-Path $root "artifacts\baleday\$Runtime"
$name = 'دفتر عدل‌بندی'

# فقط nuget.org: منبع‌های خصوصیِ تنظیم سراسری ویندوز ممکن است در دسترس نباشند و restore را بشکنند
$nuget = @('-p:RestoreSources=https://api.nuget.org/v3/index.json', '-p:NuGetAudit=false')

function Invoke-Step([string]$Title, [scriptblock]$Action) {
    Write-Host "== $Title" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE -ne 0) { throw "$Title ناموفق بود (کد $LASTEXITCODE)." }
}

Push-Location $client
try {
    if (-not (Test-Path 'node_modules')) { Invoke-Step 'نصب وابستگی‌های فرانت' { npm ci } }
    if (-not $SkipTests) { Invoke-Step 'آزمون‌های صفحه' { npx vitest run src/baleday } }
    Invoke-Step 'ساخت صفحه‌ها' { npm run build:baleday }
}
finally { Pop-Location }
if (-not (Test-Path (Join-Path $web 'index.html'))) { throw "صفحه‌ها در $web ساخته نشد." }

if (-not $SkipTests) {
    Invoke-Step 'آزمون‌های ذخیره و پل' { dotnet test (Join-Path $root 'tests\BaleDay.Desktop.Tests') -c Release --nologo @nuget }
}

if (Test-Path $output) { Remove-Item $output -Recurse -Force }
$package = Join-Path $output $name
$publish = Join-Path $output 'publish'
New-Item -ItemType Directory -Force $package | Out-Null

# بی trimming: WinForms با آن می‌شکند. فشرده‌سازی حجم را حدود نصف می‌کند.
Invoke-Step "بستهٔ $Runtime" {
    dotnet publish $project -c Release -r $Runtime --self-contained true -o $publish --nologo `
        -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true `
        -p:DebugType=none @nuget
}

Move-Item (Join-Path $publish 'BaleDay.exe') (Join-Path $package "$name.exe")
$left = @(Get-ChildItem $publish -Recurse -File | Where-Object { $_.Extension -notin '.pdb', '.xml' })
if ($left.Count) { throw "بیرون از exe فایل مانده و بسته ناقص است: $($left.Name -join ', ')" }
Remove-Item $publish -Recurse -Force
if ($Runtime -eq 'win-x64') {
    $check = Start-Process (Join-Path $package "$name.exe") -ArgumentList '--check' -Wait -PassThru
    if ($check.ExitCode -ne 0) { throw "exe ساخته شد ولی ناقص است (کد $($check.ExitCode)): ۳ یعنی WebView2Loader.dll، ۴ یعنی صفحه‌ها داخلش نیست." }
}
Copy-Item (Join-Path $root 'src\BaleDay.Desktop\guide.fa.txt') (Join-Path $package 'راهنما.txt')

$zip = Join-Path $output "$name.zip"
Compress-Archive -Path $package -DestinationPath $zip

Write-Host ''
Get-ChildItem $output -Recurse -File | ForEach-Object { '{0,8:N1} MB  {1}' -f ($_.Length / 1MB), $_.FullName }
Write-Host "آماده است. پوشهٔ «$name» یا zip آن را روی فلش کپی کنید." -ForegroundColor Green
