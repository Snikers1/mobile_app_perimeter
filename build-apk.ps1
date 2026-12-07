# Сборка debug-APK. После правок в www\ или android-src\ просто запустите снова.
# Запуск:  powershell -ExecutionPolicy Bypass -File scripts\build-apk.ps1 [-Install]
param([switch]$Install)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

if (-not (Test-Path 'android')) { throw 'Сначала выполните scripts\setup-android.ps1' }
if (-not $env:ANDROID_HOME -and -not $env:ANDROID_SDK_ROOT) {
    $guess = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    if (Test-Path $guess) { $env:ANDROID_HOME = $guess } else { throw 'Не задан ANDROID_HOME (путь к Android SDK). См. README.' }
}
# Capacitor/Gradle ищут SDK в local.properties
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { $env:ANDROID_SDK_ROOT }
"sdk.dir=$($sdk -replace '\\','/')" | Set-Content 'android\local.properties' -Encoding ASCII

npm run vendor
Copy-Item 'android-src\*.java' 'android\app\src\main\java\ru\perimeter\meshalert' -Force
npx cap sync android

Push-Location android
.\gradlew.bat assembleDebug
Pop-Location

$apk = 'android\app\build\outputs\apk\debug\app-debug.apk'
if (-not (Test-Path $apk)) { throw 'APK не найден, смотрите ошибки Gradle выше' }
New-Item -ItemType Directory -Force 'dist' | Out-Null
Copy-Item $apk 'dist\perimeter-alert.apk' -Force
Write-Host "APK готов: $(Resolve-Path 'dist\perimeter-alert.apk')" -ForegroundColor Green

if ($Install) { adb install -r 'dist\perimeter-alert.apk' }
