// Единственный файл, который скачивает игрок. Внутри лежит вся игра: при первом запуске спрашивает папку и распаковывает её туда, потом просто открывает.
using System; using System.Diagnostics; using System.Drawing; using System.IO; using System.IO.Compression; using System.Linq; using System.Reflection; using System.Text; using System.Threading; using System.Windows.Forms; using Microsoft.Win32;
[assembly: AssemblyTitle("Перемотка")] [assembly: AssemblyProduct("Перемотка")]
static class Setup {
  static readonly Assembly Me = Assembly.GetExecutingAssembly();
  static string home, exe, key = @"Software\Peremotka";
  static Stream Res(string n) { return Me.GetManifestResourceStream(n); }
  static string Text(Stream s) { using (var r = new StreamReader(s, Encoding.UTF8)) return r.ReadToEnd().Trim(); }

  [STAThread] static int Main(string[] args) {
    Environment.CurrentDirectory = Path.GetTempPath(); // иначе рабочая папка игры занята нами же, и её не заменить
    Application.EnableVisualStyles();
    var custom = Environment.GetEnvironmentVariable("PEREMOTKA_HOME");
    var test = Environment.GetEnvironmentVariable("PEREMOTKA_TEST"); // папка вместо обычной для test/setup.check.js
    string usual = Path.Combine(!string.IsNullOrEmpty(test) ? test : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"), "Peremotka");
    if (!string.IsNullOrEmpty(test)) key += "Test";
    // Обновление ставится туда же, откуда запущена игра
    string from = Environment.GetEnvironmentVariable("PEREMOTKA_FROM"), saved = Saved();
    home = !string.IsNullOrEmpty(custom) ? custom : new[] { from, saved, usual }.FirstOrDefault(Ours) ?? (string.IsNullOrEmpty(saved) ? usual : saved);
    exe = Path.Combine(home, "Peremotka.exe");
    // id = версия и отпечаток содержимого, поэтому пересборка той же версии тоже установится
    string id = Text(Res("id")), have = "", file = Path.Combine(home, "installed.txt");
    try { if (File.Exists(exe) && File.Exists(file)) have = File.ReadAllText(file).Trim(); } catch { }
    bool first;
    using (var one = new Mutex(true, "PeremotkaSetup", out first)) {
      if (!first) return 0;
      if (have != id && !Newer(have, id)) {
        if (string.IsNullOrEmpty(custom) && !Ours(home) && !Choose()) return 0;
        var err = Install(id);
        if (err != null) { MessageBox.Show(err, "Перемотка", MessageBoxButtons.OK, MessageBoxIcon.Warning); return 1; }
        if (string.IsNullOrEmpty(custom)) { Save(); if (string.IsNullOrEmpty(test)) Links(); }
      }
      Process.Start(new ProcessStartInfo(exe, string.Join(" ", args.Select(a => "\"" + a.Replace("\"", "") + "\""))) { WorkingDirectory = home, UseShellExecute = false });
    }
    return 0;
  }

  static string Saved() { try { using (var k = Registry.CurrentUser.OpenSubKey(key)) return k == null ? null : k.GetValue("Dir") as string; } catch { return null; } }
  static void Save() { try { using (var k = Registry.CurrentUser.CreateSubKey(key)) k.SetValue("Dir", home); } catch { } }
  static bool Ours(string d) { try { return !string.IsNullOrEmpty(d) && File.Exists(Path.Combine(d, "Peremotka.exe")) && File.Exists(Path.Combine(d, "installed.txt")); } catch { return false; } }
  static bool Free(string d) { return !File.Exists(d) && (!Directory.Exists(d) || !Directory.EnumerateFileSystemEntries(d).Any()); }

  // Установка заменяет папку целиком, поэтому в папку с чужими файлами ставим только во вложенную
  static string Check(string text, out string dir) {
    dir = null;
    try {
      text = text.Trim().Trim('"');
      if (text.Length < 3 || text[1] != ':' && !text.StartsWith(@"\\")) return "Укажи полный путь, например D:\\Игры\\Peremotka";
      var d = Path.GetFullPath(text).TrimEnd('\\');
      if (d.EndsWith(":") || !Ours(d) && !Free(d)) d = Path.Combine(d + "\\", "Peremotka");
      if (!Ours(d) && !Free(d)) return "В этой папке уже есть другие файлы. Выбери другую.";
      // Рядом временно распаковывается новая версия, чужое с таким именем не трогаем
      if (!Free(d + ".new") && !Directory.Exists(Path.Combine(d + ".new", "resources")) || !Free(d + ".old") && !Ours(d + ".old")) return "Рядом уже есть папка " + Path.GetFileName(d) + ".new или .old. Выбери другое место.";
      try { if (new DriveInfo(Path.GetPathRoot(d)).AvailableFreeSpace < 600L << 20) return "На этом диске мало места. Нужно 600 МБ."; } catch (ArgumentException) { }
      var had = Directory.Exists(d + ".new");
      Directory.CreateDirectory(d + ".new");
      File.WriteAllText(Path.Combine(d + ".new", "test.tmp"), ""); File.Delete(Path.Combine(d + ".new", "test.tmp"));
      if (!had) Directory.Delete(d + ".new");
      dir = d;
      return null;
    } catch (UnauthorizedAccessException) { return "В эту папку Windows не разрешает писать без прав администратора. Выбери другую."; }
    catch (Exception) { return "Не получается открыть эту папку. Проверь путь или выбери другую."; }
  }

  static bool Choose() {
    Color back = Color.FromArgb(13, 43, 46), light = Color.FromArgb(234, 244, 238), yellow = Color.FromArgb(255, 210, 63);
    var form = new Form { Text = "Установка Перемотки", ClientSize = new Size(520, 190), FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = false, StartPosition = FormStartPosition.CenterScreen, BackColor = back, ForeColor = light, Font = new Font("Segoe UI", 10), Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) };
    var label = new Label { Text = "Куда установить игру?", Font = new Font("Segoe UI", 14), Location = new Point(20, 16), AutoSize = true };
    var box = new TextBox { Name = "path", Text = home, Location = new Point(22, 60), Width = 370 };
    var err = new Label { Name = "error", ForeColor = Color.FromArgb(255, 140, 120), Location = new Point(20, 92), Size = new Size(480, 40) };
    Func<string, int, int, int, bool, Button> button = (t, x, y, w, main) => { var b = new Button { Text = t, Location = new Point(x, y), Size = new Size(w, main ? 36 : 28), FlatStyle = FlatStyle.Flat, BackColor = main ? yellow : back, ForeColor = main ? back : light }; form.Controls.Add(b); return b; };
    form.Controls.AddRange(new Control[] { label, box, err });
    var browse = button("Обзор…", 402, 58, 98, false); var ok = button("Установить", 20, 138, 130, true); var no = button("Отмена", 162, 142, 90, false);
    bool done = false;
    browse.Click += (s, e) => { using (var d = new FolderBrowserDialog { Description = "В выбранной папке появится папка Peremotka с игрой." }) if (d.ShowDialog(form) == DialogResult.OK) { box.Text = Ours(d.SelectedPath) ? d.SelectedPath : Path.Combine(d.SelectedPath, "Peremotka"); err.Text = ""; } };
    ok.Click += (s, e) => { string dir; var m = Check(box.Text, out dir); if (m != null) { err.Text = m; return; } home = dir; exe = Path.Combine(home, "Peremotka.exe"); done = true; form.Close(); };
    no.Click += (s, e) => form.Close();
    form.AcceptButton = ok; form.CancelButton = no;
    Application.Run(form);
    return done;
  }

