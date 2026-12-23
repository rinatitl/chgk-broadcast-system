# Windows PowerShell 5.1; keep this file encoded as UTF-8 with BOM.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$ErrorActionPreference = 'Stop'
trap {
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Ошибка запуска ЧГК') | Out-Null
    exit 1
}
$root = Split-Path $PSScriptRoot -Parent
$settingsPath = Join-Path $root 'cfg\launcher.json'
$script:server = $null
$script:opening = $false
$script:deadline = $null
$script:mutex = New-Object System.Threading.Mutex($false, 'Local\CHGKBroadcastLauncher')
if (-not $script:mutex.WaitOne(0)) {
    [System.Windows.Forms.MessageBox]::Show('Окно запуска ЧГК уже открыто.', 'ЧГК') | Out-Null
    exit
}

function Find-Browser($relative) {
    foreach ($base in @($env:LOCALAPPDATA, ${env:ProgramFiles}, ${env:ProgramFiles(x86)})) {
        if ($base) {
            $candidate = Join-Path $base $relative
            if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
        }
    }
    return ''
}

$form = New-Object System.Windows.Forms.Form
$form.Text = 'ЧГК — запуск рабочего места'
$form.ClientSize = New-Object System.Drawing.Size(700, 521)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
function Label($text, $x, $y, $width = 660) {
    $control = New-Object System.Windows.Forms.Label
    $control.Text = $text
    $control.SetBounds($x, $y, $width, 25)
    $form.Controls.Add($control)
}
function TextBox($y, $value) {
    $control = New-Object System.Windows.Forms.TextBox
    $control.SetBounds(20, $y, 600, 27)
    $control.Text = $value
    $form.Controls.Add($control)
    return $control
}
function Button($text, $x, $y, $width) {
    $control = New-Object System.Windows.Forms.Button
    $control.Text = $text
    $control.SetBounds($x, $y, $width, 34)
    $form.Controls.Add($control)
    return $control
}
Label 'Браузер для дашбордов — Яндекс' 20 15
$yandex = TextBox 43 (Find-Browser 'Yandex\YandexBrowser\Application\browser.exe')
$browseYandex = Button '…' 630 40 45
Label 'Браузер для графики — Google Chrome' 20 81
$chrome = TextBox 109 (Find-Browser 'Google\Chrome\Application\chrome.exe')
$browseChrome = Button '…' 630 106 45
$screens = @([System.Windows.Forms.Screen]::AllScreens)
function ScreenBox($text, $y, $default) {
    Label $text 20 $y 200
    $control = New-Object System.Windows.Forms.ComboBox
    $control.DropDownStyle = 'DropDownList'
    $control.SetBounds(230, $y, 445, 28)
    foreach ($screen in $screens) {
        $b = $screen.Bounds
        $primary = if ($screen.Primary) { ' — основной' } else { '' }
        [void]$control.Items.Add("$($screen.DeviceName): $($b.Width)×$($b.Height)$primary")
    }
    $control.SelectedIndex = [Math]::Min($default, $screens.Count - 1)
    $form.Controls.Add($control)
    return $control
}
$primaryIndex = 0
for ($i = 0; $i -lt $screens.Count; $i++) { if ($screens[$i].Primary) { $primaryIndex = $i } }
$otherIndex = $primaryIndex
for ($i = 0; $i -lt $screens.Count; $i++) { if (-not $screens[$i].Primary) { $otherIndex = $i; break } }
$dashboardScreen = ScreenBox 'Экран управления' 155 $primaryIndex
$graphicsScreen = ScreenBox 'Экран графики' 195 $otherIndex

$software = New-Object System.Windows.Forms.CheckBox
$software.Text = 'Резервный режим Chrome без аппаратного ускорения (при запуске графики)'
$software.SetBounds(20, 232, 660, 30)
$form.Controls.Add($software)
$start = Button 'Запустить всё' 20 278 155
$only = Button 'Только сервер' 185 278 155
$stop = Button 'Остановить сервер' 350 278 190
$stop.Enabled = $false
$panel = Button 'Открыть управление' 20 325 215
$output = Button 'Открыть графику' 245 325 190
$restart = Button 'Перезапустить графику' 445 325 230
$status = New-Object System.Windows.Forms.Label
$prepare = Button 'Подготовить видео Full HD до запуска сервера' 20 373 655
$status.SetBounds(20, 420, 655, 88)
$status.Text = 'Выберите экраны и нажмите «Запустить всё». Настройки сохранятся автоматически.'
$form.Controls.Add($status)

