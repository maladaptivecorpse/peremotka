'use strict';
// Окно выбора папки при установке: node test/setup.check.js <exe> <папка>. Настоящую установку игрока не трогает
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const exe = path.resolve(process.argv[2]), dir = path.resolve(process.argv[3]), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mine = path.join(dir, 'Мои игры'), game = path.join(mine, 'Peremotka');
const ps = (c, x = {}) => execFileSync('powershell.exe', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; ' + c], { env: { ...process.env, ...x } }).toString().trim();
const clean = () => ps("Remove-Item HKCU:\\Software\\PeremotkaTest -EA 0; exit 0");
const pids = () => ps('Get-Process Peremotka -EA 0 | ? { $_.Path -like ($env:X + "\\*") } | % { $_.Id }; exit 0', { X: dir }).split(/\s+/).filter(Boolean).map(Number);
const stop = () => pids().forEach((p) => { try { process.kill(p); } catch { /* уже закрыт */ } });
const started = [];
const run = () => { const p = spawn(exe, ['--mute-audio'], { stdio: 'ignore', env: { ...process.env, PEREMOTKA_TEST: path.join(dir, 'обычная'), PEREMOTKA_DATA: path.join(dir, 'data'), PEREMOTKA_NOSTEAM: '1', PEREMOTKA_UPDATE_PAGE: 'http://127.0.0.1:1/' } }); started.push(p); return p; };
// Вписывает путь, жмёт «Установить» и возвращает текст ошибки
const UI = `Add-Type -A UIAutomationClient,UIAutomationTypes,System.Drawing; $A=[Windows.Automation.AutomationElement]
Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h,int m,IntPtr w,IntPtr l); [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h,int m,IntPtr w,string l);'
function Els($cls){ $w.FindAll('Descendants',[Windows.Automation.Condition]::TrueCondition) | ? { $_.Current.ClassName -match $cls } }
$w=$null; for($i=0;$i -lt 60 -and !($w -and (Els 'Button$'));$i++){ Start-Sleep -m 200; $k=@(Get-CimInstance Win32_Process -Filter "ParentProcessId=$env:ID" | % { [int]$_.ProcessId }); $w=$A::RootElement.FindAll('Children',[Windows.Automation.Condition]::TrueCondition) | ? { $k -contains $_.Current.ProcessId -and $_.Current.ClassName -eq 'TWizardForm' } | select -First 1 }
if(!$w){ 'нет окна'; exit 0 }
if($env:TO){ $e=Els 'Edit$' | select -First 1; [void][W.U]::SendMessage([IntPtr]$e.Current.NativeWindowHandle,0xC,[IntPtr]::Zero,$env:TO) }
if($env:SHOT){ $r=$w.Current.BoundingRectangle; $b=New-Object Drawing.Bitmap([int]$r.Width,[int]$r.Height); [Drawing.Graphics]::FromImage($b).CopyFromScreen([int]$r.X,[int]$r.Y,0,0,$b.Size); $b.Save($env:SHOT) }
$b=Els 'Button$' | ? { $_.Current.Name.Replace('&','') -eq $env:BTN } | select -First 1; [void][W.U]::PostMessage([IntPtr]$b.Current.NativeWindowHandle,0xF5,[IntPtr]::Zero,[IntPtr]::Zero); Start-Sleep -m 500
try { Els 'Static(Text)?$' | % { $_.Current.Name }; Els 'Button$' | ? { $_.Current.Name -eq 'OK' } | % { [void][W.U]::PostMessage([IntPtr]$_.Current.NativeWindowHandle,0xF5,[IntPtr]::Zero,[IntPtr]::Zero); Start-Sleep -m 300 } } catch { '' }; exit 0`;
const ui = (p, BTN, TO = '', SHOT = '') => ps(UI, { ID: String(p.pid), BTN, TO, SHOT });
const must = (x, t) => { if (!x) throw new Error(t); console.log('ок:', t); };
const opened = async (n) => { for (let i = 0; i < 200 && pids().length < n; i++) await sleep(200); return pids().length >= n; };
(async () => {
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(mine, { recursive: true }); fs.writeFileSync(path.join(mine, 'важное.txt'), 'x'); clean();
  let p = run(); ui(p, 'Отмена', '', path.join(dir, 'окно.png')); for (let i = 0; i < 50 && p.exitCode === null; i++) await sleep(100);
  must(p.exitCode !== null && !fs.existsSync(path.join(dir, 'обычная', 'Peremotka')), 'отмена ничего не ставит');
  p = run();
  must(/полный путь/.test(ui(p, 'Установить', 'игры')), 'неполный путь не принимается');
  must(/администратора/.test(ui(p, 'Установить', 'C:\\Windows\\Peremotka')), 'папка без доступа не принимается');
  fs.mkdirSync(game); fs.writeFileSync(path.join(game, 'чужое.txt'), 'y');
  must(/другие файлы/.test(ui(p, 'Установить', mine)), 'папка с чужими файлами не принимается');
  fs.rmSync(path.join(game, 'чужое.txt'));
  ui(p, 'Установить', mine);
  must(await opened(1) && fs.existsSync(path.join(game, 'installed.txt')), 'игра стоит во вложенной папке и открылась');
  must(fs.readFileSync(path.join(mine, 'важное.txt'), 'utf8') === 'x', 'чужой файл цел');
  await sleep(1000); stop(); await sleep(1000);
  // Как будто прошлая версия: обновление идёт в ту же папку без вопросов
  fs.writeFileSync(path.join(game, 'installed.txt'), '1.0.0 old'); run();
  must(await opened(1) && !fs.readFileSync(path.join(game, 'installed.txt'), 'utf8').startsWith('1.0.0'), 'обновление в ту же папку без вопросов');
  must(!fs.existsSync(path.join(dir, 'обычная')) && fs.readdirSync(mine).sort().join() === 'Peremotka,важное.txt', 'лишних папок нет');
  await sleep(1000); stop(); await sleep(1000);
  const un = path.join(game, 'unins000.exe'); must(fs.existsSync(un), 'есть удаление');
  spawn(un, ['/VERYSILENT', '/SUPPRESSMSGBOXES'], { stdio: 'ignore', env: { ...process.env, PEREMOTKA_TEST: path.join(dir, 'обычная') } });
  for (let i = 0; i < 100 && fs.existsSync(game); i++) await sleep(200);
  must(!fs.existsSync(game) && fs.existsSync(path.join(mine, 'важное.txt')), 'удаление убирает только игру');
  console.log('ГОТОВО');
})().catch((e) => { console.log('СБОЙ', e.message); process.exitCode = 1; }).finally(() => { started.forEach((p) => { if (p.exitCode === null) try { execFileSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* уже закрыт */ } }); stop(); clean(); });