  // Старый скачанный файл не должен откатывать уже обновлённую игру
  static bool Newer(string have, string id) {
    Version a, b;
    return Version.TryParse(have.Split(' ')[0], out a) && Version.TryParse(id.Split(' ')[0], out b) && a > b;
  }

  static bool Running() {
    return Process.GetProcessesByName("Peremotka").Any(p => { try { return string.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase); } catch { return false; } });
  }

  static string Install(string id) {
    string fresh = home + ".new", old = home + ".old", err = null;
    var bar = new ProgressBar { Dock = DockStyle.Bottom, Height = 16, Maximum = 1000 };
    var label = new Label { Dock = DockStyle.Fill, Text = "Устанавливаю Перемотку…", ForeColor = Color.FromArgb(234, 244, 238), Font = new Font("Segoe UI", 14), TextAlign = ContentAlignment.MiddleCenter };
    var form = new Form { Text = "Перемотка", ClientSize = new Size(420, 130), FormBorderStyle = FormBorderStyle.FixedDialog, ControlBox = false, StartPosition = FormStartPosition.CenterScreen, BackColor = Color.FromArgb(13, 43, 46), Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath) };
    form.Controls.Add(label); form.Controls.Add(bar);
    var work = new Thread(() => {
      try {
        // После кнопки «Обновить» игра закрывается не мгновенно
        for (int i = 0; i < 100 && Running(); i++) Thread.Sleep(200);
        if (Running()) throw new ApplicationException("Перемотка сейчас открыта. Закрой игру и запусти этот файл ещё раз.");
        if (Directory.Exists(fresh)) Directory.Delete(fresh, true);
        Directory.CreateDirectory(fresh);
        using (var zip = new ZipArchive(Res("game"), ZipArchiveMode.Read, false, Encoding.UTF8)) {
          long total = Math.Max(1, zip.Entries.Sum(e => e.Length)), done = 0;
          foreach (var e in zip.Entries) {
            var to = Path.Combine(fresh, e.FullName.Replace('/', '\\'));
            if (e.FullName.EndsWith("/") || e.FullName.EndsWith("\\")) { Directory.CreateDirectory(to); continue; }
            Directory.CreateDirectory(Path.GetDirectoryName(to));
            e.ExtractToFile(to, true);
            done += e.Length; int v = (int)(done * 1000 / total);
            form.BeginInvoke((Action)(() => bar.Value = v));
          }
        }
        File.WriteAllText(Path.Combine(fresh, "installed.txt"), id);
        // Замена целиком: если что-то сорвётся, прежняя версия остаётся на месте
        if (Directory.Exists(old)) Directory.Delete(old, true);
        for (int i = 0; ; i++) {
          try {
            if (Directory.Exists(home)) Directory.Move(home, old);
            try { Directory.Move(fresh, home); } catch { if (Directory.Exists(old) && !Directory.Exists(home)) Directory.Move(old, home); throw; }
            break;
          } catch (IOException) { if (i > 40) throw; Thread.Sleep(250); } catch (UnauthorizedAccessException) { if (i > 40) throw; Thread.Sleep(250); }
        }
        try { if (Directory.Exists(old)) Directory.Delete(old, true); } catch { }
      } catch (Exception e) { err = e is ApplicationException ? e.Message : "Не получилось установить игру: " + e.Message; }
      form.BeginInvoke((Action)form.Close);
    });
    form.Shown += (s, e) => work.Start();
    Application.Run(form);
    return err;
  }

  static void Links() {
    try {
      var shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
      foreach (var dir in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs }) {
        var link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { Path.Combine(Environment.GetFolderPath(dir), "Перемотка.lnk") });
        Action<string, object> set = (k, v) => link.GetType().InvokeMember(k, BindingFlags.SetProperty, null, link, new[] { v });
        set("TargetPath", exe); set("WorkingDirectory", home);
        link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
      }
    } catch { }
  }
}