if (Test-Path -LiteralPath $settingsPath) {
    try {
        $saved = Get-Content -LiteralPath $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $yandex.Text = $saved.yandex
        $chrome.Text = $saved.chrome
        $software.Checked = [bool]$saved.software
        foreach ($pair in @(@($dashboardScreen, $saved.dashboardScreen), @($graphicsScreen, $saved.graphicsScreen))) {
            for ($i = 0; $i -lt $screens.Count; $i++) {
                if ($screens[$i].DeviceName -eq $pair[1]) { $pair[0].SelectedIndex = $i }
            }
        }
    } catch { $status.Text = 'Не удалось прочитать настройки. Выберите их заново.' }
}
function Browse($target) {
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Filter = 'Программы (*.exe)|*.exe'
    if ($dialog.ShowDialog() -eq 'OK') { $target.Text = $dialog.FileName }
    $dialog.Dispose()
}
$browseYandex.Add_Click({ Browse $yandex })
$browseChrome.Add_Click({ Browse $chrome })

function Open-Browser($exe, $url, $screen, $profile, $fullscreen) {
    $bounds = $screen.Bounds
    $profilePath = Join-Path $root "cfg\browser-$profile"
    # Separate profiles make browser window placement independent of existing windows.
    $arguments = @("--user-data-dir=`"$profilePath`"", '--no-first-run', '--no-default-browser-check',
        "--window-position=$($bounds.X),$($bounds.Y)", "--window-size=$($bounds.Width),$($bounds.Height)")

    $arguments += "--app=`"$url`""
    if ($fullscreen) {
        $arguments += @('--kiosk', '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-session-crashed-bubble')
        if ($software.Checked) { $arguments += '--disable-gpu' }
        $script:graphics = Start-Process -FilePath $exe -ArgumentList $arguments -PassThru
    } else {
        Start-Process -FilePath $exe -ArgumentList $arguments
    }
}
function Stop-OwnedServer {
    if ($script:server -and -not $script:server.HasExited) {
        $script:server.Kill()
        $script:server.WaitForExit()
    }
    $script:server = $null
    $stop.Enabled = $false
}
function Set-Busy($busy) {
    foreach ($button in @($start,$only,$panel,$output,$restart,$prepare)) { $button.Enabled = -not $busy }
}
function Test-Ready {
    try {
        $page = Invoke-WebRequest "$script:baseUrl/bundles/chgk-main/graphics/index.html" -UseBasicParsing -TimeoutSec 1
        if ($page.StatusCode -ne 200 -or -not $page.Content.Contains('content="chgk-main"')) { return $false }
        $panelPage = Invoke-WebRequest "$script:baseUrl/dashboard/" -UseBasicParsing -TimeoutSec 1
        return ($panelPage.StatusCode -eq 200 -and $panelPage.Content -match 'nodecg')
    } catch { return $false }
}
function Stop-Graphics {
    if ($script:graphics -and -not $script:graphics.HasExited) {
        [void]$script:graphics.CloseMainWindow()
        if (-not $script:graphics.WaitForExit(1500)) {
            $script:graphics.Kill()
            if (-not $script:graphics.WaitForExit(2000)) { throw 'Не удалось закрыть старое окно графики.' }
        }
    }
    $script:graphics = $null
}
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 600
$timer.Add_Tick({
    try {
        if ($script:encoder) {
            if (!$script:encoder.HasExited) { return }
            $script:encoder.WaitForExit()
            $timer.Stop()
            Set-Busy $false
            $status.Text = if ($script:encoder.ExitCode -eq 0) { 'Видео подготовлены. Можно запускать сервер.' }
                else { 'Часть роликов не подготовлена. Проверьте logs\video-error.log. Для них будут использованы оригиналы.' }
            $script:encoder.Dispose()
            $script:encoder = $null
            return
        }
        if ($script:server -and $script:server.HasExited) {
            Stop-OwnedServer
            throw 'Сервер завершился. Проверьте logs\launcher-server-error.log и logs\launcher-server.log.'
        }
        if (-not $script:opening) { return }
        if (-not (Test-Ready)) {
            if ((Get-Date) -gt $script:deadline) { throw 'ЧГК не отвечает. Проверьте журнал и порт. Возможно, на нём работает КВН.' }
            return
        }
        $script:opening = $false
        Set-Busy $false
        if ($script:mode -in 'all','panel') {
            Open-Browser $yandex.Text "$script:baseUrl/dashboard/" $screens[$dashboardScreen.SelectedIndex] 'dashboard' $false
        }
        if ($script:mode -eq 'restart') { Stop-Graphics }
        if ($script:mode -in 'all','output','restart' -and (!$script:graphics -or $script:graphics.HasExited)) {
            Open-Browser $chrome.Text "$script:baseUrl/bundles/chgk-main/graphics/index.html" $screens[$graphicsScreen.SelectedIndex] 'graphics' $true
        }
        $status.Text = if ($script:server) { 'Сервер ЧГК готов. Оставьте это окно открытым до конца эфира.' }
            else { 'ЧГК уже запущен отдельно. Остановить его можно в исходном окне.' }
    } catch {
        $script:opening = $false
        Set-Busy $false
        $status.Text = $_.Exception.Message
    }
})
function Start-Workspace($mode) {
    try {
        if (($mode -in 'all','panel') -and !$yandex.Text) { $yandex.Text = $chrome.Text }
        if ($mode -in 'all','panel' -and !(Test-Path -LiteralPath $yandex.Text -PathType Leaf)) { throw 'Укажите путь к браузеру управления.' }
        if ($mode -in 'all','output','restart' -and !(Test-Path -LiteralPath $chrome.Text -PathType Leaf)) { throw 'Укажите путь к Chrome.' }
        $script:mode = $mode
        $port = 9090
        $nodecgConfig = Join-Path $root 'cfg\nodecg.json'
        if (Test-Path -LiteralPath $nodecgConfig) {
            $config = Get-Content -LiteralPath $nodecgConfig -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($config.ssl.enabled) { throw 'Для этого лаунчера нужен NodeCG без SSL на локальном компьютере.' }
            if ($config.port) { $port = [int]$config.port }
        }
        $script:baseUrl = "http://127.0.0.1:$port"
        New-Item -ItemType Directory -Force -Path (Join-Path $root 'cfg') | Out-Null
        @{ yandex = $yandex.Text; chrome = $chrome.Text; software = $software.Checked
            dashboardScreen = $screens[$dashboardScreen.SelectedIndex].DeviceName
            graphicsScreen = $screens[$graphicsScreen.SelectedIndex].DeviceName
        } | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding UTF8
        $listener = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq $port
        if (!$listener -and !$script:server) {
            $node = (Get-Command node.exe -ErrorAction Stop).Source
            if (-not (Test-Path -LiteralPath (Join-Path $root 'node_modules\nodecg'))) { throw 'Не установлены зависимости. Выполните npm ci --omit=dev в папке проекта.' }
            New-Item -ItemType Directory -Force -Path (Join-Path $root 'logs') | Out-Null
            $script:server = Start-Process -FilePath $node -ArgumentList @(('"' + (Join-Path $PSScriptRoot 'start.cjs') + '"'), "--launcher-parent=$PID") -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $root 'logs\launcher-server.log') -RedirectStandardError (Join-Path $root 'logs\launcher-server-error.log')
            $stop.Enabled = $true
        }
        Set-Busy $true
        $status.Text = 'Ожидание готовности сервера…'
        $script:deadline = (Get-Date).AddSeconds(60)
        $script:opening = $true
        $timer.Start()
    } catch { $status.Text = $_.Exception.Message }
}

