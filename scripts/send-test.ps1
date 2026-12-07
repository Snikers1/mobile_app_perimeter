# Имитирует broadcast от Meshtastic на подключённом по USB телефоне (или эмуляторе).
# Примеры:
#   scripts\send-test.ps1
#   scripts\send-test.ps1 -Dist 0.6 -Id T-000090
#   scripts\send-test.ps1 -Message "DRONE T-000085 multirotor 20:32:08 Pos 47.37009, 38.93083 alt 307m 128km/h heading S 189* obj 'Mock object' 1.9 km"
param(
    [string]$Message,
    [string]$Id = 'T-000085',
    [double]$Lat = 47.37009,
    [double]$Lon = 38.93083,
    [double]$Dist = 1.9,
    [string]$Action = 'com.geeksville.mesh.RECEIVED.TEXT_MESSAGE_APP'
)
$ErrorActionPreference = 'Stop'
if (-not $Message) {
    $t = (Get-Date).ToString('HH:mm:ss')
    $ci = [Globalization.CultureInfo]::InvariantCulture
    $Message = "DRONE $Id multirotor $t Pos $($Lat.ToString('0.00000',$ci)), $($Lon.ToString('0.00000',$ci)) alt 307m 128km/h heading S 189* obj 'Mock object' $($Dist.ToString('0.0##',$ci)) km"
}
Write-Host "Сообщение: $Message"
# base64 — чтобы не бороться с кавычками в adb shell
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Message))
adb shell am broadcast -a $Action -n ru.perimeter.meshalert/.MeshReceiver --es b64 $b64
