# Однократная подготовка Android-проекта: Leaflet -> Capacitor -> нативные файлы -> манифест.
# Запуск из корня проекта:  powershell -ExecutionPolicy Bypass -File scripts\setup-android.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

foreach ($t in 'node', 'npm', 'java') {
    if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { throw "Не найден '$t'. См. README, раздел «Что установить»." }
}

Write-Host '[1/5] npm install' -ForegroundColor Cyan
npm install
npm run vendor

if (-not (Test-Path 'android')) {
    Write-Host '[2/5] npx cap add android' -ForegroundColor Cyan
    npx cap add android
} else { Write-Host '[2/5] папка android уже есть' }

Write-Host '[3/5] копирование нативных классов' -ForegroundColor Cyan
$dst = 'android\app\src\main\java\ru\perimeter\meshalert'
New-Item -ItemType Directory -Force $dst | Out-Null
Copy-Item 'android-src\*.java' $dst -Force

Write-Host '[4/5] правка AndroidManifest.xml' -ForegroundColor Cyan
$mf = 'android\app\src\main\AndroidManifest.xml'
$xml = Get-Content $mf -Raw -Encoding UTF8
if ($xml -notmatch 'MeshReceiver') {
    $receiver = @'

        <receiver android:name=".MeshReceiver" android:exported="true">
            <intent-filter>
                <action android:name="com.geeksville.mesh.RECEIVED.TEXT_MESSAGE_APP" />
                <action android:name="com.geeksville.mesh.RECEIVED.PRIVATE_APP" />
                <action android:name="ru.perimeter.meshalert.TEST" />
            </intent-filter>
        </receiver>
    </application>
'@
    $xml = $xml -replace '</application>', $receiver
    if ($xml -notmatch 'POST_NOTIFICATIONS') {
        $xml = $xml -replace '</manifest>', "    <uses-permission android:name=`"android.permission.POST_NOTIFICATIONS`" />`r`n</manifest>"
    }
    Set-Content $mf $xml -Encoding UTF8
    Write-Host '  манифест обновлён'
} else { Write-Host '  манифест уже содержит MeshReceiver' }

Write-Host '[5/5] npx cap sync android' -ForegroundColor Cyan
npx cap sync android
Write-Host 'Готово. Дальше: scripts\build-apk.ps1' -ForegroundColor Green
