; Установщик игры для Inno Setup 7. Собирается из scripts/build.js, оттуда приходят Version, Author, Copy, Src и Out.
; Первый запуск спрашивает папку. Если игра уже стоит, обновляет её в той же папке без вопросов, а если версия не новее, просто открывает игру.
[Setup]
AppId={code:Id}
AppName=Перемотка
AppVersion={#Version}
AppVerName=Перемотка {#Version}
AppPublisher={#Author}
AppPublisherURL=https://github.com/{#Author}/peremotka
AppCopyright={#Copy}
VersionInfoVersion={#Version}
VersionInfoDescription=Установка игры Перемотка
VersionInfoProductName=Перемотка
VersionInfoOriginalFileName=Peremotka-{#Version}.exe
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DefaultDirName={code:Home}
UsePreviousAppDir=no
UsePreviousLanguage=no
DirExistsWarning=no
DisableWelcomePage=yes
DisableDirPage=no
DisableProgramGroupPage=yes
DisableReadyPage=yes
DisableFinishedPage=yes
CloseApplications=no
RestartIfNeededByRun=no
Uninstallable=IsUsual
UninstallDisplayIcon={app}\Peremotka.exe
UninstallDisplayName=Перемотка
WizardStyle=modern
SetupIconFile=..\assets\icon.ico
WizardSmallImageFile=..\assets\icon.png
Compression=lzma2/max
SolidCompression=yes
LZMANumBlockThreads=4
LZMAUseSeparateProcess=yes
OutputDir={#Out}
OutputBaseFilename=Peremotka-{#Version}

[Languages]
Name: ru; MessagesFile: "compiler:Languages\Russian.isl"

[Messages]
ru.WizardSelectDir=Куда установить игру?
ru.SelectDirDesc=Можно оставить как есть.
ru.SelectDirLabel3=Перемотка появится в этой папке.
ru.SelectDirBrowseLabel=Чтобы выбрать другую, нажми «Обзор».
ru.WizardPreparing=Перемотка
ru.PreparingDesc=Готовлю установку.
ru.WizardInstalling=Устанавливаю Перемотку
ru.InstallingLabel=Это займёт меньше минуты. Потом игра откроется сама.

[InstallDelete]
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\locales"

[Files]
Source: "{#Src}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autodesktop}\Перемотка"; Filename: "{app}\Peremotka.exe"; WorkingDir: "{app}"; Check: IsReal
Name: "{autoprograms}\Перемотка"; Filename: "{app}\Peremotka.exe"; WorkingDir: "{app}"; Check: IsReal

[Registry]
Root: HKCU; Subkey: "{code:Key}"; ValueType: string; ValueName: "Dir"; ValueData: "{app}"; Flags: uninsdeletekey; Check: IsUsual

[Run]
Filename: "{app}\Peremotka.exe"; Parameters: "{code:Args}"; WorkingDir: "{app}"; Flags: nowait

[UninstallDelete]
Type: files; Name: "{app}\installed.txt"
Type: dirifempty; Name: "{app}"

[Code]
var Err: TNewStaticText;

// PEREMOTKA_HOME и PEREMOTKA_TEST нужны проверкам из папки test: они не трогают настоящую установку
function Custom: String; begin Result := GetEnv('PEREMOTKA_HOME'); end;
function Test: String; begin Result := GetEnv('PEREMOTKA_TEST'); end;
function IsUsual: Boolean; begin Result := Custom = ''; end;
function IsReal: Boolean; begin Result := (Custom = '') and (Test = ''); end;
function Tail: String; begin if Test <> '' then Result := 'Test' else Result := ''; end;
function Id(P: String): String; begin Result := 'Peremotka' + Tail; end;
function Key(P: String): String; begin Result := 'Software\Peremotka' + Tail; end;

function Ours(D: String): Boolean;
begin Result := (D <> '') and FileExists(AddBackslash(D) + 'Peremotka.exe') and FileExists(AddBackslash(D) + 'installed.txt'); end;

function Free(D: String): Boolean;
var F: TFindRec;
begin
  Result := not FileExists(D);
  if Result and FindFirst(AddBackslash(D) + '*', F) then
  try
    repeat if (F.Name <> '.') and (F.Name <> '..') then Result := False; until not Result or not FindNext(F);
  finally FindClose(F); end;
end;

// Обновление ставится туда же, откуда запущена игра
function Home(P: String): String;
var Saved, Usual: String;
begin
  Result := Custom;
  if Result <> '' then Exit;
  if Test <> '' then Usual := Test + '\Peremotka' else Usual := ExpandConstant('{localappdata}\Programs\Peremotka');
  if not RegQueryStringValue(HKCU, Key(''), 'Dir', Saved) then Saved := '';
  if Ours(GetEnv('PEREMOTKA_FROM')) then Result := GetEnv('PEREMOTKA_FROM')
  else if Ours(Saved) then Result := Saved
  else if Ours(Usual) or (Saved = '') then Result := Usual
  else Result := Saved;
end;

// Параметры с двумя чёрточками передаются игре
function Args(P: String): String;
var I: Integer;
begin
  Result := '';
  for I := 1 to ParamCount do if Copy(ParamStr(I), 1, 2) = '--' then Result := Result + '"' + ParamStr(I) + '" ';
end;

function Installed(D: String): String;
var S: AnsiString;
begin if LoadStringFromFile(AddBackslash(D) + 'installed.txt', S) then Result := Trim(String(S)) else Result := ''; end;

// Старый скачанный файл не должен откатывать уже обновлённую игру
function UpToDate(Have: String): Boolean;
var A, B: Int64; N: Integer;
begin
  Result := Have = '{#Stamp}';
  N := Pos(' ', Have);
  if not Result and (N > 1) and StrToVersion(Copy(Have, 1, N - 1), A) and StrToVersion('{#Version}', B) then Result := ComparePackedVersion(A, B) > 0;
end;

function InitializeSetup: Boolean;
var D: String; R: Integer;
begin
  D := Home('');
  Result := not (Ours(D) and UpToDate(Installed(D)));
  if not Result then Exec(AddBackslash(D) + 'Peremotka.exe', Args(''), D, SW_SHOWNORMAL, ewNoWait, R);
end;

procedure InitializeWizard;
begin
  Err := TNewStaticText.Create(WizardForm);
  Err.Parent := WizardForm.SelectDirPage;
  Err.AutoSize := False; Err.WordWrap := True;
  Err.Left := WizardForm.DirEdit.Left; Err.Top := WizardForm.DirEdit.Top + WizardForm.DirEdit.Height + ScaleY(12);
  Err.Width := WizardForm.SelectDirPage.Width - Err.Left; Err.Height := ScaleY(48);
  Err.Font.Color := $2020C0;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin Result := (PageID = wpSelectDir) and ((Custom <> '') or Ours(Home(''))); end;

// В папку с чужими файлами ставим только во вложенную
function CheckDir(var D: String): String;
var Made, OK: Boolean;
begin
  Result := '';
  D := RemoveBackslash(Trim(D));
  if (Length(D) < 2) or ((D[2] <> ':') and (Copy(D, 1, 2) <> '\\')) then begin Result := 'Укажи полный путь, например D:\Игры\Peremotka'; Exit; end;
  if (Length(D) = 2) or (not Ours(D) and not Free(D)) then D := AddBackslash(D) + 'Peremotka';
  if not Ours(D) and not Free(D) then begin Result := 'В этой папке уже есть другие файлы. Выбери другую.'; Exit; end;
  Made := not DirExists(D);
  OK := ForceDirectories(D) and SaveStringToFile(D + '\test.tmp', 'x', False);
  DeleteFile(D + '\test.tmp');
  if Made then RemoveDir(D);
  if not OK then Result := 'В эту папку Windows не разрешает писать без прав администратора. Выбери другую.';
end;

function NextButtonClick(PageID: Integer): Boolean;
var D, M: String;
begin
  Result := True;
  if PageID <> wpSelectDir then Exit;
  D := WizardForm.DirEdit.Text; M := CheckDir(D);
  Err.Caption := M; Result := M = '';
  if Result then WizardForm.DirEdit.Text := D;
end;

procedure CurPageChanged(PageID: Integer);
begin
  if PageID = wpSelectDir then WizardForm.NextButton.Caption := SetupMessage(msgButtonInstall);
  // Когда выбирать нечего, Inno всё равно показывает «Всё готово к установке». Нажимаем за игрока
  if PageID = wpReady then PostMessage(WizardForm.NextButton.Handle, $F5, 0, 0);
  if PageID = wpInstalling then WizardForm.CancelButton.Enabled := False;
end;

// Пока игра открыта, Windows не даёт открыть её файл на запись
function Busy(F: String): Boolean;
var S: TFileStream;
begin
  Result := False;
  if not FileExists(F) then Exit;
  try S := TFileStream.Create(F, fmOpenReadWrite or fmShareExclusive); S.Free; except Result := True; end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var I: Integer; F: String;
begin
  Result := ''; F := ExpandConstant('{app}\Peremotka.exe');
  // После кнопки «Обновить» игра закрывается не мгновенно
  for I := 1 to 100 do begin if not Busy(F) then Exit; Sleep(200); end;
  Result := 'Перемотка сейчас открыта. Закрой игру и запусти этот файл ещё раз.';
end;

// Отметка ставится последней: если установка сорвётся, следующий запуск доделает её
procedure CurStepChanged(Step: TSetupStep);
var F: String;
begin
  F := ExpandConstant('{app}\installed.txt');
  if (Step = ssInstall) and FileExists(F) then SaveStringToFile(F, '0.0.0 partial', False);
  if Step = ssPostInstall then SaveStringToFile(F, '{#Stamp}', False);
end;

procedure CancelButtonClick(PageID: Integer; var Cancel, Confirm: Boolean);
begin Confirm := False; end;