$prepare.Add_Click({
    try {
        $config = Get-Content -LiteralPath (Join-Path $root 'cfg\nodecg.json') -Raw -Encoding UTF8 | ConvertFrom-Json
        $port = if ($config.port) { [int]$config.port } else { 9090 }
        if ($script:server -or ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -eq $port)) {
            throw 'Выполняйте подготовку до эфира при остановленном сервере.'
        }
        New-Item -ItemType Directory -Force -Path (Join-Path $root 'logs') | Out-Null
        $script:encoder = Start-Process -FilePath (Get-Command node.exe -ErrorAction Stop).Source -ArgumentList 'scripts/prepare-videos.cjs' -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $root 'logs\video.log') -RedirectStandardError (Join-Path $root 'logs\video-error.log')
        # Windows PowerShell 5.1 needs a process handle to read ExitCode after exit.
        [void]$script:encoder.Handle
        Set-Busy $true
        $status.Text = 'Подготовка видео Full HD. Дождитесь окончания обработки…'
        $timer.Start()
    } catch { $status.Text = $_.Exception.Message }
})
$start.Add_Click({ Start-Workspace 'all' })
$only.Add_Click({ Start-Workspace 'server' })
$panel.Add_Click({ Start-Workspace 'panel' })
$output.Add_Click({ Start-Workspace 'output' })
$restart.Add_Click({ Start-Workspace 'restart' })
function Confirm-Stop {
    return (!$script:server -or [Windows.Forms.MessageBox]::Show('Остановить сервер ЧГК и закрыть графику?', 'ЧГК', 'YesNo', 'Warning', 'Button2') -eq 'Yes')
}
$stop.Add_Click({
    if (!(Confirm-Stop)) { return }
    $timer.Stop()
    $script:opening = $false
    Stop-Graphics
    Stop-OwnedServer
    Set-Busy $false
    $status.Text = 'Сервер остановлен.'
})
$form.Add_FormClosing({
    if ($script:encoder -and !$script:encoder.HasExited) { $_.Cancel = $true; return }
    if (!(Confirm-Stop)) { $_.Cancel = $true; return }
    $timer.Stop()
    if ($script:server) { Stop-Graphics }
})
try { [void]$form.ShowDialog() }
finally {
    Stop-OwnedServer
    $timer.Dispose()
    $form.Dispose()
    $script:mutex.ReleaseMutex()
    $script:mutex.Dispose()
}
